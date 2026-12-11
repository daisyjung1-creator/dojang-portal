import React, { useEffect, useState } from 'react';
import { Check, Mail, Plus, X, Users, Send } from 'lucide-react';
import { supabase } from '../../supabaseClient';
import { styles } from '../../lib/uiStyles';
import { BELTS } from '../../lib/constants';
import { todayISO, PLANS } from '../../lib/billingDates';
import Field from '../../components/Field';
import ClassPicker from '../../components/ClassPicker';
import ClassDaysPicker from '../../components/ClassDaysPicker';
import WelcomeEmailModal from '../../components/WelcomeEmailModal';
import { allClassNames } from '../../lib/classes';
import { suggestedTuition } from '../students/StudentsPage';
import CustomerPicker from '../invoices/CustomerPicker';
import OnlineRegistrations, { kidName, JOIN_URL } from './OnlineRegistrations';
import EmailComposeModal from '../../components/EmailComposeModal';
import { REREGISTRATION_FEE } from '../../lib/tuitionBilling';

// Parent / family details — entered once for all the children.
function emptyFamily() {
  return { existing_customer_id: '', guardian_name: '', guardian_phone: '', guardian_email: '', address: '', emergency_name: '', emergency_phone: '', payment_type: 'preauth' };
}
// Per child.
function emptyChild(copyFrom) {
  return {
    name: '',
    dob: '',
    belt: 'White',
    class_name: '',
    class_days: null,
    classes_per_week: '',
    plan: copyFrom?.plan || '1 Month',
    tuition: '',
    enroll_date: copyFrom?.enroll_date || todayISO(),
    billing_start_date: copyFrom?.billing_start_date || '',
    family_discount: !!copyFrom?.family_discount,
    billing_exempt: false,
    subsidy: false,
    subsidy_name: '',
    subsidy_amount: '',
    subsidy_end_date: '',
    medical: '',
    photo_consent: null,
    refee: null, // returning student: add the re-registration fee (null = not decided)
    notes: '',
  };
}

const sectionLabel = { fontSize: 'var(--dp-text-title)', fontWeight: 700, color: 'var(--dp-ink)', margin: '0 0 10px' };

// The family's inquiry (same email or phone) is marked Enrolled once they're in.
const digits = (v) => String(v || '').replace(/\D/g, '').slice(-10);
async function closeMatchingLeads(fam, student, leadId = null) {
  // The inquiry this sign-up came from (trial follow-up → Sign up).
  if (leadId) await supabase.from('leads').update({ status: 'Enrolled', linked_student_id: student?.id || null }).eq('id', leadId).neq('status', 'Enrolled');
  const emails = String(fam.guardian_email || '').toLowerCase().split(/[,;\s]+/).filter(Boolean);
  const phone = digits(fam.guardian_phone);
  if (!emails.length && phone.length < 7) return;
  const { data } = await supabase.from('leads').select('id, email, phone, status').neq('status', 'Enrolled');
  const hits = (data || []).filter((l) => (l.email && emails.includes(String(l.email).toLowerCase().trim())) || (phone.length >= 7 && digits(l.phone) === phone));
  for (const l of hits) await supabase.from('leads').update({ status: 'Enrolled', linked_student_id: student?.id || null }).eq('id', l.id);
}

