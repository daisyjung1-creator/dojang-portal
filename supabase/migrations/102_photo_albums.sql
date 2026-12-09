-- 102: Photo albums in the parent portal.
-- The admin makes an album (optionally tied to an event), uploads photos (the
-- browser shrinks each one to ~1600px + a small thumbnail before upload), and
-- publishes it. Logged-in parents can view and download published albums.
-- Each album is kept 30 days (from publishing; drafts 30 days from creation),
-- then a daily job deletes its files and rows (edge function photo-cleanup).

create table if not exists photo_albums (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  album_date date not null default (now() at time zone 'America/Edmonton')::date,
  event_id uuid references events(id) on delete set null,
  note text,
  published boolean not null default false,
  published_at timestamptz,
  expires_on date not null default ((now() at time zone 'America/Edmonton')::date + 30),
  created_at timestamptz not null default now()
);

create table if not exists photos (
  id uuid primary key default gen_random_uuid(),
  album_id uuid not null references photo_albums(id) on delete cascade,
  path text not null unique,
  thumb_path text not null unique,
  file_name text,
  width int,
  height int,
  bytes int not null default 0,
  thumb_bytes int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists photos_album_idx on photos (album_id, created_at);

-- Can a parent see this album right now?
create or replace function photo_album_open(p_album uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from photo_albums a
    where a.id = p_album and a.published
      and a.expires_on >= (now() at time zone 'America/Edmonton')::date
  ) and my_customer_id() is not null;
$$;

alter table photo_albums enable row level security;
alter table photos enable row level security;

drop policy if exists "photo_albums admin" on photo_albums;
create policy "photo_albums admin" on photo_albums for all using (is_admin()) with check (is_admin());
drop policy if exists "photo_albums parent read" on photo_albums;
create policy "photo_albums parent read" on photo_albums for select using (photo_album_open(id));

drop policy if exists "photos admin" on photos;
create policy "photos admin" on photos for all using (is_admin()) with check (is_admin());
drop policy if exists "photos parent read" on photos;
create policy "photos parent read" on photos for select using (photo_album_open(album_id));

-- Private bucket: files are only reachable through short-lived signed links.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 5242880, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 5242880, allowed_mime_types = array['image/jpeg'];

drop policy if exists "photos bucket admin" on storage.objects;
create policy "photos bucket admin" on storage.objects for all to authenticated
  using (bucket_id = 'photos' and public.is_admin())
  with check (bucket_id = 'photos' and public.is_admin());

drop policy if exists "photos bucket parent read" on storage.objects;
create policy "photos bucket parent read" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and exists (
    select 1 from public.photos p where (p.path = name or p.thumb_path = name) and public.photo_album_open(p.album_id)
  ));

-- Daily cleanup of expired albums (files need the Storage API, so it's an edge function).
insert into app_secrets (name, value)
values ('photo_cleanup_key', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (name) do nothing;

select cron.unschedule('photo-cleanup') where exists (select 1 from cron.job where jobname = 'photo-cleanup');
-- 10:20 UTC = 3:20 / 4:20 am Edmonton.
select cron.schedule(
  'photo-cleanup',
  '20 10 * * *',
  $$select net.http_post(
      url := 'https://eihgzlbuldejcmqcomub.supabase.co/functions/v1/photo-cleanup',
      headers := '{"Content-Type":"application/json"}'::jsonb,
      body := jsonb_build_object('key', (select value from app_secrets where name = 'photo_cleanup_key')),
      timeout_milliseconds := 60000
    )$$
);
