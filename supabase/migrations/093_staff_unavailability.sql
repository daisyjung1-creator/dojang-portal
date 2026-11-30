-- Staff "can't work" periods: an employee tells Master Daisy they can't come
-- on certain days for a stretch of time (e.g. Mondays Dec 1 – Jan 15, or every
-- day of a trip). The schedule warns and asks again before a shift lands there.
create table if not exists staff_clock_unavailability (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references staff_clock_employees(id) on delete cascade,
  start_date date not null,
  end_date date not null,
  days smallint[] not null default '{}', -- 0=Sun … 6=Sat; empty = every day
  note text,
  created_at timestamptz default now(),
  check (end_date >= start_date)
);
create index if not exists staff_clock_unavailability_range on staff_clock_unavailability (start_date, end_date);

alter table staff_clock_unavailability enable row level security;
drop policy if exists "clock users" on staff_clock_unavailability;
create policy "clock users" on staff_clock_unavailability for all using (is_clock_user()) with check (is_clock_user());