export default function RegisterPage() {
  const [family, setFamily] = useState(emptyFamily());
  const [draftLeadId, setDraftLeadId] = useState(null); // inquiry to mark Enrolled on save
  const [kids, setKids] = useState([emptyChild()]);
  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState('');
  const [saving, setSaving] = useState(false);
  const [classes, setClasses] = useState([]);
  const [recent, setRecent] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [welcomeFor, setWelcomeFor] = useState(null); // array of students
  const [formEmail, setFormEmail] = useState(null); // draft: email the online registration form
  // The online registration (from /join) currently loaded into the form.
  const [fromOnline, setFromOnline] = useState(null);
  const [onlineReload, setOnlineReload] = useState(0);
  // Former students (withdrawn), to spot someone coming back.
  const [former, setFormer] = useState([]);
  useEffect(() => {
    supabase.from('students').select('id, name, dob, withdrawn_date').eq('status', 'withdrawn').then(({ data }) => setFormer(data || []));
  }, []);
  const norm = (n) => String(n || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const formerMatch = (k) => k.name.trim().length > 2 && former.find((f) => norm(f.name) === norm(k.name) && (!k.dob || !f.dob || k.dob === f.dob));

  // Fill the form from an online registration. The parent's class picks come
  // in as they chose them; change anything before saving.
  function loadOnline(r) {
    const f = r.family || {};
    const email = (f.email || '').trim().toLowerCase();
    const match = email && customers.find((c) => c.active !== false && String(c.email || '').toLowerCase().split(/[,;\s]+/).includes(email));
    setFamily({
      existing_customer_id: match ? match.id : '',
      guardian_name: f.guardian_name || '',
      guardian_phone: f.phone || '',
      guardian_email: f.email || '',
      address: [f.address, f.postal].filter(Boolean).join(', '),
      emergency_name: f.emergency_name || '',
      emergency_phone: f.emergency_phone || '',
      payment_type: /Credit Card|PAD/.test(String(r.plan || '')) ? 'preauth' : 'manual',
    });
    const start = r.start_date || todayISO();
    const perWeek = ['2', '3', '4'].includes(r.frequency) ? r.frequency : '';
    setKids(
      (r.kids || []).map((k) => {
        const notes = [
          `Online registration ${String(r.created_at).slice(0, 10)}${r.adult_student ? ' (adult student)' : ''}.`,
          k.instructions ? `Emergency instructions: ${k.instructions}` : '',
          !r.adult_student && f.relationship ? `Guardian: ${f.relationship}` : '',
          f.emergency_relationship ? `Emergency contact: ${f.emergency_relationship}` : '',
          r.frequency === 'other' ? `Program: ${r.other_program}` : '',
          f.heard ? `Heard about us: ${f.heard === 'Other' ? f.heard_other || 'Other' : f.heard}` : '',
        ].filter(Boolean).join('\n');
        return {
          ...emptyChild(),
          name: kidName(k),
          dob: k.dob || '',
          class_name: k.class_name || '',
          class_days: k.class_days && k.class_days.length ? k.class_days : null,
          classes_per_week: perWeek ? Number(perWeek) : '',
          plan: /^Monthly/.test(String(r.plan || '')) ? '1 Month' : '3 Months',
          tuition: perWeek ? suggestedTuition(Number(perWeek), /^Monthly/.test(String(r.plan || '')) ? '1 Month' : '3 Months') : '',
          enroll_date: start,
          billing_start_date: start,
          medical: k.medical ? k.medical_detail || 'Yes (see registration)' : '',
          photo_consent: r.photo_consent == null ? null : !!r.photo_consent,
          notes,
        };
      })
    );
    setFromOnline({
      id: r.id,
      names: (r.kids || []).map(kidName).join(', '),
      family: match ? match.name : null,
      // Card the family saved on the form's card step (moves to the family on Register).
      card: r.card_profile_code
        ? { code: r.card_profile_code, mode: r.card_profile_mode, last4: r.card_last4, expiry: r.card_expiry, type: r.card_type, saved_at: r.card_saved_at, consent: r.card_consent }
        : null,
    });
    setFormError('');
    setSuccess('');
    setTimeout(() => document.getElementById('enroll-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  }

  useEffect(() => {
    // Picks up a draft handed off from a converted trial booking, if any.
    const draft = sessionStorage.getItem('registerDraft');
    if (draft) {
      const d = JSON.parse(draft);
      setDraftLeadId(d.lead_id || null);
      setFamily((f) => ({ ...f, guardian_name: d.guardian_name || '', guardian_phone: d.guardian_phone || '', guardian_email: d.guardian_email || '', address: d.address || '' }));
      if (Array.isArray(d.kids) && d.kids.length) setKids(d.kids.map((k) => ({ ...emptyChild(), name: k.name || '', class_name: k.class_name || '', dob: k.dob || '' })));
      else setKids([{ ...emptyChild(), name: d.name || '', class_name: d.class_name || '', dob: d.dob || '' }]);
      sessionStorage.removeItem('registerDraft');
    }
    loadClasses();
    loadQueue();
    supabase.from('customers').select('id, name, email, phone, address, active').order('name').then(({ data }) => setCustomers(data || []));
  }, []);

  async function loadClasses() {
    const { data } = await supabase.from('students').select('class_name');
    setClasses(allClassNames(data || []));
  }

  async function loadQueue() {
    const { data } = await supabase.from('students').select('*').order('created_at', { ascending: false }).limit(15);
    setRecent(data || []);
  }

  // Adding a child to a family that's already here: copy the parent details
  // from one of its students.
  async function pickFamily(customerId) {
    if (!customerId) return setFamily((f) => ({ ...f, existing_customer_id: '' }));
    const [{ data: st }, { data: c }] = await Promise.all([
      supabase.from('students').select('guardian_name, guardian_phone, guardian_email, address, emergency_name, emergency_phone').eq('customer_id', customerId).limit(1),
      supabase.from('customers').select('name, email, phone, address, payment_type').eq('id', customerId).maybeSingle(),
    ]);
    const s = st?.[0] || {};
    setFamily({
      existing_customer_id: customerId,
      guardian_name: s.guardian_name || '',
      guardian_phone: s.guardian_phone || c?.phone || '',
      guardian_email: s.guardian_email || c?.email || '',
      address: s.address || c?.address || '',
      emergency_name: s.emergency_name || '',
      emergency_phone: s.emergency_phone || '',
      payment_type: c?.payment_type || 'preauth',
    });
  }

  const setKid = (i, patch) => setKids((list) => list.map((k, j) => (j === i ? { ...k, ...patch } : k)));
  const addKid = () => setKids((list) => [...list, emptyChild(list[list.length - 1])]);
  const removeKid = (i) => setKids((list) => list.filter((_, j) => j !== i));

  async function submitRegistration() {
    const named = kids.filter((k) => k.name.trim());
    if (!named.length) return setFormError('Please enter the student’s name.');
    if (named.length < kids.length) return setFormError('Every child needs a name (or remove the empty one).');
    const bad = named.find((k) => k.subsidy && !k.subsidy_end_date);
    if (bad) return setFormError(`${bad.name}: enter when the subsidy ends.`);
    setSaving(true);
    setFormError('');
    const fam = {
      guardian_name: family.guardian_name.trim() || null,
      guardian_phone: family.guardian_phone.trim() || null,
      guardian_email: family.guardian_email.trim() || null,
      address: family.address.trim() || null,
      emergency_name: family.emergency_name.trim() || null,
      emergency_phone: family.emergency_phone.trim() || null,
    };
    let customerId = family.existing_customer_id || null;
    const created = [];
    for (const k of named) {
      const row = {
        ...fam,
        name: k.name.trim(),
        dob: k.dob || null,
        belt: k.belt || 'White',
        class_name: k.class_name || null,
        classes_per_week: k.classes_per_week === '' ? null : Number(k.classes_per_week),
        class_days: k.class_days && k.class_days.length ? k.class_days : null,
        plan: k.plan || '1 Month',
        tuition: k.tuition === '' ? null : Number(k.tuition),
        enroll_date: k.enroll_date || todayISO(),
        billing_start_date: k.billing_start_date || null,
        family_discount: !!k.family_discount,
        billing_exempt: !!k.billing_exempt,
        subsidy: !!k.subsidy,
        subsidy_name: k.subsidy ? k.subsidy_name || 'KidSport' : null,
        subsidy_amount: k.subsidy && k.subsidy_amount !== '' ? Number(k.subsidy_amount) : null,
        subsidy_end_date: k.subsidy ? k.subsidy_end_date || null : null,
        medical: String(k.medical || '').trim() || null,
        photo_consent: k.photo_consent ?? null,
        reregistration_fee_due: k.refee ?? !!formerMatch(k),
        notes: k.notes.trim() || null,
        // Siblings go into the same family as the first child.
        customer_id: customerId,
      };
      const { data, error } = await supabase.from('students').insert(row).select();
      if (error) {
        setSaving(false);
        setFormError(`Could not register ${row.name}: ${error.message}` + (created.length ? ` (${created.map((c) => c.name).join(', ')} already saved)` : ''));
        return;
      }
      created.push(data[0]);
      customerId = customerId || data[0].customer_id || null;
    }
    if (customerId && family.payment_type) {
      await supabase.from('customers').update({ payment_type: family.payment_type }).eq('id', customerId);
    }
    let cardNote = '';
    if (customerId && fromOnline?.card) {
      // The card saved with the online registration becomes the family's card
      // (unless the family already has one — then it stays on the registration).
      const { data: cust } = await supabase.from('customers').select('card_profile_code, card_last4').eq('id', customerId).maybeSingle();
      const k = fromOnline.card;
      if (cust?.card_profile_code) {
        cardNote = ` The family already has a saved card (ending ${cust.card_last4 || '····'}), so the card from the registration (ending ${k.last4 || '····'}) was not used.`;
      } else {
        const { error: cardErr } = await supabase
          .from('customers')
          .update({
            card_profile_code: k.code,
            card_profile_mode: k.mode,
            card_series_id: null,
            card_last4: k.last4,
            card_expiry: k.expiry,
            card_type: k.type,
            card_saved_at: k.saved_at,
            card_consent: k.consent,
            card_legacy_rb_pending: false,
            payment_type: 'preauth',
          })
          .eq('id', customerId);
        cardNote = cardErr ? ` The saved card could not be moved to the family (${cardErr.message}).` : ` Saved card (${k.type || 'card'} ending ${k.last4 || '····'}) is now on the family for automatic tuition.`;
      }
    }
    await closeMatchingLeads(fam, created[0], draftLeadId);
    setDraftLeadId(null);
    if (fromOnline) {
      await supabase.from('registrations').update({ status: 'approved', student_ids: created.map((c) => c.id), handled_at: new Date().toISOString() }).eq('id', fromOnline.id);
      setFromOnline(null);
      setOnlineReload((n) => n + 1);
    }
    setSaving(false);
    setRecent((prev) => [...created.slice().reverse(), ...prev]);
    setSuccess((created.length === 1 ? `${created[0].name} registered.` : `${created.map((c) => c.name.split(' ')[0]).join(', ')} registered as one family.`) + cardNote);
    // One welcome email for the whole family, to review before it goes out.
    if (fam.guardian_email) setWelcomeFor(created);
    setFamily(emptyFamily());
    setKids([emptyChild()]);
  }

  const inp = { width: '100%' };

  // Email the online registration form (/join) to a new family.
  async function openFormEmail() {
    const { data: st } = await supabase.from('invoice_settings').select('business_name').eq('id', 1).maybeSingle();
    const business = st?.business_name || 'Champion Hankook Taekwondo';
    const first = String(family.guardian_name || '').trim();
    setFormEmail({
      title: 'Email the registration form',
      // Sent as a 'welcome'-type email so the dojang gets a copy (Bcc), like other family emails.
      type: 'welcome',
      payload: { kind: 'registration_form' },
      to: family.guardian_email || '',
      subject: `Registration form — ${business}`,
      message: `Hello${first ? ' ' + first : ''},

Thank you for choosing ${business}! Please fill in the student registration form online:

${JOIN_URL}

It takes about 10 minutes. You'll enter the student and parent details, choose the classes, read the membership terms and sign at the end. You can register brothers and sisters on the same form.

Once we receive it, we'll confirm the classes and tuition and send you a welcome email.

If you have any questions, just reply to this email.

Best regards,
Master Daisy`,
    });
  }

  return (
    <>
      <div style={styles.header}>
        <div>
          <h1 style={styles.title}>Enrollment</h1>
          <p style={styles.subtitle}>Parent details once, then each child · one welcome email for the family</p>
        </div>
      </div>

      {/* Wide screens: the form on the left, online + recent registrations on the right. */}
      <div className="dp-enroll-grid">
      <div className="dp-ea-online">
        <OnlineRegistrations onLoad={loadOnline} reloadKey={onlineReload} />
      </div>

      <div id="enroll-form" className="dp-ea-form" style={{ ...styles.card, padding: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '0 0 16px', marginBottom: 16, borderBottom: '1px solid var(--dp-line)' }}>
          <span style={{ flex: '1 1 220px', fontSize: 13, color: 'var(--dp-ink-soft)' }}>New family registering from home? Email them the online registration form.</span>
          <button className="dp-btn" style={{ minHeight: 40 }} onClick={openFormEmail}>
            <Send size={14} /> Email registration form
          </button>
        </div>
        {fromOnline && (
          <div style={{ background: 'var(--dp-canvas)', border: '1px solid var(--dp-line)', color: 'var(--dp-info)', borderRadius: 'var(--dp-radius-md)', padding: '10px 12px', fontSize: 13, marginBottom: 14, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ flex: 1 }}>
              Online registration loaded: <b>{fromOnline.names}</b>. Check the classes, set the tuition, then Register.
              {fromOnline.family && <> Matched existing family <b>{fromOnline.family}</b> by email.</>}
              {fromOnline.card && <> Card saved online: <b>{fromOnline.card.type || 'Card'} ending {fromOnline.card.last4}</b> — it moves to the family when you Register.</>}
            </span>
            <button className="dp-btn" style={{ padding: '2px 8px', fontSize: 12 }} onClick={() => { setFromOnline(null); setDraftLeadId(null); setFamily(emptyFamily()); setKids([emptyChild()]); }}>Clear</button>
          </div>
        )}
        {success && (
          <div role="status" style={{ background: 'var(--dp-success-tint)', border: '1px solid var(--dp-success-tint)', color: 'var(--dp-success)', borderRadius: 'var(--dp-radius-md)', padding: '10px 12px', fontSize: 13, marginBottom: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>{success}</span>
            <button className="dp-btn" style={{ padding: '2px 8px', fontSize: 12 }} onClick={() => setSuccess('')}>Close</button>
          </div>
        )}

        <h2 style={sectionLabel}>Parent / guardian</h2>
        <Field label="Adding to a family that's already registered? (optional)">
          <CustomerPicker customers={customers} value={family.existing_customer_id} onChange={pickFamily} includeInactive={false} />
        </Field>
        <div style={styles.formRow}>
          <Field label="Guardian name">
            <input className="dp-input" style={inp} value={family.guardian_name} onChange={(e) => setFamily({ ...family, guardian_name: e.target.value })} />
          </Field>
          <Field label="Guardian phone">
            <input className="dp-input" style={inp} value={family.guardian_phone} onChange={(e) => setFamily({ ...family, guardian_phone: e.target.value })} />
          </Field>
        </div>
        <Field label="Guardian email(s) — separate with commas; invoices go to all">
          <input className="dp-input" style={inp} placeholder="mom@example.com, dad@example.com" value={family.guardian_email} onChange={(e) => setFamily({ ...family, guardian_email: e.target.value })} />
        </Field>
        <Field label="Address">
          <textarea className="dp-input" rows={2} style={{ ...inp, resize: 'vertical' }} value={family.address} onChange={(e) => setFamily({ ...family, address: e.target.value })} />
        </Field>
        <div style={styles.formRow}>
          <Field label="Emergency contact name">
            <input className="dp-input" style={inp} value={family.emergency_name} onChange={(e) => setFamily({ ...family, emergency_name: e.target.value })} />
          </Field>
          <Field label="Emergency phone">
            <input className="dp-input" style={inp} value={family.emergency_phone} onChange={(e) => setFamily({ ...family, emergency_phone: e.target.value })} />
          </Field>
        </div>
        <Field label="How the family pays">
          <select className="dp-select" style={inp} value={family.payment_type} onChange={(e) => setFamily({ ...family, payment_type: e.target.value })}>
            <option value="preauth">Pre-authorized credit card</option>
            <option value="manual">Pays manually — debit / cash (gets invoice + reminder)</option>
          </select>
        </Field>

        {kids.map((k, i) => (
          <div key={i} style={{ border: '1px solid var(--dp-line)', borderRadius: 'var(--dp-radius-lg)', padding: '14px 14px 4px', margin: '18px 0 0', background: '#fff' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <h2 style={{ ...sectionLabel, margin: 0 }}>{kids.length === 1 ? 'Student' : `Child ${i + 1}`}</h2>
              {kids.length > 1 && (
                <button className="dp-btn" style={{ padding: '2px 8px', fontSize: 12 }} onClick={() => removeKid(i)}><X size={12} /> Remove</button>
              )}
            </div>
            <div style={styles.formRow}>
              <Field label="Student name" required>
                <input className="dp-input" style={inp} value={k.name} onChange={(e) => setKid(i, { name: e.target.value })} />
              </Field>
              <Field label="Date of birth">
                <input type="date" className="dp-input" style={inp} value={k.dob} onChange={(e) => setKid(i, { dob: e.target.value })} />
              </Field>
            </div>
            {formerMatch(k) && (
              <div style={{ background: 'var(--dp-warning-tint)', border: '1px solid var(--dp-warning-tint)', color: 'var(--dp-warning)', borderRadius: 6, padding: '8px 12px', fontSize: 13, marginBottom: 12 }}>
                {formerMatch(k).name} was a student before (withdrawn{formerMatch(k).withdrawn_date ? ` ${formerMatch(k).withdrawn_date}` : ''}). You can also reactivate the old record in Students instead.
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6, color: 'var(--dp-ink)' }}>
                  <input type="checkbox" checked={k.refee ?? true} onChange={(e) => setKid(i, { refee: e.target.checked })} /> Add the ${REREGISTRATION_FEE} re-registration fee to the first tuition invoice
                </label>
              </div>
            )}
            <div style={styles.formRow}>
              <Field label="Belt">
                <select className="dp-select" style={inp} value={k.belt} onChange={(e) => setKid(i, { belt: e.target.value })}>
                  {BELTS.map((b) => <option key={b.value} value={b.value}>{b.value}</option>)}
                </select>
              </Field>
              <Field label="Classes per week">
                <select
                  className="dp-select"
                  style={inp}
                  value={k.classes_per_week}
                  onChange={(e) => {
                    const n = e.target.value === '' ? '' : Number(e.target.value);
                    setKid(i, { classes_per_week: n, tuition: k.tuition === '' ? suggestedTuition(n, k.plan) : k.tuition });
                  }}
                >
                  <option value="">—</option>
                  {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} × per week</option>)}
                </select>
              </Field>
            </div>
            <div style={{ marginBottom: 12 }}>
              <span style={{ display: 'block', fontSize: 13, color: 'var(--dp-ink-soft)', marginBottom: 6 }}>Classes (pick all that apply)</span>
              <ClassPicker value={k.class_name || ''} onChange={(v) => setKid(i, { class_name: v })} options={classes} />
            </div>
            <ClassDaysPicker classNames={k.class_name} perWeek={k.classes_per_week} value={k.class_days} onChange={(v) => setKid(i, { class_days: v })} />
            <div style={styles.formRow}>
              <Field label="Plan">
                <select className="dp-select" style={inp} value={k.plan} onChange={(e) => setKid(i, { plan: e.target.value })}>
                  {PLANS.map((p) => <option key={p.value}>{p.value}</option>)}
                </select>
              </Field>
              <Field label={k.plan === '3 Months' ? 'Tuition per 3 months ($, before GST)' : 'Monthly tuition ($, before GST)'}>
                <input type="number" className="dp-input" style={inp} value={k.tuition} onChange={(e) => setKid(i, { tuition: e.target.value })} />
              </Field>
            </div>
            <div style={styles.formRow}>
              <Field label="Enrollment date">
                <input type="date" className="dp-input" style={inp} value={k.enroll_date} onChange={(e) => setKid(i, { enroll_date: e.target.value })} />
              </Field>
              <Field label="Billing starts (default: same)">
                <input type="date" className="dp-input" style={inp} value={k.billing_start_date || k.enroll_date || ''} onChange={(e) => setKid(i, { billing_start_date: e.target.value === k.enroll_date ? '' : e.target.value })} />
              </Field>
            </div>
            <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', marginBottom: 10 }}>
              <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13.5 }}>
                <input type="checkbox" checked={k.family_discount} onChange={(e) => setKid(i, { family_discount: e.target.checked })} /> Big family discount (20%)
              </label>
              <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13.5 }}>
                <input type="checkbox" checked={k.subsidy} onChange={(e) => setKid(i, { subsidy: e.target.checked })} /> Subsidy (KidSport etc.)
              </label>
              <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13.5 }}>
                <input type="checkbox" checked={k.billing_exempt} onChange={(e) => setKid(i, { billing_exempt: e.target.checked })} /> Coach / instructor (not invoiced)
              </label>
            </div>
            {k.subsidy && (
              <div style={styles.formRow}>
                <Field label="Subsidy">
                  <input className="dp-input" style={inp} placeholder="KidSport" value={k.subsidy_name} onChange={(e) => setKid(i, { subsidy_name: e.target.value })} />
                </Field>
                <Field label="Taken off each billing ($)">
                  <input type="number" className="dp-input" style={inp} value={k.subsidy_amount} onChange={(e) => setKid(i, { subsidy_amount: e.target.value })} />
                </Field>
                <Field label="Subsidy ends" required>
                  <input type="date" className="dp-input" style={inp} value={k.subsidy_end_date} onChange={(e) => setKid(i, { subsidy_end_date: e.target.value })} />
                </Field>
              </div>
            )}
            <div style={styles.formRow}>
              <Field label="Medical (coaches see an alert)">
                <input className="dp-input" style={inp} placeholder="None" value={k.medical || ''} onChange={(e) => setKid(i, { medical: e.target.value })} />
              </Field>
              <Field label="Promotional photos">
                <select className="dp-select" style={inp} value={k.photo_consent == null ? '' : k.photo_consent ? 'yes' : 'no'} onChange={(e) => setKid(i, { photo_consent: e.target.value === '' ? null : e.target.value === 'yes' })}>
                  <option value="">Not asked</option>
                  <option value="yes">Yes</option>
                  <option value="no">NO photos</option>
                </select>
              </Field>
            </div>
            <Field label="Notes">
              <textarea className="dp-input" style={{ ...inp, minHeight: 44, resize: 'vertical' }} value={k.notes} onChange={(e) => setKid(i, { notes: e.target.value })} />
            </Field>
          </div>
        ))}

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
          <button className="dp-btn" onClick={addKid}>
            <Plus size={14} /> Add a sibling
          </button>
          <span style={{ fontSize: 'var(--dp-text-caption)', color: 'var(--dp-ink-soft)' }}>Same parent, phone, email and address — just the child’s own details.</span>
        </div>

        {formError && <p style={{ color: 'var(--dp-danger)', fontSize: 13, margin: '12px 0 0' }}>{formError}</p>}
        <div style={{ marginTop: 18, paddingTop: 16, borderTop: '1px solid var(--dp-line)' }}>
          <button className="dp-btn dp-btn-primary" style={{ minHeight: 44, padding: '10px 20px' }} disabled={saving} onClick={submitRegistration}>
            {kids.length > 1 ? <Users size={15} /> : <Check size={15} />} {saving ? 'Saving…' : kids.length > 1 ? `Register ${kids.length} children` : 'Complete registration'}
          </button>
        </div>
      </div>

      <div className="dp-ea-recent" style={{ ...styles.card, padding: 16 }}>
        <h2 style={{ fontSize: 'var(--dp-text-title)', fontWeight: 700, margin: '0 0 6px' }}>Recently registered</h2>
        {recent.length === 0 ? (
          <p style={{ color: 'var(--dp-ink-soft)', fontSize: 13, margin: 0 }}>No students yet.</p>
        ) : (
          recent.map((w) => (
            <div key={w.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderTop: '1px solid var(--dp-line)' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{w.name}</div>
                <div style={{ fontSize: 'var(--dp-text-caption)', color: 'var(--dp-ink-soft)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  Enrolled {w.enroll_date ? new Date(w.enroll_date + 'T00:00:00').toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}
                  {' · '}
                  {w.welcome_sent_at ? <span style={{ color: 'var(--dp-success)' }}>Welcome sent {new Date(w.welcome_sent_at).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' })}</span> : w.guardian_email ? 'Welcome not sent' : 'No email on file'}
                </div>
              </div>
              <button className="dp-btn" style={{ flexShrink: 0 }} disabled={!w.guardian_email} title={w.guardian_email || 'Add a guardian email first'} onClick={() => setWelcomeFor([w])}>
                <Mail size={14} /> {w.welcome_sent_at ? 'Resend' : 'Send'}
              </button>
            </div>
          ))
        )}
      </div>
      </div>

      {formEmail && <EmailComposeModal draft={formEmail} onClose={() => setFormEmail(null)} onSent={() => { setFormEmail(null); setSuccess('Registration form emailed.'); }} />}

      {welcomeFor && (
        <WelcomeEmailModal
          students={welcomeFor}
          onClose={() => setWelcomeFor(null)}
          onSent={(at) => {
            const ids = new Set(welcomeFor.map((x) => x.id));
            setRecent((prev) => prev.map((x) => (ids.has(x.id) ? { ...x, welcome_sent_at: at } : x)));
            setWelcomeFor(null);
          }}
        />
      )}
    </>
  );
}
