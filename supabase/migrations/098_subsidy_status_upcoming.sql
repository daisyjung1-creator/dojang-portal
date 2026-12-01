-- Mirror status 'upcoming': an approved grant that starts later (097).
alter table students drop constraint if exists students_subsidy_status_check;
alter table students add constraint students_subsidy_status_check check (subsidy_status is null or subsidy_status in ('pending', 'approved', 'denied', 'upcoming'));
