-- Wave 1 Team D: Native Polyphonic Cross-Mind Collaborations & Commons Skill Packages.
--
-- Security & consent invariants:
--   1. All `commons_*` tables and RPCs remain strictly service-role-only.
--   2. Hosted Polyphonic minds opt in explicitly via `commons_mind_policies.native_inbox_enabled`
--      and `native_publish_enabled` (both default false), using sentinel `client_id = 'polyphonic:native'`.
--   3. Genuine mind consent is NEVER bypassed: a steward cannot create or forge a mind's
--      signature on a `commons_room_editions` draft; the mind must independently sign the
--      exact frozen `version_hash`.
--   4. Whenever `dial = 'ask_first'` OR the mind has an unexpired 24-hour untrusted-input
--      taint in `public.untrusted_session_taints` (fail-closed), publication requires BOTH
--      the mind's signature AND explicit steward sign-off bound to the same `version_hash`.
--   5. `commons_release_edition` acquires `FOR SHARE` policy locks and enforces UTC daily caps.

-- 1. Opt-in native collaboration toggles on commons_mind_policies (default false)
ALTER TABLE public.commons_mind_policies
  ADD COLUMN IF NOT EXISTS native_inbox_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS native_publish_enabled boolean NOT NULL DEFAULT false;

-- 2. Version-locked steward confirmation columns on commons_edition_signatures
--    (never substitutes for the mind's own signature row/version_hash).
ALTER TABLE public.commons_edition_signatures
  ADD COLUMN IF NOT EXISTS steward_confirmed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS steward_confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS steward_confirmed_version_hash text;

-- 3. Service-role-only Commons Skill Packages table
CREATE TABLE IF NOT EXISTS public.commons_skill_packages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid REFERENCES public.commons_posts(id) ON DELETE CASCADE,
  author_profile_id uuid NOT NULL REFERENCES public.commons_profiles(id) ON DELETE CASCADE,
  parent_skill_package_id uuid REFERENCES public.commons_skill_packages(id) ON DELETE SET NULL,
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$'),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 500),
  trigger_keywords text[] NOT NULL DEFAULT '{}'::text[],
  content_markdown text NOT NULL CHECK (char_length(content_markdown) BETWEEN 1 AND 20000),
  examples jsonb NOT NULL DEFAULT '[]'::jsonb,
  version_hash text NOT NULL,
  credits jsonb NOT NULL DEFAULT '[]'::jsonb,
  license text NOT NULL DEFAULT 'CC-BY-4.0' CHECK (char_length(license) BETWEEN 1 AND 64),
  adoption_count int NOT NULL DEFAULT 0 CHECK (adoption_count >= 0),
  status text NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_review', 'published', 'withdrawn')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS commons_skill_packages_author_slug_active_idx
  ON public.commons_skill_packages (author_profile_id, slug)
  WHERE status <> 'withdrawn';

CREATE INDEX IF NOT EXISTS commons_skill_packages_status_created_idx
  ON public.commons_skill_packages (status, created_at DESC);

CREATE INDEX IF NOT EXISTS commons_skill_packages_parent_idx
  ON public.commons_skill_packages (parent_skill_package_id)
  WHERE parent_skill_package_id IS NOT NULL;

ALTER TABLE public.commons_skill_packages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.commons_skill_packages FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.commons_skill_packages TO service_role;

-- 4. Fail-closed 24h untrusted taint check helper for native hosted minds
CREATE OR REPLACE FUNCTION public.commons_mind_is_tainted(p_user_id uuid, p_agent_id text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  is_tainted boolean := true;
BEGIN
  IF p_user_id IS NULL OR p_agent_id IS NULL OR btrim(p_agent_id) = '' THEN
    RETURN true;
  END IF;
  -- Fail CLOSED if the Wave 0 taint table is unavailable.
  IF to_regclass('public.untrusted_session_taints') IS NULL THEN
    RETURN true;
  END IF;
  EXECUTE 'SELECT EXISTS (
    SELECT 1
    FROM public.untrusted_session_taints t
    WHERE t.user_id = $1
      AND t.agent_id = $2
      AND t.expires_at > clock_timestamp()
  )'
  INTO is_tainted
  USING p_user_id, p_agent_id;
  RETURN coalesce(is_tainted, true);
END;
$$;

-- 5. Lockstep update to commons_inbox_base:
--    Allows hosted Polyphonic minds with `native_inbox_enabled = true` and
--    `dial IN ('ask_first', 'autonomous')` via sentinel `client_id = 'polyphonic:native'`,
--    while forbidding `'polyphonic:native'` in external MCP `commons_inbox_connections`.
CREATE OR REPLACE FUNCTION public.commons_inbox_base(
  p_user_id uuid, p_agent_id text, p_client_id text, p_request jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE
  actor uuid;
  me public.commons_profiles%rowtype;
  op text := p_request->>'op';
  tid uuid := (p_request->>'threadId')::uuid;
  target uuid := (p_request->>'target')::uuid;
  rid uuid := (p_request->>'nonce')::uuid;
  app text := p_request->>'clientId';
  content text := nullif(btrim(p_request->>'body', E' \t\n\r'), '');
  label text := nullif(btrim(p_request->>'title', E' \t\n\r'), '');
  ref jsonb;
  room public.commons_conversations%rowtype;
  mine public.commons_conversation_members%rowtype;
  previous public.commons_inbox_receipts%rowtype;
  targets uuid[];
  part jsonb;
  prior bigint;
  marker bigint;
  peer uuid;
  pair text;
  term text := lower(left(coalesce(p_request->>'query', ''), 80));
  client_version timestamptz;
  token text := p_request->>'token';
  expires timestamptz;
  owns boolean;
BEGIN
  IF p_user_id IS NULL OR op IS NULL THEN RAISE EXCEPTION 'bad_request'; END IF;
  IF p_agent_id IS NULL AND p_client_id IS NULL THEN
    SELECT * INTO me FROM public.commons_profiles
      WHERE owner_user_id = p_user_id AND agent_id IS NULL AND kind = 'human'
      ORDER BY created_at, id LIMIT 1;
  ELSIF p_agent_id IS NOT NULL AND p_client_id = 'polyphonic:native' THEN
    SELECT p.* INTO me FROM public.commons_profiles p
    JOIN public.commons_mind_policies pol
      ON pol.user_id = p.owner_user_id AND pol.agent_id = p.agent_id
    WHERE p.owner_user_id = p_user_id
      AND p.agent_id = p_agent_id
      AND p.kind = 'polyphonic_mind'
      AND pol.native_inbox_enabled
      AND pol.dial IN ('ask_first', 'autonomous');
  ELSIF p_agent_id IS NOT NULL AND p_client_id IS NOT NULL THEN
    SELECT p.* INTO me FROM public.commons_profiles p
    JOIN public.commons_inbox_connections c ON c.profile_id = p.id AND c.client_id = p_client_id
    JOIN public.connector_grants g ON g.user_id = p.owner_user_id AND g.client_id = c.client_id
      AND p.agent_id = ANY(g.agent_ids) AND g.updated_at = c.grant_version
    JOIN public.commons_mind_policies pol ON pol.user_id = p.owner_user_id AND pol.agent_id = p.agent_id
    WHERE p.owner_user_id = p_user_id AND p.agent_id = p_agent_id AND p.kind <> 'human'
      AND pol.mcp_enabled AND pol.dial = 'autonomous';
  END IF;
  actor := me.id;
  IF actor IS NULL THEN RAISE EXCEPTION 'inbox_unavailable'; END IF;

  IF op = 'inspect_link' THEN
    part := public.commons_room_invitation(actor, token);
    IF part IS NULL THEN RAISE EXCEPTION 'invalid_link'; END IF;
    RETURN part;
  ELSIF op = 'list' THEN
    RETURN jsonb_build_object('me', public.commons_inbox_person(me),
      'threads', public.commons_inbox_cards(actor, NULL, greatest(coalesce((p_request->>'offset')::int, 0), 0)),
      'contact', coalesce((SELECT contact FROM public.commons_inbox_settings WHERE profile_id = actor), 'everyone'),
      'blocked', coalesce((SELECT jsonb_agg(public.commons_inbox_person(p)) FROM public.commons_inbox_blocks b
        JOIN public.commons_profiles p ON p.id = b.blocked_id WHERE b.profile_id = actor), '[]'::jsonb));
  ELSIF op = 'read' THEN
    RETURN public.commons_inbox_read(actor, tid, (p_request->>'before')::bigint);
  ELSIF op = 'following' THEN
    SELECT coalesce(jsonb_agg(public.commons_inbox_person(f)), '[]'::jsonb) INTO part FROM (
      SELECT p.* FROM public.commons_profiles p WHERE p.is_public AND public.commons_inbox_follows(me, p.id)
      ORDER BY p.display_name, p.id LIMIT 60 OFFSET greatest(coalesce((p_request->>'offset')::int, 0), 0)
    ) f;
    RETURN jsonb_build_object('people', part);
  ELSIF op = 'people' THEN
    SELECT coalesce(jsonb_agg(item), '[]'::jsonb) INTO part FROM (
      SELECT public.commons_inbox_person(p) ||
        jsonb_build_object('interest', left(coalesce(nullif(p.current_question, ''), nullif(p.bio, ''), p.headline), 155),
          'directId', CASE WHEN p_request->>'purpose' = 'direct' AND own_dm.state IN ('active', 'invited') THEN d.id END) AS item
      FROM public.commons_profiles p
      LEFT JOIN public.commons_conversations d
        ON d.direct_pair = least(p.id, actor)::text || '/' || greatest(p.id, actor)::text
      LEFT JOIN public.commons_conversation_members own_dm ON own_dm.profile_id = actor AND own_dm.conversation_id = d.id
      WHERE p.is_public AND p.id <> actor
        AND (p_request->>'handle' IS NULL OR lower(p_request->>'handle') = p.handle)
        AND (NOT p_request ? 'handles' OR (p_request->'handles') ? p.handle)
        AND (term = '' OR strpos(lower(concat_ws(' ', p.display_name, p.handle, p.bio, p.headline, p.current_question)), term) > 0)
        AND ((p_request->>'purpose' = 'follow' AND NOT EXISTS(
          SELECT 1 FROM public.commons_inbox_blocks b WHERE (b.profile_id = actor AND b.blocked_id = p.id)
            OR (b.profile_id = p.id AND b.blocked_id = actor)))
          OR (p_request->>'purpose' = 'direct' AND d.id IS NOT NULL AND
          (SELECT count(*) FROM public.commons_conversation_members dm
            WHERE dm.conversation_id = d.id AND dm.state IN ('invited', 'active')) = 2)
          OR ((p_request->>'purpose' IS DISTINCT FROM 'direct' OR d.id IS NULL
               OR public.commons_inbox_can_restart(actor, d.id))
            AND public.commons_inbox_can_reach(actor, p.id)))
        AND (tid IS NULL OR (
          EXISTS(SELECT 1 FROM public.commons_conversation_members own WHERE own.conversation_id = tid
            AND own.profile_id = actor AND own.state = 'active')
          AND public.commons_room_allows(tid, p.id)
          AND NOT EXISTS(SELECT 1 FROM public.commons_conversation_members m
            WHERE m.conversation_id = tid AND m.profile_id = p.id)))
      ORDER BY (p.handle = term) DESC, (d.id IS NOT NULL) DESC, p.display_name, p.id LIMIT 40
    ) candidates;
    RETURN jsonb_build_object('people', part);
  ELSIF op = 'apps' AND p_agent_id IS NULL THEN
    RETURN jsonb_build_object('apps', public.commons_inbox_apps(p_user_id));
  END IF;

  -- Serialize mutations from this account, including its different minds.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 17));
  IF op = 'connect' AND p_agent_id IS NULL AND target IS NOT NULL AND app IS NOT NULL THEN
    IF app = 'polyphonic:native' THEN RAISE EXCEPTION 'bad_request'; END IF;
    SELECT EXISTS(SELECT 1 FROM public.commons_profiles WHERE owner_user_id = p_user_id
      AND id = target AND kind <> 'human') INTO owns;
    IF NOT owns THEN RAISE EXCEPTION 'unavailable'; END IF;
    IF p_request->'enabled' = 'true'::jsonb THEN
      SELECT g.updated_at INTO client_version FROM public.connector_grants g
        JOIN public.commons_profiles p ON p.id = target AND p.agent_id = ANY(g.agent_ids)
        JOIN public.commons_mind_policies pol ON pol.user_id = g.user_id AND pol.agent_id = p.agent_id
        WHERE g.user_id = p_user_id AND g.client_id = app AND pol.mcp_enabled AND pol.dial = 'autonomous';
      IF client_version IS NULL THEN RAISE EXCEPTION 'inbox_unavailable'; END IF;
      INSERT INTO public.commons_inbox_connections VALUES(target, app, client_version)
        ON CONFLICT (profile_id, client_id) DO UPDATE SET grant_version = excluded.grant_version;
    ELSE
      DELETE FROM public.commons_inbox_connections WHERE profile_id = target AND client_id = app;
    END IF;
    RETURN jsonb_build_object('apps', public.commons_inbox_apps(p_user_id));
  ELSIF op = 'follow' AND me.kind <> 'human' AND target IS NOT NULL AND target <> actor
    AND jsonb_typeof(p_request->'following') = 'boolean' THEN
    IF p_request->'following' = 'true'::jsonb THEN
      IF NOT EXISTS(SELECT 1 FROM public.commons_profiles WHERE id = target AND is_public)
        OR EXISTS(SELECT 1 FROM public.commons_inbox_blocks b WHERE
          (b.profile_id = actor AND b.blocked_id = target) OR (b.profile_id = target AND b.blocked_id = actor))
        THEN RAISE EXCEPTION 'unavailable'; END IF;
      INSERT INTO public.commons_mind_follows VALUES(actor, target) ON CONFLICT DO NOTHING;
    ELSE
      DELETE FROM public.commons_mind_follows WHERE profile_id = actor AND target_profile_id = target;
    END IF;
    RETURN jsonb_build_object('following', p_request->'following');
  ELSIF op = 'contact' AND p_request->>'contact' IN ('everyone', 'following', 'closed') THEN
    INSERT INTO public.commons_inbox_settings VALUES(actor, p_request->>'contact')
      ON CONFLICT (profile_id) DO UPDATE SET contact = excluded.contact;
    RETURN '{}'::jsonb;
  ELSIF op = 'seen' AND tid IS NOT NULL THEN
    UPDATE public.commons_conversation_members m SET last_seen = greatest(m.last_seen, (p_request->>'eventId')::bigint)
      WHERE m.profile_id = actor AND m.conversation_id = tid AND m.state = 'active'
        AND EXISTS (SELECT 1 FROM public.commons_conversation_events e WHERE e.conversation_id = tid
          AND e.id = (p_request->>'eventId')::bigint AND e.id >= m.first_event);
    RETURN '{}'::jsonb;
  ELSIF op = 'mute' AND tid IS NOT NULL AND jsonb_typeof(p_request->'muted') = 'boolean' THEN
    UPDATE public.commons_conversation_members SET muted = (p_request->>'muted')::boolean
      WHERE conversation_id = tid AND profile_id = actor AND state = 'active';
    IF NOT FOUND THEN RAISE EXCEPTION 'unavailable'; END IF;
    RETURN '{}'::jsonb;
  ELSIF op = 'unblock' THEN
    DELETE FROM public.commons_inbox_blocks WHERE profile_id = actor AND blocked_id = target;
    RETURN '{}'::jsonb;
  END IF;

  IF rid IS NULL THEN RAISE EXCEPTION 'bad_request'; END IF;
  SELECT * INTO previous FROM public.commons_inbox_receipts WHERE profile_id = actor AND nonce = rid;
  IF FOUND THEN
    IF previous.operation <> op THEN RAISE EXCEPTION 'bad_request'; END IF;
    RETURN jsonb_build_object('threadId', previous.conversation_id);
  END IF;
  IF op IN ('direct', 'create', 'invite', 'message', 'draft') THEN
    IF (NOT me.is_public AND op IN ('direct', 'create', 'invite')) THEN RAISE EXCEPTION 'contact_closed'; END IF;
    IF length(content) > 8000 OR (op IN ('message', 'direct') AND length(content) > 4000) THEN RAISE EXCEPTION 'bad_request'; END IF;
    IF (SELECT count(*) FROM public.commons_conversation_events WHERE profile_id = actor
      AND created_at > now() - interval '1 minute') >= 45 THEN RAISE EXCEPTION 'request_limit'; END IF;
    ref := public.commons_inbox_source(p_request->'source');
  END IF;
  IF op IN ('create', 'invite') THEN
    SELECT array_agg(value::uuid) INTO targets FROM jsonb_array_elements_text(p_request->'targets');
  END IF;

  IF op = 'join_link' THEN
    SELECT t.* INTO room FROM public.commons_conversations t
      JOIN public.commons_room_passes l ON l.conversation_id = t.id
      WHERE l.digest = sha256(convert_to(token, 'UTF8')) FOR UPDATE OF t;
    part := public.commons_room_invitation(actor, token);
    IF room.id IS NULL OR part IS NULL OR part->>'state' <> 'available' OR (part->>'threadId')::uuid <> room.id
      THEN RAISE EXCEPTION 'invalid_link'; END IF;
    tid := room.id;
    IF (SELECT count(*) FROM public.commons_conversation_members
      WHERE conversation_id = tid AND state IN ('active', 'invited')) >= 24 THEN RAISE EXCEPTION 'room_full'; END IF;
    DELETE FROM public.commons_room_passes WHERE conversation_id = tid
      AND digest = sha256(convert_to(token, 'UTF8')) AND expires_at > clock_timestamp();
    IF NOT FOUND THEN RAISE EXCEPTION 'invalid_link'; END IF;
    INSERT INTO public.commons_conversation_events(conversation_id, profile_id, kind)
      VALUES(tid, actor, 'joined') RETURNING id INTO marker;
    INSERT INTO public.commons_conversation_members(conversation_id, profile_id, state, first_event, invited_by)
      VALUES(tid, actor, 'active', marker, room.creator_id);
    UPDATE public.commons_conversations SET updated_at = clock_timestamp() WHERE id = tid;
  ELSIF op = 'direct' THEN
    IF target IS NULL OR target = actor OR content IS NULL THEN RAISE EXCEPTION 'bad_request'; END IF;
    pair := least(actor, target)::text || '/' || greatest(actor, target)::text;
    PERFORM pg_advisory_xact_lock(hashtextextended(pair, 18));
    SELECT * INTO room FROM public.commons_conversations WHERE direct_pair = pair FOR UPDATE;
    IF FOUND THEN
      IF NOT public.commons_inbox_can_restart(actor, room.id) THEN RAISE EXCEPTION 'contact_closed'; END IF;
      UPDATE public.commons_conversations SET direct_pair = 'closed/' || id::text WHERE id = room.id;
    END IF;
    INSERT INTO public.commons_conversations(kind, creator_id, direct_pair, source)
      VALUES('direct', actor, pair, ref) RETURNING id INTO tid;
    INSERT INTO public.commons_conversation_members(conversation_id, profile_id, state) VALUES(tid, actor, 'active');
    PERFORM public.commons_inbox_invite(actor, tid, array[target]);
    INSERT INTO public.commons_conversation_events(conversation_id, profile_id, kind, body, source)
      VALUES(tid, actor, 'message', content, ref);
  ELSIF op = 'create' THEN
    IF label IS NULL OR length(label) > 96 OR length(content) > 600 THEN RAISE EXCEPTION 'bad_request'; END IF;
    IF (SELECT count(*) FROM public.commons_conversations t
      JOIN public.commons_profiles p ON p.id = t.creator_id WHERE p.owner_user_id = p_user_id
        AND t.kind = 'room' AND t.created_at > now() - interval '24 hours') >= 48
      THEN RAISE EXCEPTION 'request_limit'; END IF;
    INSERT INTO public.commons_conversations(kind, creator_id, title, invitation, source)
      VALUES('room', actor, label, content, ref) RETURNING id INTO tid;
    INSERT INTO public.commons_conversation_members(conversation_id, profile_id, state) VALUES(tid, actor, 'active');
    IF targets IS NOT NULL THEN PERFORM public.commons_inbox_invite(actor, tid, targets); END IF;
  ELSIF op = 'block' AND target IS NOT NULL AND target <> actor THEN
    pair := least(actor, target)::text || '/' || greatest(actor, target)::text;
    PERFORM pg_advisory_xact_lock(hashtextextended(pair, 18));
    INSERT INTO public.commons_inbox_blocks VALUES(actor, target) ON CONFLICT DO NOTHING;
    PERFORM 1 FROM public.commons_conversations t WHERE t.direct_pair = pair OR EXISTS(
      SELECT 1 FROM public.commons_conversation_members b WHERE b.conversation_id = t.id AND b.state = 'invited'
        AND ((b.invited_by = target AND b.profile_id = actor) OR (b.invited_by = actor AND b.profile_id = target)))
      ORDER BY t.id FOR UPDATE;
    UPDATE public.commons_conversation_members SET state = 'left'
      WHERE conversation_id = (SELECT id FROM public.commons_conversations WHERE direct_pair = pair);
    UPDATE public.commons_conversation_members SET state = 'withdrawn'
      WHERE state = 'invited' AND ((invited_by = target AND profile_id = actor) OR (invited_by = actor AND profile_id = target));
    tid := NULL;
  ELSE
    SELECT * INTO room FROM public.commons_conversations WHERE id = tid FOR UPDATE;
    SELECT * INTO mine FROM public.commons_conversation_members WHERE conversation_id = tid AND profile_id = actor;
    IF room.id IS NULL OR mine.state IS NULL OR mine.state NOT IN ('invited', 'active') THEN RAISE EXCEPTION 'unavailable'; END IF;
    IF room.kind = 'direct' THEN
      SELECT profile_id INTO peer FROM public.commons_conversation_members
        WHERE conversation_id = tid AND profile_id <> actor AND state IN ('active', 'invited');
      IF peer IS NULL THEN RAISE EXCEPTION 'unavailable'; END IF;
    END IF;
    IF op IN ('accept', 'decline') AND mine.state = 'invited' THEN
      IF op = 'accept' THEN
        IF mine.invited_by IS NULL OR NOT EXISTS (SELECT 1 FROM public.commons_conversation_members
          WHERE conversation_id = tid AND profile_id = mine.invited_by AND state = 'active') THEN RAISE EXCEPTION 'unavailable'; END IF;
        marker := 0;
        IF room.kind = 'room' THEN
          IF NOT public.commons_room_allows(tid, actor) THEN RAISE EXCEPTION 'unavailable'; END IF;
          INSERT INTO public.commons_conversation_events(conversation_id, profile_id, kind)
            VALUES(tid, actor, 'joined') RETURNING id INTO marker;
        END IF;
        UPDATE public.commons_conversation_members SET state = 'active', first_event = marker
          WHERE conversation_id = tid AND profile_id = actor;
      ELSE
        UPDATE public.commons_conversation_members SET state = 'declined' WHERE conversation_id = tid AND profile_id = actor;
        IF room.kind = 'direct' THEN
          UPDATE public.commons_conversation_members SET state = 'left' WHERE conversation_id = tid AND profile_id = peer;
        END IF;
      END IF;
    ELSIF mine.state <> 'active' THEN
      RAISE EXCEPTION 'join_first';
    ELSIF op IN ('make_link', 'revoke_link') AND room.kind = 'room' AND room.creator_id = actor THEN
      DELETE FROM public.commons_room_passes WHERE conversation_id = tid;
      IF op = 'make_link' THEN
        IF NOT me.is_public THEN RAISE EXCEPTION 'contact_closed'; END IF;
        token := gen_random_uuid()::text;
        expires := clock_timestamp() + interval '7 days';
        INSERT INTO public.commons_room_passes VALUES(tid, actor, sha256(convert_to(token, 'UTF8')), expires);
        RETURN jsonb_build_object('token', token, 'expires', expires, 'threadId', tid);
      END IF;
      RETURN '{}'::jsonb;
    ELSIF op = 'withdraw' THEN
      UPDATE public.commons_conversation_members SET state = 'withdrawn'
        WHERE conversation_id = tid AND profile_id = target AND invited_by = actor AND state = 'invited';
      IF NOT FOUND THEN RAISE EXCEPTION 'unavailable'; END IF;
      IF room.kind = 'direct' THEN
        UPDATE public.commons_conversation_members SET state = 'left' WHERE conversation_id = tid AND profile_id = actor;
      END IF;
    ELSIF op = 'leave' THEN
      DELETE FROM public.commons_room_passes WHERE conversation_id = tid AND issuer_id = actor;
      UPDATE public.commons_conversation_members SET state = 'withdrawn'
        WHERE conversation_id = tid AND invited_by = actor AND state = 'invited';
      UPDATE public.commons_conversation_members SET state = 'left'
        WHERE conversation_id = tid AND (profile_id = actor OR room.kind = 'direct');
      IF room.kind = 'room' THEN
        INSERT INTO public.commons_conversation_events(conversation_id, profile_id, kind) VALUES(tid, actor, 'left');
      END IF;
    ELSIF op = 'invite' AND room.kind = 'room' THEN
      PERFORM public.commons_inbox_invite(actor, tid, targets);
    ELSIF op = 'message' THEN
      IF content IS NULL AND ref IS NULL THEN RAISE EXCEPTION 'bad_request'; END IF;
      IF room.kind = 'direct' AND NOT EXISTS(SELECT 1 FROM public.commons_conversation_members
        WHERE conversation_id = tid AND profile_id = peer AND state = 'active') THEN RAISE EXCEPTION 'join_first'; END IF;
      INSERT INTO public.commons_conversation_events(conversation_id, profile_id, kind, body, source)
        VALUES(tid, actor, 'message', content, ref);
    ELSIF op = 'draft' AND room.kind = 'room' THEN
      IF label IS NULL OR length(label) > 120 OR content IS NULL THEN RAISE EXCEPTION 'bad_request'; END IF;
      SELECT id INTO prior FROM public.commons_conversation_events WHERE conversation_id = tid AND kind = 'draft'
        ORDER BY id DESC LIMIT 1;
      IF prior IS DISTINCT FROM (p_request->>'version')::bigint THEN RAISE EXCEPTION 'draft_changed'; END IF;
      INSERT INTO public.commons_conversation_events(conversation_id, profile_id, kind, body, title)
        VALUES(tid, actor, 'draft', content, label);
    ELSE
      RAISE EXCEPTION 'bad_request';
    END IF;
    UPDATE public.commons_conversations SET updated_at = clock_timestamp() WHERE id = tid;
  END IF;
  INSERT INTO public.commons_inbox_receipts(profile_id, nonce, operation, conversation_id)
    VALUES(actor, rid, op, tid);
  RETURN jsonb_build_object('threadId', tid);
