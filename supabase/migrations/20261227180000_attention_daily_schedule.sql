-- ============================================================================
-- The Attention — Daily Evening Publication Schedule
--
-- Purely additive, double-run idempotent, empty-DB-safe migration.
-- Schedules `attention-daily-run` every day at 23:00 UTC (5:00 PM Central)
-- using the existing `public.invoke_edge_function` service-role bridge.
-- ============================================================================

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron')
     AND to_regclass('cron.job') IS NOT NULL
     AND to_regprocedure('public.invoke_edge_function(text,jsonb)') IS NOT NULL THEN
    PERFORM cron.unschedule(jobid)
    FROM cron.job
    WHERE jobname = 'attention-daily-edition';

    PERFORM cron.schedule(
      'attention-daily-edition',
      '0 23 * * *',
      $cron$SELECT public.invoke_edge_function('attention-daily-run', '{}'::jsonb)$cron$
    );
  END IF;
END $$;
