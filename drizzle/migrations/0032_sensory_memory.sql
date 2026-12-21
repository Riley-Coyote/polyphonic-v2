-- Wave 1 (Team B): Visual & Audio Sensory Memory
--
-- Strict invariants:
-- 1. Purely additive tables (`public.sensory_memories`, `public.engram_sensory_links`).
--    Zero column changes to existing PORTABLE_TABLES.
-- 2. Private storage paths are never served publicly; authenticated users receive
--    short-lived signed URLs via `sensory-memory-manage` after ownership verification.
-- 3. RLS grants owner SELECT and DELETE only; all writes happen through service_role
--    Edge Functions (`sensory-memory-ingest`, `sensory-memory-manage`).
-- 4. `public.match_sensory_memories_vector` uses `SECURITY DEFINER` with
--    `SET search_path = public, extensions, pg_temp` (allowing pgvector's `<=>`
--    operator in Supabase's `extensions` schema while locking `pg_temp` last)
--    and same-file REVOKE EXECUTE from PUBLIC, anon, authenticated.

CREATE EXTENSION IF NOT EXISTS vector;

-- 1. Durable multimodal sensory memories
CREATE TABLE IF NOT EXISTS public.sensory_memories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  agent_id text NOT NULL,
  modality text NOT NULL CHECK (modality IN ('image', 'sketch', 'voice_note', 'audio_clip', 'video_clip')),
  attachment_id uuid REFERENCES public.chat_attachments(id) ON DELETE SET NULL,
  storage_bucket text NOT NULL,
  storage_path text NOT NULL,
  thumbnail_path text,
  mime_type text NOT NULL,
  byte_size bigint,
  width int,
  height int,
  duration_seconds real,
  sha256 text,
  perceptual_summary text NOT NULL DEFAULT '',
  transcript text,
  sensory_tags text[] NOT NULL DEFAULT '{}',
  emotional_tone text,
  source_kind text NOT NULL DEFAULT 'chat_attachment'
    CHECK (source_kind IN ('chat_attachment', 'sketchbook', 'mind_mail', 'messaging_bridge', 'quick_capture', 'figma', 'vault', 'manual')),
  source_thread_id uuid,
  source_message_id uuid,
  source_ref text,
  untrusted_origin boolean NOT NULL DEFAULT false,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  embedding vector(1536),
  embedding_model text,
  strength real NOT NULL DEFAULT 0.7,
  accessibility real NOT NULL DEFAULT 1.0,
  last_accessed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS sensory_memories_embedding_cosine_idx
  ON public.sensory_memories USING ivfflat (embedding vector_cosine_ops) WITH (lists = 50);

CREATE INDEX IF NOT EXISTS sensory_memories_user_agent_modality_idx
  ON public.sensory_memories (user_id, agent_id, modality, created_at DESC);

CREATE INDEX IF NOT EXISTS sensory_memories_user_agent_created_idx
  ON public.sensory_memories (user_id, agent_id, created_at DESC);

CREATE INDEX IF NOT EXISTS sensory_memories_attachment_idx
  ON public.sensory_memories (attachment_id)
  WHERE attachment_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS sensory_memories_storage_lookup_idx
  ON public.sensory_memories (user_id, agent_id, storage_bucket, storage_path);

CREATE INDEX IF NOT EXISTS sensory_memories_tags_idx
  ON public.sensory_memories USING GIN (sensory_tags);

DROP TRIGGER IF EXISTS set_sensory_memories_updated_at ON public.sensory_memories;
CREATE TRIGGER set_sensory_memories_updated_at
  BEFORE UPDATE ON public.sensory_memories
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

ALTER TABLE public.sensory_memories ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sensory_memories FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.sensory_memories TO authenticated;
GRANT ALL ON public.sensory_memories TO service_role;

DROP POLICY IF EXISTS sensory_memories_owner_select ON public.sensory_memories;
CREATE POLICY sensory_memories_owner_select
  ON public.sensory_memories
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS sensory_memories_owner_delete ON public.sensory_memories;
CREATE POLICY sensory_memories_owner_delete
  ON public.sensory_memories
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

COMMENT ON TABLE public.sensory_memories IS 'Durable multimodal visual & audio memories linked to private storage objects, perceptual summaries, transcripts, and embeddings.';

-- 2. Associative links between Mnemos engrams and sensory memories
CREATE TABLE IF NOT EXISTS public.engram_sensory_links (
  engram_id uuid NOT NULL REFERENCES public.engrams(id) ON DELETE CASCADE,
  sensory_memory_id uuid NOT NULL REFERENCES public.sensory_memories(id) ON DELETE CASCADE,
  relation text NOT NULL DEFAULT 'depicts' CHECK (relation IN ('depicts', 'recorded_at', 'sketch_of', 'clip_from')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (engram_id, sensory_memory_id)
);

CREATE INDEX IF NOT EXISTS engram_sensory_links_sensory_idx
  ON public.engram_sensory_links (sensory_memory_id);

ALTER TABLE public.engram_sensory_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.engram_sensory_links FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.engram_sensory_links TO authenticated;
GRANT ALL ON public.engram_sensory_links TO service_role;

DROP POLICY IF EXISTS engram_sensory_links_owner_select ON public.engram_sensory_links;
CREATE POLICY engram_sensory_links_owner_select
  ON public.engram_sensory_links
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.sensory_memories sm
      WHERE sm.id = engram_sensory_links.sensory_memory_id
        AND sm.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS engram_sensory_links_owner_delete ON public.engram_sensory_links;
CREATE POLICY engram_sensory_links_owner_delete
  ON public.engram_sensory_links
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.sensory_memories sm
      WHERE sm.id = engram_sensory_links.sensory_memory_id
        AND sm.user_id = auth.uid()
    )
  );

