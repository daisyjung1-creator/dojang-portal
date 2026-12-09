// photo-cleanup: photo album jobs for the parent portal.
//
// POST { key }                                   daily run (pg_cron, key from app_secrets photo_cleanup_key):
//                                                 3-day reminders, then delete albums past expires_on
// POST {} with the admin's login                 same as the daily run
// POST { album_id } with admin login             delete one album now (files included)
// POST { action: 'announce', album_id } (admin)  email the album's families that photos are ready
//
// Emails go straight to Resend (one per family, in batches) with a "View photos"
// button, in the same look as the portal's other emails. They're logged in
// email_broadcasts / email_queue (marked sent) so they show in Email → history.
// The 3-day reminder only goes to families who haven't downloaded yet.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const admin = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

async function callerIsAdmin(req: Request) {
  const auth = req.headers.get('Authorization') || '';
  if (!auth) return false;
  const caller = createClient(URL_, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data } = await caller.rpc('is_admin');
  return data === true;
}

// ── Emails ──────────────────────────────────────────────────────────────────
const PHOTOS_LINK = 'https://teamhankook.canadataekwondo.org/?tab=photos';
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const longDay = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-CA', { weekday: 'long', month: 'long', day: 'numeric' });
const FONT = 'font-family:Helvetica,Arial,sans-serif';
const P = `margin:0 0 20px;${FONT};font-size:16px;line-height:1.6;color:#20241F`;

type Album = { id: string; title: string; expires_on: string; audience?: string };
type Settings = { business_name?: string; phone?: string; email?: string };

// Same wording as the portal shows (src/lib/photos.js).
function photoEmail(kind: 'new' | 'reminder', a: Album, familyName: string) {
  const hello = `Hello ${familyName || 'there'},`;
  const paras = kind === 'reminder'
    ? [hello, `The ${a.title} photo album in the parent portal will be deleted on ${longDay(a.expires_on)}. If you'd like to keep any photos, please download them before then — tap the button below, then "Download all".`]
    : [hello, `Photos from ${a.title} are now in the parent portal. Tap the button below to view and download them.`,
      `The album will be available until ${longDay(a.expires_on)}, then it will be deleted — please download any photos you'd like to keep.`,
      `These photos are for your family. Please don't post photos of other children online.`];
  const subject = kind === 'reminder' ? `Reminder: ${a.title} photos will be deleted on ${longDay(a.expires_on)}` : `Photos from ${a.title} are ready`;
  const signoff = 'Best Regards,\nMaster Daisy';
  const text = `${paras.join('\n\n')}\n\nView photos: ${PHOTOS_LINK}\n\n${signoff}`;
  return { subject, paras, signoff, text };
}

function photoEmailHtml(m: ReturnType<typeof photoEmail>, s: Settings) {
  const p = (t: string) => `<p style="${P}">${esc(t).replace(/\n/g, '<br>')}</p>`;
  const button = `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:6px auto 26px"><tr><td style="background:#1b1b1b;border-radius:8px"><a href="${esc(PHOTOS_LINK)}" style="display:inline-block;padding:13px 28px;${FONT};font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:8px">View photos</a></td></tr></table>`;
  // button right after the paragraph that mentions it
  const inner = m.paras.map((t, i) => p(t) + (i === 1 ? button : '')).join('') + p(m.signoff);
  const footer = esc([s.business_name, s.phone, s.email].filter(Boolean).join(' · '));
  return `<div style="background:#f3f2ee;padding:28px 12px;${FONT}">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:580px;margin:0 auto;background:#ffffff;border-radius:14px;border:1px solid #e6e3da">
    <tr><td style="padding:30px 30px 10px">
      <div style="width:28px;height:3px;background:#BE1C21;margin:0 0 12px"></div>
      <div style="${FONT};font-size:13px;font-weight:bold;letter-spacing:0.04em;color:#20241F;text-transform:uppercase;margin:0 0 24px">${esc(s.business_name || '')}</div>
      ${inner}
    </td></tr>
  </table>
  <p style="max-width:580px;margin:14px auto 0;text-align:center;${FONT};font-size:12px;color:#8A8D84">${footer}</p>
</div>`;
}

const splitEmails = (v: unknown) =>
  [...new Set(String(v || '').split(/[,;\s]+/).map((e) => e.trim().toLowerCase()).filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)))];

// Families with a portal login who can see this album.
async function albumFamilies(a: Album) {
  const { data: profs } = await admin.from('profiles').select('customer_id').eq('role', 'parent').not('customer_id', 'is', null);
  let ids = [...new Set((profs || []).map((p) => p.customer_id as string))];
  if (a.audience === 'selected') {
    const { data: picks } = await admin.from('photo_album_families').select('customer_id').eq('album_id', a.id);
    const ok = new Set((picks || []).map((p) => p.customer_id));
    ids = ids.filter((id) => ok.has(id));
  }
  if (!ids.length) return [];
  const { data } = await admin.from('customers').select('id, name, email').in('id', ids);
  return (data || []).filter((f) => splitEmails(f.email).length);
}

