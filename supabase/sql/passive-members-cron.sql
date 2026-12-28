-- Run only on Supabase with Cron enabled, as a trusted database administrator.
-- 23:05 UTC on Dec 31 = Jan 1 00:05 in Europe/Berlin; daily retry throughout the year.
-- The same idempotent function is also called on the first authorised list request.
create extension if not exists pg_cron;
select cron.schedule('rfe-passive-annual-dues','5 23 * * *',
  'select public.rfe_passive_ensure_current_dues()');
