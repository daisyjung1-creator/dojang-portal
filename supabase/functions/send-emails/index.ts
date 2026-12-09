// Supabase Edge Function: send-emails
//
// Called by database triggers (migration 006) whenever a row is inserted into
// `email_queue` or `welcome_queue`, with a body of { table, record: { id } }.
// Calling it with an empty body sends every queued email that hasn't gone out yet.
//
// The function never trusts what's in the request: it looks the queued row up
// by id with the service role key and only sends rows still marked unsent, so
// only something an admin queued in the portal can ever be emailed. Each row
// is claimed (sent = true) before sending, so it can't go out twice; if the
// send fails the claim is released so it can be retried.
//
// Secrets (Supabase → Edge Functions → Secrets):
//   RESEND_API_KEY        — from resend.com
//   RESEND_FROM_ADDRESS   — e.g. "Edmonton Champion Hankook Taekwondo <noreply@yourdomain.com>"
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY — provided automatically

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { buildInvoicePdf, buildReceiptPdf, invoiceEmailHtml, receiptEmail, refundEmail, plainTextEmailHtml, fillTemplate } from './invoiceDocs.ts';
import { buildPayslipPdf, payslipEmail } from './payslipDocs.ts';

const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY') || '';
const FROM_ADDRESS = Deno.env.get('RESEND_FROM_ADDRESS') || 'onboarding@resend.dev';

function tryoutConfirmationEmail(payload: any, s: Record<string, any>) {
  const { student_name, date, time, class_name } = payload || {};
  return {
    subject: `[Trial Booking Confirmed] ${student_name}`,
    html: plainTextEmailHtml(
      `Hello,\n\nThis confirms ${student_name}'s trial class booking.\n\nDate: ${date || 'To be announced'}\nTime: ${time || 'To be announced'}\nClass: ${class_name || 'To be announced'}\n\nWe look forward to seeing you. If you have any questions, simply reply to this email.\n\nKind regards,\nMaster Daisy`,
      s
    ),
  };
}

function welcomeEmail(studentName: string, s: Record<string, any>) {
  return {
    subject: `Welcome, ${studentName}!`,
    html: plainTextEmailHtml(`Hello,\n\n${studentName}'s registration is complete. Welcome to our dojang family!\n\nWe'll follow up separately with schedule and attendance details.\n\nKind regards,\nMaster Daisy`, s),
  };
}

// A stored address can hold several emails separated by commas/semicolons
// (e.g. both parents); every one of them gets the email.
function splitEmails(v: unknown): string[] {
  return String(v || '').split(/[,;\s]+/).map((e) => e.trim()).filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
}

async function sendEmail(toRaw: string, subject: string, html: string, extra: Record<string, unknown> = {}) {
  if (!RESEND_API_KEY) throw new Error('RESEND_API_KEY secret is not set');
  const to = splitEmails(toRaw);
  if (!to.length) throw new Error('No valid recipient email: ' + toRaw);
  if (extra.cc) {
    const cc = splitEmails(extra.cc).filter((e) => !to.includes(e));
    if (cc.length) extra.cc = cc; else delete extra.cc;
  }
  // Resend allows only a few requests per second; a group email starts many
  // sends at once, so wait and retry (with jitter) when rate-limited.
  for (let attempt = 0; ; attempt++) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from: FROM_ADDRESS, to, subject, html, ...extra }),
    });
    if (res.ok) return;
    const text = await res.text();
    if ((res.status === 429 || res.status >= 500) && attempt < 8) {
      await new Promise((r) => setTimeout(r, 800 + Math.random() * 1500 * (attempt + 1)));
      continue;
    }
    throw new Error(`Resend API error: ${res.status} ${text}`);
  }
}

function toBase64(bytes: Uint8Array) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

