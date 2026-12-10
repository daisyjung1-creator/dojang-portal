import React from 'react';
import { InfoRow } from './HoverInfo';
import { timeLabel } from '../lib/emailTemplates';

// Info card for a trial / inquiry: the child(ren), parent contact, the trial
// bookings and every note (inquiry note + trial notes).
const day = (d) => (d ? new Date(d + 'T00:00:00').toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : '');
const expLabel = (x) => (x === 'Black belt' ? 'Black belt (Adv)' : x === 'Color belt' ? 'Color belt (Inter)' : x);

export default function TrialInfo({ lead, trials = [] }) {
  const kids = lead && Array.isArray(lead.children) && lead.children.length
    ? lead.children
    : lead ? [{ name: lead.student_name, age: lead.student_age }] : trials.slice(0, 1).map((t) => ({ name: t.student_name, age: t.student_age }));
  const first = trials[0] || {};
  const parent = lead?.guardian_name || first.guardian_name;
  const phone = lead?.phone || first.guardian_phone;
  const email = lead?.email || first.guardian_email;
  const exp = [...new Set(trials.map((t) => t.experience).filter((x) => x && x !== 'None'))].map(expLabel).join(', ');
  const notes = [
    lead?.notes && { from: 'Inquiry', text: lead.notes },
    ...trials.filter((t) => t.notes).map((t) => ({ from: `Trial ${t.date ? day(t.date) : ''}`.trim(), text: t.notes })),
  ].filter(Boolean);
  return (
    <div data-testid="trial-info">
      <div style={{ fontWeight: 700, fontSize: 14.5, marginBottom: 4 }}>
        {kids.map((k) => `${k.name || 'Child'}${k.age !== '' && k.age != null ? ` (${k.age})` : ''}`).join(', ')}
      </div>
      <InfoRow k="Experience">{exp}</InfoRow>
      <InfoRow k="Parent">{parent}</InfoRow>
      <InfoRow k="Phone">{phone}</InfoRow>
      <InfoRow k="Email">{email}</InfoRow>
      <InfoRow k="Heard via">{lead?.source}</InfoRow>
      <InfoRow k="Inquiry">{lead?.inquiry_date ? `${day(lead.inquiry_date)} · ${lead.status}` : null}</InfoRow>
      {trials.length > 0 && (
        <div style={{ marginTop: 8 }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--dp-ink-soft)', marginBottom: 2 }}>Trial{trials.length > 1 ? 's' : ''}</div>
          {trials.map((t) => (
            <div key={t.id} style={{ margin: '2px 0' }}>
              {trials.length > 1 && kids.length > 1 && <b>{String(t.student_name || '').split(' ')[0]} · </b>}
              {t.date ? day(t.date) : 'No date'}{t.time ? `, ${timeLabel(t.time)}` : ''} · {t.class_name || 'class not set'}
              <span style={{ color: 'var(--dp-ink-soft)' }}> · {t.status}</span>
            </div>
          ))}
        </div>
      )}
      <div style={{ marginTop: 8 }}>
        <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--dp-ink-soft)', marginBottom: 2 }}>Notes</div>
        {notes.length ? notes.map((n, i) => (
          <div key={i} style={{ background: 'var(--dp-canvas)', borderRadius: 6, padding: '6px 8px', margin: '4px 0', whiteSpace: 'pre-wrap' }}>
            <div style={{ fontSize: 11.5, color: 'var(--dp-ink-faint)' }}>{n.from}</div>
            {n.text}
          </div>
        )) : <div style={{ color: 'var(--dp-ink-faint)' }}>No notes.</div>}
      </div>
    </div>
  );
}
