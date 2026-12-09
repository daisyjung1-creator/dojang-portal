import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, X, Clock } from 'lucide-react';
import { supabase } from '../../supabaseClient';
import { todayISO } from '../../lib/billingDates';
import { signedUrls, savePhoto, makeZip, downloadBlob, safeFileName, mb, daysLeft } from '../../lib/photos';

// Parent portal: photo albums the dojang published (each one is up for 30
// days). View, save one photo, or download the whole album as a .zip.
const C = { ink: 'var(--dp-ink)', soft: 'var(--dp-ink-soft)', faint: 'var(--dp-ink-faint)', line: 'var(--dp-line)', bg: 'var(--dp-canvas)', green: 'var(--dp-success)', amber: 'var(--dp-warning)' };
const card = { background: '#fff', border: `1px solid ${C.line}`, borderRadius: 12, overflow: 'hidden' };
const btn = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44, boxSizing: 'border-box', padding: '8px 16px', borderRadius: 10, border: `1px solid ${C.line}`, background: '#fff', color: C.ink, fontSize: 15, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' };
const primary = { ...btn, background: C.ink, borderColor: C.ink, color: '#fff' };
const fday = (iso) => new Date(iso + 'T00:00:00').toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric' });

// Tell the dojang this family opened / downloaded an album (ignored in the admin preview).
const seen = (albumId, download = false) => supabase.rpc('photo_album_seen', { p_album: albumId, p_download: download }).then(() => {}, () => {});

// Albums parents can see right now (the database also enforces this).
export async function loadOpenAlbums() {
  const today = todayISO();
  const { data } = await supabase.from('photo_albums').select('*').eq('published', true).gte('expires_on', today).order('album_date', { ascending: false });
  return data || [];
}