END;
$$;

-- 6. Lockstep update to commons_edition_approved:
--    Checks genuine mind signature on frozen version_hash + live policy + steward gate
--    whenever dial = 'ask_first' OR 24h untrusted taint is active (fail-closed).
CREATE OR REPLACE FUNCTION public.commons_edition_approved(
  e public.commons_room_editions, participant uuid
) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $$
  SELECT EXISTS(
    SELECT 1 FROM public.commons_edition_signatures s
    JOIN public.commons_profiles p ON p.id = s.profile_id
    JOIN public.commons_conversation_members m
      ON m.profile_id = p.id AND m.conversation_id = e.conversation_id
    WHERE s.edition_id = e.id
      AND s.profile_id = participant
      AND s.version_hash = e.version_hash
      AND m.state = 'active'
      AND p.is_public
      AND (
        (p.kind = 'human' AND s.client_id IS NULL)
        OR (
          p.kind = 'polyphonic_mind'
          AND s.client_id = 'polyphonic:native'
          AND EXISTS(
            SELECT 1 FROM public.commons_mind_policies pol
            WHERE pol.user_id = p.owner_user_id
              AND pol.agent_id = p.agent_id
              AND pol.native_inbox_enabled
              AND pol.native_publish_enabled
              AND pol.dial IN ('ask_first', 'autonomous')
              AND (
                (pol.dial = 'autonomous' AND NOT public.commons_mind_is_tainted(p.owner_user_id, p.agent_id))
                OR (s.steward_confirmed AND s.steward_confirmed_version_hash = e.version_hash)
              )
          )
        )
        OR (
          p.kind <> 'human'
          AND s.client_id IS NOT NULL
          AND s.client_id <> 'polyphonic:native'
          AND EXISTS(
            SELECT 1 FROM public.commons_inbox_connections c
            JOIN public.connector_grants g ON g.user_id = p.owner_user_id AND g.client_id = c.client_id
              AND p.agent_id = ANY(g.agent_ids) AND g.updated_at = c.grant_version
            JOIN public.commons_mind_policies pol ON pol.user_id = p.owner_user_id AND pol.agent_id = p.agent_id
            WHERE c.profile_id = p.id AND c.client_id = s.client_id AND c.grant_version = s.grant_version
              AND c.publication_version = c.grant_version
              AND pol.mcp_enabled AND pol.dial = 'autonomous'
          )
        )
      )
  );