// Files attached in the portal (email_attachments), by id. Cached for this
// run so a group email loads each file once.
const attachmentCache = new Map<string, { filename: string; content: string } | null>();
// Photos (jpg, png, gif, webp) are shown inside the email body: each gets a
// content id that the body's <img src="cid:…"> points at. Other files stay attachments.
const IMAGE_FILE = /\.(jpe?g|png|gif|webp)$/i;
function inlineImages(files: { filename: string; content: string }[]) {
  const ids: string[] = [];
  const out = files.map((f, i) => {
    if (!IMAGE_FILE.test(f.filename)) return f;
    const id = `photo${i + 1}`;
    ids.push(id);
    return { ...f, content_id: id };
  });
  return { files: out, ids };
}

async function loadAttachments(ids: unknown): Promise<{ filename: string; content: string }[]> {
  const list = Array.isArray(ids) ? ids.filter((x) => typeof x === 'string').slice(0, 10) : [];
  const out: { filename: string; content: string }[] = [];
  for (const id of list) {
    if (!attachmentCache.has(id)) {
      const { data } = await supabase.from('email_attachments').select('file_name, data').eq('id', id).maybeSingle();
      attachmentCache.set(id, data ? { filename: data.file_name, content: data.data } : null);
    }
    const a = attachmentCache.get(id);
    if (a) out.push(a);
  }
  return out;
}

async function loadSettings() {
  const { data } = await supabase.from('invoice_settings').select('*').eq('id', 1).single();
  return data || {};
}

async function sendInvoice(record: any) {
  const invoiceId = record.payload?.invoice_id;
  const [{ data: inv }, { data: lines }, { data: rawPayments }, { data: refunds }, { data: credits }, s] = await Promise.all([
    supabase.from('invoices').select('*, customers(cc_email, payment_type, card_profile_code, rb_account_id)').eq('id', invoiceId).single(),
    supabase.from('invoice_lines').select('*').eq('invoice_id', invoiceId).order('position'),
    supabase.from('invoice_payments').select('*').eq('invoice_id', invoiceId),
    supabase.from('invoice_refunds').select('*').eq('invoice_id', invoiceId),
    supabase.from('credit_applications').select('amount').eq('invoice_id', invoiceId),
    loadSettings(),
  ]);
  if (!inv) throw new Error('Invoice not found: ' + invoiceId);
  // Paid toward this invoice: payments minus any part kept as family credit,
  // plus family credit used on it.
  const payments = [
    ...(rawPayments || []).map((p: any) => ({ ...p, amount: Number(p.amount || 0) - Number(p.credit_amount || 0) })),
    ...(credits || []).map((c: any) => ({ amount: Number(c.amount || 0) })),
  ];
  const paid = (payments || []).reduce((t: number, p: any) => t + Number(p.amount || 0), 0);
  const balance = Math.max(Number(inv.total) - paid, 0);
  // A reminder (sent a few days before the billing date) re-sends the invoice
  // with the reminder wording instead of the usual invoice email.
  const isReminder = !!record.payload?.reminder;
  // A one-off subject/message written in the portal wins over the templates.
  const subject = fillTemplate(record.payload?.subject || (isReminder ? s.reminder_subject : s.email_subject) || 'Invoice #{number} from {business}', inv, s, balance);
  // Which "other ways to pay" line goes under the Pay now button.
  const cust = inv.customers || {};
  let kind = (cust.payment_type || 'preauth') === 'manual' ? 'manual' : 'preauth';
  if (kind === 'preauth' && inv.customer_id && !cust.card_profile_code && !cust.rb_account_id) {
    const { count } = await supabase.from('invoice_payments').select('id', { count: 'exact', head: true }).eq('customer_id', inv.customer_id);
    if (!count) kind = 'new';
  }
  // Notice that the saved card was declined (Home → Overdue): don't point back to that card.
  if (record.payload?.notice === 'card_failed') kind = 'failed';
  const live = s.online_pay && s.online_pay_mode === 'live' && balance > 0.004;
  // With Pay now, the long pre-auth paragraph the portal used to add is replaced by one short line.
  const custom = record.payload?.preauth_note && live ? '' : record.payload?.message;
  const message = fillTemplate(custom || (isReminder ? s.reminder_message : s.email_message) || 'Please find your invoice attached.', inv, s, balance);
  const pdf = await buildInvoicePdf(inv, lines || [], payments || [], s, refunds || []);
  const extra: Record<string, unknown> = { attachments: [{ filename: `Invoice-${inv.invoice_number}.pdf`, content: toBase64(pdf) }] };
  if (inv.customers?.cc_email) extra.cc = inv.customers.cc_email;
  if (s.email) extra.reply_to = s.email;
  await sendEmail(record.recipient_email, subject, invoiceEmailHtml(inv, lines || [], s, message, balance, kind), extra);
  await supabase.from('invoices').update(isReminder ? { reminded_at: new Date().toISOString() } : { emailed_at: new Date().toISOString() }).eq('id', invoiceId);
}

