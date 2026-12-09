// Photo album helpers: shrink photos in the browser before upload, signed links
// for the private "photos" bucket, and a plain (store-only) zip for "Download all".
import { supabase } from '../supabaseClient';

export const BUCKET = 'photos';
export const FULL_SIDE = 1600; // longest side of the saved photo
export const THUMB_SIDE = 400;
export const FREE_STORAGE_BYTES = 1024 ** 3; // Supabase Free plan: 1 GB file storage
export const KEEP_DAYS = 30;

export const mb = (bytes) => `${(Number(bytes || 0) / 1024 / 1024).toFixed(bytes > 100 * 1024 * 1024 ? 0 : 1)} MB`;

async function loadBitmap(file) {
  if (window.createImageBitmap) {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      /* fall back to <img> */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

function draw(src, maxSide, quality) {
  const w0 = src.width || src.naturalWidth;
  const h0 = src.height || src.naturalHeight;
  const k = Math.min(1, maxSide / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * k));
  const h = Math.max(1, Math.round(h0 * k));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, h);
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, w, h);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res({ blob: b, width: w, height: h }) : rej(new Error('Could not save the photo.'))), 'image/jpeg', quality));
}

// One picked file → { full, thumb } JPEG blobs (EXIF rotation applied, metadata dropped).
export async function shrinkPhoto(file) {
  let src;
  try {
    src = await loadBitmap(file);
  } catch {
    throw new Error(`Can't read ${file.name} — please use a JPEG or PNG photo.`);
  }
  const full = await draw(src, FULL_SIDE, 0.82);
  const thumb = await draw(src, THUMB_SIDE, 0.72);
  if (src.close) src.close();
  return { full, thumb };
}

// Signed links (valid 1 hour) for many paths at once, in batches.
export async function signedUrls(paths, seconds = 3600) {
  const out = {};
  const list = [...new Set(paths.filter(Boolean))];
  for (let i = 0; i < list.length; i += 100) {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrls(list.slice(i, i + 100), seconds);
    (data || []).forEach((r) => { if (r.signedUrl) out[r.path] = r.signedUrl; });
  }
  return out;
}

export function safeFileName(s, fallback = 'photos') {
  return String(s || fallback).replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 60) || fallback;
}

// ── Minimal zip (no compression — JPEGs don't shrink anyway) ───────────────
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// files: [{ name, blob }] → zip Blob
export async function makeZip(files) {
  const enc = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (const f of files) {
    const data = new Uint8Array(await f.blob.arrayBuffer());
    const name = enc.encode(f.name);
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint16(8, 0, true); // store
    local.setUint16(10, dosTime, true);
    local.setUint16(12, dosDate, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    parts.push(local.buffer, name, data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, 20, true);
    cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true);
    cen.setUint16(10, 0, true);
    cen.setUint16(12, dosTime, true);
    cen.setUint16(14, dosDate, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, data.length, true);
    cen.setUint32(24, data.length, true);
    cen.setUint16(28, name.length, true);
    cen.setUint32(42, offset, true);
    central.push(cen.buffer, name);
    offset += 30 + name.length + data.length;
  }
  const cenSize = central.reduce((t, p) => t + (p.byteLength ?? p.length), 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cenSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}

export function downloadBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// Save one photo: on phones the share sheet ("Save Image" → Photos); otherwise a download.
export async function savePhoto(url, name) {
  const blob = await (await fetch(url)).blob();
  const file = new File([blob], name, { type: 'image/jpeg' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] }) && /iPhone|iPad|Android/i.test(navigator.userAgent)) {
      await navigator.share({ files: [file] });
      return;
    }
  } catch (e) {
    if (e?.name === 'AbortError') return;
  }
  downloadBlob(blob, name);
}

export const daysLeft = (expiresOn, today) => Math.round((new Date(expiresOn + 'T00:00:00') - new Date(today + 'T00:00:00')) / 864e5);

// ── Emails to parents (same wording as supabase/functions/photo-cleanup) ──
const longDay = (iso) => new Date(iso + 'T00:00:00').toLocaleDateString('en-CA', { weekday: 'long', month: 'long', day: 'numeric' });
export function photoEmail(kind, album, familyName, link) {
  const hello = `Hello ${familyName || 'there'},`;
  const sign = 'Best Regards,\nMaster Daisy';
  if (kind === 'reminder') {
    return {
      subject: `Reminder: ${album.title} photos will be deleted on ${longDay(album.expires_on)}`,
      message: `${hello}\n\nThe ${album.title} photo album in the parent portal will be deleted on ${longDay(album.expires_on)}. If you'd like to keep any photos, please download them before then (the Photos tab has a "Download all" button):\n${link}\n\n${sign}`,
    };
  }
  return {
    subject: `Photos from ${album.title} are ready`,
    message: `${hello}\n\nPhotos from ${album.title} are now in the parent portal. Open the Photos tab to view and download them:\n${link}\n\nThe album will be available until ${longDay(album.expires_on)}, then it will be deleted — please download any photos you'd like to keep.\n\nThese photos are for your family. Please don't post photos of other children online.\n\n${sign}`,
  };
}

// Queue one email per family (shows in Email → history like a group email).
export async function queuePhotoEmails(kind, album, families, link) {
  const list = families.filter((f) => String(f.email || '').trim());
  if (!list.length) return 0;
  const first = photoEmail(kind, album, '', link);
  const { data: b, error } = await supabase.from('email_broadcasts')
    .insert({ subject: first.subject, message: first.message, audience: `Photo album (${kind === 'reminder' ? 'reminder' : 'new photos'}): families with a portal login`, recipient_count: list.length })
    .select().single();
  if (error) throw error;
  const rows = list.map((f) => {
    const m = photoEmail(kind, album, f.name, link);
    return { type: 'broadcast', broadcast_id: b.id, recipient_email: f.email, payload: { subject: m.subject, message: m.message } };
  });
  for (let i = 0; i < rows.length; i += 50) {
    const { error: e2 } = await supabase.from('email_queue').insert(rows.slice(i, i + 50));
    if (e2) throw e2;
  }
  return rows.length;
}