-- 3. Service-role-only vector similarity search RPC
CREATE OR REPLACE FUNCTION public.match_sensory_memories_vector(
  query_embedding vector(1536),
  match_count int DEFAULT 8,
  p_user_id uuid DEFAULT NULL,
  p_agent_id text DEFAULT NULL,
  p_modalities text[] DEFAULT NULL,
  min_strength real DEFAULT 0.05
)
RETURNS TABLE (
  id uuid,
  user_id uuid,
  agent_id text,
  modality text,
  attachment_id uuid,
  storage_bucket text,
  storage_path text,
  thumbnail_path text,
  mime_type text,
  byte_size bigint,
  width int,
  height int,
  duration_seconds real,
  sha256 text,
  perceptual_summary text,
  transcript text,
  sensory_tags text[],
  emotional_tone text,
  source_kind text,
  source_thread_id uuid,
  source_message_id uuid,
  source_ref text,
  untrusted_origin boolean,
  metadata jsonb,
  strength real,
  accessibility real,
  last_accessed_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz,
  similarity double precision
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'p_user_id is required';
  END IF;

  RETURN QUERY
  SELECT
    sm.id,
    sm.user_id,
    sm.agent_id,
    sm.modality,
    sm.attachment_id,
    sm.storage_bucket,
    sm.storage_path,
    sm.thumbnail_path,
    sm.mime_type,
    sm.byte_size,
    sm.width,
    sm.height,
    sm.duration_seconds,
    sm.sha256,
    sm.perceptual_summary,
    sm.transcript,
    sm.sensory_tags,
    sm.emotional_tone,
    sm.source_kind,
    sm.source_thread_id,
    sm.source_message_id,
    sm.source_ref,
    sm.untrusted_origin,
    sm.metadata,
    sm.strength,
    sm.accessibility,
    sm.last_accessed_at,
    sm.created_at,
    sm.updated_at,
    (1 - (sm.embedding <=> query_embedding))::double precision AS similarity
  FROM public.sensory_memories sm
  WHERE sm.user_id = p_user_id
    AND (p_agent_id IS NULL OR sm.agent_id = p_agent_id)
    AND (p_modalities IS NULL OR cardinality(p_modalities) = 0 OR sm.modality = ANY(p_modalities))
    AND sm.embedding IS NOT NULL
    AND sm.strength >= COALESCE(min_strength, 0.05)
  ORDER BY sm.embedding <=> query_embedding ASC
  LIMIT GREATEST(1, LEAST(COALESCE(match_count, 8), 50));
END;
$$;

REVOKE EXECUTE ON FUNCTION public.match_sensory_memories_vector(vector(1536), int, uuid, text, text[], real) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.match_sensory_memories_vector(vector(1536), int, uuid, text, text[], real) TO service_role;
