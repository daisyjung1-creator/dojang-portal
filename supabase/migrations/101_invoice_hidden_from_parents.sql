-- 101: "Hide from parent portal" on invoices.
-- A hidden invoice stays in the admin portal as usual, but parents can't see it
-- (or its lines) in the parent portal until it's un-hidden.

alter table invoices add column if not exists hidden_from_parents boolean not null default false;

-- Parents: own family's invoices only, and never hidden ones.
alter policy "invoices parent read" on invoices
  using (customer_id is not null and customer_id = my_customer_id() and not hidden_from_parents);

alter policy "invoice_lines parent read" on invoice_lines
  using (exists (select 1 from invoices i where i.id = invoice_id and i.customer_id is not null
                 and i.customer_id = my_customer_id() and not i.hidden_from_parents));

-- Expose the flag in invoice_summary (added at the end so the view can be replaced in place).
create or replace view invoice_summary with (security_invoker = true) as
select
  i.id, i.invoice_number, i.customer_id, i.customer_name, i.customer_email, i.customer_address,
  i.invoice_date, i.due_date, i.subtotal, i.gst_rate, i.gst_amount, i.total, i.notes, i.voided,
  i.is_opening_balance, i.emailed_at, i.created_at, i.updated_at,
  (coalesce(p.paid, 0) + coalesce(a.used, 0))::numeric(12,2) as amount_paid,
  greatest(i.total - coalesce(p.paid, 0) - coalesce(a.used, 0), 0)::numeric(12,2) as balance,
  coalesce(r.refunded, 0)::numeric(12,2) as amount_refunded,
  case
    when i.voided then 'Void'
    when coalesce(r.refunded, 0) > 0 and coalesce(r.refunded, 0) >= i.total - 0.005 then 'Refunded'
    when coalesce(r.refunded, 0) > 0 then 'Partially Refunded'
    when coalesce(p.paid, 0) + coalesce(a.used, 0) >= i.total then 'Paid'
    when coalesce(p.paid, 0) + coalesce(a.used, 0) > 0 then 'Partially Paid'
    else 'Not Paid'
  end as status,
  i.reminded_at,
  coalesce(a.used, 0)::numeric(12,2) as credit_used,
  i.hidden_from_parents
from invoices i
left join (select invoice_id, sum(amount - credit_amount) as paid from invoice_payments where invoice_id is not null group by invoice_id) p on p.invoice_id = i.id
left join (select invoice_id, sum(amount) as used from credit_applications group by invoice_id) a on a.invoice_id = i.id
left join (select invoice_id, sum(amount) as refunded from invoice_refunds where invoice_id is not null group by invoice_id) r on r.invoice_id = i.id;
