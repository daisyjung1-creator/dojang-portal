import React, { useEffect, useMemo, useState } from 'react';
import { HandCoins, RefreshCw, ChevronDown, ChevronRight, Plus, RotateCw, Pencil, X } from 'lucide-react';
import { supabase } from '../../supabaseClient';
import { styles } from '../../lib/uiStyles';
import { todayISO, daysUntil, currentCycleStart, nextDueDate, billingAnchor, addDaysISO } from '../../lib/billingDates';
import { tuitionLines, isBillable, sameGrant } from '../../lib/tuitionBilling';
import { calcTotals, money, formatDate, round2 } from '../../lib/invoiceUtils';

// Subsidy: every grant (KidSport, band funding, …) kept by year — also for
// withdrawn students. A grant runs from the day it is first applied for one
// year, or until its total is used up. The database copies the student's
// current grant onto the student (subsidy_* columns), which is what Billing
// and automatic tuition use; this page edits the grants.

const PURPLE = ['#6B3FA0', '#F1EAF8'];
const AMBER = ['var(--dp-warning)', 'var(--dp-warning-tint)'];
const GREY = ['var(--dp-ink-soft)', 'var(--dp-canvas)'];
const RED = ['var(--dp-danger)', 'var(--dp-danger-tint)'];

function addMonths(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(y, m - 1 + n, 1);
  const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
  t.setDate(Math.min(d, last));
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
}
// Start + 1 year − 1 day.
const oneYear = (start) => (start ? addDaysISO(addMonths(start, 12), -1) : '');

function Chip({ c, title, children }) {
  return <span title={title} style={{ display: 'inline-block', fontSize: 12, fontWeight: 500, color: c[0], background: c[1], border: '1px solid var(--dp-line)', borderRadius: 999, padding: '1px 8px', whiteSpace: 'nowrap', lineHeight: 1.5 }}>{children}</span>;
}
function Metric({ label, value, sub }) {
  return (
    <div style={styles.metricCard}>
      <p style={styles.metricLabel}>{label}</p>
      <p style={{ ...styles.metricValue, fontSize: 20 }}>{value}</p>
      {sub && <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--dp-ink-soft)' }}>{sub}</p>}
    </div>
  );
}
const STATE = {
  active: { label: 'Active', c: PURPLE },
  upcoming: { label: 'Starts later', c: PURPLE },
  pending: { label: 'Waiting for approval', c: AMBER },
  denied: { label: 'Not approved', c: RED },
  usedup: { label: 'Used up', c: GREY },
  expired: { label: 'Ended (1 year)', c: GREY },
  stopped: { label: 'Stopped', c: GREY },
};
const ENDED = ['usedup', 'expired', 'stopped'];
const smallBtn = { padding: '3px 9px', minHeight: 28, fontSize: 12.5 };

// Billing dates from `from` up to `until` (inclusive), at most 40.
function billingDatesUntil(s, from, until) {
  const out = [];
  if (!billingAnchor(s) || !until) return out;
  let d = from;
  for (let i = 0; i < 40 && d <= until; i++) {
    out.push(d);
    d = nextDueDate(s, d);
  }
  return out;
}

