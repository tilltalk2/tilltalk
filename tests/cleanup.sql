-- Removes the test stores and logins made while testing (mobiles 99999000xx).
-- Run in Supabase: SQL Editor -> New query -> paste -> Run.
delete from public.stores where phone like '99999000%';
delete from auth.users where email like '%+99999000%@%';
