-- "Can't work" days are for Master Daisy only: admin login only, not the staff iPad login.
drop policy if exists "clock users" on staff_clock_unavailability;
drop policy if exists "admin only" on staff_clock_unavailability;
create policy "admin only" on staff_clock_unavailability for all using (is_admin()) with check (is_admin());
