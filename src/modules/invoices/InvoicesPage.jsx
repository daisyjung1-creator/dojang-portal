import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Search, Download, Pencil, Trash2, Eye, EyeOff } from 'lucide-react';
import { supabase } from '../../supabaseClient';
import { styles } from '../../lib/uiStyles';
import { money, PERIODS, periodRange, useRememberedPeriod, INVOICE_STATUS_STYLES, downloadCSV } from '../../lib/invoiceUtils';
import { loadSettings, loadCustomers, loadItems, fetchAll, loadInvoiceFull } from './api';
import ConfirmDialog from '../../components/ConfirmDialog';
import InvoiceEditor from './InvoiceEditor';
import InvoicePreview from './InvoicePreview';
import PaymentModal from './PaymentModal';
import RefundModal from './RefundModal';

export function StatusPill({ status }) {
  const st = INVOICE_STATUS_STYLES[status] || INVOICE_STATUS_STYLES['Not Paid'];
  return <span style={{ background: st.bg, color: st.text, border: `1px solid ${st.border}`, borderRadius: 999, padding: '1px 9px', fontSize: 12 }}>{status}</span>;
}

export default function InvoicesPage() {
  const [settings, setSettings] = useState(null);
  const [customers, setCustomers] = useState([]);
  const [items, setItems] = useState([]);
  const [students, setStudents] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [period, setPeriod, range, setRange] = useRememberedPeriod('invoices');
  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState('recorded');

  const [editor, setEditor] = useState(null); // { editing } | null
  const [previewId, setPreviewId] = useState(null);
  const [payFor, setPayFor] = useState(null);
  const [refundFor, setRefundFor] = useState(null);
  const [flash, setFlash] = useState('');
  const [confirm, setConfirm] = useState(null);

  async function editInvoice(i) {
    setEditor({ editing: await loadInvoiceFull(i.id) });
  }

  // Invoices with payments or refunds can't be deleted (the money trail
  // would break) — they're voided instead.
  function askDelete(i) {
    const hasMoney = Number(i.amount_paid) > 0 || Number(i.amount_refunded) > 0;
    const label = i.is_opening_balance ? 'this opening balance' : `invoice #${i.invoice_number}`;
    if (hasMoney) {
      if (i.voided) return setFlash(`${label} has payments recorded, so it can't be deleted.`);
      return setConfirm({ msg: `${label} has payments recorded, so it can't be deleted. Void it instead?`, label: 'Void', run: async () => { await supabase.from('invoices').update({ voided: true }).eq('id', i.id); setFlash(`Invoice #${i.invoice_number} voided.`); } });
    }
    setConfirm({
      msg: `Delete ${label} (${i.customer_name}, ${money(i.total)})? This can't be undone.`,
      label: 'Delete',
      run: async () => {
        const { error } = await supabase.from('invoices').delete().eq('id', i.id);
        setFlash(error ? 'Could not delete: ' + error.message : `Invoice #${i.invoice_number} deleted.`);
      },
    });
  }

  async function toggleHidden(i) {
    const hide = !i.hidden_from_parents;
    const { error } = await supabase.from('invoices').update({ hidden_from_parents: hide }).eq('id', i.id);
    if (error) return setFlash('Could not change: ' + error.message);
    setInvoices((list) => list.map((x) => (x.id === i.id ? { ...x, hidden_from_parents: hide } : x)));
    setFlash(`Invoice #${i.invoice_number} is ${hide ? 'hidden from' : 'now shown in'} the parent portal.`);
  }

  useEffect(() => {
    (async () => {
      const [s, c, it, { data: st }] = await Promise.all([loadSettings(), loadCustomers(), loadItems(), supabase.from('students').select('id, name, class_name, tuition, customer_id, status').order('name')]);
      setSettings(s);
      setCustomers(c);
      setItems(it);
      setStudents(st || []);
    })();
  }, []);

  useEffect(() => {
    loadInvoices();
  }, [range.start, range.end]);

  // Fresh item list each time the editor opens, so price changes made in
  // Invoice Settings show up straight away.
  useEffect(() => {
    if (editor) loadItems().then(setItems);
  }, [!!editor]);

  async function loadInvoices() {
    setLoading(true);
    const { data, error } = await fetchAll(() =>
      supabase
        .from('invoice_summary')
        .select('*')
        .gte('invoice_date', range.start)
        .lte('invoice_date', range.end)
        .order('invoice_date', { ascending: false })
        .order('invoice_number', { ascending: false })
    );
    if (error) setLoadError(error.message.includes('invoice_summary') ? 'The invoicing tables are not set up yet — run supabase/migrations/005_invoicing.sql in the Supabase SQL Editor.' : error.message);
    else setLoadError('');
    setInvoices(data || []);
    setLoading(false);
  }

  function changePeriod(id) {
    setPeriod(id);
    if (id !== 'custom') setRange(periodRange(id));
  }

  const filtered = useMemo(() => {
    const k = keyword.trim().toLowerCase();
    return invoices.filter((i) => {
      if (statusFilter === 'recorded' && i.voided) return false;
      if (statusFilter === 'unpaid' && (i.voided || Number(i.balance) <= 0)) return false;
      if (statusFilter === 'paid' && i.status !== 'Paid') return false;
      if (statusFilter === 'void' && !i.voided) return false;
      if (statusFilter === 'refunded' && !(Number(i.amount_refunded) > 0)) return false;
      if (!k) return true;
      return String(i.invoice_number).includes(k) || (i.customer_name || '').toLowerCase().includes(k) || (i.notes || '').toLowerCase().includes(k);
    });
  }, [invoices, keyword, statusFilter]);

  const totals = useMemo(() => {
    const live = filtered.filter((i) => !i.voided);
    const sales = live.filter((i) => !i.is_opening_balance);
    return {
      total: sales.reduce((s, i) => s + Number(i.total), 0),
      gst: sales.reduce((s, i) => s + Number(i.gst_amount), 0),
      owing: live.reduce((s, i) => s + Number(i.balance), 0),
    };
  }, [filtered]);

  async function refreshSettings() {
    setSettings(await loadSettings());
  }

  async function onSaved(invoice, action) {
    setEditor(null);
    setFlash(action === 'email' ? `Invoice #${invoice.invoice_number} saved and queued for email.` : `Invoice #${invoice.invoice_number} saved.`);
    await Promise.all([loadInvoices(), refreshSettings()]);
    setPreviewId(invoice.id);
  }

  function exportCSV() {
    downloadCSV(`invoices_${range.start}_to_${range.end}.csv`, [
      ['Date', 'Invoice', 'Customer', 'Subtotal', 'GST', 'Total', 'Paid', 'Balance', 'Status'],
      ...filtered.map((i) => [i.invoice_date, i.invoice_number, i.customer_name, i.subtotal, i.gst_amount, i.total, i.amount_paid, i.balance, i.status]),
    ]);
  }

  return (
    <>
      <div style={styles.header}>
        <div>
          <h1 style={styles.title}>Invoices</h1>
          <p style={styles.subtitle}>Create, email and track invoices</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="dp-btn" onClick={exportCSV}><Download size={15} /> Export</button>
          <button className="dp-btn dp-btn-primary" disabled={!settings} onClick={() => setEditor({ editing: null })}><Plus size={15} /> New Invoice</button>
        </div>
      </div>

      {flash && <p style={{ background: 'var(--dp-success-tint)', color: 'var(--dp-success)', padding: '8px 12px', borderRadius: 6, fontSize: 13, margin: '0 0 12px' }}>{flash}</p>}
      {loadError && <p style={{ background: 'var(--dp-danger-tint)', color: 'var(--dp-danger)', padding: '8px 12px', borderRadius: 6, fontSize: 13, margin: '0 0 12px' }}>{loadError}</p>}

      <div style={{ ...styles.filterBar, flexWrap: 'wrap', alignItems: 'center' }}>
        <select className="dp-select" value={period} onChange={(e) => changePeriod(e.target.value)}>
          {PERIODS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
        <input type="date" className="dp-input" value={range.start} onChange={(e) => { setPeriod('custom'); setRange({ ...range, start: e.target.value }); }} />
        <span style={{ color: 'var(--dp-ink-soft)', fontSize: 13 }}>to</span>
        <input type="date" className="dp-input" value={range.end} onChange={(e) => { setPeriod('custom'); setRange({ ...range, end: e.target.value }); }} />
        <div style={styles.searchBox}>
          <Search size={15} color="var(--dp-ink-faint)" />
          <input style={{ border: 'none', outline: 'none', padding: '6px 0', fontSize: 14, flex: 1, fontFamily: 'inherit' }} placeholder="Invoice #, customer…" value={keyword} onChange={(e) => setKeyword(e.target.value)} />
        </div>
        <select className="dp-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="recorded">Recorded</option>
          <option value="unpaid">Unpaid</option>
          <option value="paid">Paid</option>
          <option value="refunded">Refunded</option>
          <option value="void">Void</option>
          <option value="all">All</option>
        </select>
      </div>

      <div style={styles.card}>
        {loading ? (
          <p style={{ padding: 20, color: 'var(--dp-ink-soft)', fontSize: 14 }}>Loading…</p>
        ) : filtered.length === 0 ? (
          <p style={{ padding: 20, color: 'var(--dp-ink-soft)', fontSize: 14 }}>No invoices in this period.</p>
        ) : (
          <table className="dp-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Invoice</th>
                <th>Customer</th>
                <th style={{ textAlign: 'right' }}>Amount</th>
                <th style={{ textAlign: 'right' }}>Due</th>
                <th>Status</th>
                <th style={{ width: 106 }}></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((i) => (
                <tr key={i.id} className="dp-row" style={{ cursor: 'pointer', opacity: i.voided ? 0.55 : 1 }} onClick={() => setPreviewId(i.id)}>
                  <td>{i.invoice_date}</td>
                  <td style={{ fontWeight: 500 }}>{i.is_opening_balance ? <span style={{ color: 'var(--dp-ink-faint)', fontWeight: 400 }}>Opening</span> : i.invoice_number}
                    {i.hidden_from_parents && <span title="Hidden from parent portal" style={{ marginLeft: 6, color: 'var(--dp-ink-faint)', fontSize: 12, fontWeight: 400, whiteSpace: 'nowrap' }}><EyeOff size={12} style={{ verticalAlign: -2 }} /> Hidden</span>}
                  </td>
                  <td>{i.customer_name}</td>
                  <td style={{ textAlign: 'right' }}>{money(i.total)}</td>
                  <td style={{ textAlign: 'right', color: Number(i.balance) > 0 && !i.voided ? 'var(--dp-danger)' : 'var(--dp-ink-faint)' }}>{Number(i.balance) > 0 && !i.voided ? money(i.balance) : ''}</td>
                  <td><StatusPill status={i.status} /></td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button aria-label={i.hidden_from_parents ? 'Show to parents' : 'Hide from parents'} title={i.hidden_from_parents ? 'Show in parent portal' : 'Hide from parent portal'} className="dp-btn" style={{ padding: 5 }} onClick={() => toggleHidden(i)}>{i.hidden_from_parents ? <Eye size={13} /> : <EyeOff size={13} />}</button>
                      <button aria-label="Edit" title="Edit" className="dp-btn" style={{ padding: 5 }} onClick={() => editInvoice(i)}><Pencil size={13} /></button>
                      <button aria-label="Delete" title="Delete" className="dp-btn dp-btn-danger" style={{ padding: 5 }} onClick={() => askDelete(i)}><Trash2 size={13} /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div style={{ padding: '10px 12px', fontSize: 13, color: 'var(--dp-ink-soft)', borderTop: '1px solid #EDEAE0', display: 'flex', gap: 18, flexWrap: 'wrap' }}>
          <span>{filtered.length} invoices</span>
          <span>Total <b style={{ fontWeight: 500, color: 'var(--dp-ink)' }}>{money(totals.total)}</b></span>
          <span>GST {money(totals.gst)}</span>
          <span>Owing <b style={{ fontWeight: 500, color: totals.owing > 0 ? 'var(--dp-danger)' : 'var(--dp-ink)' }}>{money(totals.owing)}</b></span>
        </div>
      </div>

      {editor && settings && (
        <InvoiceEditor
          settings={settings}
          customers={customers}
          items={items}
          students={students}
          editing={editor.editing}
          onClose={() => setEditor(null)}
          onSaved={onSaved}
          onCustomersChanged={async () => setCustomers(await loadCustomers())}
        />
      )}

      {previewId && !editor && !payFor && !refundFor && (
        <InvoicePreview
          invoiceId={previewId}
          settings={settings}
          onClose={() => setPreviewId(null)}
          onEdit={(data) => setEditor({ editing: data })}
          onPay={(inv) => setPayFor({ invoice_id: inv.id, customer_id: inv.customer_id, amount: Number(inv.balance) })}
          onRefund={(inv) => setRefundFor({ invoice_id: inv.id, customer_id: inv.customer_id })}
          onChanged={loadInvoices}
        />
      )}

      {confirm && (
        <ConfirmDialog
          message={confirm.msg}
          confirmLabel={confirm.label}
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            const run = confirm.run;
            setConfirm(null);
            await run();
            loadInvoices();
          }}
        />
      )}

      {refundFor && (
        <RefundModal
          customers={customers}
          initial={refundFor}
          onClose={() => setRefundFor(null)}
          onSaved={async (r) => {
            setRefundFor(null);
            setFlash(`Refund #${r.refund_number} saved (${money(r.amount)}).`);
            await loadInvoices();
          }}
        />
      )}

      {payFor && (
        <PaymentModal
          customers={customers}
          initial={payFor}
          onClose={() => setPayFor(null)}
          onSaved={async (p) => {
            setPayFor(null);
            setFlash(`Payment saved — receipt #${p.receipt_number}.`);
            await loadInvoices();
          }}
        />
      )}
    </>
  );
}
