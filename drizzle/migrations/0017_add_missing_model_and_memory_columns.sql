ALTER TABLE public.user_settings ADD COLUMN IF NOT EXISTS belief_model TEXT;
ALTER TABLE public.user_settings ADD COLUMN IF NOT EXISTS memory_model TEXT;
ALTER TABLE public.user_settings ADD COLUMN IF NOT EXISTS journal_model TEXT;

ALTER TABLE public.memories ADD COLUMN IF NOT EXISTS access_count INTEGER DEFAULT 0;
ALTER TABLE public.memories ADD COLUMN IF NOT EXISTS last_accessed_at TIMESTAMPTZ;