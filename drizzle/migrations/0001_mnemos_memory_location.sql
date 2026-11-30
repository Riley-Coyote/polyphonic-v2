ALTER TABLE public.memory_settings ADD COLUMN IF NOT EXISTS memory_location text NOT NULL DEFAULT 'cloud';
ALTER TABLE public.memory_settings ADD CONSTRAINT memory_settings_memory_location_check CHECK (memory_location IN ('cloud','mac'));

CREATE TABLE public.mnemos_connector_tokens (
  user_id uuid PRIMARY KEY,
  access_token text NOT NULL,
  refresh_token text,
  expires_at timestamptz,
  client_id text,
  scope text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.mnemos_connector_tokens TO service_role;
REVOKE ALL ON public.mnemos_connector_tokens FROM anon, authenticated;
ALTER TABLE public.mnemos_connector_tokens ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.mnemos_mac_pairings (
  user_id uuid PRIMARY KEY,
  status text NOT NULL DEFAULT 'not_paired' CHECK (status IN ('not_paired','connected','offline')),
  device_name text,
  paired_at timestamptz,
  last_seen_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.mnemos_mac_pairings TO authenticated;
GRANT ALL ON public.mnemos_mac_pairings TO service_role;
REVOKE INSERT, UPDATE, DELETE ON public.mnemos_mac_pairings FROM authenticated;
ALTER TABLE public.mnemos_mac_pairings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users read own mac pairing" ON public.mnemos_mac_pairings FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);