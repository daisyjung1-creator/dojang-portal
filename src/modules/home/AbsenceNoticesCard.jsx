import React, { useState } from 'react';
import { CalendarX } from 'lucide-react';
import { supabase } from '../../supabaseClient';
import { Card, Tag, GREEN, AMBER, GREY, smallBtn } from './homeUi';

const shortDay = (iso) => new Date(iso + 'T00:00:00').toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric' });
const sentOn = (ts) => new Date(ts).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: 'America/Edmonton' });

// Absences parents sent from the parent portal ("My child will be absent").
// Each one is already marked Excused in Attendance (with a make-up when one is
// owed). New ones show until you tap Seen; seen ones stay under "Show seen"
// until the day has passed.
export default function AbsenceNoticesCard({ notices, studentById, today, setActiveTab, onSeen }) {
  const [showSeen, setShowSeen] = useState(false);
  const fresh = notices.filter((n) => !n.handled_at);
  const seen = notices.filter((n) => n.handled_at);
  if (!notices.length) return null;

  async function markSeen(ids) {
    const at = new Date().toISOString();
    onSeen(ids, at);
    await supabase.from('absence_notices').update({ handled_at: at }).in('id', ids);
  }

  const row = (n, i, list) => {
    const s = studentById[n.student_id];
    const classes = n.applied_classes || [];
    const comp = s && String(s.class_name || '').includes('Comp Team');
    return (
      <div key={n.id} data-testid="absence-notice" style={{ padding: '10px 14px', borderBottom: i < list.length - 1 ? '1px solid var(--dp-canvas)' : 'none', opacity: n.handled_at ? 0.7 : 1 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
          <span style={{ fontWeight: 600, fontSize: 13.5 }}>{s?.name || 'Student'}</span>
          <span style={{ fontSize: 12.5, color: n.absence_date === today ? 'var(--dp-warning)' : 'var(--dp-ink-soft)', fontWeight: n.absence_date === today ? 600 : 400 }}>
            {n.absence_date === today ? 'Today' : shortDay(n.absence_date)}
          </span>
          <span style={{ flex: 1 }} />
          {!n.handled_at && <button className="dp-btn" style={{ ...smallBtn, fontSize: 12 }} onClick={() => markSeen([n.id])}>Seen</button>}
        </div>
        <div style={{ fontSize: 12.5, color: 'var(--dp-ink-soft)', marginTop: 2 }}>
          {classes.length ? classes.join(', ') : n.class_name || 'No class that day'}
          {classes.length > 0 && <Tag c={GREEN}>Excused in Attendance</Tag>}
          {classes.length > 0 && n.makeups_created > 0 && <Tag c={GREEN}>{n.makeups_created} make-up added</Tag>}
          {classes.length > 0 && !n.makeups_created && comp && <Tag c={GREY}>Comp Team — no make-up</Tag>}
          {n.applied_at && !classes.length && <Tag c={AMBER}>Not in Attendance — check</Tag>}
        </div>
        {n.note && <div style={{ fontSize: 13.5, color: 'var(--dp-ink)', marginTop: 4, whiteSpace: 'pre-wrap' }}>“{n.note}”</div>}
        <div style={{ fontSize: 12, color: 'var(--dp-ink-faint)', marginTop: 3 }}>Sent {sentOn(n.created_at)} from the parent portal</div>
      </div>
    );
  };

  return (
    <Card
      title={`Absence notices${fresh.length ? ` (${fresh.length} new)` : ''}`}
      icon={CalendarX}
      action={<button className="dp-btn" style={smallBtn} onClick={() => setActiveTab('attendance')}>Attendance</button>}
    >
      <div data-testid="absence-notices-card">
        {fresh.map((n, i) => row(n, i, fresh))}
        {fresh.length === 0 && <p style={{ padding: '10px 14px', margin: 0, fontSize: 13, color: 'var(--dp-ink-faint)' }}>No new notices.</p>}
        <div style={{ display: 'flex', gap: 8, padding: '8px 14px', borderTop: '1px solid var(--dp-canvas)' }}>
          {fresh.length > 1 && <button className="dp-btn" style={smallBtn} onClick={() => markSeen(fresh.map((n) => n.id))}>Mark all seen</button>}
          {seen.length > 0 && (
            <button className="dp-link" style={{ background: 'none', border: 'none', padding: 0, fontSize: 12.5, color: 'var(--dp-ink-soft)', cursor: 'pointer', fontFamily: 'inherit' }} onClick={() => setShowSeen((v) => !v)}>
              {showSeen ? 'Hide' : 'Show'} seen ({seen.length})
            </button>
          )}
        </div>
        {showSeen && seen.map((n, i) => row(n, i, seen))}
      </div>
    </Card>
  );
}
