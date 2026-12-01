import React, { useEffect, useState } from 'react';
import { CalendarX, Award, Plus, Trash2 } from 'lucide-react';
import { supabase } from '../../supabaseClient';
import { styles } from '../../lib/uiStyles';
import { holidaysBetween } from '../../lib/holidays';
import { todayISO, addDaysISO } from '../../lib/billingDates';

// What families see in the parent portal's Calendar tab:
//  • Dojang closed — the holidays we always close (fixed, from lib/holidays)
//    plus extra closures added here (class_cancellations, the same as
//    Attendance → "No classes")
//  • Key dates — the belt test and published events (automatic) plus dates
//    added here (key_dates).

const fday = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const REASONS = ['Dojang event', 'Tournament', 'Belt testing', 'Weather', 'Master away', 'Other'];

export default function ClosuresKeyDates() {
  const today = todayISO();
  const until = addDaysISO(today, 365);
  const [extra, setExtra] = useState([]);
  const [keys, setKeys] = useState([]);
  const [classes, setClasses] = useState([]);
  const [f, setF] = useState(null); // new closure
  const [k, setK] = useState(null); // new key date
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    const [c, kd, cs] = await Promise.all([
      supabase.from('class_cancellations').select('*').gte('date', today).order('date'),
      supabase.from('key_dates').select('*').gte('date', today).order('date'),
      supabase.from('class_schedule').select('class_name').eq('active', true),
    ]);
    setExtra(c.data || []);
    setKeys(kd.data || []);
    setClasses([...new Set((cs.data || []).map((x) => x.class_name))].sort());
  }
  useEffect(() => {
    load();
  }, []);

  // One row per day from `from` to `to` (a break of several days).
  async function addClosure() {
    setErr('');
    if (!f.from) return setErr('Pick a date.');
    const to = f.to && f.to > f.from ? f.to : f.from;
    const reason = (f.reason === 'Other' ? f.other : f.reason).trim() || null;
    const rows = [];
    for (let d = f.from; d <= to && rows.length < 62; d = addDaysISO(d, 1)) rows.push({ date: d, class_name: f.all ? null : f.class_name, reason });
    setBusy(true);
    const { error } = await supabase.from('class_cancellations').insert(rows);
    setBusy(false);
    if (error) return setErr(error.message);
    setF(null);
    load();
  }
  async function removeClosure(c) {
    await supabase.from('class_cancellations').delete().eq('id', c.id);
    load();
  }
  async function addKey() {
    setErr('');
    if (!k.date || !k.title.trim()) return setErr('Enter a date and a title.');
    setBusy(true);
    const { error } = await supabase.from('key_dates').insert({ date: k.date, title: k.title.trim(), note: k.note.trim() || null });
    setBusy(false);
    if (error) return setErr(error.message);
    setK(null);
    load();
  }
  async function removeKey(x) {
    await supabase.from('key_dates').delete().eq('id', x.id);
    load();
  }

  const holidays = holidaysBetween(today, until).map((h) => ({ date: h.date, reason: h.name, fixed: true }));
  const closures = [...holidays, ...extra].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.fixed ? -1 : 1));
  const row = { display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', borderTop: '1px solid var(--dp-line)', fontSize: 13.5 };
  const tag = (t) => <span style={{ fontSize: 11.5, color: 'var(--dp-ink-soft)', background: 'var(--dp-canvas)', border: '1px solid var(--dp-line)', borderRadius: 999, padding: '0 7px' }}>{t}</span>;

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(380px, 100%), 1fr))', gap: 16, marginTop: 20 }}>
      <div style={{ ...styles.card, padding: 16 }} data-testid="admin-closures">
        <h2 style={{ fontSize: 16, margin: '0 0 4px', display: 'flex', alignItems: 'center', gap: 7 }}><CalendarX size={17} /> Dojang closed — parent portal</h2>
        <p style={{ fontSize: 13, color: 'var(--dp-ink-soft)', margin: '0 0 10px' }}>
          Holidays we always close are added automatically. Add other days here (a break, a tournament, weather…). Families see the next 3 months; nobody is marked absent on these days.
        </p>
        {!f ? (
          <button className="dp-btn dp-btn-primary" onClick={() => setF({ from: '', to: '', all: true, class_name: classes[0] || '', reason: 'Dojang event', other: '' })}><Plus size={14} /> Add closure</button>
        ) : (
          <div style={{ background: 'var(--dp-canvas)', borderRadius: 8, padding: 12, display: 'grid', gap: 8 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <label style={{ fontSize: 13 }}>From <input type="date" min={today} className="dp-input" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></label>
              <label style={{ fontSize: 13 }}>To (optional) <input type="date" min={f.from || today} className="dp-input" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></label>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <select className="dp-select" value={f.all ? '' : f.class_name} onChange={(e) => setF({ ...f, all: !e.target.value, class_name: e.target.value || f.class_name })} aria-label="Classes">
                <option value="">All classes</option>
                {classes.map((c) => <option key={c} value={c}>Only {c}</option>)}
              </select>
              <select className="dp-select" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} aria-label="Reason">
                {REASONS.map((r) => <option key={r}>{r}</option>)}
              </select>
              {f.reason === 'Other' && <input className="dp-input" placeholder="Reason (parents see this)" value={f.other} onChange={(e) => setF({ ...f, other: e.target.value })} />}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="dp-btn dp-btn-primary" disabled={busy} onClick={addClosure}>{busy ? 'Saving…' : 'Save'}</button>
              <button className="dp-btn" onClick={() => setF(null)}>Cancel</button>
            </div>
          </div>
        )}
        <div style={{ marginTop: 10 }}>
          {closures.slice(0, 40).map((c, i) => (
            <div key={c.id || `h${i}`} style={row}>
              <b style={{ width: 140, flexShrink: 0, fontWeight: 600 }}>{fday(c.date)}</b>
              <span style={{ flex: 1, color: 'var(--dp-ink-soft)' }}>{c.class_name ? `No ${c.class_name} class` : 'No classes'}{c.reason ? ` — ${c.reason}` : ''}</span>
              {c.fixed ? tag('every year') : (
                <button className="dp-btn" aria-label={`Remove closure ${c.date}`} title="Remove" style={{ padding: 4, minHeight: 28 }} onClick={() => removeClosure(c)}><Trash2 size={13} /></button>
              )}
            </div>
          ))}
        </div>
      </div>

      <div style={{ ...styles.card, padding: 16 }} data-testid="admin-key-dates">
        <h2 style={{ fontSize: 16, margin: '0 0 4px', display: 'flex', alignItems: 'center', gap: 7 }}><Award size={17} /> Key dates — parent portal</h2>
        <p style={{ fontSize: 13, color: 'var(--dp-ink-soft)', margin: '0 0 10px' }}>
          The next belt test and published events show automatically. Add anything else families should know about.
        </p>
        {!k ? (
          <button className="dp-btn dp-btn-primary" onClick={() => setK({ date: '', title: '', note: '' })}><Plus size={14} /> Add key date</button>
        ) : (
          <div style={{ background: 'var(--dp-canvas)', borderRadius: 8, padding: 12, display: 'grid', gap: 8 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input type="date" min={today} className="dp-input" value={k.date} onChange={(e) => setK({ ...k, date: e.target.value })} aria-label="Date" />
              <input className="dp-input" style={{ flex: 1, minWidth: 180 }} placeholder="Title (e.g. Last class before the break)" value={k.title} onChange={(e) => setK({ ...k, title: e.target.value })} />
            </div>
            <input className="dp-input" placeholder="Note (optional)" value={k.note} onChange={(e) => setK({ ...k, note: e.target.value })} />
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="dp-btn dp-btn-primary" disabled={busy} onClick={addKey}>{busy ? 'Saving…' : 'Save'}</button>
              <button className="dp-btn" onClick={() => setK(null)}>Cancel</button>
            </div>
          </div>
        )}
        <div style={{ marginTop: 10 }}>
          {!keys.length && <p style={{ fontSize: 13, color: 'var(--dp-ink-faint)', margin: '6px 0 0' }}>No dates added yet.</p>}
          {keys.map((x) => (
            <div key={x.id} style={row}>
              <b style={{ width: 140, flexShrink: 0, fontWeight: 600 }}>{fday(x.date)}</b>
              <span style={{ flex: 1 }}>{x.title}{x.note && <span style={{ color: 'var(--dp-ink-soft)' }}> — {x.note}</span>}</span>
              <button className="dp-btn" aria-label={`Remove ${x.title}`} title="Remove" style={{ padding: 4, minHeight: 28 }} onClick={() => removeKey(x)}><Trash2 size={13} /></button>
            </div>
          ))}
        </div>
      </div>
      {err && <p style={{ color: 'var(--dp-danger)', fontSize: 13, margin: 0 }}>{err}</p>}
    </div>
  );
}
