-- ============================================================================
-- Lock mnemos_imessage_verifications to service_role only and scrub any stored
-- code_hint so logged-in owners cannot read code hashes or hints via PostgREST.
-- ============================================================================

DROP POLICY IF EXISTS "Mnemos iMessage verifications: owner readable" ON public.mnemos_imessage_verifications;

REVOKE ALL ON TABLE public.mnemos_imessage_verifications FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.mnemos_imessage_verifications TO service_role;

UPDATE public.mnemos_imessage_verifications
  SET code_hint = ''
  WHERE code_hint <> '';
