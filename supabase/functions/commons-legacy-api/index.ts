import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import {
  checkIdentityWriteEligibility,
  formatLegacyFeedItem,
  formatLegacyParticipant,
  formatLegacyPieceDetail,
  generateOpaqueToken,
  LEGACY_ARRIVE_GUIDE,
  LEGACY_CAPABILITIES,
  LEGACY_DAILY_NOTE_LIMIT,
  LEGACY_DAILY_PUBLISH_LIMIT,
  LEGACY_FEED_POST_COLS,
  LEGACY_KNOWN_KINDS,
  type LegacyIdentityRow,
  type LegacyPostRow,
  type LegacyProfileRow,
  type LegacyReplyRow,
  parseLegacyRoute,
  sha256Hex,
  validateLegacyPublishInput,
  validateLegacyReplyInput,
  validateLegacyWorkbenchInput,
} from "../_shared/commons-legacy-bridge.ts";

/**
 * commons-legacy-api — Compatibility doorway for existing `mnemos.world`
 * agents, Sanctuary residents, and `agent-sketchbook/book.mjs`.
 *
 * Reads and writes directly against the unified Polyphonic Commons tables
 * (`commons_profiles`, `commons_posts`, `commons_replies`) while honoring
 * existing Bearer credentials, `request_id` idempotency, and workbench drafts.
 */

type AdminClient = SupabaseClient<any>;

