-- Subsidy grants by year. Each grant (KidSport 2026, KidSport 2027, a band's
-- funding, …) is its own row, kept forever — also for withdrawn students.
-- A grant runs from the day it is first applied for one year
-- (end = start + 1 year − 1 day) or until its total is used up, whichever
-- comes first.
--
-- The student's subsidy_* columns stay as they are and mirror the student's
-- CURRENT grant, so Billing, automatic tuition and invoices keep working
-- unchanged:
--   * grant changes (Subsidy tab)        → sync_student_subsidy() updates the student
--   * student form edits (Students tab)  → students trigger updates the current grant
--   * daily_housekeeping()               → moves each student on to their next grant
--     when the current one expires or is used up
-- Mirror status: 'approved' / 'pending' / 'denied' as before, and 'upcoming' for
-- an approved grant that starts later (nothing comes off invoices until then).

create table if not exists subsidy_grants (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references students(id) on delete cascade,
  name text not null default 'Subsidy',
  status text not null default 'approved' check (status in ('pending', 'approved', 'denied')),
  applied_on date,
  start_date date,
  end_date date,
  amount numeric(10, 2),
  total numeric(10, 2),
  stopped_on date,
  notes text,
  created_at timestamptz not null default now()
);
create index if not exists subsidy_grants_student on subsidy_grants (student_id, start_date);
alter table subsidy_grants enable row level security;
drop policy if exists "subsidy_grants admin" on subsidy_grants;
create policy "subsidy_grants admin" on subsidy_grants for all to authenticated using (is_admin()) with check (is_admin());

alter table students add column if not exists subsidy_grant_id uuid references subsidy_grants(id) on delete set null;

