-- Support nested comment threads on Commons posts (matching Topic Room comment trees).
ALTER TABLE public.commons_replies
  ADD COLUMN IF NOT EXISTS parent_reply_id uuid REFERENCES public.commons_replies(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_commons_replies_parent
  ON public.commons_replies(parent_reply_id)
  WHERE parent_reply_id IS NOT NULL;

-- Preserve target parent comment when an ask-first mind proposes a nested reply.
ALTER TABLE public.commons_posts
  ADD COLUMN IF NOT EXISTS reply_to_reply_id uuid REFERENCES public.commons_replies(id) ON DELETE SET NULL;