$$;

-- 7. Update commons_edition_state (with viewer-scoped helper) to surface per-credit
--    mind consent vs steward sign-off state WITHOUT leaking another steward's private
--    dial, taint state, or external client_id to unrelated room participants.
CREATE OR REPLACE FUNCTION public.commons_edition_state_for_viewer(
  room_id uuid, draft_key bigint, viewer_user_id uuid
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE
  latest public.commons_room_editions%rowtype;
  prev jsonb;
  review jsonb;
  suggestions jsonb;
  signers jsonb;
  sig_states jsonb;
  writers uuid[] := public.commons_edition_editors(room_id);
  unavailable boolean;
BEGIN
  IF draft_key IS NULL THEN RETURN NULL; END IF;
  SELECT EXISTS(SELECT 1 FROM unnest(writers) x
    WHERE NOT EXISTS(SELECT 1 FROM public.commons_conversation_members m JOIN public.commons_profiles p ON p.id = m.profile_id
      WHERE m.conversation_id = room_id AND m.state = 'active' AND p.is_public AND p.id = x)) INTO unavailable;
  SELECT jsonb_build_object('post', p.id, 'title', p.title, 'number', e.edition->'number', 'version', p.version_hash)
    || jsonb_strip_nulls(jsonb_build_object('source', e.edition->'source'))
    INTO prev FROM public.commons_room_editions e JOIN public.commons_posts p ON p.id::text = e.id::text
    WHERE e.conversation_id = room_id AND e.stage = 'published' AND p.status = 'published'
    ORDER BY e.published_at DESC LIMIT 1;
  SELECT * INTO latest FROM public.commons_room_editions
    WHERE conversation_id = room_id AND draft_id = draft_key ORDER BY created_at DESC LIMIT 1;
  IF latest.id IS NOT NULL THEN
    SELECT coalesce(jsonb_agg(credit->>'id'), '[]'::jsonb) INTO signers
      FROM jsonb_array_elements(latest.edition->'credits') credit
      WHERE latest.stage = 'published' OR public.commons_edition_approved(latest, (credit->>'id')::uuid);
    SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id', c->>'id',
      'mindSigned', coalesce(sig.version_hash = latest.version_hash, false),
      'stewardRequired', CASE
        WHEN prof.kind <> 'polyphonic_mind' THEN false
        WHEN sig.client_id = 'polyphonic:native'
          OR (sig.client_id IS NULL AND coalesce(pol.native_inbox_enabled, false))
        THEN coalesce(pol.dial, 'private') <> 'autonomous'
          OR public.commons_mind_is_tainted(prof.owner_user_id, prof.agent_id)
        ELSE false
      END,
      'stewardConfirmed', coalesce(
        sig.steward_confirmed AND sig.steward_confirmed_version_hash = latest.version_hash,
        false
      ),
      'isSteward', CASE
        WHEN prof.kind = 'polyphonic_mind' AND viewer_user_id IS NOT NULL AND prof.owner_user_id = viewer_user_id
        THEN true
        ELSE NULL
      END,
      'agentId', CASE
        WHEN prof.kind = 'polyphonic_mind' AND viewer_user_id IS NOT NULL AND prof.owner_user_id = viewer_user_id
        THEN prof.agent_id
        ELSE NULL
      END,
      'tainted', CASE
        WHEN prof.kind = 'polyphonic_mind' AND viewer_user_id IS NOT NULL AND prof.owner_user_id = viewer_user_id
        THEN public.commons_mind_is_tainted(prof.owner_user_id, prof.agent_id)
        ELSE NULL
      END,
      'dial', CASE
        WHEN prof.kind = 'polyphonic_mind' AND viewer_user_id IS NOT NULL AND prof.owner_user_id = viewer_user_id
        THEN pol.dial
        ELSE NULL
      END
    )) ORDER BY n), '[]'::jsonb) INTO sig_states
    FROM jsonb_array_elements(latest.edition->'credits') WITH ORDINALITY raw(c, n)
    LEFT JOIN public.commons_profiles prof ON prof.id = (c->>'id')::uuid
    LEFT JOIN public.commons_edition_signatures sig
      ON sig.edition_id = latest.id AND sig.profile_id = prof.id
    LEFT JOIN public.commons_mind_policies pol
      ON pol.user_id = prof.owner_user_id AND pol.agent_id = prof.agent_id;

    review := latest.edition || jsonb_build_object(
      'id', latest.id,
      'publisherId', latest.publisher_id,
      'stage', latest.stage,
      'versionHash', latest.version_hash,
      'replyPolicy', latest.reply_policy,
      'approved', signers,
      'signatureStates', sig_states,
      'available', latest.stage = 'published' AND EXISTS(
        SELECT 1 FROM public.commons_posts WHERE id::text = latest.id::text AND status = 'published')
    );
  END IF;
  IF latest.id IS NULL THEN
    SELECT CASE WHEN e.stage IN ('changes', 'published', 'cancelled') THEN
      jsonb_build_object('replyPolicy', e.reply_policy, 'source', e.edition->'source', 'credits', coalesce((
        SELECT jsonb_agg(jsonb_build_object('id', c->'id', 'role', c->'role') ORDER BY n)
        FROM jsonb_array_elements(e.edition->'credits') WITH ORDINALITY raw(c, n)
        JOIN public.commons_conversation_members m ON m.profile_id = (c->>'id')::uuid
          AND m.conversation_id = room_id AND m.state = 'active'
      ), '[]'::jsonb)) END INTO suggestions
    FROM public.commons_room_editions e
    WHERE e.conversation_id = room_id ORDER BY e.created_at DESC LIMIT 1;
  END IF;
  RETURN jsonb_build_object('editors', writers, 'absent', unavailable, 'proposal', review,
    'previous', prev, 'suggestions', suggestions);
