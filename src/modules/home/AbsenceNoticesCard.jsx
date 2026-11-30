import React from 'react';
import { CalendarX } from 'lucide-react';
import { supabase } from '../../supabaseClient';
import { Card, Tag, GREEN, AMBER, GREY, smallBtn } from './homeUi';

const shortDay = (iso) => new Date(iso + 'T00:00:00').toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric' });
const sentOn = (ts) => new Date(ts).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: 'America/Edmonton' });

// Parents request: absences parents sent from the parent portal ("My child
// will be absent"), today and later — the date and what the parent wrote.
// Each one is already marked Excused in Attendance (with a make-up when one is
// owed). "Seen" just dims it; it stays here until the day has passed.
export default function AbsenceNoticesCard({ notices, studentById, today, setActiveTab, onSeen }) {
  if (!notices.length) return null;
  const fresh = notices.filter((n) => !n.handled_at);

  async function markSeen(ids) {
    const at = new Date().toISOString();
    onSeen(ids, at);
    await supabase.from('absence_notices').update({ handled_at: at }).in('id', ids);
  }

  return (
    <Card
      title={`Parents request${fresh.length ? ` (${fresh.length} new)` : ''}`}
      icon={CalendarX}
      action={
        <span style={{ display: 'flex', gap: 6 }}>
          {fresh.length > 1 && <button className="dp-btn" style={smallBtn} onClick={() => markSeen(fresh.map((n) => n.id))}>Mark all seen</button>}
          <button className="dp-btn" style={smallBtn} onClick={() => setActiveTab('attendance')}>Attendance</button>
        </span>
      }
    >
      <div data-testid="parents-request" style={{ overflowX: 'auto' }}>
        <table className="dp-table">
          <thead>
            <tr><th>Absent on</th><th>Student</th><th>Class</th><th>Request</th><th></th></tr>
          </thead>
          <tbody>
            {notices.map((n) => {
              const s = studentById[n.student_id];
              const classes = n.applied_classes || [];
              const comp = s && String(s.class_name || '').includes('Comp Team');
              const isToday = n.absence_date === today;
              return (
                <tr key={n.id} data-testid="absence-notice" style={{ opacity: n.handled_at ? 0.6 : 1, verticalAlign: 'top' }}>
                  <td style={{ whiteSpace: 'nowrap', fontWeight: 600, color: isToday ? 'var(--dp-warning)' : 'var(--dp-ink)' }}>
                    {isToday ? 'Today' : shortDay(n.absence_date)}
                  </td>
                  <td style={{ fontWeight: 500, whiteSpace: 'nowrap' }}>{s?.name || 'Student'}</td>
                  <td style={{ fontSize: 13 }}>
                    {classes.length ? classes.join(', ') : n.class_name || '—'}
                    <div>
                      {classes.length > 0 && <Tag c={GREEN}>Excused</Tag>}
                      {classes.length > 0 && n.makeups_created > 0 && <Tag c={GREEN}>make-up added</Tag>}
                      {classes.length > 0 && !n.makeups_created && comp && <Tag c={GREY}>Comp Team — no make-up</Tag>}
                      {n.applied_at && !classes.length && <Tag c={AMBER}>No class that day — check</Tag>}
                    </div>
                  </td>
                  <td style={{ fontSize: 13.5, minWidth: 220 }}>
                    <div style={{ whiteSpace: 'pre-wrap' }}>{n.note ? `“${n.note}”` : <span style={{ color: 'var(--dp-ink-faint)' }}>No message</span>}</div>
                    <div style={{ fontSize: 12, color: 'var(--dp-ink-faint)', marginTop: 2 }}>Sent {sentOn(n.created_at)}</div>
                  </td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {n.handled_at ? <span style={{ fontSize: 12, color: 'var(--dp-ink-faint)' }}>Seen</span> : <button className="dp-btn" style={smallBtn} onClick={() => markSeen([n.id])}>Seen</button>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
