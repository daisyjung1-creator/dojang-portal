import { nowEdm } from '../../lib/edmontonTime.js';
import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { Plus, Printer, Trash2, Pencil, Check, ChevronDown, ChevronRight, ChevronLeft, AlertTriangle, Mail, Download } from 'lucide-react';
import { supabase } from '../../supabaseClient';
import { styles } from '../../lib/uiStyles';
import Modal from '../../components/Modal';
import Field from '../../components/Field';
import ConfirmDialog from '../../components/ConfirmDialog';
import { money, formatDate, localISO } from '../../lib/invoiceUtils';
import { PrintPortal } from '../invoices/InvoicePreview';
import { calcPayslip, ytdTotals, ratesFor, PAY_TYPES, PAYROLL_RATES, parseHours, hours2 } from '../../lib/payroll';
import PayslipDocument from './PayslipDocument';
import { loadPayHours, fmtHours } from '../../lib/clockPayHours';
import { queueEmail } from '../invoices/api';
import { confirmSend } from '../../components/ConfirmSend';

// Queue payslip emails (the PDF is made and attached by the email function).
async function emailPayslips(list, empById) {
  let sent = 0;
  const skipped = [];
  for (const s of list) {
    const e = empById[s.employee_id];
    if (!e?.email) {
      skipped.push(e?.name || '?');
      continue;
    }
    await queueEmail('payslip', e.email, { payslip_id: s.id });
    sent++;
  }
  return { sent, skipped };
}
// Everything payroll in one Excel file: payslips, yearly totals, CRA
// remittances, staff and company details.
function downloadBackup(slips, employees, settings) {
  const emp = Object.fromEntries(employees.map((e) => [e.id, e]));
  const num = (v) => Math.round(Number(v || 0) * 10000) / 10000;
  const sorted = [...slips].sort((a, b) => (emp[a.employee_id]?.name || '').localeCompare(emp[b.employee_id]?.name || '') || (a.pay_date < b.pay_date ? -1 : 1));
  const payslips = sorted.map((s) => ({
    'Pay date': s.pay_date,
    Employee: emp[s.employee_id]?.name || '',
    'Period from': s.period_start || '',
    'Period to': s.period_end || '',
    'Pay type': s.pay_type || '',
    'Payment method': s.payment_method || '',
    Hours: num(s.hours),
    Rate: num(s.rate),
    'Standard pay': num(s.standard_pay),
    'Overtime hours': num(s.overtime_hours),
    'Overtime rate': num(s.overtime_rate),
    'Overtime pay': num(s.overtime_pay),
    'Vacation pay': num(s.vacation_pay),
    'Commission and bonus': num(s.bonus),
    'Sick pay': num(s.sick_pay),
    Expenses: num(s.expenses),
    'Gross pay': num(s.gross),
    'Income tax': num(s.tax),
    CPP: num(s.cpp),
    EI: num(s.ei),
    'Other deductions': num(s.other_deductions),
    'Total deductions': num(s.total_deductions),
    'Net pay': num(s.net),
    Emailed: s.emailed_at ? String(s.emailed_at).slice(0, 10) : '',
    Notes: s.notes || '',
  }));
  const ytdMap = {};
  sorted.forEach((s) => {
    const k = `${emp[s.employee_id]?.name || ''}|${String(s.pay_date).slice(0, 4)}`;
    const t = (ytdMap[k] ||= { Employee: emp[s.employee_id]?.name || '', Year: Number(String(s.pay_date).slice(0, 4)), Payslips: 0, Hours: 0, 'Gross pay': 0, 'Vacation pay': 0, 'Income tax': 0, CPP: 0, EI: 0, 'Net pay': 0 });
    t.Payslips++;
    t.Hours = num(t.Hours + Number(s.hours || 0));
    t['Gross pay'] = num(t['Gross pay'] + Number(s.gross || 0));
    t['Vacation pay'] = num(t['Vacation pay'] + Number(s.vacation_pay || 0));
    t['Income tax'] = num(t['Income tax'] + Number(s.tax || 0));
    t.CPP = num(t.CPP + Number(s.cpp || 0));
    t.EI = num(t.EI + Number(s.ei || 0));
    t['Net pay'] = num(t['Net pay'] + Number(s.net || 0));
  });
  const remitMap = {};
  slips.forEach((s) => {
    const t = (remitMap[s.pay_date] ||= { 'Pay date': s.pay_date, Staff: 0, 'CPP (employee)': 0, 'CPP (employer)': 0, 'EI (employee)': 0, 'EI (employer 1.4x)': 0, 'Income tax': 0 });
    t.Staff++;
    t['CPP (employee)'] = num(t['CPP (employee)'] + Number(s.cpp || 0));
    t['EI (employee)'] = num(t['EI (employee)'] + Number(s.ei || 0));
    t['Income tax'] = num(t['Income tax'] + Number(s.tax || 0));
  });
  const remits = Object.values(remitMap)
    .sort((a, b) => (a['Pay date'] < b['Pay date'] ? -1 : 1))
    .map((t) => {
      t['CPP (employer)'] = t['CPP (employee)'];
      t['EI (employer 1.4x)'] = Math.round(t['EI (employee)'] * 140) / 100;
      const d = new Date(t['Pay date'] + 'T00:00:00');
      const due = new Date(d.getFullYear(), d.getMonth() + 1, 15);
      return { ...t, 'Total to CRA': num(t['CPP (employee)'] * 2 + t['EI (employee)'] + t['EI (employer 1.4x)'] + t['Income tax']), 'Due by': `${due.getFullYear()}-${pad(due.getMonth() + 1)}-15` };
    });
  const staff = employees.map((e) => ({
    Name: e.name,
    'Hourly rate': num(e.hourly_rate),
    'Vacation %': e.vacation_pct ?? 4,
    'Pay type': e.pay_type,
    'Payment method': e.payment_method,
    Address: e.address || '',
    Phone: e.phone || '',
    Email: e.email || '',
    SIN: e.sin_masked || '',
    'Payroll #': e.payroll_no || '',
    Active: e.active === false ? 'No' : 'Yes',
  }));
  const company = [
    { Field: 'Company name', Value: settings.company_name || '' },
    { Field: 'Address', Value: settings.address || '' },
    { Field: 'Phone', Value: settings.phone || '' },
    { Field: 'Email', Value: settings.email || '' },
    { Field: 'Questions contact', Value: settings.contact_line || '' },
    { Field: 'Backup made', Value: new Date().toLocaleString('en-CA') },
  ];
  const wb = XLSX.utils.book_new();
  const add = (rows, name, widths) => {
    const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{}]);
    if (widths) ws['!cols'] = widths.map((w) => ({ wch: w }));
    XLSX.utils.book_append_sheet(wb, ws, name);
  };
  add(payslips, 'Payslips', [11, 22, 11, 11, 9, 13, 8, 7, 11, 9, 9, 10, 10, 10, 9, 9, 10, 10, 8, 8, 10, 11, 10, 11, 24]);
  add(Object.values(ytdMap), 'Yearly totals', [22, 6, 9, 9, 11, 11, 10, 9, 9, 11]);
  add(remits, 'CRA remittances', [11, 6, 13, 13, 12, 15, 10, 12, 11]);
  add(staff, 'Staff', [22, 10, 9, 9, 13, 26, 14, 28, 12, 9, 7]);
  add(company, 'Company', [20, 50]);
  XLSX.writeFile(wb, `Payroll-backup-${localISO()}.xlsx`);
}

const emailNote = ({ sent, skipped }) => `${sent} payslip${sent === 1 ? '' : 's'} emailed (PDF attached).${skipped.length ? ' No email on file: ' + skipped.join(', ') + '.' : ''}`;

const pad = (n) => String(n).padStart(2, '0');
const addDays = (iso, n) => {
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const daysBetween = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000);
function monthRange(offset = -1) {
  const d = nowEdm();
  const m = new Date(d.getFullYear(), d.getMonth() + offset, 1);
  const end = new Date(m.getFullYear(), m.getMonth() + 1, 0);
  return { from: `${m.getFullYear()}-${pad(m.getMonth() + 1)}-01`, to: `${end.getFullYear()}-${pad(end.getMonth() + 1)}-${pad(end.getDate())}` };
}

