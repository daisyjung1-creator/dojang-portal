-- Payroll: CRA remittances paid (source deductions: CPP, EI, income tax).
-- One row per month of pay dates; amounts owed are worked out from payslips.
create table if not exists cra_remittances (
  month date primary key,                -- first day of the month pays are dated in
  paid_on date not null,
  amount numeric(10,2) not null,
  note text,
  created_at timestamptz not null default now()
);

alter table cra_remittances enable row level security;
drop policy if exists "cra_remittances admin" on cra_remittances;
create policy "cra_remittances admin" on cra_remittances for all using (is_admin()) with check (is_admin());
