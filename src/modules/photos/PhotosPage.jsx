import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Upload, Trash2, Eye, EyeOff, ChevronLeft, ChevronRight, Clock, X, Mail, Download, Users, Search } from 'lucide-react';
import { supabase } from '../../supabaseClient';
import { styles } from '../../lib/uiStyles';
import { todayISO, addDaysISO } from '../../lib/billingDates';
import Modal from '../../components/Modal';
import Field from '../../components/Field';
import { askConfirm } from '../../lib/dialogs';
import { BUCKET, FREE_STORAGE_BYTES, KEEP_DAYS, mb, shrinkPhoto, signedUrls, daysLeft, queuePhotoEmails } from '../../lib/photos';
import { PARENT_ORIGIN } from '../../lib/parentPortal';

const PHOTOS_LINK = `${PARENT_ORIGIN}/?tab=photos`;

// Admin: photo albums for the parent portal. Photos are shrunk in the browser
// before upload. Albums are kept 30 days (counted from publishing), then a
// daily job deletes them (edge function photo-cleanup).
const fmtDay = (iso) => (iso ? new Date(iso + 'T00:00:00').toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric' }) : '');

export default function PhotosPage() {
  const [albums, setAlbums] = useState([]);
  const [photos, setPhotos] = useState([]);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState(null);
  const [edit, setEdit] = useState(null);
  const [flash, setFlash] = useState('');
  const today = todayISO();

  async function load() {
    const [a, p, e] = await Promise.all([
      supabase.from('photo_albums').select('*').order('album_date', { ascending: false }).order('created_at', { ascending: false }),
      supabase.from('photos').select('*').order('created_at'),
      supabase.from('events').select('id, title, start_date').order('start_date', { ascending: false }).limit(40),
    ]);
    setAlbums(a.data || []);
    setPhotos(p.data || []);
    setEvents(e.data || []);
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  const byAlbum = useMemo(() => {
    const m = {};
    photos.forEach((p) => { (m[p.album_id] ||= []).push(p); });
    return m;
  }, [photos]);
  const usedBytes = photos.reduce((t, p) => t + Number(p.bytes || 0) + Number(p.thumb_bytes || 0), 0);
  const usedPct = Math.min(100, (usedBytes / FREE_STORAGE_BYTES) * 100);

  async function saveAlbum() {
    const f = edit;
    if (!f.title.trim()) return setEdit({ ...f, msg: 'Give the album a name.' });
    const row = { title: f.title.trim(), album_date: f.album_date || today, event_id: f.event_id || null, note: f.note?.trim() || null };
    const res = f.id
      ? await supabase.from('photo_albums').update(row).eq('id', f.id).select().single()
      : await supabase.from('photo_albums').insert(row).select().single();
    if (res.error) return setEdit({ ...f, msg: res.error.message });
    setEdit(null);
    await load();
    if (!f.id) setOpenId(res.data.id);
  }

  const current = albums.find((a) => a.id === openId);
  if (current) {
    return (
      <AlbumDetail
        album={current}
        photos={byAlbum[current.id] || []}
        events={events}
        today={today}
        onBack={() => { setOpenId(null); setFlash(''); }}
        onEdit={() => setEdit({ ...current, msg: '' })}
        reload={load}
        onDeleted={(msg) => { setOpenId(null); setFlash(msg); load(); }}
        editModal={edit && <AlbumForm f={edit} setF={setEdit} events={events} onSave={saveAlbum} />}
      />
    );
  }

  return (
    <>
      <div style={styles.header}>
        <div>
          <h1 style={styles.title}>Photos</h1>
          <p style={styles.subtitle}>Albums for the parent portal. Photos are made smaller when you upload them. Each album is kept {KEEP_DAYS} days after you publish it, then deleted automatically.</p>
        </div>
        <button className="dp-btn dp-btn-primary" onClick={() => setEdit({ title: '', album_date: today, event_id: '', note: '', msg: '' })}><Plus size={15} /> New album</button>
      </div>
      {flash && <p style={{ background: 'var(--dp-success-tint)', color: 'var(--dp-success)', padding: '8px 12px', borderRadius: 6, fontSize: 13, margin: '0 0 12px' }}>{flash}</p>}

      <div data-testid="photo-usage" style={{ ...styles.card, padding: 16, marginBottom: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 8 }}>
          <div style={{ fontWeight: 600 }}>Storage used by photos</div>
          <div style={{ fontSize: 13, color: 'var(--dp-ink-soft)' }}>{photos.length} photo{photos.length === 1 ? '' : 's'} in {albums.length} album{albums.length === 1 ? '' : 's'}</div>
        </div>
        <div style={{ fontSize: 22, fontWeight: 700, margin: '6px 0' }}>{mb(usedBytes)} <span style={{ fontSize: 14, fontWeight: 500, color: 'var(--dp-ink-soft)' }}>of 1 GB free</span></div>
        <div style={{ height: 8, background: 'var(--dp-canvas)', borderRadius: 99, overflow: 'hidden' }}>
          <div style={{ width: `${Math.max(usedPct, usedBytes ? 1 : 0)}%`, height: '100%', background: usedPct > 80 ? 'var(--dp-danger)' : usedPct > 50 ? 'var(--dp-warning)' : 'var(--dp-success)' }} />
        </div>
        <div style={{ fontSize: 12.5, color: 'var(--dp-ink-faint)', marginTop: 6 }}>
          About 0.3 MB per photo, so roughly {Math.max(0, Math.floor((FREE_STORAGE_BYTES - usedBytes) / (0.33 * 1024 * 1024))).toLocaleString()} more photos fit. Parents viewing and downloading also counts toward the plan's monthly 5 GB transfer.
        </div>
      </div>

      {loading ? <p style={{ color: 'var(--dp-ink-soft)' }}>Loading…</p> : albums.length === 0 ? (
        <div style={{ ...styles.card, padding: 24, color: 'var(--dp-ink-soft)' }}>No albums yet. Make one with “New album”.</div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 12 }}>
          {albums.map((a) => {
            const list = byAlbum[a.id] || [];
            const size = list.reduce((t, p) => t + Number(p.bytes || 0) + Number(p.thumb_bytes || 0), 0);
            const left = daysLeft(a.expires_on, today);
            return (
              <button key={a.id} data-album={a.title} onClick={() => setOpenId(a.id)} style={{ ...styles.card, textAlign: 'left', padding: 0, cursor: 'pointer', fontFamily: 'inherit' }}>
                <Cover photo={list[0]} />
                <div style={{ padding: '10px 14px 12px' }}>
                  <div style={{ fontWeight: 600, fontSize: 15 }}>{a.title}</div>
                  <div style={{ fontSize: 12.5, color: 'var(--dp-ink-soft)', margin: '2px 0 6px' }}>{fmtDay(a.album_date)} · {list.length} photo{list.length === 1 ? '' : 's'} · {mb(size)}</div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', fontSize: 12 }}>
                    <StatusTag published={a.published} />
                    {a.audience === 'selected' && <span style={{ background: 'var(--dp-warning-tint)', color: 'var(--dp-warning)', borderRadius: 999, padding: '1px 8px', fontWeight: 600 }}>Picked families</span>}
                    <span style={{ color: left <= 3 ? 'var(--dp-danger)' : 'var(--dp-ink-faint)' }}><Clock size={12} style={{ verticalAlign: -2 }} /> deletes {fmtDay(a.expires_on)}{left >= 0 ? ` (${left} day${left === 1 ? '' : 's'})` : ''}</span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
      {edit && <AlbumForm f={edit} setF={setEdit} events={events} onSave={saveAlbum} />}
    </>
  );
}

function StatusTag({ published }) {
  return published
    ? <span style={{ background: 'var(--dp-success-tint)', color: 'var(--dp-success)', borderRadius: 999, padding: '1px 8px', fontWeight: 600 }}>Parents can see</span>
    : <span style={{ background: 'var(--dp-canvas)', color: 'var(--dp-ink-soft)', borderRadius: 999, padding: '1px 8px', fontWeight: 600 }}>Draft — hidden</span>;
}

function Cover({ photo }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let live = true;
    if (photo) signedUrls([photo.thumb_path]).then((m) => live && setUrl(m[photo.thumb_path]));
    return () => { live = false; };
  }, [photo?.thumb_path]);
  return (
    <div style={{ height: 140, background: 'var(--dp-canvas)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--dp-ink-faint)', fontSize: 13 }}>
      {url ? <img src={url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} /> : photo ? '' : 'No photos yet'}
    </div>
  );
}

function AlbumForm({ f, setF, events, onSave }) {
  return (
    <Modal title={f.id ? 'Edit album' : 'New album'} maxWidth={460} onClose={() => setF(null)}
      footer={<><button className="dp-btn" onClick={() => setF(null)}>Cancel</button><button className="dp-btn dp-btn-primary" onClick={onSave}>{f.id ? 'Save' : 'Create album'}</button></>}>
      <Field label="Album name" required>
        <input className="dp-input" style={{ width: '100%' }} value={f.title} placeholder="Christmas Party 2026" onChange={(e) => setF({ ...f, title: e.target.value })} />
      </Field>
      <Field label="Date">
        <input type="date" className="dp-input" value={f.album_date || ''} onChange={(e) => setF({ ...f, album_date: e.target.value })} />
      </Field>
      <Field label="Event (optional)">
        <select className="dp-select" style={{ width: '100%' }} value={f.event_id || ''} onChange={(e) => {
          const ev = events.find((x) => x.id === e.target.value);
          setF({ ...f, event_id: e.target.value, title: f.title || ev?.title || '', album_date: ev?.start_date && !f.id ? ev.start_date : f.album_date });
        }}>
          <option value="">— None —</option>
          {events.map((e) => <option key={e.id} value={e.id}>{e.title}{e.start_date ? ` (${e.start_date})` : ''}</option>)}
        </select>
      </Field>
      <Field label="Note for parents (optional)">
        <textarea className="dp-input" rows={2} style={{ width: '100%', resize: 'vertical' }} value={f.note || ''} onChange={(e) => setF({ ...f, note: e.target.value })} />
      </Field>
      {f.msg && <p style={{ color: 'var(--dp-danger)', fontSize: 13, margin: 0 }}>{f.msg}</p>}
    </Modal>
  );
}

function AlbumDetail({ album, photos, events, today, onBack, onEdit, reload, onDeleted, editModal }) {
  const [urls, setUrls] = useState({});
  const [progress, setProgress] = useState(null); // { done, total, failed: [] }
  const [msg, setMsg] = useState('');
  const [view, setView] = useState(null);
  const [families, setFamilies] = useState(null); // families with a portal login
  const [views, setViews] = useState([]);
  const [publishing, setPublishing] = useState(null); // { email, remind, busy }
  const [showWho, setShowWho] = useState(false);
  const [picks, setPicks] = useState(null); // customer ids chosen for an "Only families I pick" album
  const [audEdit, setAudEdit] = useState(null); // { audience, picks:Set, q, busy }
  const fileRef = useRef(null);
  async function loadPicks() {
    const { data } = await supabase.from('photo_album_families').select('customer_id').eq('album_id', album.id);
    setPicks(new Set((data || []).map((r) => r.customer_id)));
  }
  useEffect(() => {
    supabase.rpc('photo_portal_families').then(({ data }) => setFamilies(data || []));
    supabase.from('photo_album_views').select('*').eq('album_id', album.id).then(({ data }) => setViews(data || []));
    loadPicks();
  }, [album.id]);
  const selectedOnly = album.audience === 'selected';
  // The families who can see this album (and get its emails).
  const audience = (families || []).filter((f) => !selectedOnly || picks?.has(f.customer_id));

  async function saveAudience() {
    const f = audEdit;
    if (f.audience === 'selected' && !f.picks.size) return setAudEdit({ ...f, msg: 'Pick at least one family.' });
    setAudEdit({ ...f, busy: true });
    const { error } = await supabase.from('photo_albums').update({ audience: f.audience }).eq('id', album.id);
    if (!error) {
      await supabase.from('photo_album_families').delete().eq('album_id', album.id);
      if (f.audience === 'selected') await supabase.from('photo_album_families').insert([...f.picks].map((id) => ({ album_id: album.id, customer_id: id })));
    }
    if (error) return setAudEdit({ ...f, busy: false, msg: error.message });
    setAudEdit(null);
    await loadPicks();
    setMsg(f.audience === 'selected' ? `Only ${f.picks.size} famil${f.picks.size === 1 ? 'y' : 'ies'} can see this album.` : 'Every family with a portal login can see this album.');
    reload();
  }
  const size = photos.reduce((t, p) => t + Number(p.bytes || 0) + Number(p.thumb_bytes || 0), 0);
  const left = daysLeft(album.expires_on, today);
  const ev = events.find((e) => e.id === album.event_id);

  useEffect(() => {
    const need = photos.map((p) => p.thumb_path).filter((p) => !urls[p]);
    if (need.length) signedUrls(need).then((m) => setUrls((u) => ({ ...u, ...m })));
  }, [photos]);

  async function upload(fileList) {
    const files = [...fileList].filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|heic|heif|webp)$/i.test(f.name));
    if (!files.length) return;
    const failed = [];
    setMsg('');
    setProgress({ done: 0, total: files.length, failed });
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      try {
        const { full, thumb } = await shrinkPhoto(file);
        const id = crypto.randomUUID();
        const path = `${album.id}/${id}.jpg`;
        const thumbPath = `${album.id}/${id}_t.jpg`;
        const up1 = await supabase.storage.from(BUCKET).upload(path, full.blob, { contentType: 'image/jpeg', upsert: false });
        if (up1.error) throw up1.error;
        const up2 = await supabase.storage.from(BUCKET).upload(thumbPath, thumb.blob, { contentType: 'image/jpeg', upsert: false });
        if (up2.error) { await supabase.storage.from(BUCKET).remove([path]); throw up2.error; }
        const { error } = await supabase.from('photos').insert({ album_id: album.id, path, thumb_path: thumbPath, file_name: file.name, width: full.width, height: full.height, bytes: full.blob.size, thumb_bytes: thumb.blob.size });
        if (error) { await supabase.storage.from(BUCKET).remove([path, thumbPath]); throw error; }
      } catch (e) {
        failed.push(`${file.name}: ${e.message || e}`);
      }
      setProgress({ done: i + 1, total: files.length, failed });
    }
    setProgress(null);
    setMsg(failed.length ? `Uploaded ${files.length - failed.length} of ${files.length}. Not uploaded — ${failed.join('; ')}` : `Uploaded ${files.length} photo${files.length === 1 ? '' : 's'}.`);
    if (fileRef.current) fileRef.current.value = '';
    reload();
  }

  async function hide() {
    const { error } = await supabase.from('photo_albums').update({ published: false }).eq('id', album.id);
    if (error) return setMsg(error.message);
    setMsg('Hidden from parents.');
    reload();
  }

  async function publish() {
    const f = publishing;
    const wasPublished = album.published;
    setPublishing({ ...f, busy: true });
    const patch = wasPublished ? { remind: f.remind } : { published: true, published_at: new Date().toISOString(), expires_on: addDaysISO(today, KEEP_DAYS), remind: f.remind };
    const { error } = await supabase.from('photo_albums').update(patch).eq('id', album.id);
    if (error) { setPublishing({ ...f, busy: false }); return setMsg(error.message); }
    let sent = 0;
    if (f.email) {
      try {
        sent = await queuePhotoEmails('new', { ...album, ...patch }, audience, PHOTOS_LINK);
        await supabase.from('photo_albums').update({ announced_at: new Date().toISOString() }).eq('id', album.id);
      } catch (e) {
        setPublishing(null);
        reload();
        return setMsg(`Published, but the email couldn't be sent: ${e.message}`);
      }
    }
    setPublishing(null);
    setMsg(`${wasPublished ? 'Saved' : `Published — parents can see it until ${fmtDay(patch.expires_on)}`}.${sent ? ` Emailing ${sent} famil${sent === 1 ? 'y' : 'ies'} (see Email → history).` : ''}`);
    reload();
  }

  async function keepLonger() {
    const until = addDaysISO(today, KEEP_DAYS);
    const { error } = await supabase.from('photo_albums').update({ expires_on: until }).eq('id', album.id);
    if (error) return setMsg(error.message);
    setMsg(`Kept until ${fmtDay(until)}.`);
    reload();
  }

  async function deletePhoto(p) {
    await supabase.storage.from(BUCKET).remove([p.path, p.thumb_path]);
    await supabase.from('photos').delete().eq('id', p.id);
    setView(null);
    reload();
  }

  async function deleteAlbum() {
    const { data, error } = await supabase.functions.invoke('photo-cleanup', { body: { album_id: album.id } });
    if (error || data?.error) return setMsg(`Could not delete: ${data?.error || error.message}`);
    onDeleted(`Deleted “${album.title}” and its ${photos.length} photo${photos.length === 1 ? '' : 's'}.`);
  }

  const vIdx = view ? photos.findIndex((p) => p.id === view) : -1;
  const viewing = vIdx >= 0 ? photos[vIdx] : null;
  useEffect(() => {
    if (!viewing) return;
    const need = [viewing.path, photos[vIdx + 1]?.path, photos[vIdx - 1]?.path].filter((p) => p && !urls[p]);
    if (need.length) signedUrls(need).then((m) => setUrls((u) => ({ ...u, ...m })));
  }, [viewing?.id]);
  const go = (step) => { const i = Math.min(photos.length - 1, Math.max(0, vIdx + step)); if (photos[i]) setView(photos[i].id); };
  const touch = useRef(null);
  const [drag, setDrag] = useState(0);
  useEffect(() => {
    if (!viewing) return undefined;
    const onKey = (e) => { if (e.key === 'ArrowRight') go(1); else if (e.key === 'ArrowLeft') go(-1); else if (e.key === 'Escape') setView(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewing?.id, photos.length]);

  return (
    <>
      <button className="dp-btn" style={{ marginBottom: 12 }} onClick={onBack}><ChevronLeft size={15} /> All albums</button>
      <div style={styles.header}>
        <div>
          <h1 style={styles.title}>{album.title}</h1>
          <p style={styles.subtitle}>
            {fmtDay(album.album_date)}{ev ? ` · ${ev.title}` : ''} · {photos.length} photo{photos.length === 1 ? '' : 's'} · {mb(size)}
          </p>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 6, fontSize: 12.5 }}>
            <StatusTag published={album.published} />
            <span style={{ color: left <= 3 ? 'var(--dp-danger)' : 'var(--dp-ink-soft)' }}>
              <Clock size={12} style={{ verticalAlign: -2 }} /> {album.published ? 'Deletes' : 'Draft deletes'} on {fmtDay(album.expires_on)} ({left} day{left === 1 ? '' : 's'})
            </span>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="dp-btn" onClick={onEdit}>Edit</button>
          <button className="dp-btn" onClick={keepLonger} title={`Keep ${KEEP_DAYS} days from today`}><Clock size={14} /> Keep {KEEP_DAYS} more days</button>
          {album.published && !album.announced_at && <button className="dp-btn" onClick={() => setPublishing({ email: true, remind: album.remind !== false })}><Mail size={14} /> Email parents</button>}
          <button className={album.published ? 'dp-btn' : 'dp-btn dp-btn-primary'} disabled={!album.published && (!photos.length || (selectedOnly && !picks?.size))} title={selectedOnly && !picks?.size ? 'Pick the families first' : undefined} onClick={async () => {
            if (album.published) { if (await askConfirm('Parents won’t see this album until you publish it again.', { title: 'Hide from parents?', confirmLabel: 'Hide' })) hide(); }
            else setPublishing({ email: true, remind: true });
          }}>
            {album.published ? <><EyeOff size={14} /> Hide from parents</> : <><Eye size={14} /> Publish to parents</>}
          </button>
          <button className="dp-btn dp-btn-danger" onClick={async () => { if (await askConfirm(`“${album.title}” and all ${photos.length} photos will be deleted for good.`, { title: 'Delete this album?', confirmLabel: 'Delete', danger: true })) deleteAlbum(); }}><Trash2 size={14} /> Delete album</button>
        </div>
      </div>
      {album.note && <p style={{ fontSize: 13.5, color: 'var(--dp-ink-soft)', margin: '-6px 0 12px' }}>Note for parents: {album.note}</p>}
      <div data-testid="album-audience" style={{ ...styles.card, padding: '10px 16px', marginBottom: 14, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <Users size={16} color="var(--dp-ink-soft)" />
        <span style={{ fontSize: 14, flex: 1, minWidth: 220 }}>
          <b>Who can see it:</b>{' '}
          {selectedOnly
            ? (picks?.size ? <>Only {picks.size} famil{picks.size === 1 ? 'y' : 'ies'} — {(families || []).filter((f) => picks.has(f.customer_id)).map((f) => f.name).join(', ')}</> : <span style={{ color: 'var(--dp-danger)' }}>Only families you pick — none picked yet</span>)
            : <>All families with a portal login{families ? ` (${families.length})` : ''}</>}
        </span>
        <button className="dp-btn" onClick={() => setAudEdit({ audience: album.audience || 'all', picks: new Set(picks || []), q: '', msg: '' })}>Change</button>
      </div>
      {audEdit && (
        <Modal title="Who can see this album?" maxWidth={520} onClose={() => !audEdit.busy && setAudEdit(null)}
          footer={<><button className="dp-btn" disabled={audEdit.busy} onClick={() => setAudEdit(null)}>Cancel</button><button className="dp-btn dp-btn-primary" disabled={audEdit.busy} onClick={saveAudience}>{audEdit.busy ? 'Saving…' : 'Save'}</button></>}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14, marginBottom: 6 }}>
            <input type="radio" checked={audEdit.audience === 'all'} onChange={() => setAudEdit({ ...audEdit, audience: 'all', msg: '' })} /> All families with a portal login
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14, marginBottom: 10 }}>
            <input type="radio" checked={audEdit.audience === 'selected'} onChange={() => setAudEdit({ ...audEdit, audience: 'selected', msg: '' })} /> Only families I pick
          </label>
          {audEdit.audience === 'selected' && (() => {
            const q = audEdit.q.trim().toLowerCase();
            const list = (families || []).filter((f) => !q || `${f.name} ${f.kids || ''}`.toLowerCase().includes(q)).sort((a, b) => (audEdit.picks.has(b.customer_id) - audEdit.picks.has(a.customer_id)) || String(a.name).localeCompare(String(b.name)));
            const toggle = (id) => { const n = new Set(audEdit.picks); if (n.has(id)) n.delete(id); else n.add(id); setAudEdit({ ...audEdit, picks: n, msg: '' }); };
            return (
              <>
                <div style={{ position: 'relative', marginBottom: 8 }}>
                  <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--dp-ink-faint)' }} />
                  <input className="dp-input" type="search" placeholder="Search family or child name" value={audEdit.q} onChange={(e) => setAudEdit({ ...audEdit, q: e.target.value })} style={{ width: '100%', paddingLeft: 30 }} />
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--dp-ink-soft)', marginBottom: 6 }}>{audEdit.picks.size} picked</div>
                <div data-testid="family-picker" style={{ maxHeight: 300, overflowY: 'auto', border: '1px solid var(--dp-line)', borderRadius: 8 }}>
                  {list.map((f) => (
                    <label key={f.customer_id} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '8px 10px', borderBottom: '1px solid var(--dp-line)', cursor: 'pointer', background: audEdit.picks.has(f.customer_id) ? 'var(--dp-success-tint)' : '#fff' }}>
                      <input type="checkbox" checked={audEdit.picks.has(f.customer_id)} onChange={() => toggle(f.customer_id)} style={{ marginTop: 3 }} />
                      <span style={{ fontSize: 14 }}>{f.name}{f.kids && <div style={{ fontSize: 12.5, color: 'var(--dp-ink-soft)' }}>{f.kids}</div>}</span>
                    </label>
                  ))}
                  {!list.length && <div style={{ padding: 12, fontSize: 13, color: 'var(--dp-ink-faint)' }}>No matching families.</div>}
                </div>
                <div style={{ fontSize: 12, color: 'var(--dp-ink-faint)', marginTop: 6 }}>Only families with a parent portal login are listed — others can’t see albums.</div>
              </>
            );
          })()}
          {audEdit.msg && <p style={{ color: 'var(--dp-danger)', fontSize: 13, margin: '8px 0 0' }}>{audEdit.msg}</p>}
          {album.published && <p style={{ fontSize: 12.5, color: 'var(--dp-ink-soft)', margin: '8px 0 0' }}>This album is already published — the change applies right away. Newly added families aren’t emailed automatically.</p>}
        </Modal>
      )}
      {album.published && (() => {
        const fam = audience;
        const byFam = Object.fromEntries(views.map((v) => [v.customer_id, v]));
        const opened = fam.filter((f) => byFam[f.customer_id]).length;
        const dl = fam.filter((f) => byFam[f.customer_id]?.downloaded_at).length;
        const rows = [...fam].sort((x, y) => (byFam[y.customer_id]?.downloaded_at ? 2 : byFam[y.customer_id] ? 1 : 0) - (byFam[x.customer_id]?.downloaded_at ? 2 : byFam[x.customer_id] ? 1 : 0) || String(x.name).localeCompare(String(y.name)));
        return (
          <div data-testid="album-views" style={{ ...styles.card, padding: '12px 16px', marginBottom: 14 }}>
            <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ fontSize: 14 }}><Eye size={14} style={{ verticalAlign: -2 }} /> Opened by <b>{opened}</b> of {fam.length} families</span>
              <span style={{ fontSize: 14 }}><Download size={14} style={{ verticalAlign: -2 }} /> Downloaded by <b>{dl}</b></span>
              <span style={{ fontSize: 12.5, color: 'var(--dp-ink-faint)' }}>
                {album.announced_at ? `Emailed ${new Date(album.announced_at).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' })}` : 'Not emailed'}
                {' · '}
                {album.reminded_at ? `Reminder sent ${new Date(album.reminded_at).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' })}` : album.remind ? `Reminder ${fmtDay(addDaysISO(album.expires_on, -3))} to families who haven't downloaded` : 'No reminder'}
              </span>
              <label style={{ fontSize: 12.5, display: 'flex', gap: 5, alignItems: 'center', color: 'var(--dp-ink-soft)' }}>
                <input type="checkbox" checked={album.remind !== false} disabled={!!album.reminded_at} onChange={async (e) => { await supabase.from('photo_albums').update({ remind: e.target.checked }).eq('id', album.id); reload(); }} /> Send reminder
              </label>
              <button className="dp-btn" style={{ padding: '3px 10px', fontSize: 12.5, marginLeft: 'auto' }} onClick={() => setShowWho(!showWho)}>{showWho ? 'Hide list' : 'Who opened'}</button>
            </div>
            {showWho && (
              <div style={{ marginTop: 10, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: '4px 16px', fontSize: 13 }}>
                {rows.map((f) => {
                  const v = byFam[f.customer_id];
                  return (
                    <div key={f.customer_id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, borderBottom: '1px solid var(--dp-line)', padding: '3px 0' }}>
                      <span>{f.name}</span>
                      <span style={{ color: v?.downloaded_at ? 'var(--dp-success)' : v ? 'var(--dp-ink-soft)' : 'var(--dp-ink-faint)', whiteSpace: 'nowrap' }}>{v?.downloaded_at ? 'Downloaded' : v ? 'Opened' : 'Not yet'}</span>
                    </div>
                  );
                })}
                {!rows.length && <span style={{ color: 'var(--dp-ink-faint)' }}>{selectedOnly ? 'No families picked.' : 'No families have a portal login yet.'}</span>}
              </div>
            )}
          </div>
        );
      })()}
      {publishing && (
        <Modal title={album.published ? 'Email parents' : 'Publish to parents'} maxWidth={460} onClose={() => !publishing.busy && setPublishing(null)}
          footer={<><button className="dp-btn" disabled={publishing.busy} onClick={() => setPublishing(null)}>Cancel</button><button className="dp-btn dp-btn-primary" disabled={publishing.busy || (album.published && !publishing.email)} onClick={publish}>{publishing.busy ? 'Working…' : album.published ? 'Send email' : 'Publish'}</button></>}>
          {!album.published && <p style={{ fontSize: 14, margin: '0 0 12px' }}>Logged-in parents will be able to see and download these {photos.length} photos until <b>{fmtDay(addDaysISO(today, KEEP_DAYS))}</b> ({KEEP_DAYS} days). Then the album is deleted.</p>}
          <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 14, marginBottom: 10 }}>
            <input type="checkbox" checked={publishing.email} onChange={(e) => setPublishing({ ...publishing, email: e.target.checked })} style={{ marginTop: 3 }} />
            <span>Email parents now<div style={{ fontSize: 12.5, color: 'var(--dp-ink-soft)' }}>{families ? `${audience.filter((f) => f.email).length} ${selectedOnly ? 'picked ' : ''}famil${audience.filter((f) => f.email).length === 1 ? 'y' : 'ies'}${selectedOnly ? '' : ' with a portal login'}` : 'Loading families…'} — one email each, with a link to the Photos tab.</div></span>
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 14 }}>
            <input type="checkbox" checked={publishing.remind} onChange={(e) => setPublishing({ ...publishing, remind: e.target.checked })} style={{ marginTop: 3 }} />
            <span>Remind 3 days before it's deleted<div style={{ fontSize: 12.5, color: 'var(--dp-ink-soft)' }}>Only to families who haven't downloaded yet.</div></span>
          </label>
        </Modal>
      )}
      {msg && <p style={{ background: msg.startsWith('Could') || msg.includes('Not uploaded') ? 'var(--dp-warning-tint)' : 'var(--dp-success-tint)', color: msg.startsWith('Could') || msg.includes('Not uploaded') ? 'var(--dp-warning)' : 'var(--dp-success)', padding: '8px 12px', borderRadius: 6, fontSize: 13, margin: '0 0 12px' }}>{msg}</p>}

      <div style={{ ...styles.card, padding: 16, marginBottom: 14, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <input ref={fileRef} type="file" accept="image/*" multiple style={{ display: 'none' }} onChange={(e) => upload(e.target.files)} />
        <button className="dp-btn dp-btn-primary" disabled={!!progress} onClick={() => fileRef.current?.click()}><Upload size={15} /> Add photos</button>
        {progress ? (
          <div style={{ flex: 1, minWidth: 200 }}>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Uploading {progress.done} of {progress.total}… keep this page open.</div>
            <div style={{ height: 6, background: 'var(--dp-canvas)', borderRadius: 99, overflow: 'hidden' }}>
              <div style={{ width: `${(progress.done / progress.total) * 100}%`, height: '100%', background: 'var(--dp-success)' }} />
            </div>
          </div>
        ) : (
          <span style={{ fontSize: 13, color: 'var(--dp-ink-soft)' }}>Pick many at once. Each photo is resized to 1600px (about 0.3 MB) before it’s uploaded.</span>
        )}
      </div>

      {photos.length === 0 ? (
        <div style={{ ...styles.card, padding: 24, color: 'var(--dp-ink-soft)' }}>No photos yet.</div>
      ) : (
        <div data-testid="admin-photo-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: 8 }}>
          {photos.map((p) => (
            <button key={p.id} onClick={() => setView(p.id)} style={{ position: 'relative', padding: 0, border: '1px solid var(--dp-line)', borderRadius: 8, overflow: 'hidden', aspectRatio: '1 / 1', background: 'var(--dp-canvas)', cursor: 'pointer' }}>
              {urls[p.thumb_path] && <img src={urls[p.thumb_path]} alt={p.file_name || ''} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
            </button>
          ))}
        </div>
      )}

      {viewing && (
        <div onClick={() => { if (!drag) setView(null); }}
          onTouchStart={(e) => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, dx: 0 }; setDrag(0); }}
          onTouchMove={(e) => { if (!touch.current) return; const dx = e.touches[0].clientX - touch.current.x; if (Math.abs(dx) > Math.abs(e.touches[0].clientY - touch.current.y)) { touch.current.dx = dx; setDrag(dx); } }}
          onTouchEnd={() => { const dx = touch.current?.dx || 0; if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); touch.current = null; setDrag(0); }}
          style={{ touchAction: 'pan-y', position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', zIndex: 200, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <img key={viewing.id} src={urls[viewing.path] || urls[viewing.thumb_path]} alt="" draggable={false} onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: '100%', maxHeight: '80vh', borderRadius: 6, transform: `translateX(${drag}px)`, transition: drag ? 'none' : 'transform 0.2s', userSelect: 'none' }} />
          <div onClick={(e) => e.stopPropagation()} style={{ display: 'flex', gap: 8, marginTop: 12, alignItems: 'center' }}>
            <button className="dp-btn" disabled={vIdx === 0} aria-label="Previous" onClick={() => go(-1)}><ChevronLeft size={16} /></button>
            <span style={{ color: '#fff', fontSize: 13, minWidth: 50, textAlign: 'center' }}>{vIdx + 1} / {photos.length}</span>
            <button className="dp-btn" disabled={vIdx === photos.length - 1} aria-label="Next" onClick={() => go(1)}><ChevronRight size={16} /></button>
            <button className="dp-btn dp-btn-danger" onClick={() => deletePhoto(viewing)}><Trash2 size={14} /> Delete photo</button>
            <button className="dp-btn" onClick={() => setView(null)}><X size={14} /> Close</button>
          </div>
        </div>
      )}

      {editModal}
    </>
  );
}
