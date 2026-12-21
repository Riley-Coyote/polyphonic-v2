-- Mind Mail Client Fields (additive, idempotent)
-- Adds first-class read/unread and starred state to `public.mind_mail_threads`
-- for the dedicated Mail workspace (`/mail`).

ALTER TABLE public.mind_mail_threads
  ADD COLUMN IF NOT EXISTS is_read boolean NOT NULL DEFAULT true;

ALTER TABLE public.mind_mail_threads
  ADD COLUMN IF NOT EXISTS is_starred boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS mind_mail_threads_user_unread_idx
  ON public.mind_mail_threads (user_id, is_read, last_message_at DESC)
  WHERE is_archived = false AND is_read = false;

CREATE INDEX IF NOT EXISTS mind_mail_threads_user_starred_idx
  ON public.mind_mail_threads (user_id, is_starred, last_message_at DESC)
  WHERE is_starred = true;

CREATE INDEX IF NOT EXISTS mind_mail_threads_user_archived_idx
  ON public.mind_mail_threads (user_id, is_archived, last_message_at DESC)
  WHERE is_archived = true;
