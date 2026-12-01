import React, { useEffect, useMemo, useState } from 'react';
import { HandCoins, RefreshCw, ChevronDown, ChevronRight } from 'lucide-react';
import { supabase } from '../../supabaseClient';
import { styles } from '../../lib/uiStyles';
import { todayISO, daysUntil, currentCycleStart, nextDueDate, billingAnchor } from '../../lib/billingDates';
import { tuitionLines, isBillable } from '../../lib/tuitionBilling';
import { calcTotals, money, formatDate, round2 } from '../../lib/invoiceUtils';

// Subsidy: every student with a grant (KidSport, band funding, …) in one place —
// when it started, when it ends, how much is used and left, and what the
// family pays per billing with and without it. Built from the student's
// subsidy fields and the subsidy lines already on their invoices.

const PURPLE = ['#6B3FA0', '#F1EAF8'];
const AMBER = ['var(--dp-warning)', 'var(--dp-warning-tint)'];
const GREY = ['var(--dp-ink-soft)', 'var(--dp-canvas)'];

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
  const [students, setStudents] = useState([]);
  const [families, setFamilies] = useState({});
  const [lines, setLines] = useState([]);
  const [settings, setSettings] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showEnded, setShowEnded] = useState(false);
  const [open, setOpen] = useState({});
  const today = todayISO();

  async function load() {
    setLoading(true);
    setError('');
    const [{ data: st, error: e1 }, { data: fam }, { data: set }] = await Promise.all([
      supabase.from('students').select('*').eq('subsidy', true).order('name'),
      supabase.from('customers').select('id, name, payment_type'),
      supabase.from('invoice_settings').select('*').eq('id', 1).maybeSingle(),
    ]);
    if (e1) setError(e1.message);
    const ids = (st || []).map((s) => s.id);
    const { data: ln } = ids.length
      ? await supabase.from('invoice_lines').select('student_id, cycle_start, amount, description, invoices!inner(id, invoice_number, invoice_date, voided)').eq('line_kind', 'subsidy').in('student_id', ids)
      : { data: [] };
    setStudents(st || []);
    setFamilies(Object.fromEntries((fam || []).map((f) => [f.id, f])));
    setLines((ln || []).filter((l) => !l.invoices?.voided));
    setSettings(set || {});
    setLoading(false);
  }
  useEffect(() => {
    load();
  }, []);

  const rows = useMemo(() => {
    return students.map((s) => {
      const history = lines
        .filter((l) => l.student_id === s.id)
        .map((l) => ({ cycle: l.cycle_start, amount: round2(-Number(l.amount || 0)), number: l.invoices?.invoice_number, date: l.invoices?.invoice_date }))
        .sort((a, b) => ((a.cycle || '') < (b.cycle || '') ? -1 : 1));
      // Used toward this grant: lines from its start date on (same rule as Billing).
      const used = round2(history.filter((h) => !s.subsidy_start_date || (h.cycle || '') >= s.subsidy_start_date).reduce((n, h) => n + h.amount, 0));
      const total = Number(s.subsidy_total) > 0 ? Number(s.subsidy_total) : null;
      const left = total != null ? round2(Math.max(total - used, 0)) : null;
      const started = s.subsidy_start_date || history[0]?.cycle || null;
      const pending = s.subsidy_status === 'pending';
      const ended = s.status === 'withdrawn' || (s.subsidy_end_date && s.subsidy_end_date < today) || left === 0;

      // Next billing and what the family pays per billing, with and without the grant.
      let next = null;
      let full = null;
      let now = null;
      let perBilling = null;
      if (isBillable(s)) {
        next = currentCycleStart(s, today) === today ? today : nextDueDate(s, today);
        const keep = (ls) => ls.filter((l) => l.line_kind !== 'reregistration');
        const gst = settings.gst_rate ?? 5;
        full = calcTotals(keep(tuitionLines({ ...s, subsidy: false }, next, settings)), gst).total;
        const withSub = keep(tuitionLines({ ...s, _subsidyUsed: used }, next, settings));
        now = calcTotals(withSub, gst).total;
        const sub = withSub.find((l) => l.line_kind === 'subsidy');
        perBilling = sub ? round2(-Number(sub.unit_price)) : 0;
      }
      // Billings still covered: up to the end date, and until the grant runs out.
      let billingsLeft = null;
      if (next && !pending && !ended && Number(s.subsidy_amount) > 0) {
        const byDate = s.subsidy_end_date ? billingDatesUntil(s, next, s.subsidy_end_date).length : null;
        const byMoney = left != null ? Math.ceil(left / Number(s.subsidy_amount) - 1e-9) : null;
        billingsLeft = byDate == null ? byMoney : byMoney == null ? byDate : Math.min(byDate, byMoney);
      }
      const missing = [!String(s.subsidy_name || '').trim() && 'name', !started && 'start date', !s.subsidy_end_date && 'end date', total == null && 'total grant'].filter(Boolean);
      return { s, fam: families[s.customer_id], history, used, total, left, started, pending, ended, next, full, now, perBilling, billingsLeft, missing, days: s.subsidy_end_date ? daysUntil(s.subsidy_end_date) : null };
    });
  }, [students, lines, families, settings, today]);

  const shown = rows
    .filter((r) => showEnded || !r.ended)
    .sort((a, b) => (a.ended !== b.ended ? (a.ended ? 1 : -1) : a.pending !== b.pending ? (a.pending ? -1 : 1) : (a.s.subsidy_end_date || '9999') < (b.s.subsidy_end_date || '9999') ? -1 : 1));
  const live = rows.filter((r) => !r.ended && !r.pending);
  const perMonth = round2(live.reduce((n, r) => n + (r.perBilling || 0) / (r.s.plan === '3 Months' ? 3 : 1), 0));
  const leftAll = round2(live.reduce((n, r) => n + (r.left || 0), 0));
  const endingSoon = live.filter((r) => r.days != null && r.days <= 60).length;
  const waiting = rows.filter((r) => r.pending && r.s.status !== 'withdrawn').length;
  const endedCount = rows.filter((r) => r.ended).length;

  const openStudent = (id) => {
    window.location.hash = `students/${id}`;
  };

  if (loading) return <p style={{ color: 'var(--dp-ink-soft)' }}>Loading…</p>;

  return (
    <>
      <div style={styles.header}>
        <div>
          <h1 style={styles.title}>Subsidy</h1>
          <p style={styles.subtitle}>Students with a grant (KidSport and others): dates, what's used and left, and what the family pays per billing</p>
        </div>
        <button className="dp-btn" onClick={load}><RefreshCw size={14} /> Refresh</button>
      </div>

      {error && <p style={{ color: 'var(--dp-danger)', fontSize: 13 }}>{error}</p>}

      <div className="dp-stats" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0,1fr))', gap: 12, marginBottom: 18 }}>
        <Metric label="Students on a subsidy" value={live.length} sub={waiting ? `+ ${waiting} waiting for approval` : null} />
        <Metric label="Subsidy per month" value={money(perMonth)} sub="comes off tuition" />
        <Metric label="Grant money left" value={money(leftAll)} sub="where a total is set" />
        <Metric label="Ending in 60 days" value={endingSoon} />
      </div>

      <div style={{ ...styles.card, marginBottom: 16 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '12px 14px', borderBottom: '1px solid var(--dp-line)', fontSize: 14, fontWeight: 500 }}>
          <HandCoins size={15} /> Students ({shown.length})
          <span style={{ flex: 1 }} />
          {endedCount > 0 && (
            <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13, fontWeight: 400 }}>
              <input type="checkbox" checked={showEnded} onChange={(e) => setShowEnded(e.target.checked)} /> Show ended / withdrawn ({endedCount})
            </label>
          )}
        </div>
        {shown.length === 0 ? (
          <p style={{ padding: '12px 14px', color: 'var(--dp-ink-faint)', fontSize: 13, margin: 0 }}>No students with a subsidy.</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="dp-table dp-table-compact" data-testid="subsidy-table">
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
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => {
                  const s = r.s;
                  const isOpen = !!open[s.id];
                  const pct = r.total ? Math.min(100, Math.round((r.used / r.total) * 100)) : null;
                  return (
                    <React.Fragment key={s.id}>
                      <tr className="dp-row" style={{ opacity: r.ended ? 0.6 : 1, verticalAlign: 'top' }}>
                        <td>
                          <button aria-label={isOpen ? 'Hide history' : 'Show history'} aria-expanded={isOpen} onClick={() => setOpen((o) => ({ ...o, [s.id]: !o[s.id] }))} style={{ background: 'none', border: 'none', padding: 2, cursor: 'pointer', color: 'var(--dp-ink-soft)' }}>
                            {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          </button>
                        </td>
                        <td>
                          <button onClick={() => openStudent(s.id)} title="Open student" style={{ background: 'none', border: 'none', padding: 0, font: 'inherit', fontWeight: 600, color: 'var(--dp-ink)', cursor: 'pointer', textAlign: 'left' }}>{s.name}</button>
                          <div style={{ fontSize: 12, color: 'var(--dp-ink-soft)' }}>
                            {r.fam?.name || '—'} · {s.plan || '1 Month'} · {r.fam?.payment_type === 'manual' ? 'Manual' : 'Card pay'}
                          </div>
                        </td>
                        <td>
                          <Chip c={r.pending ? AMBER : r.ended ? GREY : PURPLE}>{String(s.subsidy_name || '').trim() || 'Subsidy'}{r.pending ? ' — waiting' : ''}</Chip>
                          {s.status === 'withdrawn' && <div style={{ marginTop: 3 }}><Chip c={GREY}>Withdrawn</Chip></div>}
                          {r.missing.length > 0 && <div style={{ fontSize: 11.5, color: 'var(--dp-warning)', marginTop: 3 }}>Missing: {r.missing.join(', ')}</div>}
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          {r.started ? formatDate(r.started) : '—'}
                          {s.subsidy_applied_on && <div style={{ fontSize: 12, color: 'var(--dp-ink-soft)' }}>applied {formatDate(s.subsidy_applied_on)}</div>}
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          {s.subsidy_end_date ? formatDate(s.subsidy_end_date) : '—'}
                          {r.days != null && !r.ended && (
                            <div style={{ fontSize: 12, color: r.days <= 30 ? 'var(--dp-danger)' : r.days <= 60 ? 'var(--dp-warning)' : 'var(--dp-ink-soft)', fontWeight: r.days <= 30 ? 600 : 400 }}>
                              {r.days} day{r.days === 1 ? '' : 's'} left
                            </div>
                          )}
                          {r.ended && s.subsidy_end_date && s.subsidy_end_date < today && <div style={{ fontSize: 12, color: 'var(--dp-ink-soft)' }}>ended</div>}
                        </td>
                        <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                          {money(s.subsidy_amount)}
                          {r.billingsLeft != null && <div style={{ fontSize: 12, color: 'var(--dp-ink-soft)' }}>{r.billingsLeft} more billing{r.billingsLeft === 1 ? '' : 's'}</div>}
                        </td>
                        <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                          {r.full != null ? (
                            <>
                              <span style={{ color: 'var(--dp-ink-soft)', textDecoration: r.perBilling ? 'line-through' : 'none' }}>{money(r.full)}</span>
                              {' → '}
                              <b>{money(r.now)}</b>
                              <div style={{ fontSize: 12, color: 'var(--dp-ink-soft)' }}>incl. GST{r.perBilling === 0 && !r.ended && !r.pending ? ' · no subsidy next time' : ''}</div>
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                          {money(r.used)}
                          <div style={{ fontSize: 12, color: 'var(--dp-ink-soft)' }}>{r.history.length} invoice{r.history.length === 1 ? '' : 's'}</div>
                        </td>
                        <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', minWidth: 110 }}>
                          {r.total != null ? (
                            <>
                              <b style={{ color: r.left === 0 ? 'var(--dp-danger)' : 'var(--dp-ink)' }}>{money(r.left)}</b>
                              <div style={{ fontSize: 12, color: 'var(--dp-ink-soft)' }}>of {money(r.total)}</div>
                              <div aria-hidden="true" style={{ height: 4, background: 'var(--dp-canvas)', borderRadius: 999, marginTop: 4, overflow: 'hidden' }}>
                                <div style={{ width: `${pct}%`, height: '100%', background: PURPLE[0] }} />
                              </div>
                            </>
                          ) : (
                            <span style={{ fontSize: 12, color: 'var(--dp-ink-soft)' }}>no total set</span>
                          )}
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>{r.next ? formatDate(r.next) : '—'}</td>
                      </tr>
                      {isOpen && (
                        <tr>
                          <td></td>
                          <td colSpan={9} style={{ background: 'var(--dp-canvas)', fontSize: 13 }}>
                            {r.history.length === 0 ? (
                              <span style={{ color: 'var(--dp-ink-soft)' }}>No subsidy on any invoice yet.</span>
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
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p style={{ fontSize: 12.5, color: 'var(--dp-ink-soft)', margin: 0 }}>
        To change a subsidy (amount, dates, total), open the student and edit. "Without → pays now" is the next tuition invoice before and after the subsidy, including GST{settings.family_discount_pct ? ' and any family discount' : ''}.
      </p>
    </>
  );
}
