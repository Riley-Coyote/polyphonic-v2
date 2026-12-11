REVOKE EXECUTE ON FUNCTION public.mnemos_cohort() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.mnemos_run_digest_build_cohort() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mnemos_cohort() TO service_role;
GRANT EXECUTE ON FUNCTION public.mnemos_run_digest_build_cohort() TO service_role;