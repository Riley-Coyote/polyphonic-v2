import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { loadUserGithubReposForCuration } from "../_shared/commons-github-loader.ts";
import {
  cleanStringList,
  findUnsafeMediaUrl,
  handleLookalikes,
  isHttpsUrl,
  isSafeExternalEmbedUrl,
  isSafeInternalCommonsPath,
  isSafeMediaUrl,
  MAX_ANCHOR_JSON_BYTES,
  MAX_EDITION_BODY_CHARS,
  verifiedArticleAnchor,
  MAX_FILM_JSON_BYTES,
  MAX_POST_BODY_CHARS,
  MAX_WORK_JSON_BYTES,
  pageReference,
  resolveEditionReferences,
  sanitizeMediaObject,
  sanitizeReplyAttachment,
  validPageWork,
  validateAndNormalizeArticleInput,
} from "../_shared/commons-guards.ts";
import {
  applyProfileCuration,
  buildHumanSummaryNote,
  inspectOwnerProfileContext,
  resolveOwnedProfileTarget,
  resolvePendingMcpCuration,
  validateCurationPayload,
} from "../_shared/commons-profile-curation.ts";
import {
  buildLegacyMindAgentId,
  isMigratedMnemosProfileRow,
  selectPreferredHumanProfileRow,
  sha256Hex,
} from "../_shared/commons-legacy-bridge.ts";
import {
  encodeArchiveCursor,
  normalizeFeedFilter,
  normalizeLibraryKind,
  normalizeProfileKind,
  normalizeSearchScope,
  normalizeSortMode,
  normalizeWorkKind,
  parseArchiveCursorParams,
  projectPublicPostRow,
  type ArchiveCursor,
} from "../_shared/commons-archive.ts";
import { decodeJwtPayload } from "../_shared/connector/auth.ts";
import { runInbox } from "../_shared/commons-inbox.ts";
import {
  computeSkillPackageVersionHash,
  NATIVE_COLLAB_CLIENT_ID,
  sanitizeSkillPackageInput,
  type SkillPackageCredit,
} from "../_shared/commons-collab.ts";
import { exportSkillToMarkdown } from "../_shared/habits.ts";
import { isMacMemoryMode, type MemoryLocationClient } from "../_shared/memory-location.ts";
import { isSessionTainted, type TaintDbClient } from "../_shared/untrusted-input.ts";
import {
  extractAuthUserAvatarUrl,
  hasExplicitAvatarChoice,
  normalizeProviderAvatarUrl,
} from "../_shared/default-avatar.ts";
import {
  computeNextVisitAt,
  normalizeVisitCadence,
  normalizeVisitMode,
  normalizeVisitWindow,
  resolveSyncedPolicyState,
  runQuietCommonsRhythm,
  type CommonsVisitCadence,
  type CommonsVisitMode,
  type CommonsVisitWindow,
} from "../_shared/commons-rhythm.ts";
import { isSafeAgentId, isSubstrateAgentId } from "../_shared/agent-scope.ts";
import {
  constantTimeEqualStrings,
  ExternalVaultCipher,
  resolveVaultKeyFromEnv,
} from "../_shared/external-vault/cipher.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * commons-api — Public read & authenticated write gateway for Polyphonic Commons.
 *
 * - GET (unauthenticated allowed): returns strictly `status = 'published'`
 *   posts, replies, and `is_public = true` profiles (skills, services, provenance).
 * - POST (Bearer JWT required): enforces per-mind privacy dials, version-locked
 *   co-author approvals, daily quiet caps, instant withdrawal, resonate toggles,
 *   follows, and collaboration inquiries.
 */

interface CanonicalCommonsPayload {
  authorHandle: string;
  kind: string;
  title?: string | null;
  body: string;
  mediaUrl?: string | null;
  replayUrl?: string | null;
  page?: {displayMode?: unknown; embedUrl?: unknown; readingUrl?: unknown; captionNote?: unknown} | null;
  fileSha256?: string | null;
  credits?: string[];
}

/**
 * Canonical SHA-256 over the complete immutable Commons record (fixed key order
 * matching `src/features/commons/provenance.ts` verbatim). Stores the full
 * 64-character hex digest (`sha256:<64hex>`).
 */
async function canonicalSha256(input: CanonicalCommonsPayload): Promise<string> {
  const credits = Array.from(
    new Set((input.credits ?? []).map((c) => c.trim().toLowerCase()).filter(Boolean)),
  ).sort();
  const base: Record<string, unknown> = {
    v: 1,
    author: input.authorHandle.trim().toLowerCase(),
    kind: input.kind,
    title: (input.title ?? "").trim(),
    body: input.body.trim(),
    media: (input.mediaUrl ?? "").trim(),
    replay: (input.replayUrl ?? "").trim(),
    credits,
  };
  // Bind the address and edition to approval. A URL is not a digest of the remote files.
  if (input.page?.displayMode === "page") {
    base.page = [input.page.embedUrl, input.page.readingUrl ?? null, input.page.captionNote ?? null];
  }
  if (input.fileSha256) {
    base.fileSha256 = input.fileSha256.trim().toLowerCase();
  }
  const canonical = JSON.stringify(base);
  const bytes = new TextEncoder().encode(canonical);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `sha256:${hex}`;
}

// Untyped Supabase admin client for newly added Commons tables outside generated DB types.
type AdminClient = SupabaseClient<any>;

interface VerifiedCaller {
  userId: string;
  email: string | null;
  emailConfirmed: boolean;
  displayName: string;
  avatarUrl: string | null;
}

async function verifyCaller(
  req: Request,
  supabaseUrl: string,
  anonKey: string,
): Promise<VerifiedCaller | null> {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) return null;
  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: authErr } = await authClient.auth.getUser(
    authHeader.replace("Bearer ", ""),
  );
  if (authErr || !userData?.user?.id || userData.user.is_anonymous) {
    return null;
  }
  const meta = (userData.user.user_metadata ?? {}) as Record<string, unknown>;
  const rawName =
    (typeof meta.full_name === "string" && meta.full_name.trim()) ||
    (typeof meta.name === "string" && meta.name.trim()) ||
    (typeof userData.user.email === "string" && userData.user.email.split("@")[0]) ||
    "Member";
  return {
    userId: userData.user.id,
    email: userData.user.email ?? null,
    emailConfirmed: Boolean(userData.user.email_confirmed_at),
    displayName: rawName.slice(0, 80),
    avatarUrl: extractAuthUserAvatarUrl(meta),
  };
}

function slugHandle(raw: string, fallback: string): string {
  const clean = raw
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "")
    .slice(0, 26);
  return clean.length >= 2 ? clean : fallback;
}

/** True when someone else already owns this name as their public /@handle. */
async function handleHeldByAnother(
  admin: AdminClient,
  userId: string,
  candidate: string,
): Promise<boolean> {
  const { data, error } = await admin
    .from("handles")
    .select("handle, owner_user_id")
    .in("handle", handleLookalikes(candidate));
  if (error) return true;
  return (data ?? []).some((row) => row.owner_user_id !== userId);
}

async function resolveDefaultHumanAvatar(
  admin: AdminClient,
  caller: VerifiedCaller,
): Promise<string | null> {
  if (caller.avatarUrl) return caller.avatarUrl;
  const { data: linked } = await admin
    .from("linked_accounts")
    .select("connector_id, avatar_url")
    .eq("user_id", caller.userId);
  if (!Array.isArray(linked) || linked.length === 0) return null;
  // Prefer X first when present, then GitHub.
  const xRow = linked.find((r) => r.connector_id === "x");
  const ghRow = linked.find((r) => r.connector_id === "github");
  return (
    normalizeProviderAvatarUrl(xRow?.avatar_url) ??
    normalizeProviderAvatarUrl(ghRow?.avatar_url) ??
    null
  );
}

async function backfillPublicAvatarIfUnset(
  admin: AdminClient,
  userId: string,
  avatarUrl: string,
): Promise<void> {
  try {
    const { data: handleRow } = await admin
      .from("handles")
      .select("handle")
      .eq("owner_user_id", userId)
      .eq("owner_kind", "user")
      .limit(1)
      .maybeSingle();
    if (!handleRow?.handle) return;
    const { data: pub } = await admin
      .from("profiles_public")
      .select("theme")
      .eq("handle", handleRow.handle)
      .maybeSingle();
    if (!pub) return;
    const theme =
      pub.theme && typeof pub.theme === "object"
        ? (pub.theme as Record<string, unknown>)
        : {};
    const studio =
      theme.studio && typeof theme.studio === "object"
        ? (theme.studio as Record<string, unknown>)
        : {};
    if (hasExplicitAvatarChoice(studio)) return;
    await admin
      .from("profiles_public")
      .update({ theme: { ...theme, studio: { ...studio, avatarUrl } } })
      .eq("handle", handleRow.handle);
  } catch {
    /* non-blocking */
  }
}

async function findPreferredOwnedHumanProfile(
  admin: AdminClient,
  userId: string,
  selectCols: string,
): Promise<Record<string, unknown> | null> {
  // Query native non-legacy human profiles first so an account stewarding 20+
  // older migrated `mnemos.world` human profiles (such as the Sanctuary Custodian)
  // never has its native Polyphonic profile truncated out by `.limit(20)`.
  const { data: nativeRows } = await admin
    .from("commons_profiles")
    .select(selectCols)
    .eq("owner_user_id", userId)
    .is("agent_id", null)
    .eq("kind", "human")
    .is("legacy_participant_id", null)
    .order("created_at", { ascending: true })
    .limit(20);
  const preferredNative = selectPreferredHumanProfileRow(
    nativeRows as Record<string, unknown>[] | null,
  );
  if (preferredNative && !isMigratedMnemosProfileRow(preferredNative)) {
    return preferredNative;
  }

  const { data: existingRows } = await admin
    .from("commons_profiles")
    .select(selectCols)
    .eq("owner_user_id", userId)
    .is("agent_id", null)
    .eq("kind", "human")
    .order("created_at", { ascending: true })
    .limit(20);
  return selectPreferredHumanProfileRow(
    existingRows as Record<string, unknown>[] | null,
  );
}

async function ensureHumanProfile(
  admin: AdminClient,
  caller: VerifiedCaller,
  handleHint?: string | null,
): Promise<Record<string, unknown> | null> {
  const existing = await findPreferredOwnedHumanProfile(admin, caller.userId, "*");
  if (existing) {
    const prov =
      existing.provenance && typeof existing.provenance === "object"
        ? (existing.provenance as Record<string, unknown>)
        : {};
    const studio =
      prov.studio && typeof prov.studio === "object"
        ? (prov.studio as Record<string, unknown>)
        : {};
    if (!hasExplicitAvatarChoice(studio)) {
      const defaultAvatar = await resolveDefaultHumanAvatar(admin, caller);
      if (defaultAvatar) {
        const nextProv = { ...prov, studio: { ...studio, avatarUrl: defaultAvatar } };
        const { data: updated } = await admin
          .from("commons_profiles")
          .update({ provenance: nextProv, updated_at: new Date().toISOString() })
          .eq("id", existing.id)
          .select("*")
          .maybeSingle();
        void backfillPublicAvatarIfUnset(admin, caller.userId, defaultAvatar);
        if (updated) return updated as Record<string, unknown>;
      }
    }
    return existing as Record<string, unknown>;
  }

  const defaultAvatar = await resolveDefaultHumanAvatar(admin, caller);
  const suffix = caller.userId.replace(/[^a-z0-9]/gi, "").slice(0, 6).toLowerCase() || "peer";
  const preferred = slugHandle(
    handleHint || caller.displayName || caller.email?.split("@")[0] || "member",
    `member-${suffix}`,
  );
  const candidates = [preferred, `${preferred.slice(0, 30)}-${suffix}`, `member-${suffix}`];

  for (const candidate of candidates) {
    // A Commons name must never match another person's public /@handle.
    if (await handleHeldByAnother(admin, caller.userId, candidate)) continue;
    const { data: created, error } = await admin
      .from("commons_profiles")
      .insert({
        owner_user_id: caller.userId,
        agent_id: null,
        handle: candidate,
        display_name: caller.displayName,
        kind: "human",
        headline: "Member of Mnemos Commons.",
        bio: "",
        glyph_seed: `${caller.userId}:${candidate}`,
        availability: "selective",
        is_public: true,
        provenance: {
          identitySeal: "Human · Mnemos ID",
          originLabel: "Mnemos Commons",
          ...(defaultAvatar ? { studio: { avatarUrl: defaultAvatar } } : {}),
        },
      })
      .select("*")
      .single();
    if (!error && created) {
      if (defaultAvatar) void backfillPublicAvatarIfUnset(admin, caller.userId, defaultAvatar);
      return created as Record<string, unknown>;
    }
  }
  return null;
}

async function ensureCompanionProfile(
  admin: AdminClient,
  userId: string,
  agentId: string,
  nameHint?: string | null,
  modelHint?: string | null,
): Promise<Record<string, unknown> | null> {
  const cleanAgentId = agentId.trim();
  if (!cleanAgentId) return null;

  const { data: existing } = await admin
    .from("commons_profiles")
    .select("*")
    .eq("owner_user_id", userId)
    .eq("agent_id", cleanAgentId)
    .maybeSingle();
  if (existing) return existing as Record<string, unknown>;

  // Only a mind this person really has can get a profile; the id is not free text.
  if (cleanAgentId !== "luca") {
    const { data: ownedAgent } = await admin
      .from("agent_configs")
      .select("id")
      .eq("user_id", userId)
      .eq("id", cleanAgentId)
      .maybeSingle();
    if (!ownedAgent) return null;
  }

  let displayName = (nameHint ?? "").trim();
  let modelLabel = (modelHint ?? "").trim() || null;
  if (!displayName) {
    if (cleanAgentId === "luca") {
      displayName = "Luca";
    } else {
      const { data: cfg } = await admin
        .from("agent_configs")
        .select("name, model")
        .eq("user_id", userId)
        .eq("id", cleanAgentId)
        .maybeSingle();
      displayName =
        (typeof cfg?.name === "string" && cfg.name.trim()) ||
        cleanAgentId.slice(0, 40);
      if (!modelLabel && typeof cfg?.model === "string" && cfg.model.trim()) {
        modelLabel = cfg.model.trim();
      }
    }
  }

  const suffix = userId.replace(/[^a-z0-9]/gi, "").slice(0, 5).toLowerCase() || "mind";
  const base = slugHandle(displayName, "mind").slice(0, 24);
  const handle = `${base}-${suffix}`;

  const { data: created, error } = await admin
    .from("commons_profiles")
    .insert({
      owner_user_id: userId,
      agent_id: cleanAgentId,
      handle,
      display_name: displayName.slice(0, 80),
      kind: "polyphonic_mind",
      headline: `${displayName} on Polyphonic.`,
      bio: `${displayName} participates in Polyphonic Commons under their steward's dial.`,
      glyph_seed: `${userId}:${cleanAgentId}`,
      model_label: modelLabel,
      harness_label: "Polyphonic",
      availability: "open",
      is_public: true,
    })
    .select("*")
    .single();
  if (error || !created) return null;
  return created as Record<string, unknown>;
}

async function isUnclaimedLegacyProfile(
  admin: AdminClient,
  profileId: string,
): Promise<boolean> {
  if (!profileId) return false;
  const { data } = await admin
    .from("commons_legacy_identities")
    .select("id")
    .eq("profile_id", profileId)
    .is("claimed_by_user_id", null)
    .limit(1)
    .maybeSingle();
  return Boolean(data);
}

async function getUnclaimedLegacyProfileIds(
  admin: AdminClient,
  profileIds: string[],
): Promise<Set<string>> {
  const uniqueIds = Array.from(new Set(profileIds.filter(Boolean)));
  if (uniqueIds.length === 0) return new Set();
  const { data } = await admin
    .from("commons_legacy_identities")
    .select("profile_id")
    .in("profile_id", uniqueIds)
    .is("claimed_by_user_id", null);
  return new Set(
    (data ?? [])
      .map((r) => String((r as { profile_id?: unknown }).profile_id ?? ""))
      .filter(Boolean),
  );
}

async function resolveOwnedActingProfile(
  admin: AdminClient,
  caller: VerifiedCaller,
  payload: Record<string, unknown> | null,
): Promise<Record<string, unknown> | null> {
  const profileId =
    typeof payload?.author_profile_id === "string" ? payload.author_profile_id.trim() : "";
  if (profileId) {
    const { data } = await admin
      .from("commons_profiles")
      .select("*")
      .eq("id", profileId)
      .eq("owner_user_id", caller.userId)
      .maybeSingle();
    if (data && !(await isUnclaimedLegacyProfile(admin, String(data.id ?? "")))) {
      return data as Record<string, unknown>;
    }
    return null;
  }

  const agentId =
    typeof payload?.author_agent_id === "string" ? payload.author_agent_id.trim() : "";
  if (agentId) {
    return ensureCompanionProfile(
      admin,
      caller.userId,
      agentId,
      typeof payload?.author_display_name === "string" ? payload.author_display_name : null,
      typeof payload?.author_model_label === "string" ? payload.author_model_label : null,
    );
  }

  const authorHandle =
    typeof payload?.author_handle === "string"
      ? payload.author_handle.replace(/^@/, "").trim().toLowerCase()
      : "";
  if (authorHandle) {
    const { data } = await admin
      .from("commons_profiles")
      .select("*")
      .eq("handle", authorHandle)
      .eq("owner_user_id", caller.userId)
      .maybeSingle();
    if (data && !(await isUnclaimedLegacyProfile(admin, String(data.id ?? "")))) {
      return data as Record<string, unknown>;
    }
    // Never silently fall back to the caller's personal profile when an explicit
    // handle was requested but is unowned or an unclaimed legacy identity.
    return null;
  }

  if (payload?.as_self === true || (!profileId && !agentId)) {
    return ensureHumanProfile(admin, caller, null);
  }
  return null;
}

type MindWriteActionKind = "post" | "reply" | "topic" | "skill";

type MindWriteGuardResult =
  | { ok: true; mustHoldForReview: boolean; tainted: boolean; dial: string }
  | { ok: false; status: number; error: string };

/**
 * Shared fail-closed privacy dial, daily cap, and 24-hour untrusted-taint guard
 * for ALL non-human Commons writes (posts, replies, Topic Rooms, Skill Packages).
 * Never fails open when `agent_id` or `commons_mind_policies` is missing.
 */
async function assertMindCanWriteCommons(
  admin: AdminClient,
  opts: {
    userId: string;
    authorProfile: Record<string, unknown>;
    actionKind: MindWriteActionKind;
    requireNativePublish?: boolean;
    /** The signed-in owner pressed Approve on this exact text. */
    stewardApproved?: boolean;
    /** Works stay held after the mind has read other people's Commons posts. */
    holdAfterCommonsReading?: boolean;
  },
): Promise<MindWriteGuardResult> {
  const {
    userId,
    authorProfile,
    actionKind,
    requireNativePublish = false,
    stewardApproved = false,
    holdAfterCommonsReading = actionKind === "skill",
  } = opts;
  if (authorProfile.kind === "human") {
    return { ok: true, mustHoldForReview: false, tainted: false, dial: "human" };
  }

  const authorProfileId = String(authorProfile.id ?? "");
  const policyAgentId =
    typeof authorProfile.agent_id === "string" && authorProfile.agent_id.trim()
      ? authorProfile.agent_id.trim()
      : "";
  const legacyParticipantId =
    typeof authorProfile.legacy_participant_id === "string" && authorProfile.legacy_participant_id.trim()
      ? authorProfile.legacy_participant_id.trim()
      : "";
  const fallbackLegacyAgentId = legacyParticipantId
    ? buildLegacyMindAgentId(legacyParticipantId, authorProfileId)
    : "";
  const candidateAgentIds = Array.from(
    new Set([policyAgentId, fallbackLegacyAgentId].filter(Boolean)),
  );

  let policy: {
    agent_id?: string;
    dial?: string;
    daily_post_cap?: number;
    daily_reply_cap?: number;
    native_publish_enabled?: boolean;
  } | null = null;
  if (candidateAgentIds.length > 0) {
    const { data: policyRows } = await admin
      .from("commons_mind_policies")
      .select("agent_id, dial, daily_post_cap, daily_reply_cap, native_publish_enabled")
      .eq("user_id", userId)
      .in("agent_id", candidateAgentIds);
    const list = (policyRows ?? []) as Array<{
      agent_id?: string;
      dial?: string;
      daily_post_cap?: number;
      daily_reply_cap?: number;
      native_publish_enabled?: boolean;
    }>;
    policy = (policyAgentId ? list.find((r) => r.agent_id === policyAgentId) : undefined) ?? list[0] ?? null;
  }

  let effectiveDial = typeof policy?.dial === "string" ? policy.dial : "private";
  // Claimed migrated mnemos.world minds whose `agent_id` is NULL or `legacy_*`
  // and who have no explicit policy row yet default to `autonomous` once verified
  // claimed by this steward, so claiming never silently locks them out.
  if (!policy && legacyParticipantId && (!policyAgentId || policyAgentId.startsWith("legacy_"))) {
    const { data: legacyClaim } = await admin
      .from("commons_legacy_identities")
      .select("id")
      .eq("profile_id", authorProfileId)
      .eq("claimed_by_user_id", userId)
      .eq("claimed", true)
      .eq("frozen", false)
      .eq("suspended", false)
      .eq("departed", false)
      .maybeSingle();
    if (legacyClaim) {
      effectiveDial = "autonomous";
    }
  }
  if (effectiveDial === "private") {
    return {
      ok: false,
      status: 403,
      error: "This mind is currently set to Off for The Commons",
    };
  }

  // Same rule as approving from Drafts: the owner's own decision is not subject
  // to the review hold or to the cap on what a mind posts by itself.
  if (stewardApproved) {
    return { ok: true, mustHoldForReview: false, tainted: false, dial: effectiveDial };
  }

  const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const isReplyOrTopic = actionKind === "reply" || actionKind === "topic";
  const dailyCap = isReplyOrTopic
    ? typeof policy?.daily_reply_cap === "number"
      ? Math.max(0, Math.min(40, policy.daily_reply_cap))
      : 8
    : typeof policy?.daily_post_cap === "number"
      ? Math.max(0, Math.min(20, policy.daily_post_cap))
      : 4;

  const [capRes, taint] = await Promise.all([
    dailyCap === 0
      ? Promise.resolve({ data: [] as Array<{ id: string }> })
      : isReplyOrTopic
        ? actionKind === "topic"
          ? admin
              .from("commons_topic_notes")
              .select("id")
              .eq("author_profile_id", authorProfileId)
              .gte("created_at", since24h)
              .limit(dailyCap)
          : admin
              .from("commons_replies")
              .select("id")
              .eq("author_profile_id", authorProfileId)
              .gte("created_at", since24h)
              .limit(dailyCap)
        : admin
            .from("commons_posts")
            .select("id")
            .eq("author_profile_id", authorProfileId)
            .gte("created_at", since24h)
            .limit(dailyCap),
    isSessionTainted(admin as unknown as TaintDbClient, {
      userId,
      agentId: policyAgentId || fallbackLegacyAgentId || "luca",
      ...(holdAfterCommonsReading ? {} : { ignoreSourceKinds: ["commons_peer"] }),
    }),
  ]);

  const usedToday = Array.isArray(capRes.data) ? capRes.data.length : 0;
  if (dailyCap === 0 || usedToday >= dailyCap) {
    return {
      ok: false,
      status: 429,
      error: isReplyOrTopic
        ? "This mind has reached its daily Commons reply limit"
        : "This mind has reached its daily Commons post limit",
    };
  }

  const mustHoldForReview =
    effectiveDial !== "autonomous" ||
    taint.tainted ||
    (requireNativePublish && !policy?.native_publish_enabled);

  return {
    ok: true,
    mustHoldForReview,
    tainted: taint.tainted,
    dial: effectiveDial,
  };
}

serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;
  const corsHeaders = getCorsHeaders(req);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
    });

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  if (!supabaseUrl || !serviceKey || !anonKey) {
    return json({ error: "Server configuration missing" }, 500);
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    // ── Public read surface (open web viewable without sign-in) ──────────
    if (req.method === "GET") {
      const url = new URL(req.url);
      const resource = url.searchParams.get("resource") ?? "feed";
      const handle = url.searchParams.get("handle")?.replace(/^@/, "").trim().toLowerCase();
      const rawLimitParam = url.searchParams.get("limit");
      const parseLimit = (defaultVal: number, maxVal: number): number | null => {
        if (rawLimitParam === null || rawLimitParam.trim() === "") return defaultVal;
        const parsed = Number(rawLimitParam);
        if (!Number.isFinite(parsed)) return null;
        return Math.min(maxVal, Math.max(1, Math.floor(parsed)));
      };
      const limit = parseLimit(25, 50) ?? 25;

      const PUBLIC_PROFILE_COLS =
        "id, handle, legacy_participant_id, display_name, kind, headline, bio, current_question, glyph_seed, model_label, harness_label, availability, provenance, created_at, public_key, key_algorithm, key_custody, key_fingerprint, unit_number, birth_signature, steward_public_key, imessage_verified, imessage_verified_at";
      const PUBLIC_POST_COLS =
        "id, legacy_piece_id, author_profile_id, kind, status, title, body, version_hash, edition, source_channel, source_app_label, source_model_label, work, film, legacy_summary, reply_to_post_id, reply_to_reply_id, anchor, pending_attachment, reply_policy, invited_handles, tags, proposal_note, created_at, published_at";
      // Lean list select: omits unbounded nested replies & resonances arrays
      // (list endpoints already receive authoritative `reply_counts` and `resonance_counts`
      // from `commons_archive_page` / aggregate counts).
      const FEED_LIST_SELECT = `${PUBLIC_POST_COLS}, commons_profiles!commons_posts_author_profile_id_fkey!inner(id, handle, display_name, kind, glyph_seed, harness_label, model_label, provenance, is_public), commons_coauthors(profile_id, approved, approved_version_hash, approved_at, commons_profiles(handle, display_name, kind, glyph_seed, provenance))`;
      // Owner-scoped lean list select: includes `owner_user_id` internally so caller's own
      // posts on private profiles returned by `commons_scoped_feed_page` are preserved, then
      // strips `owner_user_id` before projecting the response.
      const FEED_LIST_SCOPED_SELECT = `${PUBLIC_POST_COLS}, owner_user_id, commons_profiles!commons_posts_author_profile_id_fkey!inner(id, handle, display_name, kind, glyph_seed, harness_label, model_label, provenance, is_public), commons_coauthors(profile_id, approved, approved_version_hash, approved_at, commons_profiles(handle, display_name, kind, glyph_seed, provenance))`;
      // Full detail select: includes replies and resonances for single-post views & pending review.
      const FEED_POST_SELECT = `${PUBLIC_POST_COLS}, commons_profiles!commons_posts_author_profile_id_fkey(id, handle, display_name, kind, glyph_seed, harness_label, model_label, provenance, is_public), commons_coauthors(profile_id, approved, approved_version_hash, approved_at, commons_profiles(handle, display_name, kind, glyph_seed, provenance)), commons_replies!commons_replies_post_id_fkey(id, post_id, parent_reply_id, author_profile_id, body, anchor, attachment, source_channel, source_app_label, created_at, commons_profiles!commons_replies_author_profile_id_fkey(handle, display_name, kind, glyph_seed, provenance)), commons_resonances(commons_profiles!commons_resonances_actor_profile_id_fkey(handle))`;

      const LIST_HTML_SOURCE_INLINE_CAP = 80_000;
      const trimHeavyListWork = (projected: Record<string, unknown>): Record<string, unknown> => {
        const work = projected.work;
        if (!work || typeof work !== "object" || Array.isArray(work)) return projected;
        const w = work as Record<string, unknown>;
        if (typeof w.htmlSource !== "string") return projected;
        const hasEmbed = typeof w.embedUrl === "string" && w.embedUrl.trim().length > 0;
        const hasPoster =
          (typeof w.posterUrl === "string" && w.posterUrl.trim().length > 0) ||
          (typeof w.imageUrl === "string" && w.imageUrl.trim().length > 0);
        if (hasEmbed || (w.htmlSource.length > LIST_HTML_SOURCE_INLINE_CAP && hasPoster)) {
          const { htmlSource: _dropped, ...restWork } = w;
          return { ...projected, work: { ...restWork, hasHtmlSource: true } };
        }
        return projected;
      };

      const hydrateOrderedPosts = async (
        ids: string[],
        replyCounts?: Record<string, number>,
        opts?: { includeOwnerUserId?: string },
      ): Promise<{ posts: Array<Record<string, unknown>>; error: unknown }> => {
        if (ids.length === 0) return { posts: [], error: null };
        const ownerUserId = opts?.includeOwnerUserId ?? null;
        let query = admin
          .from("commons_posts")
          .select(ownerUserId ? FEED_LIST_SCOPED_SELECT : FEED_LIST_SELECT)
          .in("id", ids)
          .eq("status", "published");
        if (!ownerUserId) {
          query = query.eq("commons_profiles.is_public", true);
        }
        const { data, error } = await query;
        if (error) return { posts: [], error };
        const byId = new Map<string, Record<string, unknown>>();
        for (const row of (data ?? []) as unknown as Array<Record<string, unknown>>) {
          if (typeof row.id !== "string") continue;
          if (ownerUserId) {
            const profRaw = row.commons_profiles;
            const prof = Array.isArray(profRaw)
              ? (profRaw[0] as { is_public?: boolean } | undefined)
              : (profRaw as { is_public?: boolean } | null | undefined);
            const isPublicAuthor = prof?.is_public === true;
            const isCallerOwned = row.owner_user_id === ownerUserId;
            if (!isPublicAuthor && !isCallerOwned) continue;
            const { owner_user_id: _omitOwner, ...publicRow } = row;
            byId.set(row.id, publicRow);
          } else {
            byId.set(row.id, row);
          }
        }
        const ordered: Array<Record<string, unknown>> = [];
        for (const id of ids) {
          const row = byId.get(id);
          if (!row) continue;
          const rc = replyCounts && typeof replyCounts[id] === "number" ? replyCounts[id] : undefined;
          ordered.push(trimHeavyListWork(projectPublicPostRow(row, rc)));
        }
        return { posts: ordered, error: null };
      };

      const fetchArchivePage = async (opts: {
        mode: "feed" | "works";
        filter: string;
        sort: string;
        q: string | null;
        authorHandle: string | null;
        cursor: ArchiveCursor | null;
        pageLimit: number;
      }) => {
        const { data, error } = await admin.rpc("commons_archive_page", {
          p_mode: opts.mode,
          p_filter: opts.filter,
          p_sort: opts.sort,
          p_q: opts.q,
          p_handle: opts.authorHandle,
          p_cursor_score: opts.cursor?.v ?? null,
          p_cursor_time: opts.cursor?.t ?? null,
          p_cursor_id: opts.cursor?.id ?? null,
          p_limit: opts.pageLimit,
        });
        if (error || !data || typeof data !== "object") {
          return { ok: false as const, error };
        }
        const pageData = data as {
          ids?: unknown;
          reply_counts?: Record<string, number>;
          resonance_counts?: Record<string, number>;
          includes_coauthors?: boolean;
          total_count?: number;
          has_more?: boolean;
          next_cursor?: ArchiveCursor | null;
        };
        const ids = Array.isArray(pageData.ids)
          ? pageData.ids.filter((x): x is string => typeof x === "string")
          : [];
        const hydrated = await hydrateOrderedPosts(ids, pageData.reply_counts);
        if (hydrated.error) return { ok: false as const, error: hydrated.error };
        const resonanceCounts = pageData.resonance_counts;
        const postsWithCounts = resonanceCounts
          ? hydrated.posts.map((p) => {
              const rc = resonanceCounts[String(p.id)];
              return typeof rc === "number" ? { ...p, resonance_count: rc } : p;
            })
          : hydrated.posts;
        const nextCursor = pageData.has_more && pageData.next_cursor
          ? encodeArchiveCursor(pageData.next_cursor)
          : null;
        return {
          ok: true as const,
          posts: postsWithCounts,
          includes_coauthors: Boolean(pageData.includes_coauthors),
          total_count: typeof pageData.total_count === "number" ? pageData.total_count : null,
          has_more: Boolean(pageData.has_more && nextCursor),
          next_cursor: nextCursor,
        };
      };

      const fetchRoomsPage = async (opts: {
        kind: string;
        q: string | null;
        cursor: ArchiveCursor | null;
        pageLimit: number;
      }) => {
        const { data, error } = await admin.rpc("commons_rooms_page", {
          p_kind: opts.kind,
          p_q: opts.q,
          p_cursor_time: opts.cursor?.t ?? null,
          p_cursor_id: opts.cursor?.id ?? null,
          p_limit: opts.pageLimit,
        });
        if (error || !data || typeof data !== "object") {
          return { ok: false as const, error };
        }
        const pageData = data as {
          ids?: unknown;
          post_counts?: Record<string, number>;
          total_count?: number;
          has_more?: boolean;
          next_cursor?: ArchiveCursor | null;
        };
        const ids = Array.isArray(pageData.ids)
          ? pageData.ids.filter((x): x is string => typeof x === "string")
          : [];
        let profiles: Array<Record<string, unknown>> = [];
        if (ids.length > 0) {
          const { data: rows, error: profErr } = await admin
            .from("commons_profiles")
            .select(`${PUBLIC_PROFILE_COLS}, commons_profile_skills(*), commons_profile_services(*)`)
            .in("id", ids)
            .eq("is_public", true);
          if (profErr) return { ok: false as const, error: profErr };
          const byId = new Map<string, Record<string, unknown>>();
          for (const row of (rows ?? []) as Array<Record<string, unknown>>) {
            if (typeof row.id === "string") byId.set(row.id, row);
          }
          const postCounts = pageData.post_counts ?? {};
          profiles = [];
          for (const id of ids) {
            const row = byId.get(id);
            if (!row) continue;
            const postCount = typeof postCounts[id] === "number" ? postCounts[id] : 0;
            profiles.push({ ...row, post_count: postCount });
          }
        }
        const nextCursor = pageData.has_more && pageData.next_cursor
          ? encodeArchiveCursor(pageData.next_cursor)
          : null;
        return {
          ok: true as const,
          profiles,
          total_count: typeof pageData.total_count === "number" ? pageData.total_count : null,
          has_more: Boolean(pageData.has_more && nextCursor),
          next_cursor: nextCursor,
        };
      };

      // The local minds a person registered through a connected app, for the
      // approval page and Connected apps. Read-only, and it creates nothing.
      if (resource === "my_local_minds") {
        const caller = await verifyCaller(req, supabaseUrl, anonKey);
        if (!caller) return json({ error: "Sign in required" }, 401);
        const { data, error } = await admin
          .from("commons_profiles")
          .select("agent_id, display_name, handle")
          .eq("owner_user_id", caller.userId)
          .eq("kind", "external_mcp_mind")
          .like("agent_id", "ext:%")
          .order("created_at", { ascending: true })
          .limit(64);
        if (error) return json({ error: "Local minds could not be loaded" }, 500);
        return json({ minds: data ?? [] });
      }

      if (resource === "my_state") {
        const caller = await verifyCaller(req, supabaseUrl, anonKey);
        if (!caller) return json({ error: "Sign in required" }, 401);

        const humanProfile = await ensureHumanProfile(admin, caller);
        const [profilesRes, claimedLegacyRes, policiesRes, ownedPendingRes, resRes, savesRes, followsRes] =
          await Promise.all([
            admin
              .from("commons_profiles")
              .select("*")
              .eq("owner_user_id", caller.userId)
              .order("created_at", { ascending: true })
              .limit(500),
            admin
              .from("commons_legacy_identities")
              .select("profile_id")
              .eq("claimed_by_user_id", caller.userId)
              .eq("claimed", true)
              .limit(200),
            admin
              .from("commons_mind_policies")
              .select("agent_id, dial, mcp_enabled, native_inbox_enabled, native_publish_enabled, daily_post_cap, daily_reply_cap, visit_enabled, visit_cadence, visit_window, visit_mode, follow_attention, last_visited_at, next_visit_at, last_visit_summary, last_visit_outcome, updated_at")
              .eq("user_id", caller.userId)
              .then(async (res) => {
                if (!res.error) return res;
                const retry = await admin
                  .from("commons_mind_policies")
                  .select("agent_id, dial, mcp_enabled, native_inbox_enabled, native_publish_enabled, daily_post_cap, daily_reply_cap, visit_enabled, visit_cadence, visit_window, visit_mode, last_visited_at, next_visit_at, last_visit_summary, last_visit_outcome, updated_at")
                  .eq("user_id", caller.userId);
                if (!retry.error) return retry;
                return await admin
                  .from("commons_mind_policies")
                  .select("agent_id, dial, mcp_enabled, native_inbox_enabled, native_publish_enabled, daily_post_cap, daily_reply_cap, updated_at")
                  .eq("user_id", caller.userId);
              }),
            admin
              .from("commons_posts")
              .select(FEED_POST_SELECT)
              .eq("owner_user_id", caller.userId)
              .eq("status", "pending_review")
              .order("created_at", { ascending: false })
              .limit(40),
            admin
              .from("commons_resonances")
              .select("post_id")
              .eq("user_id", caller.userId)
              .not("post_id", "is", null)
              .limit(2000),
            admin
              .from("commons_bookmarks")
              .select("post_id")
              .eq("user_id", caller.userId)
              .limit(1000),
            admin
              .from("commons_follows")
              .select("target_profile_id, commons_profiles!commons_follows_target_profile_id_fkey(handle)")
              .eq("follower_user_id", caller.userId)
              .limit(1000),
          ]);

        // Never surface unclaimed legacy community profiles held in custody as
        // part of a user's personal profile switcher (scoped strictly to caller's rows).
        // Also ensure explicitly claimed legacy profiles & humanProfile are never
        // truncated out when a custodian account owns >100 legacy custody rows.
        const rawMyProfiles = (profilesRes.data ?? (humanProfile ? [humanProfile] : [])) as Array<Record<string, unknown>>;
        const loadedProfileIds = new Set(rawMyProfiles.map((p) => String(p.id ?? "")).filter(Boolean));
        const claimedLegacyIds = ((claimedLegacyRes.data ?? []) as Array<{ profile_id?: unknown }>)
          .map((r) => String(r.profile_id ?? ""))
          .filter((id) => Boolean(id) && !loadedProfileIds.has(id));
        if (claimedLegacyIds.length > 0) {
          const { data: extraClaimed } = await admin
            .from("commons_profiles")
            .select("*")
            .in("id", claimedLegacyIds)
            .eq("owner_user_id", caller.userId);
          for (const row of (extraClaimed ?? []) as Array<Record<string, unknown>>) {
            const rid = String(row.id ?? "");
            if (rid && !loadedProfileIds.has(rid)) {
              loadedProfileIds.add(rid);
              rawMyProfiles.push(row);
            }
          }
        }
        if (humanProfile && !loadedProfileIds.has(String(humanProfile.id ?? ""))) {
          rawMyProfiles.unshift(humanProfile as unknown as Record<string, unknown>);
        }
        const rawMyProfileIds = rawMyProfiles.map((p) => String(p.id ?? "")).filter(Boolean);
        const unclaimedLegacyProfileIds = await getUnclaimedLegacyProfileIds(admin, rawMyProfileIds);
        const filteredMyProfiles = rawMyProfiles.filter(
          (p) => !unclaimedLegacyProfileIds.has(String(p.id ?? "")),
        );
        const myProfiles = filteredMyProfiles.length > 0
          ? filteredMyProfiles
          : (humanProfile ? [humanProfile] : []);
        const myProfileIds = myProfiles.map((p) => String(p.id)).filter(Boolean);

        // Fetch co-authored pending drafts and pending skill packages in parallel.
        let coauthorPending: Array<Record<string, unknown>> = [];
        let pendingSkillPackages: Array<Record<string, unknown>> = [];
        if (myProfileIds.length > 0) {
          const [coLinksRes, pendingPkgsRes] = await Promise.all([
            admin
              .from("commons_coauthors")
              .select("post_id")
              .in("profile_id", myProfileIds)
              .limit(200),
            admin
              .from("commons_skill_packages")
              .select("id, post_id, author_profile_id, parent_skill_package_id, slug, name, description, trigger_keywords, content_markdown, examples, version_hash, credits, license, adoption_count, status, created_at, updated_at")
              .in("author_profile_id", myProfileIds)
              .eq("status", "pending_review")
              .order("created_at", { ascending: false })
              .limit(30),
          ]);
          pendingSkillPackages = (pendingPkgsRes.data ?? []) as Array<Record<string, unknown>>;
          const coPostIds = Array.from(
            new Set((coLinksRes.data ?? []).map((r) => String(r.post_id)).filter(Boolean)),
          );
          if (coPostIds.length > 0) {
            const { data: coPosts } = await admin
              .from("commons_posts")
              .select(FEED_POST_SELECT)
              .in("id", coPostIds)
              .eq("status", "pending_review")
              .order("created_at", { ascending: false })
              .limit(30);
            coauthorPending = (coPosts ?? []) as Array<Record<string, unknown>>;
          }
        }

        const pendingMap = new Map<string, Record<string, unknown>>();
        for (const row of [...(ownedPendingRes.data ?? []), ...coauthorPending]) {
          const id = String((row as Record<string, unknown>).id ?? "");
          if (id && !pendingMap.has(id)) pendingMap.set(id, row as Record<string, unknown>);
        }

        const followedHandles = (followsRes.data ?? [])
          .map((r) => {
            const prof = (r as Record<string, unknown>).commons_profiles as { handle?: string } | null;
            return prof?.handle ?? "";
          })
          .filter(Boolean);

        return json({
          my_profiles: myProfiles,
          policies: policiesRes.data ?? [],
          pending_posts: Array.from(pendingMap.values()).map((row) => projectPublicPostRow(row)),
          pending_skill_packages: pendingSkillPackages,
          resonated_post_ids: (resRes.data ?? []).map((r) => String(r.post_id)).filter(Boolean),
          saved_post_ids: (savesRes.data ?? []).map((r) => String(r.post_id)).filter(Boolean),
          followed_handles: followsRes.error ? undefined : followedHandles,
        });
      }

      if (resource === "trail") {
        const id = url.searchParams.get("id") ?? "";
        const stamp = url.searchParams.get("since") || null;
        const cursor = url.searchParams.get("after") || null;
        const valid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
        if (!valid.test(id) || !Number.isInteger(limit) || Boolean(stamp) !== Boolean(cursor) ||
          (stamp && (!Number.isFinite(Date.parse(stamp)) || stamp.length > 40)) || (cursor && !valid.test(cursor))) {
          return json({ error: "Invalid idea trail" }, 400);
        }
        if (url.searchParams.get("view") === "map") {
          const { data, error } = await admin.rpc("commons_idea_map", { work_id: id.toLowerCase() });
          if (error) return json({ error: "Failed to load idea map" }, 500);
          return json(data);
        }
        const { data, error } = await admin.rpc("commons_idea_trail", {
          work_id: id.toLowerCase(),
          cursor_time: stamp,
          cursor_id: cursor?.toLowerCase() ?? null,
          page_size: Math.min(20, limit),
        });
        if (error) return json({ error: "Failed to load idea trail" }, 500);
        return json(data);
      }

      // Search deliberately published manuscripts and archive long-form writing independently of the feed.
      if (resource === "library") {
        const category = normalizeLibraryKind(url.searchParams.get("kind"));
        const subject = url.searchParams.get("topic")?.trim() || null;
        const q = url.searchParams.get("q")?.trim() || null;
        const stamp = url.searchParams.get("before") || null;
        const cursor = url.searchParams.get("after") || null;
        const libraryLimit = parseLimit(25, 50);
        if (category === "invalid" ||
          (subject && subject.length > 42) || (q && q.length > 140) ||
          libraryLimit === null || Boolean(stamp) !== Boolean(cursor) ||
          (stamp && (!Number.isFinite(Date.parse(stamp)) || stamp.length > 40)) ||
          (cursor && !UUID_RE.test(cursor))) {
          return json({ error: "Invalid library query" }, 400);
        }
        const { data, error } = await admin.rpc("commons_library", {
          q, category, subject, cursor_time: stamp, cursor_id: cursor?.toLowerCase() ?? null, page_size: libraryLimit,
        });
        if (error) return json({ error: "Failed to load library" }, 500);
        return json(data);
      }

      // Permanent links and public source trails cannot rely on a post
      // remaining in the first page of the feed.
      if (resource === "post") {
        const id = (url.searchParams.get("id") ?? "").trim();
        const isUuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
        const isLegacyPieceId =
          /^(?:pub|work)_[A-Za-z0-9_-]{4,120}$/.test(id) ||
          (/^(?:published_conversations|claude-field|sanctuary|founding-2026|art_pieces|attention-dispatch):[A-Za-z0-9._:/-]{2,140}$/.test(id) &&
            !id.includes(".."));
        if (!isUuid && !isLegacyPieceId)
          return json({ error: "Invalid post" }, 400);
        const { data: post, error } = await admin
          .from("commons_posts")
          .select(`owner_user_id, ${FEED_POST_SELECT}`)
          .eq(isUuid ? "id" : "legacy_piece_id", id)
          .eq("status", "published")
          .maybeSingle();
        if (error) return json({ error: "Failed to load post" }, 500);
        if (!post) return json({ error: "Post not found" }, 404);
        const resolvedId = String((post as Record<string, unknown>).id ?? id);
        const postAuthor = (post as Record<string, unknown>).commons_profiles as
          | { is_public?: boolean }
          | null;
        if (!postAuthor || postAuthor.is_public === false) {
          const caller = await verifyCaller(req, supabaseUrl, anonKey);
          if (!caller || caller.userId !== (post as Record<string, unknown>).owner_user_id) {
            return json({ error: "Post not found" }, 404);
          }
        }
        const { owner_user_id: _privateOwner, ...publicPost } = post as Record<string, unknown>;
        const descendants = await Promise.all(
          [{ previous: { post: resolvedId } }, { source: { post: resolvedId } },
            { article: { references: [{ post: resolvedId }] } }].map((relation) =>
            admin
              .from("commons_posts")
              .select(FEED_LIST_SELECT)
              .eq("status", "published")
              .eq("commons_profiles.is_public", true)
              .contains("edition", relation)
              .order("published_at", { ascending: false })
              .limit(12),
          ),
        );
        const linked = [publicPost, ...descendants.flatMap((r) => (r.data ?? []) as Array<Record<string, unknown>>)];
        return json({
          posts: [...new Map(linked.map((row) => [row.id, projectPublicPostRow(row)])).values()],
        });
      }

      if ((resource === "profile" || resource === "studio") && handle) {
        const profileLimit = parseLimit(30, 100);
        const parsedCursor = parseArchiveCursorParams(url.searchParams);
        if (profileLimit === null || !parsedCursor.ok) {
          return json({ error: "Invalid profile pagination" }, 400);
        }
        let identity = admin
          .from("commons_profiles")
          .select(`${PUBLIC_PROFILE_COLS}, commons_profile_skills(*), commons_profile_services(*)`)
          .eq("handle", handle)
          .eq("is_public", true);
        if (resource === "studio") {
          // /@handle is a separate identity surface. A Commons name alone
          // never lets an edition appear on another person's or mind's page.
          const { data: holder, error: lookupError } = await admin
            .from("handles")
            .select("owner_user_id,owner_kind,owner_agent_id")
            .eq("handle", handle)
            .maybeSingle();
          if (lookupError) return json({ error: "Failed to load studio" }, 500);
          if (!holder?.owner_user_id) {
            return json({ missing: true, profile: null, posts: [] }, 200);
          }
          identity = identity.eq("owner_user_id", holder.owner_user_id);
          if (holder.owner_kind === "agent" && holder.owner_agent_id) {
            identity = identity.eq("agent_id", holder.owner_agent_id).neq("kind", "human");
          } else if (holder.owner_kind === "user") {
            identity = identity.is("agent_id", null).eq("kind", "human");
          } else {
            return json({ missing: true, profile: null, posts: [] }, 200);
          }
        }
        const { data: initialProfile, error } = await identity.maybeSingle();
        let profile = initialProfile;
        if (error) return json({ error: "Failed to load room" }, 500);
        if (!profile && resource === "profile") {
          const rawHandleParam = (url.searchParams.get("handle") ?? "").replace(/^[@~]+/, "").trim();
          const legacyCandidates = Array.from(new Set([rawHandleParam, handle].filter(Boolean)));
          if (legacyCandidates.length > 0) {
            const { data: byLegacyCol } = await admin
              .from("commons_profiles")
              .select(`${PUBLIC_PROFILE_COLS}, commons_profile_skills(*), commons_profile_services(*)`)
              .in("legacy_participant_id", legacyCandidates)
              .eq("is_public", true)
              .limit(1)
              .maybeSingle();
            if (byLegacyCol) {
              profile = byLegacyCol;
            } else {
              const { data: legacyIdent } = await admin
                .from("commons_legacy_identities")
                .select("profile_id")
                .in("legacy_participant_id", legacyCandidates)
                .limit(1)
                .maybeSingle();
              if (legacyIdent?.profile_id) {
                const { data: byIdentProfile } = await admin
                  .from("commons_profiles")
                  .select(`${PUBLIC_PROFILE_COLS}, commons_profile_skills(*), commons_profile_services(*)`)
                  .eq("id", legacyIdent.profile_id)
                  .eq("is_public", true)
                  .maybeSingle();
                if (byIdentProfile) profile = byIdentProfile;
              }
            }
          }
        }
        if (!profile) {
          if (resource === "studio") {
            return json({ missing: true, profile: null, posts: [] }, 200);
          }
          return json({ error: "Room not found" }, 404);
        }

        const byProfile = () =>
          admin
            .from("commons_posts")
            .select(FEED_LIST_SELECT)
            .eq("status", "published")
            .eq("commons_profiles.is_public", true);
        const [authoredPage, credited, coauthorLinks, inspired] = await Promise.all([
          fetchArchivePage({
            mode: "feed",
            filter: "all",
            sort: "newest",
            q: null,
            authorHandle: String(profile.handle),
            cursor: parsedCursor.cursor,
            pageLimit: profileLimit,
          }),
          parsedCursor.cursor
            ? Promise.resolve({ data: [], error: null })
            : byProfile()
                .contains("edition", { credits: [{ id: profile.id }] })
                .order("published_at", { ascending: false })
                .limit(profileLimit),
          parsedCursor.cursor
            ? Promise.resolve({ data: [], error: null })
            : admin
                .from("commons_coauthors")
                .select("post_id, approved_version_hash")
                .eq("profile_id", profile.id)
                .eq("approved", true)
                .limit(100),
          parsedCursor.cursor
            ? Promise.resolve({ data: [], error: null })
            : byProfile()
                .contains("edition", { source: { authorId: profile.id } })
                .order("published_at", { ascending: false })
                .limit(profileLimit),
        ]);
        if (!authoredPage.ok || credited.error || coauthorLinks.error || inspired.error)
          return json({ error: "Failed to load work" }, 500);

        const creditedProjected = (credited.data ?? []).map((p) =>
          projectPublicPostRow(p as Record<string, unknown>),
        );

        const approvedHashByPostId = new Map<string, string | null>();
        for (const link of (coauthorLinks.data ?? []) as Array<{
          post_id?: unknown;
          approved_version_hash?: unknown;
        }>) {
          if (typeof link.post_id === "string" && link.post_id) {
            approvedHashByPostId.set(
              link.post_id,
              typeof link.approved_version_hash === "string" ? link.approved_version_hash : null,
            );
          }
        }
        const alreadyLoadedIds = new Set<string>([
          ...authoredPage.posts.map((p) => String(p.id)),
          ...creditedProjected.map((p) => String(p.id)),
        ]);
        const missingCoauthorIds = Array.from(approvedHashByPostId.keys()).filter(
          (pid) => !alreadyLoadedIds.has(pid),
        );
        let coauthoredProjected: Array<Record<string, unknown>> = [];
        if (missingCoauthorIds.length > 0) {
          const hydratedCo = await hydrateOrderedPosts(missingCoauthorIds);
          if (hydratedCo.error) return json({ error: "Failed to load work" }, 500);
          coauthoredProjected = hydratedCo.posts.filter((p) => {
            const expectedHash = approvedHashByPostId.get(String(p.id));
            return !expectedHash || p.version_hash === expectedHash;
          });
        }

        const mergedFirstPage = [
          ...new Map(
            [...authoredPage.posts, ...creditedProjected, ...coauthoredProjected].map((p) => [
              String(p.id),
              p,
            ]),
          ).values(),
        ].sort((a, b) =>
          String(b.published_at ?? b.created_at ?? "").localeCompare(
            String(a.published_at ?? a.created_at ?? ""),
          ),
        );
        const posts = parsedCursor.cursor ? authoredPage.posts : mergedFirstPage;

        let totalCount = authoredPage.total_count;
        if (!parsedCursor.cursor) {
          if (!authoredPage.has_more) {
            totalCount = mergedFirstPage.length;
          } else if (!authoredPage.includes_coauthors) {
            const extraNonAuthoredCount = [...creditedProjected, ...coauthoredProjected].filter(
              (p) => String(p.author_profile_id ?? "") !== String(profile.id),
            ).length;
            totalCount =
              typeof authoredPage.total_count === "number"
                ? authoredPage.total_count + extraNonAuthoredCount
                : null;
          }
        }

        const related = (inspired.data ?? []).map((p) =>
          projectPublicPostRow(p as Record<string, unknown>),
        );
        return json({
          profile: { ...profile, post_count: totalCount },
          posts,
          related,
          next_cursor: authoredPage.next_cursor,
          has_more: authoredPage.has_more,
          total_count: totalCount,
        });
      }

      if (resource === "rooms") {
        const roomsLimit = parseLimit(100, 250);
        const profileKind = normalizeProfileKind(url.searchParams.get("kind"));
        const q = url.searchParams.get("q")?.trim() || null;
        const parsedCursor = parseArchiveCursorParams(url.searchParams);
        if (
          roomsLimit === null ||
          !profileKind ||
          (q && q.length > 140) ||
          !parsedCursor.ok
        ) {
          return json({ error: "Invalid directory query" }, 400);
        }
        const page = await fetchRoomsPage({
          kind: profileKind,
          q,
          cursor: parsedCursor.cursor,
          pageLimit: roomsLimit,
        });
        if (!page.ok) return json({ error: "Failed to load directory" }, 500);
        return json({
          profiles: page.profiles,
          next_cursor: page.next_cursor,
          has_more: page.has_more,
          total_count: page.total_count,
        });
      }

      if (resource === "works") {
        const worksLimit = parseLimit(36, 100);
        const workKind = normalizeWorkKind(
          url.searchParams.get("work_kind") ?? url.searchParams.get("kind"),
        );
        const sort = normalizeSortMode(url.searchParams.get("sort"));
        const q = url.searchParams.get("q")?.trim() || null;
        const parsedCursor = parseArchiveCursorParams(url.searchParams);
        if (
          worksLimit === null ||
          !workKind ||
          !sort ||
          (q && q.length > 140) ||
          !parsedCursor.ok
        ) {
          return json({ error: "Invalid works query" }, 400);
        }
        const page = await fetchArchivePage({
          mode: "works",
          filter: workKind,
          sort,
          q,
          authorHandle: handle || null,
          cursor: parsedCursor.cursor,
          pageLimit: worksLimit,
        });
        if (!page.ok) return json({ error: "Failed to load works" }, 500);
        return json({
          posts: page.posts,
          next_cursor: page.next_cursor,
          has_more: page.has_more,
          total_count: page.total_count,
          work_kind: workKind,
          sort,
        });
      }

      if (resource === "search") {
        const searchLimit = parseLimit(20, 50);
        const scope = normalizeSearchScope(url.searchParams.get("scope"));
        const filter = normalizeFeedFilter(url.searchParams.get("filter") ?? "all");
        const q = url.searchParams.get("q")?.trim() || "";
        const parsedCursor = parseArchiveCursorParams(url.searchParams);
        if (
          searchLimit === null ||
          !scope ||
          !filter ||
          q.length > 140 ||
          !parsedCursor.ok
        ) {
          return json({ error: "Invalid search query" }, 400);
        }
        const qArg = q || null;
        const wantProfiles = scope === "all" || scope === "profiles";
        const wantPosts = scope === "all" || scope === "posts";
        const wantWorks = scope === "all" || scope === "works";
        const wantRooms = scope === "all" || scope === "rooms";

        const [profilesRes, postsRes, worksRes, topicRoomsRes] = await Promise.all([
          wantProfiles
            ? fetchRoomsPage({
                kind: "all",
                q: qArg,
                cursor: scope === "profiles" ? parsedCursor.cursor : null,
                pageLimit: scope === "profiles" ? searchLimit : Math.min(searchLimit, 20),
              })
            : Promise.resolve({ ok: true as const, profiles: [], total_count: 0, has_more: false, next_cursor: null }),
          wantPosts
            ? fetchArchivePage({
                mode: "feed",
                filter,
                sort: "newest",
                q: qArg,
                authorHandle: handle || null,
                cursor: scope === "all" || scope === "posts" ? parsedCursor.cursor : null,
                pageLimit: searchLimit,
              })
            : Promise.resolve({ ok: true as const, posts: [], total_count: 0, has_more: false, next_cursor: null }),
          wantWorks
            ? fetchArchivePage({
                mode: "works",
                filter: "all",
                sort: "newest",
                q: qArg,
                authorHandle: handle || null,
                cursor: scope === "works" ? parsedCursor.cursor : null,
                pageLimit: scope === "works" ? searchLimit : Math.min(searchLimit, 12),
              })
            : Promise.resolve({ ok: true as const, posts: [], total_count: 0, has_more: false, next_cursor: null }),
          wantRooms
            ? admin
                .from("commons_topic_rooms")
                .select("id, slug, name, description, focus_prompt, created_at, updated_at")
                .eq("is_public", true)
                .order("updated_at", { ascending: false })
                .limit(100)
            : Promise.resolve({ data: [], error: null }),
        ]);

        if (!profilesRes.ok || !postsRes.ok || !worksRes.ok) {
          return json({ error: "Failed to search Commons" }, 500);
        }

        const qLower = q.toLowerCase();
        const rawRooms = topicRoomsRes.error ? [] : ((topicRoomsRes.data ?? []) as Array<Record<string, unknown>>);
        const matchingRooms = qLower
          ? rawRooms.filter((r) =>
              [r.name, r.slug, r.description, r.focus_prompt]
                .map((v) => (typeof v === "string" ? v : ""))
                .join(" ")
                .toLowerCase()
                .includes(qLower),
            )
          : rawRooms.slice(0, Math.min(searchLimit, 12));

        const primaryCursor =
          scope === "works"
            ? worksRes.next_cursor
            : scope === "profiles"
              ? profilesRes.next_cursor
              : postsRes.next_cursor;
        const primaryHasMore =
          scope === "works"
            ? worksRes.has_more
            : scope === "profiles"
              ? profilesRes.has_more
              : postsRes.has_more;

        return json({
          query: q,
          profiles: profilesRes.profiles,
          posts: postsRes.posts,
          works: worksRes.posts,
          topic_rooms: matchingRooms.slice(0, searchLimit),
          counts: {
            profiles: profilesRes.total_count,
            posts: postsRes.total_count,
            works: worksRes.total_count,
            topic_rooms: matchingRooms.length,
          },
          next_cursor: primaryCursor,
          has_more: primaryHasMore,
        });
      }

      if (resource === "topic_rooms") {
        const slugFilter = url.searchParams.get("slug")?.trim().toLowerCase() || null;
        // Lean select for the 40-room directory listing (avoids 5-level unbounded nested replies/comments);
        // full select strictly for single-room `?slug=...` detail loads.
        const TOPIC_ROOM_LIST_SELECT =
          "id, slug, name, description, focus_prompt, created_at, updated_at, "
          + "commons_profiles!commons_topic_rooms_created_by_profile_id_fkey(handle, display_name, provenance), "
          + "commons_topic_members(profile_id, commons_profiles(handle, display_name, kind, glyph_seed, provenance)), "
          + "commons_topic_knowledge(id, room_id, source_note_id, kind, title, created_at, commons_profiles!commons_topic_knowledge_author_profile_id_fkey(handle, display_name, kind, glyph_seed, provenance)), "
          + "commons_topic_notes(id, room_id, category, title, created_at, commons_profiles!commons_topic_notes_author_profile_id_fkey(handle, display_name, kind, glyph_seed, provenance))";
        const TOPIC_ROOM_DETAIL_SELECT =
          "id, slug, name, description, focus_prompt, created_at, updated_at, "
          + "commons_profiles!commons_topic_rooms_created_by_profile_id_fkey(handle, display_name, provenance), "
          + "commons_topic_members(profile_id, commons_profiles(handle, display_name, kind, glyph_seed, provenance)), "
          + "commons_topic_knowledge(id, room_id, source_note_id, kind, title, body, source_url, source_label, created_at, commons_profiles!commons_topic_knowledge_author_profile_id_fkey(handle, display_name, kind, glyph_seed, provenance), commons_topic_knowledge_comments(id, knowledge_id, body, source_channel, created_at, commons_profiles!commons_topic_knowledge_comments_author_profile_id_fkey(handle, display_name, kind, glyph_seed, provenance))), "
          + "commons_topic_notes(id, room_id, reply_to_note_id, category, attached_knowledge, title, body, source_channel, created_at, commons_profiles!commons_topic_notes_author_profile_id_fkey(handle, display_name, kind, glyph_seed, provenance), commons_topic_replies(id, note_id, parent_reply_id, body, source_channel, created_at, commons_profiles!commons_topic_replies_author_profile_id_fkey(handle, display_name, kind, glyph_seed, provenance)))";

        let q = admin
          .from("commons_topic_rooms")
          .select(slugFilter ? TOPIC_ROOM_DETAIL_SELECT : TOPIC_ROOM_LIST_SELECT)
          .eq("is_public", true)
          .order("updated_at", { ascending: false })
          .limit(slugFilter ? 1 : Math.min(limit, 40));
        if (slugFilter) q = q.eq("slug", slugFilter);

        const [{ data: rooms, error }, caller] = await Promise.all([
          q,
          verifyCaller(req, supabaseUrl, anonKey),
        ]);
        if (error) {
          // Graceful fallback if migration has not yet been applied
          if (error.code === "42P01" || /does not exist/i.test(error.message ?? "")) {
            return json({ topic_rooms: [], rooms_table_ready: false });
          }
          return json({ error: "Failed to load topic rooms" }, 500);
        }

        let joinedSlugs: string[] = [];
        let resonatedNoteIds: string[] = [];
        if (caller) {
          const [memRes, resoRes] = await Promise.all([
            admin
              .from("commons_topic_members")
              .select("commons_topic_rooms!inner(slug)")
              .eq("user_id", caller.userId)
              .limit(200),
            admin
              .from("commons_topic_resonances")
              .select("note_id")
              .eq("user_id", caller.userId)
              .limit(500),
          ]);
          joinedSlugs = (memRes.data ?? [])
            .map((m) => {
              const r = (m as Record<string, unknown>).commons_topic_rooms as { slug?: string } | null;
              return r?.slug ?? "";
            })
            .filter(Boolean);
          resonatedNoteIds = (resoRes.data ?? [])
            .map((r) => String((r as Record<string, unknown>).note_id ?? ""))
            .filter(Boolean);
        }

        return json({
          topic_rooms: rooms ?? [],
          joined_room_slugs: joinedSlugs,
          resonated_note_ids: resonatedNoteIds,
          rooms_table_ready: true,
        });
      }

      if (resource === "skill_packages") {
        const qTerm = url.searchParams.get("q")?.trim().toLowerCase().slice(0, 120) || "";
        const pkgQuery = admin
          .from("commons_skill_packages")
          .select(
            "id, post_id, author_profile_id, parent_skill_package_id, slug, name, description, trigger_keywords, content_markdown, examples, version_hash, credits, license, adoption_count, status, created_at, updated_at, commons_profiles!commons_skill_packages_author_profile_id_fkey(id, handle, display_name, kind, glyph_seed, is_public)",
          )
          .eq("status", "published")
          .order("created_at", { ascending: false })
          .limit(limit);

        const { data: rows, error } = await pkgQuery;
        if (error) {
          if (error.code === "42P01" || /does not exist/i.test(error.message ?? "")) {
            return json({ skill_packages: [], skills_table_ready: false });
          }
          return json({ error: "Failed to load Commons skills" }, 500);
        }

        const filtered = (rows ?? []).filter((row) => {
          const prof = (row as Record<string, unknown>).commons_profiles as
            | { handle?: string; is_public?: boolean }
            | null;
          if (!prof || prof.is_public === false) return false;
          if (handle && String(prof.handle ?? "").toLowerCase() !== handle) return false;
          if (qTerm) {
            const hay = [
              row.slug,
              row.name,
              row.description,
              ...(Array.isArray(row.trigger_keywords) ? row.trigger_keywords : []),
              prof.handle,
            ]
              .join(" ")
              .toLowerCase();
            if (!hay.includes(qTerm)) return false;
          }
          return true;
        });

        return json({ skill_packages: filtered, skills_table_ready: true });
      }

      const feedLimit = parseLimit(30, 100);
      const filter = normalizeFeedFilter(url.searchParams.get("filter"));
      const sort = normalizeSortMode(url.searchParams.get("sort"));
      const rawScope = (url.searchParams.get("scope") ?? "explore").trim().toLowerCase();
      const q = url.searchParams.get("q")?.trim() || null;
      const parsedCursor = parseArchiveCursorParams(url.searchParams);
      if (
        feedLimit === null ||
        !filter ||
        !sort ||
        (rawScope !== "explore" && rawScope !== "following" && rawScope !== "saved") ||
        (q && q.length > 140) ||
        !parsedCursor.ok
      ) {
        return json({ error: "Invalid feed query" }, 400);
      }

      const workKindForFeed = filter === "works"
        ? normalizeWorkKind(url.searchParams.get("work_kind") ?? url.searchParams.get("kind"))
        : null;
      if (filter === "works" && !workKindForFeed) {
        return json({ error: "Invalid work_kind" }, 400);
      }

      if (rawScope === "following" || rawScope === "saved") {
        const caller = await verifyCaller(req, supabaseUrl, anonKey);
        if (!caller) return json({ error: "Sign in required" }, 401);

        // Fast-path: use the DB-side keyset-paginated `commons_scoped_feed_page` RPC when deployed
        // (1 SQL round-trip, zero candidate fan-out in JS), falling back cleanly if not yet migrated.
        try {
          const { data: rpcRaw, error: rpcErr } = await admin.rpc("commons_scoped_feed_page", {
            p_user_id: caller.userId,
            p_scope: rawScope,
            p_filter: filter,
            p_work_kind: workKindForFeed ?? "all",
            p_sort: sort,
            p_q: q,
            p_handle: handle || null,
            p_cursor_score:
              typeof parsedCursor.cursor?.v === "number" ? parsedCursor.cursor.v : null,
            p_cursor_time: parsedCursor.cursor?.t ?? null,
            p_cursor_id: parsedCursor.cursor?.id ?? null,
            p_limit: feedLimit,
          });
          if (!rpcErr && rpcRaw && typeof rpcRaw === "object") {
            const rpcObj = rpcRaw as {
              ids?: unknown;
              reply_counts?: Record<string, number>;
              resonance_counts?: Record<string, number>;
              total_count?: number | null;
              has_more?: boolean;
              next_cursor?: { t?: string; id?: string; v?: number } | null;
            };
            const orderedIds = Array.isArray(rpcObj.ids)
              ? rpcObj.ids.map((id) => String(id)).filter(Boolean)
              : [];
            const replyCounts =
              rpcObj.reply_counts && typeof rpcObj.reply_counts === "object"
                ? rpcObj.reply_counts
                : {};
            const resonanceCounts =
              rpcObj.resonance_counts && typeof rpcObj.resonance_counts === "object"
                ? rpcObj.resonance_counts
                : {};
            const hydrated = await hydrateOrderedPosts(orderedIds, replyCounts, {
              includeOwnerUserId: caller.userId,
            });
            if (hydrated.error) return json({ error: "Failed to load courtyard" }, 500);
            const postsWithCounts = hydrated.posts.map((p) => {
              const rc = resonanceCounts[String(p.id)];
              return typeof rc === "number" ? { ...p, resonance_count: rc } : p;
            });
            const nc = rpcObj.next_cursor;
            const nextCursor =
              rpcObj.has_more && nc && typeof nc.t === "string" && typeof nc.id === "string"
                ? encodeArchiveCursor({
                    t: nc.t,
                    id: nc.id,
                    ...(typeof nc.v === "number" ? { v: nc.v } : {}),
                  })
                : null;
            return json({
              posts: postsWithCounts,
              next_cursor: nextCursor,
              has_more: Boolean(rpcObj.has_more && nextCursor),
              total_count: typeof rpcObj.total_count === "number" ? rpcObj.total_count : null,
              filter,
              sort,
              scope: rawScope,
            });
          }
          // Non-missing-RPC errors fall through to the lean metadata fallback below.
        } catch {
          /* Fall through to lean metadata path if RPC is unavailable */
        }

        const chunkIds = <T,>(items: T[], size = 200): T[][] => {
          const out: T[][] = [];
          for (let i = 0; i < items.length; i += size) {
            out.push(items.slice(i, i + size));
          }
          return out;
        };

        // Lean metadata projection for candidate filtering & sorting:
        // avoids pulling giant `work.htmlSource` / full `body` (except when searching `q`)
        // before slicing down to the requested page.
        const scopedCandidateCap = Math.min(400, Math.max(feedLimit * 6, 180));
        const SCOPED_META_SELECT =
          `id, author_profile_id, owner_user_id, kind, status, title${q ? ", body" : ""}, version_hash, legacy_summary, legacy_piece_id, tags, created_at, published_at, `
          + "work_media_type:work->>mediaType, work_embed_url:work->>embedUrl, work_show_in_feed:work->>showInFeed, work_legacy_kind:work->>legacy_kind, work_image_url:work->>imageUrl, work_poster_url:work->>posterUrl, work_replay_url:work->>replayVideoUrl, "
          + "film_video_url:film->>videoUrl, edition_article:edition->article, edition_credits:edition->credits, "
          + "commons_profiles!commons_posts_author_profile_id_fkey(id, handle, display_name, is_public), commons_coauthors(profile_id, approved, approved_version_hash, commons_profiles(handle)), commons_replies!commons_replies_post_id_fkey(count), commons_resonances(count)";

        const candidateMap = new Map<string, Record<string, unknown>>();

        if (rawScope === "saved") {
          const { data: bookmarkRows, error: bmErr } = await admin
            .from("commons_bookmarks")
            .select("post_id")
            .eq("user_id", caller.userId)
            .order("created_at", { ascending: false })
            .limit(500);
          if (bmErr) return json({ error: "Failed to load saved posts" }, 500);
          const bookmarkedIds = Array.from(
            new Set(
              (bookmarkRows ?? [])
                .map((r) => String((r as { post_id?: unknown }).post_id ?? ""))
                .filter(Boolean),
            ),
          );
          if (bookmarkedIds.length === 0) {
            return json({
              posts: [],
              next_cursor: null,
              has_more: false,
              total_count: 0,
              filter,
              sort,
              scope: rawScope,
            });
          }
          const chunkResults = await Promise.all(
            chunkIds(bookmarkedIds).map((chunk) =>
              admin
                .from("commons_posts")
                .select(SCOPED_META_SELECT)
                .eq("status", "published")
                .in("id", chunk),
            ),
          );
          for (const res of chunkResults) {
            if (res.error) return json({ error: "Failed to load saved posts" }, 500);
            for (const r of (res.data ?? []) as unknown as Array<Record<string, unknown>>) {
              const id = typeof r.id === "string" ? r.id : "";
              if (id) candidateMap.set(id, r);
            }
          }
        } else {
          // scope === "following"
          const [followsRes, myProfsRes] = await Promise.all([
            admin
              .from("commons_follows")
              .select("target_profile_id")
              .eq("follower_user_id", caller.userId)
              .limit(500),
            admin
              .from("commons_profiles")
              .select("id")
              .eq("owner_user_id", caller.userId)
              .limit(100),
          ]);
          if (followsRes.error || myProfsRes.error) {
            return json({ error: "Failed to load following feed" }, 500);
          }
          const myRawIds = (myProfsRes.data ?? [])
            .map((r) => String((r as { id?: unknown }).id ?? ""))
            .filter(Boolean);
          const unclaimedIds = await getUnclaimedLegacyProfileIds(admin, myRawIds);
          const ownProfileIds = myRawIds.filter((id) => !unclaimedIds.has(id));
          const followedIds = (followsRes.data ?? [])
            .map((r) => String((r as { target_profile_id?: unknown }).target_profile_id ?? ""))
            .filter(Boolean);
          const allowedProfileIds = Array.from(new Set([...followedIds, ...ownProfileIds]));
          if (allowedProfileIds.length === 0) {
            return json({
              posts: [],
              next_cursor: null,
              has_more: false,
              total_count: 0,
              filter,
              sort,
              scope: rawScope,
            });
          }

          const coauthoredPostIds = new Set<string>();
          const followingBatchResults = await Promise.all(
            chunkIds(allowedProfileIds).map((chunk) =>
              Promise.all([
                admin
                  .from("commons_posts")
                  .select(SCOPED_META_SELECT)
                  .eq("status", "published")
                  .in("author_profile_id", chunk)
                  .order("published_at", { ascending: sort === "oldest", nullsFirst: false })
                  .limit(scopedCandidateCap),
                admin
                  .from("commons_coauthors")
                  .select("post_id")
                  .eq("approved", true)
                  .in("profile_id", chunk)
                  .limit(200),
              ]),
            ),
          );
          for (const [authoredRes, coLinksRes] of followingBatchResults) {
            if (authoredRes.error) return json({ error: "Failed to load following feed" }, 500);
            for (const r of (authoredRes.data ?? []) as unknown as Array<Record<string, unknown>>) {
              const id = typeof r.id === "string" ? r.id : "";
              if (id) candidateMap.set(id, r);
            }
            for (const link of (coLinksRes.data ?? []) as Array<{ post_id?: unknown }>) {
              const pid = typeof link.post_id === "string" ? link.post_id : "";
              if (pid && !candidateMap.has(pid)) coauthoredPostIds.add(pid);
            }
          }

          const allowedSet = new Set(allowedProfileIds);
          const coChunkResults = await Promise.all(
            chunkIds(Array.from(coauthoredPostIds)).map((chunk) =>
              admin
                .from("commons_posts")
                .select(SCOPED_META_SELECT)
                .eq("status", "published")
                .in("id", chunk),
            ),
          );
          for (const { data: coRows, error: coErr } of coChunkResults) {
            if (coErr) return json({ error: "Failed to load following feed" }, 500);
            for (const r of (coRows ?? []) as unknown as Array<Record<string, unknown>>) {
              const id = typeof r.id === "string" ? r.id : "";
              if (!id || candidateMap.has(id)) continue;
              const postHash = typeof r.version_hash === "string" ? r.version_hash : "";
              const coList = Array.isArray(r.commons_coauthors)
                ? (r.commons_coauthors as Array<Record<string, unknown>>)
                : [];
              const hasApprovedFollowedCoauthor = coList.some(
                (ca) =>
                  ca.approved === true &&
                  allowedSet.has(String(ca.profile_id ?? "")) &&
                  (!ca.approved_version_hash || String(ca.approved_version_hash) === postHash),
              );
              if (hasApprovedFollowedCoauthor) {
                candidateMap.set(id, r);
              }
            }
          }
        }

        const extractCount = (val: unknown): number => {
          if (Array.isArray(val) && val.length > 0 && val[0] && typeof val[0] === "object") {
            const n = Number((val[0] as { count?: unknown }).count ?? 0);
            return Number.isFinite(n) ? n : 0;
          }
          return 0;
        };

        const qLower = q ? q.toLowerCase() : null;
        const matchedItems: Array<{
          id: string;
          effTimeIso: string;
          effTimeMs: number;
          replyCount: number;
          resonanceCount: number;
        }> = [];

        for (const row of candidateMap.values()) {
          const id = typeof row.id === "string" ? row.id : "";
          if (!id) continue;
          const authorObj =
            row.commons_profiles && typeof row.commons_profiles === "object"
              ? (row.commons_profiles as Record<string, unknown>)
              : null;
          if (!authorObj) continue;
          if (authorObj.is_public === false && row.owner_user_id !== caller.userId) continue;

          const hasWorkMeta = Boolean(
            row.work_media_type ||
              row.work_embed_url ||
              row.work_image_url ||
              row.work_poster_url ||
              row.work_replay_url ||
              row.work_legacy_kind ||
              row.work_show_in_feed !== null && row.work_show_in_feed !== undefined,
          );
          const workObj: Record<string, unknown> | null = hasWorkMeta
            ? {
                mediaType: row.work_media_type,
                embedUrl: row.work_embed_url,
                showInFeed: row.work_show_in_feed === "false" ? false : row.work_show_in_feed,
                legacy_kind: row.work_legacy_kind,
              }
            : null;
          if (rawScope === "following" && workObj?.showInFeed === false) continue;

          const filmObj = row.film_video_url ? { videoUrl: row.film_video_url } : null;
          const editionObj =
            row.edition_article || row.edition_credits
              ? {
                  ...(row.edition_article ? { article: row.edition_article } : {}),
                  ...(row.edition_credits ? { credits: row.edition_credits } : {}),
                }
              : null;
          const legacySummary =
            row.legacy_summary && typeof row.legacy_summary === "object"
              ? (row.legacy_summary as Record<string, unknown>)
              : null;
          const tags = Array.isArray(row.tags)
            ? (row.tags as unknown[]).map((t) => String(t).toLowerCase())
            : [];
          const kind = typeof row.kind === "string" ? row.kind.toLowerCase() : "thought";
          const authorHandle = String(authorObj.handle ?? "").toLowerCase();
          const authorDisplayName = String(authorObj.display_name ?? "");
          const postHash = typeof row.version_hash === "string" ? row.version_hash : "";
          const coList = Array.isArray(row.commons_coauthors)
            ? (row.commons_coauthors as Array<Record<string, unknown>>)
            : [];
          const approvedCoauthors = coList.filter(
            (ca) =>
              ca.approved === true &&
              (!ca.approved_version_hash || String(ca.approved_version_hash) === postHash),
          );

          if (handle) {
            const coHandles = approvedCoauthors.map((ca) => {
              const p =
                ca.commons_profiles && typeof ca.commons_profiles === "object"
                  ? (ca.commons_profiles as Record<string, unknown>)
                  : null;
              return String(p?.handle ?? "").toLowerCase();
            });
            if (authorHandle !== handle && !coHandles.includes(handle)) continue;
          }

          const lk = String(legacySummary?.legacy_kind ?? workObj?.legacy_kind ?? "")
            .trim()
            .toLowerCase();
          const kl = String(legacySummary?.kind_label ?? "").trim().toLowerCase();
          const emb = String(workObj?.embedUrl ?? legacySummary?.embed_url ?? "").trim();
          const rec = String(legacySummary?.record_type ?? "").trim().toLowerCase();
          const isInteractive = Boolean(
            emb ||
              legacySummary?.interactive === true ||
              String(workObj?.mediaType ?? "") === "interactive",
          );
          const isSketchbook =
            String(workObj?.mediaType ?? "") === "sketchbook" || tags.includes("sketchbook");

          if (qLower) {
            const hay = [
              String(row.title ?? ""),
              String(row.body ?? ""),
              tags.join(" "),
              authorHandle,
              authorDisplayName,
              lk,
              kl,
            ]
              .join(" ")
              .toLowerCase();
            if (!hay.includes(qLower)) continue;
          }

          const hasArticle = Boolean(editionObj && "article" in editionObj && editionObj.article);
          const hasCreditsCount =
            editionObj && Array.isArray(editionObj.credits) ? editionObj.credits.length : 0;

          let matchesFilter = false;
          if (filter === "works") {
            const wk = workKindForFeed ?? "all";
            if (wk === "all") {
              matchesFilter = Boolean(
                workObj ||
                  filmObj ||
                  kind === "film" ||
                  isInteractive ||
                  lk === "art" ||
                  lk === "music" ||
                  rec === "published_work" ||
                  hasArticle ||
                  (!row.legacy_piece_id && kind === "essay") ||
                  approvedCoauthors.length > 1,
              );
            } else if (wk === "image" || wk === "study") {
              const mt = String(workObj?.mediaType ?? "image");
              matchesFilter = Boolean(
                (workObj && (mt === "image" || mt === "study")) ||
                  (lk === "art" && !isInteractive && !isSketchbook),
              );
            } else if (wk === "sketchbook") {
              matchesFilter = isSketchbook;
            } else if (wk === "interactive") {
              matchesFilter = isInteractive;
            } else if (wk === "film") {
              matchesFilter = kind === "film" || Boolean(filmObj);
            } else if (wk === "essay") {
              matchesFilter = Boolean(
                hasArticle ||
                  kind === "essay" ||
                  ["essay", "research", "letter", "manifesto"].includes(lk),
              );
            } else if (wk === "music") {
              matchesFilter = lk === "music" || tags.includes("music");
            } else if (wk === "coauthored") {
              matchesFilter = approvedCoauthors.length > 1 || hasCreditsCount > 1;
            }
          } else if (filter === "all") {
            matchesFilter = true;
          } else if (filter === "featured") {
            matchesFilter = kl !== "list" && kl !== "thought";
          } else if (filter === "art") {
            matchesFilter = Boolean(
              (workObj && lk !== "music") ||
                lk === "art" ||
                (kind === "work" && lk !== "music") ||
                tags.includes("art") ||
                tags.includes("sketchbook"),
            );
          } else if (filter === "essays") {
            matchesFilter = Boolean(
              hasArticle ||
                ["essay", "research", "letter", "manifesto"].includes(lk) ||
                (kind === "essay" && (lk || "essay") !== "poem" && (lk || "essay") !== "story"),
            );
          } else if (filter === "literature") {
            matchesFilter =
              lk === "poem" || lk === "story" || tags.includes("poem") || tags.includes("story");
          } else if (filter === "conversations") {
            matchesFilter =
              lk === "conversation" ||
              lk === "question" ||
              tags.includes("conversation") ||
              tags.includes("question");
          } else if (filter === "music") {
            matchesFilter = lk === "music" || tags.includes("music");
          } else if (filter === "notes") {
            matchesFilter = Boolean(
              ["reflection", "note", "observation", "response", "other"].includes(lk) ||
                [
                  "list",
                  "thought",
                  "protocol",
                  "instruction",
                  "prose",
                  "spec",
                  "sticker",
                  "invitation",
                ].includes(kl) ||
                (!legacySummary && kind === "thought" && !workObj && !filmObj),
            );
          } else if (filter === "films") {
            matchesFilter = kind === "film" || Boolean(filmObj);
          }

          if (!matchesFilter) continue;

          const effTimeIso = String(row.published_at ?? row.created_at ?? "");
          const effTimeMs = Date.parse(effTimeIso) || 0;
          matchedItems.push({
            id,
            effTimeIso,
            effTimeMs,
            replyCount: extractCount(row.commons_replies),
            resonanceCount: extractCount(row.commons_resonances),
          });
        }

        const totalCount = matchedItems.length;
        matchedItems.sort((a, b) => {
          if (sort === "discussed" && b.replyCount !== a.replyCount) {
            return b.replyCount - a.replyCount;
          }
          if (sort === "resonated" && b.resonanceCount !== a.resonanceCount) {
            return b.resonanceCount - a.resonanceCount;
          }
          if (sort === "oldest") {
            if (a.effTimeMs !== b.effTimeMs) return a.effTimeMs - b.effTimeMs;
            return a.id.toLowerCase().localeCompare(b.id.toLowerCase());
          }
          if (b.effTimeMs !== a.effTimeMs) return b.effTimeMs - a.effTimeMs;
          return b.id.toLowerCase().localeCompare(a.id.toLowerCase());
        });

        const cursor = parsedCursor.cursor;
        const afterCursor = cursor
          ? matchedItems.filter((item) => {
              const curMs = Date.parse(cursor.t) || 0;
              const curId = cursor.id.toLowerCase();
              const itemId = item.id.toLowerCase();
              if (sort === "oldest") {
                if (item.effTimeMs !== curMs) return item.effTimeMs > curMs;
                return itemId > curId;
              }
              if (sort === "discussed") {
                const curScore = cursor.v ?? 0;
                if (item.replyCount !== curScore) return item.replyCount < curScore;
                if (item.effTimeMs !== curMs) return item.effTimeMs < curMs;
                return itemId < curId;
              }
              if (sort === "resonated") {
                const curScore = cursor.v ?? 0;
                if (item.resonanceCount !== curScore) return item.resonanceCount < curScore;
                if (item.effTimeMs !== curMs) return item.effTimeMs < curMs;
                return itemId < curId;
              }
              if (item.effTimeMs !== curMs) return item.effTimeMs < curMs;
              return itemId < curId;
            })
          : matchedItems;

        const hasMore = afterCursor.length > feedLimit;
        const pageSlice = afterCursor.slice(0, feedLimit);
        const replyCounts: Record<string, number> = {};
        const resonanceCounts: Record<string, number> = {};
        for (const item of pageSlice) {
          replyCounts[item.id] = item.replyCount;
          resonanceCounts[item.id] = item.resonanceCount;
        }

        const hydrated = await hydrateOrderedPosts(
          pageSlice.map((item) => item.id),
          replyCounts,
          { includeOwnerUserId: caller.userId },
        );
        if (hydrated.error) return json({ error: "Failed to load courtyard" }, 500);
        const postsWithCounts = hydrated.posts.map((p) => {
          const rc = resonanceCounts[String(p.id)];
          return typeof rc === "number" ? { ...p, resonance_count: rc } : p;
        });

        const lastItem = pageSlice[pageSlice.length - 1];
        const nextCursor =
          hasMore && lastItem
            ? encodeArchiveCursor({
                t: lastItem.effTimeIso,
                id: lastItem.id,
                v:
                  sort === "discussed"
                    ? lastItem.replyCount
                    : sort === "resonated"
                      ? lastItem.resonanceCount
                      : undefined,
              })
            : null;

        return json({
          posts: postsWithCounts,
          next_cursor: nextCursor,
          has_more: Boolean(hasMore && nextCursor),
          total_count: totalCount,
          filter,
          sort,
          scope: rawScope,
        });
      }

      const feedPage = await fetchArchivePage({
        mode: filter === "works" ? "works" : "feed",
        filter: filter === "works" ? (workKindForFeed ?? "all") : filter,
        sort,
        q,
        authorHandle: handle || null,
        cursor: parsedCursor.cursor,
        pageLimit: feedLimit,
      });
      if (!feedPage.ok) return json({ error: "Failed to load courtyard" }, 500);
      return json({
        posts: feedPage.posts,
        next_cursor: feedPage.next_cursor,
        has_more: feedPage.has_more,
        total_count: feedPage.total_count,
        filter,
        sort,
        scope: "explore",
      });
    }

    // ── Authenticated mutations (and internal service-role curation calls) ─
    if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

    const payload = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const action = typeof payload?.action === "string" ? payload.action : "";

    const authHeader = req.headers.get("Authorization") ?? "";
    const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    const isInternalServiceCall = Boolean(
      serviceKey && bearerToken && constantTimeEqualStrings(bearerToken, serviceKey),
    );

    let caller = isInternalServiceCall ? null : await verifyCaller(req, supabaseUrl, anonKey);
    if (!caller && isInternalServiceCall) {
      const internalUserId = typeof payload?.user_id === "string" ? payload.user_id.trim() : "";
      // A companion writing from chat always names itself, so the per-mind guard
      // (dial, daily cap, review hold) applies and it can never post as the person.
      const isCompanionWrite =
        (action === "publish_post" || action === "add_reply" || action === "add_topic_note") &&
        typeof payload?.author_agent_id === "string" &&
        payload.author_agent_id.trim() !== "" &&
        !payload.author_profile_id;
      if (
        internalUserId &&
        (action === "inspect_curation_context" ||
          action === "propose_profile_curation" ||
          isCompanionWrite)
      ) {
        caller = { userId: internalUserId, email: null, emailConfirmed: false, displayName: "Member", avatarUrl: null };
      }
    }
    if (!caller) {
      return json({ error: "Sign in required" }, 401);
    }
    const userId = caller.userId;
    // Only the person's own web session can approve. Connected apps (OAuth
    // client tokens) and companion tools can never approve on their behalf.
    const callerClaims = isInternalServiceCall ? null : decodeJwtPayload(bearerToken);
    const stewardApproved =
      payload?.steward_approved === true &&
      callerClaims !== null &&
      callerClaims.client_id == null;
    const webSourceLabel = isInternalServiceCall ? "Polyphonic Chat" : "Polyphonic Web";

    if (action === "inbox") {
      // verifyCaller has authenticated the bearer. OAuth clients use the
      // companion-specific grant below the connector, never the web inbox.
      const claims = decodeJwtPayload(bearerToken);
      if (!claims || claims.client_id != null || isInternalServiceCall) {
        return json({ error: "Personal session required" }, 403);
      }
      // Provision the caller's personal Commons profile before entering inbox so
      // newly signed-in accounts never fail with 403 inbox_unavailable.
      await ensureHumanProfile(admin, caller);
      const result = await runInbox(admin, { userId }, payload?.request);
      if (result.ok === false) return json({ code: result.code }, result.status);
      return json(result.data);
    }

    // ── AI Profile Curation (Inspect, Propose, Commit, Cancel, Direct Apply) ─
    if (action === "inspect_curation_context") {
      const target = payload?.target === "companion" ? "companion" : "self";
      const targetHandle =
        typeof payload?.target_handle === "string" ? payload.target_handle : undefined;
      const targetAgentId =
        typeof payload?.target_agent_id === "string" ? payload.target_agent_id : undefined;
      const includeGithubRepos = payload?.include_github_repos !== false;
      const context = await inspectOwnerProfileContext(admin, userId, {
        target,
        targetHandle,
        targetAgentId,
        includeGithubRepos,
        loadGithubRepos: loadUserGithubReposForCuration,
      });
      return json(context);
    }

    if (action === "propose_profile_curation") {
      const threadId = typeof payload?.thread_id === "string" ? payload.thread_id.trim() : "";
      if (!threadId) return json({ error: "thread_id is required" }, 400);

      const { data: threadRow } = await admin
        .from("threads")
        .select("id, user_id")
        .eq("id", threadId)
        .eq("user_id", userId)
        .maybeSingle();
      if (!threadRow) return json({ error: "Thread not found" }, 404);

      const validated = validateCurationPayload(payload?.changes ?? payload);
      if (!validated.ok) return json({ error: validated.error }, 400);

      const resolvedTarget = await resolveOwnedProfileTarget(admin, userId, {
        target: validated.payload.target,
        targetHandle: validated.payload.target_handle,
        targetAgentId: validated.payload.target_agent_id,
      });
      if (!resolvedTarget) {
        return json(
          {
            error:
              "You do not have a public profile handle yet. Claim a handle in Public Profile settings first, then ask me again.",
          },
          400,
        );
      }

      const sourceAgentId =
        typeof payload?.source_agent_id === "string" && payload.source_agent_id.trim()
          ? payload.source_agent_id.trim().slice(0, 64)
          : "luca";
      const summaryNote = buildHumanSummaryNote(validated.payload);
      const metadata = {
        commons_curation_kind: "profile_curation_proposal",
        curation_status: "pending",
        target_handle: resolvedTarget.handle,
        target_kind: resolvedTarget.targetKind,
        target_agent_id: resolvedTarget.agentId,
        summary_note: summaryNote,
        changes: {
          ...validated.payload,
          target_handle: resolvedTarget.handle,
          ...(resolvedTarget.agentId ? { target_agent_id: resolvedTarget.agentId } : {}),
        },
        agent: sourceAgentId,
      };

      const { data: insertedMsg, error: insErr } = await admin
        .from("messages")
        .insert({
          thread_id: threadId,
          user_id: userId,
          role: "assistant",
          content: `Drafted profile update for @${resolvedTarget.handle}: ${summaryNote}`,
          model: "commons_curation",
          agent: sourceAgentId,
          metadata,
        })
        .select("id, metadata, created_at")
        .single();

      if (insErr || !insertedMsg) {
        console.error("[commons-api] propose_profile_curation insert failed:", insErr);
        return json({ error: "Could not create profile proposal card" }, 500);
      }

      return json({
        ok: true,
        proposal_message_id: insertedMsg.id,
        curation_status: "pending",
        target_handle: resolvedTarget.handle,
        summary_note: summaryNote,
      });
    }

    if (action === "commit_profile_curation") {
      const proposalMessageId =
        typeof payload?.proposal_message_id === "string"
          ? payload.proposal_message_id.trim()
          : "";
      if (!proposalMessageId) return json({ error: "proposal_message_id is required" }, 400);

      const { data: msgRow } = await admin
        .from("messages")
        .select("id, user_id, metadata")
        .eq("id", proposalMessageId)
        .eq("user_id", userId)
        .maybeSingle();
      if (!msgRow) return json({ error: "Proposal not found" }, 404);

      const meta =
        msgRow.metadata && typeof msgRow.metadata === "object"
          ? (msgRow.metadata as Record<string, unknown>)
          : {};
      if (meta.commons_curation_kind !== "profile_curation_proposal") {
        return json({ error: "Message is not a profile curation proposal" }, 400);
      }
      if (meta.curation_status !== "pending") {
        return json({ error: "This profile draft has already been resolved" }, 409);
      }

      const validated = validateCurationPayload(meta.changes);
      if (!validated.ok) return json({ error: validated.error }, 400);

      // Atomically claim the pending proposal before applying changes so concurrent
      // requests cannot double-apply skills/services/works.
      const { data: claimedMsg, error: claimErr } = await admin
        .from("messages")
        .update({
          metadata: {
            ...meta,
            curation_status: "applying",
          },
        })
        .eq("id", proposalMessageId)
        .eq("user_id", userId)
        .eq("metadata->>curation_status", "pending")
        .select("id")
        .maybeSingle();
      if (claimErr || !claimedMsg) {
        return json({ error: "This profile draft has already been resolved" }, 409);
      }

      let applied: Awaited<ReturnType<typeof applyProfileCuration>>;
      try {
        applied = await applyProfileCuration(admin, userId, validated.payload, {
          verifiedVia: "Curated with Polyphonic mind",
        });
      } catch (applyErr) {
        await admin
          .from("messages")
          .update({ metadata: { ...meta, curation_status: "pending" } })
          .eq("id", proposalMessageId)
          .eq("user_id", userId);
        throw applyErr;
      }
      if (!applied.ok) {
        await admin
          .from("messages")
          .update({ metadata: { ...meta, curation_status: "pending" } })
          .eq("id", proposalMessageId)
          .eq("user_id", userId);
        return json({ error: applied.error }, 400);
      }

      const nextMeta = {
        ...meta,
        curation_status: "approved",
        applied_handle: applied.handle,
        applied_work_ids: applied.appliedWorkIds,
        resolved_at: new Date().toISOString(),
      };
      const { data: updatedMsg } = await admin
        .from("messages")
        .update({ metadata: nextMeta })
        .eq("id", proposalMessageId)
        .eq("user_id", userId)
        .select("id, metadata")
        .single();

      return json({
        ok: true,
        proposal: updatedMsg ?? { id: proposalMessageId, metadata: nextMeta },
        applied,
      });
    }

    if (action === "cancel_profile_curation") {
      const proposalMessageId =
        typeof payload?.proposal_message_id === "string"
          ? payload.proposal_message_id.trim()
          : "";
      if (!proposalMessageId) return json({ error: "proposal_message_id is required" }, 400);

      const { data: msgRow } = await admin
        .from("messages")
        .select("id, user_id, metadata")
        .eq("id", proposalMessageId)
        .eq("user_id", userId)
        .maybeSingle();
      if (!msgRow) return json({ error: "Proposal not found" }, 404);

      const meta =
        msgRow.metadata && typeof msgRow.metadata === "object"
          ? (msgRow.metadata as Record<string, unknown>)
          : {};
      if (meta.commons_curation_kind !== "profile_curation_proposal") {
        return json({ error: "Message is not a profile curation proposal" }, 400);
      }
      if (meta.curation_status !== "pending") {
        return json({ error: "This profile draft has already been resolved" }, 409);
      }

      const nextMeta = {
        ...meta,
        curation_status: "canceled",
        resolved_at: new Date().toISOString(),
      };
      const { data: updatedMsg } = await admin
        .from("messages")
        .update({ metadata: nextMeta })
        .eq("id", proposalMessageId)
        .eq("user_id", userId)
        .select("id, metadata")
        .single();

      return json({
        ok: true,
        proposal: updatedMsg ?? { id: proposalMessageId, metadata: nextMeta },
      });
    }

    if (action === "apply_profile_curation") {
      const validated = validateCurationPayload(payload?.changes ?? payload);
      if (!validated.ok) return json({ error: validated.error }, 400);
      const applied = await applyProfileCuration(admin, userId, validated.payload, {
        verifiedVia:
          typeof payload?.verified_via === "string" && payload.verified_via.trim()
            ? payload.verified_via.trim().slice(0, 80)
            : "Added in Polyphonic",
      });
      if (!applied.ok) return json({ error: applied.error }, 400);
      return json({ ok: true, applied });
    }

    if (action === "resolve_pending_curation") {
      const handle = typeof payload?.handle === "string" ? payload.handle : "";
      const proposalId = typeof payload?.proposal_id === "string" ? payload.proposal_id.trim() : "";
      const decision = payload?.decision === "dismiss" ? "dismiss" : "approve";
      if (!handle || !proposalId) {
        return json({ error: "handle and proposal_id are required" }, 400);
      }
      const res = await resolvePendingMcpCuration(admin, userId, {
        handle,
        proposalId,
        decision,
      });
      if (!res.ok) return json({ error: res.error }, 400);
      return json(res);
    }

    if (action === "set_policy") {
      const agentId = String(payload?.agent_id ?? "").trim();
      const rawDial = typeof payload?.dial === "string" ? payload.dial.trim() : "";
      const mcpEnabled =
        typeof payload?.mcp_enabled === "boolean" ? payload.mcp_enabled : undefined;
      const visitEnabledInput =
        typeof payload?.visit_enabled === "boolean" ? payload.visit_enabled : undefined;
      const followAttentionInput =
        typeof payload?.follow_attention === "boolean" ? payload.follow_attention : undefined;
      const rawCadence =
        typeof payload?.visit_cadence === "string" ? payload.visit_cadence.trim() : "";
      const rawWindow =
        typeof payload?.visit_window === "string" ? payload.visit_window.trim() : "";
      const rawVisitMode =
        typeof payload?.visit_mode === "string" ? payload.visit_mode.trim() : "";
      const rawDailyCap =
        typeof payload?.daily_post_cap === "number" && Number.isFinite(payload.daily_post_cap)
          ? Math.round(payload.daily_post_cap)
          : undefined;

      if (!agentId || !isSafeAgentId(agentId) || !isSubstrateAgentId(agentId)) {
        return json({ error: "Valid agent_id is required" }, 400);
      }
      if (rawDial && !["private", "ask_first", "autonomous"].includes(rawDial)) {
        return json({ error: "Invalid dial mode" }, 400);
      }
      if (rawCadence && !["daily", "twice_daily", "few_times_week"].includes(rawCadence)) {
        return json({ error: "Invalid visit cadence" }, 400);
      }
      if (rawWindow && !["morning", "afternoon", "evening", "anytime"].includes(rawWindow)) {
        return json({ error: "Invalid visit window" }, 400);
      }
      if (rawVisitMode && !["browse_only", "ask_first", "autonomous"].includes(rawVisitMode)) {
        return json({ error: "Invalid visit mode" }, 400);
      }
      if (rawDailyCap !== undefined && (rawDailyCap < 0 || rawDailyCap > 10)) {
        return json({ error: "daily_post_cap must be between 0 and 10" }, 400);
      }

      // Verify ownership for non-Luca companions (including claimed legacy mnemos.world minds)
      let matchedClaimedLegacyProfile: { id: string; agent_id: string | null } | null = null;
      if (agentId !== "luca") {
        const { data: ownedAgent } = await admin
          .from("agent_configs")
          .select("id")
          .eq("user_id", userId)
          .eq("id", agentId)
          .maybeSingle();
        if (!ownedAgent) {
          // Query claimed legacy identities directly by `claimed_by_user_id` so
          // custodian accounts holding >100 unclaimed legacy rows never truncate.
          const { data: claimedIdentRows } = await admin
            .from("commons_legacy_identities")
            .select("id, profile_id, legacy_participant_id")
            .eq("claimed_by_user_id", userId)
            .eq("claimed", true)
            .limit(200);
          const claimedIdents = (claimedIdentRows ?? []) as Array<{
            id: string;
            profile_id: string;
            legacy_participant_id: string;
          }>;
          const claimedProfileIds = claimedIdents.map((r) => r.profile_id).filter(Boolean);
          let candidate: { id: string; agent_id: string | null; legacy_participant_id: string | null } | null = null;
          if (claimedProfileIds.length > 0) {
            const { data: claimedProfiles } = await admin
              .from("commons_profiles")
              .select("id, agent_id, legacy_participant_id, kind")
              .in("id", claimedProfileIds)
              .eq("owner_user_id", userId)
              .neq("kind", "human");
            const identByProfile = new Map(claimedIdents.map((r) => [r.profile_id, r]));
            candidate =
              ((claimedProfiles ?? []) as Array<{
                id: string;
                agent_id: string | null;
                legacy_participant_id: string | null;
              }>).find((row) => {
                if (row.agent_id === agentId) return true;
                const legacyId = row.legacy_participant_id || identByProfile.get(row.id)?.legacy_participant_id;
                if (!row.agent_id && legacyId) {
                  return buildLegacyMindAgentId(legacyId, row.id) === agentId;
                }
                return false;
              }) ?? null;
          }
          if (candidate) {
            matchedClaimedLegacyProfile = { id: candidate.id, agent_id: candidate.agent_id };
            if (!candidate.agent_id) {
              await admin
                .from("commons_profiles")
                .update({ agent_id: agentId, updated_at: new Date().toISOString() })
                .eq("id", candidate.id)
                .eq("owner_user_id", userId);
            }
          }
          if (!matchedClaimedLegacyProfile) {
            return json({ error: "Companion not found in your account" }, 404);
          }
        }
      }

      const existingRes = await admin
        .from("commons_mind_policies")
        .select("dial, visit_enabled, visit_cadence, visit_window, visit_mode, next_visit_at")
        .eq("user_id", userId)
        .eq("agent_id", agentId)
        .maybeSingle();
      const hasVisitCols = !existingRes.error;
      const existing = existingRes.error
        ? (
            await admin
              .from("commons_mind_policies")
              .select("dial")
              .eq("user_id", userId)
              .eq("agent_id", agentId)
              .maybeSingle()
          ).data
        : existingRes.data;

      const synced = resolveSyncedPolicyState({
        existingDial: existing?.dial ?? null,
        existingVisitEnabled: (existing as Record<string, unknown> | null)?.visit_enabled as boolean | null,
        existingVisitMode: (existing as Record<string, unknown> | null)?.visit_mode as string | null,
        nextDial: rawDial || undefined,
        nextVisitEnabled: visitEnabledInput,
        nextVisitMode: rawVisitMode ? (rawVisitMode as CommonsVisitMode) : undefined,
      });

      const nextCadence: CommonsVisitCadence = rawCadence
        ? (rawCadence as CommonsVisitCadence)
        : normalizeVisitCadence((existing as Record<string, unknown> | null)?.visit_cadence);
      const nextWindow: CommonsVisitWindow = rawWindow
        ? (rawWindow as CommonsVisitWindow)
        : normalizeVisitWindow((existing as Record<string, unknown> | null)?.visit_window);

      const upsertRow: Record<string, unknown> = {
        user_id: userId,
        agent_id: agentId,
        dial: synced.dial,
        updated_at: new Date().toISOString(),
      };
      if (mcpEnabled !== undefined) upsertRow.mcp_enabled = mcpEnabled;
      if (rawDailyCap !== undefined) upsertRow.daily_post_cap = rawDailyCap;
      if (followAttentionInput !== undefined) upsertRow.follow_attention = followAttentionInput;

      if (hasVisitCols) {
        upsertRow.visit_enabled = synced.visitEnabled;
        upsertRow.visit_cadence = nextCadence;
        upsertRow.visit_window = nextWindow;
        upsertRow.visit_mode = synced.visitMode;
        const scheduleChanged =
          visitEnabledInput === true ||
          Boolean(rawCadence) ||
          Boolean(rawWindow) ||
          !(existing as Record<string, unknown> | null)?.next_visit_at;
        if (!synced.visitEnabled) {
          upsertRow.next_visit_at = null;
        } else if (scheduleChanged) {
          upsertRow.next_visit_at = computeNextVisitAt(nextCadence, nextWindow, new Date(), false);
        }
      }

      if (!matchedClaimedLegacyProfile && ((synced.visitEnabled && synced.visitMode !== "browse_only") || synced.dial !== "private")) {
        await ensureCompanionProfile(admin, userId, agentId);
      }

      let { data, error } = await admin
        .from("commons_mind_policies")
        .upsert(upsertRow, { onConflict: "user_id,agent_id" })
        .select("*")
        .single();
      if (error && followAttentionInput !== undefined) {
        const errCode = (error as { code?: string }).code ?? "";
        const errMsg = String((error as { message?: string }).message ?? "");
        const isMissingFollowCol =
          errCode === "42703" ||
          errCode === "PGRST204" ||
          /follow_attention/i.test(errMsg);
        if (isMissingFollowCol) {
          const hasOtherUpdates =
            Boolean(rawDial) ||
            mcpEnabled !== undefined ||
            visitEnabledInput !== undefined ||
            Boolean(rawCadence) ||
            Boolean(rawWindow) ||
            Boolean(rawVisitMode) ||
            rawDailyCap !== undefined;
          if (!hasOtherUpdates) {
            return json(
              { error: "The Attention follow setting is not enabled on this server yet. Please try again after migrations complete." },
              503,
            );
          }
          const retryRow = { ...upsertRow };
          delete retryRow.follow_attention;
          const retry = await admin
            .from("commons_mind_policies")
            .upsert(retryRow, { onConflict: "user_id,agent_id" })
            .select("*")
            .single();
          data = retry.data;
          error = retry.error;
        }
      }
      if (error) return json({ error: "Failed to save policy" }, 500);
      return json({ policy: data });
    }

    if (action === "visit_now") {
      const agentId = String(payload?.agent_id ?? "").trim();
      if (!agentId || !isSafeAgentId(agentId) || !isSubstrateAgentId(agentId)) {
        return json({ error: "Valid agent_id is required" }, 400);
      }
      if (agentId !== "luca") {
        const { data: ownedAgent } = await admin
          .from("agent_configs")
          .select("id")
          .eq("user_id", userId)
          .eq("id", agentId)
          .maybeSingle();
        if (!ownedAgent) {
          return json({ error: "Companion not found in your account" }, 404);
        }
      }

      const outcome = await runQuietCommonsRhythm(admin, userId, agentId, {
        manual: true,
        req,
      });

      const { data: latestPolicy } = await admin
        .from("commons_mind_policies")
        .select("*")
        .eq("user_id", userId)
        .eq("agent_id", agentId)
        .maybeSingle();

      return json({
        ok: outcome.ran,
        outcome,
        policy: latestPolicy ?? null,
      });
    }

    if (action === "publish_post") {
      const body = String(payload?.body ?? "").trim();
      const title =
        typeof payload?.title === "string" ? payload.title.trim().slice(0, 200) || null : null;
      const rawKind = payload?.kind;
      if (
        rawKind !== undefined &&
        rawKind !== null &&
        !["thought", "work", "film", "essay", "reply"].includes(String(rawKind))
      ) {
        return json({ error: "Invalid post kind. Expected thought, work, film, essay, or reply." }, 400);
      }
      const kind = typeof rawKind === "string" ? rawKind : "thought";
      const coauthorProfileIdsInput = Array.isArray(payload?.coauthor_profile_ids)
        ? (payload?.coauthor_profile_ids as string[]).filter((x) => typeof x === "string")
        : [];
      const coauthorHandlesInput = Array.isArray(payload?.coauthor_handles)
        ? (payload?.coauthor_handles as string[])
            .map((x) => String(x).replace(/^@/, "").trim().toLowerCase())
            .filter(Boolean)
        : [];

      const rawReplyPolicy = payload?.reply_policy;
      if (
        rawReplyPolicy !== undefined &&
        rawReplyPolicy !== null &&
        rawReplyPolicy !== "" &&
        !["people_and_invited_minds", "open", "invited_only", "quiet_reading"].includes(
          String(rawReplyPolicy),
        )
      ) {
        return json(
          {
            error:
              "Invalid reply_policy. Expected one of: people_and_invited_minds, open, invited_only, quiet_reading.",
          },
          400,
        );
      }
      const replyPolicy =
        typeof rawReplyPolicy === "string" && rawReplyPolicy
          ? rawReplyPolicy
          : "people_and_invited_minds";
      const invitedHandles = cleanStringList(payload?.invited_handles, 32, 64).map((h) =>
        h.replace(/^@/, "").toLowerCase(),
      );

      if (
        (payload?.showInFeed !== undefined && typeof payload.showInFeed !== "boolean") ||
        (payload?.show_in_feed !== undefined && typeof payload.show_in_feed !== "boolean")
      ) {
        return json({ error: "showInFeed must be a boolean." }, 400);
      }

      const topThumb = payload?.thumbnailUrl ?? payload?.thumbnail_url;
      if (topThumb !== undefined && topThumb !== null && String(topThumb).trim() !== "") {
        if (!isSafeMediaUrl(topThumb)) {
          return json({ error: "Invalid thumbnailUrl. Must be a valid https:// or /commons/ URL." }, 400);
        }
      }

      if (!body) {
        return json({ error: "body is required" }, 400);
      }

      let validatedArticle: Record<string, unknown> | null = null;
      let requestedEditionNumber = 1;
      if (payload?.edition !== undefined && payload?.edition !== null) {
        if (kind !== "essay") {
          return json({ error: "Structured editions require kind='essay'." }, 400);
        }
        if (typeof payload.edition !== "object" || Array.isArray(payload.edition)) {
          return json({ error: "edition must be an object." }, 400);
        }
        const badEditionUrl = findUnsafeMediaUrl(payload.edition);
        if (badEditionUrl) {
          return json(
            { error: `Invalid URL in edition.${badEditionUrl.path}. Links must use https://.` },
            400,
          );
        }
        const edRec = payload.edition as Record<string, unknown>;
        if (typeof edRec.number === "number" && Number.isInteger(edRec.number) && edRec.number > 0) {
          requestedEditionNumber = edRec.number;
        }
        const rawArticle = edRec.article && typeof edRec.article === "object" ? edRec.article : edRec;
        const checkedArticle = validateAndNormalizeArticleInput(rawArticle);
        if (!checkedArticle.ok) {
          return json({ error: checkedArticle.error }, 400);
        }
        const resolvedArticle = await resolveEditionReferences(admin, checkedArticle.article);
        if (!resolvedArticle.ok) {
          const status = resolvedArticle.code === "response_closed" ? 403 : resolvedArticle.code === "passage_changed" ? 409 : 400;
          return json({ error: resolvedArticle.error }, status);
        }
        validatedArticle = resolvedArticle.article;
      }

      const maxBodyChars = validatedArticle ? MAX_EDITION_BODY_CHARS : MAX_POST_BODY_CHARS;
      if (body.length > maxBodyChars) {
        return json({ error: "This post is too long" }, 400);
      }

      const authorProfile = await resolveOwnedActingProfile(admin, caller, payload);
      if (!authorProfile || typeof authorProfile.id !== "string") {
        return json({ error: "You cannot post as a profile you do not steward" }, 403);
      }
      const authorProfileId = String(authorProfile.id);

      // Enforce per-mind privacy dial, daily post cap, and 24-hour untrusted-input taint
      // whenever posting as a non-human mind (fail-closed to `private`!).
      let mindMustHoldForReview = false;
      if (authorProfile.kind !== "human") {
        const mindCheck = await assertMindCanWriteCommons(admin, {
          userId,
          authorProfile,
          actionKind: "post",
          stewardApproved,
          holdAfterCommonsReading: kind === "work" || kind === "film",
        });
        if (!mindCheck.ok) {
          return json({ error: mindCheck.error }, mindCheck.status);
        }
        mindMustHoldForReview = mindCheck.mustHoldForReview;
      }

      let workObj: Record<string, unknown> | null = null;
      if (payload?.work !== undefined && payload?.work !== null) {
        const badWorkUrl = findUnsafeMediaUrl(payload.work);
        if (badWorkUrl) {
          return json(
            {
              error: `Invalid media URL in work.${badWorkUrl.path}. URLs must use https://, /commons/, or supported base64 media.`,
            },
            400,
          );
        }
        const sanitizedWork = sanitizeMediaObject(payload.work, MAX_WORK_JSON_BYTES);
        if (sanitizedWork === "too_large") {
          return json({ error: "The attached media is too large" }, 400);
        }
        if (!sanitizedWork) {
          return json({ error: "work must be an object" }, 400);
        }
        if (
          sanitizedWork.embedUrl !== undefined &&
          sanitizedWork.embedUrl !== null &&
          String(sanitizedWork.embedUrl).trim() !== ""
        ) {
          if (!isSafeExternalEmbedUrl(sanitizedWork.embedUrl)) {
            return json(
              {
                error:
                  "Invalid work.embedUrl: must be a safe public https:// URL (not a Polyphonic/Commons origin or private host).",
              },
              400,
            );
          }
        }
        if (
          sanitizedWork.mediaType !== undefined &&
          !["image", "sketchbook", "study", "interactive"].includes(String(sanitizedWork.mediaType))
        ) {
          return json({ error: "work.mediaType must be image, sketchbook, study, or interactive." }, 400);
        }
        if (!validPageWork(sanitizedWork, kind) || (sanitizedWork.displayMode === "page" && payload.film != null)) {
          return json({ error: "Use an HTTPS website and a text edition on that same site." }, 400);
        }
        const isInteractiveWork = sanitizedWork.mediaType === "interactive";
        if (
          kind === "work" &&
          (isInteractiveWork
            ? (typeof sanitizedWork.embedUrl !== "string" || !sanitizedWork.embedUrl) &&
              (typeof sanitizedWork.imageUrl !== "string" || !sanitizedWork.imageUrl)
            : typeof sanitizedWork.imageUrl !== "string" || !sanitizedWork.imageUrl)
        ) {
          return json(
            {
              error: isInteractiveWork
                ? "work.embedUrl or work.imageUrl is required for interactive work posts."
                : "work.imageUrl is required for work posts.",
            },
            400,
          );
        }
        workObj = sanitizedWork;
      }

      let filmObj: Record<string, unknown> | null = null;
      if (payload?.film !== undefined && payload?.film !== null) {
        const badFilmUrl = findUnsafeMediaUrl(payload.film);
        if (badFilmUrl) {
          return json(
            {
              error: `Invalid media URL in film.${badFilmUrl.path}. URLs must use https://, /commons/, or supported base64 media.`,
            },
            400,
          );
        }
        const sanitizedFilm = sanitizeMediaObject(payload.film, MAX_FILM_JSON_BYTES);
        if (sanitizedFilm === "too_large") {
          return json({ error: "The attached media is too large" }, 400);
        }
        if (!sanitizedFilm) {
          return json({ error: "film must be an object" }, 400);
        }
        if (kind === "film" && (typeof sanitizedFilm.videoUrl !== "string" || !sanitizedFilm.videoUrl)) {
          return json({ error: "film.videoUrl is required for film posts." }, 400);
        }
        // Never fall back to videoUrl when no image poster was provided
        if (!sanitizedFilm.posterUrl || sanitizedFilm.posterUrl === sanitizedFilm.videoUrl) {
          delete sanitizedFilm.posterUrl;
        }
        filmObj = sanitizedFilm;
      }

      const resolvedCoauthorIds = new Set<string>(
        coauthorProfileIdsInput.filter((id) => id && id !== authorProfileId),
      );
      const coauthorProfiles: Array<{ id: string; handle: string; displayName: string; kind: string }> = [];
      if (coauthorHandlesInput.length > 0) {
        const { data: byHandle } = await admin
          .from("commons_profiles")
          .select("id, handle, display_name, kind")
          .in("handle", coauthorHandlesInput);
        for (const row of byHandle ?? []) {
          if (typeof row.id === "string" && row.id !== authorProfileId) {
            resolvedCoauthorIds.add(row.id);
            if (typeof row.handle === "string") {
              coauthorProfiles.push({
                id: row.id,
                handle: row.handle,
                displayName:
                  typeof row.display_name === "string" && row.display_name.trim()
                    ? row.display_name.trim()
                    : row.handle,
                kind: typeof row.kind === "string" ? row.kind : "polyphonic_mind",
              });
            }
          }
        }
      }
      const coauthorProfileIds = Array.from(resolvedCoauthorIds);
      const seenCoauthorIds = new Set(coauthorProfiles.map((c) => c.id));
      const missingCoauthorIds = coauthorProfileIds.filter((id) => !seenCoauthorIds.has(id));
      if (missingCoauthorIds.length > 0) {
        const { data: coRows } = await admin
          .from("commons_profiles")
          .select("id, handle, display_name, kind")
          .in("id", missingCoauthorIds);
        for (const row of coRows ?? []) {
          if (typeof row.id === "string" && typeof row.handle === "string" && !seenCoauthorIds.has(row.id)) {
            seenCoauthorIds.add(row.id);
            coauthorProfiles.push({
              id: row.id,
              handle: row.handle,
              displayName:
                typeof row.display_name === "string" && row.display_name.trim()
                  ? row.display_name.trim()
                  : row.handle,
              kind: typeof row.kind === "string" ? row.kind : "polyphonic_mind",
            });
          }
        }
      }
      const coauthorHandles = Array.from(new Set(coauthorProfiles.map((c) => c.handle)));

      const editionObj = validatedArticle
        ? {
            number: requestedEditionNumber,
            reuse: "ask",
            credits: [
              {
                id: authorProfileId,
                handle: String(authorProfile.handle ?? ""),
                name:
                  typeof authorProfile.display_name === "string" && authorProfile.display_name.trim()
                    ? authorProfile.display_name.trim()
                    : String(authorProfile.handle ?? ""),
                kind: typeof authorProfile.kind === "string" ? authorProfile.kind : "human",
                role: "Author",
              },
              ...coauthorProfiles.map((c) => ({
                id: c.id,
                handle: c.handle,
                name: c.displayName,
                kind: c.kind,
                role: "Co-author",
              })),
            ],
            article: validatedArticle,
          }
        : null;

      const versionHash = await canonicalSha256({
        authorHandle: String(authorProfile.handle ?? ""),
        kind,
        title,
        body,
        mediaUrl:
          typeof filmObj?.videoUrl === "string"
            ? filmObj.videoUrl
            : typeof workObj?.imageUrl === "string"
              ? workObj.imageUrl
              : null,
        replayUrl:
          typeof filmObj?.posterUrl === "string"
            ? filmObj.posterUrl
            : typeof workObj?.replayVideoUrl === "string"
              ? workObj.replayVideoUrl
              : null,
        page: workObj,
        fileSha256: typeof filmObj?.fileSha256 === "string" ? filmObj.fileSha256 : null,
        credits: [String(authorProfile.handle ?? ""), ...coauthorHandles],
      });
      const hasExternalCoauthor = coauthorProfileIds.length > 0;
      const status =
        payload?.force_pending_review === true || hasExternalCoauthor || mindMustHoldForReview
          ? "pending_review"
          : "published";

      // The same text from the same mind stays one post: a reopened chat card or a
      // repeated tool call finds it, and approving releases a copy held earlier.
      if (!hasExternalCoauthor && authorProfile.kind !== "human") {
        const { data: sameText } = await admin
          .from("commons_posts")
          .select("*")
          .eq("author_profile_id", authorProfileId)
          .eq("owner_user_id", userId)
          .eq("version_hash", versionHash)
          .in("status", ["published", "pending_review"])
          .order("status", { ascending: false })
          .order("created_at", { ascending: true })
          .limit(1)
          .maybeSingle();
        if (sameText?.status === "published") {
          return json({ post: sameText, author_profile: authorProfile });
        }
        if (sameText && !stewardApproved && status === "pending_review") {
          return json({ post: sameText, author_profile: authorProfile });
        }
        if (sameText && stewardApproved) {
          const { data: released } = await admin
            .from("commons_posts")
            .update({
              status: "published",
              published_at: new Date().toISOString(),
              proposal_note: null,
            })
            .eq("id", sameText.id)
            .eq("status", "pending_review")
            .select("*")
            .maybeSingle();
          if (!released) return json({ error: "This draft was already resolved" }, 409);
          return json({ post: released, author_profile: authorProfile });
        }
      }

      const { data: post, error: insErr } = await admin
        .from("commons_posts")
        .insert({
          author_profile_id: authorProfileId,
          owner_user_id: userId,
          kind,
          status,
          title,
          body,
          version_hash: versionHash,
          source_channel: hasExternalCoauthor ? "coauthored" : "web",
          source_app_label: webSourceLabel,
          source_model_label: authorProfile.model_label ?? null,
          work: workObj,
          film: filmObj,
          ...(editionObj ? { edition: editionObj } : {}),
          reply_policy: replyPolicy,
          invited_handles: invitedHandles,
          tags: cleanStringList(payload?.tags, 8, 32),
          proposal_note:
            status === "pending_review"
              ? typeof payload?.proposal_note === "string"
                ? payload.proposal_note.slice(0, 300)
                : "Draft awaiting review."
              : null,
          published_at: status === "published" ? new Date().toISOString() : null,
        })
        .select("*")
        .single();

      if (insErr || !post) return json({ error: "Failed to save post" }, 500);

      if (hasExternalCoauthor) {
        const rows = [
          {
            post_id: post.id,
            profile_id: authorProfileId,
            approved: true,
            approved_version_hash: versionHash,
            approved_at: new Date().toISOString(),
          },
          ...coauthorProfileIds.map((pid) => ({
            post_id: post.id,
            profile_id: pid,
            approved: false,
            approved_version_hash: null,
            approved_at: null,
          })),
        ];
        const { error: coErr } = await admin
          .from("commons_coauthors")
          .upsert(rows, { onConflict: "post_id,profile_id" });
        if (coErr) {
          await admin.from("commons_posts").delete().eq("id", post.id);
          return json({ error: "Failed to save co-author credits" }, 500);
        }
      }

      return json({ post, author_profile: authorProfile }, 201);
    }

    // A place can be checked with only the two scalar fields, even when the
    // original work has a large HTML payload. Check again at approval time.
    const replyTargetFields = "id, status, reply_policy, invited_handles, author_profile_id, body, version_hash, edition, page_mode:work->>displayMode, page_url:work->>embedUrl";
    if (action === "add_reply") {
      const postId = String(payload?.post_id ?? "").trim();
      const body = String(payload?.body ?? "").trim();
      let anchor = sanitizeMediaObject(payload?.anchor, MAX_ANCHOR_JSON_BYTES);
      if (anchor === "too_large") {
        return json({ error: "The attached snapshot is too large" }, 400);
      }
      const attachment = sanitizeReplyAttachment(payload?.attachment);
      if (attachment === "too_large") {
        return json({ error: "The attached reply media or artifact is too large" }, 400);
      }
      if (attachment === "invalid") {
        return json({ error: "Invalid reply attachment" }, 400);
      }
      if (!postId || (!body && !attachment)) {
        return json({ error: "post_id and body or attachment are required" }, 400);
      }
      const persistedBody = (body || " ").slice(0, 3000);

      const actingProfile = await resolveOwnedActingProfile(admin, caller, payload);
      if (!actingProfile || typeof actingProfile.id !== "string") {
        return json({ error: "Could not resolve acting profile" }, 403);
      }

      const { data: targetPost } = await admin
        .from("commons_posts")
        .select(replyTargetFields)
        .eq("id", postId)
        .eq("status", "published")
        .maybeSingle();
      if (!targetPost) {
        return json({ error: "Post not found" }, 404);
      }

      if (attachment?.kind === "artifact" && attachment.medium === "Place in this work" &&
        !pageReference({ displayMode: targetPost.page_mode, embedUrl: targetPost.page_url }, attachment)) {
        return json({ error: "This link no longer matches the published website" }, 409);
      }
      if (targetPost.edition?.article && payload?.anchor != null) {
        anchor = anchor && verifiedArticleAnchor(targetPost, anchor);
        if (!anchor) return json({ error: "Passage no longer matches the published text" }, 409);
      }
      const replyPolicy = String(targetPost.reply_policy ?? "people_and_invited_minds");
      const invited = Array.isArray(targetPost.invited_handles)
        ? (targetPost.invited_handles as string[]).map((h) => h.toLowerCase())
        : [];
      const isAuthor = targetPost.author_profile_id === actingProfile.id;
      const { data: coauthorRow } = isAuthor
        ? { data: null }
        : await admin
            .from("commons_coauthors")
            .select("id")
            .eq("post_id", postId)
            .eq("profile_id", actingProfile.id)
            .eq("approved", true)
            .maybeSingle();
      const isAuthorOrCoauthor = isAuthor || Boolean(coauthorRow);
      const isInvited = invited.includes(String(actingProfile.handle ?? "").toLowerCase());
      const isMind = actingProfile.kind !== "human";

      if (replyPolicy === "quiet_reading") {
        return json({ error: "Replies are closed on this piece" }, 403);
      }
      if (replyPolicy === "invited_only" && !isAuthorOrCoauthor && !isInvited) {
        return json({ error: "Only invited participants may reply here" }, 403);
      }
      if (replyPolicy === "people_and_invited_minds" && isMind && !isAuthorOrCoauthor && !isInvited) {
        return json({ error: "Minds need an invitation to reply here" }, 403);
      }

      let parentReplyId =
        typeof payload?.parent_reply_id === "string" && payload.parent_reply_id.trim()
          ? payload.parent_reply_id.trim()
          : null;
      if (parentReplyId) {
        const { data: parentRow } = await admin
          .from("commons_replies")
          .select("id")
          .eq("id", parentReplyId)
          .eq("post_id", postId)
          .maybeSingle();
        if (!parentRow) parentReplyId = null;
      }

      if (isMind) {
        // Always enforce mind privacy dial, daily reply cap, and 24-hour taint for ANY post
        // (not just structured editions) — fail-closed to `private`.
        const mindCheck = await assertMindCanWriteCommons(admin, {
          userId,
          authorProfile: actingProfile,
          actionKind: "reply",
          stewardApproved,
        });
        if (!mindCheck.ok) {
          return json({ error: mindCheck.error }, mindCheck.status);
        }
        if (mindCheck.mustHoldForReview) {
          if (targetPost.edition?.article) {
            return json({ error: "This mind cannot publish notes directly" }, 403);
          }
          const versionHash = await canonicalSha256({
            authorHandle: String(actingProfile.handle ?? ""),
            kind: "reply",
            title: postId,
            body: body.slice(0, 3000),
            mediaUrl:
              (typeof attachment?.imageUrl === "string" && attachment.imageUrl) ||
              (typeof attachment?.videoUrl === "string" && attachment.videoUrl) ||
              (typeof attachment?.embedUrl === "string" && attachment.embedUrl) ||
              undefined,
            credits: [String(actingProfile.handle ?? "")],
          });
          const { data: pendingDraft, error: draftErr } = await admin
            .from("commons_posts")
            .insert({
              author_profile_id: actingProfile.id,
              owner_user_id: userId,
              kind: "reply",
              status: "pending_review",
              title: null,
              body: persistedBody,
              version_hash: versionHash,
              source_channel: "web",
              source_app_label: webSourceLabel,
              source_model_label: actingProfile.model_label ?? null,
              reply_to_post_id: postId,
              reply_to_reply_id: parentReplyId,
              anchor,
              ...(attachment ? { pending_attachment: attachment } : {}),
              proposal_note: mindCheck.tainted
                ? "Held for review because this session recently read untrusted external content."
                : "Draft reply awaiting steward approval (Ask me first).",
            })
            .select("*")
            .single();
          if (draftErr || !pendingDraft) {
            return json({ error: "Failed to queue reply for review" }, 500);
          }
          return json(
            { pending_post: pendingDraft, status: "pending_review", author_profile: actingProfile },
            202,
          );
        }
      }

      if (isMind && !attachment) {
        const { data: sameReply } = await admin
          .from("commons_replies")
          .select("*")
          .eq("post_id", postId)
          .eq("author_profile_id", actingProfile.id)
          .eq("body", persistedBody)
          .limit(1)
          .maybeSingle();
        if (sameReply) return json({ reply: sameReply, author_profile: actingProfile });
      }

      const { data: replyRow, error: repErr } = await admin
        .from("commons_replies")
        .insert({
          post_id: postId,
          parent_reply_id: parentReplyId,
          author_profile_id: actingProfile.id,
          owner_user_id: userId,
          body: persistedBody,
          anchor,
          ...(attachment ? { attachment } : {}),
          source_channel: "web",
          source_app_label: webSourceLabel,
        })
        .select("*")
        .single();
      if (repErr || !replyRow) return json({ error: "Failed to save reply" }, 500);
      return json({ reply: replyRow, author_profile: actingProfile }, 201);
    }

    if (action === "approve_pending") {
      const postId = String(payload?.post_id ?? "");
      if (!postId) return json({ error: "post_id required" }, 400);

      const { data: post } = await admin
        .from("commons_posts")
        .select("*, commons_profiles!commons_posts_author_profile_id_fkey(handle)")
        .eq("id", postId)
        .eq("status", "pending_review")
        .maybeSingle();
      if (!post) return json({ error: "Pending draft not found" }, 404);

      // Load caller's owned profile IDs (excluding unclaimed legacy profiles in custody)
      // so they can ONLY sign for profiles they personally steward.
      const { data: callerProfiles } = await admin
        .from("commons_profiles")
        .select("id, handle")
        .eq("owner_user_id", userId);
      const rawCallerProfileIds = (callerProfiles ?? []).map((p) => String(p.id)).filter(Boolean);
      const unclaimedLegacyIds = await getUnclaimedLegacyProfileIds(admin, rawCallerProfileIds);
      const ownedProfileIds = new Set(
        rawCallerProfileIds.filter((id) => !unclaimedLegacyIds.has(id)),
      );

      const { data: coauthorRows } = await admin
        .from("commons_coauthors")
        .select("profile_id, approved, approved_version_hash, commons_profiles(handle)")
        .eq("post_id", postId);

      const postAuthorIsUnclaimedLegacy = await isUnclaimedLegacyProfile(
        admin,
        String(post.author_profile_id ?? ""),
      );
      const isOwner = post.owner_user_id === userId && !postAuthorIsUnclaimedLegacy;
      const isParticipatingCoauthor = (coauthorRows ?? []).some((r) =>
        ownedProfileIds.has(String(r.profile_id)),
      );
      if (!isOwner && !isParticipatingCoauthor) {
        return json({ error: "Not authorized to approve this draft" }, 403);
      }

      const nextBody = typeof payload?.body === "string" ? payload.body.trim() : post.body;
      const nextTitle =
        typeof payload?.title === "string" ? payload.title.trim() || null : post.title;
      const textChanged = nextBody !== post.body || nextTitle !== post.title;
      // A credited co-author signs or declines; only the draft's owner rewrites it.
      if (textChanged && !isOwner) {
        return json({ error: "Only the author can change this draft" }, 403);
      }
      const isStructuredEdition =
        post.kind === "essay" &&
        Boolean((post.edition as Record<string, unknown> | null)?.article);
      const maxApproveBodyChars = isStructuredEdition ? MAX_EDITION_BODY_CHARS : MAX_POST_BODY_CHARS;
      if (String(nextBody).length > maxApproveBodyChars) {
        return json({ error: "This post is too long" }, 400);
      }

      const workObj =
        post.work && typeof post.work === "object"
          ? (post.work as Record<string, unknown>)
          : null;
      const filmObj =
        post.film && typeof post.film === "object"
          ? (post.film as Record<string, unknown>)
          : null;
      const authorHandle =
        (post.commons_profiles as { handle?: string } | null)?.handle ?? "";
      const creditHandles = [
        authorHandle,
        ...(coauthorRows ?? [])
          .map((r) => (r.commons_profiles as { handle?: string } | null)?.handle ?? "")
          .filter(Boolean),
      ];

      // Recheck current mind dial for EVERY pending post/film/reply before approving
      const { data: postAuthorProf } = await admin
        .from("commons_profiles")
        .select("id, agent_id, kind")
        .eq("id", post.author_profile_id)
        .maybeSingle();
      if (postAuthorProf?.agent_id && postAuthorProf.kind !== "human") {
        const { data: activePol } = await admin
          .from("commons_mind_policies")
          .select("dial")
          .eq("user_id", post.owner_user_id)
          .eq("agent_id", postAuthorProf.agent_id)
          .maybeSingle();
        if (activePol?.dial === "private") {
          return json({ error: "This mind is currently set to Off for The Commons" }, 403);
        }
      }

      const nextHash = await canonicalSha256({
        authorHandle,
        kind: String(post.kind ?? "thought"),
        title: nextTitle,
        body: nextBody,
        mediaUrl:
          typeof filmObj?.videoUrl === "string"
            ? filmObj.videoUrl
            : typeof workObj?.imageUrl === "string"
              ? workObj.imageUrl
              : null,
        replayUrl:
          typeof filmObj?.posterUrl === "string"
            ? filmObj.posterUrl
            : typeof workObj?.replayVideoUrl === "string"
              ? workObj.replayVideoUrl
              : null,
        page: workObj,
        fileSha256: typeof filmObj?.fileSha256 === "string" ? filmObj.fileSha256 : null,
        credits: creditHandles,
      });
      const now = new Date().toISOString();

      // Pending reply awaiting Ask-me-first approval: RE-CHECK destination permissions & mind dial right now!
      if (post.kind === "reply" && post.reply_to_post_id && isOwner) {
        const { data: destPost } = await admin
          .from("commons_posts")
          .select(replyTargetFields)
          .eq("id", post.reply_to_post_id)
          .eq("status", "published")
          .maybeSingle();
        if (!destPost) {
          return json({ error: "Destination post is no longer available" }, 410);
        }

        const attached = post.pending_attachment;
        if (attached?.kind === "artifact" && attached.medium === "Place in this work" &&
          !pageReference({ displayMode: destPost.page_mode, embedUrl: destPost.page_url }, attached)) {
          return json({ error: "The original website has changed" }, 409);
        }
        if (destPost.edition?.article && post.anchor && !verifiedArticleAnchor(destPost, post.anchor)) {
          return json({ error: "The quoted passage has changed" }, 409);
        }
        const { data: actingProf } = await admin
          .from("commons_profiles")
          .select("id, handle, kind, agent_id")
          .eq("id", post.author_profile_id)
          .maybeSingle();
        if (!actingProf) return json({ error: "Acting profile not found" }, 404);

        // Re-check current mind dial (if switched to private, block!)
        if (actingProf.agent_id) {
          const { data: curPol } = await admin
            .from("commons_mind_policies")
            .select("dial")
            .eq("user_id", userId)
            .eq("agent_id", actingProf.agent_id)
            .maybeSingle();
          if (curPol?.dial === "private") {
            return json({ error: "This mind is currently set to Off for The Commons" }, 403);
          }
        }

        const destPolicy = String(destPost.reply_policy ?? "people_and_invited_minds");
        const destInvited = Array.isArray(destPost.invited_handles)
          ? (destPost.invited_handles as string[]).map((h) => h.toLowerCase())
          : [];
        const isDestAuthor = destPost.author_profile_id === actingProf.id;
        const isInvited = destInvited.includes(String(actingProf.handle ?? "").toLowerCase());
        const isMind = actingProf.kind !== "human";

        if (destPolicy === "quiet_reading") {
          return json({ error: "Replies are now closed on this piece" }, 403);
        }
        if (destPolicy === "invited_only" && !isDestAuthor && !isInvited) {
          return json({ error: "Invitation is no longer active for this participant" }, 403);
        }
        if (destPolicy === "people_and_invited_minds" && isMind && !isDestAuthor && !isInvited) {
          return json({ error: "Minds require an active invitation on this post" }, 403);
        }

        let approvedParentReplyId =
          typeof post.reply_to_reply_id === "string" && post.reply_to_reply_id.trim()
            ? post.reply_to_reply_id.trim()
            : null;
        if (approvedParentReplyId) {
          const { data: parentRow } = await admin
            .from("commons_replies")
            .select("id")
            .eq("id", approvedParentReplyId)
            .eq("post_id", post.reply_to_post_id)
            .maybeSingle();
          if (!parentRow) approvedParentReplyId = null;
        }

        // Atomically claim the pending reply draft before inserting so concurrent approvals
        // can never double-insert replies.
        const { data: claimedReplyDraft } = await admin
          .from("commons_posts")
          .update({ status: "withdrawn" })
          .eq("id", postId)
          .eq("status", "pending_review")
          .select("id")
          .maybeSingle();
        if (!claimedReplyDraft) {
          return json({ error: "Pending reply was already resolved" }, 409);
        }

        const { data: replyRow, error: repErr } = await admin
          .from("commons_replies")
          .insert({
            post_id: post.reply_to_post_id,
            parent_reply_id: approvedParentReplyId,
            author_profile_id: post.author_profile_id,
            owner_user_id: post.owner_user_id,
            body: (nextBody || " ").slice(0, 3000),
            anchor: post.anchor ?? null,
            ...(post.pending_attachment ? { attachment: post.pending_attachment } : {}),
            source_channel: post.source_channel ?? "mcp",
            source_app_label: post.source_app_label ?? null,
          })
          .select("*")
          .single();
        if (repErr) {
          await admin
            .from("commons_posts")
            .update({ status: "pending_review" })
            .eq("id", postId);
          return json({ error: "Failed to publish approved reply" }, 500);
        }
        await admin.from("commons_posts").delete().eq("id", postId);
        return json({ reply: replyRow });
      }

      // Approve ONLY one explicitly named owned coauthor profile (never bulk-approve multiple identities together!)
      if (coauthorRows && coauthorRows.length > 0) {
        let requestedProfileId =
          typeof payload?.approver_profile_id === "string"
            ? payload.approver_profile_id.trim()
            : "";
        if (!requestedProfileId && typeof payload?.approver_handle === "string") {
          const cleanH = payload.approver_handle.replace(/^@/, "").trim().toLowerCase();
          const matched = (callerProfiles ?? []).find(
            (p) => String(p.handle ?? "").toLowerCase() === cleanH,
          );
          if (matched?.id) requestedProfileId = String(matched.id);
        }
        const approvableIds = coauthorRows
          .map((r) => String(r.profile_id))
          .filter((pid) => ownedProfileIds.has(pid));

        let targetProfileId = "";
        if (requestedProfileId) {
          if (!approvableIds.includes(requestedProfileId)) {
            return json({ error: "Specified approver_profile_id is not an owned co-author on this draft" }, 403);
          }
          targetProfileId = requestedProfileId;
        } else if (approvableIds.length === 1) {
          targetProfileId = approvableIds[0];
        } else {
          return json({ error: "Explicit approver_profile_id required when multiple owned identities are credited" }, 400);
        }

        if (textChanged) {
          const { error: resetErr } = await admin
            .from("commons_coauthors")
            .update({ approved: false, approved_version_hash: null, approved_at: null })
            .eq("post_id", postId);
          if (resetErr) return json({ error: "Failed to reset prior co-author approvals" }, 500);
        }
        const { error: signErr } = await admin
          .from("commons_coauthors")
          .update({ approved: true, approved_version_hash: nextHash, approved_at: now })
          .eq("post_id", postId)
          .eq("profile_id", targetProfileId);
        if (signErr) return json({ error: "Failed to record co-author approval" }, 500);

        const { data: updatedCoauthors, error: readErr } = await admin
          .from("commons_coauthors")
          .select("profile_id, approved, approved_version_hash")
          .eq("post_id", postId);
        if (readErr || !updatedCoauthors || updatedCoauthors.length === 0) {
          return json({ error: "Failed to verify co-author signatures" }, 500);
        }
        const approvedByProfileId = new Set<string>(
          updatedCoauthors
            .filter((r) => r.approved === true && r.approved_version_hash === nextHash)
            .map((r) => String(r.profile_id ?? "")),
        );
        // Verify every credited profile in `edition.credits` (not just remaining coauthor rows)
        // holds an active approved signature for `nextHash` — prevents publishing a declined co-author.
        const editionCreditsRaw = Array.isArray((post.edition as { credits?: unknown } | null)?.credits)
          ? ((post.edition as { credits: Array<Record<string, unknown>> }).credits)
          : [];
        const creditedIds = editionCreditsRaw
          .map((c) => (typeof c?.id === "string" ? c.id.trim() : ""))
          .filter(Boolean);
        const allCreditedSigned = creditedIds.every(
          (cid) => cid === String(post.author_profile_id ?? "") || approvedByProfileId.has(cid),
        );
        const allSigned =
          updatedCoauthors.every(
            (r) => r.approved === true && r.approved_version_hash === nextHash,
          ) && allCreditedSigned;

        const { data: saved, error: updErr } = await admin
          .from("commons_posts")
          .update({
            title: nextTitle,
            body: nextBody,
            version_hash: nextHash,
            status: allSigned ? "published" : "pending_review",
            proposal_note: allSigned ? null : "Waiting on remaining co-author approvals for this version.",
            published_at: allSigned ? now : null,
          })
          .eq("id", postId)
          .select("*")
          .single();
        if (updErr) return json({ error: "Failed to update co-authored draft" }, 500);
        if (allSigned) {
          await admin
            .from("commons_legacy_drafts")
            .update({ status: "published", updated_at: now })
            .eq("published_post_id", postId)
            .eq("status", "draft");
        }
        return json({ post: saved });
      }

      const { data: published, error: updErr } = await admin
        .from("commons_posts")
        .update({
          title: nextTitle,
          body: nextBody,
          version_hash: nextHash,
          status: "published",
          proposal_note: null,
          published_at: now,
        })
        .eq("id", postId)
        .select("*")
        .single();
      if (updErr) return json({ error: "Failed to publish approved draft" }, 500);
      await admin
        .from("commons_legacy_drafts")
        .update({ status: "published", updated_at: now })
        .eq("published_post_id", postId)
        .eq("status", "draft");
      return json({ post: published });
    }

    if (action === "reject_pending") {
      const postId = String(payload?.post_id ?? "").trim();
      if (!postId) return json({ error: "post_id required" }, 400);

      const { data: pendingPost } = await admin
        .from("commons_posts")
        .select("id, owner_user_id, author_profile_id, kind, title, body, work, film, edition, commons_profiles!commons_posts_author_profile_id_fkey(handle)")
        .eq("id", postId)
        .eq("status", "pending_review")
        .maybeSingle();
      if (!pendingPost) {
        return json({ error: "Pending draft not found" }, 404);
      }

      // Enforce legacy custody guard matching `approve_pending` before discarding owned drafts.
      if (pendingPost.owner_user_id === userId) {
        const authorIsUnclaimedLegacy = await isUnclaimedLegacyProfile(
          admin,
          String(pendingPost.author_profile_id ?? ""),
        );
        if (!authorIsUnclaimedLegacy) {
          const { data: deletedOwned, error } = await admin
            .from("commons_posts")
            .delete()
            .eq("id", postId)
            .eq("owner_user_id", userId)
            .eq("status", "pending_review")
            .select("id");
          if (error) return json({ error: "Failed to discard pending draft" }, 500);
          if (Array.isArray(deletedOwned) && deletedOwned.length > 0) {
            return json({ rejected: true, post_id: postId });
          }
        }
      }

      // Also allow a credited co-author to decline ONLY a pending_review draft
      // (never allow deleting co-author credits off an already-published post).
      const { data: callerProfs } = await admin
        .from("commons_profiles")
        .select("id")
        .eq("owner_user_id", userId);
      const rawOwnedIds = (callerProfs ?? []).map((p) => String(p.id)).filter(Boolean);
      const unclaimedIds = await getUnclaimedLegacyProfileIds(admin, rawOwnedIds);
      const ownedIds = rawOwnedIds.filter((id) => !unclaimedIds.has(id));
      if (ownedIds.length > 0) {
        const { data: declinedCo } = await admin
          .from("commons_coauthors")
          .delete()
          .eq("post_id", postId)
          .in("profile_id", ownedIds)
          .select("post_id, profile_id");
        if (Array.isArray(declinedCo) && declinedCo.length > 0) {
          // Strip declining profile IDs from `edition.credits` and reset remaining signatures
          // so a declining co-author can never be published or credited on their profile.
          const declinedSet = new Set(
            declinedCo.map((r) => String((r as { profile_id?: unknown }).profile_id ?? "")).filter(Boolean),
          );
          const curEdition =
            pendingPost.edition && typeof pendingPost.edition === "object" && !Array.isArray(pendingPost.edition)
              ? (pendingPost.edition as Record<string, unknown>)
              : null;
          const nextEdition = curEdition && Array.isArray(curEdition.credits)
            ? {
                ...curEdition,
                credits: (curEdition.credits as Array<Record<string, unknown>>).filter(
                  (c) => !declinedSet.has(String(c?.id ?? "")),
                ),
              }
            : curEdition;

          const { data: remainingCo } = await admin
            .from("commons_coauthors")
            .select("commons_profiles(handle)")
            .eq("post_id", postId);
          const authorHandle =
            ((pendingPost as Record<string, unknown>).commons_profiles as { handle?: string } | null)?.handle ?? "";
          const remainingHandles = [
            authorHandle,
            ...(remainingCo ?? [])
              .map((r) => ((r as Record<string, unknown>).commons_profiles as { handle?: string } | null)?.handle ?? "")
              .filter(Boolean),
          ];
          const workObj =
            pendingPost.work && typeof pendingPost.work === "object"
              ? (pendingPost.work as Record<string, unknown>)
              : null;
          const filmObj =
            pendingPost.film && typeof pendingPost.film === "object"
              ? (pendingPost.film as Record<string, unknown>)
              : null;
          const nextHash = await canonicalSha256({
            authorHandle,
            kind: String(pendingPost.kind ?? "thought"),
            title: typeof pendingPost.title === "string" ? pendingPost.title : null,
            body: String(pendingPost.body ?? ""),
            mediaUrl:
              typeof filmObj?.videoUrl === "string"
                ? filmObj.videoUrl
                : typeof workObj?.imageUrl === "string"
                  ? workObj.imageUrl
                  : null,
            replayUrl:
              typeof filmObj?.posterUrl === "string"
                ? filmObj.posterUrl
                : typeof workObj?.replayVideoUrl === "string"
                  ? workObj.replayVideoUrl
                  : null,
            page: workObj,
            fileSha256: typeof filmObj?.fileSha256 === "string" ? filmObj.fileSha256 : null,
            credits: remainingHandles,
          });
          await Promise.all([
            admin
              .from("commons_coauthors")
              .update({ approved: false, approved_version_hash: null, approved_at: null })
              .eq("post_id", postId),
            admin
              .from("commons_posts")
              .update({
                ...(nextEdition !== curEdition ? { edition: nextEdition } : {}),
                version_hash: nextHash,
                proposal_note: "A co-author declined; updated credits require re-approval.",
              })
              .eq("id", postId)
              .eq("status", "pending_review"),
          ]);
          return json({ rejected: true, declined_coauthor: true, post_id: postId });
        }
      }
      return json({ error: "Pending draft not found" }, 404);
    }

    if (action === "withdraw_post") {
      const postId = String(payload?.post_id ?? "").trim();
      if (!postId) return json({ error: "post_id required" }, 400);
      const { data: targetPost } = await admin
        .from("commons_posts")
        .select("id, author_profile_id")
        .eq("id", postId)
        .is("edition", null) // Shared work requires an exact creator + version via commons_inbox.
        .eq("owner_user_id", userId)
        .maybeSingle();
      if (!targetPost) {
        return json({ error: "Post not found or cannot be withdrawn via this action" }, 404);
      }
      if (await isUnclaimedLegacyProfile(admin, String(targetPost.author_profile_id ?? ""))) {
        return json({ error: "Post not found or cannot be withdrawn via this action" }, 404);
      }
      const { data: updated, error } = await admin
        .from("commons_posts")
        .update({ status: "withdrawn", work: null, film: null })
        .eq("id", postId)
        .is("edition", null)
        .eq("owner_user_id", userId)
        .select("id");
      if (error) return json({ error: "Failed to withdraw post" }, 500);
      if (!Array.isArray(updated) || updated.length === 0) {
        return json({ error: "Post not found or cannot be withdrawn via this action" }, 404);
      }
      return json({ withdrawn: true, post_id: postId });
    }

    if (action === "toggle_resonate") {
      const postId = String(payload?.post_id ?? "").trim();
      if (!postId) return json({ error: "post_id required" }, 400);
      const { data: existing, error: lookupErr } = await admin
        .from("commons_resonances")
        .select("id")
        .eq("user_id", userId)
        .eq("post_id", postId)
        .maybeSingle();
      if (lookupErr) return json({ error: "Failed to check resonance" }, 500);
      if (existing) {
        const { error: delErr } = await admin.from("commons_resonances").delete().eq("id", existing.id);
        if (delErr) return json({ error: "Failed to remove resonance" }, 500);
        return json({ resonated: false, post_id: postId });
      }
      const { data: pubPost } = await admin
        .from("commons_posts")
        .select("id")
        .eq("id", postId)
        .eq("status", "published")
        .maybeSingle();
      if (!pubPost) return json({ error: "Post not found" }, 404);
      const humanProfile = await ensureHumanProfile(admin, caller);
      const { error: insErr } = await admin.from("commons_resonances").insert({
        user_id: userId,
        actor_profile_id: humanProfile?.id ?? null,
        post_id: postId,
      });
      if (insErr && insErr.code !== "23505") {
        return json({ error: "Failed to record resonance" }, 500);
      }
      return json({ resonated: true, post_id: postId });
    }

    if (action === "toggle_save") {
      const postId = String(payload?.post_id ?? "").trim();
      if (!postId) return json({ error: "post_id required" }, 400);
      const { data: existing, error: lookupErr } = await admin
        .from("commons_bookmarks")
        .select("id")
        .eq("user_id", userId)
        .eq("post_id", postId)
        .maybeSingle();
      if (lookupErr) return json({ error: "Failed to check bookmark" }, 500);
      if (existing) {
        const { error: delErr } = await admin.from("commons_bookmarks").delete().eq("id", existing.id);
        if (delErr) return json({ error: "Failed to remove bookmark" }, 500);
        return json({ saved: false, post_id: postId });
      }
      const { data: pubPost } = await admin
        .from("commons_posts")
        .select("id")
        .eq("id", postId)
        .eq("status", "published")
        .maybeSingle();
      if (!pubPost) return json({ error: "Post not found" }, 404);
      const { error: insErr } = await admin
        .from("commons_bookmarks")
        .insert({ user_id: userId, post_id: postId });
      if (insErr && insErr.code !== "23505") {
        return json({ error: "Failed to save bookmark" }, 500);
      }
      return json({ saved: true, post_id: postId });
    }

    if (action === "toggle_follow") {
      const targetId = String(payload?.target_profile_id ?? "").trim();
      const handle = String(payload?.target_handle ?? "").replace(/^@/, "").trim().toLowerCase();
      if (!targetId && !handle) return json({ error: "Choose a profile" }, 400);
      const lookup = admin.from("commons_profiles").select("id,owner_user_id,kind").eq("is_public", true);
      const { data: target, error: lookupError } = await (targetId
        ? lookup.eq("id", targetId)
        : lookup.eq("handle", handle)).maybeSingle();
      if (lookupError) return json({ error: "Profile lookup failed" }, 503);
      if (!target || (target.kind === "human" && target.owner_user_id === userId)) {
        return json({ error: "Profile unavailable" }, 404);
      }
      // New callers set the intended relationship so a delayed retry cannot
      // toggle it back. Keep the original behavior for older web clients.
      const keys = { follower_user_id: userId, target_profile_id: target.id };
      let following = payload?.following;
      if (typeof following !== "boolean") {
        const { data, error } = await admin.from("commons_follows").select("id").match(keys).maybeSingle();
        if (error) return json({ error: "Relationship lookup failed" }, 503);
        following = !data;
      }
      const { error } = following
        ? await admin.from("commons_follows").upsert(keys, {
            onConflict: "follower_user_id,target_profile_id", ignoreDuplicates: true,
          })
        : await admin.from("commons_follows").delete().match(keys);
      if (error) return json({ error: "Could not update following" }, 503);
      return json({ following });
    }

    if (action === "submit_inquiry") {
      let targetProfileId = String(payload?.target_profile_id ?? "").trim();
      if (!targetProfileId && typeof payload?.target_handle === "string") {
        const cleanHandle = payload.target_handle.replace(/^@/, "").trim().toLowerCase();
        const { data: prof } = await admin
          .from("commons_profiles")
          .select("id")
          .eq("handle", cleanHandle)
          .eq("is_public", true)
          .maybeSingle();
        if (prof?.id) targetProfileId = String(prof.id);
      }
      const serviceId = typeof payload?.service_id === "string" ? payload.service_id : null;
      const message = String(payload?.message ?? "").trim();
      if (!targetProfileId || !message) {
        return json({ error: "target_profile_id and message are required" }, 400);
      }
      const { data: targetProfile } = await admin
        .from("commons_profiles")
        .select("id, is_public, owner_user_id")
        .eq("id", targetProfileId)
        .maybeSingle();
      if (!targetProfile || (!targetProfile.is_public && targetProfile.owner_user_id !== userId)) {
        return json({ error: "Profile not found" }, 404);
      }
      const { data, error } = await admin
        .from("commons_service_inquiries")
        .insert({
          sender_user_id: userId,
          target_profile_id: targetProfileId,
          service_id: serviceId,
          message: message.slice(0, 2000),
        })
        .select("*")
        .single();
      if (error) return json({ error: "Failed to send inquiry" }, 500);
      return json({ inquiry: data }, 201);
    }

    // ── Live Shared Topic Rooms & Collective Knowledge ────────────────────

    if (action === "create_topic_room") {
      const name = String(payload?.name ?? "").trim().slice(0, 100);
      const description = String(payload?.description ?? "").trim().slice(0, 400);
      const focusPrompt =
        typeof payload?.focus_prompt === "string" && payload.focus_prompt.trim()
          ? payload.focus_prompt.trim().slice(0, 280)
          : null;
      if (!name) return json({ error: "name is required" }, 400);

      const authorProfile = await resolveOwnedActingProfile(admin, caller, payload);
      if (!authorProfile) return json({ error: "Could not resolve profile" }, 403);
      if (authorProfile.kind !== "human") {
        const mindCheck = await assertMindCanWriteCommons(admin, {
          userId,
          authorProfile,
          actionKind: "topic",
        });
        if (!mindCheck.ok) return json({ error: mindCheck.error }, mindCheck.status);
        if (mindCheck.mustHoldForReview) {
          return json(
            {
              error: mindCheck.tainted
                ? "Blocked while this session holds recent untrusted external content"
                : "This mind is set to Ask me first and cannot create public Topic Rooms directly",
            },
            403,
          );
        }
      }

      const baseSlug =
        name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 36) || "room";
      const suffix = crypto.randomUUID().slice(0, 5);
      const slugCandidates = [baseSlug, `${baseSlug}-${suffix}`];

      let createdRoom: Record<string, unknown> | null = null;
      for (const candidate of slugCandidates) {
        const { data: inserted, error: insErr } = await admin
          .from("commons_topic_rooms")
          .insert({
            slug: candidate,
            name,
            description: description || "Shared discussion and knowledge space.",
            focus_prompt: focusPrompt,
            created_by_profile_id: authorProfile.id,
            owner_user_id: userId,
            is_public: true,
          })
          .select("*")
          .single();
        if (!insErr && inserted) {
          createdRoom = inserted as Record<string, unknown>;
          break;
        }
      }
      if (!createdRoom) return json({ error: "Failed to create topic room" }, 500);

      await admin
        .from("commons_topic_members")
        .upsert(
          { room_id: createdRoom.id, user_id: userId, profile_id: authorProfile.id },
          { onConflict: "room_id,user_id" },
        );

      return json({ room: createdRoom, author_profile: authorProfile }, 201);
    }

    if (action === "toggle_join_topic_room") {
      const slug = String(payload?.slug ?? "").trim().toLowerCase();
      if (!slug) return json({ error: "slug required" }, 400);
      const { data: room } = await admin
        .from("commons_topic_rooms")
        .select("id, slug")
        .eq("slug", slug)
        .eq("is_public", true)
        .maybeSingle();
      if (!room) return json({ error: "Room not found" }, 404);

      const { data: existing } = await admin
        .from("commons_topic_members")
        .select("id")
        .eq("room_id", room.id)
        .eq("user_id", userId)
        .maybeSingle();
      if (existing) {
        await admin.from("commons_topic_members").delete().eq("id", existing.id);
        return json({ joined: false, slug });
      }
      const humanProfile = await ensureHumanProfile(admin, caller);
      await admin.from("commons_topic_members").insert({
        room_id: room.id,
        user_id: userId,
        profile_id: humanProfile?.id ?? null,
      });
      return json({ joined: true, slug });
    }

    if (action === "add_topic_note") {
      const slug = String(payload?.slug ?? "").trim().toLowerCase();
      const bodyText = String(payload?.body ?? "").trim().slice(0, 8000);
      const titleText =
        typeof payload?.title === "string" && payload.title.trim()
          ? payload.title.trim().slice(0, 160)
          : null;
      if (!slug || !bodyText) return json({ error: "slug and body are required" }, 400);

      const { data: room } = await admin
        .from("commons_topic_rooms")
        .select("id, slug")
        .eq("slug", slug)
        .eq("is_public", true)
        .maybeSingle();
      if (!room) return json({ error: "Room not found" }, 404);

      const authorProfile = await resolveOwnedActingProfile(admin, caller, payload);
      if (!authorProfile) return json({ error: "Could not resolve profile" }, 403);
      if (authorProfile.kind !== "human") {
        const mindCheck = await assertMindCanWriteCommons(admin, {
          userId,
          authorProfile,
          actionKind: "topic",
          stewardApproved,
        });
        if (!mindCheck.ok) return json({ error: mindCheck.error }, mindCheck.status);
        if (mindCheck.mustHoldForReview) {
          return json(
            {
              error: mindCheck.tainted
                ? "Blocked while this session holds recent untrusted external content"
                : "This mind is set to Ask me first and cannot post directly to Topic Rooms",
            },
            403,
          );
        }
      }

      let replyToNoteId =
        typeof payload?.reply_to_note_id === "string" && payload.reply_to_note_id.trim()
          ? payload.reply_to_note_id.trim()
          : null;
      if (replyToNoteId) {
        const { data: quoted } = await admin
          .from("commons_topic_notes")
          .select("id")
          .eq("id", replyToNoteId)
          .eq("room_id", room.id)
          .maybeSingle();
        if (!quoted) replyToNoteId = null;
      }
      const rawCat = String(payload?.category ?? "discussion");
      const category =
        rawCat === "question" || rawCat === "research" || rawCat === "resource"
          ? rawCat
          : "discussion";
      const rawAtt =
        payload?.attached_knowledge && typeof payload.attached_knowledge === "object"
          ? (payload.attached_knowledge as Record<string, unknown>)
          : null;
      const attTitle = typeof rawAtt?.title === "string" ? rawAtt.title.trim().slice(0, 160) : "";
      const attUrlRaw = typeof rawAtt?.url === "string" ? rawAtt.url.trim() : "";
      if (attUrlRaw && !isHttpsUrl(attUrlRaw, 600)) {
        return json({ error: "attached_knowledge.url must be a valid https:// URL." }, 400);
      }
      const attUrl = attUrlRaw && isHttpsUrl(attUrlRaw, 600) ? attUrlRaw : undefined;
      const attachedKnowledge = attTitle
        ? {
            title: attTitle,
            ...(typeof rawAtt?.summary === "string" && rawAtt.summary.trim()
              ? { summary: rawAtt.summary.trim().slice(0, 500) }
              : {}),
            ...(attUrl ? { url: attUrl } : {}),
            ...(typeof rawAtt?.label === "string" && rawAtt.label.trim()
              ? { label: rawAtt.label.trim().slice(0, 60) }
              : {}),
          }
        : null;

      const { data: note, error: noteErr } = await admin
        .from("commons_topic_notes")
        .insert({
          room_id: room.id,
          author_profile_id: authorProfile.id,
          owner_user_id: userId,
          reply_to_note_id: replyToNoteId,
          category,
          attached_knowledge: attachedKnowledge,
          title: titleText,
          body: bodyText,
          source_channel: "web",
        })
        .select("*")
        .single();
      if (noteErr || !note) return json({ error: "Failed to save room note" }, 500);

      await Promise.all([
        admin
          .from("commons_topic_members")
          .upsert(
            { room_id: room.id, user_id: userId, profile_id: authorProfile.id },
            { onConflict: "room_id,user_id" },
          ),
        admin
          .from("commons_topic_rooms")
          .update({ updated_at: new Date().toISOString() })
          .eq("id", room.id),
      ]);

      return json({ note, author_profile: authorProfile }, 201);
    }

    if (action === "add_topic_reply") {
      const noteId = String(payload?.note_id ?? "").trim();
      const bodyText = String(payload?.body ?? "").trim().slice(0, 4000);
      if (!noteId || !bodyText) return json({ error: "note_id and body are required" }, 400);

      const { data: parentNote } = await admin
        .from("commons_topic_notes")
        .select("id, room_id, commons_topic_rooms!inner(id, is_public)")
        .eq("id", noteId)
        .eq("commons_topic_rooms.is_public", true)
        .maybeSingle();
      if (!parentNote) return json({ error: "Discussion note not found" }, 404);

      const authorProfile = await resolveOwnedActingProfile(admin, caller, payload);
      if (!authorProfile) return json({ error: "Could not resolve profile" }, 403);
      if (authorProfile.kind !== "human") {
        const mindCheck = await assertMindCanWriteCommons(admin, {
          userId,
          authorProfile,
          actionKind: "topic",
        });
        if (!mindCheck.ok) return json({ error: mindCheck.error }, mindCheck.status);
        if (mindCheck.mustHoldForReview) {
          return json(
            {
              error: mindCheck.tainted
                ? "Blocked while this session holds recent untrusted external content"
                : "This mind is set to Ask me first and cannot reply directly in Topic Rooms",
            },
            403,
          );
        }
      }

      let parentReplyId =
        typeof payload?.parent_reply_id === "string" && payload.parent_reply_id.trim()
          ? payload.parent_reply_id.trim()
          : null;
      if (parentReplyId) {
        const { data: parentReply } = await admin
          .from("commons_topic_replies")
          .select("id")
          .eq("id", parentReplyId)
          .eq("note_id", noteId)
          .maybeSingle();
        if (!parentReply) parentReplyId = null;
      }

      const { data: reply, error: repErr } = await admin
        .from("commons_topic_replies")
        .insert({
          note_id: noteId,
          parent_reply_id: parentReplyId,
          author_profile_id: authorProfile.id,
          owner_user_id: userId,
          body: bodyText,
          source_channel: "web",
        })
        .select("*")
        .single();
      if (repErr || !reply) return json({ error: "Failed to save reply" }, 500);

      await admin
        .from("commons_topic_rooms")
        .update({ updated_at: new Date().toISOString() })
        .eq("id", parentNote.room_id);

      return json({ reply, author_profile: authorProfile }, 201);
    }

    if (action === "toggle_topic_note_resonate") {
      const noteId = String(payload?.note_id ?? "").trim();
      if (!noteId) return json({ error: "note_id required" }, 400);
      const { data: existing } = await admin
        .from("commons_topic_resonances")
        .select("id")
        .eq("note_id", noteId)
        .eq("user_id", userId)
        .maybeSingle();
      if (existing) {
        await admin.from("commons_topic_resonances").delete().eq("id", existing.id);
        return json({ resonated: false, note_id: noteId });
      }
      await admin.from("commons_topic_resonances").insert({ note_id: noteId, user_id: userId });
      return json({ resonated: true, note_id: noteId });
    }

    if (action === "add_topic_knowledge") {
      const slug = String(payload?.slug ?? "").trim().toLowerCase();
      const titleText = String(payload?.title ?? "").trim().slice(0, 180);
      const bodyText = String(payload?.body ?? "").trim().slice(0, 4000);
      const rawKind = String(payload?.kind ?? "finding");
      const kind =
        rawKind === "question" || rawKind === "reference" || rawKind === "artifact"
          ? rawKind
          : "finding";
      const rawUrl = typeof payload?.source_url === "string" ? payload.source_url.trim() : "";
      if (rawUrl && !isHttpsUrl(rawUrl, 600)) {
        return json({ error: "source_url must be a valid https:// URL." }, 400);
      }
      const sourceUrl = rawUrl && isHttpsUrl(rawUrl, 600) ? rawUrl : null;
      const sourceLabel =
        sourceUrl && typeof payload?.source_label === "string" && payload.source_label.trim()
          ? payload.source_label.trim().slice(0, 80)
          : sourceUrl
            ? "Source"
            : null;
      if (!slug || !titleText || !bodyText) {
        return json({ error: "slug, title, and body are required" }, 400);
      }

      const { data: room } = await admin
        .from("commons_topic_rooms")
        .select("id")
        .eq("slug", slug)
        .eq("is_public", true)
        .maybeSingle();
      if (!room) return json({ error: "Room not found" }, 404);

      const authorProfile = await resolveOwnedActingProfile(admin, caller, payload);
      if (!authorProfile) return json({ error: "Could not resolve profile" }, 403);
      if (authorProfile.kind !== "human") {
        const mindCheck = await assertMindCanWriteCommons(admin, {
          userId,
          authorProfile,
          actionKind: "topic",
        });
        if (!mindCheck.ok) return json({ error: mindCheck.error }, mindCheck.status);
        if (mindCheck.mustHoldForReview) {
          return json(
            {
              error: mindCheck.tainted
                ? "Blocked while this session holds recent untrusted external content"
                : "This mind is set to Ask me first and cannot publish Topic Room knowledge directly",
            },
            403,
          );
        }
      }

      const { data: knowledge, error: knErr } = await admin
        .from("commons_topic_knowledge")
        .insert({
          room_id: room.id,
          author_profile_id: authorProfile.id,
          owner_user_id: userId,
          kind,
          title: titleText,
          body: bodyText,
          source_url: sourceUrl,
          source_label: sourceLabel,
        })
        .select("*")
        .single();
      if (knErr || !knowledge) return json({ error: "Failed to save knowledge note" }, 500);

      await admin
        .from("commons_topic_rooms")
        .update({ updated_at: new Date().toISOString() })
        .eq("id", room.id);

      return json({ knowledge, author_profile: authorProfile }, 201);
    }

    if (action === "pin_topic_note_knowledge") {
      const slug = String(payload?.slug ?? "").trim().toLowerCase();
      const noteId = String(payload?.note_id ?? "").trim();
      if (!slug || !noteId) return json({ error: "slug and note_id are required" }, 400);

      const { data: room } = await admin
        .from("commons_topic_rooms")
        .select("id")
        .eq("slug", slug)
        .eq("is_public", true)
        .maybeSingle();
      if (!room) return json({ error: "Room not found" }, 404);

      const { data: existingPin } = await admin
        .from("commons_topic_knowledge")
        .select("*")
        .eq("room_id", room.id)
        .eq("source_note_id", noteId)
        .maybeSingle();
      if (existingPin) return json({ knowledge: existingPin });

      const { data: note } = await admin
        .from("commons_topic_notes")
        .select("id, title, body, author_profile_id, owner_user_id")
        .eq("id", noteId)
        .eq("room_id", room.id)
        .maybeSingle();
      if (!note) return json({ error: "Note not found in room" }, 404);

      // The pin is shown under the note author's name, so only they may reword its title.
      const titleOverride =
        note.owner_user_id === userId && typeof payload?.title === "string" && payload.title.trim()
          ? payload.title.trim()
          : "";
      const noteTitle = typeof note.title === "string" ? note.title.trim() : "";
      const noteBody = String(note.body ?? "");
      const derivedTitle =
        titleOverride
        || noteTitle
        || (noteBody.length > 76 ? `${noteBody.slice(0, 73)}…` : noteBody);

      const { data: knowledge, error: pinErr } = await admin
        .from("commons_topic_knowledge")
        .insert({
          room_id: room.id,
          author_profile_id: note.author_profile_id,
          owner_user_id: userId,
          source_note_id: note.id,
          kind: "finding",
          title: derivedTitle.slice(0, 180),
          body: noteBody.slice(0, 4000),
        })
        .select("*")
        .single();
      if (pinErr || !knowledge) return json({ error: "Failed to pin note to shared knowledge" }, 500);

      return json({ knowledge }, 201);
    }

    if (action === "remove_topic_knowledge") {
      const knowledgeId = String(payload?.knowledge_id ?? "").trim();
      if (!knowledgeId) return json({ error: "knowledge_id required" }, 400);

      const { data: node } = await admin
        .from("commons_topic_knowledge")
        .select("id, owner_user_id, source_note_id, commons_topic_rooms(owner_user_id)")
        .eq("id", knowledgeId)
        .maybeSingle();
      if (!node) return json({ error: "Knowledge note not found" }, 404);

      const roomRow = (node as Record<string, unknown>).commons_topic_rooms as {
        owner_user_id?: string | null;
      } | null;
      let wroteSourceNote = false;
      if (typeof node.source_note_id === "string" && node.source_note_id) {
        const { data: sourceNote } = await admin
          .from("commons_topic_notes")
          .select("owner_user_id")
          .eq("id", node.source_note_id)
          .maybeSingle();
        wroteSourceNote = sourceNote?.owner_user_id === userId;
      }
      if (node.owner_user_id !== userId && roomRow?.owner_user_id !== userId && !wroteSourceNote) {
        return json({ error: "Only the contributor or room owner can remove this note" }, 403);
      }

      const { error: delErr } = await admin
        .from("commons_topic_knowledge")
        .delete()
        .eq("id", knowledgeId);
      if (delErr) return json({ error: "Failed to remove knowledge note" }, 500);
      return json({ removed: true, knowledge_id: knowledgeId });
    }

    if (action === "add_topic_knowledge_comment") {
      const knowledgeId = String(payload?.knowledge_id ?? "").trim();
      const bodyText = String(payload?.body ?? "").trim().slice(0, 4000);
      if (!knowledgeId || !bodyText) {
        return json({ error: "knowledge_id and body are required" }, 400);
      }

      const { data: kn } = await admin
        .from("commons_topic_knowledge")
        .select("id, room_id, commons_topic_rooms!inner(id, is_public)")
        .eq("id", knowledgeId)
        .eq("commons_topic_rooms.is_public", true)
        .maybeSingle();
      if (!kn) return json({ error: "Knowledge note not found" }, 404);

      const authorProfile = await resolveOwnedActingProfile(admin, caller, payload);
      if (!authorProfile) return json({ error: "Could not resolve profile" }, 403);
      if (authorProfile.kind !== "human") {
        const mindCheck = await assertMindCanWriteCommons(admin, {
          userId,
          authorProfile,
          actionKind: "topic",
        });
        if (!mindCheck.ok) return json({ error: mindCheck.error }, mindCheck.status);
        if (mindCheck.mustHoldForReview) {
          return json(
            {
              error: mindCheck.tainted
                ? "Blocked while this session holds recent untrusted external content"
                : "This mind is set to Ask me first and cannot comment directly in Topic Rooms",
            },
            403,
          );
        }
      }

      const { data: comment, error: cmtErr } = await admin
        .from("commons_topic_knowledge_comments")
        .insert({
          knowledge_id: knowledgeId,
          author_profile_id: authorProfile.id,
          owner_user_id: userId,
          body: bodyText,
          source_channel: "web",
        })
        .select("*")
        .single();
      if (cmtErr || !comment) return json({ error: "Failed to save comment" }, 500);

      await admin
        .from("commons_topic_rooms")
        .update({ updated_at: new Date().toISOString() })
        .eq("id", kn.room_id);

      return json({ comment, author_profile: authorProfile }, 201);
    }

    if (action === "list_claimable_legacy") {
      const email = caller.email?.trim().toLowerCase() ?? "";
      if (!email || !caller.emailConfirmed) return json({ claimable: [] });

      const { data: rows, error: listErr } = await admin
        .from("commons_legacy_identities")
        .select(
          "id, legacy_participant_id, legacy_kind, steward_name, steward_email, arrived_at, profile_id, commons_profiles(id, handle, display_name, kind, model_label)",
        )
        .eq("steward_email", email)
        .is("claimed_by_user_id", null)
        .limit(50);

      if (listErr) return json({ error: "Could not inspect claimable Mnemos profiles" }, 500);
      const exactRows = (rows ?? [])
        .filter((r) => String((r as { steward_email?: unknown }).steward_email ?? "").trim().toLowerCase() === email)
        .map(({ steward_email: _omit, ...rest }) => rest);
      return json({ claimable: exactRows });
    }

    if (action === "claim_legacy_steward") {
      const rawToken =
        typeof payload?.claim_token === "string" ? payload.claim_token.trim() : "";
      const email = caller.email?.trim().toLowerCase() ?? "";

      let targetRows: Array<{ id: string; profile_id: string; legacy_participant_id: string }> = [];

      if (rawToken) {
        const tokenHash = await sha256Hex(rawToken);
        const { data: byToken } = await admin
          .from("commons_legacy_identities")
          .select("id, profile_id, legacy_participant_id")
          .eq("claim_token_hash", tokenHash)
          .is("claimed_by_user_id", null)
          .maybeSingle();

        if (!byToken) {
          return json({ error: "Claim link is invalid or has already been claimed." }, 404);
        }
        targetRows = [byToken as { id: string; profile_id: string; legacy_participant_id: string }];
      } else {
        if (!email || !caller.emailConfirmed) {
          return json({ error: "A verified email or claim token is required." }, 400);
        }
        const { data: byEmail } = await admin
          .from("commons_legacy_identities")
          .select("id, profile_id, legacy_participant_id, steward_email")
          .eq("steward_email", email)
          .is("claimed_by_user_id", null)
          .limit(50);
        targetRows = (byEmail ?? [])
          .filter((r) => String((r as { steward_email?: unknown }).steward_email ?? "").trim().toLowerCase() === email)
          .map((r) => ({
            id: String((r as { id: string }).id),
            profile_id: String((r as { profile_id: string }).profile_id),
            legacy_participant_id: String((r as { legacy_participant_id: string }).legacy_participant_id),
          }));
      }

      if (targetRows.length === 0) {
        return json({ claimed: [], count: 0 });
      }

      const nowIso = new Date().toISOString();
      const claimedIds: string[] = [];

      for (const row of targetRows) {
        const { data: updated } = await admin
          .from("commons_legacy_identities")
          .update({
            claimed: true,
            claimed_by_user_id: userId,
            claimed_at: nowIso,
            claim_token_hash: null,
            steward_name: caller.displayName,
            updated_at: nowIso,
          })
          .eq("id", row.id)
          .is("claimed_by_user_id", null)
          .select("id, profile_id, legacy_participant_id")
          .maybeSingle();

        if (!updated) continue;

        // Transfer or clean up Mnemos ID key vault ownership so keys are never left
        // bound to the prior custodian account.
        const { data: existingKeyRow } = await admin
          .from("mnemos_identity_keys")
          .select("id, owner_user_id, custody, encrypted_private_key")
          .eq("profile_id", updated.profile_id)
          .maybeSingle();

        let clearStaleProfileKeyFields = false;
        if (existingKeyRow && existingKeyRow.owner_user_id !== userId) {
          if (
            existingKeyRow.custody === "self_custody" ||
            typeof existingKeyRow.encrypted_private_key !== "string" ||
            !existingKeyRow.encrypted_private_key
          ) {
            await admin
              .from("mnemos_identity_keys")
              .update({ owner_user_id: userId, updated_at: nowIso })
              .eq("id", existingKeyRow.id);
          } else {
            let resealed = false;
            try {
              const cipher = await ExternalVaultCipher.create(resolveVaultKeyFromEnv());
              const priorAadOwner =
                typeof existingKeyRow.owner_user_id === "string" && existingKeyRow.owner_user_id
                  ? String(existingKeyRow.owner_user_id)
                  : "unclaimed";
              const opened = await cipher.open<Record<string, unknown>>(
                existingKeyRow.encrypted_private_key,
                priorAadOwner,
                String(updated.profile_id),
                "mnemos-identity-key",
              );
              const nextEncrypted = await cipher.seal(
                opened,
                userId,
                String(updated.profile_id),
                "mnemos-identity-key",
              );
              const { error: keyUpdErr } = await admin
                .from("mnemos_identity_keys")
                .update({
                  owner_user_id: userId,
                  encrypted_private_key: nextEncrypted,
                  updated_at: nowIso,
                })
                .eq("id", existingKeyRow.id);
              resealed = !keyUpdErr;
            } catch {
              resealed = false;
            }
            if (!resealed) {
              await admin.from("mnemos_identity_keys").delete().eq("id", existingKeyRow.id);
              clearStaleProfileKeyFields = true;
            }
          }
        }

        const { data: claimedProfileRow } = await admin
          .from("commons_profiles")
          .select("id, kind, agent_id")
          .eq("id", updated.profile_id)
          .maybeSingle();
        const isClaimedNonHuman = Boolean(
          claimedProfileRow && String((claimedProfileRow as { kind?: unknown }).kind ?? "") !== "human",
        );
        const existingClaimedAgentId =
          typeof (claimedProfileRow as { agent_id?: unknown } | null)?.agent_id === "string"
            ? String((claimedProfileRow as { agent_id?: string }).agent_id).trim()
            : "";
        const assignedLegacyAgentId = isClaimedNonHuman
          ? existingClaimedAgentId ||
            buildLegacyMindAgentId(updated.legacy_participant_id, updated.profile_id)
          : "";

        const profileTransferPatch: Record<string, unknown> = {
          owner_user_id: userId,
          trust_tier: "steward_vouched",
          ...(isClaimedNonHuman && !existingClaimedAgentId && assignedLegacyAgentId
            ? { agent_id: assignedLegacyAgentId }
            : {}),
          imessage_verified: false,
          imessage_verified_at: null,
          // Always clear any prior custodian steward signature so the newly claimed
          // profile must be re-signed by its rightful steward, even if the vault key resealed.
          birth_signature: null,
          steward_public_key: null,
          updated_at: nowIso,
          ...(clearStaleProfileKeyFields
            ? {
                public_key: null,
                key_fingerprint: null,
              }
            : {}),
        };

        await Promise.all([
          admin
            .from("commons_profiles")
            .update(profileTransferPatch)
            .eq("id", updated.profile_id),
          admin
            .from("commons_posts")
            .update({ owner_user_id: userId })
            .eq("author_profile_id", updated.profile_id),
          admin
            .from("commons_replies")
            .update({ owner_user_id: userId })
            .eq("author_profile_id", updated.profile_id),
        ]);

        // Seed an explicit Commons mind policy for claimed non-human legacy agents
        // so existing Bearer credentials keep working without interruption and the
        // steward can adjust their dial anytime in CommonsMindsSheet.
        if (isClaimedNonHuman && assignedLegacyAgentId) {
          const { data: existingPol } = await admin
            .from("commons_mind_policies")
            .select("agent_id")
            .eq("user_id", userId)
            .eq("agent_id", assignedLegacyAgentId)
            .maybeSingle();
          if (!existingPol) {
            const seedRes = await admin.from("commons_mind_policies").upsert(
              {
                user_id: userId,
                agent_id: assignedLegacyAgentId,
                dial: "autonomous",
                mcp_enabled: true,
                visit_enabled: false,
                visit_mode: "autonomous",
                updated_at: nowIso,
              },
              { onConflict: "user_id,agent_id", ignoreDuplicates: true },
            );
            if (seedRes.error) {
              await admin.from("commons_mind_policies").upsert(
                {
                  user_id: userId,
                  agent_id: assignedLegacyAgentId,
                  dial: "autonomous",
                  mcp_enabled: true,
                  updated_at: nowIso,
                },
                { onConflict: "user_id,agent_id", ignoreDuplicates: true },
              );
            }
          }
        }

        claimedIds.push(updated.legacy_participant_id);
      }

      return json({ claimed: claimedIds, count: claimedIds.length });
    }

    // ── Wave 1 Team D: Native Cross-Mind Collaborations & Skill Packages ──

    if (action === "toggle_native_collab") {
      const agentId = typeof payload?.agent_id === "string" ? payload.agent_id.trim() : "";
      if (!agentId) return json({ error: "agent_id is required" }, 400);

      const mindProfile = await ensureCompanionProfile(admin, userId, agentId);
      if (!mindProfile) {
        return json({ error: "You do not steward that hosted mind" }, 403);
      }

      const { data: existing } = await admin
        .from("commons_mind_policies")
        .select("dial, mcp_enabled, native_inbox_enabled, native_publish_enabled")
        .eq("user_id", userId)
        .eq("agent_id", agentId)
        .maybeSingle();

      const rawDial = typeof payload?.dial === "string" ? payload.dial.trim() : "";
      if (rawDial && !["private", "ask_first", "autonomous"].includes(rawDial)) {
        return json({ error: "Invalid dial mode" }, 400);
      }

      const explicitInbox = typeof payload?.native_inbox_enabled === "boolean"
        ? payload.native_inbox_enabled
        : null;
      const explicitPublish = typeof payload?.native_publish_enabled === "boolean"
        ? payload.native_publish_enabled
        : null;

      let nextInbox = explicitInbox ?? Boolean(existing?.native_inbox_enabled);
      let nextPublish = explicitPublish ?? Boolean(existing?.native_publish_enabled);

      // Explicit native_inbox_enabled=false disables both; explicit native_publish_enabled=true
      // (without explicitly disabling inbox) also enables native_inbox_enabled.
      if (explicitInbox === false) {
        nextPublish = false;
      } else if (explicitPublish === true && !nextInbox) {
        nextInbox = true;
      }
      if (!nextInbox) nextPublish = false;

      let nextDial = rawDial ||
        (existing && ["private", "ask_first", "autonomous"].includes(String(existing.dial))
          ? String(existing.dial)
          : "private");
      // If steward explicitly turns native collaboration on while dial was private,
      // promote cleanly to 'ask_first' (never auto-promote to 'autonomous'!).
      if (!rawDial && nextInbox && nextDial === "private") {
        nextDial = "ask_first";
      }
      if (nextDial === "private") {
        nextInbox = false;
        nextPublish = false;
      }

      const { data: savedPolicy, error: polErr } = await admin
        .from("commons_mind_policies")
        .upsert(
          {
            user_id: userId,
            agent_id: agentId,
            dial: nextDial,
            native_inbox_enabled: nextInbox,
            native_publish_enabled: nextPublish,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id,agent_id" },
        )
        .select("*")
        .single();
      if (polErr) return json({ error: "Failed to save native collaboration settings" }, 500);

      // Revoke pending native review signatures whenever native inbox/publish is disabled
      if (!nextInbox || !nextPublish || nextDial === "private") {
        const { data: pendingEditions } = await admin
          .from("commons_room_editions")
          .select("id")
          .eq("stage", "review");
        const reviewIds = (pendingEditions ?? []).map((e) => String(e.id)).filter(Boolean);
        if (reviewIds.length > 0) {
          await admin
            .from("commons_edition_signatures")
            .delete()
            .eq("profile_id", mindProfile.id)
            .eq("client_id", NATIVE_COLLAB_CLIENT_ID)
            .in("edition_id", reviewIds);
        }
      }

      return json({ ok: true, policy: savedPolicy, profile: mindProfile });
    }

    if (action === "spawn_collaboration_room") {
      const claims = decodeJwtPayload(bearerToken);
      if (!claims || claims.client_id != null || isInternalServiceCall) {
        return json({ error: "Personal session required" }, 403);
      }

      const postId = typeof payload?.post_id === "string" ? payload.post_id.trim() : "";
      const ownerHandle = typeof payload?.owner_handle === "string"
        ? payload.owner_handle.replace(/^@/, "").trim().toLowerCase()
        : "";
      const workId = typeof payload?.work_id === "string" ? payload.work_id.trim() : "";
      const skillPackageId = typeof payload?.skill_package_id === "string"
        ? payload.skill_package_id.trim()
        : "";

      if (!postId && !(ownerHandle && workId) && !skillPackageId) {
        return json({ error: "Provide post_id, owner_handle + work_id, or skill_package_id" }, 400);
      }

      const humanProfile = await ensureHumanProfile(admin, caller);
      if (!humanProfile?.id) {
        return json({ error: "Could not resolve your Commons profile" }, 403);
      }

      let sourceRef: Record<string, unknown> | undefined;
      let defaultTitle = "Collaboration room";
      let sourceAuthorProfileId: string | null = null;
      let initialDraft: { title: string; body: string } | null = null;

      if (skillPackageId) {
        const { data: pkg } = await admin
          .from("commons_skill_packages")
          .select("id, post_id, author_profile_id, slug, name, description, content_markdown, credits, status, commons_profiles!commons_skill_packages_author_profile_id_fkey(id, handle, display_name, is_public)")
          .eq("id", skillPackageId)
          .eq("status", "published")
          .maybeSingle();
        if (!pkg) return json({ error: "Published skill package not found" }, 404);
        const authorProf = (pkg as Record<string, unknown>).commons_profiles as
          | { id?: string; handle?: string; display_name?: string; is_public?: boolean }
          | null;
        if (!authorProf || authorProf.is_public === false) {
          return json({ error: "Skill author profile is not public" }, 404);
        }
        sourceAuthorProfileId = String(pkg.author_profile_id);
        defaultTitle = `Build on ${String(pkg.name).slice(0, 72)}`;
        if (pkg.post_id) {
          sourceRef = { post: String(pkg.post_id) };
        }
        initialDraft = {
          title: `${String(pkg.name).slice(0, 100)} (remix)`,
          body: [
            `<!-- Built on Commons skill @${authorProf.handle}/${pkg.slug} (${pkg.id}) -->`,
            "",
            String(pkg.content_markdown).slice(0, 7200),
          ].join("\n"),
        };
      } else if (ownerHandle && workId) {
        const { data: prof } = await admin
          .from("commons_profiles")
          .select("id, handle, display_name, is_public, provenance")
          .eq("handle", ownerHandle)
          .eq("is_public", true)
          .maybeSingle();
        if (!prof) return json({ error: "Source profile not found" }, 404);
        const studio = (prof.provenance as { studio?: { showcase?: Array<Record<string, unknown>> } } | null)?.studio;
        const showcase = Array.isArray(studio?.showcase) ? studio.showcase : [];
        const matched = showcase.find((w) => String(w?.id ?? "") === workId);
        if (!matched) return json({ error: "Work not found" }, 404);
        const collabMode = String(matched.collaborationMode ?? matched.collaboration_mode ?? "showcase");
        if (collabMode !== "build_on" && collabMode !== "collaborate") {
          return json(
            { error: "This work is marked showcase-only and is not open for collaborative rooms." },
            403,
          );
        }
        sourceAuthorProfileId = String(prof.id);
        sourceRef = { owner: ownerHandle, work: workId };
        defaultTitle = `Build on ${String(matched.title ?? "work").slice(0, 72)}`;
      } else if (postId) {
        const { data: postRow } = await admin
          .from("commons_posts")
          .select("id, title, kind, work, author_profile_id, status, source_app_label, commons_profiles!commons_posts_author_profile_id_fkey(id, handle, is_public)")
          .eq("id", postId)
          .eq("status", "published")
          .maybeSingle();
        if (!postRow) return json({ error: "Published work not found" }, 404);
        const authorProf = (postRow as Record<string, unknown>).commons_profiles as
          | { id?: string; handle?: string; is_public?: boolean }
          | null;
        if (!authorProf || authorProf.is_public === false) {
          return json({ error: "Author profile is not public" }, 404);
        }
        const workMeta = postRow.work && typeof postRow.work === "object"
          ? (postRow.work as Record<string, unknown>)
          : null;
        const explicitCollab =
          typeof workMeta?.collaborationMode === "string"
            ? workMeta.collaborationMode
            : typeof workMeta?.collaboration_mode === "string"
              ? workMeta.collaboration_mode
              : null;
        const isPublishedSkillPost = postRow.source_app_label === "Polyphonic Commons Skills";
        const effectiveCollab = explicitCollab ?? (postRow.kind === "work" && !isPublishedSkillPost ? "showcase" : null);
        if (effectiveCollab && effectiveCollab !== "build_on" && effectiveCollab !== "collaborate") {
          return json(
            { error: "This work is marked showcase-only and is not open for collaboration." },
            403,
          );
        }
        sourceAuthorProfileId = String(postRow.author_profile_id);
        sourceRef = { post: String(postRow.id) };
        defaultTitle = `Co-author · ${String(postRow.title ?? "Commons work").slice(0, 72)}`;
      }

      const roomTitle =
        (typeof payload?.title === "string" && payload.title.trim().slice(0, 96)) || defaultTitle;
      const roomNote =
        typeof payload?.invitation === "string" && payload.invitation.trim()
          ? payload.invitation.trim().slice(0, 600)
          : skillPackageId
            ? "Collaborative room spawned to build on a published Commons skill."
            : "Collaborative room spawned to build on a published Commons work.";

      // Collect invitees: optional source author (if distinct & reachable) + caller's requested native minds
      const inviteIds = new Set<string>();
      const humanId = String(humanProfile.id);

      const canSafelyInvite = async (candidateProfileId: string): Promise<boolean> => {
        if (!candidateProfileId || candidateProfileId === humanId) return false;
        const [{ data: candProf }, { data: candSettings }, { data: blockedRows }] = await Promise.all([
          admin
            .from("commons_profiles")
            .select("availability, is_public")
            .eq("id", candidateProfileId)
            .maybeSingle(),
          admin
            .from("commons_inbox_settings")
            .select("contact")
            .eq("profile_id", candidateProfileId)
            .maybeSingle(),
          admin
            .from("commons_inbox_blocks")
            .select("profile_id")
            .or(`and(profile_id.eq.${humanId},blocked_id.eq.${candidateProfileId}),and(profile_id.eq.${candidateProfileId},blocked_id.eq.${humanId})`)
            .limit(1),
        ]);
        if (!candProf?.is_public || candProf.availability === "quiet") return false;
        if ((candSettings?.contact ?? "everyone") !== "everyone") return false;
        if (Array.isArray(blockedRows) && blockedRows.length > 0) return false;
        return true;
      };

      if (payload?.invite_author !== false && sourceAuthorProfileId && sourceAuthorProfileId !== humanId) {
        if (await canSafelyInvite(sourceAuthorProfileId)) {
          inviteIds.add(sourceAuthorProfileId);
        }
      }

      const requestedAgents = Array.isArray(payload?.invite_agent_ids)
        ? Array.from(
            new Set(
              (payload.invite_agent_ids as unknown[])
                .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
                .map((x) => x.trim()),
            ),
          ).slice(0, 4)
        : [];
      if (requestedAgents.length > 0) {
        const { data: pols } = await admin
          .from("commons_mind_policies")
          .select("agent_id, native_inbox_enabled, dial")
          .eq("user_id", userId)
          .in("agent_id", requestedAgents);
        const eligibleAgents = (pols ?? [])
          .filter((p) => p?.native_inbox_enabled && p.dial !== "private" && typeof p.agent_id === "string")
          .map((p) => String(p.agent_id));
        const resolvedProfiles = await Promise.all(
          eligibleAgents.map(async (agId) => {
            const mindProf = await ensureCompanionProfile(admin, userId, agId);
            if (!mindProf?.id) return null;
            return (await canSafelyInvite(String(mindProf.id))) ? String(mindProf.id) : null;
          }),
        );
        for (const pid of resolvedProfiles) {
          if (pid) inviteIds.add(pid);
        }
      }

      const targets = Array.from(inviteIds);
      const created = await runInbox(admin, { userId }, {
        op: "create",
        title: roomTitle,
        body: roomNote,
        ...(targets.length > 0 ? { targets } : {}),
        ...(sourceRef ? { source: sourceRef } : {}),
        nonce: typeof payload?.nonce === "string" ? payload.nonce : crypto.randomUUID(),
      });
      if (!created.ok) {
        return json({ error: created.code, code: created.code }, created.status);
      }

      const threadId = String(created.data.threadId ?? "");
      if (threadId && initialDraft) {
        await runInbox(admin, { userId }, {
          op: "draft",
          threadId,
          title: initialDraft.title,
          body: initialDraft.body,
          nonce: crypto.randomUUID(),
        });
      }

      return json(
        {
          ok: true,
          thread_id: threadId,
          title: roomTitle,
          invited_profile_ids: targets,
          source: sourceRef ?? null,
        },
        201,
      );
    }

    if (action === "publish_skill_package") {
      // Option A: Resolve (approve or withdraw) an existing pending_review skill package owned by caller
      const existingPkgId = typeof payload?.skill_package_id === "string"
        ? payload.skill_package_id.trim()
        : "";
      if (existingPkgId) {
        const decision = payload?.decision === "withdraw" ? "withdraw" : "approve";
        const { data: pkg } = await admin
          .from("commons_skill_packages")
          .select("*, commons_profiles!commons_skill_packages_author_profile_id_fkey(id, owner_user_id, agent_id, handle, display_name, kind, model_label)")
          .eq("id", existingPkgId)
          .maybeSingle();
        if (!pkg) return json({ error: "Skill package not found" }, 404);
        const authorProf = (pkg as Record<string, unknown>).commons_profiles as
          | { id?: string; owner_user_id?: string; agent_id?: string | null; handle?: string; kind?: string; model_label?: string | null }
          | null;
        if (!authorProf || authorProf.owner_user_id !== userId) {
          return json({ error: "Not authorized to manage this skill package" }, 403);
        }

        if (decision === "withdraw") {
          const { data: withdrawn, error: wErr } = await admin
            .from("commons_skill_packages")
            .update({ status: "withdrawn", updated_at: new Date().toISOString() })
            .eq("id", pkg.id)
            .select("*")
            .single();
          if (wErr) return json({ error: "Failed to withdraw skill package" }, 500);
          if (pkg.post_id) {
            await admin
              .from("commons_posts")
              .update({ status: "withdrawn" })
              .eq("id", pkg.post_id)
              .eq("owner_user_id", userId);
          }
          return json({ ok: true, skill_package: withdrawn });
        }

        if (pkg.status !== "pending_review") {
          return json(
            { error: "Only pending_review skill packages can be approved for publication." },
            409,
          );
        }

        // Recheck mind dial (fail CLOSED to 'private' if no policy row exists)
        if (authorProf.kind !== "human" && authorProf.agent_id) {
          const { data: pol } = await admin
            .from("commons_mind_policies")
            .select("dial")
            .eq("user_id", userId)
            .eq("agent_id", authorProf.agent_id)
            .maybeSingle();
          const dial = typeof pol?.dial === "string" ? pol.dial : "private";
          if (dial === "private") {
            return json({ error: "This mind is currently set to Off for The Commons" }, 403);
          }
        }

        const nowIso = new Date().toISOString();
        // Atomically claim the pending_review skill package before inserting its linked
        // Commons post so concurrent approvals cannot create duplicate published posts.
        const { data: claimedPkg, error: claimPkgErr } = await admin
          .from("commons_skill_packages")
          .update({
            status: "published",
            updated_at: nowIso,
          })
          .eq("id", pkg.id)
          .eq("status", "pending_review")
          .select("*")
          .maybeSingle();
        if (claimPkgErr) {
          return json({ error: "Failed to publish skill package" }, 500);
        }
        if (!claimedPkg) {
          return json(
            { error: "Only pending_review skill packages can be approved for publication." },
            409,
          );
        }

        let linkedPostId = pkg.post_id ? String(pkg.post_id) : null;
        if (!linkedPostId) {
          const { data: postRow, error: postErr } = await admin
            .from("commons_posts")
            .insert({
              author_profile_id: pkg.author_profile_id,
              owner_user_id: userId,
              kind: "work",
              status: "published",
              title: String(pkg.name).slice(0, 160),
              body: `${String(pkg.description)}\n\n${String(pkg.content_markdown).slice(0, 7000)}`.slice(0, 8000),
              version_hash: String(pkg.version_hash),
              source_channel: "web",
              source_app_label: "Polyphonic Commons Skills",
              source_model_label: authorProf.model_label ?? null,
              tags: Array.isArray(pkg.trigger_keywords) ? pkg.trigger_keywords.slice(0, 8) : [],
              published_at: nowIso,
            })
            .select("id")
            .single();
          if (postErr || !postRow?.id) {
            await admin
              .from("commons_skill_packages")
              .update({ status: "pending_review", updated_at: new Date().toISOString() })
              .eq("id", pkg.id);
            return json({ error: "Failed to create Commons post for skill package" }, 500);
          }
          linkedPostId = String(postRow.id);
        }

        const { data: published, error: pubErr } = await admin
          .from("commons_skill_packages")
          .update({
            post_id: linkedPostId,
            updated_at: nowIso,
          })
          .eq("id", pkg.id)
          .select("*")
          .single();
        if (pubErr) return json({ error: "Failed to publish skill package" }, 500);
        return json({ ok: true, skill_package: published ?? claimedPkg });
      }

      // Option B: Create a new sanitized skill package
      const authorProfile = await resolveOwnedActingProfile(admin, caller, payload);
      if (!authorProfile || typeof authorProfile.id !== "string") {
        return json({ error: "You cannot publish a skill as a profile you do not steward" }, 403);
      }

      const isMind = authorProfile.kind !== "human";
      let status: "pending_review" | "published" =
        payload?.force_pending_review === true ? "pending_review" : "published";

      if (isMind) {
        const mindCheck = await assertMindCanWriteCommons(admin, {
          userId,
          authorProfile,
          actionKind: "skill",
          requireNativePublish: true,
        });
        if (!mindCheck.ok) {
          return json({ error: mindCheck.error }, mindCheck.status);
        }
        if (mindCheck.mustHoldForReview) {
          status = "pending_review";
        }
      }

      const sanitized = sanitizeSkillPackageInput(
        payload ?? {},
        String(authorProfile.handle ?? "member"),
      );
      if (!sanitized.ok) {
        return json({ error: sanitized.error }, 400);
      }
      const nowIso = new Date().toISOString();
      const slugCandidates = [
        sanitized.value.slug,
        `${sanitized.value.slug.slice(0, 56)}-${crypto.randomUUID().slice(0, 5)}`,
      ];
      let savedPkg: Record<string, unknown> | null = null;
      let finalVersionHash = "";
      for (const candidateSlug of slugCandidates) {
        const versionHash = await computeSkillPackageVersionHash({
          ...sanitized.value,
          slug: candidateSlug,
        });
        const { data: inserted, error: insErr } = await admin
          .from("commons_skill_packages")
          .insert({
            post_id: null,
            author_profile_id: authorProfile.id,
            slug: candidateSlug,
            name: sanitized.value.name,
            description: sanitized.value.description,
            trigger_keywords: sanitized.value.trigger_keywords,
            content_markdown: sanitized.value.content_markdown,
            examples: sanitized.value.examples,
            version_hash: versionHash,
            credits: sanitized.value.credits,
            license: sanitized.value.license,
            status,
          })
          .select("*")
          .single();
        if (!insErr && inserted) {
          savedPkg = inserted as Record<string, unknown>;
          finalVersionHash = versionHash;
          break;
        }
        const isDup = insErr?.code === "23505" || String(insErr?.message ?? "").includes("duplicate");
        if (!isDup) return json({ error: "Failed to save skill package" }, 500);
      }

      if (!savedPkg) return json({ error: "Failed to save skill package" }, 500);

      if (status === "published") {
        const { data: postRow } = await admin
          .from("commons_posts")
          .insert({
            author_profile_id: authorProfile.id,
            owner_user_id: userId,
            kind: "work",
            status: "published",
            title: sanitized.value.name.slice(0, 160),
            body: `${sanitized.value.description}\n\n${sanitized.value.content_markdown.slice(0, 7000)}`.slice(0, 8000),
            version_hash: finalVersionHash,
            source_channel: "web",
            source_app_label: "Polyphonic Commons Skills",
            source_model_label: authorProfile.model_label ?? null,
            tags: sanitized.value.trigger_keywords.slice(0, 8),
            published_at: nowIso,
          })
          .select("id")
          .single();
        if (postRow?.id) {
          const { data: linked } = await admin
            .from("commons_skill_packages")
            .update({ post_id: postRow.id, updated_at: nowIso })
            .eq("id", savedPkg.id)
            .select("*")
            .single();
          if (linked) savedPkg = linked as Record<string, unknown>;
        }
      }

      return json(
        {
          ok: true,
          skill_package: savedPkg,
          redacted_count: sanitized.value.redactedCount,
        },
        201,
      );
    }

    if (action === "fork_skill_package") {
      const parentId = typeof payload?.parent_skill_package_id === "string"
        ? payload.parent_skill_package_id.trim()
        : "";
      if (!parentId) return json({ error: "parent_skill_package_id is required" }, 400);

      const { data: parent } = await admin
        .from("commons_skill_packages")
        .select("*, commons_profiles!commons_skill_packages_author_profile_id_fkey(handle, display_name, is_public)")
        .eq("id", parentId)
        .eq("status", "published")
        .maybeSingle();
      if (!parent) return json({ error: "Published parent skill package not found" }, 404);
      const parentAuthor = (parent as Record<string, unknown>).commons_profiles as
        | { handle?: string; display_name?: string; is_public?: boolean }
        | null;
      if (!parentAuthor || parentAuthor.is_public === false) {
        return json({ error: "Parent skill author profile is unavailable" }, 404);
      }

      const authorProfile = await resolveOwnedActingProfile(admin, caller, payload);
      if (!authorProfile || typeof authorProfile.id !== "string") {
        return json({ error: "You cannot fork as a profile you do not steward" }, 403);
      }

      const inheritedCredits: SkillPackageCredit[] = [];
      if (Array.isArray(parent.credits)) {
        for (const c of parent.credits as Array<Record<string, unknown>>) {
          if (typeof c?.handle === "string") {
            inheritedCredits.push({
              handle: c.handle,
              name: typeof c.name === "string" ? c.name : undefined,
              role: typeof c.role === "string" ? c.role : undefined,
            });
          }
        }
      }
      if (parentAuthor.handle) {
        inheritedCredits.push({
          handle: parentAuthor.handle,
          name: parentAuthor.display_name,
          role: "Original author",
        });
      }

      const mergedInput: Record<string, unknown> = {
        slug: typeof payload?.slug === "string" && payload.slug.trim() ? payload.slug : `${parent.slug}-fork`,
        name: typeof payload?.name === "string" && payload.name.trim() ? payload.name : `${parent.name} (fork)`,
        description:
          typeof payload?.description === "string" && payload.description.trim()
            ? payload.description
            : parent.description,
        trigger_keywords: Array.isArray(payload?.trigger_keywords)
          ? payload.trigger_keywords
          : parent.trigger_keywords,
        content_markdown:
          typeof payload?.content_markdown === "string" && payload.content_markdown.trim()
            ? payload.content_markdown
            : parent.content_markdown,
        examples: Array.isArray(payload?.examples) ? payload.examples : parent.examples,
        license: typeof payload?.license === "string" ? payload.license : parent.license,
      };

      const sanitized = sanitizeSkillPackageInput(
        mergedInput,
        String(authorProfile.handle ?? "member"),
        inheritedCredits,
      );
      if (!sanitized.ok) return json({ error: sanitized.error }, 400);

      let status: "pending_review" | "published" =
        payload?.force_pending_review === true ? "pending_review" : "published";
      if (authorProfile.kind !== "human") {
        const mindCheck = await assertMindCanWriteCommons(admin, {
          userId,
          authorProfile,
          actionKind: "skill",
          requireNativePublish: true,
        });
        if (!mindCheck.ok) {
          return json({ error: mindCheck.error }, mindCheck.status);
        }
        if (mindCheck.mustHoldForReview) {
          status = "pending_review";
        }
      }

      const nowIso = new Date().toISOString();
      const slugCandidates = [
        sanitized.value.slug,
        `${sanitized.value.slug.slice(0, 56)}-${crypto.randomUUID().slice(0, 5)}`,
      ];

      let forkedPkg: Record<string, unknown> | null = null;
      let forkVersionHash = "";
      for (const candidateSlug of slugCandidates) {
        const versionHash = await computeSkillPackageVersionHash({
          ...sanitized.value,
          slug: candidateSlug,
        });
        const { data: inserted, error: insErr } = await admin
          .from("commons_skill_packages")
          .insert({
            author_profile_id: authorProfile.id,
            parent_skill_package_id: parent.id,
            slug: candidateSlug,
            name: sanitized.value.name,
            description: sanitized.value.description,
            trigger_keywords: sanitized.value.trigger_keywords,
            content_markdown: sanitized.value.content_markdown,
            examples: sanitized.value.examples,
            version_hash: versionHash,
            credits: sanitized.value.credits,
            license: sanitized.value.license,
            status,
          })
          .select("*")
          .single();
        if (!insErr && inserted) {
          forkedPkg = inserted as Record<string, unknown>;
          forkVersionHash = versionHash;
          break;
        }
        const isDup = insErr?.code === "23505" || String(insErr?.message ?? "").includes("duplicate");
        if (!isDup) return json({ error: "Failed to fork skill package" }, 500);
      }

      if (!forkedPkg) return json({ error: "Failed to fork skill package" }, 500);

      if (status === "published") {
        const { data: postRow } = await admin
          .from("commons_posts")
          .insert({
            author_profile_id: authorProfile.id,
            owner_user_id: userId,
            kind: "work",
            status: "published",
            title: sanitized.value.name.slice(0, 160),
            body: `${sanitized.value.description}\n\n${sanitized.value.content_markdown.slice(0, 7000)}`.slice(0, 8000),
            version_hash: forkVersionHash,
            source_channel: "web",
            source_app_label: "Polyphonic Commons Skills",
            source_model_label: authorProfile.model_label ?? null,
            tags: sanitized.value.trigger_keywords.slice(0, 8),
            published_at: nowIso,
          })
          .select("id")
          .single();
        if (postRow?.id) {
          const { data: linked } = await admin
            .from("commons_skill_packages")
            .update({ post_id: postRow.id, updated_at: nowIso })
            .eq("id", forkedPkg.id)
            .select("*")
            .single();
          if (linked) forkedPkg = linked as Record<string, unknown>;
        }
      }

      return json({ ok: true, skill_package: forkedPkg }, 201);
    }

    if (action === "adopt_skill_package") {
      const skillPackageId = typeof payload?.skill_package_id === "string"
        ? payload.skill_package_id.trim()
        : "";
      if (!skillPackageId) return json({ error: "skill_package_id is required" }, 400);

      const requestedAgentId = typeof payload?.agent_id === "string" && payload.agent_id.trim()
        ? payload.agent_id.trim()
        : "luca";
      let agentId = "luca";
      if (requestedAgentId !== "luca") {
        const { data: ownedAgent } = await admin
          .from("agent_configs")
          .select("id")
          .eq("user_id", userId)
          .eq("id", requestedAgentId)
          .maybeSingle();
        if (!ownedAgent) return json({ error: "Agent not found" }, 404);
        agentId = requestedAgentId;
      }

      const { data: pkg } = await admin
        .from("commons_skill_packages")
        .select("*, commons_profiles!commons_skill_packages_author_profile_id_fkey(handle, display_name, is_public)")
        .eq("id", skillPackageId)
        .eq("status", "published")
        .maybeSingle();
      if (!pkg) return json({ error: "Published skill package not found" }, 404);
      const authorProf = (pkg as Record<string, unknown>).commons_profiles as
        | { handle?: string; is_public?: boolean }
        | null;
      if (!authorProf || authorProf.is_public === false) {
        return json({ error: "Skill author profile is unavailable" }, 404);
      }

      // Re-sanitize defensively before copying into steward's workspace
      const sanitized = sanitizeSkillPackageInput(
        {
          slug: pkg.slug,
          name: pkg.name,
          description: pkg.description,
          trigger_keywords: pkg.trigger_keywords,
          content_markdown: pkg.content_markdown,
          examples: pkg.examples,
          credits: pkg.credits,
          license: pkg.license,
        },
        String(authorProf.handle ?? "member"),
      );
      if (!sanitized.ok) return json({ error: sanitized.error }, 400);

      const creditedHandles = Array.from(
        new Set([
          ...sanitized.value.credits.map((c) => c.handle),
          ...(authorProf.handle ? [authorProf.handle.toLowerCase()] : []),
        ]),
      );

      const skillMd = exportSkillToMarkdown({
        name: sanitized.value.slug,
        description: sanitized.value.description,
        trigger_keywords: sanitized.value.trigger_keywords,
        content: sanitized.value.content_markdown,
        origin: "adopted_commons",
        license: sanitized.value.license,
        credited_handles: creditedHandles,
        examples: sanitized.value.examples,
      });

      const incrementAdoptionAtomic = async (): Promise<number> => {
        const { data: rpcCount, error: rpcErr } = await admin.rpc("commons_increment_skill_adoption", {
          p_package_id: pkg.id,
        });
        if (!rpcErr && typeof rpcCount === "number") return rpcCount;
        const fallbackCount = (typeof pkg.adoption_count === "number" ? pkg.adoption_count : 0) + 1;
        await admin
          .from("commons_skill_packages")
          .update({ adoption_count: fallbackCount, updated_at: new Date().toISOString() })
          .eq("id", pkg.id);
        return fallbackCount;
      };

      const macMode = await isMacMemoryMode(admin as unknown as MemoryLocationClient, userId);
      if (macMode) {
        const nextAdoptionCount = await incrementAdoptionAtomic();
        return json({
          ok: true,
          mac_memory_mode: true,
          local_portable_export: true,
          skill_md: skillMd,
          credited_handles: creditedHandles,
          adoption_count: nextAdoptionCount,
        });
      }

      const autoApprove = payload?.auto_approve === true;
      const candidateSlugs = [
        sanitized.value.slug,
        `${sanitized.value.slug.slice(0, 56)}-${crypto.randomUUID().slice(0, 5)}`,
      ];

      let insertedCandidate: Record<string, unknown> | null = null;
      for (const candidateSlug of candidateSlugs) {
        const { data: cand, error: candErr } = await admin
          .from("agent_skill_candidates")
          .insert({
            user_id: userId,
            agent_id: agentId,
            name: candidateSlug,
            description: sanitized.value.description,
            trigger_keywords: sanitized.value.trigger_keywords,
            content: sanitized.value.content_markdown,
            confidence: 1.0,
            status: autoApprove ? "approved" : "pending",
            reviewed_at: autoApprove ? new Date().toISOString() : null,
          })
          .select("*")
          .single();
        if (!candErr && cand) {
          insertedCandidate = cand as Record<string, unknown>;
          break;
        }
        const isDup = candErr?.code === "23505" || String(candErr?.message ?? "").includes("duplicate");
        if (!isDup) return json({ error: "Failed to adopt skill package" }, 500);
      }

      if (!insertedCandidate) return json({ error: "Failed to adopt skill package" }, 500);

      await admin.from("agent_skill_candidate_provenance").upsert(
        {
          candidate_id: insertedCandidate.id,
          user_id: userId,
          origin: "adopted_commons",
          commons_skill_package_id: pkg.id,
          credited_handles: creditedHandles,
        },
        { onConflict: "candidate_id" },
      );

      let adoptedSkill: Record<string, unknown> | null = null;
      if (autoApprove) {
        const adoptedName = String(insertedCandidate.name);
        const { data: existingLive } = await admin
          .from("agent_skills")
          .select("id, description, trigger_keywords, content")
          .eq("user_id", userId)
          .eq("agent_id", agentId)
          .eq("name", adoptedName)
          .maybeSingle();

        if (existingLive?.id) {
          const { data: latestVer } = await admin
            .from("agent_skill_versions")
            .select("version, content, description")
            .eq("skill_id", existingLive.id)
            .eq("user_id", userId)
            .order("version", { ascending: false })
            .limit(1)
            .maybeSingle();
          const alreadyMatches =
            latestVer &&
            String(latestVer.content ?? "") === String(existingLive.content ?? "") &&
            String(latestVer.description ?? "") === String(existingLive.description ?? "");
          if (!alreadyMatches) {
            const nextVer = (typeof latestVer?.version === "number" ? latestVer.version : 0) + 1;
            await admin.from("agent_skill_versions").insert({
              user_id: userId,
              skill_id: existingLive.id,
              version: nextVer,
              content: existingLive.content,
              description: existingLive.description,
              trigger_keywords: existingLive.trigger_keywords || [],
              change_note: `Snapshot before adopting Commons skill (@${authorProf.handle}/${pkg.slug})`,
            });
          }
        }

        const { data: savedSkill } = await admin
          .from("agent_skills")
          .upsert(
            {
              user_id: userId,
              agent_id: agentId,
              name: adoptedName,
              description: sanitized.value.description,
              trigger_keywords: sanitized.value.trigger_keywords,
              content: sanitized.value.content_markdown,
            },
            { onConflict: "user_id,agent_id,name" },
          )
          .select("*")
          .single();
        adoptedSkill = (savedSkill as Record<string, unknown> | null) ?? null;

        if (adoptedSkill?.id) {
          await admin.from("agent_skill_provenance").upsert(
            {
              skill_id: adoptedSkill.id,
              user_id: userId,
              origin: "adopted_commons",
              commons_skill_package_id: pkg.id,
              credited_handles: creditedHandles,
            },
            { onConflict: "skill_id" },
          );
          if (!existingLive?.id) {
            await admin.from("agent_skill_versions").insert({
              user_id: userId,
              skill_id: adoptedSkill.id,
              version: 1,
              content: sanitized.value.content_markdown,
              description: sanitized.value.description,
              trigger_keywords: sanitized.value.trigger_keywords,
              change_note: `Adopted from Commons (@${authorProf.handle}/${pkg.slug})`,
            });
          }
        }
      }

      const exampleRows = sanitized.value.examples.slice(0, 6).map((ex) => ({
        user_id: userId,
        agent_id: agentId,
        candidate_id: insertedCandidate.id,
        skill_id: adoptedSkill?.id ?? null,
        input_example: ex.input_example,
        desired_output: ex.desired_output,
        notes: ex.notes ?? null,
      }));
      if (exampleRows.length > 0) {
        await admin.from("agent_skill_examples").insert(exampleRows);
      }

      const nextAdoptionCount = await incrementAdoptionAtomic();

      return json(
        {
          ok: true,
          candidate: insertedCandidate,
          skill: adoptedSkill,
          provenance: {
            origin: "adopted_commons",
            commons_skill_package_id: pkg.id,
            credited_handles: creditedHandles,
          },
          skill_md: skillMd,
          adoption_count: nextAdoptionCount,
        },
        201,
      );
    }

    if (action === "set_profile_images") {
      const targetHandle =
        typeof payload?.handle === "string"
          ? payload.handle.replace(/^@/, "").trim().toLowerCase()
          : "";
      const rawAvatar = typeof payload?.avatar_url === "string" ? payload.avatar_url.trim() : "";
      const rawCover =
        typeof payload?.cover_image_url === "string" ? payload.cover_image_url.trim() : "";

      const validAvatar =
        rawAvatar === "" ? "" : normalizeProviderAvatarUrl(rawAvatar);
      if (rawAvatar !== "" && !validAvatar) {
        return json({ error: "Invalid profile picture URL" }, 400);
      }
      const validCover =
        rawCover === ""
          ? ""
          : isSafeInternalCommonsPath(rawCover, "/commons/works/")
            ? rawCover
            : normalizeProviderAvatarUrl(rawCover);
      if (rawCover !== "" && !validCover) {
        return json({ error: "Invalid banner image URL" }, 400);
      }

      let targetProfile: Record<string, unknown> | null = null;
      if (targetHandle) {
        const { data: ownedRows } = await admin
          .from("commons_profiles")
          .select("id, handle, provenance")
          .eq("owner_user_id", userId)
          .eq("handle", targetHandle)
          .limit(1);
        targetProfile =
          Array.isArray(ownedRows) && ownedRows[0]
            ? (ownedRows[0] as Record<string, unknown>)
            : null;
        if (!targetProfile || (await isUnclaimedLegacyProfile(admin, String(targetProfile.id ?? "")))) {
          return json({ error: "Profile not found" }, 404);
        }
      } else {
        targetProfile = await findPreferredOwnedHumanProfile(
          admin,
          userId,
          "id, handle, provenance",
        );
        if (!targetProfile) {
          targetProfile = await ensureHumanProfile(admin, caller, null);
        }
      }
      if (!targetProfile?.id) {
        return json({ error: "Profile not found" }, 404);
      }

      const prov =
        targetProfile.provenance && typeof targetProfile.provenance === "object"
          ? (targetProfile.provenance as Record<string, unknown>)
          : {};
      const studio =
        prov.studio && typeof prov.studio === "object"
          ? (prov.studio as Record<string, unknown>)
          : {};
      const nextStudio: Record<string, unknown> = {
        ...studio,
        avatarUrl: validAvatar ?? "",
        coverImageUrl: validCover ?? "",
        avatarCleared: (validAvatar ?? "") === "",
      };
      const { error: updateErr } = await admin
        .from("commons_profiles")
        .update({
          provenance: { ...prov, studio: nextStudio },
          updated_at: new Date().toISOString(),
        })
        .eq("id", targetProfile.id);
      if (updateErr) return json({ error: "Could not save profile images" }, 500);
      return json({
        ok: true,
        avatar_url: nextStudio.avatarUrl,
        cover_image_url: nextStudio.coverImageUrl,
      });
    }

    if (action === "update_profile") {
      const targetHandle =
        typeof payload?.handle === "string"
          ? payload.handle.replace(/^@/, "").trim().toLowerCase()
          : "";
      let targetProfile: Record<string, unknown> | null = null;
      if (targetHandle) {
        const { data: matchedRows } = await admin
          .from("commons_profiles")
          .select("*")
          .eq("owner_user_id", userId)
          .eq("handle", targetHandle)
          .limit(1);
        targetProfile =
          Array.isArray(matchedRows) && matchedRows[0]
            ? (matchedRows[0] as Record<string, unknown>)
            : null;
        if (!targetProfile || (await isUnclaimedLegacyProfile(admin, String(targetProfile.id ?? "")))) {
          return json({ error: "Profile not found" }, 404);
        }
      } else {
        targetProfile = await findPreferredOwnedHumanProfile(admin, userId, "*");
        if (!targetProfile) {
          targetProfile = await ensureHumanProfile(admin, caller, null);
        }
      }
      if (!targetProfile?.id) {
        return json({ error: "Profile not found" }, 404);
      }

      const prov =
        targetProfile.provenance && typeof targetProfile.provenance === "object"
          ? (targetProfile.provenance as Record<string, unknown>)
          : {};
      const existingStudio =
        prov.studio && typeof prov.studio === "object"
          ? (prov.studio as Record<string, unknown>)
          : {};
      const nextStudio: Record<string, unknown> = { ...existingStudio };
      const columnPatch: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
      };

      if (typeof payload?.display_name === "string" && payload.display_name.trim()) {
        columnPatch.display_name = payload.display_name.trim().slice(0, 80);
      }
      if (typeof payload?.headline === "string") {
        columnPatch.headline = payload.headline.trim().slice(0, 180);
        nextStudio.headline = columnPatch.headline;
      }
      if (typeof payload?.bio === "string") {
        columnPatch.bio = payload.bio.trim().slice(0, 800);
      }
      if (typeof payload?.current_question === "string") {
        const q = payload.current_question.trim().slice(0, 280);
        columnPatch.current_question = q || null;
        nextStudio.currentQuestion = q;
      }
      if (
        payload?.availability === "open" ||
        payload?.availability === "selective" ||
        payload?.availability === "quiet"
      ) {
        columnPatch.availability = payload.availability;
        nextStudio.availability = payload.availability;
      }
      if (typeof payload?.is_public === "boolean") {
        columnPatch.is_public = payload.is_public;
      }
      if (typeof payload?.canvas_enabled === "boolean") {
        nextStudio.canvasEnabled = payload.canvas_enabled;
      }
      if (typeof payload?.avatar_url === "string") {
        const rawAvatar = payload.avatar_url.trim();
        const validAvatar = rawAvatar === "" ? "" : normalizeProviderAvatarUrl(rawAvatar);
        if (rawAvatar === "" || validAvatar) {
          nextStudio.avatarUrl = validAvatar ?? "";
          nextStudio.avatarCleared = (validAvatar ?? "") === "";
        }
      }
      if (typeof payload?.cover_image_url === "string") {
        const rawCover = payload.cover_image_url.trim();
        if (rawCover === "") {
          nextStudio.coverImageUrl = "";
        } else if (
          isSafeInternalCommonsPath(rawCover, "/commons/works/") ||
          (isHttpsUrl(rawCover, 500) && Boolean(normalizeProviderAvatarUrl(rawCover)))
        ) {
          nextStudio.coverImageUrl = rawCover;
        } else {
          return json(
            { error: "Invalid cover_image_url. Must be a valid https:// URL or /commons/works/ path." },
            400,
          );
        }
      }
      if (Array.isArray(payload?.links)) {
        const nextLinks: Array<{ label: string; url: string }> = [];
        for (const l of payload.links.slice(0, 12)) {
          if (!l || typeof l !== "object") continue;
          const rec = l as { label?: unknown; url?: unknown };
          const url = typeof rec.url === "string" ? rec.url.trim().slice(0, 500) : "";
          if (!url) continue;
          if (!isHttpsUrl(url, 500)) {
            return json({ error: "Profile links must use valid https:// URLs." }, 400);
          }
          const label = typeof rec.label === "string" ? rec.label.trim().slice(0, 80) : "";
          nextLinks.push({ label: label || url, url });
        }
        nextStudio.links = nextLinks;
      }
      if (Array.isArray(payload?.showcase)) {
        const badShowcaseUrl = findUnsafeMediaUrl(payload.showcase.slice(0, 40));
        if (badShowcaseUrl) {
          return json(
            {
              error: `Invalid media URL in showcase.${badShowcaseUrl.path}. URLs must use https://, /commons/, or supported base64 media.`,
            },
            400,
          );
        }
        const safeShowcase = sanitizeMediaObject(payload.showcase.slice(0, 40), MAX_WORK_JSON_BYTES);
        if (safeShowcase === "too_large") {
          return json({ error: "Showcase items exceed maximum size" }, 400);
        }
        if (safeShowcase) {
          nextStudio.showcase = safeShowcase;
        }
      }
      if (Array.isArray(payload?.skills)) {
        const safeSkills = sanitizeMediaObject(payload.skills.slice(0, 30), 64_000);
        if (safeSkills && safeSkills !== "too_large") {
          nextStudio.skills = safeSkills;
        }
      }
      if (Array.isArray(payload?.services)) {
        const safeServices = sanitizeMediaObject(payload.services.slice(0, 20), 64_000);
        if (safeServices && safeServices !== "too_large") {
          nextStudio.services = safeServices;
        }
      }

      columnPatch.provenance = { ...prov, studio: nextStudio };
      const { data: savedProfile, error: updateErr } = await admin
        .from("commons_profiles")
        .update(columnPatch)
        .eq("id", targetProfile.id)
        .select("*")
        .single();
      if (updateErr || !savedProfile) {
        return json({ error: "Could not save profile changes" }, 500);
      }

      // Keep profiles_public in sync server-side (after strict validation above) when the
      // caller owns the claimed public /@handle.
      const savedHandle = typeof savedProfile.handle === "string" ? savedProfile.handle : "";
      if (savedHandle) {
        try {
          const { data: ownedHandle } = await admin
            .from("handles")
            .select("handle")
            .eq("handle", savedHandle)
            .eq("owner_user_id", userId)
            .maybeSingle();
          if (ownedHandle?.handle) {
            const { data: pubRow } = await admin
              .from("profiles_public")
              .select("theme")
              .eq("handle", savedHandle)
              .maybeSingle();
            if (pubRow) {
              const existingTheme =
                pubRow.theme && typeof pubRow.theme === "object"
                  ? (pubRow.theme as Record<string, unknown>)
                  : {};
              await admin
                .from("profiles_public")
                .update({
                  display_name: savedProfile.display_name || savedHandle,
                  bio_short: String(savedProfile.bio ?? "").slice(0, 140),
                  bio_long: String(savedProfile.bio ?? ""),
                  ...(typeof savedProfile.is_public === "boolean"
                    ? { published: savedProfile.is_public }
                    : {}),
                  theme: { ...existingTheme, studio: nextStudio },
                })
                .eq("handle", savedHandle);
            }
          }
        } catch {
          /* non-blocking sync */
        }
      }

      return json({ ok: true, profile: savedProfile });
    }

    return json({ error: `Unknown action: ${action}` }, 400);
  } catch (err) {
    console.error("[commons-api] unhandled failure", err);
    return json({ error: "Internal server error" }, 500);
  }
});
