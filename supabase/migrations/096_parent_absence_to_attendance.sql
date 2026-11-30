-- Parent absence notices (parent portal → "My child will be absent") now go
-- straight into Attendance: each class the student misses that day is marked
-- Excused (with the parent's note), and a make-up is created the same way the
-- Attendance screen does it (30 days from the absence, or the end of the paid
-- period if the next cycle is unpaid). No make-up for Comp Team (unlimited),
-- while on a break (hold), or for a class cancelled/closed that day.
-- Home shows the notices in their own card instead of an auto To-do.
-- (parent_absence no longer adds a dashboard_notes To-do.)

alter table absence_notices add column if not exists applied_at timestamptz;
alter table absence_notices add column if not exists applied_classes text[];
alter table absence_notices add column if not exists makeups_created int not null default 0;

-- First billing date strictly after p_date (same as nextDueDate() in billingDates.js).
create or replace function student_next_billing_date(p_student uuid, p_date date) returns date
language plpgsql stable security definer set search_path = public as $$
declare
  s students;
  anchor date;
  step int;
  k int;
begin
  select * into s from students where id = p_student;
  anchor := coalesce(s.billing_start_date, s.enroll_date);
  if anchor is null then return p_date + 30; end if;
  step := case when s.plan = '3 Months' then 3 else 1 end;
  k := floor(((extract(year from p_date) - extract(year from anchor)) * 12 + (extract(month from p_date) - extract(month from anchor))) / step)::int + 1;
  while (anchor + make_interval(months => k * step))::date > p_date loop k := k - 1; end loop;
  return (anchor + make_interval(months => (k + 1) * step))::date;
end $$;
revoke all on function student_next_billing_date(uuid, date) from public, anon;

-- Record one notice in Attendance (safe to run again).
create or replace function apply_absence_notice(p_notice uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  n absence_notices;
  s students;
  mine text[];
  dow int;
  cls text;
  done text[] := '{}';
  mk int := 0;
  unlimited boolean;
  on_hold boolean;
  nxt date;
  pay payments;
  note_txt text;
begin
  select * into n from absence_notices where id = p_notice;
  if not found then return null; end if;
  select * into s from students where id = n.student_id;
  if not found then return null; end if;

  mine := array(select btrim(x) from unnest(string_to_array(coalesce(s.class_name, ''), ',')) x where btrim(x) <> '');
  dow := extract(dow from n.absence_date)::int;
  unlimited := 'Comp Team' = any (mine);
  on_hold := s.hold_from is not null and s.hold_from <= n.absence_date and (s.hold_until is null or s.hold_until >= n.absence_date);
  note_txt := 'Parent notice' || coalesce(': ' || nullif(btrim(coalesce(n.note, '')), ''), '');

  for cls in
    select distinct cs.class_name from class_schedule cs
    where cs.active and cs.weekday = dow
      and (case when n.class_name is not null then cs.class_name = n.class_name else cs.class_name = any (mine) end)
      and (s.class_days is null or cardinality(s.class_days) = 0 or n.class_name is not null or (dow || ':' || cs.class_name) = any (s.class_days))
      and not exists (select 1 from class_cancellations c where c.date = n.absence_date and (c.class_name is null or c.class_name = cs.class_name))
  loop
    -- Excused, unless staff already recorded something other than a plain absence.
    insert into attendance (student_id, date, class_name, status, note)
    values (s.id, n.absence_date, cls, 'excused', left(note_txt, 500))
    on conflict (student_id, date, class_name) do update
      set status = 'excused', auto = false, note = coalesce(attendance.note || ' · ', '') || excluded.note
      where attendance.status = 'absent';
    if exists (select 1 from attendance a where a.student_id = s.id and a.date = n.absence_date and a.class_name = cls and a.status = 'excused') then
      done := done || cls;
      if not unlimited and not on_hold and cls <> 'Comp Team'
         and not exists (select 1 from makeup_records m where m.student_id = s.id and m.absence_date = n.absence_date and m.class_name = cls) then
        nxt := student_next_billing_date(s.id, n.absence_date);
        select * into pay from payments p where p.student_id = s.id and p.cycle_start = nxt;
        insert into makeup_records (student_id, absence_date, class_name, next_billing_date, paid_period_end, tentative_expiration, expiration_date, conditional, status)
        values (s.id, n.absence_date, cls, nxt, nxt - 1, n.absence_date + 30,
                case when pay.id is not null and not pay.paid then nxt - 1 else n.absence_date + 30 end,
                pay.id is null, 'pending');
        mk := mk + 1;
      end if;
    end if;
  end loop;

  update absence_notices set applied_at = now(), applied_classes = done, makeups_created = makeups_created + mk where id = n.id;
  return jsonb_build_object('classes', done, 'makeups', mk);
end $$;
revoke all on function apply_absence_notice(uuid) from public, anon, authenticated;

-- Parent sends a notice: record it and put it in Attendance right away.
-- class_name empty = every class the student has that day.
create or replace function parent_absence(p_student uuid, p_date date, p_class text default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  fam uuid := my_customer_id();
  today date := (now() at time zone 'America/Edmonton')::date;
  sname text;
  nid uuid;
begin
  if fam is null or p_student not in (select my_student_ids()) then raise exception 'Not allowed.'; end if;
  if p_date is null or p_date < today - 1 or p_date > today + 90 then raise exception 'Pick a date between yesterday and the next 90 days.'; end if;
  if (select count(*) from absence_notices where customer_id = fam and created_at > now() - interval '1 day') >= 20 then
    raise exception 'Too many notices today — please email the dojang.';
  end if;
  select name into sname from students where id = p_student;
  insert into absence_notices (student_id, customer_id, absence_date, class_name, note)
  values (p_student, fam, p_date, nullif(btrim(coalesce(p_class, '')), ''), left(nullif(btrim(coalesce(p_note, '')), ''), 500))
  returning id into nid;
  perform apply_absence_notice(nid);
  return jsonb_build_object('id', nid, 'student', sname, 'family', (select name from customers where id = fam),
                            'dojang_email', (select email from invoice_settings where id = 1));
end $$;

-- Notices already sent: put them in Attendance too. (Their old auto To-dos
-- stay in the table; Home hides 'absence:' To-dos since it has its own card.)
select apply_absence_notice(id) from absence_notices where applied_at is null and absence_date >= (now() at time zone 'America/Edmonton')::date - 1;
