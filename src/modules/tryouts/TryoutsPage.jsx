import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, Check, Mail, Link2, MessageSquare, Copy, Clock, CalendarPlus, UserPlus } from 'lucide-react';
import { TRIAL_LINK, JOIN_LINK, KIDSPORT_URL } from '../leads/LeadMessageModal';
import { supabase } from '../../supabaseClient';
import { styles } from '../../lib/uiStyles';
import { TRYOUT_STATUSES } from '../../lib/constants';
import { todayISO } from '../../lib/billingDates';
import Field from '../../components/Field';
import Modal from '../../components/Modal';
import ConfirmDialog from '../../components/ConfirmDialog';
import EmailComposeModal from '../../components/EmailComposeModal';
import TextCopyModal from '../../components/TextCopyModal';
import { useAuth } from '../../auth/AuthContext';
import { fillTemplate, tryoutVars, timeLabel, trialFollowup, trialRebook } from '../../lib/emailTemplates';
import { notice } from '../../lib/dialogs';
import HoverInfo from '../../components/HoverInfo';
import TrialInfo from '../../components/TrialInfo';

const norm = (n) => String(n || '').toLowerCase().replace(/\s+/g, ' ').trim();
const digits = (v) => String(v || '').replace(/\D/g, '').slice(-10);
// Same child: first name + parent's phone (trial names are often first name only).
const kidKey = (name, phone) => `${norm(name).split(' ')[0]}|${digits(phone)}`;
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const daysAgo = (iso) => { const n = Math.round((new Date(todayISO() + 'T12:00:00') - new Date(iso + 'T12:00:00')) / 864e5); return n === 1 ? 'yesterday' : `${n} days ago`; };

// Trials are usually at 4:30 pm (changeable in Invoice Settings).
function emptyForm(time = '16:30') {
  return { lead_id: null, student_name: '', student_age: '', experience: '', guardian_name: '', guardian_phone: '', guardian_email: '', class_name: '', date: todayISO(), time, status: 'Scheduled', notes: '' };
}

