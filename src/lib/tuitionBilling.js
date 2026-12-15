// Turns students' billing cycles into tuition invoices.
//
// Each student bills on their own cycle (see billingDates.js). Cycles that
// start within `leadDays` (default 7) and haven't been invoiced yet are offered
// on the Billing page. Families who pay by pre-authorized credit card don't
// get anything in advance: their invoice is made (and paid) on the billing
// date. Families who pay manually (debit / cash) get the invoice `leadDays`
// ahead. Siblings (same family = same customer) with the same
// billing date share one invoice, unless the family is set to "separate
// invoices". Big-family discount and subsidy lines are added automatically.

import { billingAnchor, currentCycleStart, nextDueDate, addDaysISO } from './billingDates';
import { round2, calcTotals, formatDate, money } from './invoiceUtils';
import { splitClasses } from './classes';

export const REREGISTRATION_FEE = 20;

// On hold (휴관) on this date: a break with a return date.
export function onHold(s, iso) {
  return !!(s && s.hold_until && iso <= s.hold_until && iso >= (s.hold_from || iso));
}

// What's left of a subsidy grant (e.g. KidSport $300) before this invoice.
// student._subsidyUsed is filled in by the Billing page from earlier invoices.
export function subsidyLeft(s) {
  if (!s || !(Number(s.subsidy_total) > 0)) return null;
  return round2(Math.max(Number(s.subsidy_total) - Number(s._subsidyUsed || 0), 0));
}

// Does a subsidy line on an invoice belong to this grant? Grants can overlap
// (an old grant's last amount on the same billing a new grant starts), so a
// line counts toward the grant with its name ("KidSports" = "KidSport").
const grantKey = (n) => String(n || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/s$/, '');
export function sameGrant(lineName, grantName) {
  const a = grantKey(lineName);
  const b = grantKey(grantName);
  return !a || !b || a === b;
}

// Students who get tuition invoices.
export function isBillable(s) {
  return s && (s.status || 'active') !== 'withdrawn' && !s.billing_exempt && Number(s.tuition) > 0 && !!billingAnchor(s);
}

// Billing dates (cycle starts) between today − graceDays and today + leadDays.
export function cyclesInWindow(student, today, leadDays = 7, graceDays = 7) {
  if (!billingAnchor(student)) return [];
  const from = addDaysISO(today, -graceDays);
  const to = addDaysISO(today, leadDays);
  const out = [];
  let d = currentCycleStart(student, from);
  if (d < from) d = nextDueDate(student, from);
  for (let i = 0; i < 6 && d <= to; i++) {
    // Membership cancelled: nothing after the last paid day.
    if (student.billing_end_date && d > student.billing_end_date) break;
    // On hold (휴관): that cycle isn't billed.
    if (d >= from && !onHold(student, d)) out.push(d);
    d = nextDueDate(student, d);
  }
  return out;
}

export function cycleEnd(student, cycleStart) {
  return addDaysISO(nextDueDate(student, cycleStart), -1);
}

const firstName = (n) => String(n || '').split(' ')[0];