export default function PayrollPage() {
  const [tab, setTab] = useState('run');
  const [employees, setEmployees] = useState([]);
  const [slips, setSlips] = useState([]);
  const [settings, setSettings] = useState({});
  const [remittances, setRemittances] = useState([]);
  const [remitMissing, setRemitMissing] = useState(false);
  const [flash, setFlash] = useState({ text: '', error: false });
  const [view, setView] = useState(null);
  const [editEmp, setEditEmp] = useState(null);
  const say = (text, error = false) => setFlash({ text, error });

  async function loadAll() {
    const [{ data: e }, { data: s }, { data: st }] = await Promise.all([
      supabase.from('payroll_employees').select('*').order('name'),
      supabase.from('payslips').select('*').order('pay_date', { ascending: false }),
      supabase.from('payroll_settings').select('*').eq('id', 1).maybeSingle(),
    ]);
    setEmployees(e || []);
    setSlips(s || []);
    setSettings(st || {});
    // CRA payments marked paid (table from migration 105; screen still works without it).
    const { data: rm, error: rmErr } = await supabase.from('cra_remittances').select('*');
    setRemittances(rm || []);
    setRemitMissing(!!rmErr);
  }
  useEffect(() => {
    loadAll();
  }, []);

  const empById = useMemo(() => Object.fromEntries(employees.map((e) => [e.id, e])), [employees]);

  return (
    <>
      <div style={styles.header}>
        <div>
          <h1 style={styles.title}>Payroll</h1>
          <p style={styles.subtitle}>Enter hours worked → payslips with vacation pay, CPP and EI</p>
        </div>
        <button className="dp-btn" onClick={() => downloadBackup(slips, employees, settings)} title="Download every payslip, yearly totals, CRA remittances and staff details as an Excel file">
          <Download size={15} /> Backup (Excel)
        </button>
      </div>

      <div style={{ display: 'flex', gap: 6, marginBottom: 14, flexWrap: 'wrap' }}>
        {[
          ['run', 'Run payroll'],
          ['slips', `Payslips (${slips.length})`],
          ['cra', 'Tax payable to CRA'],
          ['staff', 'Staff & settings'],
        ].map(([k, l]) => (
          <button key={k} className={'dp-btn' + (tab === k ? ' dp-btn-dark' : '')} style={tab === k ? { background: 'var(--dp-ink)', color: '#fff', borderColor: 'var(--dp-ink)' } : undefined} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </div>

      {flash.text && <p style={{ background: flash.error ? 'var(--dp-danger-tint)' : 'var(--dp-success-tint)', color: flash.error ? 'var(--dp-danger)' : 'var(--dp-success)', padding: '8px 12px', borderRadius: 6, fontSize: 13, margin: '0 0 12px' }}>{flash.text}</p>}

      {tab === 'run' && <RunPayroll employees={employees} slips={slips} onSaved={async (ids, note = '') => { await loadAll(); say(`${ids.length} payslip${ids.length === 1 ? '' : 's'} saved.${note}`); setTab('slips'); }} onError={(m) => say(m, true)} />}
      {tab === 'slips' && <SlipList slips={slips} empById={empById} onView={setView} onDeleted={() => { loadAll(); say('Payslip deleted.'); }} onEmailed={(m) => { loadAll(); say(m); }} />}
      {tab === 'cra' && <CraTab slips={slips} remittances={remittances} tableMissing={remitMissing} onChanged={async (m) => { await loadAll(); say(m); }} onError={(m) => say(m, true)} />}
      {tab === 'staff' && (
        <StaffTab
          employees={employees}
          settings={settings}
          onEdit={setEditEmp}
          onSettingsSaved={async () => { await loadAll(); say('Company details saved.'); }}
        />
      )}

      {view && (
        <PayslipView
          slip={view}
          employee={empById[view.employee_id]}
          ytd={ytdTotals(slips, view.employee_id, view.pay_date)}
          settings={settings}
          onClose={() => setView(null)}
          onEmailed={loadAll}
        />
      )}
      {editEmp && (
        <EmployeeModal
          employee={editEmp}
          onClose={() => setEditEmp(null)}
          onSaved={async () => { setEditEmp(null); await loadAll(); say('Staff saved.'); }}
        />
      )}
    </>
  );
}

// ── Run payroll ──────────────────────────────────────────────────────────────
function RunPayroll({ employees, slips, onSaved, onError }) {
  // One run per month worked. Monthly staff get one line (the whole month,
  // paid on the 1st of the next month). Bi-weekly staff get one line per
  // 2-week pay period that ends in that month (usually 2, sometimes 3).
  const [month, setMonth] = useState(monthRange(-1).from.slice(0, 7));
  const [y, m] = month.split('-').map(Number);
  const from = `${month}-01`;
  const to = `${month}-${pad(new Date(y, m, 0).getDate())}`;
  const defaultPay = m === 12 ? `${y + 1}-01-01` : `${y}-${pad(m + 1)}-01`;
  const [payOverride, setPayOverride] = useState({});
  const payDate = payOverride['month:' + month] || defaultPay;
  const setPayDate = (d) => setPayOverride((o) => ({ ...o, ['month:' + month]: d }));
  const shiftMonth = (n) => {
    const d = new Date(y, m - 1 + n, 1);
    setMonth(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`);
  };
  const monthLabel = new Date(y, m - 1, 1).toLocaleDateString('en-CA', { month: 'long', year: 'numeric' });
  const [rows, setRows] = useState({});
  const [open, setOpen] = useState({});
  const [saving, setSaving] = useState(false);
  const [sendEmail, setSendEmail] = useState(true);
  const active = employees.filter((e) => e.active !== false);
  const isBi = (e) => e.pay_type === 'Bi-weekly';
  const hasBi = active.some(isBi);

  // Bi-weekly schedule: periods are 14 days and end on the same weekday,
  // lined up with the last bi-weekly payslip (first time: last Saturday).
  // Pay day keeps the same gap after the period end (first time: 6 days,
  // the Friday after).
  const lastBi = useMemo(
    () => slips.filter((s) => s.pay_type === 'Bi-weekly' && s.period_end).sort((a, b) => (a.period_end < b.period_end ? 1 : -1))[0],
    [slips]
  );
  const suggestedEnd = () => {
    if (lastBi) return lastBi.period_end;
    const t = nowEdm();
    return addDays(localISO(t), -(((t.getDay() + 1) % 7) || 7));
  };
  const [biEnd, setBiEnd] = useState(suggestedEnd);
  useEffect(() => { setBiEnd(suggestedEnd()); }, [lastBi?.period_end]);
  const payGap = lastBi && lastBi.pay_date ? daysBetween(lastBi.period_end, lastBi.pay_date) : 6;
  const biPeriods = useMemo(() => {
    const out = [];
    let end = addDays(biEnd, 14 * Math.ceil(daysBetween(biEnd, from) / 14));
    for (; end <= to; end = addDays(end, 14)) out.push({ from: addDays(end, -13), to: end });
    return out;
  }, [biEnd, from, to]);
  const short = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-CA', { month: 'short', day: 'numeric' });

  // One line per payslip this run will make.
  const lines = active.flatMap((e) =>
    isBi(e)
      ? biPeriods.map((p, i) => {
          const key = `${e.id}|${p.to}`;
          return { key, e, from: p.from, to: p.to, payDate: payOverride[key] || addDays(p.to, payGap), bi: true, n: i + 1, of: biPeriods.length };
        })
      : [{ key: e.id, e, from, to, payDate, bi: false }]
  );

  // Paid hours from Staff Clock → Pay Hours (clock times trimmed to the
  // schedule) for staff linked to a Staff Clock name, per pay period.
  // clock[range] = null while loading.
  const ranges = [...new Set(lines.map((l) => `${l.from}|${l.to}`))];
  const rangesKey = ranges.sort().join(',');
  const [clock, setClock] = useState({});
  useEffect(() => {
    let live = true;
    ranges.forEach((rg) => {
      if (clock[rg] !== undefined) return;
      setClock((c) => ({ ...c, [rg]: null }));
      const [a, b] = rg.split('|');
      loadPayHours(a, b).then((d) => live && setClock((c) => ({ ...c, [rg]: d }))).catch(() => live && setClock((c) => ({ ...c, [rg]: {} })));
    });
    return () => { live = false; };
  }, [rangesKey]);
  const clockMins = (l) => {
    const d = clock[`${l.from}|${l.to}`];
    return l.e.attendance_employee_id && d ? d[l.e.attendance_employee_id]?.total ?? 0 : null;
  };
  const clockReady = ranges.every((rg) => clock[rg]);

  // Hours start from Staff Clock's Pay Hours and can still be typed over.
  // Everyone with an hourly rate starts ticked.
  const linesKey = lines.map((l) => l.key + '@' + l.payDate).join(',');
  useEffect(() => {
    setRows((prev) => {
      const next = {};
      lines.forEach((l) => {
        const e = l.e;
        // Keep what was typed on a line unless its pay date changed.
        if (prev[l.key]?._touched && prev[l.key]._pd === l.payDate) {
          next[l.key] = prev[l.key];
          return;
        }
        const done = slips.find((x) => x.employee_id === e.id && x.pay_date === l.payDate);
        if (done) {
          next[l.key] = {
            _pd: l.payDate,
            include: true,
            hours: Number(done.hours),
            rate: Number(done.rate),
            overtime_hours: Number(done.overtime_hours || 0),
            overtime_rate: Number(done.overtime_rate || 0),
            bonus: Number(done.bonus || 0),
            sick_pay: Number(done.sick_pay || 0),
            expenses: Number(done.expenses || 0),
            tax: Number(done.tax || 0),
            other_deductions: Number(done.other_deductions || 0),
            notes: done.notes || '',
          };
          return;
        }
        next[l.key] = {
          _pd: l.payDate,
          include: !!e.hourly_rate,
          hours: clockMins(l) ? hours2(clockMins(l) / 60).toFixed(2) : '',
          rate: e.hourly_rate ?? '',
          overtime_hours: 0,
          overtime_rate: e.hourly_rate ? Math.round(e.hourly_rate * 150) / 100 : 0,
          bonus: 0,
          sick_pay: 0,
          expenses: 0,
          tax: '',
          other_deductions: 0,
          notes: '',
        };
      });
      return next;
    });
  }, [employees, linesKey, slips.length, clockReady]);

  // Work every line out in pay-date order, so a second pay in the same run
  // counts the first one's CPP / EI toward the yearly maximum.
  const runPays = new Set(lines.map((l) => `${l.e.id}|${l.payDate}`));
  const others = slips.filter((s) => !runPays.has(`${s.employee_id}|${s.pay_date}`));
  const calcs = {};
  [...lines].sort((a, b) => (a.payDate < b.payDate ? -1 : 1)).forEach((l) => {
    const r = rows[l.key];
    if (!r) return;
    const ytd = ytdTotals(others, l.e.id, l.payDate, { inclusive: false });
    lines.forEach((o) => {
      const c = calcs[o.key];
      if (c && o.e.id === l.e.id && o.payDate < l.payDate && o.payDate.slice(0, 4) === l.payDate.slice(0, 4) && rows[o.key]?.include && parseHours(rows[o.key]?.hours) > 0) {
        ytd.cpp += c.cpp;
        ytd.ei += c.ei;
      }
    });
    calcs[l.key] = calcPayslip({ ...r, pay_date: l.payDate, pay_type: l.e.pay_type, vacation_pct: l.e.vacation_pct ?? 4 }, ytd);
  });
  const calc = (l) => calcs[l.key] || null;
  const set = (k, f, v) => setRows((x) => ({ ...x, [k]: { ...x[k], [f]: v, _touched: true } }));
  const chosen = lines.filter((l) => rows[l.key]?.include && parseHours(rows[l.key]?.hours) > 0);
  const missingHours = lines.filter((l) => rows[l.key]?.include && !(parseHours(rows[l.key]?.hours) > 0));
  const existing = chosen.filter((l) => slips.some((s) => s.employee_id === l.e.id && s.pay_date === l.payDate));
  const lineName = (l) => l.e.name.split(' ')[0] + (l.bi ? ` (${short(l.payDate)})` : '');

  async function save() {
    setSaving(true);
    const out = chosen.map((l) => {
      const r = rows[l.key];
      const c = calc(l);
      return {
        employee_id: l.e.id,
        pay_date: l.payDate,
        period_start: l.from,
        period_end: l.to,
        pay_type: l.e.pay_type,
        payment_method: l.e.payment_method,
        hours: parseHours(r.hours),
        rate: Number(r.rate) || 0,
        overtime_hours: parseHours(r.overtime_hours),
        overtime_rate: Number(r.overtime_rate) || 0,
        notes: r.notes || null,
        ...c,
      };
    });
    const { data: saved, error } = await supabase.from('payslips').upsert(out, { onConflict: 'employee_id,pay_date' }).select();
    if (error) {
      setSaving(false);
      return onError('Could not save: ' + error.message);
    }
    let note = '';
    if (sendEmail) {
      try {
        note = ' ' + emailNote(await emailPayslips(saved || [], Object.fromEntries(employees.map((e) => [e.id, e]))));
      } catch (err) {
        note = ' Could not email: ' + (err.message || err);
      }
    }
    setSaving(false);
    onSaved(out.map((o) => o.employee_id), note);
  }

  const rates = ratesFor(payDate);
  // What goes to CRA: employee + employer CPP, EI (employer pays 1.4×) and
  // income tax — due by the 15th of the month after pay day, so pays dated in
  // different months are remitted separately.
  const r2 = (n) => Math.round(n * 100) / 100;
  const totals = chosen.reduce((t, l) => {
    const c = calc(l);
    return { net: t.net + c.net, gross: t.gross + c.gross };
  }, { net: 0, gross: 0 });
  const remits = Object.values(
    chosen.reduce((g, l) => {
      const c = calc(l);
      const k = l.payDate.slice(0, 7);
      const t = (g[k] ||= { month: k, cpp: 0, ei: 0, tax: 0 });
      t.cpp += c.cpp;
      t.ei += c.ei;
      t.tax += c.tax;
      return g;
    }, {})
  ).sort((a, b) => (a.month < b.month ? -1 : 1));
  const remitDue = (k) => {
    const [yy, mm] = k.split('-').map(Number);
    return new Date(yy, mm, 15).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' });
  };
  const years = [...new Set(lines.map((l) => l.payDate.slice(0, 4)))];
  const missingYear = years.find((yr) => !PAYROLL_RATES[Number(yr)]);
  const inp = (w) => ({ width: w, padding: '4px 6px', fontSize: 13, textAlign: 'right' });

  return (
    <>
      <div style={{ ...styles.card, padding: 14, display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 12 }}>
        <div>
          <div style={{ fontSize: 12.5, color: 'var(--dp-ink-soft)', marginBottom: 4 }}>Month worked</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button className="dp-btn" style={{ padding: '6px 9px' }} aria-label="Previous month" onClick={() => shiftMonth(-1)}><ChevronLeft size={15} /></button>
            <div style={{ minWidth: 150, textAlign: 'center', fontSize: 16, fontWeight: 500 }}>{monthLabel}</div>
            <button className="dp-btn" style={{ padding: '6px 9px' }} aria-label="Next month" onClick={() => shiftMonth(1)}><ChevronRight size={15} /></button>
          </div>
        </div>
        <div>
          <div style={{ fontSize: 12.5, color: 'var(--dp-ink-soft)', marginBottom: 4 }}>{hasBi ? 'Pay date (monthly staff)' : 'Pay date'}</div>
          <input type="date" className="dp-input" value={payDate} onChange={(e) => e.target.value && setPayDate(e.target.value)} />
        </div>
        {hasBi && (
          <div>
            <div style={{ fontSize: 12.5, color: 'var(--dp-ink-soft)', marginBottom: 4 }} title="Any day a 2-week pay period ends on. The others follow every 14 days.">Bi-weekly period ends on</div>
            <input type="date" className="dp-input" value={biEnd} onChange={(e) => e.target.value && setBiEnd(e.target.value)} />
          </div>
        )}
        <span style={{ fontSize: 12, color: 'var(--dp-ink-faint)', marginBottom: 14, marginLeft: 'auto' }}>
          {String(payDate).slice(0, 4)}: CPP {rates.cppRate}% over ${rates.cppExemption.toLocaleString()}/yr · EI {rates.eiRate}% · vacation pay 4% · income tax federal + Alberta (basic TD1)
        </span>
      </div>

      {missingYear && (
        <p style={{ background: 'var(--dp-warning-tint)', color: 'var(--dp-warning)', padding: '8px 12px', borderRadius: 6, fontSize: 13, margin: '0 0 12px', display: 'flex', gap: 8, alignItems: 'center' }}>
          <AlertTriangle size={15} /> {missingYear} CPP / EI / tax rates haven’t been added yet — this uses {Math.max(...Object.keys(PAYROLL_RATES).map(Number))} rates. Check the amounts against CRA’s calculator.
        </p>
      )}
      {active.length === 0 ? (
        <div style={{ ...styles.card, padding: 20, fontSize: 14, color: 'var(--dp-ink-soft)' }}>Add staff in “Staff & settings” first.</div>
      ) : (
        <div style={styles.card}>
          <table className="dp-table">
            <thead>
              <tr>
                <th style={{ width: 30 }}></th>
                <th>Staff</th>
                <th style={{ textAlign: 'right' }}>Hours</th>
                <th style={{ textAlign: 'right' }}>Rate</th>
                <th style={{ textAlign: 'right' }}>Vacation</th>
                <th style={{ textAlign: 'right' }}>Bonus / other</th>
                <th style={{ textAlign: 'right' }}>Gross</th>
                <th style={{ textAlign: 'right' }}>CPP</th>
                <th style={{ textAlign: 'right' }}>EI</th>
                <th style={{ textAlign: 'right' }}>Tax</th>
                <th style={{ textAlign: 'right' }}>Net pay</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => {
                const e = l.e;
                const k = l.key;
                const r = rows[k];
                const c = calc(l);
                const cm = clockMins(l);
                return (
                  <React.Fragment key={k}>
                    <tr className="dp-row" style={{ opacity: r?.include ? 1 : 0.55 }}>
                      <td><input type="checkbox" aria-label={`Include ${e.name}${l.bi ? ' ' + short(l.from) + ' – ' + short(l.to) : ''}`} checked={!!r?.include} onChange={(ev) => set(k, 'include', ev.target.checked)} /></td>
                      <td>
                        <button onClick={() => setOpen((o) => ({ ...o, [k]: !o[k] }))} style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 500, fontSize: 13.5, color: 'var(--dp-ink)' }}>
                          {open[k] ? <ChevronDown size={13} /> : <ChevronRight size={13} />} {e.name}{l.bi && <span style={{ fontWeight: 400, color: 'var(--dp-ink-soft)' }}>&nbsp;· pay {l.n} of {l.of}</span>}
                        </button>
                        <div style={{ fontSize: 12.5, color: 'var(--dp-ink-faint)', marginLeft: 17 }}>
                          {e.hourly_rate ? `${money(e.hourly_rate)}/h · ${e.payment_method}` : <span style={{ color: 'var(--dp-danger)' }}>no hourly rate</span>}
                        </div>
                        {l.bi && (
                          <div style={{ fontSize: 12.5, color: 'var(--dp-ink-soft)', marginLeft: 17, marginTop: 2, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                            {short(l.from)} – {short(l.to)} · paid
                            <input type="date" className="dp-input" style={{ padding: '2px 4px', fontSize: 12.5 }} aria-label={`Pay date for ${e.name}, ${short(l.from)} – ${short(l.to)}`} value={l.payDate} onChange={(ev) => ev.target.value && setPayOverride((o) => ({ ...o, [k]: ev.target.value }))} />
                          </div>
                        )}
                      </td>
                      <td style={{ textAlign: 'right' }}><input className="dp-input" style={inp(78)} inputMode="decimal" placeholder="0 or h:mm" title="Hours as a number (36.52) or hours:minutes (36:31)" value={r?.hours ?? ''} onChange={(ev) => set(k, 'hours', ev.target.value)} />
                        {String(r?.hours ?? '').includes(':') && <div style={{ fontSize: 12, color: 'var(--dp-ink-faint)' }}>= {parseHours(r.hours).toFixed(2)} h</div>}
                        {cm != null && (
                          parseHours(r?.hours) === hours2(cm / 60)
                            ? <div style={{ fontSize: 12, color: 'var(--dp-success)' }}>From Staff Clock ({fmtHours(cm)})</div>
                            : <button className="dp-btn" style={{ fontSize: 12, padding: '2px 6px', marginTop: 3 }} title="Paid hours from Staff Clock → Pay Hours" onClick={() => set(k, 'hours', hours2(cm / 60).toFixed(2))}>Staff Clock: {fmtHours(cm)} = {hours2(cm / 60).toFixed(2)} h</button>
                        )}</td>
                      <td style={{ textAlign: 'right' }}><input className="dp-input" style={inp(62)} type="number" step="0.01" value={r?.rate ?? ''} onChange={(ev) => set(k, 'rate', ev.target.value)} /></td>
                      <td style={{ textAlign: 'right' }}>{c ? money(c.vacation_pay) : ''}</td>
                      <td style={{ textAlign: 'right' }}><input className="dp-input" style={inp(70)} type="number" step="0.01" value={r?.bonus ?? ''} onChange={(ev) => set(k, 'bonus', ev.target.value)} /></td>
                      <td style={{ textAlign: 'right' }}>{c ? money(c.gross) : ''}</td>
                      <td style={{ textAlign: 'right' }}>{c ? money(c.cpp) : ''}</td>
                      <td style={{ textAlign: 'right' }}>{c ? money(c.ei) : ''}</td>
                      <td style={{ textAlign: 'right' }}><input className="dp-input" style={inp(62)} type="number" step="0.01" title="Worked out automatically (federal + Alberta). Type an amount to use your own." placeholder={c ? c.tax.toFixed(2) : 'auto'} value={r?.tax ?? ''} onChange={(ev) => set(k, 'tax', ev.target.value)} /></td>
                      <td style={{ textAlign: 'right', fontWeight: 500 }}>{c ? money(c.net) : ''}</td>
                    </tr>
                    {open[k] && r && (
                      <tr>
                        <td></td>
                        <td colSpan={10} style={{ background: 'var(--dp-canvas)' }}>
                          <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', fontSize: 12.5, alignItems: 'center', marginBottom: 8 }}>
                            <label>Overtime hrs <input className="dp-input" style={inp(60)} inputMode="decimal" value={r.overtime_hours} onChange={(ev) => set(k, 'overtime_hours', ev.target.value)} /></label>
                            <label>OT rate <input className="dp-input" style={inp(60)} type="number" step="0.01" value={r.overtime_rate} onChange={(ev) => set(k, 'overtime_rate', ev.target.value)} /></label>
                            <label>Sick pay <input className="dp-input" style={inp(70)} type="number" step="0.01" value={r.sick_pay} onChange={(ev) => set(k, 'sick_pay', ev.target.value)} /></label>
                            <label>Expenses <input className="dp-input" style={inp(70)} type="number" step="0.01" value={r.expenses} onChange={(ev) => set(k, 'expenses', ev.target.value)} /></label>
                            <label>Other deductions <input className="dp-input" style={inp(70)} type="number" step="0.01" value={r.other_deductions} onChange={(ev) => set(k, 'other_deductions', ev.target.value)} /></label>
                            <label style={{ flex: 1, minWidth: 200 }}>Note on payslip <input className="dp-input" style={{ width: '100%', padding: '4px 6px', fontSize: 13 }} value={r.notes} onChange={(ev) => set(k, 'notes', ev.target.value)} /></label>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
          {chosen.length > 0 && (
            <div style={{ padding: '10px 14px', borderTop: '1px solid #EDEAE0', background: 'var(--dp-canvas)', fontSize: 12.5, color: 'var(--dp-ink-soft)', display: 'flex', gap: 18, flexWrap: 'wrap' }}>
              <span>Total gross <b style={{ fontWeight: 500, color: 'var(--dp-ink)' }}>{money(totals.gross)}</b></span>
              <span>Total net pay <b style={{ fontWeight: 500, color: 'var(--dp-ink)' }}>{money(totals.net)}</b></span>
              {remits.map((t) => (
                <span key={t.month} title={`CPP ${money(t.cpp)} × 2 + EI ${money(t.ei)} + employer EI ${money(t.ei * 1.4)} + tax ${money(t.tax)}`}>
                  CRA remittance{remits.length > 1 ? ` (pays dated ${new Date(t.month + '-01T00:00:00').toLocaleDateString('en-CA', { month: 'short' })})` : ''} <b style={{ fontWeight: 500, color: 'var(--dp-ink)' }}>{money(r2(t.cpp * 2 + t.ei + r2(t.ei * 1.4) + t.tax))}</b> due {remitDue(t.month)}
                  <span style={{ color: 'var(--dp-ink-faint)' }}> (CPP {money(t.cpp * 2)} · EI {money(t.ei + r2(t.ei * 1.4))} · tax {money(t.tax)})</span>
                </span>
              ))}
            </div>
          )}
          <div style={{ padding: '12px 14px', borderTop: '1px solid #EDEAE0', display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            {missingHours.length > 0 && (
              <span style={{ fontSize: 12.5, color: 'var(--dp-ink-soft)' }}>Enter hours for {missingHours.map(lineName).join(', ')}.</span>
            )}
            {existing.length > 0 && (
              <span style={{ fontSize: 12.5, color: 'var(--dp-warning)', display: 'flex', gap: 6, alignItems: 'center' }}>
                <AlertTriangle size={14} /> {existing.map(lineName).join(', ')} already {existing.length === 1 ? 'has a payslip' : 'have payslips'} for {existing.length === 1 ? formatDate(existing[0].payDate) : 'these pay dates'} — saving replaces {existing.length === 1 ? 'it' : 'them'}.
              </span>
            )}
            <label style={{ marginLeft: 'auto', display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
              <input type="checkbox" checked={sendEmail} onChange={(e) => setSendEmail(e.target.checked)} /> Email each payslip (PDF) to the staff member
            </label>
            <button className="dp-btn dp-btn-primary" disabled={!chosen.length || saving} onClick={save}>
              <Check size={15} /> {saving ? 'Saving…' : `Save ${chosen.length} payslip${chosen.length === 1 ? '' : 's'}`}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

// ── Payslip list ─────────────────────────────────────────────────────────────
function SlipList({ slips, empById, onView, onDeleted, onEmailed }) {
  const [emp, setEmp] = useState('');
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [confirm, setConfirm] = useState(null);
  const years = [...new Set(slips.map((s) => String(s.pay_date).slice(0, 4)))].sort().reverse();
  const list = slips.filter((s) => (!emp || s.employee_id === emp) && (!year || String(s.pay_date).startsWith(year)));
  const tot = (k) => list.reduce((t, s) => t + Number(s[k] || 0), 0);
  const latest = list.map((s) => s.pay_date).sort().pop();
  const unsent = list.filter((s) => s.pay_date === latest && !s.emailed_at);
  async function send(items) {
    const to = [...new Set(items.map((s) => empById[s.employee_id]?.email).filter(Boolean))].join(', ');
    const what = items.length === 1 ? `Payslip ${formatDate(items[0].pay_date)} — ${empById[items[0].employee_id]?.name || ''}` : `${items.length} payslips for ${formatDate(items[0].pay_date)}`;
    if (!(await confirmSend({ what, to }))) return;
    try {
      onEmailed(emailNote(await emailPayslips(items, empById)));
    } catch (err) {
      onEmailed('Could not email: ' + (err.message || err));
    }
  }
  return (
    <>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, alignItems: 'center' }}>
        <select className="dp-select" value={emp} onChange={(e) => setEmp(e.target.value)}>
          <option value="">All staff</option>
          {Object.values(empById).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
        <select className="dp-select" value={year} onChange={(e) => setYear(e.target.value)}>
          <option value="">All years</option>
          {(years.includes(year) || !year ? years : [year, ...years]).map((y) => <option key={y}>{y}</option>)}
        </select>
        {unsent.length > 0 && (
          <button className="dp-btn dp-btn-primary" style={{ marginLeft: 'auto' }} onClick={() => send(unsent)}>
            <Mail size={14} /> Email {unsent.length} unsent payslip{unsent.length === 1 ? '' : 's'} for {formatDate(latest)}
          </button>
        )}
      </div>
      <div style={styles.card}>
        {list.length === 0 ? (
          <p style={{ padding: 20, fontSize: 14, color: 'var(--dp-ink-soft)' }}>No payslips yet.</p>
        ) : (
          <table className="dp-table">
            <thead>
              <tr>
                <th>Pay date</th>
                <th>Staff</th>
                <th>Period</th>
                <th style={{ textAlign: 'right' }}>Hours</th>
                <th style={{ textAlign: 'right' }}>Gross</th>
                <th style={{ textAlign: 'right' }}>CPP</th>
                <th style={{ textAlign: 'right' }}>EI</th>
                <th style={{ textAlign: 'right' }}>Tax</th>
                <th style={{ textAlign: 'right' }}>Net</th>
                <th style={{ width: 110 }}></th>
              </tr>
            </thead>
            <tbody>
              {list.map((s) => (
                <tr key={s.id} className="dp-row" style={{ cursor: 'pointer' }} onClick={() => onView(s)}>
                  <td>{formatDate(s.pay_date)}</td>
                  <td style={{ fontWeight: 500 }}>{empById[s.employee_id]?.name}</td>
                  <td style={{ fontSize: 12.5, color: 'var(--dp-ink-soft)' }}>{s.period_start ? `${formatDate(s.period_start)} – ${formatDate(s.period_end)}` : s.pay_type}</td>
                  <td style={{ textAlign: 'right' }}>{Number(s.hours).toFixed(2)}</td>
                  <td style={{ textAlign: 'right' }}>{money(s.gross)}</td>
                  <td style={{ textAlign: 'right' }}>{money(s.cpp)}</td>
                  <td style={{ textAlign: 'right' }}>{money(s.ei)}</td>
                  <td style={{ textAlign: 'right' }}>{money(s.tax)}</td>
                  <td style={{ textAlign: 'right', fontWeight: 500 }}>
                    {money(s.net)}
                    {s.emailed_at && <div style={{ fontSize: 12, color: 'var(--dp-success)', fontWeight: 400 }}>Emailed</div>}
                  </td>
                  <td onClick={(e) => e.stopPropagation()} style={{ whiteSpace: 'nowrap' }}>
                    <button className="dp-btn" style={{ padding: 5, marginRight: 4 }} aria-label="Payslip" title="View / print payslip" onClick={() => onView(s)}><Printer size={13} /></button>
                    <button className="dp-btn" style={{ padding: 5, marginRight: 4 }} aria-label="Email" title={empById[s.employee_id]?.email ? `Email PDF to ${empById[s.employee_id].email}` : 'No email on file'} disabled={!empById[s.employee_id]?.email} onClick={() => send([s])}><Mail size={13} /></button>
                    <button className="dp-btn" style={{ padding: 5 }} aria-label="Delete" title="Delete payslip" onClick={() => setConfirm(s)}><Trash2 size={13} /></button>
                  </td>
                </tr>
              ))}
              <tr>
                <td colSpan={3} style={{ fontWeight: 500 }}>Total ({list.length})</td>
                <td style={{ textAlign: 'right', fontWeight: 500 }}>{tot('hours').toFixed(2)}</td>
                <td style={{ textAlign: 'right', fontWeight: 500 }}>{money(tot('gross'))}</td>
                <td style={{ textAlign: 'right', fontWeight: 500 }}>{money(tot('cpp'))}</td>
                <td style={{ textAlign: 'right', fontWeight: 500 }}>{money(tot('ei'))}</td>
                <td style={{ textAlign: 'right', fontWeight: 500 }}>{money(tot('tax'))}</td>
                <td style={{ textAlign: 'right', fontWeight: 500 }}>{money(tot('net'))}</td>
                <td></td>
              </tr>
            </tbody>
          </table>
        )}
      </div>
      {confirm && (
        <ConfirmDialog
          message={`Delete ${empById[confirm.employee_id]?.name}'s payslip for ${formatDate(confirm.pay_date)}?`}
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            await supabase.from('payslips').delete().eq('id', confirm.id);
            setConfirm(null);
            onDeleted();
          }}
        />
      )}
    </>
  );
}