export default function ParentPhotos() {
  const [albums, setAlbums] = useState(null);
  const [photos, setPhotos] = useState({}); // album id -> rows
  const [urls, setUrls] = useState({});
  const [openId, setOpenId] = useState(null);
  const [view, setView] = useState(-1);
  const [zip, setZip] = useState(null); // { done, total } | { error }
  const today = todayISO();

  useEffect(() => {
    (async () => {
      const list = await loadOpenAlbums();
      setAlbums(list);
      if (!list.length) return;
      const { data } = await supabase.from('photos').select('*').in('album_id', list.map((a) => a.id)).order('created_at');
      const m = {};
      (data || []).forEach((p) => { (m[p.album_id] ||= []).push(p); });
      setPhotos(m);
      // covers first
      const covers = list.map((a) => m[a.id]?.[0]?.thumb_path).filter(Boolean);
      if (covers.length) setUrls(await signedUrls(covers));
    })();
  }, []);

  const album = albums?.find((a) => a.id === openId);
  const list = album ? photos[album.id] || [] : [];
  useEffect(() => {
    if (!album) return;
    seen(album.id);
    const need = list.map((p) => p.thumb_path).filter((p) => !urls[p]);
    if (need.length) signedUrls(need).then((m) => setUrls((u) => ({ ...u, ...m })));
  }, [openId]);
  const cur = view >= 0 ? list[view] : null;
  useEffect(() => {
    if (!cur) return;
    const need = [cur.path, list[view + 1]?.path, list[view - 1]?.path].filter((p) => p && !urls[p]);
    if (need.length) signedUrls(need).then((m) => setUrls((u) => ({ ...u, ...m })));
  }, [cur?.id]);
  const go = (step) => setView((v) => Math.min(list.length - 1, Math.max(0, v + step)));
  // Swipe left / right on phones; arrow keys on a computer.
  const touch = useRef(null);
  const [drag, setDrag] = useState(0);
  const onTouchStart = (e) => { const t = e.touches[0]; touch.current = { x: t.clientX, y: t.clientY, dx: 0 }; setDrag(0); };
  const onTouchMove = (e) => {
    if (!touch.current) return;
    const t = e.touches[0];
    const dx = t.clientX - touch.current.x;
    if (Math.abs(dx) > Math.abs(t.clientY - touch.current.y)) { touch.current.dx = dx; setDrag(dx); }
  };
  const onTouchEnd = () => {
    const dx = touch.current?.dx || 0;
    if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
    touch.current = null;
    setDrag(0);
  };
  useEffect(() => {
    if (!cur) return undefined;
    const onKey = (e) => {
      if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'Escape') setView(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cur?.id, list.length]);

  async function downloadAll() {
    const title = safeFileName(album.title, 'photos');
    try {
      setZip({ done: 0, total: list.length });
      const links = await signedUrls(list.map((p) => p.path));
      const files = [];
      for (let i = 0; i < list.length; i++) {
        const res = await fetch(links[list[i].path]);
        if (!res.ok) throw new Error('download failed');
        files.push({ name: `${title} ${String(i + 1).padStart(3, '0')}.jpg`, blob: await res.blob() });
        setZip({ done: i + 1, total: list.length });
      }
      downloadBlob(await makeZip(files), `${title}.zip`);
      seen(album.id, true);
      setZip(null);
    } catch {
      setZip({ error: 'The download stopped — please check your connection and try again.' });
    }
  }

  if (!albums) return <p style={{ color: C.soft }}>Loading…</p>;
  if (!albums.length) return <p style={{ color: C.soft, fontSize: 16 }}>No photos right now. When the dojang shares photos from an event, they’ll show here for 30 days.</p>;

  if (!album) {
    return (
      <div data-testid="parent-albums" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 14 }}>
        {albums.map((a) => {
          const ps = photos[a.id] || [];
          const cover = ps[0] && urls[ps[0].thumb_path];
          const left = daysLeft(a.expires_on, today);
          return (
            <button key={a.id} onClick={() => setOpenId(a.id)} style={{ ...card, padding: 0, textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit' }}>
              <div style={{ height: 160, background: C.bg }}>{cover && <img src={cover} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}</div>
              <div style={{ padding: '12px 14px' }}>
                <div style={{ fontSize: 17, fontWeight: 700, color: C.ink }}>{a.title}</div>
                <div style={{ fontSize: 14, color: C.soft, marginTop: 2 }}>{fday(a.album_date)} · {ps.length} photo{ps.length === 1 ? '' : 's'}</div>
                <div style={{ fontSize: 13, color: left <= 5 ? C.amber : C.faint, marginTop: 4 }}><Clock size={13} style={{ verticalAlign: -2 }} /> Available until {fday(a.expires_on)}</div>
              </div>
            </button>
          );
        })}
      </div>
    );
  }

  const size = list.reduce((t, p) => t + Number(p.bytes || 0), 0);
  return (
    <div>
      <button style={{ ...btn, marginBottom: 12 }} onClick={() => { setOpenId(null); setZip(null); }}><ChevronLeft size={18} /> All albums</button>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
        <div>
          <h2 style={{ fontSize: 22, margin: 0 }}>{album.title}</h2>
          <div style={{ fontSize: 14, color: C.soft, marginTop: 2 }}>{fday(album.album_date)} · {list.length} photos · available until {fday(album.expires_on)}</div>
          {album.note && <p style={{ fontSize: 15, margin: '8px 0 0' }}>{album.note}</p>}
        </div>
        <button style={primary} disabled={!!zip && !zip.error} onClick={downloadAll}>
          <Download size={18} /> {zip && !zip.error ? `Preparing ${zip.done} of ${zip.total}…` : `Download all (${mb(size)})`}
        </button>
      </div>
      {zip?.error && <p style={{ color: C.amber, fontSize: 14 }}>{zip.error}</p>}
      <p style={{ fontSize: 13.5, color: C.faint, margin: '0 0 10px' }}>Tap a photo to see it bigger and save it. These photos are for your family — please don’t post photos of other children online.</p>
      <div data-testid="parent-photo-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))', gap: 6 }}>
        {list.map((p, i) => (
          <button key={p.id} aria-label={`Photo ${i + 1}`} onClick={() => setView(i)} style={{ padding: 0, border: 'none', borderRadius: 6, overflow: 'hidden', aspectRatio: '1 / 1', background: C.bg, cursor: 'pointer' }}>
            {urls[p.thumb_path] && <img src={urls[p.thumb_path]} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
          </button>
        ))}
      </div>

      {cur && (
        <div role="dialog" aria-label={`Photo ${view + 1} of ${list.length}`} onClick={() => { if (!drag) setView(-1); }}
          onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} style={{ touchAction: 'pan-y', position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.92)', zIndex: 300, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 12 }}>
          <img key={cur.id} src={urls[cur.path] || urls[cur.thumb_path]} alt="" draggable={false} onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: '100%', maxHeight: '78vh', borderRadius: 6, transform: `translateX(${drag}px)`, transition: drag ? 'none' : 'transform 0.2s', userSelect: 'none' }} />
          <div style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12.5, marginTop: 8 }}>Swipe to see the next photo</div>
          <div onClick={(e) => e.stopPropagation()} style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 14, flexWrap: 'wrap', justifyContent: 'center' }}>
            <button style={btn} disabled={view === 0} aria-label="Previous" onClick={() => go(-1)}><ChevronLeft size={20} /></button>
            <span style={{ color: '#fff', fontSize: 14, minWidth: 60, textAlign: 'center' }}>{view + 1} / {list.length}</span>
            <button style={btn} disabled={view === list.length - 1} aria-label="Next" onClick={() => go(1)}><ChevronRight size={20} /></button>
            <button style={{ ...btn, fontWeight: 700 }} disabled={!urls[cur.path]} onClick={() => { seen(album.id, true); savePhoto(urls[cur.path], `${safeFileName(album.title)} ${String(view + 1).padStart(3, '0')}.jpg`); }}><Download size={18} /> Save</button>
            <button style={btn} aria-label="Close" onClick={() => setView(-1)}><X size={20} /></button>
          </div>
        </div>
      )}
    </div>
  );
}