async function sendReceipt(record: any) {
  const paymentId = record.payload?.payment_id;
  const [{ data: p }, s] = await Promise.all([supabase.from('invoice_payments').select('*, invoices(*), customers(name, email, address, printed_info, cc_email)').eq('id', paymentId).single(), loadSettings()]);
  if (!p) throw new Error('Payment not found: ' + paymentId);
  let lines: any[] = [];
  let earlier = 0;
  if (p.invoice_id) {
    const [{ data: l }, { data: others }, { data: used }] = await Promise.all([
      supabase.from('invoice_lines').select('*').eq('invoice_id', p.invoice_id).order('position'),
      supabase.from('invoice_payments').select('id, amount, credit_amount, payment_date, receipt_number').eq('invoice_id', p.invoice_id),
      supabase.from('credit_applications').select('amount, applied_date').eq('invoice_id', p.invoice_id),
    ]);
    lines = l || [];
    // Paid on the same invoice before this payment (payments and family credit used).
    earlier = (others || [])
      .filter((o: any) => o.id !== p.id && (o.payment_date < p.payment_date || (o.payment_date === p.payment_date && Number(o.receipt_number) < Number(p.receipt_number))))
      .reduce((t: number, o: any) => t + Number(o.amount || 0) - Number(o.credit_amount || 0), 0)
      + (used || []).filter((c: any) => c.applied_date <= p.payment_date).reduce((t: number, c: any) => t + Number(c.amount || 0), 0);
  }
  const { subject, html } = receiptEmail(p, p.invoices, p.customers?.name || '', s);
  const pdf = await buildReceiptPdf(p, p.invoices, lines, earlier, p.customers || {}, s);
  const extra: Record<string, unknown> = { attachments: [{ filename: `Receipt-${p.receipt_number}.pdf`, content: toBase64(pdf) }] };
  if (p.customers?.cc_email) extra.cc = p.customers.cc_email;
  if (s.email) extra.reply_to = s.email;
  await sendEmail(record.recipient_email, subject, html, extra);
  await supabase.from('invoice_payments').update({ emailed_at: new Date().toISOString() }).eq('id', paymentId);
}

async function sendRefund(record: any) {
  const refundId = record.payload?.refund_id;
  const [{ data: r }, s] = await Promise.all([supabase.from('invoice_refunds').select('*, invoices(*), customers(name)').eq('id', refundId).single(), loadSettings()]);
  if (!r) throw new Error('Refund not found: ' + refundId);
  const { subject, html } = refundEmail(r, r.invoices, r.customers?.name || '', s);
  await sendEmail(record.recipient_email, subject, html, s.email ? { reply_to: s.email } : {});
  await supabase.from('invoice_refunds').update({ emailed_at: new Date().toISOString() }).eq('id', refundId);
}