function PayslipView({ slip, employee, ytd, settings, onClose, onEmailed }) {
  const [msg, setMsg] = useState('');
  const doc = <PayslipDocument slip={slip} employee={employee} ytd={ytd} settings={settings} />;
  return (
    <>
      <Modal
        title={`Payslip — ${employee?.name || ''} · ${formatDate(slip.pay_date)}`}
        onClose={onClose}
        maxWidth={860}
        footer={
          <>
            <button className="dp-btn" onClick={onClose}>Close</button>
            <button className="dp-btn" onClick={() => window.print()}><Printer size={14} /> Print / PDF</button>
            <button
              className="dp-btn dp-btn-primary"
              disabled={!employee?.email}
              title={employee?.email ? `Email PDF to ${employee.email}` : 'No email on file'}
              onClick={async () => {
                if (!(await confirmSend({ what: `Payslip ${formatDate(slip.pay_date)} — ${employee.name || ''}`, to: employee.email }))) return;
                try {
                  await queueEmail('payslip', employee.email, { payslip_id: slip.id });
                  setMsg(`Payslip (PDF) emailed to ${employee.email}.`);
                  onEmailed && onEmailed();
                } catch (err) {
                  setMsg('Could not email: ' + (err.message || err));
                }
              }}
            >
              <Mail size={14} /> Email
            </button>
          </>
        }
      >
        {msg && <p style={{ background: 'var(--dp-canvas)', color: 'var(--dp-info)', padding: '8px 12px', borderRadius: 6, fontSize: 13, margin: '0 0 12px' }}>{msg}</p>}
        <div style={{ border: '1px solid #EDEAE0', borderRadius: 8 }}>{doc}</div>
      </Modal>
      <PrintPortal>{doc}</PrintPortal>
    </>
  );
}