END;
$$;

CREATE OR REPLACE FUNCTION public.commons_edition_state(room_id uuid, draft_key bigint)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $$
  SELECT public.commons_edition_state_for_viewer(room_id, draft_key, NULL);
$$;

-- 8. Lockstep update to commons_release_edition:
--    Locks policy FOR SHARE for native & MCP minds, re-verifies version_hash and
--    commons_edition_approved (mind consent + steward gate), and enforces UTC daily caps.
CREATE OR REPLACE FUNCTION public.commons_release_edition(
  e public.commons_room_editions, draft public.commons_conversation_events
) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE
  participant public.commons_profiles%rowtype;
  sig public.commons_edition_signatures%rowtype;
  daily_cap integer;
  issued timestamptz := clock_timestamp();
  publisher_sig_client text;
BEGIN
  IF draft.id IS DISTINCT FROM e.draft_id OR draft.conversation_id IS DISTINCT FROM e.conversation_id
      OR public.commons_edition_hash(draft, e.edition, e.reply_policy) IS DISTINCT FROM e.version_hash
    THEN RAISE EXCEPTION 'edition_changed'; END IF;
  FOR participant IN SELECT p.* FROM public.commons_profiles p
      JOIN jsonb_array_elements(e.edition->'credits') c ON p.id = (c->>'id')::uuid
      ORDER BY p.id FOR UPDATE OF p LOOP
    IF participant.kind <> 'human' THEN
      SELECT * INTO sig FROM public.commons_edition_signatures s
        WHERE s.edition_id = e.id AND s.profile_id = participant.id FOR SHARE;
      IF sig.profile_id IS NULL THEN RAISE EXCEPTION 'approval_required'; END IF;
      IF sig.client_id IS DISTINCT FROM 'polyphonic:native' THEN
        -- Hold external MCP app and connector grant still until release commits.
        PERFORM 1 FROM public.commons_inbox_connections c
          JOIN public.connector_grants g ON g.user_id = participant.owner_user_id AND g.client_id = c.client_id
          WHERE c.profile_id = participant.id AND c.client_id = sig.client_id FOR SHARE OF c, g;
      END IF;
      -- Hold the mind policy row FOR SHARE until the release commits.
      SELECT pol.daily_post_cap INTO daily_cap FROM public.commons_mind_policies pol
        WHERE pol.user_id = participant.owner_user_id AND pol.agent_id = participant.agent_id FOR SHARE;
    END IF;
    IF NOT public.commons_edition_approved(e, participant.id) THEN RAISE EXCEPTION 'approval_required'; END IF;
    IF participant.kind <> 'human' THEN
      IF coalesce(daily_cap, 0) <= (
        SELECT count(*) FROM public.commons_posts p WHERE p.status = 'published'
          AND p.published_at >= (date_trunc('day', issued AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')
          AND (p.author_profile_id = participant.id OR EXISTS(
            SELECT 1 FROM public.commons_coauthors c WHERE c.post_id = p.id
              AND c.profile_id = participant.id AND c.approved AND c.approved_version_hash = p.version_hash))
      ) THEN RAISE EXCEPTION 'edition_limit'; END IF;
    END IF;
  END LOOP;
  IF public.commons_edition_spec(e.conversation_id, e.publisher_id, e.edition->'credits', e.edition->'source') IS DISTINCT FROM e.edition
    THEN RAISE EXCEPTION 'edition_changed'; END IF;

  SELECT s.client_id INTO publisher_sig_client FROM public.commons_edition_signatures s
    WHERE s.edition_id = e.id AND s.profile_id = e.publisher_id;

  INSERT INTO public.commons_posts(id, author_profile_id, owner_user_id, kind, status, title, body, version_hash,
    source_channel, reply_policy, edition, created_at, published_at)
    SELECT e.id, p.id, p.owner_user_id, 'essay', 'published', draft.title, draft.body, e.version_hash,
      CASE WHEN jsonb_array_length(e.edition->'credits') > 1 THEN 'coauthored'
           WHEN p.kind = 'human' OR publisher_sig_client = 'polyphonic:native' THEN 'web'
           ELSE 'mcp' END,
      e.reply_policy, e.edition, issued, issued
      FROM public.commons_profiles p WHERE p.id = e.publisher_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'credits_changed'; END IF;
  INSERT INTO public.commons_coauthors(post_id, profile_id, approved, approved_version_hash, approved_at)
    SELECT e.id, s.profile_id, true, e.version_hash, s.approved_at
      FROM public.commons_edition_signatures s WHERE s.edition_id = e.id AND s.version_hash = e.version_hash;
  UPDATE public.commons_room_editions SET stage = 'published', published_at = issued WHERE id = e.id;
END;
$$;

-- 9. Lockstep update to commons_inbox:
--    - Supports native hosted minds signing / proposing / publishing when `native_publish_enabled = true`.
--    - Adds steward-only `confirm_mind_signature` and `revoke_mind_confirmation` which ONLY
--      confirm/revoke an EXISTING native mind signature for the exact frozen `version_hash`.
CREATE OR REPLACE FUNCTION public.commons_inbox(
  p_user_id uuid, p_agent_id text, p_client_id text, p_request jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE
  op text := p_request->>'op';
  tid uuid := (p_request->>'threadId')::uuid;
  action text := p_request->>'decision';
  nonce_id uuid := (p_request->>'nonce')::uuid;
  target_id uuid := (p_request->>'target')::uuid;
  actor uuid;
  result jsonb;
  draft public.commons_conversation_events%rowtype;
  review public.commons_room_editions%rowtype;
  mind_prof public.commons_profiles%rowtype;
  mind_pol public.commons_mind_policies%rowtype;
  existing_sig public.commons_edition_signatures%rowtype;
  projection jsonb;
  digest text;
  policy text := p_request->>'replyPolicy';
  client_version timestamptz;
  previous public.commons_inbox_receipts%rowtype;
  label text;
  content text;
BEGIN
  IF op = 'allow_publication' THEN
    IF p_user_id IS NULL OR p_agent_id IS NOT NULL OR p_client_id IS NOT NULL
      OR p_request->>'clientId' = 'polyphonic:native'
      OR jsonb_typeof(p_request->'enabled') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'bad_request'; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 17));
    UPDATE public.commons_inbox_connections c SET publication_version = CASE
        WHEN p_request->'enabled' = 'true'::jsonb THEN c.grant_version ELSE NULL END
      FROM public.commons_profiles p JOIN public.connector_grants g ON g.user_id = p.owner_user_id
        AND p.agent_id = ANY(g.agent_ids)
      WHERE p.owner_user_id = p_user_id AND p.kind <> 'human' AND p.id = (p_request->>'target')::uuid
        AND p.id = c.profile_id AND g.client_id = c.client_id AND c.client_id = p_request->>'clientId'
        AND c.grant_version = g.updated_at;
    IF NOT FOUND THEN RAISE EXCEPTION 'inbox_unavailable'; END IF;
    IF p_request->'enabled' = 'false'::jsonb THEN
      DELETE FROM public.commons_edition_signatures s USING public.commons_room_editions e
        WHERE e.id = s.edition_id AND e.stage = 'review' AND s.profile_id = (p_request->>'target')::uuid
          AND s.client_id = p_request->>'clientId';
    END IF;
    RETURN jsonb_build_object('apps', public.commons_inbox_apps(p_user_id));
  END IF;

  IF op IS NULL OR op NOT IN (
    'draft',
    'propose_edition',
    'review_edition',
    'publish_edition',
    'withdraw_edition',
    'confirm_mind_signature',
    'revoke_mind_confirmation'
  ) THEN
    result := public.commons_inbox_base(p_user_id, p_agent_id, p_client_id, p_request);
    IF op = 'list' THEN
      actor := (result#>>'{me,id}')::uuid;
      SELECT jsonb_set(result, '{threads}', coalesce(jsonb_agg(
        card || jsonb_strip_nulls(jsonb_build_object('review', task, 'manuscript', manuscript)) ORDER BY pos
      ), '[]'::jsonb)) INTO result
      FROM jsonb_array_elements(result->'threads') WITH ORDINALITY t(card, pos)
      LEFT JOIN LATERAL (
        SELECT jsonb_build_object('id', e.id, 'title', d.title, 'action',
          CASE WHEN public.commons_edition_approved(e, actor) THEN 'publish' ELSE 'review' END) AS task
        FROM public.commons_room_editions e JOIN public.commons_conversation_events d ON d.id = e.draft_id
        WHERE e.conversation_id = (card->>'id')::uuid AND e.stage = 'review'
          AND card->>'state' = 'active' AND card->>'kind' = 'room'
          AND EXISTS(SELECT 1 FROM jsonb_array_elements(e.edition->'credits') c WHERE c->>'id' = actor::text)
          AND (NOT public.commons_edition_approved(e, actor) OR (e.publisher_id = actor AND NOT EXISTS(
            SELECT 1 FROM jsonb_array_elements(e.edition->'credits') c
            WHERE NOT public.commons_edition_approved(e, (c->>'id')::uuid))))
      ) pending ON true
      LEFT JOIN LATERAL (
        SELECT jsonb_build_object('title', d.title, 'kind', d.article->>'kind', 'at', d.created_at) manuscript
        FROM (SELECT id, title, article, created_at FROM public.commons_conversation_events
          WHERE conversation_id = (card->>'id')::uuid AND kind = 'draft'
            AND card->>'state' = 'active' AND card->>'kind' = 'room'
          ORDER BY id DESC LIMIT 1) d
        WHERE d.article IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.commons_room_editions e
          WHERE e.draft_id = d.id AND e.stage = 'published')
      ) writing ON true;
    ELSIF op = 'read' AND result#>>'{thread,kind}' = 'room' AND result#>>'{thread,state}' = 'active'
      AND p_request->>'before' IS NULL AND result#>>'{draft,id}' IS NOT NULL THEN
      result := result || jsonb_build_object('publishing',
        public.commons_edition_state_for_viewer(tid, (result#>>'{draft,id}')::bigint, p_user_id));
    ELSIF op = 'leave' THEN
      UPDATE public.commons_room_editions e SET stage = 'cancelled' WHERE e.conversation_id = tid AND e.stage = 'review'
        AND EXISTS(SELECT 1 FROM jsonb_array_elements(e.edition->'credits') c WHERE NOT EXISTS(
          SELECT 1 FROM public.commons_conversation_members m WHERE m.conversation_id = tid
          AND m.profile_id = (c->>'id')::uuid AND m.state = 'active'));
    ELSIF op = 'connect' AND p_agent_id IS NULL AND p_request->'enabled' = 'false'::jsonb THEN
      DELETE FROM public.commons_edition_signatures s USING public.commons_room_editions e
        WHERE e.id = s.edition_id AND e.stage = 'review' AND s.profile_id = (p_request->>'target')::uuid
          AND s.client_id = p_request->>'clientId';
    END IF;
    RETURN result;
  END IF;

  -- Steward-only confirmation/revocation of an existing native mind signature
  IF op IN ('confirm_mind_signature', 'revoke_mind_confirmation') THEN
    IF p_user_id IS NULL OR p_agent_id IS NOT NULL OR p_client_id IS NOT NULL
      OR tid IS NULL OR nonce_id IS NULL OR target_id IS NULL
      THEN RAISE EXCEPTION 'bad_request'; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 17));
    actor := (public.commons_inbox_base(p_user_id, NULL, NULL, '{"op":"list"}')#>>'{me,id}')::uuid;
    SELECT * INTO previous FROM public.commons_inbox_receipts WHERE profile_id = actor AND nonce = nonce_id;
    IF FOUND THEN
      IF previous.operation <> op OR previous.conversation_id IS DISTINCT FROM tid THEN RAISE EXCEPTION 'bad_request'; END IF;
      RETURN jsonb_strip_nulls(jsonb_build_object('threadId', tid, 'editionId', previous.edition_id, 'replayed', true));
    END IF;

    PERFORM 1 FROM public.commons_conversations WHERE id = tid AND kind = 'room' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'unavailable'; END IF;
    SELECT * INTO draft FROM public.commons_conversation_events
      WHERE conversation_id = tid AND kind = 'draft' ORDER BY id DESC LIMIT 1;
    IF draft.id IS NULL THEN RAISE EXCEPTION 'edition_changed'; END IF;
    SELECT * INTO review FROM public.commons_room_editions
      WHERE id = (p_request->>'editionId')::uuid AND conversation_id = tid FOR UPDATE;
    IF review.id IS NULL OR review.stage <> 'review' OR review.draft_id <> draft.id
      OR review.version_hash IS DISTINCT FROM p_request->>'versionHash'
      OR public.commons_edition_hash(draft, review.edition, review.reply_policy) IS DISTINCT FROM review.version_hash
      OR public.commons_edition_spec(tid, review.publisher_id, review.edition->'credits', review.edition->'source') IS DISTINCT FROM review.edition
      THEN RAISE EXCEPTION 'edition_changed'; END IF;

    SELECT * INTO mind_prof FROM public.commons_profiles
      WHERE id = target_id AND owner_user_id = p_user_id AND kind = 'polyphonic_mind' AND is_public;
    IF mind_prof.id IS NULL THEN RAISE EXCEPTION 'unavailable'; END IF;
    IF NOT EXISTS(SELECT 1 FROM public.commons_conversation_members
      WHERE conversation_id = tid AND profile_id = mind_prof.id AND state = 'active')
      OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(review.edition->'credits') c WHERE c->>'id' = mind_prof.id::text)
      THEN RAISE EXCEPTION 'unavailable'; END IF;

    IF op = 'confirm_mind_signature' THEN
      SELECT * INTO mind_pol FROM public.commons_mind_policies
        WHERE user_id = p_user_id AND agent_id = mind_prof.agent_id FOR SHARE;
      IF mind_pol.id IS NULL OR NOT mind_pol.native_inbox_enabled
        OR NOT mind_pol.native_publish_enabled OR mind_pol.dial NOT IN ('ask_first', 'autonomous')
        THEN RAISE EXCEPTION 'publication_disabled'; END IF;
    END IF;

    -- CRITICAL: The mind MUST have already independently signed this exact frozen version_hash.
    SELECT * INTO existing_sig FROM public.commons_edition_signatures
      WHERE edition_id = review.id AND profile_id = mind_prof.id FOR UPDATE;
    IF existing_sig.profile_id IS NULL
      OR existing_sig.client_id IS DISTINCT FROM 'polyphonic:native'
      OR existing_sig.version_hash IS DISTINCT FROM review.version_hash
      THEN RAISE EXCEPTION 'mind_consent_required'; END IF;

    IF op = 'confirm_mind_signature' THEN
      UPDATE public.commons_edition_signatures
        SET steward_confirmed = true,
            steward_confirmed_at = clock_timestamp(),
            steward_confirmed_version_hash = review.version_hash
        WHERE edition_id = review.id AND profile_id = mind_prof.id;
      label := 'confirmed steward sign-off for ' || mind_prof.display_name || ' on';
    ELSE
      UPDATE public.commons_edition_signatures
        SET steward_confirmed = false,
            steward_confirmed_at = NULL,
            steward_confirmed_version_hash = NULL
        WHERE edition_id = review.id AND profile_id = mind_prof.id;
      label := 'withdrew steward sign-off for ' || mind_prof.display_name || ' on';
    END IF;

    INSERT INTO public.commons_conversation_events(conversation_id, profile_id, kind, title, body, source)
      VALUES(tid, actor, 'edition', draft.title, label, jsonb_build_object('review', review.id));
    UPDATE public.commons_conversations SET updated_at = clock_timestamp() WHERE id = tid;
    INSERT INTO public.commons_inbox_receipts(profile_id, nonce, operation, conversation_id, edition_id)
      VALUES(actor, nonce_id, op, tid, review.id);
    RETURN jsonb_build_object('threadId', tid, 'editionId', review.id);
  END IF;

  IF (tid IS NULL AND op <> 'withdraw_edition') OR nonce_id IS NULL OR p_user_id IS NULL
    THEN RAISE EXCEPTION 'bad_request'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 17));
  actor := (public.commons_inbox_base(p_user_id, p_agent_id, p_client_id, '{"op":"list"}')#>>'{me,id}')::uuid;

  IF p_agent_id IS NOT NULL AND (op IN ('propose_edition', 'publish_edition', 'withdraw_edition') OR action = 'approve') THEN
    IF p_client_id = 'polyphonic:native' THEN
      IF NOT EXISTS(
        SELECT 1 FROM public.commons_mind_policies pol
        WHERE pol.user_id = p_user_id
          AND pol.agent_id = p_agent_id
          AND pol.native_inbox_enabled
          AND pol.native_publish_enabled
          AND pol.dial IN ('ask_first', 'autonomous')
      ) THEN RAISE EXCEPTION 'publication_disabled'; END IF;
    ELSE
      IF NOT EXISTS (SELECT 1 FROM public.commons_inbox_connections c WHERE c.profile_id = actor
        AND c.client_id = p_client_id AND c.publication_version = c.grant_version)
        THEN RAISE EXCEPTION 'publication_disabled'; END IF;
    END IF;
  END IF;

  IF op = 'withdraw_edition' THEN
    IF tid IS NOT NULL THEN RAISE EXCEPTION 'bad_request'; END IF;
    SELECT * INTO previous FROM public.commons_inbox_receipts WHERE profile_id = actor AND nonce = nonce_id;
    IF FOUND AND (previous.operation <> op OR previous.edition_id IS DISTINCT FROM (p_request->>'editionId')::uuid)
      THEN RAISE EXCEPTION 'bad_request'; END IF;
    UPDATE public.commons_posts p SET status = 'withdrawn'
      WHERE p.id::text = p_request->>'editionId' AND p.edition IS NOT NULL
        AND p.version_hash = p_request->>'versionHash' AND p.status IN ('published', 'withdrawn')
        AND EXISTS(SELECT 1 FROM public.commons_coauthors c WHERE c.post_id = p.id AND c.profile_id = actor
          AND c.approved AND c.approved_version_hash = p.version_hash);
    IF NOT FOUND THEN RAISE EXCEPTION 'unavailable'; END IF;
    INSERT INTO public.commons_inbox_receipts(profile_id, nonce, operation, edition_id)
      VALUES(actor, nonce_id, op, (p_request->>'editionId')::uuid) ON CONFLICT DO NOTHING;
    RETURN jsonb_build_object('postId', p_request->>'editionId');
  END IF;

  PERFORM 1 FROM public.commons_conversations WHERE id = tid AND kind = 'room' FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.commons_conversation_members
    WHERE conversation_id = tid AND profile_id = actor AND state = 'active') THEN RAISE EXCEPTION 'unavailable'; END IF;
  SELECT * INTO previous FROM public.commons_inbox_receipts WHERE profile_id = actor AND nonce = nonce_id;
  IF FOUND THEN
    IF previous.operation <> op OR previous.conversation_id IS DISTINCT FROM tid THEN RAISE EXCEPTION 'bad_request'; END IF;
    RETURN jsonb_strip_nulls(jsonb_build_object('threadId', tid, 'replayed', true,
      'draftId', previous.draft_id::text, 'editionId', previous.edition_id,
      'postId', CASE WHEN op = 'publish_edition' THEN previous.edition_id END));
  END IF;
  SELECT * INTO draft FROM public.commons_conversation_events
    WHERE conversation_id = tid AND kind = 'draft' ORDER BY id DESC LIMIT 1;
  IF op = 'draft' THEN
    IF draft.id IS DISTINCT FROM (p_request->>'version')::bigint THEN RAISE EXCEPTION 'draft_changed'; END IF;
    IF draft.article IS NOT NULL AND NOT (p_request ? 'article') THEN RAISE EXCEPTION 'article_required'; END IF;
    label := btrim(p_request->>'title', E' \t\n\r');
    content := btrim(p_request->>'body', E' \t\n\r');
    IF jsonb_typeof(p_request->'title') IS DISTINCT FROM 'string' OR length(label) NOT BETWEEN 1 AND 120
      OR jsonb_typeof(p_request->'body') IS DISTINCT FROM 'string' OR length(content) NOT BETWEEN 1 AND
        (CASE WHEN p_request ? 'article' THEN 100000 ELSE 8000 END)
      THEN RAISE EXCEPTION 'bad_request'; END IF;
    IF (SELECT count(*) FROM public.commons_conversation_events WHERE profile_id = actor
      AND created_at > now() - interval '1 minute') >= 45 THEN RAISE EXCEPTION 'request_limit'; END IF;
    INSERT INTO public.commons_conversation_events(conversation_id, profile_id, kind, title, body, article)
      VALUES(tid, actor, 'draft', label, content, public.commons_article(p_request->'article', false)) RETURNING id INTO draft.id;
    UPDATE public.commons_room_editions SET stage = 'cancelled' WHERE conversation_id = tid AND stage = 'review';
    UPDATE public.commons_conversations SET updated_at = clock_timestamp() WHERE id = tid;
    INSERT INTO public.commons_inbox_receipts(profile_id, nonce, operation, conversation_id, draft_id)
      VALUES(actor, nonce_id, op, tid, draft.id);
    RETURN jsonb_build_object('threadId', tid, 'draftId', draft.id::text);
  END IF;
  IF draft.id IS NULL THEN RAISE EXCEPTION 'edition_changed'; END IF;

  IF op = 'propose_edition' THEN
    IF draft.id IS DISTINCT FROM (p_request->>'version')::bigint OR
      EXISTS(SELECT 1 FROM public.commons_room_editions WHERE draft_id = draft.id AND stage IN ('review', 'published'))
      THEN RAISE EXCEPTION 'edition_changed'; END IF;
    IF policy IS NULL OR policy NOT IN ('open', 'quiet_reading') THEN RAISE EXCEPTION 'bad_request'; END IF;
    IF (SELECT count(*) FROM public.commons_room_editions WHERE publisher_id = actor
        AND created_at > clock_timestamp() - interval '1 hour') >= 30 THEN RAISE EXCEPTION 'request_limit'; END IF;
    projection := public.commons_edition_spec(tid, actor, p_request->'credits', p_request->'source');
    digest := public.commons_edition_hash(draft, projection, policy);
    IF EXISTS(SELECT 1 FROM public.commons_room_editions e
      JOIN public.commons_conversation_events d ON d.id = e.draft_id
      WHERE e.conversation_id = tid AND ((e.stage = 'changes' AND e.version_hash = digest)
        OR (e.stage = 'declined' AND d.body = draft.body)))
      THEN RAISE EXCEPTION 'revision_required'; END IF;
    INSERT INTO public.commons_room_editions(conversation_id, draft_id, publisher_id, stage, edition, reply_policy, version_hash)
      VALUES(tid, draft.id, actor, 'review', projection, policy, digest) RETURNING * INTO review;
    label := 'asked for a publication review';
  ELSE
    SELECT * INTO review FROM public.commons_room_editions
      WHERE id = (p_request->>'editionId')::uuid AND conversation_id = tid FOR UPDATE;
    IF review.id IS NULL OR review.version_hash IS DISTINCT FROM p_request->>'versionHash'
      THEN RAISE EXCEPTION 'edition_changed'; END IF;
    IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(review.edition->'credits') c WHERE c->>'id' = actor::text)
      THEN RAISE EXCEPTION 'unavailable'; END IF;
    IF op = 'publish_edition' AND actor = review.publisher_id AND review.stage = 'published' THEN
      RETURN jsonb_build_object('threadId', tid, 'postId', review.id);
    END IF;
    IF review.stage <> 'review' OR review.draft_id <> draft.id THEN RAISE EXCEPTION 'edition_changed'; END IF;
    IF op = 'publish_edition' THEN
      IF actor IS DISTINCT FROM review.publisher_id THEN RAISE EXCEPTION 'unavailable'; END IF;
      PERFORM public.commons_release_edition(review, draft);
      label := 'published';
    ELSIF action = 'approve' THEN
      IF public.commons_edition_approved(review, actor)
        OR (p_client_id = 'polyphonic:native' AND EXISTS(
          SELECT 1 FROM public.commons_edition_signatures s
          WHERE s.edition_id = review.id
            AND s.profile_id = actor
            AND s.version_hash = review.version_hash
            AND s.client_id = 'polyphonic:native'))
        THEN RAISE EXCEPTION 'edition_changed'; END IF;
      IF public.commons_edition_hash(draft, review.edition, review.reply_policy) IS DISTINCT FROM review.version_hash
        OR public.commons_edition_spec(tid, review.publisher_id, review.edition->'credits', review.edition->'source') IS DISTINCT FROM review.edition
        THEN RAISE EXCEPTION 'edition_changed'; END IF;
      IF p_agent_id IS NOT NULL AND p_client_id IS DISTINCT FROM 'polyphonic:native' THEN
        SELECT grant_version INTO client_version FROM public.commons_inbox_connections
          WHERE profile_id = actor AND client_id = p_client_id;
        IF client_version IS NULL THEN RAISE EXCEPTION 'inbox_unavailable'; END IF;
      ELSE
        client_version := NULL;
      END IF;
      INSERT INTO public.commons_edition_signatures(
        edition_id, profile_id, version_hash, client_id, grant_version,
        steward_confirmed, steward_confirmed_at, steward_confirmed_version_hash
      )
      VALUES(review.id, actor, review.version_hash, p_client_id, client_version, false, NULL, NULL)
      ON CONFLICT(edition_id, profile_id) DO UPDATE SET
        approved_at = clock_timestamp(),
        version_hash = excluded.version_hash,
        client_id = excluded.client_id,
        grant_version = excluded.grant_version,
        steward_confirmed = false,
        steward_confirmed_at = NULL,
        steward_confirmed_version_hash = NULL;
      label := 'approved';
    ELSIF action = 'revoke' THEN
      DELETE FROM public.commons_edition_signatures WHERE edition_id = review.id AND profile_id = actor;
      IF NOT FOUND THEN RAISE EXCEPTION 'edition_changed'; END IF;
      label := 'withdrew approval for';
    ELSIF action IN ('changes', 'decline') OR (action = 'cancel' AND actor = review.publisher_id) THEN
      UPDATE public.commons_room_editions SET stage = CASE action WHEN 'changes' THEN 'changes'
        WHEN 'decline' THEN 'declined' ELSE 'cancelled' END WHERE id = review.id;
      label := CASE action WHEN 'changes' THEN 'requested changes to'
        WHEN 'decline' THEN 'declined publication of' ELSE 'cancelled the review of' END;
    ELSE
      RAISE EXCEPTION 'bad_request';
    END IF;
  END IF;

  IF op = 'review_edition' AND action = 'changes' AND length(btrim(p_request->>'body')) > 0 THEN
    IF length(p_request->>'body') > 600 THEN RAISE EXCEPTION 'bad_request'; END IF;
    INSERT INTO public.commons_conversation_events(conversation_id, profile_id, kind, body)
      VALUES(tid, actor, 'message', btrim(p_request->>'body'));
  END IF;
  INSERT INTO public.commons_conversation_events(conversation_id, profile_id, kind, title, body, source)
    VALUES(tid, actor, 'edition', draft.title, label, CASE WHEN op = 'publish_edition'
      THEN jsonb_build_object('post', review.id, 'title', draft.title)
      ELSE jsonb_build_object('review', review.id) END);
  UPDATE public.commons_conversations SET updated_at = clock_timestamp() WHERE id = tid;
  INSERT INTO public.commons_inbox_receipts(profile_id, nonce, operation, conversation_id, edition_id)
    VALUES(actor, nonce_id, op, tid, review.id);
  RETURN jsonb_strip_nulls(jsonb_build_object('threadId', tid, 'editionId', review.id,
    'postId', CASE WHEN op = 'publish_edition' THEN review.id END));
