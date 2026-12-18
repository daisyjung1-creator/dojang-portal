-- Two groups on the HP Plans athlete list: HP athletes, and National athletes who aren't in HP
-- (black belts going to Nationals). A YTP is optional: copy a teammate's, start blank, or none.
-- Replaces 109's add_hp_athlete with tier + plan-choice arguments. Safe to run more than once.

alter table hp_athletes add column if not exists tier text not null default 'hp';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'hp_athletes_tier_check') then
    alter table hp_athletes add constraint hp_athletes_tier_check check (tier in ('hp', 'national'));
  end if;
end $$;

drop function if exists add_hp_athlete(uuid, text, text, text, uuid, boolean);

create or replace function add_hp_athlete(
  p_student_id uuid, p_name text, p_category text, p_level text,
  p_tier text, p_plan_mode text, p_copy_from_plan uuid default null, p_copy_marks boolean default false
) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_athlete uuid;
  v_season ytp_seasons%rowtype;
  v_plan uuid;
  r record;
  v_row uuid;
begin
  if not is_admin() then raise exception 'Not allowed.'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter a name.'; end if;
  if p_tier not in ('hp', 'national') then raise exception 'Unknown group.'; end if;
  if p_plan_mode not in ('copy', 'blank', 'none') then raise exception 'Unknown plan choice.'; end if;

  select id into v_athlete from hp_athletes where student_id = p_student_id and p_student_id is not null;
  if v_athlete is not null then
    if (select active from hp_athletes where id = v_athlete) then
      raise exception 'This student is already on the list.';
    end if;
    update hp_athletes set active = true, tier = p_tier, display_name = trim(p_name),
      category = nullif(trim(p_category), ''), level = nullif(trim(p_level), '')
    where id = v_athlete;
  else
    insert into hp_athletes (student_id, tier, display_name, category, level)
    values (p_student_id, p_tier, trim(p_name), nullif(trim(p_category), ''), nullif(trim(p_level), ''))
    returning id into v_athlete;
  end if;

  update hp_athletes
  set weight_limit = (regexp_match(category, '-\s*(\d+(?:\.\d+)?)\s*kg', 'i'))[1]::numeric
  where id = v_athlete and category ~* '-\s*\d+(\.\d+)?\s*kg';

  if p_plan_mode = 'none' then return v_athlete; end if;
  select * into v_season from ytp_seasons order by start_date desc limit 1;
  if v_season.id is null then return v_athlete; end if;
  if exists (select 1 from ytp_plans where athlete_id = v_athlete and season_id = v_season.id) then
    return v_athlete; -- re-activated athlete keeps the plan they had
  end if;

  insert into ytp_plans (athlete_id, season_id) values (v_athlete, v_season.id) returning id into v_plan;

  if p_plan_mode = 'copy' and p_copy_from_plan is not null then
    insert into ytp_weeks (plan_id, week_no, week_start, phase, volume_pct, intensity_pct, physical_pct,
                           technique_pct, tactical_pct, mental_pct, hours_planned, note)
    select v_plan, week_no, week_start, phase, volume_pct, intensity_pct, physical_pct,
           technique_pct, tactical_pct, mental_pct, hours_planned, note
    from ytp_weeks where plan_id = p_copy_from_plan;

    insert into ytp_events (plan_id, week_no, name, kind, priority, tentative)
    select v_plan, week_no, name, kind, priority, tentative from ytp_events where plan_id = p_copy_from_plan;

    for r in select * from ytp_rows where plan_id = p_copy_from_plan order by sort loop
      insert into ytp_rows (plan_id, area, name, sort) values (v_plan, r.area, r.name, r.sort) returning id into v_row;
      if p_copy_marks then
        insert into ytp_cells (row_id, week_no, code) select v_row, week_no, code from ytp_cells where row_id = r.id;
      end if;
    end loop;
  end if;

  -- blank plan (or a source plan with missing weeks): fill every week of the season
  insert into ytp_weeks (plan_id, week_no, week_start)
  select v_plan, n, v_season.start_date + (n - 1) * 7
  from generate_series(1, v_season.weeks) n
  on conflict (plan_id, week_no) do nothing;

  return v_athlete;
end;
$$;

revoke all on function add_hp_athlete(uuid, text, text, text, text, text, uuid, boolean) from public, anon;
grant execute on function add_hp_athlete(uuid, text, text, text, text, text, uuid, boolean) to authenticated;