// ── Staff & settings ─────────────────────────────────────────────────────────
// ── Tax payable to CRA ───────────────────────────────────────────────────────
// Source deductions owed for each month pays are dated in: employee CPP +
// the same again from the employer, employee EI + 1.4× from the employer, and
// income tax withheld. Regular remitters pay by the 15th of the next month.
// The figures CRA's PD7A form asks for (gross payroll, employees in the last
// pay period) are shown too. A month can be marked paid.
function CraTab({ slips, remittances, tableMissing, onChanged, onError }) {
  const thisYear = String(new Date().getFullYear());
  const years = [...new Set([thisYear, ...slips.map((s) => String(s.pay_date).slice(0, 4))])].sort().reverse();
  const [year, setYear] = useState(thisYear);
  const [paying, setPaying] = useState(null);
  const [undo, setUndo] = useState(null);
  const [catchUp, setCatchUp] = useState(false);
  const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
  const today = localISO();
  const paidBy = Object.fromEntries(remittances.map((p) => [String(p.month).slice(0, 7), p]));

  const months = useMemo(() => {
    const g = {};
    slips.forEach((s) => {
      const k = String(s.pay_date).slice(0, 7);
      const t = (g[k] ||= { month: k, slips: [], gross: 0, cpp: 0, ei: 0, tax: 0 });
      t.slips.push(s);
      t.gross += Number(s.gross || 0) - Number(s.expenses || 0);
      t.cpp += Number(s.cpp || 0);
      t.ei += Number(s.ei || 0);
      t.tax += Number(s.tax || 0);
    });
    return Object.values(g)
      .map((t) => {
        const lastPay = t.slips.map((s) => s.pay_date).sort().pop();
        const cppEr = r2(t.cpp);
        const eiEr = r2(t.ei * 1.4);
        const [yy, mm] = t.month.split('-').map(Number);
        const due = `${mm === 12 ? yy + 1 : yy}-${pad(mm === 12 ? 1 : mm + 1)}-15`;
        return {
          ...t,
          gross: r2(t.gross),
          cpp: r2(t.cpp),
          cppEr,
          ei: r2(t.ei),
          eiEr,
          tax: r2(t.tax),
          total: r2(t.cpp + cppEr + t.ei + eiEr + t.tax),
          payDates: [...new Set(t.slips.map((s) => s.pay_date))].sort(),
          lastCount: new Set(t.slips.filter((s) => s.pay_date === lastPay).map((s) => s.employee_id)).size,
          due,
          paid: paidBy[t.month],
        };
      })
      .sort((a, b) => (a.month < b.month ? 1 : -1));
  }, [slips, remittances]);

  const list = months.filter((t) => t.month.startsWith(year));
  const unpaid = months.filter((t) => !t.paid && t.total > 0);
  const overdue = unpaid.filter((t) => t.due < today);
  const next = [...unpaid].filter((t) => t.due >= today).sort((a, b) => (a.due < b.due ? -1 : 1))[0];
  const owing = r2(unpaid.reduce((n, t) => n + t.total, 0));
  const sum = (k) => r2(list.reduce((n, t) => n + t[k], 0));
  const paidThisYear = r2(list.reduce((n, t) => n + (t.paid ? Number(t.paid.amount) : 0), 0));
  const daysTo = (d) => Math.round((new Date(d + 'T00:00:00') - new Date(today + 'T00:00:00')) / 86400000);
  const monthName = (k) => new Date(k + '-01T00:00:00').toLocaleDateString('en-CA', { month: 'long', year: 'numeric' });
  const fmt = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' });
  const metric = { ...styles.card, padding: '12px 14px', flex: '1 1 180px' };
  const num = { textAlign: 'right' };

  async function markPaid() {
    const { month, paid_on, amount, note } = paying;
    const { error } = await supabase.from('cra_remittances').upsert({ month: month + '-01', paid_on, amount: Number(amount) || 0, note: note || null }, { onConflict: 'month' });
    if (error) return onError('Could not save: ' + error.message);
    setPaying(null);
    onChanged(`${monthName(month)} marked paid.`);
  }
  // Months already paid before this screen existed: mark them all at once
  // (paid on the due date, the amount owed).
  async function markOverduePaid() {
    const { error } = await supabase.from('cra_remittances').upsert(overdue.map((t) => ({ month: t.month + '-01', paid_on: t.due, amount: t.total, note: 'Marked paid together' })), { onConflict: 'month' });
    setCatchUp(false);
    if (error) return onError('Could not save: ' + error.message);
    onChanged(`${overdue.length} month${overdue.length === 1 ? '' : 's'} marked paid.`);
  }
  async function unmark(t) {
    const { error } = await supabase.from('cra_remittances').delete().eq('month', t.month + '-01');
    setUndo(null);
    if (error) return onError('Could not undo: ' + error.message);
    onChanged(`${monthName(t.month)} marked unpaid.`);
  }

  function status(t) {
    if (t.paid) {
      const diff = r2(Number(t.paid.amount) - t.total);
      return (
        <span style={{ color: 'var(--dp-success)' }}>
          Paid {fmt(t.paid.paid_on)}
          {diff !== 0 && <span style={{ color: 'var(--dp-warning)' }}> · {money(t.paid.amount)} ({diff > 0 ? '+' : ''}{money(diff)})</span>}
        </span>
      );
    }
    if (t.total <= 0) return <span style={{ color: 'var(--dp-ink-faint)' }}>Nothing owed</span>;
    const d = daysTo(t.due);
    if (d < 0) return <span style={{ color: 'var(--dp-danger)', fontWeight: 500 }}>Overdue {-d} day{d === -1 ? '' : 's'}</span>;
    if (d <= 14) return <span style={{ color: 'var(--dp-warning)', fontWeight: 500 }}>Due in {d} day{d === 1 ? '' : 's'}</span>;
    return <span style={{ color: 'var(--dp-ink-soft)' }}>Due {fmt(t.due)}</span>;
  }

  return (
    <>
      {tableMissing && (
        <p style={{ background: 'var(--dp-warning-tint)', color: 'var(--dp-warning)', padding: '8px 12px', borderRadius: 6, fontSize: 13, margin: '0 0 12px', display: 'flex', gap: 8, alignItems: 'center' }}>
          <AlertTriangle size={15} /> Amounts owed are shown, but “Mark paid” needs the database update (cra_remittances) applied first.
        </p>
      )}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
        <div style={metric}>
          <div style={{ fontSize: 12.5, color: 'var(--dp-ink-soft)' }}>Owing to CRA now</div>
          <div style={{ fontSize: 22, fontWeight: 500, color: overdue.length ? 'var(--dp-danger)' : 'var(--dp-ink)' }}>{money(owing)}</div>
          <div style={{ fontSize: 12, color: overdue.length ? 'var(--dp-danger)' : 'var(--dp-ink-faint)' }}>
            {overdue.length ? `${overdue.length} month${overdue.length === 1 ? '' : 's'} overdue` : unpaid.length ? `${unpaid.length} month${unpaid.length === 1 ? '' : 's'} not paid yet` : 'All paid'}
          </div>
          {overdue.length > 1 && !tableMissing && (
            <button className="dp-btn" style={{ fontSize: 12, padding: '3px 8px', marginTop: 6 }} onClick={() => setCatchUp(true)}>Already paid these? Mark all paid</button>
          )}
        </div>
        <div style={metric}>
          <div style={{ fontSize: 12.5, color: 'var(--dp-ink-soft)' }}>Next payment</div>
          <div style={{ fontSize: 22, fontWeight: 500 }}>{next ? money(next.total) : '—'}</div>
          <div style={{ fontSize: 12, color: 'var(--dp-ink-faint)' }}>{next ? `${monthName(next.month)} pays · due ${fmt(next.due)}` : 'Nothing coming up'}</div>
        </div>
        <div style={metric}>
          <div style={{ fontSize: 12.5, color: 'var(--dp-ink-soft)' }}>{year} total payable</div>
          <div style={{ fontSize: 22, fontWeight: 500 }}>{money(sum('total'))}</div>
          <div style={{ fontSize: 12, color: 'var(--dp-ink-faint)' }}>{money(paidThisYear)} marked paid</div>
        </div>
      </div>

      <div style={styles.card}>
        <div style={{ padding: '10px 14px', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', borderBottom: '1px solid #EDEAE0' }}>
          <select className="dp-select" value={year} onChange={(e) => setYear(e.target.value)} aria-label="Year">
            {years.map((yr) => <option key={yr}>{yr}</option>)}
          </select>
          <span style={{ fontSize: 12.5, color: 'var(--dp-ink-faint)' }}>
            By the month pays are dated in · due the 15th of the next month · pay online with CRA My Business Account or at your bank (PD7A voucher)
          </span>
        </div>
        {list.length === 0 ? (
          <div style={{ padding: 20, fontSize: 14, color: 'var(--dp-ink-soft)' }}>No payslips dated in {year}.</div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="dp-table">
              <thead>
                <tr>
                  <th>Pays dated in</th>
                  <th style={num} title="PD7A: gross payroll in the remitting period (before expense repayments)">Gross payroll</th>
                  <th style={num} title="PD7A: number of employees in the last pay period">Staff (last pay)</th>
                  <th style={num}>CPP ×2</th>
                  <th style={num}>EI + employer</th>
                  <th style={num}>Income tax</th>
                  <th style={num}>Total payable</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {list.map((t) => (
                  <tr key={t.month} className="dp-row">
                    <td>
                      <div style={{ fontWeight: 500 }}>{monthName(t.month)}</div>
                      <div style={{ fontSize: 12, color: 'var(--dp-ink-faint)' }}>{t.payDates.map((d) => fmt(d).replace(/, \d{4}$/, '')).join(', ')}</div>
                    </td>
                    <td style={num}>{money(t.gross)}</td>
                    <td style={num}>{t.lastCount}</td>
                    <td style={num} title={`Employee ${money(t.cpp)} + employer ${money(t.cppEr)}`}>{money(t.cpp + t.cppEr)}</td>
                    <td style={num} title={`Employee ${money(t.ei)} + employer (1.4×) ${money(t.eiEr)}`}>{money(t.ei + t.eiEr)}</td>
                    <td style={num}>{money(t.tax)}</td>
                    <td style={{ ...num, fontWeight: 500 }}>{money(t.total)}</td>
                    <td style={{ fontSize: 13 }}>{status(t)}</td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {t.paid ? (
                        <button className="dp-btn" style={{ fontSize: 12, padding: '3px 8px' }} onClick={() => setUndo(t)}>Undo</button>
                      ) : t.total > 0 ? (
                        <button className="dp-btn" style={{ fontSize: 12, padding: '3px 8px' }} disabled={tableMissing} onClick={() => setPaying({ month: t.month, paid_on: today, amount: t.total.toFixed(2), note: '' })}>
                          <Check size={13} /> Mark paid
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
                <tr style={{ background: 'var(--dp-canvas)', fontWeight: 500 }}>
                  <td>{year} total</td>
                  <td style={num}>{money(sum('gross'))}</td>
                  <td></td>
                  <td style={num}>{money(sum('cpp') + sum('cppEr'))}</td>
                  <td style={num}>{money(sum('ei') + sum('eiEr'))}</td>
                  <td style={num}>{money(sum('tax'))}</td>
                  <td style={num}>{money(sum('total'))}</td>
                  <td colSpan={2}></td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>

      {paying && (
        <Modal title={`Mark ${monthName(paying.month)} paid`} onClose={() => setPaying(null)}>
          <div style={{ display: 'grid', gap: 10 }}>
            <Field label="Paid on">
              <input type="date" className="dp-input" style={{ width: '100%' }} value={paying.paid_on} onChange={(e) => setPaying((p) => ({ ...p, paid_on: e.target.value }))} />
            </Field>
            <Field label="Amount paid ($)">
              <input type="number" step="0.01" className="dp-input" style={{ width: '100%' }} value={paying.amount} onChange={(e) => setPaying((p) => ({ ...p, amount: e.target.value }))} />
            </Field>
            <Field label="Note (optional)">
              <input className="dp-input" style={{ width: '100%' }} placeholder="e.g. confirmation number" value={paying.note} onChange={(e) => setPaying((p) => ({ ...p, note: e.target.value }))} />
            </Field>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button className="dp-btn" onClick={() => setPaying(null)}>Cancel</button>
              <button className="dp-btn dp-btn-primary" disabled={!paying.paid_on} onClick={markPaid}><Check size={15} /> Save</button>
            </div>
          </div>
        </Modal>
      )}
      {catchUp && (
        <ConfirmDialog
          message={`Mark ${overdue.length} overdue months (${money(overdue.reduce((n, t) => n + t.total, 0))}) as paid on their due dates? Only do this if CRA has already been paid for them.`}
          confirmLabel="Mark all paid"
          onConfirm={markOverduePaid}
          onCancel={() => setCatchUp(false)}
        />
      )}
      {undo && (
        <ConfirmDialog
          message={`Mark ${monthName(undo.month)} unpaid? This removes the payment of ${money(undo.paid.amount)} on ${fmt(undo.paid.paid_on)} from the portal. Nothing changes at CRA.`}
          confirmLabel="Mark unpaid"
          onConfirm={() => unmark(undo)}
          onCancel={() => setUndo(null)}
        />
      )}
    </>
  );
}

function StaffTab({ employees, settings, onEdit, onSettingsSaved }) {
  const [form, setForm] = useState(settings);
  useEffect(() => setForm(settings), [settings]);
  async function saveSettings() {
    const { id, ...rest } = form;
    await supabase.from('payroll_settings').upsert({ id: 1, ...rest });
    onSettingsSaved();
  }
  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 10 }}>
        <button className="dp-btn dp-btn-primary" onClick={() => onEdit({ pay_type: 'Bi-weekly', payment_method: 'Cheque', active: true })}><Plus size={15} /> Add staff</button>
      </div>
      <div style={{ ...styles.card, marginBottom: 16 }}>
        <table className="dp-table">
          <thead>
            <tr>
              <th>Name</th>
              <th style={{ textAlign: 'right' }}>Hourly rate</th>
              <th>Pay type</th>
              <th>Paid by</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {employees.map((e) => (
              <tr key={e.id} className="dp-row" style={{ opacity: e.active === false ? 0.5 : 1 }}>
                <td style={{ fontWeight: 500 }}>{e.name}{e.active === false ? ' (inactive)' : ''}</td>
                <td style={{ textAlign: 'right' }}>{e.hourly_rate ? money(e.hourly_rate) : <span style={{ color: 'var(--dp-danger)' }}>—</span>}</td>
                <td>{e.pay_type}</td>
                <td>{e.payment_method}</td>
                <td><button className="dp-btn" style={{ padding: 5 }} aria-label="Edit" onClick={() => onEdit(e)}><Pencil size={13} /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div style={{ ...styles.card, padding: 16, maxWidth: 640 }}>
        <h3 style={{ margin: '0 0 12px', fontSize: 15 }}>Company details on the payslip</h3>
        <Field label="Company name"><input className="dp-input" style={{ width: '100%' }} value={form.company_name || ''} onChange={(e) => setForm({ ...form, company_name: e.target.value })} /></Field>
        <Field label="Address"><input className="dp-input" style={{ width: '100%' }} value={form.address || ''} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field>
        <div style={styles.formRow}>
          <Field label="Phone"><input className="dp-input" style={{ width: '100%' }} value={form.phone || ''} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
          <Field label="Email"><input className="dp-input" style={{ width: '100%' }} value={form.email || ''} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
        </div>
        <Field label="Questions contact (bottom of payslip)"><input className="dp-input" style={{ width: '100%' }} value={form.contact_line || ''} onChange={(e) => setForm({ ...form, contact_line: e.target.value })} /></Field>
        <button className="dp-btn dp-btn-primary" onClick={saveSettings}><Check size={15} /> Save</button>
      </div>
    </>
  );
}

function EmployeeModal({ employee, onClose, onSaved }) {
  const [f, setF] = useState(employee);
  const [err, setErr] = useState('');
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const [clockStaff, setClockStaff] = useState([]);
  useEffect(() => {
    supabase.from('staff_clock_employees').select('id, name').order('name').then(({ data }) => setClockStaff(data || []));
  }, []);
  async function save() {
    if (!f.name?.trim()) return setErr('Name is required.');
    const row = {
      name: f.name.trim(),
      address: f.address || null,
      phone: f.phone || null,
      email: f.email || null,
      sin_masked: f.sin_masked || null,
      payroll_no: f.payroll_no || null,
      pay_type: f.pay_type || 'Monthly',
      payment_method: f.payment_method || 'Cheque',
      hourly_rate: f.hourly_rate === '' || f.hourly_rate == null ? null : Number(f.hourly_rate),
      vacation_pct: f.vacation_pct === '' || f.vacation_pct == null ? null : Number(f.vacation_pct),
      attendance_employee_id: f.attendance_employee_id || null,
      active: f.active !== false,
    };
    const { error } = f.id ? await supabase.from('payroll_employees').update(row).eq('id', f.id) : await supabase.from('payroll_employees').insert(row);
    if (error) return setErr(error.message);
    onSaved();
  }
  return (
    <Modal
      title={f.id ? 'Edit staff' : 'Add staff'}
      onClose={onClose}
      footer={
        <>
          <button className="dp-btn" onClick={onClose}>Cancel</button>
          <button className="dp-btn dp-btn-primary" onClick={save}><Check size={15} /> Save</button>
        </>
      }
    >
      {err && <p style={{ color: 'var(--dp-danger)', fontSize: 13 }}>{err}</p>}
      <Field label="Name (as on the payslip)" required><input className="dp-input" style={{ width: '100%' }} value={f.name || ''} onChange={(e) => set('name', e.target.value)} /></Field>
      <Field label="Staff Clock name (hours come from Pay Hours)">
        <select className="dp-select" style={{ width: '100%' }} value={f.attendance_employee_id || ''} onChange={(e) => set('attendance_employee_id', e.target.value)}>
          <option value="">Not linked — type hours by hand</option>
          {clockStaff.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </Field>
      <div style={styles.formRow}>
        <Field label="Hourly rate ($)"><input className="dp-input" style={{ width: '100%' }} type="number" step="0.01" value={f.hourly_rate ?? ''} onChange={(e) => set('hourly_rate', e.target.value)} /></Field>
        <Field label="Vacation pay %"><input className="dp-input" style={{ width: '100%' }} type="number" step="0.01" placeholder="4" value={f.vacation_pct ?? ''} onChange={(e) => set('vacation_pct', e.target.value)} /></Field>
      </div>
      <div style={styles.formRow}>
        <Field label="Pay type">
          <select className="dp-select" style={{ width: '100%' }} value={f.pay_type || 'Monthly'} onChange={(e) => set('pay_type', e.target.value)}>
            {Object.keys(PAY_TYPES).map((p) => <option key={p}>{p}</option>)}
          </select>
        </Field>
        <Field label="Payment method">
          <select className="dp-select" style={{ width: '100%' }} value={f.payment_method || 'Cheque'} onChange={(e) => set('payment_method', e.target.value)}>
            {['Cheque', 'EFT', 'Direct deposit', 'e-Transfer', 'Cash'].map((p) => <option key={p}>{p}</option>)}
          </select>
        </Field>
      </div>
      <Field label="Address"><input className="dp-input" style={{ width: '100%' }} value={f.address || ''} onChange={(e) => set('address', e.target.value)} /></Field>
      <div style={styles.formRow}>
        <Field label="Phone"><input className="dp-input" style={{ width: '100%' }} value={f.phone || ''} onChange={(e) => set('phone', e.target.value)} /></Field>
        <Field label="Email"><input className="dp-input" style={{ width: '100%' }} value={f.email || ''} onChange={(e) => set('email', e.target.value)} /></Field>
      </div>
      <div style={styles.formRow}>
        <Field label="SIN (last 3 only)">
          <input className="dp-input" style={{ width: '100%' }} placeholder="***-***-123" value={f.sin_masked || ''} onChange={(e) => {
            const d = e.target.value.replace(/\D/g, '').slice(-3);
            set('sin_masked', d ? `***-***-${d}` : '');
          }} />
        </Field>
        <Field label="Payroll #"><input className="dp-input" style={{ width: '100%' }} value={f.payroll_no || ''} onChange={(e) => set('payroll_no', e.target.value)} /></Field>
      </div>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13.5 }}>
        <input type="checkbox" checked={f.active !== false} onChange={(e) => set('active', e.target.checked)} /> Active
      </label>
    </Modal>
  );
}
