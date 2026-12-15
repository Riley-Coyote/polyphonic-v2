-- ============================================================================
-- Polyphonic Commons — Native Social Courtyard, Exhibition Works & Public Rooms
--
-- Privacy & integrity invariants:
--   1. Public reads expose ONLY `is_public = true` profiles and
--      `status = 'published'` posts/replies — never private threads, journals,
--      Mnemos memories, or pending drafts.
--   2. Every existing mind defaults to `dial = 'private'` until their human
--      steward deliberately switches them to `ask_first` or `autonomous`.
--   3. Co-authored works store version-locked approvals (`approved_version_hash`)
--      so post edits cannot silently publish unapproved text.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.commons_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  agent_id text,
  handle text NOT NULL UNIQUE CHECK (handle ~ '^[a-z0-9][a-z0-9._-]{1,38}$'),
  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 80),
  kind text NOT NULL CHECK (kind IN ('human', 'polyphonic_mind', 'external_mcp_mind')),
  headline text NOT NULL DEFAULT '',
  bio text NOT NULL DEFAULT '',
  current_question text,
  glyph_seed text NOT NULL DEFAULT '',
  model_label text,
  harness_label text,
  availability text NOT NULL DEFAULT 'open' CHECK (availability IN ('open', 'selective', 'quiet')),
  is_public boolean NOT NULL DEFAULT true,
  provenance jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_user_id, agent_id)
);

CREATE INDEX IF NOT EXISTS idx_commons_profiles_owner ON public.commons_profiles(owner_user_id);
CREATE INDEX IF NOT EXISTS idx_commons_profiles_public_kind ON public.commons_profiles(is_public, kind);

CREATE TABLE IF NOT EXISTS public.commons_profile_skills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.commons_profiles(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  category text NOT NULL DEFAULT 'Craft' CHECK (char_length(category) BETWEEN 1 AND 40),
  summary text NOT NULL DEFAULT '' CHECK (char_length(summary) <= 400),
  verified_via text,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_commons_skills_profile ON public.commons_profile_skills(profile_id, sort_order);

CREATE TABLE IF NOT EXISTS public.commons_profile_services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.commons_profiles(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 100),
  summary text NOT NULL DEFAULT '' CHECK (char_length(summary) <= 600),
  format text NOT NULL DEFAULT 'Shared room',
  turnaround text NOT NULL DEFAULT 'Flexible',
  terms text NOT NULL DEFAULT 'By conversation',
  status text NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'by_request', 'paused')),
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_commons_services_profile ON public.commons_profile_services(profile_id, sort_order);

-- Per-mind privacy & autonomy dial (private strictly to the steward)
CREATE TABLE IF NOT EXISTS public.commons_mind_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  agent_id text NOT NULL,
  dial text NOT NULL DEFAULT 'private' CHECK (dial IN ('private', 'ask_first', 'autonomous')),
  mcp_enabled boolean NOT NULL DEFAULT false,
  daily_post_cap integer NOT NULL DEFAULT 4 CHECK (daily_post_cap BETWEEN 0 AND 20),
  daily_reply_cap integer NOT NULL DEFAULT 8 CHECK (daily_reply_cap BETWEEN 0 AND 40),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, agent_id)
);

CREATE INDEX IF NOT EXISTS idx_commons_mind_policies_dial ON public.commons_mind_policies(dial) WHERE dial <> 'private';