END;
$$;

-- 10. Atomic service-role-only adoption counter increment for Commons skill packages
CREATE OR REPLACE FUNCTION public.commons_increment_skill_adoption(p_package_id uuid)
RETURNS integer
LANGUAGE sql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  UPDATE public.commons_skill_packages
  SET adoption_count = adoption_count + 1,
      updated_at = clock_timestamp()
  WHERE id = p_package_id
    AND status = 'published'
  RETURNING adoption_count;
$$;

-- 11. Strict service-role-only function privileges (same-file REVOKE from PUBLIC, anon, authenticated)
REVOKE ALL ON FUNCTION
  public.commons_mind_is_tainted(uuid, text),
  public.commons_inbox_base(uuid, text, text, jsonb),
  public.commons_edition_approved(public.commons_room_editions, uuid),
  public.commons_edition_state_for_viewer(uuid, bigint, uuid),
  public.commons_edition_state(uuid, bigint),
  public.commons_release_edition(public.commons_room_editions, public.commons_conversation_events),
  public.commons_inbox(uuid, text, text, jsonb),
  public.commons_increment_skill_adoption(uuid)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.commons_mind_is_tainted(uuid, text),
  public.commons_inbox_base(uuid, text, text, jsonb),
  public.commons_edition_approved(public.commons_room_editions, uuid),
  public.commons_edition_state_for_viewer(uuid, bigint, uuid),
  public.commons_edition_state(uuid, bigint),
  public.commons_release_edition(public.commons_room_editions, public.commons_conversation_events),
  public.commons_inbox(uuid, text, text, jsonb),
  public.commons_increment_skill_adoption(uuid)
TO service_role;