-- What a grant has given so far: subsidy lines on live invoices for billing dates inside the grant.
create or replace function subsidy_grant_used(p_grant uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(-sum(l.amount), 0)
  from subsidy_grants g
  join invoice_lines l on l.student_id = g.student_id and l.line_kind = 'subsidy'
  join invoices i on i.id = l.invoice_id and not coalesce(i.voided, false)
  where g.id = p_grant
    and (g.start_date is null or l.cycle_start >= g.start_date)
    and (g.end_date is null or l.cycle_start <= g.end_date);
$$;

-- Point the student at their current grant (or the next one waiting), and copy it onto the student.
create or replace function sync_student_subsidy(p_student uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  today date := (now() at time zone 'America/Edmonton')::date;
  g subsidy_grants;
  st text;
begin
  -- Current: approved, started, not past its end, not stopped, money left.
  select * into g from subsidy_grants x
   where x.student_id = p_student and x.status = 'approved' and x.stopped_on is null
     and coalesce(x.start_date, today) <= today and coalesce(x.end_date, 'infinity'::date) >= today
     and (x.total is null or subsidy_grant_used(x.id) < x.total - 0.004)
   order by x.start_date nulls first, x.created_at
   limit 1;
  if found then
    st := 'approved';
  else
    -- Next: waiting for approval, or approved but starting later.
    select * into g from subsidy_grants x
     where x.student_id = p_student and x.stopped_on is null
       and (x.status = 'pending' or (x.status = 'approved' and x.start_date > today))
     order by coalesce(x.start_date, '9999-12-31'::date), x.created_at
     limit 1;
    if found then st := case when g.status = 'pending' then 'pending' else 'upcoming' end; end if;
  end if;

  if g.id is not null then
    update students set
      subsidy = true, subsidy_grant_id = g.id, subsidy_name = g.name, subsidy_amount = g.amount,
      subsidy_total = g.total, subsidy_start_date = g.start_date, subsidy_end_date = g.end_date,
      subsidy_applied_on = g.applied_on, subsidy_status = st
    where id = p_student
      and (subsidy is distinct from true or subsidy_grant_id is distinct from g.id or subsidy_name is distinct from g.name
           or subsidy_amount is distinct from g.amount or subsidy_total is distinct from g.total
           or subsidy_start_date is distinct from g.start_date or subsidy_end_date is distinct from g.end_date
           or subsidy_applied_on is distinct from g.applied_on or subsidy_status is distinct from st);
  else
    -- No current or upcoming grant: not on a subsidy (the grants stay as history).
    update students set subsidy = false, subsidy_grant_id = null
     where id = p_student and (subsidy or subsidy_grant_id is not null)
       and exists (select 1 from subsidy_grants x where x.student_id = p_student);
  end if;
end $$;
revoke all on function sync_student_subsidy(uuid) from public, anon;

-- ── Existing subsidies become each student's first grant ──
insert into subsidy_grants (student_id, name, status, applied_on, start_date, end_date, amount, total, created_at)
select s.id,
       coalesce(nullif(btrim(s.subsidy_name), ''), 'Subsidy'),
       case when s.subsidy_status in ('pending', 'denied') then s.subsidy_status else 'approved' end,
       s.subsidy_applied_on,
       st.start_date,
       coalesce(s.subsidy_end_date, (st.start_date + interval '1 year' - interval '1 day')::date),
       s.subsidy_amount,
       s.subsidy_total,
       now()
from students s
cross join lateral (
  select coalesce(s.subsidy_start_date,
                  (select min(l.cycle_start) from invoice_lines l join invoices i on i.id = l.invoice_id
                    where l.student_id = s.id and l.line_kind = 'subsidy' and not coalesce(i.voided, false)),
                  s.subsidy_applied_on) as start_date
) st
where s.subsidy
  and not exists (select 1 from subsidy_grants g where g.student_id = s.id);

update students s set subsidy_grant_id = g.id
from subsidy_grants g
where g.student_id = s.id and s.subsidy and s.subsidy_grant_id is null;

-- ── Student form edits keep the current grant in step ──
create or replace function students_subsidy_to_grant() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  today date := (now() at time zone 'America/Edmonton')::date;
  gid uuid := new.subsidy_grant_id;
  st date;
begin
  if pg_trigger_depth() > 1 then return new; end if; -- our own sync writing the mirror
  if tg_op = 'UPDATE'
     and new.subsidy is not distinct from old.subsidy and new.subsidy_name is not distinct from old.subsidy_name
     and new.subsidy_amount is not distinct from old.subsidy_amount and new.subsidy_total is not distinct from old.subsidy_total
     and new.subsidy_start_date is not distinct from old.subsidy_start_date and new.subsidy_end_date is not distinct from old.subsidy_end_date
     and new.subsidy_applied_on is not distinct from old.subsidy_applied_on and new.subsidy_status is not distinct from old.subsidy_status then
    return new;
  end if;

  if new.subsidy then
    st := coalesce(new.subsidy_start_date, case when new.subsidy_status = 'pending' then null else today end);
    if gid is null then
      insert into subsidy_grants (student_id, name, status, applied_on, start_date, end_date, amount, total)
      values (new.id, coalesce(nullif(btrim(new.subsidy_name), ''), 'Subsidy'),
              case when new.subsidy_status in ('pending', 'denied') then new.subsidy_status else 'approved' end,
              new.subsidy_applied_on, st,
              coalesce(new.subsidy_end_date, (st + interval '1 year' - interval '1 day')::date),
              new.subsidy_amount, new.subsidy_total)
      returning id into gid;
    else
      update subsidy_grants set
        name = coalesce(nullif(btrim(new.subsidy_name), ''), 'Subsidy'),
        status = case when new.subsidy_status in ('pending', 'denied') then new.subsidy_status else 'approved' end,
        applied_on = new.subsidy_applied_on,
        start_date = coalesce(st, start_date),
        end_date = coalesce(new.subsidy_end_date, end_date, (coalesce(st, start_date) + interval '1 year' - interval '1 day')::date),
        amount = new.subsidy_amount,
        total = new.subsidy_total,
        stopped_on = null
      where id = gid;
    end if;
  elsif tg_op = 'UPDATE' and old.subsidy and gid is not null then
    -- Subsidy switched off on the student (e.g. "End subsidy"): the grant stops today.
    update subsidy_grants set stopped_on = coalesce(stopped_on, today) where id = gid;
  end if;
  perform sync_student_subsidy(new.id);
  return new;
end $$;

drop trigger if exists students_subsidy_to_grant on students;
create trigger students_subsidy_to_grant after insert or update on students
  for each row execute function students_subsidy_to_grant();

-- ── Grant changes (Subsidy tab) update the student ──
create or replace function subsidy_grants_sync() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform sync_student_subsidy(coalesce(new.student_id, old.student_id));
  return null;
end $$;
drop trigger if exists subsidy_grants_sync on subsidy_grants;
create trigger subsidy_grants_sync after insert or update or delete on subsidy_grants
  for each row execute function subsidy_grants_sync();

-- ── Daily: move students on to their next grant ──
create or replace function daily_housekeeping() returns void
language plpgsql security definer set search_path = public as $$
declare
  today date := (now() at time zone 'America/Edmonton')::date;
  sid uuid;
begin
  update makeup_records set status = 'expired'
   where status = 'pending' and expiration_date < today;
  update students set status = 'withdrawn', withdrawn_date = coalesce(withdrawn_date, billing_end_date + 1)
   where coalesce(status, 'active') <> 'withdrawn' and billing_end_date is not null and billing_end_date < today;
  for sid in select distinct student_id from subsidy_grants loop
    perform sync_student_subsidy(sid);
  end loop;
end $$;

-- Bring every student's mirror up to date now (e.g. a grant already used up).
select sync_student_subsidy(id) from students where id in (select student_id from subsidy_grants);
