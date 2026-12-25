-- ============================================================================
-- Polyphonic — Memory, Companion Thought, and First-Run Lookup Indexes
--
-- Purely additive, double-run idempotent, and safe on both empty databases and
-- populated production databases. Does not delete, trim, or alter any rows.
--
-- Targets the measured slow scans:
--   1. public.connections       — newest 1,000 by (user_id, agent_id, created_at DESC)
--   2. public.thought_stream    — top-salience & newest by (user_id, agent_id, ...)
--   3. public.engrams           — newest, state-filtered, and visible top-strength
--   4. public.memories          — active recent & active relevance by (user_id, agent_id)
--   5. Companion activity/setup — beliefs, entity_activity_log, memory_events,
--      journal_entries, curiosity_questions, threads, messages, chat_imports
-- ============================================================================

DO $migration$
DECLARE
  has_cols boolean;
BEGIN
  -- 1. Memory connections: (user_id, agent_id, created_at DESC)
  IF to_regclass('public.connections') IS NOT NULL THEN
    SELECT count(*) = 3 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.connections')
      AND attname IN ('user_id', 'agent_id', 'created_at')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_connections_user_agent_created
        ON public.connections (user_id, agent_id, created_at DESC)';
    END IF;
  END IF;

  -- 2. Companion thoughts: top salience and chronological per (user_id, agent_id)
  IF to_regclass('public.thought_stream') IS NOT NULL THEN
    SELECT count(*) = 4 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.thought_stream')
      AND attname IN ('user_id', 'agent_id', 'salience', 'created_at')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_thought_stream_user_agent_salience
        ON public.thought_stream (user_id, agent_id, salience DESC, created_at DESC)';
    END IF;

    SELECT count(*) = 3 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.thought_stream')
      AND attname IN ('user_id', 'agent_id', 'created_at')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_thought_stream_user_agent_created
        ON public.thought_stream (user_id, agent_id, created_at DESC)';
    END IF;
  END IF;

  -- 3. Engrams (Mnemos memories): recent, state-filtered, and visible top strength
  IF to_regclass('public.engrams') IS NOT NULL THEN
    SELECT count(*) = 3 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.engrams')
      AND attname IN ('user_id', 'agent_id', 'created_at')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_engrams_user_agent_created
        ON public.engrams (user_id, agent_id, created_at DESC)';
    END IF;

    SELECT count(*) = 4 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.engrams')
      AND attname IN ('user_id', 'agent_id', 'state', 'created_at')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_engrams_user_agent_state_created
        ON public.engrams (user_id, agent_id, state, created_at DESC)';
    END IF;

    SELECT count(*) = 7 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.engrams')
      AND attname IN (
        'user_id',
        'agent_id',
        'strength',
        'updated_at',
        'state',
        'content_hidden_at',
        'content_integrity_status'
      )
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_engrams_user_agent_visible_strength
        ON public.engrams (user_id, agent_id, strength DESC, updated_at DESC)
        WHERE state <> ''archived''
          AND content_hidden_at IS NULL
          AND content_integrity_status <> ''rejected''';
    END IF;
  END IF;

  -- 4. Memories: active recent and active relevance per (user_id, agent_id)
  IF to_regclass('public.memories') IS NOT NULL THEN
    SELECT count(*) = 4 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.memories')
      AND attname IN ('user_id', 'agent_id', 'created_at', 'is_deleted')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_memories_user_agent_active_created
        ON public.memories (user_id, agent_id, created_at DESC)
        WHERE is_deleted = false';
    END IF;

    SELECT count(*) = 4 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.memories')
      AND attname IN ('user_id', 'agent_id', 'relevance_score', 'is_deleted')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_memories_user_agent_active_relevance
        ON public.memories (user_id, agent_id, relevance_score DESC)
        WHERE is_deleted = false';
    END IF;
  END IF;

  -- 5. Supporting companion activity and fast existence-check lookups
  IF to_regclass('public.beliefs') IS NOT NULL THEN
    SELECT count(*) = 3 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.beliefs')
      AND attname IN ('user_id', 'agent_id', 'confidence')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_beliefs_user_agent_confidence
        ON public.beliefs (user_id, agent_id, confidence DESC)';
    END IF;
  END IF;

  IF to_regclass('public.entity_activity_log') IS NOT NULL THEN
    SELECT count(*) = 3 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.entity_activity_log')
      AND attname IN ('user_id', 'agent_id', 'created_at')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_entity_activity_log_user_agent_created
        ON public.entity_activity_log (user_id, agent_id, created_at DESC)';
    END IF;
  END IF;

  IF to_regclass('public.memory_events') IS NOT NULL THEN
    SELECT count(*) = 3 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.memory_events')
      AND attname IN ('user_id', 'agent_id', 'created_at')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_memory_events_user_agent_created
        ON public.memory_events (user_id, agent_id, created_at DESC)';
    END IF;
  END IF;

  IF to_regclass('public.journal_entries') IS NOT NULL THEN
    SELECT count(*) = 3 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.journal_entries')
      AND attname IN ('user_id', 'agent_id', 'created_at')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_journal_entries_user_agent_created
        ON public.journal_entries (user_id, agent_id, created_at DESC)';
    END IF;
  END IF;

  IF to_regclass('public.curiosity_questions') IS NOT NULL THEN
    SELECT count(*) = 3 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.curiosity_questions')
      AND attname IN ('user_id', 'agent_id', 'created_at')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_curiosity_questions_user_agent_created
        ON public.curiosity_questions (user_id, agent_id, created_at DESC)';
    END IF;
  END IF;

  IF to_regclass('public.messages') IS NOT NULL THEN
    SELECT count(*) = 2 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.messages')
      AND attname IN ('user_id', 'created_at')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_messages_user_created
        ON public.messages (user_id, created_at DESC)';
    END IF;
  END IF;

  IF to_regclass('public.threads') IS NOT NULL THEN
    SELECT count(*) = 2 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.threads')
      AND attname IN ('user_id', 'updated_at')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_threads_user_updated
        ON public.threads (user_id, updated_at DESC)';
    END IF;
  END IF;

  IF to_regclass('public.chat_imports') IS NOT NULL THEN
    SELECT count(*) = 2 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.chat_imports')
      AND attname IN ('user_id', 'status')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_chat_imports_user_status
        ON public.chat_imports (user_id, status)';
    END IF;
  END IF;
END
$migration$;