// Invoice lines for one student's cycle: tuition, then discount / subsidy.
export function tuitionLines(student, cycleStart, settings = {}) {
  const tuition = round2(student.tuition);
  const three = student.plan === '3 Months';
  const perWeek = student.classes_per_week ? `${student.classes_per_week}x/week ` : '';
  const lines = [
    {
      student_id: student.id,
      cycle_start: cycleStart,
      line_kind: 'tuition',
      item_name: 'Tuition',
      description: `${student.name} — ${perWeek}${three ? '3-month' : 'monthly'} tuition (${formatDate(cycleStart)} – ${formatDate(cycleEnd(student, cycleStart))})`,
      quantity: 1,
      unit_price: tuition,
      taxable: true,
    },
  ];
  if (student.family_discount) {
    const pct = Number(settings.family_discount_pct ?? 20);
    lines.push({
      student_id: student.id,
      cycle_start: cycleStart,
      line_kind: 'discount',
      item_name: 'Discount',
      description: `Big family discount ${pct}% — ${firstName(student.name)}`,
      quantity: 1,
      unit_price: -round2((tuition * pct) / 100),
      taxable: true,
    });
  }
  const left = subsidyLeft(student);
  if (student.subsidy && (!student.subsidy_status || student.subsidy_status === 'approved') && Number(student.subsidy_amount) > 0 && (!student.subsidy_end_date || cycleStart <= student.subsidy_end_date) && left !== 0) {
    const months = three ? 3 : 1;
    const name = (student.subsidy_name || 'Subsidy').trim();
    // subsidy_amount is what comes off each billing (one invoice), whatever the plan.
    let amt = round2(Number(student.subsidy_amount));
    if (left != null) amt = Math.min(amt, left);
    // With a grant total: show the balance left and how long it's good for.
    // e.g. "KidSport for Adonis — $100.00 left of the $148.00 grant after this invoice (good until Dec 31, 2026)"
    // KidSport: families only need to know how long it lasts. Other grants
    // (e.g. a band's) show what's left of the total too.
    const kidsport = /kid\s*sport/i.test(name);
    const balance = left != null && !kidsport ? ` — ${money(left - amt)} left of the ${money(student.subsidy_total)} grant after this invoice` : '';
    const until = student.subsidy_end_date ? (balance ? ` (good until ${formatDate(student.subsidy_end_date)})` : ` — until ${formatDate(student.subsidy_end_date)}`) : '';
    lines.push({
      student_id: student.id,
      cycle_start: cycleStart,
      line_kind: 'subsidy',
      item_name: name,
      description: `${name} for ${firstName(student.name)}${months > 1 ? ` (${months} months)` : ''}${balance}${until}`,
      quantity: 1,
      unit_price: -amt,
      taxable: false,
    });
  }
  // Coming back after their membership ended (Part 7.4): one-time fee.
  if (student.reregistration_fee_due) {
    lines.push({
      student_id: student.id,
      cycle_start: cycleStart,
      line_kind: 'reregistration',
      item_name: 'Re-registration fee',
      description: `Re-registration fee — ${firstName(student.name)}`,
      quantity: 1,
      unit_price: round2(Number(settings.reregistration_fee ?? REREGISTRATION_FEE)),
      taxable: true,
    });
  }
  return lines;
}

// invoicedCycles: Set of `${student_id}|${cycle_start}` already on a live invoice.
// Returns proposed invoices: [{ key, customer, students, due_date, lines, totals, past }]
export const isManual = (cust) => !!cust && cust.payment_type === 'manual';

export function proposeInvoices({ students, customers, invoicedCycles, today, settings = {} }) {
  const manualLead = Number(settings.invoice_lead_days ?? 7);
  const custById = Object.fromEntries((customers || []).map((c) => [c.id, c]));
  const groups = {};
  for (const s of students) {
    if (!isBillable(s)) continue;
    const cust = custById[s.customer_id] || null;
    for (const d of cyclesInWindow(s, today, isManual(cust) ? manualLead : 0)) {
      if (invoicedCycles.has(`${s.id}|${d}`)) continue;
      const key = (cust && !cust.separate_invoices ? 'c:' + cust.id : 's:' + s.id) + '|' + d;
      (groups[key] = groups[key] || { key, customer: cust, students: [], due_date: d, lines: [] }).students.push(s);
    }
  }
  return Object.values(groups)
    .map((g) => {
      g.students.sort((a, b) => a.name.localeCompare(b.name));
      g.lines = g.students.flatMap((s) => tuitionLines(s, g.due_date, settings));
      g.totals = calcTotals(g.lines, settings.gst_rate ?? 5);
      g.past = g.due_date < today;
      g.manual = isManual(g.customer);
      return g;
    })
    .sort((a, b) => (a.due_date === b.due_date ? familyName(a).localeCompare(familyName(b)) : a.due_date < b.due_date ? -1 : 1));
}

export function familyName(g) {
  return (g.customer && g.customer.name) || g.students.map((s) => s.name).join(' & ');
}

// Header for saveInvoice().
export function invoiceHeader(g, settings, today) {
  const c = g.customer || {};
  const first = g.students[0] || {};
  return {
    customer_id: c.id || null,
    customer_name: c.name || g.students.map((s) => s.name).join(' & '),
    customer_email: c.email || first.guardian_email || '',
    customer_address: c.address || first.address || '',
    invoice_date: today,
    due_date: g.due_date < today ? today : g.due_date,
    gst_rate: settings.gst_rate ?? 5,
    notes: '',
  };
}

export function classesLabel(s) {
  return splitClasses(s.class_name).join(', ');
}