// One email per family via Resend's batch API; logged so it shows in Email → history.
async function sendPhotoEmails(kind: 'new' | 'reminder', a: Album, families: { id: string; name: string; email: string }[]) {
  if (!families.length) return 0;
  const key = Deno.env.get('RESEND_API_KEY');
  const from = Deno.env.get('RESEND_FROM_ADDRESS');
  if (!key || !from) throw new Error('Email is not set up (Resend secrets missing).');
  const { data: s } = await admin.from('invoice_settings').select('business_name, phone, email').eq('id', 1).maybeSingle();
  const settings: Settings = s || {};
  const emails = families.map((f) => {
    const m = photoEmail(kind, a, f.name);
    return { f, m, body: { from, to: splitEmails(f.email), subject: m.subject, html: photoEmailHtml(m, settings), text: m.text, ...(settings.email ? { reply_to: settings.email } : {}) } };
  });
  // A copy for the dojang's own inbox (as the first family got it).
  const own = String(settings.email || '').toLowerCase();
  const copy = own && !emails.some((e) => e.body.to.includes(own)) ? [{ ...emails[0].body, to: [own], subject: `[Copy] ${emails[0].body.subject}` }] : [];
  const all = [...emails.map((e) => e.body), ...copy];
  for (let i = 0; i < all.length; i += 100) {
    const r = await fetch('https://api.resend.com/emails/batch', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(all.slice(i, i + 100)) });
    if (!r.ok) throw new Error(`Email failed: ${r.status} ${await r.text()}`);
  }
  const first = emails[0].m;
  const { data: b } = await admin.from('email_broadcasts')
    .insert({ subject: first.subject, message: first.text, audience: kind === 'reminder' ? 'Photo album reminder: families who haven\'t downloaded' : `Photo album: ${a.audience === 'selected' ? 'picked families' : 'families with a portal login'}`, recipient_count: emails.length })
    .select('id').single();
  if (b) {
    const rows = emails.map((e) => ({ type: 'broadcast', broadcast_id: b.id, recipient_email: e.f.email, payload: { subject: e.m.subject, message: e.m.text }, sent: true }));
    for (let i = 0; i < rows.length; i += 50) await admin.from('email_queue').insert(rows.slice(i, i + 50));
  }
  return emails.length;
}

const addDays = (iso: string, n: number) => {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

async function sendReminders(today: string) {
  const { data: albums } = await admin.from('photo_albums').select('*')
    .eq('published', true).eq('remind', true).is('reminded_at', null)
    .gte('expires_on', today).lte('expires_on', addDays(today, 3));
  let sent = 0;
  for (const a of albums || []) {
    // Mark first so a retry can never send twice.
    await admin.from('photo_albums').update({ reminded_at: new Date().toISOString() }).eq('id', a.id);
    const { data: views } = await admin.from('photo_album_views').select('customer_id, downloaded_at').eq('album_id', a.id);
    const done = new Set((views || []).filter((v) => v.downloaded_at).map((v) => v.customer_id));
    const fams = (await albumFamilies(a)).filter((f) => !done.has(f.id));
    sent += await sendPhotoEmails('reminder', a, fams);
  }
  return sent;
}

// ── Deleting ────────────────────────────────────────────────────────────────
async function removeAlbums(ids: string[]) {
  let files = 0;
  for (const id of ids) {
    const { data: rows } = await admin.from('photos').select('path, thumb_path').eq('album_id', id);
    const paths = (rows || []).flatMap((r) => [r.path, r.thumb_path]).filter(Boolean);
    for (let i = 0; i < paths.length; i += 100) {
      const { error } = await admin.storage.from('photos').remove(paths.slice(i, i + 100));
      if (error) throw new Error(`Could not delete files: ${error.message}`);
    }
    files += paths.length;
    // Anything left in the album's folder (e.g. an upload that never got a row).
    const { data: left } = await admin.storage.from('photos').list(id, { limit: 1000 });
    const leftovers = (left || []).map((f) => `${id}/${f.name}`);
    if (leftovers.length) await admin.storage.from('photos').remove(leftovers);
    const { error } = await admin.from('photo_albums').delete().eq('id', id);
    if (error) throw new Error(error.message);
  }
  return files;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const body = await req.json().catch(() => ({}));
    let viaKey = false;
    if (body?.key) {
      const { data } = await admin.from('app_secrets').select('value').eq('name', 'photo_cleanup_key').maybeSingle();
      viaKey = !!data?.value && data.value === String(body.key);
    }
    const isAdmin = viaKey ? false : await callerIsAdmin(req);
    if (!viaKey && !isAdmin) return json({ error: 'Not allowed.' }, 403);

    if (body?.action === 'announce') {
      if (!isAdmin) return json({ error: 'Not allowed.' }, 403);
      const { data: a } = await admin.from('photo_albums').select('*').eq('id', String(body.album_id || '')).maybeSingle();
      if (!a) return json({ error: 'Album not found.' }, 404);
      if (!a.published) return json({ error: 'Publish the album first.' }, 400);
      const sent = await sendPhotoEmails('new', a, await albumFamilies(a));
      await admin.from('photo_albums').update({ announced_at: new Date().toISOString() }).eq('id', a.id);
      return json({ ok: true, sent });
    }

    if (body?.album_id) {
      const files = await removeAlbums([String(body.album_id)]);
      return json({ ok: true, albums: 1, files });
    }
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Edmonton' });
    // A reminder problem must not stop old albums from being deleted.
    let reminders: number | string = 0;
    try {
      reminders = await sendReminders(today);
    } catch (e) {
      console.error('reminders', e);
      reminders = `failed: ${(e as Error)?.message || e}`;
    }
    const { data: expired } = await admin.from('photo_albums').select('id').lt('expires_on', today);
    const ids = (expired || []).map((a) => a.id);
    const files = ids.length ? await removeAlbums(ids) : 0;
    return json({ ok: true, albums: ids.length, files, reminders });
  } catch (e) {
    console.error(e);
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
