-- HP athlete self-analysis forms (Poomsae player analysis, Sparring gap analysis, SWOT).
-- Athletes fill a shared public form at /analysis (no login). Each submission waits in
-- HP Plans → Analysis for the coach to review, link to an HP athlete and approve.
-- Only approved analyses show on the athlete's profile. Safe to run more than once.

create table if not exists hp_analyses (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid references hp_athletes(id) on delete set null,
  submitted_name text not null,
  kind text not null check (kind in ('poomsae_player', 'sparring_gap', 'swot')),
  discipline text not null check (discipline in ('poomsae', 'sparring')),
  opponent1 text,
  opponent2 text,
  data jsonb not null default '{}'::jsonb,
  status text not null default 'submitted' check (status in ('submitted', 'approved', 'rejected')),
  coach_note text,
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create index if not exists hp_analyses_status_idx on hp_analyses (status, submitted_at desc);
create index if not exists hp_analyses_athlete_idx on hp_analyses (athlete_id, submitted_at desc);

alter table hp_analyses enable row level security;
drop policy if exists "hp_analyses admin" on hp_analyses;
create policy "hp_analyses admin" on hp_analyses for all using (is_admin()) with check (is_admin());

-- The public form writes only through this function: it can add a submission, never read one.
create or replace function submit_hp_analysis(
  p_name text, p_kind text, p_discipline text, p_opponent1 text, p_opponent2 text, p_data jsonb
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  new_id uuid;
begin
  if coalesce(length(trim(p_name)), 0) < 2 or length(p_name) > 80 then
    raise exception 'Please enter your name.';
  end if;
  if p_kind not in ('poomsae_player', 'sparring_gap', 'swot') or p_discipline not in ('poomsae', 'sparring') then
    raise exception 'Unknown form.';
  end if;
  if p_kind = 'poomsae_player' and p_discipline <> 'poomsae' then raise exception 'Unknown form.'; end if;
  if p_kind = 'sparring_gap' and p_discipline <> 'sparring' then raise exception 'Unknown form.'; end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' or length(p_data::text) > 60000 then
    raise exception 'The form is too long.';
  end if;
  -- simple flood guard: at most 30 submissions in 10 minutes for the whole form
  if (select count(*) from hp_analyses where submitted_at > now() - interval '10 minutes') >= 30 then
    raise exception 'Too many submissions right now. Please try again later.';
  end if;
  insert into hp_analyses (submitted_name, kind, discipline, opponent1, opponent2, data)
  values (trim(p_name), p_kind, p_discipline,
          nullif(left(trim(coalesce(p_opponent1, '')), 80), ''),
          nullif(left(trim(coalesce(p_opponent2, '')), 80), ''),
          p_data)
  returning id into new_id;
  return new_id;
end;
$$;

revoke all on function submit_hp_analysis(text, text, text, text, text, jsonb) from public;
grant execute on function submit_hp_analysis(text, text, text, text, text, jsonb) to anon, authenticated;
