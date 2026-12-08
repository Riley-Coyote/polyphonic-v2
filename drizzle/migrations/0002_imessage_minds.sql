CREATE TABLE public.imessage_minds (
  agent_id TEXT PRIMARY KEY,
  person_id TEXT,
  display_name TEXT NOT NULL DEFAULT 'Polyphonic',
  person_name TEXT,
  glyph_seed TEXT NOT NULL,
  phone_sha256 TEXT NOT NULL UNIQUE,
  supabase_user_id UUID,
  storage_bucket TEXT NOT NULL DEFAULT 'mnemos-minds',
  storage_object_path TEXT,
  encrypted BOOLEAN NOT NULL DEFAULT true,
  backup_sha256 TEXT,
  backup_size_bytes BIGINT,
  mnemos_version TEXT,
  mnemos_schema_version INTEGER,
  memory_count INTEGER,
  last_backup_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT ON public.imessage_minds TO authenticated;
GRANT ALL ON public.imessage_minds TO service_role;
ALTER TABLE public.imessage_minds ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users read own imessage mind" ON public.imessage_minds
  FOR SELECT TO authenticated USING ((select auth.uid()) = supabase_user_id);