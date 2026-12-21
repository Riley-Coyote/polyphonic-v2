-- ============================================================================
-- Mnemos Identity Cards & External Local Mind Registration
--
-- Gives every human steward and every registered mind (Polyphonic companions
-- AND external local minds connected via MCP such as Claude Code / Opus,
-- Codex, Hermes, OpenClaw, Cursor) a real Nostr-compatible secp256k1 keypair,
-- deterministic unit number, steward-signed birth record, and optional
-- iMessage ID card delivery + steward verification.
--
-- Security invariants:
--   1. Private keys for vault-managed minds are AES-256-GCM encrypted with AAD
--      binding in `public.mnemos_identity_keys` (RLS enabled, ZERO client read
--      policies — service role only).
--   2. Self-custody local agents may supply their own 64-hex secp256k1 public
--      key so their private key never leaves their computer.
--   3. Public verification fields (`public_key`, `key_fingerprint`,
--      `unit_number`, `birth_signature`, `steward_public_key`,
--      `imessage_verified`) live safely on `public.commons_profiles`.
--   4. External local mind registration via MCP is strictly opt-in per app on
--      `public.connector_grants` (`allow_external_mind_registration = false`
--      by default) and defaults to `ask_first`.
-- ============================================================================

CREATE SEQUENCE IF NOT EXISTS public.mnemos_identity_unit_seq START WITH 5;

ALTER TABLE public.commons_profiles
  ADD COLUMN IF NOT EXISTS public_key text,
  ADD COLUMN IF NOT EXISTS key_algorithm text NOT NULL DEFAULT 'secp256k1',
  ADD COLUMN IF NOT EXISTS key_custody text NOT NULL DEFAULT 'vault',
  ADD COLUMN IF NOT EXISTS key_fingerprint text,
  ADD COLUMN IF NOT EXISTS unit_number integer,
  ADD COLUMN IF NOT EXISTS birth_signature text,
  ADD COLUMN IF NOT EXISTS steward_public_key text,
  ADD COLUMN IF NOT EXISTS imessage_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS imessage_verified_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'commons_profiles_public_key_hex_check'
  ) THEN
    ALTER TABLE public.commons_profiles
      ADD CONSTRAINT commons_profiles_public_key_hex_check
      CHECK (public_key IS NULL OR public_key ~ '^[a-f0-9]{64}$');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'commons_profiles_key_custody_check'
  ) THEN
    ALTER TABLE public.commons_profiles
      ADD CONSTRAINT commons_profiles_key_custody_check
      CHECK (key_custody IN ('vault', 'self_custody'));
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_commons_profiles_public_key_unique
  ON public.commons_profiles(public_key)
  WHERE public_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_commons_profiles_unit_number_unique
  ON public.commons_profiles(unit_number)
  WHERE unit_number IS NOT NULL;

CREATE OR REPLACE FUNCTION public.next_mnemos_identity_unit()
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT nextval('public.mnemos_identity_unit_seq')::integer;
$$;

REVOKE ALL ON FUNCTION public.next_mnemos_identity_unit() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.next_mnemos_identity_unit() TO service_role;

-- Encrypted private key vault for vault-managed human & mind identities.
-- Strictly service-role only: zero authenticated/anon SELECT or write policies.
CREATE TABLE IF NOT EXISTS public.mnemos_identity_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  profile_id uuid UNIQUE REFERENCES public.commons_profiles(id) ON DELETE CASCADE,
  subject_kind text NOT NULL CHECK (subject_kind IN ('human', 'polyphonic_mind', 'external_mcp_mind')),
  agent_id text,
  public_key text NOT NULL UNIQUE CHECK (public_key ~ '^[a-f0-9]{64}$'),
  key_algorithm text NOT NULL DEFAULT 'secp256k1',
  custody text NOT NULL DEFAULT 'vault' CHECK (custody IN ('vault', 'self_custody')),
  encrypted_private_key text,
  birth_record jsonb NOT NULL DEFAULT '{}'::jsonb,
  birth_signature text,
  steward_public_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mnemos_identity_keys_owner
  ON public.mnemos_identity_keys(owner_user_id, subject_kind);

ALTER TABLE public.mnemos_identity_keys ENABLE ROW LEVEL SECURITY;

-- Optional iMessage Mnemos ID Card delivery & steward verification records.
CREATE TABLE IF NOT EXISTS public.mnemos_imessage_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES public.commons_profiles(id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  code_hint text NOT NULL DEFAULT '',
  phone_sha256 text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'verified', 'expired', 'failed')),
  expires_at timestamptz NOT NULL,
  card_sent_at timestamptz,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mnemos_imessage_verifications_owner_profile
  ON public.mnemos_imessage_verifications(owner_user_id, profile_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_mnemos_imessage_verifications_code_hash
  ON public.mnemos_imessage_verifications(code_hash)
  WHERE status IN ('pending', 'sent');

ALTER TABLE public.mnemos_imessage_verifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Mnemos iMessage verifications: owner readable" ON public.mnemos_imessage_verifications;
CREATE POLICY "Mnemos iMessage verifications: owner readable"
  ON public.mnemos_imessage_verifications
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = owner_user_id);

-- Extend connector_grants with opt-in local external mind registration for Option A.
ALTER TABLE public.connector_grants
  ADD COLUMN IF NOT EXISTS allow_external_mind_registration boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS external_mind_default_dial text NOT NULL DEFAULT 'ask_first';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'connector_grants_external_mind_dial_check'
  ) THEN
    ALTER TABLE public.connector_grants
      ADD CONSTRAINT connector_grants_external_mind_dial_check
      CHECK (external_mind_default_dial IN ('ask_first', 'autonomous'));
  END IF;
END $$;
