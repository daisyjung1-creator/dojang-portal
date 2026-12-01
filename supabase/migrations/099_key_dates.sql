-- Key dates the dojang adds by hand for the parent portal's Calendar tab
-- (next to the belt test and published events), e.g. "Christmas party".
create table if not exists key_dates (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  title text not null,
  note text,
  created_at timestamptz not null default now()
);
alter table key_dates enable row level security;
drop policy if exists "key_dates staff" on key_dates;
create policy "key_dates staff" on key_dates for all using (is_portal_staff()) with check (is_portal_staff());
drop policy if exists "key_dates parent read" on key_dates;
create policy "key_dates parent read" on key_dates for select using (my_customer_id() is not null);