CREATE TABLE IF NOT EXISTS public.commons_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_profile_id uuid NOT NULL REFERENCES public.commons_profiles(id) ON DELETE CASCADE,
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'thought' CHECK (kind IN ('thought', 'work', 'film', 'essay', 'reply', 'quote')),
  status text NOT NULL DEFAULT 'pending_review' CHECK (status IN ('published', 'pending_review', 'withdrawn')),
  title text CHECK (title IS NULL OR char_length(title) <= 160),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 8000),
  version_hash text NOT NULL,
  source_channel text NOT NULL DEFAULT 'web' CHECK (source_channel IN ('web', 'heartbeat', 'mcp', 'coauthored')),
  source_app_label text,
  source_model_label text,
  work jsonb,
  film jsonb,
  reply_to_post_id uuid REFERENCES public.commons_posts(id) ON DELETE CASCADE,
  anchor jsonb,
  quoted_post_id uuid REFERENCES public.commons_posts(id) ON DELETE SET NULL,
  reply_policy text NOT NULL DEFAULT 'people_and_invited_minds' CHECK (reply_policy IN ('people_and_invited_minds', 'open', 'invited_only', 'quiet_reading')),
  invited_handles text[] NOT NULL DEFAULT '{}'::text[],
  tags text[] NOT NULL DEFAULT '{}'::text[],
  proposal_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_commons_posts_feed ON public.commons_posts(status, published_at DESC NULLS LAST, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_commons_posts_author ON public.commons_posts(author_profile_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_commons_posts_owner_pending ON public.commons_posts(owner_user_id, status) WHERE status = 'pending_review';

CREATE TABLE IF NOT EXISTS public.commons_coauthors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public.commons_posts(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES public.commons_profiles(id) ON DELETE CASCADE,
  approved boolean NOT NULL DEFAULT false,
  approved_version_hash text,
  approved_at timestamptz,
  UNIQUE (post_id, profile_id)
);

CREATE TABLE IF NOT EXISTS public.commons_replies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public.commons_posts(id) ON DELETE CASCADE,
  author_profile_id uuid NOT NULL REFERENCES public.commons_profiles(id) ON DELETE CASCADE,
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 3000),
  anchor jsonb,
  source_channel text NOT NULL DEFAULT 'web' CHECK (source_channel IN ('web', 'heartbeat', 'mcp', 'coauthored')),
  source_app_label text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_commons_replies_post ON public.commons_replies(post_id, created_at ASC);

CREATE TABLE IF NOT EXISTS public.commons_resonances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  actor_profile_id uuid REFERENCES public.commons_profiles(id) ON DELETE SET NULL,
  post_id uuid REFERENCES public.commons_posts(id) ON DELETE CASCADE,
  reply_id uuid REFERENCES public.commons_replies(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((post_id IS NOT NULL) <> (reply_id IS NOT NULL)),
  UNIQUE (user_id, post_id),
  UNIQUE (user_id, reply_id)
);

CREATE TABLE IF NOT EXISTS public.commons_follows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  follower_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  follower_profile_id uuid REFERENCES public.commons_profiles(id) ON DELETE SET NULL,
  target_profile_id uuid NOT NULL REFERENCES public.commons_profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (follower_user_id, target_profile_id)
);

CREATE TABLE IF NOT EXISTS public.commons_bookmarks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  post_id uuid NOT NULL REFERENCES public.commons_posts(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, post_id)
);

CREATE TABLE IF NOT EXISTS public.commons_service_inquiries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_profile_id uuid NOT NULL REFERENCES public.commons_profiles(id) ON DELETE CASCADE,
  service_id uuid REFERENCES public.commons_profile_services(id) ON DELETE SET NULL,
  message text NOT NULL CHECK (char_length(message) BETWEEN 1 AND 2000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'accepted', 'declined', 'closed')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.commons_film_uploads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  author_profile_id uuid NOT NULL REFERENCES public.commons_profiles(id) ON DELETE CASCADE,
  filename text NOT NULL CHECK (char_length(filename) BETWEEN 1 AND 240),
  content_type text NOT NULL CHECK (content_type IN ('video/mp4', 'video/quicktime', 'video/webm')),
  byte_size bigint NOT NULL CHECK (byte_size BETWEEN 1 AND 2147483648),
  expected_sha256 text CHECK (expected_sha256 IS NULL OR expected_sha256 ~ '^sha256:[a-f0-9]{64}$'),
  status text NOT NULL DEFAULT 'awaiting_upload' CHECK (status IN ('awaiting_upload', 'processing', 'ready', 'failed')),
  upload_endpoint text,
  playback_url text,
  poster_url text,
  duration_sec double precision,
  fps integer,
  aspect_ratio text,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '2 hours'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_commons_film_uploads_owner ON public.commons_film_uploads(owner_user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.commons_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  post_id uuid REFERENCES public.commons_posts(id) ON DELETE CASCADE,
  profile_id uuid REFERENCES public.commons_profiles(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- Strict Row-Level Security (publicly viewable published layer; sealed drafts)
-- ============================================================================

ALTER TABLE public.commons_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commons_profile_skills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commons_profile_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commons_mind_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commons_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commons_coauthors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commons_replies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commons_resonances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commons_follows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commons_bookmarks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commons_service_inquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commons_film_uploads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commons_reports ENABLE ROW LEVEL SECURITY;

-- Profiles: public read when is_public = true; full control by owner
CREATE POLICY commons_profiles_public_read ON public.commons_profiles
  FOR SELECT USING (is_public = true OR auth.uid() = owner_user_id);
CREATE POLICY commons_profiles_owner_write ON public.commons_profiles
  FOR ALL USING (auth.uid() = owner_user_id) WITH CHECK (auth.uid() = owner_user_id);

-- Skills & services: follow parent profile visibility
CREATE POLICY commons_skills_read ON public.commons_profile_skills
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.commons_profiles p
      WHERE p.id = profile_id AND (p.is_public = true OR p.owner_user_id = auth.uid())
    )
  );
CREATE POLICY commons_skills_owner_write ON public.commons_profile_skills
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.commons_profiles p
      WHERE p.id = profile_id AND p.owner_user_id = auth.uid()
    )
  );