export default function SubsidyPage() {
  const [grants, setGrants] = useState([]);
  const [students, setStudents] = useState({});
  const [families, setFamilies] = useState({});
  const [lines, setLines] = useState([]);
  const [settings, setSettings] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [view, setView] = useState('current'); // current | history
  const [open, setOpen] = useState({});
  const [edit, setEdit] = useState(null); // grant being edited / created
  const [busy, setBusy] = useState(false);
  const today = todayISO();

  async function load() {
    setLoading(true);
    setError('');
    const [{ data: gs, error: e1 }, { data: fam }, { data: set }] = await Promise.all([
      supabase.from('subsidy_grants').select('*'),
      supabase.from('customers').select('id, name, payment_type'),
      supabase.from('invoice_settings').select('*').eq('id', 1).maybeSingle(),
    ]);
    if (e1) setError(e1.message);
    const ids = [...new Set((gs || []).map((g) => g.student_id))];
    const [{ data: st }, { data: ln }] = ids.length
      ? await Promise.all([
          supabase.from('students').select('*').in('id', ids),
          supabase.from('invoice_lines').select('student_id, cycle_start, amount, item_name, invoices!inner(invoice_number, invoice_date, voided)').eq('line_kind', 'subsidy').in('student_id', ids),
        ])
      : [{ data: [] }, { data: [] }];
    setGrants(gs || []);
    setStudents(Object.fromEntries((st || []).map((s) => [s.id, s])));
    setFamilies(Object.fromEntries((fam || []).map((f) => [f.id, f])));
    setLines((ln || []).filter((l) => !l.invoices?.voided));
    setSettings(set || {});
    setLoading(false);
  }
  useEffect(() => {
    load();
  }, []);

  const rows = useMemo(() => {
    return grants.map((g) => {
      const s = students[g.student_id] || { id: g.student_id, name: '?' };
      // Invoices inside this grant's period.
      const history = lines
        .filter((l) => l.student_id === g.student_id && (!g.start_date || l.cycle_start >= g.start_date) && (!g.end_date || l.cycle_start <= g.end_date) && sameGrant(l.item_name, g.name))
        .map((l) => ({ cycle: l.cycle_start, amount: round2(-Number(l.amount || 0)), number: l.invoices?.invoice_number, date: l.invoices?.invoice_date }))
        .sort((a, b) => ((a.cycle || '') < (b.cycle || '') ? -1 : 1));
      const used = round2(history.reduce((n, h) => n + h.amount, 0));
      const total = Number(g.total) > 0 ? Number(g.total) : null;
      const left = total != null ? round2(Math.max(total - used, 0)) : null;
      // When it ran out: the billing whose subsidy reached the total.
      let usedUpOn = null;
      if (total != null && left === 0) {
        let run = 0;
        for (const h of history) {
          run = round2(run + h.amount);
          if (run >= total - 0.004) {
            usedUpOn = h.cycle;
            break;
          }
        }
      }
      const state =
        g.status === 'pending' ? 'pending' : g.status === 'denied' ? 'denied' : g.stopped_on ? 'stopped' : left === 0 ? 'usedup' : g.end_date && g.end_date < today ? 'expired' : g.start_date && g.start_date > today ? 'upcoming' : 'active';
      const endedOn = state === 'usedup' ? usedUpOn : state === 'expired' ? g.end_date : state === 'stopped' ? g.stopped_on : null;
      const withdrawn = s.status === 'withdrawn';

      // Per billing, with and without the subsidy (the student's current grant only).
      let next = null;
      let full = null;
      let now = null;
      let perBilling = null;
      let billingsLeft = null;
      if (s.subsidy_grant_id === g.id && isBillable(s) && !withdrawn) {
        next = currentCycleStart(s, today) === today ? today : nextDueDate(s, today);
        const keep = (ls) => ls.filter((l) => l.line_kind !== 'reregistration');
        const gst = settings.gst_rate ?? 5;
        full = calcTotals(keep(tuitionLines({ ...s, subsidy: false }, next, settings)), gst).total;
        const withSub = keep(tuitionLines({ ...s, _subsidyUsed: used }, next, settings));
        now = calcTotals(withSub, gst).total;
        const sub = withSub.find((l) => l.line_kind === 'subsidy');
        perBilling = sub ? round2(-Number(sub.unit_price)) : 0;
        if (state === 'active' && Number(g.amount) > 0) {
          const byDate = g.end_date ? billingDatesUntil(s, next, g.end_date).length : null;
          const byMoney = left != null ? Math.ceil(left / Number(g.amount) - 1e-9) : null;
          billingsLeft = byDate == null ? byMoney : byMoney == null ? byDate : Math.min(byDate, byMoney);
        }
      }
      const missing = [g.name === 'Subsidy' && 'name', !g.start_date && g.status !== 'pending' && 'start date', !g.end_date && g.status !== 'pending' && 'end date', total == null && 'total'].filter(Boolean);
      const year = (g.start_date || g.applied_on || String(g.created_at || '')).slice(0, 4) || '—';
      return { g, s, fam: families[s.customer_id], history, used, total, left, state, endedOn, withdrawn, next, full, now, perBilling, billingsLeft, missing, year, days: g.end_date ? daysUntil(g.end_date) : null };
    });
  }, [grants, students, lines, families, settings, today]);

  // The student's newest grant gets "Renew" once it has ended or ends within 60 days.
  const latest = useMemo(() => {
    const m = {};
    const key = (r) => r.g.start_date || r.g.applied_on || String(r.g.created_at || '');
    rows.forEach((r) => {
      const k = r.g.student_id;
      if (!m[k] || key(r) > key(m[k])) m[k] = r;
    });
    return m;
  }, [rows]);
  const canRenew = (r) => !r.withdrawn && latest[r.g.student_id] === r && (ENDED.includes(r.state) || (r.state === 'active' && r.days != null && r.days <= 60));

  const current = rows
    .filter((r) => !r.withdrawn && (['active', 'upcoming', 'pending'].includes(r.state) || canRenew(r)))
    .sort((a, b) => {
      const rank = (r) => (r.state === 'pending' ? 0 : r.state === 'active' ? 1 : r.state === 'upcoming' ? 2 : 3);
      return rank(a) !== rank(b) ? rank(a) - rank(b) : (a.g.end_date || '9999') < (b.g.end_date || '9999') ? -1 : 1;
    });
  const years = useMemo(() => {
    const m = {};
    rows.forEach((r) => (m[r.year] ||= []).push(r));
    Object.values(m).forEach((list) => list.sort((a, b) => a.s.name.localeCompare(b.s.name)));
    return Object.entries(m).sort(([a], [b]) => (a < b ? 1 : -1));
  }, [rows]);

  const live = rows.filter((r) => r.state === 'active' && !r.withdrawn);
  const perMonth = round2(live.reduce((n, r) => n + (r.perBilling || 0) / (r.s.plan === '3 Months' ? 3 : 1), 0));
  const leftAll = round2(live.reduce((n, r) => n + (r.left || 0), 0));
  const endingSoon = live.filter((r) => r.days != null && r.days <= 60).length;
  const waiting = rows.filter((r) => r.state === 'pending' && !r.withdrawn).length;

  async function save(g) {
    setBusy(true);
    setError('');
    const rec = {
      student_id: g.student_id,
      name: String(g.name || '').trim() || 'Subsidy',
      status: g.status || 'approved',
      applied_on: g.applied_on || null,
      start_date: g.start_date || null,
      end_date: g.end_date || (g.start_date ? oneYear(g.start_date) : null),
      amount: g.amount === '' || g.amount == null ? null : Number(g.amount),
      total: g.total === '' || g.total == null ? null : Number(g.total),
      stopped_on: g.stopped_on || null,
      notes: String(g.notes || '').trim() || null,
    };
    const { error: e } = g.id ? await supabase.from('subsidy_grants').update(rec).eq('id', g.id) : await supabase.from('subsidy_grants').insert(rec);
    setBusy(false);
    if (e) return setError(e.message);
    setEdit(null);
    load();
  }
  async function remove(g) {
    if (!window.confirm(`Delete this ${g.name} record for ${students[g.student_id]?.name || 'the student'}? Only for a record entered by mistake — invoices are not changed.`)) return;
    setBusy(true);
    const { error: e } = await supabase.from('subsidy_grants').delete().eq('id', g.id);
    setBusy(false);
    if (e) return setError(e.message);
    setEdit(null);
    load();
  }
  // Next year's grant: same name and amounts, waiting for approval, starting the day after this one ends.
  function renew(r) {
    const start = r.endedOn && r.endedOn <= today ? today : r.g.end_date && r.g.end_date >= today ? addDaysISO(r.g.end_date, 1) : today;
    setEdit({ student_id: r.g.student_id, name: r.g.name, status: 'pending', applied_on: today, start_date: start, end_date: oneYear(start), amount: r.g.amount ?? '', total: r.g.total ?? '', notes: '' });
  }
  const openStudent = (id) => {
    window.location.hash = `students/${id}`;
  };

  if (loading) return <p style={{ color: 'var(--dp-ink-soft)' }}>Loading…</p>;

  const toggle = (r) => (
    <button aria-label={open[r.g.id] ? 'Hide invoices' : 'Show invoices'} aria-expanded={!!open[r.g.id]} onClick={() => setOpen((o) => ({ ...o, [r.g.id]: !o[r.g.id] }))} style={{ background: 'none', border: 'none', padding: 2, cursor: 'pointer', color: 'var(--dp-ink-soft)' }}>
      {open[r.g.id] ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
    </button>
  );
  const historyRow = (r, cols) =>
    open[r.g.id] && (
      <tr>
        <td></td>
        <td colSpan={cols} style={{ background: 'var(--dp-canvas)', fontSize: 13 }}>
          {r.g.notes && <div style={{ marginBottom: 4, color: 'var(--dp-ink-soft)' }}>{r.g.notes}</div>}
          {r.history.length === 0 ? (
            <span style={{ color: 'var(--dp-ink-soft)' }}>No subsidy on any invoice in this period yet.</span>
          ) : (
            <table style={{ borderCollapse: 'collapse' }}>
              <tbody>
                {r.history.map((h, i) => (
                  <tr key={i}>
                    <td style={{ padding: '2px 14px 2px 0', color: 'var(--dp-ink-soft)' }}>Invoice #{h.number}</td>
                    <td style={{ padding: '2px 14px 2px 0' }}>{h.cycle ? `Billing ${formatDate(h.cycle)}` : formatDate(h.date)}</td>
                    <td style={{ padding: '2px 0', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>−{money(h.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </td>
      </tr>
    );
  const nameCell = (r) => (
    <td>
      <button onClick={() => openStudent(r.s.id)} title="Open student" style={{ background: 'none', border: 'none', padding: 0, font: 'inherit', fontWeight: 600, color: 'var(--dp-ink)', cursor: 'pointer', textAlign: 'left' }}>{r.s.name}</button>
      {r.withdrawn && <span style={{ marginLeft: 6 }}><Chip c={GREY}>Withdrawn{r.s.withdrawn_date ? ` ${formatDate(r.s.withdrawn_date)}` : ''}</Chip></span>}
      <div style={{ fontSize: 12, color: 'var(--dp-ink-soft)' }}>
        {r.fam?.name || '—'} · {r.s.plan || '1 Month'} · {r.fam?.payment_type === 'manual' ? 'Manual' : 'Card pay'}
      </div>
    </td>
  );
  const leftCell = (r) => (
    <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', minWidth: 110 }}>
      {r.total != null ? (
        <>
          <b style={{ color: r.left === 0 ? 'var(--dp-ink-soft)' : 'var(--dp-ink)' }}>{money(r.left)}</b>
          <div style={{ fontSize: 12, color: 'var(--dp-ink-soft)' }}>of {money(r.total)}</div>
          <div aria-hidden="true" style={{ height: 4, background: 'var(--dp-canvas)', borderRadius: 999, marginTop: 4, overflow: 'hidden' }}>
            <div style={{ width: `${Math.min(100, Math.round((r.used / r.total) * 100))}%`, height: '100%', background: PURPLE[0] }} />
          </div>
        </>
      ) : (
        <span style={{ fontSize: 12, color: 'var(--dp-ink-soft)' }}>no total set</span>
      )}
    </td>
  );
  const actions = (r) => (
    <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
      {r.state === 'pending' && (
        <button className="dp-btn" style={{ ...smallBtn, marginRight: 4 }} onClick={() => setEdit({ ...r.g, amount: r.g.amount ?? '', total: r.g.total ?? '', status: 'approved', start_date: r.g.start_date || today, end_date: r.g.end_date || oneYear(r.g.start_date || today) })}>
          Approve
        </button>
      )}
      {canRenew(r) && (
        <button className="dp-btn" style={{ ...smallBtn, marginRight: 4 }} onClick={() => renew(r)}>
          <RotateCw size={12} /> Renew
        </button>
      )}
      <button className="dp-btn" aria-label={`Edit ${r.g.name} for ${r.s.name}`} style={smallBtn} onClick={() => setEdit({ ...r.g, amount: r.g.amount ?? '', total: r.g.total ?? '' })}>
        <Pencil size={12} />
      </button>
    </td>
  );

  return (
    <>
      <div style={styles.header}>
        <div>
          <h1 style={styles.title}>Subsidy</h1>
          <p style={styles.subtitle}>Grants by year (KidSport and others) — one year from the first time it's applied, or until the total is used up</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="dp-btn" onClick={() => setEdit({ student_id: '', name: 'KidSport', status: 'pending', applied_on: today, start_date: '', end_date: '', amount: '', total: '', notes: '' })}>
            <Plus size={14} /> New subsidy
          </button>
          <button className="dp-btn" onClick={load}><RefreshCw size={14} /> Refresh</button>
        </div>
      </div>

      {error && <p style={{ color: 'var(--dp-danger)', fontSize: 13 }}>{error}</p>}

      <div className="dp-stats" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0,1fr))', gap: 12, marginBottom: 18 }}>
        <Metric label="Students on a subsidy" value={live.length} sub={waiting ? `+ ${waiting} waiting for approval` : null} />
        <Metric label="Subsidy per month" value={money(perMonth)} sub="comes off tuition" />
        <Metric label="Grant money left" value={money(leftAll)} sub="where a total is set" />
        <Metric label="Ending in 60 days" value={endingSoon} />
      </div>

      <div role="tablist" style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
        {[
          ['current', `Current (${current.length})`],
          ['history', `By year — all students (${rows.length})`],
        ].map(([k, label]) => (
          <button key={k} role="tab" aria-selected={view === k} className={view === k ? 'dp-btn dp-btn-primary' : 'dp-btn'} onClick={() => setView(k)}>
            {label}
          </button>
        ))}
      </div>

      {view === 'current' && (
        <div style={{ ...styles.card, marginBottom: 16 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '12px 14px', borderBottom: '1px solid var(--dp-line)', fontSize: 14, fontWeight: 500 }}>
            <HandCoins size={15} /> On a subsidy now, waiting, or due for renewal
          </div>
          {current.length === 0 ? (
            <p style={{ padding: '12px 14px', color: 'var(--dp-ink-faint)', fontSize: 13, margin: 0 }}>No current subsidies.</p>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="dp-table dp-table-compact" data-testid="subsidy-current">
                <thead>
                  <tr>
                    <th style={{ width: 22 }}></th>
                    <th>Student</th>
                    <th>Subsidy</th>
                    <th>Started</th>
                    <th>Ends</th>
                    <th style={{ textAlign: 'right' }}>Per billing</th>
                    <th style={{ textAlign: 'right' }}>Without → pays now</th>
                    <th style={{ textAlign: 'right' }}>Used</th>
                    <th style={{ textAlign: 'right' }}>Left</th>
                    <th>Next billing</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {current.map((r) => (
                    <React.Fragment key={r.g.id}>
                      <tr className="dp-row" style={{ verticalAlign: 'top', opacity: ENDED.includes(r.state) ? 0.75 : 1 }}>
                        <td>{toggle(r)}</td>
                        {nameCell(r)}
                        <td>
                          <Chip c={STATE[r.state].c}>{r.g.name}</Chip>
                          <div style={{ fontSize: 12, color: STATE[r.state].c[0], marginTop: 2 }}>
                            {STATE[r.state].label}
                            {r.endedOn ? ` ${formatDate(r.endedOn)}` : ''}
                          </div>
                          {r.missing.length > 0 && <div style={{ fontSize: 11.5, color: 'var(--dp-warning)', marginTop: 2 }}>Missing: {r.missing.join(', ')}</div>}
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          {r.g.start_date ? formatDate(r.g.start_date) : '—'}
                          {r.g.applied_on && <div style={{ fontSize: 12, color: 'var(--dp-ink-soft)' }}>applied {formatDate(r.g.applied_on)}</div>}
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          {r.g.end_date ? formatDate(r.g.end_date) : '—'}
                          {r.days != null && ['active', 'upcoming'].includes(r.state) && (
                            <div style={{ fontSize: 12, color: r.days <= 30 ? 'var(--dp-danger)' : r.days <= 60 ? 'var(--dp-warning)' : 'var(--dp-ink-soft)', fontWeight: r.days <= 30 ? 600 : 400 }}>
                              {r.days} day{r.days === 1 ? '' : 's'} left
                            </div>
                          )}
                        </td>
                        <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                          {r.g.amount != null ? money(r.g.amount) : '—'}
                          {r.billingsLeft != null && <div style={{ fontSize: 12, color: 'var(--dp-ink-soft)' }}>{r.billingsLeft} more billing{r.billingsLeft === 1 ? '' : 's'}</div>}
                        </td>
                        <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                          {r.full != null ? (
                            <>
                              <span style={{ color: 'var(--dp-ink-soft)', textDecoration: r.perBilling ? 'line-through' : 'none' }}>{money(r.full)}</span>
                              {' → '}
                              <b>{money(r.now)}</b>
                              <div style={{ fontSize: 12, color: 'var(--dp-ink-soft)' }}>incl. GST{r.perBilling === 0 && r.state === 'active' ? ' · no subsidy next time' : ''}</div>
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                          {money(r.used)}
                          <div style={{ fontSize: 12, color: 'var(--dp-ink-soft)' }}>{r.history.length} invoice{r.history.length === 1 ? '' : 's'}</div>
                        </td>
                        {leftCell(r)}
                        <td style={{ whiteSpace: 'nowrap' }}>{r.next ? formatDate(r.next) : '—'}</td>
                        {actions(r)}
                      </tr>
                      {historyRow(r, 10)}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {view === 'history' &&
        years.map(([year, list]) => {
          const used = round2(list.reduce((n, r) => n + r.used, 0));
          return (
            <div key={year} style={{ ...styles.card, marginBottom: 16 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '12px 14px', borderBottom: '1px solid var(--dp-line)', fontSize: 14, fontWeight: 500 }}>
                <HandCoins size={15} /> {year === '—' ? 'No start date' : `Started in ${year}`} ({list.length})
                <span style={{ flex: 1 }} />
                <span style={{ fontSize: 13, fontWeight: 400, color: 'var(--dp-ink-soft)' }}>{money(used)} used</span>
              </div>
              <div style={{ overflowX: 'auto' }}>
                <table className="dp-table dp-table-compact" data-testid={`subsidy-year-${year}`}>
                  <thead>
                    <tr>
                      <th style={{ width: 22 }}></th>
                      <th>Student</th>
                      <th>Subsidy</th>
                      <th>Period</th>
                      <th>Status</th>
                      <th style={{ textAlign: 'right' }}>Per billing</th>
                      <th style={{ textAlign: 'right' }}>Used</th>
                      <th style={{ textAlign: 'right' }}>Left</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((r) => (
                      <React.Fragment key={r.g.id}>
                        <tr className="dp-row" style={{ verticalAlign: 'top' }}>
                          <td>{toggle(r)}</td>
                          {nameCell(r)}
                          <td><Chip c={STATE[r.state].c}>{r.g.name}</Chip></td>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            {r.g.start_date ? formatDate(r.g.start_date) : '—'} – {r.g.end_date ? formatDate(r.g.end_date) : '—'}
                            {r.g.applied_on && <div style={{ fontSize: 12, color: 'var(--dp-ink-soft)' }}>applied {formatDate(r.g.applied_on)}</div>}
                          </td>
                          <td style={{ whiteSpace: 'nowrap', color: STATE[r.state].c[0], fontSize: 13 }}>
                            {STATE[r.state].label}
                            {r.endedOn && <div style={{ fontSize: 12 }}>{formatDate(r.endedOn)}</div>}
                          </td>
                          <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{r.g.amount != null ? money(r.g.amount) : '—'}</td>
                          <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                            {money(r.used)}
                            <div style={{ fontSize: 12, color: 'var(--dp-ink-soft)' }}>{r.history.length} invoice{r.history.length === 1 ? '' : 's'}</div>
                          </td>
                          {leftCell(r)}
                          {actions(r)}
                        </tr>
                        {historyRow(r, 8)}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })}

      <p style={{ fontSize: 12.5, color: 'var(--dp-ink-soft)', margin: 0 }}>
        "Without → pays now" is the next tuition invoice before and after the subsidy, including GST. When a grant ends (one year, or the total is used up), the student moves on to their next grant automatically — add it with Renew.
      </p>

      {edit && <GrantModal g={edit} setG={setEdit} known={students} onSave={() => save(edit)} onDelete={edit.id ? () => remove(edit) : null} onClose={() => setEdit(null)} busy={busy} />}
    </>
  );
}

function GrantModal({ g, setG, known, onSave, onDelete, onClose, busy }) {
  const [all, setAll] = useState(null);
  // New subsidy: pick any student who isn't withdrawn.
  useEffect(() => {
    if (g.student_id) return;
    supabase
      .from('students')
      .select('id, name, status')
      .order('name')
      .then(({ data }) => setAll((data || []).filter((s) => s.status !== 'withdrawn')));
  }, []);
  const who = known[g.student_id];
  const set = (k, v) => setG({ ...g, [k]: v });
  const lbl = { display: 'block', fontSize: 12.5, color: 'var(--dp-ink-soft)', margin: '10px 0 3px' };
  const row = { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 };
  return (
    <div style={styles.overlay} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={g.id ? 'Edit subsidy' : 'New subsidy'} style={{ ...styles.modal, maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
        <div style={styles.modalHeader}>
          <strong>{g.id ? 'Edit subsidy' : 'New subsidy'}{who ? ` — ${who.name}` : ''}</strong>
          <button aria-label="Close" onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--dp-ink-soft)' }}><X size={18} /></button>
        </div>
        <div style={styles.modalBody}>
          {!who && (
            <>
              <label style={{ ...lbl, marginTop: 0 }}>Student</label>
              <select className="dp-select" style={{ width: '100%' }} value={g.student_id} onChange={(e) => set('student_id', e.target.value)}>
                <option value="">Choose…</option>
                {(all || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </>
          )}
          <div style={row}>
            <div>
              <label style={lbl}>Subsidy</label>
              <input className="dp-input" style={{ width: '100%' }} list="grant-names" value={g.name || ''} onChange={(e) => set('name', e.target.value)} />
              <datalist id="grant-names"><option value="KidSport" /><option value="WFLFN" /></datalist>
            </div>
            <div>
              <label style={lbl}>Approval</label>
              <select className="dp-select" style={{ width: '100%' }} value={g.status || 'approved'} onChange={(e) => set('status', e.target.value)}>
                <option value="pending">Waiting for approval</option>
                <option value="approved">Approved</option>
                <option value="denied">Not approved</option>
              </select>
            </div>
          </div>
          <div style={row}>
            <div>
              <label style={lbl}>Taken off each billing ($)</label>
              <input type="number" className="dp-input" style={{ width: '100%' }} placeholder="25" value={g.amount ?? ''} onChange={(e) => set('amount', e.target.value)} />
            </div>
            <div>
              <label style={lbl}>Grant total ($)</label>
              <input type="number" className="dp-input" style={{ width: '100%' }} placeholder="300" value={g.total ?? ''} onChange={(e) => set('total', e.target.value)} />
            </div>
          </div>
          <div style={row}>
            <div>
              <label style={lbl}>Applied on</label>
              <input type="date" className="dp-input" style={{ width: '100%' }} value={g.applied_on || ''} onChange={(e) => set('applied_on', e.target.value)} />
            </div>
            <div />
          </div>
          <div style={row}>
            <div>
              <label style={lbl}>Starts (first applied)</label>
              <input type="date" className="dp-input" style={{ width: '100%' }} value={g.start_date || ''} onChange={(e) => setG({ ...g, start_date: e.target.value, end_date: e.target.value ? oneYear(e.target.value) : g.end_date })} />
            </div>
            <div>
              <label style={lbl}>Ends (1 year)</label>
              <input type="date" className="dp-input" style={{ width: '100%' }} value={g.end_date || ''} onChange={(e) => set('end_date', e.target.value)} />
            </div>
          </div>
          <p style={{ fontSize: 12, color: 'var(--dp-ink-soft)', margin: '6px 0 0' }}>Ends one year after it starts, or earlier when the total is used up. Nothing comes off invoices while it's waiting for approval.</p>
          {g.id && (
            <>
              <label style={lbl}>Stopped on (only if it ended early for another reason)</label>
              <input type="date" className="dp-input" style={{ width: '100%' }} value={g.stopped_on || ''} onChange={(e) => set('stopped_on', e.target.value)} />
            </>
          )}
          <label style={lbl}>Notes</label>
          <textarea className="dp-input" style={{ width: '100%', minHeight: 44 }} value={g.notes || ''} onChange={(e) => set('notes', e.target.value)} />
        </div>
        <div style={styles.modalFooter}>
          {onDelete && <button className="dp-btn" style={{ marginRight: 'auto', color: 'var(--dp-danger)' }} disabled={busy} onClick={onDelete}>Delete</button>}
          <button className="dp-btn" onClick={onClose}>Cancel</button>
          <button className="dp-btn dp-btn-primary" disabled={busy || !g.student_id} onClick={onSave}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
    </div>
  );
}