async function sendPayslip(record: any) {
  const slipId = record.payload?.payslip_id;
  const { data: slip } = await supabase.from('payslips').select('*').eq('id', slipId).single();
  if (!slip) throw new Error('Payslip not found: ' + slipId);
  const year = String(slip.pay_date).slice(0, 4);
  const [{ data: emp }, { data: settings }, { data: yearSlips }] = await Promise.all([
    supabase.from('payroll_employees').select('*').eq('id', slip.employee_id).single(),
    supabase.from('payroll_settings').select('*').eq('id', 1).maybeSingle(),
    supabase.from('payslips').select('*').eq('employee_id', slip.employee_id).gte('pay_date', `${year}-01-01`).lte('pay_date', slip.pay_date),
  ]);
  const fields = ['hours', 'standard_pay', 'overtime_hours', 'overtime_pay', 'vacation_pay', 'bonus', 'sick_pay', 'expenses', 'gross', 'tax', 'cpp', 'ei', 'other_deductions', 'total_deductions', 'net'];
  const ytd: Record<string, number> = {};
  for (const f of fields) ytd[f] = Math.round((yearSlips || []).reduce((t: number, x: any) => t + Number(x[f] || 0), 0) * 100) / 100;
  const s = settings || {};
  const pdf = await buildPayslipPdf(slip, emp || {}, ytd, s);
  const { subject, html } = payslipEmail(slip, emp || {}, s);
  const extra: Record<string, unknown> = { attachments: [{ filename: `Payslip-${slip.pay_date}.pdf`, content: toBase64(pdf) }] };
  if (s.email) extra.reply_to = s.email;
  await sendEmail(record.recipient_email, subject, html, extra);
  await supabase.from('payslips').update({ emailed_at: new Date().toISOString() }).eq('id', slipId);
}

async function claim(table: string, id: string) {
  const { data } = await supabase.from(table).update({ sent: true }).eq('id', id).eq('sent', false).select().maybeSingle();
  return data;
}

async function release(table: string, id: string) {
  await supabase.from(table).update({ sent: false }).eq('id', id);
}

async function processEmailQueue(record: any) {
  if (record.type === 'tryout_confirmation' && !record.payload?.message) {
    const { subject, html } = tryoutConfirmationEmail(record.payload, await loadSettings());
    await sendEmail(record.recipient_email, subject, html);
    if (record.payload?.tryout_id) {
      await supabase.from('tryouts').update({ confirmation_sent: true }).eq('id', record.payload.tryout_id);
    }
  } else if (record.type === 'invoice') {
    await sendInvoice(record);
  } else if (record.type === 'receipt') {
    await sendReceipt(record);
  } else if (record.type === 'refund') {
    await sendRefund(record);
  } else if (record.type === 'payslip') {
    await sendPayslip(record);
  } else if (['subsidy_reminder', 'broadcast', 'welcome', 'makeup', 'absence_check', 'tryout_confirmation'].includes(record.type)) {
    // Subject and message were written (and reviewed) in the portal.
    const s = await loadSettings();
    const subject = String(record.payload?.subject || s.business_name || 'Message');
    const extra: Record<string, unknown> = s.email ? { reply_to: s.email } : {};
    const inline = inlineImages(await loadAttachments(record.payload?.attachments));
    const files = inline.files;
    if (files.length) extra.attachments = files;
    // Keep a copy in the dojang's own inbox: one-to-one messages get a hidden
    // copy (BCC); a group email sends one copy of the original once, below.
    const ownCopy = s.email && !splitEmails(record.recipient_email).includes(String(s.email).toLowerCase());
    if (ownCopy && record.type !== 'broadcast') extra.bcc = [s.email];
    await sendEmail(record.recipient_email, subject, plainTextEmailHtml(String(record.payload?.message || ''), s, inline.ids), extra);
    if (ownCopy && record.type === 'broadcast' && record.broadcast_id) await sendBroadcastCopy(record.broadcast_id, s, files, record);
    if (record.type === 'tryout_confirmation' && record.payload?.tryout_id) {
      await supabase.from('tryouts').update({ confirmation_sent: true }).eq('id', record.payload.tryout_id);
    }
  }
}