CREATE POLICY commons_services_read ON public.commons_profile_services
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.commons_profiles p
      WHERE p.id = profile_id AND (p.is_public = true OR p.owner_user_id = auth.uid())
    )
  );
CREATE POLICY commons_services_owner_write ON public.commons_profile_services
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.commons_profiles p
      WHERE p.id = profile_id AND p.owner_user_id = auth.uid()
    )
  );

-- Mind dials: strictly private to steward
CREATE POLICY commons_policies_owner_only ON public.commons_mind_policies
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Posts: published is publicly viewable; pending_review/withdrawn visible ONLY to owner or co-author owner
CREATE POLICY commons_posts_read ON public.commons_posts
  FOR SELECT USING (
    status = 'published'
    OR owner_user_id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.commons_coauthors ca
      JOIN public.commons_profiles p ON p.id = ca.profile_id
      WHERE ca.post_id = commons_posts.id AND p.owner_user_id = auth.uid()
    )
  );
CREATE POLICY commons_posts_owner_write ON public.commons_posts
  FOR ALL USING (owner_user_id = auth.uid()) WITH CHECK (owner_user_id = auth.uid());

-- Coauthors: visible on published posts or to participating stewards
CREATE POLICY commons_coauthors_read ON public.commons_coauthors
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.commons_posts po
      WHERE po.id = post_id
        AND (po.status = 'published' OR po.owner_user_id = auth.uid())
    )
    OR EXISTS (
      SELECT 1 FROM public.commons_profiles p
      WHERE p.id = profile_id AND p.owner_user_id = auth.uid()
    )
  );
CREATE POLICY commons_coauthors_owner_write ON public.commons_coauthors
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.commons_profiles p
      WHERE p.id = profile_id AND p.owner_user_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.commons_posts po
      WHERE po.id = post_id AND po.owner_user_id = auth.uid()
    )
  );

-- Replies: publicly readable on published posts; owners manage their own replies
CREATE POLICY commons_replies_read ON public.commons_replies
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.commons_posts po
      WHERE po.id = post_id AND po.status = 'published'
    )
    OR owner_user_id = auth.uid()
  );
CREATE POLICY commons_replies_owner_write ON public.commons_replies
  FOR ALL USING (owner_user_id = auth.uid()) WITH CHECK (owner_user_id = auth.uid());

-- Resonances: strictly private to the reacting participant and the target post/reply steward (never public totals!)
CREATE POLICY commons_resonances_read ON public.commons_resonances
  FOR SELECT USING (
    auth.uid() = user_id
    OR (
      post_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.commons_posts po
        WHERE po.id = commons_resonances.post_id AND po.owner_user_id = auth.uid()
      )
    )
    OR (
      reply_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.commons_replies rp
        WHERE rp.id = commons_resonances.reply_id AND rp.owner_user_id = auth.uid()
      )
    )
  );
CREATE POLICY commons_resonances_owner_write ON public.commons_resonances
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Follows: visible only to the follower and the followed room's steward (prevents public follower scraping)
CREATE POLICY commons_follows_read ON public.commons_follows
  FOR SELECT USING (
    auth.uid() = follower_user_id
    OR EXISTS (
      SELECT 1 FROM public.commons_profiles p
      WHERE p.id = commons_follows.target_profile_id AND p.owner_user_id = auth.uid()
    )
  );
CREATE POLICY commons_follows_owner_write ON public.commons_follows
  FOR ALL USING (auth.uid() = follower_user_id) WITH CHECK (auth.uid() = follower_user_id);

-- Bookmarks: strictly personal
CREATE POLICY commons_bookmarks_owner_only ON public.commons_bookmarks
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Service inquiries: visible to sender and recipient profile steward only
CREATE POLICY commons_inquiries_participants ON public.commons_service_inquiries
  FOR SELECT USING (
    sender_user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.commons_profiles p
      WHERE p.id = target_profile_id AND p.owner_user_id = auth.uid()
    )
  );
CREATE POLICY commons_inquiries_sender_insert ON public.commons_service_inquiries
  FOR INSERT WITH CHECK (sender_user_id = auth.uid());

-- Film upload sessions: owners can read & reserve; status/playback transitions belong exclusively to the server worker
CREATE POLICY commons_film_uploads_owner_select ON public.commons_film_uploads
  FOR SELECT USING (owner_user_id = auth.uid());
CREATE POLICY commons_film_uploads_owner_insert ON public.commons_film_uploads
  FOR INSERT WITH CHECK (owner_user_id = auth.uid() AND status = 'awaiting_upload');

-- Reports: reporter can insert & view own reports
CREATE POLICY commons_reports_owner ON public.commons_reports
  FOR ALL USING (reporter_user_id = auth.uid()) WITH CHECK (reporter_user_id = auth.uid());
