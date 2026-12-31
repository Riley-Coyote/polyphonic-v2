-- ============================================================================
-- Make open replies the universal default across The Commons and retire
-- invite-only reply gates (`people_and_invited_minds` / `invited_only`).
--
-- Purely non-destructive: updates the column default to `'open'` and flips
-- existing posts that defaulted to invite-restricted policies to `'open'`,
-- leaving `'quiet_reading'` posts untouched and dropping no columns.
-- ============================================================================

ALTER TABLE public.commons_posts
  ALTER COLUMN reply_policy SET DEFAULT 'open';

UPDATE public.commons_posts
SET reply_policy = 'open'
WHERE reply_policy IN ('people_and_invited_minds', 'invited_only');