// One copy of a group email to the dojang, the first time any of its emails
// goes out (the update only succeeds once, so parallel sends can't double it).
// The copy is the real email the first family got (names filled in), not the
// template with {guardian} / {student}.
async function sendBroadcastCopy(broadcastId: string, s: Record<string, any>, files: { filename: string; content: string; content_id?: string }[] = [], sample?: any) {
  const { data: b } = await supabase
    .from('email_broadcasts')
    .update({ copy_sent_at: new Date().toISOString() })
    .eq('id', broadcastId)
    .is('copy_sent_at', null)
    .select()
    .maybeSingle();
  if (!b) return;
  const when = new Date(b.created_at).toLocaleString('en-CA', { timeZone: 'America/Edmonton', year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const real = sample?.payload?.message ? String(sample.payload.message) : '';
  const to = sample?.recipient_email ? String(sample.recipient_email) : '';
  const many = b.recipient_count !== 1;
  const head = real
    ? `[Your copy — sent to ${b.audience || 'families'}, ${b.recipient_count} ${many ? 'families' : 'family'}, ${when}. ${many ? `Below is the email sent to ${to}; each family's copy has their own names.` : `Below is exactly what ${to} received.`}]\n\n`
    : `[Your copy — sent to ${b.audience || 'families'}, ${b.recipient_count} ${many ? 'families' : 'family'}, ${when} — each parent's copy has their own name in place of {guardian} / {student}.]\n\n`;
  try {
    const ids = files.filter((f: any) => f.content_id).map((f: any) => f.content_id);
    await sendEmail(s.email, `[Copy] ${b.subject}`, plainTextEmailHtml(head + (real || String(b.message || '')), s, ids), files.length ? { attachments: files } : {});
  } catch (e) {
    console.error('broadcast copy failed', e);
  }
}

async function processWelcome(record: any) {
  const { subject, html } = welcomeEmail(record.student_name, await loadSettings());
  await sendEmail(record.guardian_email, subject, html);
}

async function processOne(table: string, id: string) {
  const row = await claim(table, id);
  if (!row) return 'skipped';
  try {
    if (table === 'email_queue') await processEmailQueue(row);
    else await processWelcome(row);
    if (table === 'email_queue' && row.error) await supabase.from('email_queue').update({ error: null }).eq('id', id);
    return 'sent';
  } catch (err) {
    await release(table, id);
    if (table === 'email_queue') await supabase.from('email_queue').update({ error: String(err).slice(0, 500) }).eq('id', id);
    throw err;
  }
}

Deno.serve(async (req) => {
  attachmentCache.clear();
  let body: any = {};
  try {
    body = await req.json();
  } catch (_e) {
    /* empty body = send everything pending */
  }
  const results: Record<string, string> = {};
  const errors: string[] = [];
  const jobs: [string, string][] = [];
  if (body?.record?.id && (body.table === 'email_queue' || body.table === 'welcome_queue')) {
    jobs.push([body.table, body.record.id]);
  } else if (!body?.table) {
    for (const table of ['email_queue', 'welcome_queue']) {
      let q = supabase.from(table).select('id').eq('sent', false);
      if (table === 'email_queue') q = q.order('created_at');
      const { data } = await q.limit(50);
      (data || []).forEach((r: any) => jobs.push([table, r.id]));
    }
  }
  for (const [table, id] of jobs) {
    try {
      results[id] = await processOne(table, id);
    } catch (err) {
      console.error(table, id, err);
      errors.push(`${table} ${id}: ${err}`);
    }
  }
  return new Response(JSON.stringify({ results, errors }), { status: errors.length ? 500 : 200, headers: { 'Content-Type': 'application/json' } });
});
