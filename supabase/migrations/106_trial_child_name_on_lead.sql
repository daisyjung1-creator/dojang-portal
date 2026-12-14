-- A trial booked for a family that already has an inquiry adds the child to
-- that inquiry. The inquiry's name (leads.student_name, shown in Leads &
-- Trials) is now rebuilt from its children, so the child shows up there; an
-- unnamed child of the same age on the inquiry gets the name instead of a new
-- entry being added. A blank email or phone no longer counts as a match (a
-- new family with no email was being put on another family's inquiry).

create or replace function lead_kid_names(kids jsonb) returns text
language sql immutable as $$
  with n as (
    select k->>'name' as name, ord from jsonb_array_elements(coalesce(kids, '[]'::jsonb)) with ordinality as e(k, ord)
    where coalesce(trim(k->>'name'), '') <> ''
  ), c as (select count(*) as cnt from n)
  select case
    when (select cnt from c) = 0 then null
    when (select cnt from c) = 1 then (select name from n)
    else (select string_agg(name, ', ' order by ord) from n where ord < (select max(ord) from n))
         || ' & ' || (select name from n order by ord desc limit 1)
  end
$$;

create or replace function tryouts_link_lead() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  l_id uuid;
  kids jsonb;
  slot int;
begin
  if new.lead_id is null then
    select l.id into l_id from leads l
    where l.status not in ('Enrolled', 'Not Enrolled')
      -- Same family = same email or same phone. Blank ones never match.
      and ((nullif(trim(new.guardian_email), '') is not null and lower(trim(l.email)) = lower(trim(new.guardian_email)))
        or (length(regexp_replace(coalesce(new.guardian_phone, ''), '\D', '', 'g')) >= 7
            and regexp_replace(coalesce(l.phone, ''), '\D', '', 'g') = regexp_replace(new.guardian_phone, '\D', '', 'g')))
    order by l.created_at desc limit 1;
    if l_id is null then
      insert into leads (student_name, guardian_name, phone, email, source, inquiry_date, consult_date, status, notes, student_age, children)
      values (new.student_name, new.guardian_name, new.guardian_phone, new.guardian_email, 'Phone',
              (now() at time zone 'America/Edmonton')::date, new.date, 'Consultation Scheduled', 'Trial booked',
              new.student_age, jsonb_build_array(jsonb_build_object('name', new.student_name, 'age', new.student_age)))
      returning id into l_id;
    elsif coalesce(trim(new.student_name), '') <> '' then
      -- Add the child to that inquiry if they're not on it yet.
      select coalesce(children, case when student_name is null and student_age is null then '[]'::jsonb
                                     else jsonb_build_array(jsonb_build_object('name', student_name, 'age', student_age)) end)
        into kids from leads where id = l_id;
      if not exists (select 1 from jsonb_array_elements(kids) k where lower(trim(k->>'name')) = lower(trim(new.student_name))) then
        -- An unnamed child of the same age on the inquiry is this child.
        select ord - 1 into slot from jsonb_array_elements(kids) with ordinality as e(k, ord)
        where coalesce(trim(k->>'name'), '') = '' and new.student_age is not null and (k->>'age')::numeric = new.student_age
        order by ord limit 1;
        if slot is not null then
          kids := jsonb_set(kids, array[slot::text, 'name'], to_jsonb(new.student_name));
        else
          kids := kids || jsonb_build_array(jsonb_build_object('name', new.student_name, 'age', new.student_age));
        end if;
      end if;
      update leads set children = kids, student_name = coalesce(lead_kid_names(kids), student_name) where id = l_id;
    end if;
    new.lead_id := l_id;
  end if;
  update leads set status = 'Consultation Scheduled', consult_date = coalesce(least(consult_date, new.date), new.date)
  where id = new.lead_id and status = 'New Inquiry';
  return new;
end $$;

-- Inquiries whose children have names but no inquiry name yet.
update leads set student_name = lead_kid_names(children)
where coalesce(trim(student_name), '') = '' and lead_kid_names(children) is not null;

-- Data fix: Myroslav (new inquiry Dec 14) had been put on Elias's Nov 7
-- inquiry because both had a blank email; he now has his own inquiry.