// embedded: shown inside Leads & Trials (admin) — only the booking link,
// the follow-up list and the booking / email windows; the trials themselves
// are listed on each inquiry. cmd opens a window from there:
// { kind: 'book', lead } | { kind: 'edit' | 'email' | 'text', t }.
export default function TryoutsPage({ setActiveTab, tabs, embedded = false, cmd = null, onChanged }) {
  const { isAdmin } = useAuth();
  const [tryouts, setTryouts] = useState([]);
  const [leadMap, setLeadMap] = useState({});
  // Name with an info card (child, parent, trials, notes) on hover / tap.
  const nameInfo = (t) => {
    const lead = t.lead_id ? leadMap[t.lead_id] : null;
    const trials = t.lead_id ? tryouts.filter((x) => x.lead_id === t.lead_id) : [t];
    return <HoverInfo content={<TrialInfo lead={lead} trials={trials} />}>{t.student_name}</HoverInfo>;
  };
  const [statusFilter, setStatusFilter] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyForm());
  const [formError, setFormError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [settings, setSettings] = useState({});
  const [email, setEmail] = useState(null);
  const [copied, setCopied] = useState(false);
  const [studentNames, setStudentNames] = useState(null);
  const [showFollow, setShowFollow] = useState(true);
  const [textMsg, setTextMsg] = useState(null); // text to copy and send from the dojang phone
  // This site's own /trial page (so the preview site links to the preview form).
  const bookingLink = `${window.location.origin}/trial`;

  useEffect(() => {
    fetchTryouts();
    supabase.from('invoice_settings').select('*').eq('id', 1).maybeSingle().then(({ data }) => setSettings(data || {}));
  }, []);
  // Students (for the follow-up) — once the admin role is known; right after
  // sign-in the role arrives a moment after the page first draws.
  useEffect(() => {
    if (isAdmin) supabase.from('students').select('name, guardian_phone').then(({ data }) => setStudentNames(new Set((data || []).flatMap((x) => [norm(x.name), ...(digits(x.guardian_phone).length >= 7 ? [kidKey(x.name, x.guardian_phone)] : [])]))));
  }, [isAdmin]);

  const defaultTime = (settings.default_tryout_time || '16:30').slice(0, 5);

  function openEmail(t) {
    const vars = tryoutVars(t, settings);
    setEmail({
      title: `Trial confirmation — ${t.student_name}`,
      type: 'tryout_confirmation',
      to: t.guardian_email || '',
      subject: fillTemplate(settings.tryout_subject || 'Trial class confirmed for {student}', vars),
      message: fillTemplate(settings.tryout_message || '', vars),
      payload: { tryout_id: t.id },
      note: t.confirmation_sent ? 'A confirmation was already sent for this booking.' : '',
      tryoutId: t.id,
      // Same extras as the inquiry reply: registration link and KidSport info.
      extras: [
        { key: 'join', label: 'Registration (join online)', on: !fillTemplate(settings.tryout_message || '', vars).includes(JOIN_LINK), text: `When you are ready to join, registration takes about 5 minutes online.\n${JOIN_LINK}` },
        { key: 'kidsport', label: 'KidSport grant info', on: true, text: `KidSport grant — help with fees for families who qualify. Please create a KidSport account first. Once registration is complete, we will email you the Proof of Enrollment for your application.\n${KIDSPORT_URL}` },
      ],
    });
  }

  // Text confirmation (opens the phone's messages app; free, sent from your phone).
  function trialText(t) {
    const v = tryoutVars(t, settings);
    return `Hello, this is Master Daisy from ${v.business}. This confirms ${v.student}'s free trial class:\n${v.class} — ${v.date}, ${v.time}\n${v.address}\nPlease arrive 10 minutes early in comfortable clothes (t-shirt and track pants) and bring a water bottle. Ready to join after the trial? Register online: ${JOIN_LINK}`;
  }
  function smsHref(t) {
    const phone = String(t.guardian_phone || '').replace(/[^\d+]/g, '');
    return `sms:${phone}${/iPhone|iPad|Mac/i.test(navigator.userAgent) ? '&' : '?'}body=${encodeURIComponent(trialText(t))}`;
  }
  const openText = (t) => setTextMsg({ title: `Trial confirmation text — ${t.student_name}`, phone: t.guardian_phone, body: trialText(t), onDone: () => markTexted(t) });
  const openFollowText = (t) => setTextMsg({ title: `Follow-up text — ${t.student_name}`, phone: t.guardian_phone, body: trialFollowup(t, settings, JOIN_LINK).text, onDone: () => markFollowed(t.id) });
  const openRebookText = (t) => setTextMsg({ title: `New trial date text — ${t.student_name}`, phone: t.guardian_phone, body: trialRebook(t, settings, TRIAL_LINK).text, onDone: () => markFollowed(t.id) });
  async function markTexted(t) {
    if (t.guardian_email || t.confirmation_sent) return;
    await supabase.from('tryouts').update({ confirmation_sent: true }).eq('id', t.id);
    setTryouts((prev) => prev.map((x) => (x.id === t.id ? { ...x, confirmation_sent: true } : x)));
    onChanged?.();
  }

  async function fetchTryouts() {
    const [{ data }, { data: ld }] = await Promise.all([
      supabase.from('tryouts').select('*').order('date', { ascending: false }),
      // inquiry notes for the name info card (staff logins may not see leads — then just trial notes)
      supabase.from('leads').select('*'),
    ]);
    setTryouts(data || []);
    setLeadMap(Object.fromEntries((ld || []).map((l) => [l.id, l])));
    onChanged?.();
  }

  useEffect(() => {
    if (!cmd) return;
    if (cmd.kind === 'book') {
      const l = cmd.lead;
      const booked = new Set(tryouts.filter((t) => l && t.lead_id === l.id).map((t) => norm(t.student_name)));
      const kids = l ? (Array.isArray(l.children) && l.children.length ? l.children : [{ name: l.student_name, age: l.student_age }]) : [];
      const kid = kids.find((k) => k.name && !booked.has(norm(k.name))) || kids[0] || {};
      setEditingId(null);
      setForm({
        ...emptyForm(defaultTime),
        ...(l ? { lead_id: l.id, student_name: kid.name || '', student_age: kid.age ?? '', guardian_name: l.guardian_name || '', guardian_phone: l.phone || '', guardian_email: l.email || '' } : {}),
      });
      setFormError('');
      setModalOpen(true);
    } else if (cmd.kind === 'edit') openEdit(cmd.t);
    else if (cmd.kind === 'email') openEmail(cmd.t);
    else if (cmd.kind === 'text') openText(cmd.t);
  }, [cmd]);

  function openAdd() {
    setEditingId(null);
    setForm(emptyForm(defaultTime));
    setFormError('');
    setModalOpen(true);
  }

  function openEdit(t) {
    setEditingId(t.id);
    setForm({ ...emptyForm(), ...t });
    setFormError('');
    setModalOpen(true);
  }

  async function submitForm() {
    if (!form.student_name.trim()) {
      setFormError('Please enter a student name.');
      return;
    }
    const row = { ...form, student_age: form.student_age === '' || form.student_age == null ? null : Number(form.student_age), guardian_name: (form.guardian_name || '').trim() || null, experience: form.experience || null };
    let submitError;
    if (editingId) {
      ({ error: submitError } = await supabase.from('tryouts').update(row).eq('id', editingId));
    } else {
      const { data, error } = await supabase.from('tryouts').insert(row).select().single();
      submitError = error;
      // New booking with an email: show the confirmation to review and send.
      if (!error && data && (data.guardian_email || '').trim()) {
        setModalOpen(false);
        fetchTryouts();
        openEmail(data);
        return;
      }
    }
    if (submitError) {
      setFormError('Could not save: ' + submitError.message);
      return;
    }
    setModalOpen(false);
    fetchTryouts();
  }

  async function confirmDelete(id) {
    await supabase.from('tryouts').delete().eq('id', id);
    setConfirmDeleteId(null);
    fetchTryouts();
  }

  async function setStatus(id, status) {
    const { data } = await supabase.from('tryouts').update({ status }).eq('id', id).select();
    if (data) setTryouts((prev) => prev.map((t) => (t.id === id ? data[0] : t)));
    onChanged?.(); // the inquiry's status follows the trial
  }

  // Sign-up: open Enrollment with the family's details. The trial is closed
  // (Converted) once the registration is saved — the inquiry turns Enrolled.
  function convertToRegistration(t) {
    sessionStorage.setItem('registerDraft', JSON.stringify({ name: t.student_name, guardian_name: t.guardian_name, guardian_phone: t.guardian_phone, guardian_email: t.guardian_email, class_name: t.class_name, lead_id: t.lead_id || null }));
    setActiveTab('register');
  }

  // No-show: book a new trial for the same child (same inquiry).
  function openRebook(t) {
    setEditingId(null);
    setForm({ ...emptyForm(defaultTime), lead_id: t.lead_id || null, student_name: t.student_name || '', student_age: t.student_age ?? '', experience: t.experience || '', guardian_name: t.guardian_name || '', guardian_phone: t.guardian_phone || '', guardian_email: t.guardian_email || '', class_name: t.class_name || '' });
    setFormError('');
    setModalOpen(true);
  }

  // Trial follow-up (last 90 days, not a student yet, inquiry not closed):
  //   check  — trial day passed, status never updated: did they come?
  //   join   — came to the trial: invite them to sign up
  //   rebook — didn't come: offer a new trial date
  // A newer trial for the same child replaces the old one.
  const follow = useMemo(() => {
    const empty = { check: [], join: [], rebook: [] };
    if (!studentNames) return empty;
    const today = todayISO();
    const from = addDays(today, -90);
    const isStudent = (t) => studentNames.has(norm(t.student_name)) || (digits(t.guardian_phone).length >= 7 && studentNames.has(kidKey(t.student_name, t.guardian_phone)));
    const closed = (t) => { const l = t.lead_id && leadMap[t.lead_id]; return !!l && (l.status === 'Enrolled' || l.status === 'Not Enrolled'); };
    const replaced = (t) => tryouts.some((x) => x.id !== t.id && x.date > t.date && norm(x.student_name) === norm(t.student_name) && (x.lead_id || null) === (t.lead_id || null) && x.status !== 'Not joining');
    const open = tryouts
      .filter((t) => t.date && t.date < today && t.date >= from && ['Scheduled', 'Attended', 'No-show'].includes(t.status))
      .filter((t) => !isStudent(t) && !closed(t) && !replaced(t))
      .sort((a, b) => (a.followup_sent_at ? 1 : 0) - (b.followup_sent_at ? 1 : 0) || b.date.localeCompare(a.date));
    return { check: open.filter((t) => t.status === 'Scheduled'), join: open.filter((t) => t.status === 'Attended'), rebook: open.filter((t) => t.status === 'No-show') };
  }, [tryouts, studentNames, leadMap]);
  const followCount = follow.check.length + follow.join.length + follow.rebook.length;
  const waiting = [...follow.join, ...follow.rebook].filter((t) => !t.followup_sent_at).length;

  function openFollowEmail(t, rebook = false) {
    const f = rebook ? trialRebook(t, settings, TRIAL_LINK) : trialFollowup(t, settings, JOIN_LINK);
    setEmail({ title: `${rebook ? 'New trial date' : 'Follow-up'} — ${t.student_name}`, type: 'broadcast', to: t.guardian_email || '', subject: f.subject, message: f.message, payload: { tryout_id: t.id }, followupId: t.id, note: t.followup_sent_at ? `A follow-up was already sent on ${t.followup_sent_at.slice(0, 10)}.` : '' });
  }
  function followSmsHref(t) {
    const phone = String(t.guardian_phone || '').replace(/[^\d+]/g, '');
    return `sms:${phone}${/iPhone|iPad|Mac/i.test(navigator.userAgent) ? '&' : '?'}body=${encodeURIComponent(trialFollowup(t, settings, JOIN_LINK).text)}`;
  }
  async function markFollowed(id, at = new Date().toISOString()) {
    await supabase.from('tryouts').update({ followup_sent_at: at }).eq('id', id);
    setTryouts((prev) => prev.map((x) => (x.id === id ? { ...x, followup_sent_at: at } : x)));
  }

  const filtered = useMemo(() => tryouts.filter((t) => statusFilter === 'all' || t.status === statusFilter), [tryouts, statusFilter]);
  const statusMeta = (status) => TRYOUT_STATUSES.find((s) => s.value === status) || TRYOUT_STATUSES[0];

  // Staff iPad: DESIGN.md touch sizes, bookings grouped Today / Coming up / Earlier.
  const T = !isAdmin;
  const tb = { minHeight: 'var(--dp-touch)', padding: '8px 14px', fontSize: 'var(--dp-text-label)', fontWeight: 600 };
  const staffGroups = useMemo(() => {
    if (!T) return [];
    const today = todayISO();
    const byTime = (a, b) => String(a.date || '').localeCompare(String(b.date || '')) || String(a.time || '').localeCompare(String(b.time || ''));
    return [
      ['Today', filtered.filter((t) => t.date === today).sort(byTime)],
      ['Coming up', filtered.filter((t) => t.date > today).sort(byTime)],
      ['Earlier', filtered.filter((t) => !t.date || t.date < today).sort((a, b) => byTime(b, a))],
    ].filter(([, list]) => list.length);
  }, [T, filtered]);
  const prettyDate = (iso) => (iso ? new Date(iso + 'T00:00:00').toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric' }) : '—');

  return (
    <div style={T ? { fontFamily: 'var(--dp-font)', color: 'var(--dp-ink)', fontWeight: 400 } : undefined}>
      {!embedded && <div style={styles.header}>
        <div>
          {tabs || <h1 style={T ? { fontSize: 'var(--dp-text-display)', fontWeight: 700, lineHeight: 1.15, margin: 0 } : styles.title}>Trials</h1>}
          <p style={T ? { fontSize: 'var(--dp-text-body)', color: 'var(--dp-ink-soft)', margin: '6px 0 0' } : styles.subtitle}>{tryouts.length} trial bookings</p>
        </div>
        <button className="dp-btn dp-btn-primary" style={T ? { ...tb, background: 'var(--dp-ink)', borderColor: 'var(--dp-ink)' } : undefined} onClick={openAdd}>
          <Plus size={15} /> Add Booking
        </button>
      </div>}

      {/* The link families use to book a free trial themselves */}
      <div style={{ ...styles.card, padding: '14px 16px', marginBottom: 16, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <Link2 size={18} style={{ color: 'var(--dp-hankook-red)' }} />
        <div style={{ flex: '1 1 260px', minWidth: 0 }}>
          <div style={{ fontWeight: 600, fontSize: T ? 'var(--dp-text-title)' : 14 }}>Online trial booking link</div>
          <a href={bookingLink} target="_blank" rel="noreferrer" style={{ fontSize: 15, color: 'var(--dp-info)', wordBreak: 'break-all' }}>{bookingLink}</a>
          <div style={{ fontSize: T ? 'var(--dp-text-label)' : 12, color: T ? 'var(--dp-ink-soft)' : 'var(--dp-ink-faint)', marginTop: 2, lineHeight: 1.45 }}>
            Families pick a date themselves · up to {settings.trial_capacity ?? 3} trials per class · next {settings.trial_days_ahead ?? 21} days · bookings show below as “Booked online” and in Leads
          </div>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button className="dp-btn" style={T ? tb : undefined} onClick={async () => { try { await navigator.clipboard.writeText(bookingLink); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { notice(bookingLink, { title: 'Copy this link' }); } }}>
            {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy link'}
          </button>
          <a className="dp-btn" href={bookingLink} target="_blank" rel="noreferrer" style={{ textDecoration: 'none', ...(T ? tb : {}) }}>Open</a>
        </div>
      </div>

      {isAdmin && followCount > 0 && (
        <div style={{ ...styles.card, padding: '14px 16px', marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 220 }}>
              <div style={{ fontWeight: 600, fontSize: 14 }}>Trial follow-up ({followCount})</div>
              <div style={{ fontSize: 12, color: 'var(--dp-ink-faint)' }}>
                Trials in the last 90 days, not joined yet. {waiting ? `${waiting} not contacted yet.` : 'Everyone contacted.'} Enrolled families drop off by themselves.
              </div>
            </div>
            <button className="dp-btn" style={{ fontSize: 12.5 }} onClick={() => setShowFollow(!showFollow)}>{showFollow ? 'Hide' : 'Show'}</button>
          </div>
          {showFollow && [
            ['check', 'Did they come?', 'The trial day has passed but the status was never updated.'],
            ['join', 'Came to a trial — invite to sign up', 'Send the sign-up message. When they say yes, press Sign up to open Enrollment.'],
            ['rebook', 'Missed the trial — offer a new date', 'Send the new-date message (it has the booking link), or book a new trial for them.'],
          ].filter(([k]) => follow[k].length).map(([k, title, hint]) => (
            <div key={k} style={{ marginTop: 14 }}>
              <div style={{ fontWeight: 600, fontSize: 13 }}>{title} ({follow[k].length})</div>
              <div style={{ fontSize: 12, color: 'var(--dp-ink-faint)', marginBottom: 4 }}>{hint}</div>
              <div style={{ overflowX: 'auto' }}>
                <table className="dp-table">
                  <tbody>
                    {follow[k].map((t) => (
                      <tr key={t.id} className="dp-row">
                        <td style={{ fontWeight: 500, width: '24%' }}>
                          {nameInfo(t)}
                          {t.student_age != null && <span style={{ fontWeight: 400, color: 'var(--dp-ink-faint)' }}> · {t.student_age}y</span>}
                        </td>
                        <td style={{ fontSize: 13, width: '18%' }}>{t.guardian_name || '—'}<div style={{ fontSize: 12.5, color: 'var(--dp-ink-faint)' }}>{t.guardian_phone || ''}</div></td>
                        <td style={{ fontSize: 12.5, whiteSpace: 'nowrap', width: '18%' }}>{t.date} · {t.class_name || '—'}<div style={{ fontSize: 12.5, color: 'var(--dp-ink-faint)' }}>{daysAgo(t.date)}</div></td>
                        <td>
                          {k === 'check' ? (
                            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                              <button className="dp-btn" style={{ padding: '3px 8px', fontSize: 12 }} onClick={() => setStatus(t.id, 'Attended')}><Check size={12} /> Came</button>
                              <button className="dp-btn" style={{ padding: '3px 8px', fontSize: 12 }} onClick={() => setStatus(t.id, 'No-show')}>No-show</button>
                            </div>
                          ) : (
                            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                              {t.guardian_email && (
                                <button className="dp-btn" style={{ padding: '3px 8px', fontSize: 12 }} onClick={() => openFollowEmail(t, k === 'rebook')}><Mail size={12} /> Email</button>
                              )}
                              {t.guardian_phone && (
                                <button className="dp-btn" style={{ padding: '3px 8px', fontSize: 12 }} title="Copy the message to text from the dojang phone" onClick={() => (k === 'rebook' ? openRebookText(t) : openFollowText(t))}>
                                  <MessageSquare size={12} /> Text
                                </button>
                              )}
                              {!t.guardian_email && !t.guardian_phone && <span style={{ fontSize: 12, color: 'var(--dp-ink-faint)' }}>No contact</span>}
                              {t.followup_sent_at && <span style={{ fontSize: 12.5, color: 'var(--dp-success)' }}>Sent ✓ {t.followup_sent_at.slice(5, 10).replace('-', '/')}</span>}
                            </div>
                          )}
                        </td>
                        <td>
                          {k !== 'check' && (
                            <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' }}>
                              {k === 'join'
                                ? <button className="dp-btn" style={{ padding: '3px 8px', fontSize: 12 }} title="They said yes — open Enrollment with their details" onClick={() => convertToRegistration(t)}><UserPlus size={12} /> Sign up</button>
                                : <button className="dp-btn" style={{ padding: '3px 8px', fontSize: 12 }} title="Book a new trial date for this child" onClick={() => openRebook(t)}><CalendarPlus size={12} /> Book new trial</button>}
                              <button className="dp-btn" style={{ padding: '3px 8px', fontSize: 12 }} title="Not interested — take off this list" onClick={() => setStatus(t.id, 'Not joining')}>Not joining</button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}

      {!embedded && <>
      <div style={styles.filterBar}>
        <select className="dp-select" aria-label="Status" style={T ? { minHeight: 'var(--dp-touch)', fontSize: 'var(--dp-text-body)' } : undefined} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="all">All Statuses</option>
          {TRYOUT_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.value}
            </option>
          ))}
        </select>
      </div>

      {T ? (
        filtered.length === 0 ? (
          <div style={{ ...styles.card, padding: 20, color: 'var(--dp-ink-soft)', fontSize: 'var(--dp-text-title)' }}>No bookings.</div>
        ) : (
          staffGroups.map(([label, list]) => (
            <section key={label} aria-label={label} style={{ marginBottom: 20 }}>
              <h2 style={{ fontSize: 'var(--dp-text-headline)', fontWeight: 700, margin: '0 0 10px' }}>{label} <span style={{ fontSize: 'var(--dp-text-body)', fontWeight: 400, color: 'var(--dp-ink-soft)' }}>{list.length}</span></h2>
              <div style={{ background: 'var(--dp-paper)', border: '1px solid var(--dp-line)', borderRadius: 'var(--dp-radius-lg)', overflow: 'hidden' }}>
                {list.map((t, i) => {
                  const meta = statusMeta(t.status);
                  return (
                    <div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', padding: '12px 16px', borderBottom: i < list.length - 1 ? '1px solid var(--dp-line)' : 'none' }}>
                      <div style={{ width: 110, flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
                        <div style={{ fontSize: 'var(--dp-text-body)', fontWeight: 600 }}>{label === 'Today' ? 'Today' : prettyDate(t.date)}</div>
                        <div style={{ fontSize: 'var(--dp-text-label)', color: 'var(--dp-ink-soft)', display: 'flex', alignItems: 'center', gap: 4 }}><Clock size={13} aria-hidden="true" /> {timeLabel(t.time) || '—'}</div>
                      </div>
                      <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                        <div style={{ fontSize: 'var(--dp-text-title)', fontWeight: 600 }}>
                          {nameInfo(t)}
                          {t.student_age != null && <span style={{ fontWeight: 400, color: 'var(--dp-ink-soft)' }}> · {t.student_age}y</span>}
                        </div>
                        <div style={{ fontSize: 'var(--dp-text-label)', color: 'var(--dp-ink-soft)', marginTop: 2 }}>
                          {t.class_name || 'Class not set'}
                          {t.guardian_name && ` · ${t.guardian_name}`}
                          {t.guardian_phone && ` · ${t.guardian_phone}`}
                        </div>
                        {(t.experience && t.experience !== 'None') || /^Booked online/.test(t.notes || '') ? (
                          <div style={{ fontSize: 'var(--dp-text-label)', marginTop: 2, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                            {t.experience && t.experience !== 'None' && <span style={{ color: 'var(--dp-warning)', fontWeight: 600 }}>{t.experience === 'Black belt' ? 'Black belt (Adv)' : 'Color belt (Inter)'}</span>}
                            {/^Booked online/.test(t.notes || '') && <span style={{ color: 'var(--dp-info)' }}>Booked online</span>}
                          </div>
                        ) : null}
                      </div>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                        {t.guardian_email && (
                          <button className="dp-btn" style={tb} onClick={() => openEmail(t)}>
                            {t.confirmation_sent ? <Check size={15} aria-hidden="true" /> : <Mail size={15} aria-hidden="true" />} {t.confirmation_sent ? 'Email sent' : 'Email'}
                          </button>
                        )}
                        {t.guardian_phone && (
                          <button className="dp-btn" style={tb} onClick={() => openText(t)}>
                            <MessageSquare size={15} aria-hidden="true" /> {!t.guardian_email && t.confirmation_sent ? 'Texted' : 'Text'}
                          </button>
                        )}
                        <select
                          className="dp-select"
                          aria-label={`Status for ${t.student_name}`}
                          style={{ minHeight: 'var(--dp-touch)', fontSize: 'var(--dp-text-label)', fontWeight: 600, background: meta.bg, color: meta.text, borderColor: meta.border }}
                          value={t.status}
                          onChange={(e) => setStatus(t.id, e.target.value)}
                        >
                          {TRYOUT_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.value}</option>)}
                        </select>
                        <button aria-label={`Edit ${t.student_name}`} className="dp-btn" style={{ ...tb, width: 'var(--dp-touch)', justifyContent: 'center', padding: 0 }} onClick={() => openEdit(t)}>
                          <Pencil size={16} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))
        )
      ) : (
      <div style={styles.card}>
        {filtered.length === 0 ? (
          <p style={{ padding: 20, color: 'var(--dp-ink-soft)', fontSize: 14 }}>No bookings.</p>
        ) : (
          <table className="dp-table">
            <thead>
              <tr>
                <th>Student</th>
                <th>Parent</th>
                <th>Phone</th>
                <th>Interested Class</th>
                <th>Date</th>
                <th>Time</th>
                <th>Confirmation</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((t) => {
                const meta = statusMeta(t.status);
                return (
                  <tr key={t.id} className="dp-row">
                    <td style={{ fontWeight: 500, minWidth: 140 }}>
                      {nameInfo(t)}
                      {t.student_age != null && <span style={{ fontWeight: 400, color: 'var(--dp-ink-faint)' }}> · {t.student_age}y</span>}
                      {t.experience && t.experience !== 'None' && <div style={{ fontSize: 12, color: 'var(--dp-warning)', fontWeight: 600 }}>{t.experience === 'Black belt' ? 'Black belt (Adv)' : 'Color belt (Inter)'}</div>}
                      {/^Booked online/.test(t.notes || '') && <div style={{ fontSize: 12, color: 'var(--dp-info)', fontWeight: 400 }}>Booked online</div>}
                    </td>
                    <td>{t.guardian_name || '—'}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{t.guardian_phone || '—'}</td>
                    <td>{t.class_name || '—'}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{t.date || '—'}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{timeLabel(t.time) || '—'}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'nowrap' }}>
                        {t.guardian_email && (
                          <button className="dp-btn" style={{ padding: '3px 8px', fontSize: 12 }} onClick={() => openEmail(t)}>
                            <Mail size={12} /> {t.confirmation_sent ? 'Sent ✓' : 'Send'}
                          </button>
                        )}
                        {t.guardian_phone && (
                          <button
                            className="dp-btn"
                            style={{ padding: '3px 8px', fontSize: 12, ...(!t.guardian_email && !t.confirmation_sent ? { background: 'var(--dp-hankook-red)', color: '#fff', borderColor: 'var(--dp-hankook-red)' } : {}) }}
                            title="Copy the confirmation to text from the dojang phone"
                            onClick={() => openText(t)}
                          >
                            <MessageSquare size={12} /> {!t.guardian_email && t.confirmation_sent ? 'Texted ✓' : 'Text'}
                          </button>
                        )}
                        {!t.guardian_email && !t.guardian_phone && <span style={{ fontSize: 12.5, color: 'var(--dp-ink-faint)' }}>No contact</span>}
                      </div>
                    </td>
                    <td>
                      <select
                        className="dp-select"
                        style={{ fontSize: 12.5, padding: '3px 6px', background: meta.bg, color: meta.text, borderColor: meta.border }}
                        value={t.status}
                        onChange={(e) => setStatus(t.id, e.target.value)}
                      >
                        {TRYOUT_STATUSES.map((s) => (
                          <option key={s.value} value={s.value}>
                            {s.value}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 4 }}>
                        {isAdmin && t.status !== 'Converted' && (
                          <button className="dp-btn" style={{ padding: '4px 8px', fontSize: 12 }} onClick={() => convertToRegistration(t)}>
                            To Enrollment
                          </button>
                        )}
                        <button aria-label="Edit" className="dp-btn" style={{ padding: 6 }} onClick={() => openEdit(t)}>
                          <Pencil size={14} />
                        </button>
                        {isAdmin && (
                          <button aria-label="Delete" className="dp-btn dp-btn-danger" style={{ padding: 6 }} onClick={() => setConfirmDeleteId(t.id)}>
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      )}
      </>}

      {modalOpen && (
        <Modal
          title={editingId ? 'Edit Trial Booking' : 'Add Trial Booking'}
          onClose={() => setModalOpen(false)}
          footer={
            <>
              <button className="dp-btn" onClick={() => setModalOpen(false)}>
                Cancel
              </button>
              <button className="dp-btn dp-btn-primary" onClick={submitForm}>
                <Check size={15} /> Save
              </button>
            </>
          }
        >
          <div style={styles.formRow}>
            <Field label="Student Name" required>
              <input className="dp-input" style={{ width: '100%' }} value={form.student_name} onChange={(e) => setForm({ ...form, student_name: e.target.value })} />
            </Field>
            <Field label="Age">
              <input
                type="number"
                min={3}
                max={80}
                className="dp-input"
                style={{ width: 90 }}
                value={form.student_age ?? ''}
                onChange={(e) => {
                  const age = e.target.value;
                  // New booking: suggest the trial class by age (10 and under → Beginner, 11+ → Intermediate B).
                  const suggest = age === '' ? form.class_name : Number(age) >= 11 ? 'Intermediate B' : 'Beginner';
                  setForm({ ...form, student_age: age, class_name: editingId || form.class_name && !['Beginner', 'Intermediate B'].includes(form.class_name) ? form.class_name : suggest });
                }}
              />
            </Field>
          </div>
          <Field label="Taekwondo Experience">
            <select className="dp-select" style={{ width: '100%' }} value={form.experience || ''} onChange={(e) => setForm({ ...form, experience: e.target.value })}>
              <option value="">—</option>
              <option value="None">No experience</option>
              <option value="Color belt">Color belt (Intermediate)</option>
              <option value="Black belt">Black belt (Advanced)</option>
            </select>
          </Field>
          <Field label="Parent / Guardian Name">
            <input className="dp-input" style={{ width: '100%' }} value={form.guardian_name || ''} onChange={(e) => setForm({ ...form, guardian_name: e.target.value })} />
          </Field>
          <Field label="Guardian Phone">
            <input className="dp-input" style={{ width: '100%' }} value={form.guardian_phone || ''} onChange={(e) => setForm({ ...form, guardian_phone: e.target.value })} />
          </Field>
          <Field label="Guardian Email">
            <input type="email" className="dp-input" style={{ width: '100%' }} value={form.guardian_email || ''} onChange={(e) => setForm({ ...form, guardian_email: e.target.value })} />
          </Field>
          <div style={styles.formRow}>
            <Field label="Interested Class">
              <input className="dp-input" style={{ width: '100%' }} value={form.class_name || ''} onChange={(e) => setForm({ ...form, class_name: e.target.value })} />
            </Field>
            <Field label="Status">
              <select className="dp-select" style={{ width: '100%' }} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                {TRYOUT_STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.value}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div style={styles.formRow}>
            <Field label="Booking Date">
              <input type="date" className="dp-input" style={{ width: '100%' }} value={form.date || ''} onChange={(e) => setForm({ ...form, date: e.target.value })} />
            </Field>
            <Field label="Booking Time">
              <input type="time" className="dp-input" style={{ width: '100%' }} value={form.time || ''} onChange={(e) => setForm({ ...form, time: e.target.value })} />
            </Field>
          </div>
          <Field label="Notes">
            <textarea className="dp-input" style={{ width: '100%', minHeight: 60, resize: 'vertical' }} value={form.notes || ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </Field>
          {formError && <p style={{ color: 'var(--dp-danger)', fontSize: 13, margin: '4px 0 0' }}>{formError}</p>}
        </Modal>
      )}

      {email && (
        <EmailComposeModal
          draft={email}
          onClose={() => setEmail(null)}
          onSent={async (at) => {
            if (email.followupId) {
              await markFollowed(email.followupId, at);
              setEmail(null);
              return;
            }
            await supabase.from('tryouts').update({ confirmation_sent: true }).eq('id', email.tryoutId);
            setEmail(null);
            fetchTryouts();
          }}
        />
      )}

      {textMsg && <TextCopyModal msg={textMsg} onClose={() => setTextMsg(null)} />}

      {confirmDeleteId && <ConfirmDialog message="Delete this booking? This can't be undone." onCancel={() => setConfirmDeleteId(null)} onConfirm={() => confirmDelete(confirmDeleteId)} />}
    </div>
  );
}
