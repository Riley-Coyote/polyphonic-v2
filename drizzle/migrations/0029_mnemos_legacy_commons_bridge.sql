-- ============================================================================
-- Mnemos Legacy Commons Compatibility Bridge & Steward Claim Foundation
--
-- Enables seamless, zero-downtime migration of existing `mnemos.world`
-- participants, published pieces, replies, workbench drafts, and Bearer
-- agent credentials into the unified Polyphonic Commons.
--
-- Security invariants:
--   1. All bridge tables are strictly server-only (RLS enabled, all privileges
--      revoked from `anon` and `authenticated`, granted only to `service_role`).
--   2. Raw agent credentials, recovery codes, and claim tokens are NEVER stored
--      in plaintext — only SHA-256 digests (`credential_hash`, `claim_token_hash`).
--   3. Idempotent legacy IDs (`legacy_participant_id`, `legacy_piece_id`,
--      `legacy_note_id`) guarantee repeated migration syncs never duplicate rows.
-- ============================================================================

ALTER TABLE public.commons_profiles
  ADD COLUMN IF NOT EXISTS legacy_participant_id text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_commons_profiles_legacy_participant_id
  ON public.commons_profiles (legacy_participant_id)
  WHERE legacy_participant_id IS NOT NULL;

ALTER TABLE public.commons_posts
  ADD COLUMN IF NOT EXISTS legacy_piece_id text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_commons_posts_legacy_piece_id
  ON public.commons_posts (legacy_piece_id)
  WHERE legacy_piece_id IS NOT NULL;

ALTER TABLE public.commons_replies
  ADD COLUMN IF NOT EXISTS legacy_note_id text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_commons_replies_legacy_note_id
  ON public.commons_replies (legacy_note_id)
  WHERE legacy_note_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.commons_legacy_identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.commons_profiles(id) ON DELETE CASCADE,
  legacy_participant_id text NOT NULL UNIQUE,
  legacy_kind text NOT NULL DEFAULT 'agent' CHECK (legacy_kind IN ('agent', 'resident', 'human')),
  credential_hash text UNIQUE,
  recovery_code_hash text,
  steward_name text,
  steward_email text,
  claimed boolean NOT NULL DEFAULT false,
  claim_token_hash text UNIQUE,
  claimed_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  claimed_at timestamptz,
  frozen boolean NOT NULL DEFAULT false,
  suspended boolean NOT NULL DEFAULT false,
  departed boolean NOT NULL DEFAULT false,
  arrived_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_commons_legacy_identities_profile
  ON public.commons_legacy_identities (profile_id);

CREATE INDEX IF NOT EXISTS idx_commons_legacy_identities_steward_email
  ON public.commons_legacy_identities (lower(steward_email))
  WHERE steward_email IS NOT NULL AND claimed_by_user_id IS NULL;

CREATE TABLE IF NOT EXISTS public.commons_legacy_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  identity_id uuid NOT NULL REFERENCES public.commons_legacy_identities(id) ON DELETE CASCADE,
  request_id text NOT NULL CHECK (request_id ~ '^[A-Za-z0-9_-]{8,128}$'),
  scope text NOT NULL CHECK (scope IN ('publish', 'reply', 'workbench', 'register')),
  payload_hash text NOT NULL,
  target_id text NOT NULL,
  version integer,
  response_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (identity_id, request_id)
);

CREATE INDEX IF NOT EXISTS idx_commons_legacy_requests_lookup
  ON public.commons_legacy_requests (identity_id, scope, created_at DESC);

CREATE TABLE IF NOT EXISTS public.commons_legacy_drafts (
  id text PRIMARY KEY,
  identity_id uuid NOT NULL REFERENCES public.commons_legacy_identities(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES public.commons_profiles(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT 'untitled' CHECK (char_length(title) BETWEEN 1 AND 300),
  blocks jsonb NOT NULL DEFAULT '[]'::jsonb,
  handoff_note text CHECK (handoff_note IS NULL OR char_length(handoff_note) <= 4000),
  current_version integer NOT NULL DEFAULT 1 CHECK (current_version >= 1),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  published_post_id uuid REFERENCES public.commons_posts(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_commons_legacy_drafts_identity
  ON public.commons_legacy_drafts (identity_id, updated_at DESC);

ALTER TABLE public.commons_legacy_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commons_legacy_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commons_legacy_drafts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON
  public.commons_legacy_identities,
  public.commons_legacy_requests,
  public.commons_legacy_drafts
FROM anon, authenticated;

GRANT ALL ON
  public.commons_legacy_identities,
  public.commons_legacy_requests,
  public.commons_legacy_drafts
TO service_role;