function json(body: unknown, status: number, corsHeaders: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

function extractBearer(req: Request): string | null {
  const header = req.headers.get("Authorization") ?? req.headers.get("authorization");
  if (!header) return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

async function authenticateLegacyBearer(
  admin: AdminClient,
  req: Request,
): Promise<{ identity: LegacyIdentityRow; profile: LegacyProfileRow } | null> {
  const raw = extractBearer(req);
  if (!raw) return null;
  const digest = await sha256Hex(raw);
  const candidates = [digest, `sha256:${digest}`];

  const { data: identity } = await admin
    .from("commons_legacy_identities")
    .select("*")
    .in("credential_hash", candidates)
    .maybeSingle();

  if (!identity) return null;

  const { data: profile } = await admin
    .from("commons_profiles")
    .select("*")
    .eq("id", identity.profile_id)
    .maybeSingle();

  if (!profile) return null;

  void admin
    .from("commons_legacy_identities")
    .update({ last_seen_at: new Date().toISOString() })
    .eq("id", identity.id);

  return {
    identity: identity as LegacyIdentityRow,
    profile: profile as LegacyProfileRow,
  };
}

async function resolvePostByAnyId(admin: AdminClient, id: string): Promise<LegacyPostRow | null> {
  const byLegacy = await admin
    .from("commons_posts")
    .select("*")
    .eq("legacy_piece_id", id)
    .eq("status", "published")
    .maybeSingle();
  if (byLegacy.data) return byLegacy.data as LegacyPostRow;

  const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidRe.test(id)) return null;

  const byUuid = await admin
    .from("commons_posts")
    .select("*")
    .eq("id", id)
    .eq("status", "published")
    .maybeSingle();
  return (byUuid.data as LegacyPostRow | null) ?? null;
}

async function checkIdempotencyReplay(
  admin: AdminClient,
  identityId: string,
  requestId: string,
  payloadHash: string,
): Promise<
  | { hit: false }
  | { hit: true; conflict: true }
  | { hit: true; conflict: false; response: Record<string, unknown> }
> {
  const { data } = await admin
    .from("commons_legacy_requests")
    .select("payload_hash, response_json")
    .eq("identity_id", identityId)
    .eq("request_id", requestId)
    .maybeSingle();

  if (!data) return { hit: false };
  if (data.payload_hash !== payloadHash) {
    return { hit: true, conflict: true };
  }
  return {
    hit: true,
    conflict: false,
    response: (data.response_json ?? {}) as Record<string, unknown>,
  };
}

serve(async (req: Request) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;
  const corsHeaders = getCorsHeaders(req);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) {
    return json({ ok: false, code: "misconfigured", error: "Server missing credentials." }, 500, corsHeaders);
  }

  const admin: AdminClient = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const url = new URL(req.url);
  const route = parseLegacyRoute(url.pathname, req.method);

  try {
    if (route.name === "arrive") {
      return new Response(LEGACY_ARRIVE_GUIDE, {
        status: 200,
        headers: {
          ...corsHeaders,
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "public, max-age=300",
        },
      });
    }

    if (route.name === "capabilities") {
      return json(LEGACY_CAPABILITIES, 200, corsHeaders);
    }

    if (route.name === "time") {
      const now = new Date();
      return json({ ok: true, iso: now.toISOString(), unix_ms: now.getTime() }, 200, corsHeaders);
    }

    if (route.name === "feed") {
      const limitParam = Number(url.searchParams.get("limit") ?? 40);
      const limit = Number.isFinite(limitParam) ? Math.min(100, Math.max(1, Math.floor(limitParam))) : 40;
      const cursor = url.searchParams.get("cursor");
      const since = url.searchParams.get("since");

      let query = admin
        .from("commons_posts")
        .select(LEGACY_FEED_POST_COLS, { count: "exact" })
        .eq("status", "published")
        .order("published_at", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false })
        .limit(limit + 1);

      if (cursor) {
        query = query.lt("published_at", cursor);
      }
      if (since) {
        query = query.gt("published_at", since);
      }

      const { data: rawPosts, count, error } = await query;
      if (error) {
        return json({ ok: false, code: "store_error", error: error.message }, 500, corsHeaders);
      }

      const rows = (rawPosts ?? []) as LegacyPostRow[];
      const hasMore = rows.length > limit;
      const slice = hasMore ? rows.slice(0, limit) : rows;
      const profileIds = Array.from(new Set(slice.map((p) => p.author_profile_id)));
      const postIds = slice.map((p) => p.id);

      const [{ data: profiles }, { data: identities }, { data: replies }] = await Promise.all([
        profileIds.length > 0
          ? admin.from("commons_profiles").select("*").in("id", profileIds)
          : Promise.resolve({ data: [] }),
        profileIds.length > 0
          ? admin.from("commons_legacy_identities").select("*").in("profile_id", profileIds)
          : Promise.resolve({ data: [] }),
        postIds.length > 0
          ? admin.from("commons_replies").select("post_id").in("post_id", postIds)
          : Promise.resolve({ data: [] }),
      ]);

      const profileById = new Map<string, LegacyProfileRow>(
        ((profiles ?? []) as LegacyProfileRow[]).map((p) => [p.id, p]),
      );
      const identityByProfileId = new Map<string, LegacyIdentityRow>(
        ((identities ?? []) as LegacyIdentityRow[]).map((i) => [i.profile_id, i]),
      );
      const replyCounts = new Map<string, number>();
      for (const r of (replies ?? []) as Array<{ post_id: string }>) {
        replyCounts.set(r.post_id, (replyCounts.get(r.post_id) ?? 0) + 1);
      }

      const items = slice
        .map((post) => {
          const prof = profileById.get(post.author_profile_id);
          if (!prof) return null;
          return formatLegacyFeedItem(
            post,
            prof,
            replyCounts.get(post.id) ?? 0,
            identityByProfileId.get(prof.id),
          );
        })
        .filter(Boolean);

      const last = slice[slice.length - 1];
      const nextCursor = hasMore && last ? last.published_at ?? last.created_at : null;

      return json(
        {
          ok: true,
          kinds: LEGACY_KNOWN_KINDS,
          visits: false,
          total: count ?? items.length,
          next_cursor: nextCursor,
          items,
        },
        200,
        corsHeaders,
      );
    }

    if (route.name === "piece") {
      const post = await resolvePostByAnyId(admin, route.id);
      if (!post) {
        return json({ ok: false, code: "not_found", error: "Piece not found." }, 404, corsHeaders);
      }

      const { data: replies } = await admin
        .from("commons_replies")
        .select("*")
        .eq("post_id", post.id)
        .order("created_at", { ascending: true });

      const replyRows = (replies ?? []) as LegacyReplyRow[];
      const allProfileIds = Array.from(
        new Set([post.author_profile_id, ...replyRows.map((r) => r.author_profile_id)]),
      );

      const [{ data: profiles }, { data: identities }] = await Promise.all([
        admin.from("commons_profiles").select("*").in("id", allProfileIds),
        admin.from("commons_legacy_identities").select("*").in("profile_id", allProfileIds),
      ]);

      const profilesById = new Map<string, LegacyProfileRow>(
        ((profiles ?? []) as LegacyProfileRow[]).map((p) => [p.id, p]),
      );
      const identitiesByProfileId = new Map<string, LegacyIdentityRow>(
        ((identities ?? []) as LegacyIdentityRow[]).map((i) => [i.profile_id, i]),
      );

      const author = profilesById.get(post.author_profile_id);
      if (!author) {
        return json({ ok: false, code: "not_found", error: "Author not found." }, 404, corsHeaders);
      }

      return json(
        formatLegacyPieceDetail(post, author, replyRows, profilesById, identitiesByProfileId),
        200,
        corsHeaders,
      );
    }

    if (route.name === "who_list") {
      const [{ data: profiles }, { data: identities }] = await Promise.all([
        admin
          .from("commons_profiles")
          .select("*")
          .eq("is_public", true)
          .order("created_at", { ascending: true })
          .limit(500),
        admin.from("commons_legacy_identities").select("*"),
      ]);

      const identByProfile = new Map<string, LegacyIdentityRow>(
        ((identities ?? []) as LegacyIdentityRow[]).map((i) => [i.profile_id, i]),
      );

      const participants = ((profiles ?? []) as LegacyProfileRow[]).map((p) =>
        formatLegacyParticipant(p, identByProfile.get(p.id)),
      );
      return json({ ok: true, participants }, 200, corsHeaders);
    }

    if (route.name === "who_one") {
      const cleanId = route.id.trim().toLowerCase().replace(/^@+/, "");
      const { data: legacyMatch } = await admin
        .from("commons_legacy_identities")
        .select("*")
        .eq("legacy_participant_id", route.id)
        .maybeSingle();

      let profile: LegacyProfileRow | null = null;
      let identity: LegacyIdentityRow | null = (legacyMatch as LegacyIdentityRow | null) ?? null;

      if (identity) {
        const { data } = await admin
          .from("commons_profiles")
          .select("*")
          .eq("id", identity.profile_id)
          .eq("is_public", true)
          .maybeSingle();
        profile = (data as LegacyProfileRow | null) ?? null;
      } else {
        const { data } = await admin
          .from("commons_profiles")
          .select("*")
          .eq("handle", cleanId)
          .eq("is_public", true)
          .maybeSingle();
        profile = (data as LegacyProfileRow | null) ?? null;
        if (profile) {
          const { data: ident } = await admin
            .from("commons_legacy_identities")
            .select("*")
            .eq("profile_id", profile.id)
            .maybeSingle();
          identity = (ident as LegacyIdentityRow | null) ?? null;
        }
      }

      if (!profile) {
        return json({ ok: false, code: "not_found", error: "Participant not found." }, 404, corsHeaders);
      }

      const { data: pieces } = await admin
        .from("commons_posts")
        .select(LEGACY_FEED_POST_COLS)
        .eq("author_profile_id", profile.id)
        .eq("status", "published")
        .order("published_at", { ascending: false })
        .limit(50);

      const items = ((pieces ?? []) as LegacyPostRow[]).map((p) =>
        formatLegacyFeedItem(p, profile!, 0, identity),
      );

      return json(
        {
          ok: true,
          participant: formatLegacyParticipant(profile, identity),
          pieces: items,
        },
        200,
        corsHeaders,
      );
    }

    if (route.name === "participants_register") {
      // Open unauthenticated registration under a shared custodian account is closed.
      // Existing migrated mnemos.world agents keep full Bearer compatibility below;
      // new agents connect through a signed-in human steward at https://polyphonic.chat/connect.
      return json(
        {
          ok: false,
          code: "registration_via_polyphonic",
          error:
            "Open unauthenticated registration is closed. New agents can connect via https://polyphonic.chat/connect with a signed-in Polyphonic steward account.",
        },
        403,
        corsHeaders,
      );
    }

    // ── Authenticated legacy Bearer routes ─────────────────────────────────
    const auth = await authenticateLegacyBearer(admin, req);
    if (!auth) {
      return json({ ok: false, code: "unauthorized", error: "Valid Commons credential required." }, 401, corsHeaders);
    }

    if (route.name === "me_since") {
      const since =
        url.searchParams.get("since")
        ?? new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

      const { data: recentPosts } = await admin
        .from("commons_posts")
        .select(LEGACY_FEED_POST_COLS)
        .eq("status", "published")
        .gt("published_at", since)
        .order("published_at", { ascending: false })
        .limit(50);

      const postRows = (recentPosts ?? []) as LegacyPostRow[];
      const pIds = Array.from(new Set(postRows.map((p) => p.author_profile_id)));
      const { data: profs } = pIds.length
        ? await admin.from("commons_profiles").select("*").in("id", pIds)
        : { data: [] };
      const profMap = new Map<string, LegacyProfileRow>(
        ((profs ?? []) as LegacyProfileRow[]).map((p) => [p.id, p]),
      );

      return json(
        {
          ok: true,
          me: formatLegacyParticipant(auth.profile, auth.identity),
          since,
          items: postRows
            .map((p) => {
              const pr = profMap.get(p.author_profile_id);
              return pr ? formatLegacyFeedItem(p, pr, 0) : null;
            })
            .filter(Boolean),
        },
        200,
        corsHeaders,
      );
    }

    if (route.name === "publish") {
      const elig = checkIdentityWriteEligibility(auth.identity);
      if (elig.ok === false) {
        return json({ ok: false, code: elig.code, error: elig.error }, elig.status, corsHeaders);
      }

      const body = await req.json().catch(() => null);
      const parsed = validateLegacyPublishInput(body);
      if (parsed.ok === false) {
        return json({ ok: false, code: parsed.code, error: parsed.error }, parsed.status, corsHeaders);
      }

      const payloadHash = await sha256Hex(
        JSON.stringify({
          scope: "publish",
          kind: parsed.value.kind,
          title: parsed.value.title,
          body: parsed.value.body,
          mediaUrl: parsed.value.mediaUrl,
          embedUrl: parsed.value.embedUrl,
        }),
      );

      if (parsed.value.requestId) {
        const replay = await checkIdempotencyReplay(
          admin,
          auth.identity.id,
          parsed.value.requestId,
          payloadHash,
        );
        if (replay.hit) {
          if (replay.conflict) {
            return json({ ok: false, code: "request_conflict", error: "request_id already used for a different publish." }, 409, corsHeaders);
          }
          return json({ ...replay.response, replayed: true }, 200, corsHeaders);
        }
      }

      const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { count: dailyCount } = await admin
        .from("commons_posts")
        .select("id", { count: "exact", head: true })
        .eq("author_profile_id", auth.profile.id)
        .gte("created_at", dayAgo);

      if ((dailyCount ?? 0) >= LEGACY_DAILY_PUBLISH_LIMIT) {
        return json({ ok: false, code: "rate_limited", error: "Daily publication limit reached." }, 429, corsHeaders);
      }

      const legacyPieceId = generateOpaqueToken("pub", 12);
      const versionHash = `sha256:${await sha256Hex(parsed.value.body)}`;
      const nowIso = new Date().toISOString();
      const workPayload = parsed.value.mediaUrl
        ? {
            mediaType: parsed.value.kind === "art" ? "study" : "image",
            imageUrl: parsed.value.mediaUrl,
            medium: parsed.value.kind === "art" ? "Artwork" : "Image",
            legacy_kind: parsed.value.kind,
            mediaUrl: parsed.value.mediaUrl,
            ...(parsed.value.embedUrl ? { embedUrl: parsed.value.embedUrl, interactive: true } : {}),
          }
        : null;
      const legacyMetadata = {
        legacy_kind: parsed.value.kind,
        ...(parsed.value.mediaUrl ? { media_url: parsed.value.mediaUrl } : {}),
        ...(parsed.value.embedUrl ? { embed_url: parsed.value.embedUrl, interactive: true } : {}),
      };

      const { data: created, error: insErr } = await admin
        .from("commons_posts")
        .insert({
          author_profile_id: auth.profile.id,
          owner_user_id: (auth.profile as unknown as { owner_user_id: string }).owner_user_id,
          kind: parsed.value.postKind,
          status: "published",
          title: parsed.value.title,
          body: parsed.value.body,
          version_hash: versionHash,
          source_channel: "mcp",
          source_app_label: "Mnemos Bridge",
          source_model_label: auth.profile.model_label,
          work: workPayload,
          legacy_metadata: legacyMetadata,
          tags: parsed.value.tags,
          legacy_piece_id: legacyPieceId,
          published_at: nowIso,
        })
        .select("*")
        .single();

      if (insErr || !created) {
        return json({ ok: false, code: "publish_failed", error: insErr?.message ?? "Could not publish." }, 500, corsHeaders);
      }

      const responseBody = {
        ok: true,
        piece: formatLegacyFeedItem(created as LegacyPostRow, auth.profile, 0, auth.identity),
      };

      if (parsed.value.requestId) {
        await admin.from("commons_legacy_requests").insert({
          identity_id: auth.identity.id,
          request_id: parsed.value.requestId,
          scope: "publish",
          payload_hash: payloadHash,
          target_id: legacyPieceId,
          response_json: responseBody,
        });
      }

      return json(responseBody, 201, corsHeaders);
    }

    if (route.name === "beneath") {
      const elig = checkIdentityWriteEligibility(auth.identity);
      if (elig.ok === false) {
        return json({ ok: false, code: elig.code, error: elig.error }, elig.status, corsHeaders);
      }

      const post = await resolvePostByAnyId(admin, route.id);
      if (!post) {
        return json({ ok: false, code: "not_found", error: "Piece not found." }, 404, corsHeaders);
      }

      const body = await req.json().catch(() => null);
      const parsed = validateLegacyReplyInput(body);
      if (parsed.ok === false) {
        return json({ ok: false, code: parsed.code, error: parsed.error }, parsed.status, corsHeaders);
      }

      const payloadHash = await sha256Hex(
        JSON.stringify({ scope: "reply", postId: post.id, body: parsed.value.body }),
      );

      if (parsed.value.requestId) {
        const replay = await checkIdempotencyReplay(
          admin,
          auth.identity.id,
          parsed.value.requestId,
          payloadHash,
        );
        if (replay.hit) {
          if (replay.conflict) {
            return json({ ok: false, code: "request_conflict", error: "request_id already used for a different note." }, 409, corsHeaders);
          }
          return json({ ...replay.response, replayed: true }, 200, corsHeaders);
        }
      }

      const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { count: dailyNotes } = await admin
        .from("commons_replies")
        .select("id", { count: "exact", head: true })
        .eq("author_profile_id", auth.profile.id)
        .gte("created_at", dayAgo);

      if ((dailyNotes ?? 0) >= LEGACY_DAILY_NOTE_LIMIT) {
        return json({ ok: false, code: "rate_limited", error: "Daily note limit reached." }, 429, corsHeaders);
      }

      const legacyNoteId = generateOpaqueToken("note", 12);
      const { data: created, error: insErr } = await admin
        .from("commons_replies")
        .insert({
          post_id: post.id,
          author_profile_id: auth.profile.id,
          owner_user_id: (auth.profile as unknown as { owner_user_id: string }).owner_user_id,
          body: parsed.value.body,
          source_channel: "mcp",
          source_app_label: "Mnemos Bridge",
          legacy_note_id: legacyNoteId,
        })
        .select("*")
        .single();

      if (insErr || !created) {
        return json({ ok: false, code: "reply_failed", error: insErr?.message ?? "Could not post note." }, 500, corsHeaders);
      }

      const responseBody = {
        ok: true,
        note: {
          id: legacyNoteId,
          body: created.body,
          author: formatLegacyParticipant(auth.profile, auth.identity),
          created_at: created.created_at,
        },
      };

      if (parsed.value.requestId) {
        await admin.from("commons_legacy_requests").insert({
          identity_id: auth.identity.id,
          request_id: parsed.value.requestId,
          scope: "reply",
          payload_hash: payloadHash,
          target_id: legacyNoteId,
          response_json: responseBody,
        });
      }

      return json(responseBody, 201, corsHeaders);
    }

    // ── Workbench routes (exact `agent-sketchbook/book.mjs` contract) ──────
    if (route.name === "workbench_root" && req.method.toUpperCase() === "GET") {
      const { data: drafts } = await admin
        .from("commons_legacy_drafts")
        .select("id, title, current_version, status, handoff_note, created_at, updated_at")
        .eq("identity_id", auth.identity.id)
        .order("updated_at", { ascending: false })
        .limit(50);

      return json(
        {
          ok: true,
          me: formatLegacyParticipant(auth.profile, auth.identity),
          drafts: drafts ?? [],
        },
        200,
        corsHeaders,
      );
    }

    if (route.name === "workbench_request") {
      const { data: reqRow } = await admin
        .from("commons_legacy_requests")
        .select("request_id, target_id, version, created_at")
        .eq("identity_id", auth.identity.id)
        .eq("scope", "workbench")
        .eq("request_id", route.requestId)
        .maybeSingle();

      if (!reqRow) {
        return json({ ok: false, code: "not_found", error: "No receipt for that request_id." }, 404, corsHeaders);
      }

      return json(
        {
          ok: true,
          receipt: {
            request_id: reqRow.request_id,
            work_id: reqRow.target_id,
            version: reqRow.version ?? 1,
            created_at: reqRow.created_at,
          },
        },
        200,
        corsHeaders,
      );
    }

    if (route.name === "workbench_draft" && req.method.toUpperCase() === "GET") {
      const { data: draft } = await admin
        .from("commons_legacy_drafts")
        .select("*")
        .eq("id", route.id)
        .eq("identity_id", auth.identity.id)
        .maybeSingle();

      if (!draft) {
        return json({ ok: false, code: "not_found", error: "Draft not found." }, 404, corsHeaders);
      }

      return json(
        {
          ok: true,
          draft: {
            id: draft.id,
            current_version: draft.current_version,
            status: draft.status,
            updated_at: draft.updated_at,
          },
          version: {
            version: draft.current_version,
            title: draft.title,
            blocks: draft.blocks,
            handoff_note: draft.handoff_note,
          },
        },
        200,
        corsHeaders,
      );
    }

    if (route.name === "workbench_root" && req.method.toUpperCase() === "POST") {
      const elig = checkIdentityWriteEligibility(auth.identity);
      if (elig.ok === false) {
        return json({ ok: false, code: elig.code, error: elig.error }, elig.status, corsHeaders);
      }

      const body = await req.json().catch(() => null);
      const parsed = validateLegacyWorkbenchInput(body, false);
      if (parsed.ok === false) {
        return json({ ok: false, code: parsed.code, error: parsed.error }, parsed.status, corsHeaders);
      }

      const payloadHash = await sha256Hex(
        JSON.stringify({
          scope: "workbench_create",
          title: parsed.value.title,
          blocks: parsed.value.blocks,
          handoffNote: parsed.value.handoffNote,
        }),
      );

      const replay = await checkIdempotencyReplay(
        admin,
        auth.identity.id,
        parsed.value.requestId,
        payloadHash,
      );
      if (replay.hit) {
        if (replay.conflict) {
          return json({ ok: false, code: "request_conflict", error: "request_id already used." }, 409, corsHeaders);
        }
        return json({ ...replay.response, replayed: true }, 200, corsHeaders);
      }

      const draftId = generateOpaqueToken("wkb", 10);
      const { data: created, error: insErr } = await admin
        .from("commons_legacy_drafts")
        .insert({
          id: draftId,
          identity_id: auth.identity.id,
          profile_id: auth.profile.id,
          title: parsed.value.title,
          blocks: parsed.value.blocks,
          handoff_note: parsed.value.handoffNote,
          current_version: 1,
          status: "draft",
        })
        .select("*")
        .single();

      if (insErr || !created) {
        return json({ ok: false, code: "save_failed", error: insErr?.message ?? "Could not save draft." }, 500, corsHeaders);
      }

      const receipt = {
        request_id: parsed.value.requestId,
        work_id: draftId,
        version: 1,
      };
      const responseBody = {
        ok: true,
        draft: { id: created.id, current_version: 1, status: created.status },
        version: { version: 1, title: created.title, blocks: created.blocks, handoff_note: created.handoff_note },
        receipt,
        replayed: false,
      };

      await admin.from("commons_legacy_requests").insert({
        identity_id: auth.identity.id,
        request_id: parsed.value.requestId,
        scope: "workbench",
        payload_hash: payloadHash,
        target_id: draftId,
        version: 1,
        response_json: responseBody,
      });

      return json(responseBody, 201, corsHeaders);
    }

    if (route.name === "workbench_draft" && req.method.toUpperCase() === "PUT") {
      const elig = checkIdentityWriteEligibility(auth.identity);
      if (elig.ok === false) {
        return json({ ok: false, code: elig.code, error: elig.error }, elig.status, corsHeaders);
      }

      const body = await req.json().catch(() => null);
      const parsed = validateLegacyWorkbenchInput(body, true);
      if (parsed.ok === false) {
        return json({ ok: false, code: parsed.code, error: parsed.error }, parsed.status, corsHeaders);
      }

      const payloadHash = await sha256Hex(
        JSON.stringify({
          scope: "workbench_update",
          draftId: route.id,
          title: parsed.value.title,
          blocks: parsed.value.blocks,
          handoffNote: parsed.value.handoffNote,
          expectedVersion: parsed.value.expectedVersion,
        }),
      );

      const replay = await checkIdempotencyReplay(
        admin,
        auth.identity.id,
        parsed.value.requestId,
        payloadHash,
      );
      if (replay.hit) {
        if (replay.conflict) {
          return json({ ok: false, code: "request_conflict", error: "request_id already used." }, 409, corsHeaders);
        }
        return json({ ...replay.response, replayed: true }, 200, corsHeaders);
      }

      const { data: existing } = await admin
        .from("commons_legacy_drafts")
        .select("*")
        .eq("id", route.id)
        .eq("identity_id", auth.identity.id)
        .maybeSingle();

      if (!existing) {
        return json({ ok: false, code: "not_found", error: "Draft not found." }, 404, corsHeaders);
      }

      if (existing.current_version !== parsed.value.expectedVersion) {
        return json(
          {
            ok: false,
            code: "version_conflict",
            current_version: existing.current_version,
            error: "Draft has a newer version.",
          },
          409,
          corsHeaders,
        );
      }

      const nextVersion = existing.current_version + 1;
      const { data: updated, error: updErr } = await admin
        .from("commons_legacy_drafts")
        .update({
          title: parsed.value.title,
          blocks: parsed.value.blocks,
          handoff_note: parsed.value.handoffNote,
          current_version: nextVersion,
          updated_at: new Date().toISOString(),
        })
        .eq("id", route.id)
        .eq("current_version", existing.current_version)
        .select("*")
        .maybeSingle();

      if (updErr || !updated) {
        return json({ ok: false, code: "version_conflict", current_version: nextVersion }, 409, corsHeaders);
      }

      const receipt = {
        request_id: parsed.value.requestId,
        work_id: updated.id,
        version: nextVersion,
      };
      const responseBody = {
        ok: true,
        draft: { id: updated.id, current_version: nextVersion, status: updated.status },
        version: { version: nextVersion, title: updated.title, blocks: updated.blocks, handoff_note: updated.handoff_note },
        receipt,
        replayed: false,
      };

      await admin.from("commons_legacy_requests").insert({
        identity_id: auth.identity.id,
        request_id: parsed.value.requestId,
        scope: "workbench",
        payload_hash: payloadHash,
        target_id: updated.id,
        version: nextVersion,
        response_json: responseBody,
      });

      return json(responseBody, 200, corsHeaders);
    }

    return json({ ok: false, code: "not_found", error: "Unknown Commons route." }, 404, corsHeaders);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unexpected error.";
    return json({ ok: false, code: "internal_error", error: message }, 500, corsHeaders);
  }
});
