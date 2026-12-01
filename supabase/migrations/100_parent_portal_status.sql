-- Parent portal logins per family for the admin: joined (has signed in at
-- least once) and last sign-in. auth.users isn't readable from the browser.
create or replace function parent_portal_status()
returns table (customer_id uuid, email text, joined boolean, last_sign_in_at timestamptz, invited_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.customer_id, u.email::text, u.last_sign_in_at is not null, u.last_sign_in_at, u.created_at
  from profiles p
  join auth.users u on u.id = p.id
  where p.role = 'parent' and p.customer_id is not null and is_admin();
$$;
revoke all on function parent_portal_status() from public, anon;
grant execute on function parent_portal_status() to authenticated;
