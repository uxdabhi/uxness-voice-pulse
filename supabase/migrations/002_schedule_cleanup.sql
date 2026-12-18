-- UXness Voice Pulse: schedule the daily cleanup (Milestone 4)
-- Run in Supabase SQL Editor AFTER the "cleanup" function is deployed
-- and the CLEANUP_SECRET secret has been added.
--
-- Before you run it: replace PASTE-YOUR-CLEANUP-SECRET with the same value
-- you saved as CLEANUP_SECRET. Do not commit this file to GitHub with the
-- real secret in it.

create extension if not exists pg_net;

select cron.schedule(
  'delete-expired-voice-notes',
  '30 3 * * *',   -- every day at 03:30 UTC
  $$
  select net.http_post(
    url     := 'https://rqxefjmstigluadhpqzn.supabase.co/functions/v1/cleanup',
    headers := jsonb_build_object(
                 'Content-Type', 'application/json',
                 'x-cleanup-secret', 'PASTE-YOUR-CLEANUP-SECRET'
               ),
    body    := '{}'::jsonb
  );
  $$
);
