-- HP settings the coach can change in the portal (e.g. the set Gap Analysis questions).
-- The public /analysis form reads the questions through public_hp_gap_questions(); nothing else is public.
-- Safe to run more than once.

create table if not exists hp_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

alter table hp_settings enable row level security;
drop policy if exists "hp_settings admin" on hp_settings;
create policy "hp_settings admin" on hp_settings for all using (is_admin()) with check (is_admin());

-- null = not set yet; the form then uses the built-in questions.
create or replace function public_hp_gap_questions() returns jsonb
language sql stable security definer set search_path = public as $$
  select value from hp_settings where key = 'gap_questions';
$$;

revoke all on function public_hp_gap_questions() from public;
grant execute on function public_hp_gap_questions() to anon, authenticated;
