-- Trial follow-up clean-up.
-- 1. When an inquiry becomes Enrolled (registration done), its open trials
--    become Converted, so the child leaves the "not joined yet" follow-up.
-- 2. Booking a new trial for an inquiry marked Not Enrolled (e.g. a no-show
--    who rebooks) opens it again as Trial Booked.

create or replace function leads_close_trials() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'Enrolled' and old.status is distinct from 'Enrolled' then
    update tryouts set status = 'Converted'
    where lead_id = new.id and status in ('Scheduled', 'Attended', 'No-show');
  end if;
  return new;
end $$;
drop trigger if exists leads_close_trials on leads;
create trigger leads_close_trials after update of status on leads for each row execute function leads_close_trials();

create or replace function tryouts_reopen_lead() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.lead_id is not null then
    update leads set status = 'Consultation Scheduled' where id = new.lead_id and status = 'Not Enrolled';
  end if;
  return new;
end $$;
drop trigger if exists tryouts_reopen_lead on tryouts;
create trigger tryouts_reopen_lead after insert on tryouts for each row execute function tryouts_reopen_lead();

-- Families already enrolled: close their old trials now.
update tryouts t set status = 'Converted'
from leads l
where l.id = t.lead_id and l.status = 'Enrolled' and t.status in ('Scheduled', 'Attended', 'No-show');
