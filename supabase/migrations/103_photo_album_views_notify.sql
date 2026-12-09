-- 103: Photo albums — email parents when published, remind 3 days before the
-- album is deleted (only families who haven't downloaded yet), and track which
-- families opened / downloaded each album.

alter table photo_albums add column if not exists announced_at timestamptz;
alter table photo_albums add column if not exists remind boolean not null default true;
alter table photo_albums add column if not exists reminded_at timestamptz;

create table if not exists photo_album_views (
  album_id uuid not null references photo_albums(id) on delete cascade,
  customer_id uuid not null references customers(id) on delete cascade,
  first_viewed_at timestamptz not null default now(),
  last_viewed_at timestamptz not null default now(),
  downloaded_at timestamptz,
  primary key (album_id, customer_id)
);
alter table photo_album_views enable row level security;
drop policy if exists "photo_album_views admin" on photo_album_views;
create policy "photo_album_views admin" on photo_album_views for all using (is_admin()) with check (is_admin());

-- Parent opened (or downloaded from) an album. Admin previews don't count.
create or replace function photo_album_seen(p_album uuid, p_download boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare fam uuid := my_customer_id();
begin
  if fam is null or not photo_album_open(p_album) then return; end if;
  insert into photo_album_views (album_id, customer_id, downloaded_at)
  values (p_album, fam, case when p_download then now() end)
  on conflict (album_id, customer_id) do update
    set last_viewed_at = now(),
        downloaded_at = coalesce(photo_album_views.downloaded_at, excluded.downloaded_at);
end $$;
revoke all on function photo_album_seen(uuid, boolean) from public, anon;
grant execute on function photo_album_seen(uuid, boolean) to authenticated;


-- Albums for chosen families only ("Only families I pick").
alter table photo_albums add column if not exists audience text not null default 'all' check (audience in ('all', 'selected'));
create table if not exists photo_album_families (
  album_id uuid not null references photo_albums(id) on delete cascade,
  customer_id uuid not null references customers(id) on delete cascade,
  primary key (album_id, customer_id)
);
alter table photo_album_families enable row level security;
drop policy if exists "photo_album_families admin" on photo_album_families;
create policy "photo_album_families admin" on photo_album_families for all using (is_admin()) with check (is_admin());

-- Can this parent see the album right now? (published, not past its date, and
-- either for everyone or this family was picked)
create or replace function photo_album_open(p_album uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select my_customer_id() is not null and exists (
    select 1 from photo_albums a
    where a.id = p_album and a.published
      and a.expires_on >= (now() at time zone 'America/Edmonton')::date
      and (a.audience = 'all' or exists (select 1 from photo_album_families f where f.album_id = a.id and f.customer_id = my_customer_id()))
  );
$$;

-- Portal families with their children's names (for searching when picking families).
drop function if exists photo_portal_families();
create or replace function photo_portal_families()
returns table (customer_id uuid, name text, email text, kids text)
language sql stable security definer set search_path = public as $$
  select c.id, c.name, c.email,
         (select string_agg(s.name, ', ' order by s.name) from students s where s.customer_id = c.id and coalesce(s.status, 'active') <> 'withdrawn')
  from customers c
  where is_admin() and exists (select 1 from profiles p where p.customer_id = c.id and p.role = 'parent')
$$;
