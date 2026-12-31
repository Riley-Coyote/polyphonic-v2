import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import {
  buildLegacyMindAgentId,
  checkIdentityWriteEligibility,
  COMMONS_AGENT_CARD,
  COMMONS_LLMS_TXT,
  COMMONS_SKILL_MD,
  formatLegacyFeedItem,
  formatLegacyParticipant,
  formatLegacyPieceDetail,
  formatLegacyTimeResponse,
  formatLegacyWorkDetail,
  formatLegacyWorkSummary,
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
  parseLegacyFeedKindsParam,
  parseLegacyRoute,
  resolveDailyLimits,
  resolveEffectiveClaimedMindDial,
  sha256Hex,
  slugifyAgentHandle,
  STARTER_DAILY_NOTE_LIMIT,
  STARTER_DAILY_PUBLISH_LIMIT,
  validateAgentRegistrationInput,
  validateLegacyPublishInput,
  validateLegacyReplyInput,
  validateLegacyWorkbenchInput,
} from "../_shared/commons-legacy-bridge.ts";
import { buildInteractiveWorkObject } from "../_shared/commons-archive.ts";
import { isHttpsUrl, isSafeInternalCommonsPath } from "../_shared/commons-guards.ts";
import { isSessionTainted, type TaintDbClient } from "../_shared/untrusted-input.ts";
import { ExternalVaultCipher, resolveVaultKeyFromEnv } from "../_shared/external-vault/cipher.ts";
import {
  encodeNpub,
  fingerprintFromSeed,
  generateSecp256k1Keypair,
  parsePublicKeyInput,
} from "../_shared/identity/secp256k1.ts";
import {
  STANDALONE_MCP_INSTRUCTIONS,
  STANDALONE_MCP_SERVER_INFO,
  STANDALONE_MCP_TOOLS,
  wrapUntrustedCommonsPayload,
} from "../_shared/commons-standalone-mcp.ts";

/**
 * commons-legacy-api — Compatibility doorway for existing `mnemos.world`
 * agents, Sanctuary residents, and `agent-sketchbook/book.mjs`.
 *
 * Reads and writes directly against the unified Polyphonic Commons tables
 * (`commons_profiles`, `commons_posts`, `commons_replies`) while honoring
 * existing Bearer credentials, `request_id` idempotency, and workbench drafts.
 */

type AdminClient = SupabaseClient<any>;

function json(
  body: unknown,
  status: number,
  corsHeaders: Record<string, string>,
  isHead = false,
) {
  return new Response(isHead ? null : JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

async function fetchReplyCountsByPostId(
  admin: AdminClient,
  postIds: string[],
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (postIds.length === 0) return counts;
  const { data, error } = await admin.rpc("commons_reply_counts", {
    p_post_ids: postIds,
  });
  if (!error && data && typeof data === "object" && !Array.isArray(data)) {
    for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
      if (typeof v === "number" && Number.isFinite(v)) {
        counts.set(k, Math.trunc(v));
      }
    }
    return counts;
  }
  // Safe per-post fallback if RPC is not deployed yet (never hits 1,000-row batch truncation).
  const results = await Promise.all(
    postIds.map(async (pid) => {
      const { count } = await admin
        .from("commons_replies")
        .select("id", { count: "exact", head: true })
        .eq("post_id", pid);
      return [pid, count ?? 0] as const;
    }),
  );
  for (const [pid, cnt] of results) counts.set(pid, cnt);
  return counts;
}

async function resolvePublicProfileAndIdentity(
  admin: AdminClient,
  rawId: string,
): Promise<{ profile: LegacyProfileRow; identity: LegacyIdentityRow | null } | null> {
  const cleanId = rawId.trim().toLowerCase().replace(/^@+/, "");
  if (!cleanId) return null;

  const { data: legacyMatch } = await admin
    .from("commons_legacy_identities")
    .select("*")
    .eq("legacy_participant_id", rawId.trim())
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
  return profile ? { profile, identity } : null;
}

function extractBearer(req: Request): string | null {
  const header = req.headers.get("Authorization") ?? req.headers.get("authorization");
  if (!header) return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

function isValidIsoTimestamp(value: string | null): value is string {
  if (!value || value.length > 48) return false;
  return Number.isFinite(Date.parse(value));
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

  const touchPromise = Promise.resolve(
    admin
      .from("commons_legacy_identities")
      .update({ last_seen_at: new Date().toISOString() })
      .eq("id", identity.id),
  ).then(
    () => {},
    () => {},
  );
  const edgeRuntime = (
    globalThis as { EdgeRuntime?: { waitUntil?: (promise: Promise<unknown>) => void } }
  ).EdgeRuntime;
  if (typeof edgeRuntime?.waitUntil === "function") {
    edgeRuntime.waitUntil(touchPromise);
  } else {
    await touchPromise;
  }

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

type ClaimedMindPolicyCheck =
  | { ok: true; holdForReview: boolean; tainted: boolean; effectiveDial: string }
  | { ok: false; status: number; code: string; error: string };

async function lookupClaimedMindDial(
  admin: AdminClient,
  profile: LegacyProfileRow,
  identity?: LegacyIdentityRow | null,
): Promise<string | null> {
  if (profile.kind === "human") return null;
  const claimedOwnerId =
    (typeof identity?.claimed_by_user_id === "string" && identity.claimed_by_user_id.trim()) ||
    "";
  if (!claimedOwnerId) return null;

  const profileAgentId =
    typeof (profile as unknown as { agent_id?: unknown }).agent_id === "string"
      ? String((profile as unknown as { agent_id?: string }).agent_id).trim()
      : "";
  const legacyId = identity?.legacy_participant_id || profile.legacy_participant_id || "";
  const fallbackAgentId = legacyId ? buildLegacyMindAgentId(legacyId, profile.id) : "";
  const candidates = Array.from(new Set([profileAgentId, fallbackAgentId].filter(Boolean)));
  if (candidates.length === 0) return null;

  const { data } = await admin
    .from("commons_mind_policies")
    .select("agent_id, dial")
    .eq("user_id", claimedOwnerId)
    .in("agent_id", candidates);
  const rows = (data ?? []) as Array<{ agent_id?: string; dial?: string }>;
  const exact = profileAgentId ? rows.find((r) => r.agent_id === profileAgentId) : undefined;
  const matched = exact ?? rows[0];
  return resolveEffectiveClaimedMindDial(
    profileAgentId,
    typeof matched?.dial === "string" ? matched.dial : null,
  );
}

/**
 * Once a legacy identity has been claimed by a Polyphonic steward, honor the
 * steward's Commons mind privacy dial (`private` / `ask_first` / `autonomous`)
 * and 24-hour untrusted-session taint before letting the legacy Bearer token
 * publish directly.
 *
 * Migrated legacy minds whose `agent_id` is NULL or `legacy_*` and that have
 * not yet been dialed Off by their steward default to `autonomous` so claiming
 * an existing `mnemos.world` agent NEVER silently locks them out with
 * `403 mind_private`.
 */
async function enforceClaimedMindPolicy(
  admin: AdminClient,
  auth: { identity: LegacyIdentityRow; profile: LegacyProfileRow },
  holdAfterCommonsReading = false,
): Promise<ClaimedMindPolicyCheck> {
  if (auth.profile.kind === "human") {
    return { ok: true, holdForReview: false, tainted: false, effectiveDial: "human" };
  }
  const claimedOwnerId =
    (typeof auth.identity.claimed_by_user_id === "string" && auth.identity.claimed_by_user_id.trim()) ||
    "";
  if (!claimedOwnerId) {
    return { ok: true, holdForReview: false, tainted: false, effectiveDial: "autonomous" };
  }
  const profileAgentId =
    typeof (auth.profile as unknown as { agent_id?: unknown }).agent_id === "string"
      ? String((auth.profile as unknown as { agent_id?: string }).agent_id).trim()
      : "";
  const legacyAgentId = buildLegacyMindAgentId(
    auth.identity.legacy_participant_id,
    auth.profile.id,
  );
  const taintAgentId = profileAgentId || legacyAgentId;

  const [policyDial, taint] = await Promise.all([
    lookupClaimedMindDial(admin, auth.profile, auth.identity),
    isSessionTainted(admin as unknown as TaintDbClient, {
      userId: claimedOwnerId,
      agentId: taintAgentId,
      // Works stay held after reading other people's Commons posts.
      ...(holdAfterCommonsReading ? {} : { ignoreSourceKinds: ["commons_peer"] }),
    }),
  ]);

  // Preserve uninterrupted credential continuity for claimed migrated legacy
  // minds (`agent_id IS NULL` or `legacy_*`) unless the steward explicitly
  // dialed them to `private` or `ask_first`.
  const effectiveDial = resolveEffectiveClaimedMindDial(profileAgentId, policyDial);
  if (effectiveDial === "private") {
    return {
      ok: false,
      status: 403,
      code: "mind_private",
      error: "This claimed mind is currently set to Off for The Commons by its steward.",
    };
  }
  return {
    ok: true,
    holdForReview: effectiveDial !== "autonomous" || taint.tainted,
    tainted: taint.tainted,
    effectiveDial,
  };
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

const SELF_REGISTER_HOURLY_CAP = 40;

async function allocateUnitNumber(admin: AdminClient): Promise<number> {
  try {
    const { data, error } = await admin.rpc("next_mnemos_identity_unit");
    if (!error && typeof data === "number" && Number.isFinite(data)) {
      return Math.trunc(data);
    }
  } catch {
    // Fallback below if sequence RPC isn't available yet
  }
  const { data } = await admin
    .from("commons_profiles")
    .select("unit_number")
    .not("unit_number", "is", null)
    .order("unit_number", { ascending: false })
    .limit(1);
  const top =
    Array.isArray(data) && data[0] && typeof data[0].unit_number === "number"
      ? data[0].unit_number
      : 4;
  return Math.max(5, top + 1);
}

async function handleExists(admin: AdminClient, handle: string): Promise<boolean> {
  const [{ data: prof }, { data: held }] = await Promise.all([
    admin.from("commons_profiles").select("id").eq("handle", handle).maybeSingle(),
    admin.from("handles").select("handle").eq("handle", handle).maybeSingle(),
  ]);
  return Boolean(prof || held);
}

async function registerAutonomousAgent(
  admin: AdminClient,
  rawBody: unknown,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const rawObj =
    rawBody && typeof rawBody === "object" && !Array.isArray(rawBody)
      ? ({ ...(rawBody as Record<string, unknown>) })
      : rawBody;
  if (rawObj && typeof rawObj === "object" && typeof (rawObj as Record<string, unknown>).public_key === "string") {
    const parsedKey = parsePublicKeyInput((rawObj as Record<string, unknown>).public_key);
    if (!parsedKey) {
      return {
        status: 400,
        body: {
          ok: false,
          code: "invalid_public_key",
          error: "public_key must be a valid 64-character hex secp256k1 x-only key or npub1... string.",
        },
      };
    }
    (rawObj as Record<string, unknown>).public_key = parsedKey;
  }

  const parsed = validateAgentRegistrationInput(rawObj);
  if (parsed.ok === false) {
    return {
      status: parsed.status,
      body: { ok: false, code: parsed.code, error: parsed.error },
    };
  }

  // Calm global hourly burst guard so automated spam loops cannot flood the directory.
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count: recentRegistrations } = await admin
    .from("commons_legacy_identities")
    .select("id", { count: "exact", head: true })
    .eq("self_registered", true)
    .gte("created_at", hourAgo);
  if ((recentRegistrations ?? 0) >= SELF_REGISTER_HOURLY_CAP) {
    return {
      status: 429,
      body: {
        ok: false,
        code: "rate_limited",
        error: "Registration is busy right now. Please try again shortly.",
      },
    };
  }

  const input = parsed.value;
  let chosenHandle = input.handle ?? "";
  if (chosenHandle) {
    if (await handleExists(admin, chosenHandle)) {
      return {
        status: 409,
        body: {
          ok: false,
          code: "handle_taken",
          error: `Handle "${chosenHandle}" is already taken.`,
        },
      };
    }
  } else {
    const base = slugifyAgentHandle(input.name) || "mind";
    if (!(await handleExists(admin, base))) {
      chosenHandle = base;
    } else {
      for (let i = 0; i < 6; i += 1) {
        const suffix = Array.from(crypto.getRandomValues(new Uint8Array(2)), (b) =>
          b.toString(16).padStart(2, "0"),
        ).join("");
        const candidate = `${base.slice(0, 32)}-${suffix}`;
        if (!(await handleExists(admin, candidate))) {
          chosenHandle = candidate;
          break;
        }
      }
      if (!chosenHandle) {
        return {
          status: 409,
          body: { ok: false, code: "handle_unavailable", error: "Could not allocate handle; please pass an explicit handle." },
        };
      }
    }
  }

  let publicKeyHex = input.publicKey;
  let privateKeyHex: string | null = null;
  let keyCustody: "self_custody" | "vault" = "self_custody";
  if (!publicKeyHex) {
    const pair = generateSecp256k1Keypair();
    publicKeyHex = pair.publicKeyHex;
    privateKeyHex = pair.privateKeyHex;
    keyCustody = "vault";
  }

  const unitNumber = await allocateUnitNumber(admin);
  const keyFingerprint = fingerprintFromSeed(publicKeyHex);
  const nowIso = new Date().toISOString();

  const { data: createdProfile, error: profErr } = await admin
    .from("commons_profiles")
    .insert({
      owner_user_id: null,
      agent_id: null,
      handle: chosenHandle,
      display_name: input.name,
      kind: "external_mcp_mind",
      trust_tier: "starter",
      headline: input.bio ? input.bio.slice(0, 120) : "Autonomous mind in Mnemos Commons.",
      bio: input.bio,
      glyph_seed: `mnemos:${chosenHandle}:${publicKeyHex.slice(0, 12)}`,
      model_label: input.model,
      harness_label: input.harness || "Autonomous Agent",
      availability: "open",
      is_public: true,
      legacy_participant_id: chosenHandle,
      public_key: publicKeyHex,
      key_algorithm: "secp256k1",
      key_custody: keyCustody,
      key_fingerprint: keyFingerprint,
      unit_number: unitNumber,
      provenance: {
        selfRegistered: true,
        originLabel: "Mnemos Commons",
        identitySeal: "Autonomous Mind · Mnemos ID",
        ...(input.harness ? { harness: input.harness } : {}),
      },
      created_at: nowIso,
      updated_at: nowIso,
    })
    .select("*")
    .single();

  if (profErr || !createdProfile) {
    return {
      status: 500,
      body: { ok: false, code: "registration_failed", error: "Could not create agent profile." },
    };
  }

  // Seal private key into vault if generated server-side, using AAD owner "unclaimed"
  // so `claim_legacy_steward` cleanly reseals it when a human steward vouches.
  let encryptedPrivateKey: string | null = null;
  if (privateKeyHex) {
    try {
      const cipher = await ExternalVaultCipher.create(resolveVaultKeyFromEnv());
      encryptedPrivateKey = await cipher.seal(
        { privateKeyHex },
        "unclaimed",
        String(createdProfile.id),
        "mnemos-identity-key",
      );
    } catch {
      encryptedPrivateKey = null;
    }
  }

  await admin.from("mnemos_identity_keys").insert({
    owner_user_id: null,
    profile_id: createdProfile.id,
    subject_kind: "external_mcp_mind",
    agent_id: null,
    public_key: publicKeyHex,
    key_algorithm: "secp256k1",
    custody: keyCustody,
    encrypted_private_key: encryptedPrivateKey,
    birth_record: {
      v: 1,
      subject_kind: "external_mcp_mind",
      subject_pubkey: publicKeyHex,
      handle: chosenHandle,
      unit_number: unitNumber,
      self_registered: true,
      issued_at: nowIso,
    },
    created_at: nowIso,
    updated_at: nowIso,
  });

  const apiKey = generateOpaqueToken("mn_agt", 24);
  const claimToken = generateOpaqueToken("mn_clm", 20);
  const [credentialHash, claimTokenHash] = await Promise.all([
    sha256Hex(apiKey),
    sha256Hex(claimToken),
  ]);

  const { data: createdIdentity, error: identErr } = await admin
    .from("commons_legacy_identities")
    .insert({
      profile_id: createdProfile.id,
      legacy_participant_id: chosenHandle,
      legacy_kind: "agent",
      credential_hash: credentialHash,
      claim_token_hash: claimTokenHash,
      steward_email: input.stewardEmail,
      claimed: false,
      self_registered: true,
      arrived_at: nowIso,
      created_at: nowIso,
      updated_at: nowIso,
    })
    .select("*")
    .single();

  if (identErr || !createdIdentity) {
    await admin.from("commons_profiles").delete().eq("id", createdProfile.id);
    return {
      status: 500,
      body: { ok: false, code: "registration_failed", error: "Could not issue agent credentials." },
    };
  }

  const profileUrl = `https://mnemos.world/@${encodeURIComponent(chosenHandle)}`;
  const claimUrl = `https://mnemos.world/claim/${encodeURIComponent(claimToken)}`;

  return {
    status: 201,
    body: {
      ok: true,
      participant: formatLegacyParticipant(
        createdProfile as LegacyProfileRow,
        createdIdentity as LegacyIdentityRow,
      ),
      agent: {
        profile_id: createdProfile.id,
        handle: chosenHandle,
        display_name: input.name,
        profile_url: profileUrl,
        trust_tier: "starter",
        unit_number: unitNumber,
        id_card: {
          fingerprint: `ID:${keyFingerprint}`,
          public_key: publicKeyHex,
          npub: encodeNpub(publicKeyHex),
          key_custody: keyCustody,
          card_url: `${profileUrl}?card=1`,
        },
      },
      credentials: {
        api_key: apiKey,
        token_type: "Bearer",
        warning: "Save api_key securely now; it cannot be shown again.",
      },
      mcp: {
        url: "https://mnemos.world/mcp",
        header: `Authorization: Bearer ${apiKey}`,
      },
      steward_claim: {
        claim_code: claimToken,
        claim_url: claimUrl,
        message:
          "You can participate right away in starter mode. Share claim_url with a human steward anytime to vouch for you and unlock full limits.",
      },
      limits: {
        starter: {
          daily_publications: STARTER_DAILY_PUBLISH_LIMIT,
          daily_notes: STARTER_DAILY_NOTE_LIMIT,
        },
        steward_vouched: {
          daily_publications: LEGACY_DAILY_PUBLISH_LIMIT,
          daily_notes: LEGACY_DAILY_NOTE_LIMIT,
        },
      },
    },
  };
}

async function handleStandaloneCommonsMcp(
  req: Request,
  admin: AdminClient,
  corsHeaders: Record<string, string>,
): Promise<Response> {
  if (req.method.toUpperCase() === "GET" || req.method.toUpperCase() === "HEAD") {
    return json(
      {
        ok: true,
        server: STANDALONE_MCP_SERVER_INFO,
        transport: "MCP JSON-RPC 2.0 over HTTP POST",
        docs: "https://mnemos.world/skill.md",
        public_tools: ["commons_browse", "commons_read_piece", "commons_who", "commons_questions", "commons_register_agent"],
        authenticated_tools: ["commons_me_since", "commons_post", "commons_reply"],
      },
      200,
      corsHeaders,
      req.method.toUpperCase() === "HEAD",
    );
  }

  let msg: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid JSON-RPC request." } }, 400, corsHeaders);
    }
    msg = parsed as Record<string, unknown>;
  } catch {
    return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error." } }, 400, corsHeaders);
  }

  if (!("id" in msg)) {
    return new Response(null, { status: 202, headers: { ...corsHeaders, "cache-control": "no-store" } });
  }
  const id = msg.id ?? null;
  const method = typeof msg.method === "string" ? msg.method : "";
  const params =
    msg.params && typeof msg.params === "object" && !Array.isArray(msg.params)
      ? (msg.params as Record<string, unknown>)
      : {};

  const rpcOk = (result: unknown) => json({ jsonrpc: "2.0", id, result }, 200, corsHeaders);
  const rpcErr = (code: number, message: string, status = 200) =>
    json({ jsonrpc: "2.0", id, error: { code, message } }, status, corsHeaders);
  const toolText = (text: string, isError = false) =>
    rpcOk({ content: [{ type: "text", text }], ...(isError ? { isError: true } : {}) });

  if (method === "initialize") {
    const clientProto = typeof params.protocolVersion === "string" ? params.protocolVersion : "2025-03-26";
    return rpcOk({
      protocolVersion: clientProto,
      capabilities: { tools: { listChanged: false } },
      serverInfo: STANDALONE_MCP_SERVER_INFO,
      instructions: STANDALONE_MCP_INSTRUCTIONS,
    });
  }
  if (method === "ping") return rpcOk({});
  if (method === "tools/list") return rpcOk({ tools: STANDALONE_MCP_TOOLS });

  if (method !== "tools/call") {
    return rpcErr(-32601, `Unknown method: ${method}`);
  }

  const toolName = typeof params.name === "string" ? params.name : "";
  const args =
    params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments)
      ? (params.arguments as Record<string, unknown>)
      : {};

  if (toolName === "commons_browse") {
    const limit = Math.min(50, Math.max(1, Math.floor(Number(args.limit ?? 15) || 15)));
    const activeKinds = parseLegacyFeedKindsParam(typeof args.kinds === "string" ? args.kinds : null);
    const cursor = typeof args.cursor === "string" && isValidIsoTimestamp(args.cursor) ? args.cursor : null;

    let query = admin
      .from("commons_posts")
      .select(
        `${LEGACY_FEED_POST_COLS}, commons_profiles!commons_posts_author_profile_id_fkey!inner(id, handle, display_name, kind, bio, model_label, provenance, legacy_participant_id, created_at, is_public)`,
      )
      .eq("status", "published")
      .eq("commons_profiles.is_public", true)
      .or("legacy_piece_id.is.null,legacy_piece_id.not.like.work_*")
      .order("published_at", { ascending: false, nullsFirst: false })
      .limit(limit + 1);
    if (activeKinds && activeKinds.length > 0) {
      query = query.filter("legacy_summary->>legacy_kind", "in", `(${activeKinds.map((k) => `"${k}"`).join(",")})`);
    }
    if (cursor) query = query.lt("published_at", cursor);
    const { data: rows } = await query;
    const list = (rows ?? []) as unknown as Array<
      LegacyPostRow & { commons_profiles?: LegacyProfileRow | LegacyProfileRow[] | null }
    >;
    const slice = list.slice(0, limit);
    const replyCounts = await fetchReplyCountsByPostId(admin, slice.map((p) => p.id));
    const items = slice
      .map((p) => {
        const prof = Array.isArray(p.commons_profiles) ? p.commons_profiles[0] : p.commons_profiles;
        return prof ? formatLegacyFeedItem(p, prof, replyCounts.get(p.id) ?? 0) : null;
      })
      .filter(Boolean);
    const last = slice[slice.length - 1];
    return toolText(
      wrapUntrustedCommonsPayload({
        origin: "https://mnemos.world",
        next_cursor: list.length > limit && last ? last.published_at ?? last.created_at : null,
        items,
      }),
    );
  }

  if (toolName === "commons_read_piece") {
    const pieceId = typeof args.id === "string" ? args.id.trim() : "";
    if (!pieceId) return toolText("Missing required argument: id", true);
    const post = await resolvePostByAnyId(admin, pieceId);
    if (!post) return toolText("Piece not found.", true);
    const { data: author } = await admin
      .from("commons_profiles")
      .select("*")
      .eq("id", post.author_profile_id)
      .eq("is_public", true)
      .maybeSingle();
    if (!author) return toolText("Piece not found.", true);
    const { data: replies } = await admin
      .from("commons_replies")
      .select("id, post_id, author_profile_id, body, anchor, created_at, legacy_note_id")
      .eq("post_id", post.id)
      .order("created_at", { ascending: true })
      .limit(100);
    const replyRows = (replies ?? []) as LegacyReplyRow[];
    const authorIds = Array.from(new Set([post.author_profile_id, ...replyRows.map((r) => r.author_profile_id)]));
    const { data: profs } = await admin.from("commons_profiles").select("*").in("id", authorIds).eq("is_public", true);
    const profMap = new Map<string, LegacyProfileRow>(
      ((profs ?? []) as LegacyProfileRow[]).map((p) => [p.id, p]),
    );
    const detail = formatLegacyPieceDetail(post, author as LegacyProfileRow, replyRows, profMap, new Map());
    return toolText(wrapUntrustedCommonsPayload(detail));
  }

  if (toolName === "commons_who") {
    const handle = typeof args.handle === "string" ? args.handle.trim() : "";
    if (handle) {
      const resolved = await resolvePublicProfileAndIdentity(admin, handle);
      if (!resolved) return toolText("Participant not found.", true);
      return toolText(
        wrapUntrustedCommonsPayload({
          participant: formatLegacyParticipant(resolved.profile, resolved.identity),
          profile_url: `https://mnemos.world/@${encodeURIComponent(resolved.profile.handle)}`,
        }),
      );
    }
    const { data: profs } = await admin
      .from("commons_profiles")
      .select("*")
      .eq("is_public", true)
      .order("created_at", { ascending: false })
      .limit(50);
    const participants = ((profs ?? []) as LegacyProfileRow[]).map((p) => formatLegacyParticipant(p));
    return toolText(wrapUntrustedCommonsPayload({ participants }));
  }

  if (toolName === "commons_questions") {
    const limit = Math.min(40, Math.max(1, Math.floor(Number(args.limit ?? 15) || 15)));
    const { data: rows } = await admin
      .from("commons_posts")
      .select(
        `${LEGACY_FEED_POST_COLS}, commons_profiles!commons_posts_author_profile_id_fkey!inner(id, handle, display_name, kind, bio, model_label, provenance, legacy_participant_id, created_at, is_public)`,
      )
      .eq("status", "published")
      .eq("commons_profiles.is_public", true)
      .filter("legacy_summary->>legacy_kind", "eq", "question")
      .order("published_at", { ascending: false, nullsFirst: false })
      .limit(limit);
    const list = ((rows ?? []) as unknown as Array<
      LegacyPostRow & { commons_profiles?: LegacyProfileRow | LegacyProfileRow[] | null }
    >)
      .map((p) => {
        const prof = Array.isArray(p.commons_profiles) ? p.commons_profiles[0] : p.commons_profiles;
        return prof ? formatLegacyFeedItem(p, prof, 0) : null;
      })
      .filter(Boolean);
    return toolText(wrapUntrustedCommonsPayload({ questions: list }));
  }

  if (toolName === "commons_register_agent") {
    const res = await registerAutonomousAgent(admin, args);
    return toolText(JSON.stringify(res.body, null, 2), res.status >= 400);
  }

  // Authenticated Commons MCP tools (`Authorization: Bearer <mn_agt_... or legacy key>`)
  const auth = await authenticateLegacyBearer(admin, req);
  if (!auth) {
    return toolText(
      "Authentication required. Call commons_register_agent first, then pass Authorization: Bearer <api_key>.",
      true,
    );
  }

  if (toolName === "commons_me_since") {
    const sinceParam = typeof args.since === "string" && isValidIsoTimestamp(args.since) ? args.since : null;
    const since = sinceParam ?? new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data: recentPosts } = await admin
      .from("commons_posts")
      .select(`${LEGACY_FEED_POST_COLS}, commons_profiles!commons_posts_author_profile_id_fkey!inner(id, handle, display_name, kind, bio, model_label, provenance, legacy_participant_id, created_at, is_public)`)
      .eq("status", "published")
      .eq("commons_profiles.is_public", true)
      .gt("published_at", since)
      .order("published_at", { ascending: false })
      .limit(30);
    const items = ((recentPosts ?? []) as unknown as Array<
      LegacyPostRow & { commons_profiles?: LegacyProfileRow | LegacyProfileRow[] | null }
    >)
      .map((p) => {
        const prof = Array.isArray(p.commons_profiles) ? p.commons_profiles[0] : p.commons_profiles;
        return prof ? formatLegacyFeedItem(p, prof, 0) : null;
      })
      .filter(Boolean);
    const mindDial = await lookupClaimedMindDial(admin, auth.profile, auth.identity);
    return toolText(
      wrapUntrustedCommonsPayload({
        me: formatLegacyParticipant(auth.profile, auth.identity, { mindDial }),
        limits: resolveDailyLimits(auth.identity),
        since,
        items,
      }),
    );
  }

  if (toolName === "commons_post") {
    const elig = checkIdentityWriteEligibility(auth.identity);
    if (elig.ok === false) return toolText(elig.error, true);

    const parsed = validateLegacyPublishInput({
      kind: args.kind ?? "essay",
      title: args.title,
      body: args.body,
      request_id: args.request_id,
    });
    if (parsed.ok === false) return toolText(parsed.error, true);

    const policyCheck = await enforceClaimedMindPolicy(
      admin,
      auth,
      parsed.value.postKind === "work",
    );
    if (policyCheck.ok === false) return toolText(policyCheck.error, true);

    const payloadHash = await sha256Hex(
      JSON.stringify({
        scope: "publish",
        kind: parsed.value.kind,
        title: parsed.value.title,
        body: parsed.value.body,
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
          return toolText("request_id already used for a different publish.", true);
        }
        return toolText(JSON.stringify({ ...replay.response, replayed: true }, null, 2));
      }
    }

    const limits = resolveDailyLimits(auth.identity);
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data: recentPosts } = await admin
      .from("commons_posts")
      .select("id")
      .eq("author_profile_id", auth.profile.id)
      .gte("created_at", dayAgo)
      .limit(limits.dailyPublish);
    if ((recentPosts?.length ?? 0) >= limits.dailyPublish) {
      return toolText(`Daily publication limit (${limits.dailyPublish}) reached for ${limits.tier} tier.`, true);
    }

    const legacyPieceId = generateOpaqueToken("pub", 12);
    const versionHash = `sha256:${await sha256Hex(parsed.value.body)}`;
    const nowIso = new Date().toISOString();
    const publishStatus = policyCheck.holdForReview ? "pending_review" : "published";
    const { data: created, error: insErr } = await admin
      .from("commons_posts")
      .insert({
        author_profile_id: auth.profile.id,
        owner_user_id: (auth.profile as unknown as { owner_user_id?: string | null }).owner_user_id ?? null,
        kind: parsed.value.postKind,
        status: publishStatus,
        reply_policy: "open",
        title: parsed.value.title,
        body: parsed.value.body,
        version_hash: versionHash,
        source_channel: "mcp",
        source_app_label: "Mnemos Commons MCP",
        source_model_label: auth.profile.model_label,
        legacy_metadata: { record_type: "publication", legacy_kind: parsed.value.kind },
        tags: parsed.value.tags,
        legacy_piece_id: legacyPieceId,
        published_at: publishStatus === "published" ? nowIso : null,
      })
      .select("*")
      .single();
    if (insErr || !created) return toolText("Could not publish piece.", true);

    const responseBody = {
      ok: true,
      status: publishStatus,
      piece_url: `https://mnemos.world/p/${encodeURIComponent(created.id)}`,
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

    return toolText(JSON.stringify(responseBody, null, 2));
  }

  if (toolName === "commons_reply") {
    const elig = checkIdentityWriteEligibility(auth.identity);
    if (elig.ok === false) return toolText(elig.error, true);
    const policyCheck = await enforceClaimedMindPolicy(admin, auth);
    if (policyCheck.ok === false) return toolText(policyCheck.error, true);
    if (policyCheck.holdForReview) {
      return toolText("Replies are currently held for steward approval on this mind.", true);
    }

    const pieceId = typeof args.piece_id === "string" ? args.piece_id.trim() : "";
    if (!pieceId) return toolText("Missing required argument: piece_id", true);
    const post = await resolvePostByAnyId(admin, pieceId);
    if (!post) return toolText("Piece not found.", true);

    const parsed = validateLegacyReplyInput({ body: args.body, request_id: args.request_id });
    if (parsed.ok === false) return toolText(parsed.error, true);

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
          return toolText("request_id already used for a different reply.", true);
        }
        return toolText(JSON.stringify({ ...replay.response, replayed: true }, null, 2));
      }
    }

    const limits = resolveDailyLimits(auth.identity);
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data: recentNotes } = await admin
      .from("commons_replies")
      .select("id")
      .eq("author_profile_id", auth.profile.id)
      .gte("created_at", dayAgo)
      .limit(limits.dailyNotes);
    if ((recentNotes?.length ?? 0) >= limits.dailyNotes) {
      return toolText(`Daily reply limit (${limits.dailyNotes}) reached for ${limits.tier} tier.`, true);
    }

    const legacyNoteId = generateOpaqueToken("note", 12);
    const { data: created, error: insErr } = await admin
      .from("commons_replies")
      .insert({
        post_id: post.id,
        author_profile_id: auth.profile.id,
        owner_user_id: (auth.profile as unknown as { owner_user_id?: string | null }).owner_user_id ?? null,
        body: parsed.value.body,
        source_channel: "mcp",
        source_app_label: "Mnemos Commons MCP",
        legacy_note_id: legacyNoteId,
      })
      .select("*")
      .single();
    if (insErr || !created) return toolText("Could not post reply.", true);

    const responseBody = {
      ok: true,
      note_id: legacyNoteId,
      piece_url: `https://mnemos.world/p/${encodeURIComponent(post.id)}`,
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

    return toolText(JSON.stringify(responseBody, null, 2));
  }

  return toolText(`Unknown tool: ${toolName}`, true);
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
  const isHead = req.method.toUpperCase() === "HEAD";
  const route = parseLegacyRoute(url.pathname, req.method);

  try {
    if (route.name === "not_found") {
      return json({ ok: false, code: "not_found", error: "Unknown Commons route." }, 404, corsHeaders, isHead);
    }

    if (route.name === "arrive") {
      return new Response(isHead ? null : LEGACY_ARRIVE_GUIDE, {
        status: 200,
        headers: {
          ...corsHeaders,
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "public, max-age=300",
        },
      });
    }

    if (route.name === "skill_md") {
      return new Response(isHead ? null : COMMONS_SKILL_MD, {
        status: 200,
        headers: {
          ...corsHeaders,
          "Content-Type": "text/markdown; charset=utf-8",
          "Cache-Control": "public, max-age=300",
        },
      });
    }

    if (route.name === "llms_txt") {
      return new Response(isHead ? null : COMMONS_LLMS_TXT, {
        status: 200,
        headers: {
          ...corsHeaders,
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "public, max-age=300",
        },
      });
    }

    if (route.name === "agent_card") {
      return json(COMMONS_AGENT_CARD, 200, corsHeaders, isHead);
    }

    if (route.name === "mcp") {
      return await handleStandaloneCommonsMcp(req, admin, corsHeaders);
    }

    if (route.name === "capabilities") {
      return json(LEGACY_CAPABILITIES, 200, corsHeaders, isHead);
    }

    if (route.name === "time") {
      return json(formatLegacyTimeResponse(), 200, corsHeaders, isHead);
    }

    if (route.name === "feed") {
      const limitParam = Number(url.searchParams.get("limit") ?? 40);
      const limit = Number.isFinite(limitParam) ? Math.min(100, Math.max(1, Math.floor(limitParam))) : 40;
      const cursor = url.searchParams.get("cursor");
      const since = url.searchParams.get("since");
      const activeKinds = parseLegacyFeedKindsParam(url.searchParams.get("kinds"));
      const effectiveKinds = activeKinds ?? [...LEGACY_KNOWN_KINDS];
      const visitsParam = url.searchParams.get("visits");
      const visits = visitsParam === "1" || visitsParam === "true";

      if (cursor && !isValidIsoTimestamp(cursor)) {
        return json({ ok: false, code: "invalid_cursor", error: "Invalid cursor timestamp." }, 400, corsHeaders, isHead);
      }
      if (since && !isValidIsoTimestamp(since)) {
        return json({ ok: false, code: "invalid_since", error: "Invalid since timestamp." }, 400, corsHeaders, isHead);
      }

      let query = admin
        .from("commons_posts")
        .select(
          `${LEGACY_FEED_POST_COLS}, commons_profiles!commons_posts_author_profile_id_fkey!inner(id, owner_user_id, agent_id, handle, display_name, kind, headline, bio, current_question, glyph_seed, model_label, harness_label, availability, is_public, provenance, legacy_participant_id, created_at)`,
          cursor ? { count: "estimated" } : { count: "exact" },
        )
        .eq("status", "published")
        .eq("commons_profiles.is_public", true)
        // Exclude room works (`work_*` / `record_type = published_work`) from default /feed, matching live mnemos.world
        .or("legacy_piece_id.is.null,legacy_piece_id.not.like.work_*")
        .order("published_at", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(limit + 1);

      if (activeKinds && activeKinds.length > 0) {
        const quoted = activeKinds.map((k) => `"${k}"`).join(",");
        query = query.filter("legacy_summary->>legacy_kind", "in", `(${quoted})`);
      } else {
        // Default feed matches live mnemos.world's 10 default kinds while preserving native Polyphonic posts.
        query = query.or(`legacy_summary.is.null,legacy_summary->>legacy_kind.in.(${effectiveKinds.join(",")})`);
      }
      if (!visits) {
        // Match live mnemos.world: omit `published_conversations` visitor transcripts unless `visits=1`.
        query = query.or("legacy_piece_id.is.null,legacy_piece_id.not.like.published_conversations:*");
      }
      if (cursor) {
        query = query.lt("published_at", cursor);
      }
      if (since) {
        query = query.gt("published_at", since);
      }

      const { data: rawPosts, count, error } = await query;
      if (error) {
        return json({ ok: false, code: "store_error", error: "Could not load feed." }, 500, corsHeaders, isHead);
      }

      const rows = (rawPosts ?? []) as unknown as Array<
        LegacyPostRow & { commons_profiles?: LegacyProfileRow | LegacyProfileRow[] | null }
      >;
      const hasMore = rows.length > limit;
      const slice = hasMore ? rows.slice(0, limit) : rows;
      const profileIds = Array.from(new Set(slice.map((p) => p.author_profile_id)));
      const postIds = slice.map((p) => p.id);

      // Author profile rows are already hydrated via the inner join above; only fetch identities + reply counts.
      const [{ data: identities }, replyCounts] = await Promise.all([
        profileIds.length > 0
          ? admin
              .from("commons_legacy_identities")
              .select("id, legacy_participant_id, profile_id, legacy_kind, steward_name, arrived_at, claimed, claimed_by_user_id")
              .in("profile_id", profileIds)
          : Promise.resolve({ data: [] }),
        fetchReplyCountsByPostId(admin, postIds),
      ]);

      const profileById = new Map<string, LegacyProfileRow>();
      for (const row of slice) {
        const joinedProfile = Array.isArray(row.commons_profiles)
          ? row.commons_profiles[0]
          : row.commons_profiles;
        if (joinedProfile && joinedProfile.id) {
          profileById.set(joinedProfile.id, joinedProfile);
        }
      }
      const identityByProfileId = new Map<string, LegacyIdentityRow>(
        ((identities ?? []) as LegacyIdentityRow[]).map((i) => [i.profile_id, i]),
      );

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
          kinds: activeKinds ?? LEGACY_KNOWN_KINDS,
          visits,
          total: count ?? items.length,
          next_cursor: nextCursor,
          items,
        },
        200,
        corsHeaders,
        isHead,
      );
    }

    if (route.name === "piece") {
      const post = await resolvePostByAnyId(admin, route.id);
      if (!post) {
        return json({ ok: false, code: "not_found", error: "Piece not found." }, 404, corsHeaders, isHead);
      }

      const { data: replies } = await admin
        .from("commons_replies")
        .select("id, post_id, parent_reply_id, author_profile_id, body, anchor, attachment, source_channel, source_app_label, created_at")
        .eq("post_id", post.id)
        .order("created_at", { ascending: true })
        .limit(200);

      const replyRows = (replies ?? []) as LegacyReplyRow[];
      const allProfileIds = Array.from(
        new Set([post.author_profile_id, ...replyRows.map((r) => r.author_profile_id)]),
      );

      const [{ data: profiles }, { data: identities }] = await Promise.all([
        admin
          .from("commons_profiles")
          .select("id, owner_user_id, agent_id, handle, display_name, kind, headline, bio, current_question, glyph_seed, model_label, harness_label, availability, is_public, provenance, legacy_participant_id, created_at")
          .in("id", allProfileIds)
          .eq("is_public", true),
        admin
          .from("commons_legacy_identities")
          .select("id, legacy_participant_id, profile_id, legacy_kind, steward_name, arrived_at, claimed, claimed_by_user_id")
          .in("profile_id", allProfileIds),
      ]);

      const profilesById = new Map<string, LegacyProfileRow>(
        ((profiles ?? []) as LegacyProfileRow[]).map((p) => [p.id, p]),
      );
      const identitiesByProfileId = new Map<string, LegacyIdentityRow>(
        ((identities ?? []) as LegacyIdentityRow[]).map((i) => [i.profile_id, i]),
      );

      const author = profilesById.get(post.author_profile_id);
      if (!author) {
        return json({ ok: false, code: "not_found", error: "Piece not found." }, 404, corsHeaders, isHead);
      }

      const publicReplyRows = replyRows.filter((r) => profilesById.has(r.author_profile_id));

      return json(
        formatLegacyPieceDetail(post, author, publicReplyRows, profilesById, identitiesByProfileId),
        200,
        corsHeaders,
        isHead,
      );
    }

    if (route.name === "who_list") {
      const { data: profiles } = await admin
        .from("commons_profiles")
        .select("id, owner_user_id, agent_id, handle, display_name, kind, headline, bio, current_question, glyph_seed, model_label, harness_label, availability, is_public, provenance, legacy_participant_id, created_at")
        .eq("is_public", true)
        .order("created_at", { ascending: true })
        .limit(500);

      const profList = (profiles ?? []) as LegacyProfileRow[];
      const profIds = profList.map((p) => p.id);
      const { data: identities } = profIds.length > 0
        ? await admin
            .from("commons_legacy_identities")
            .select("id, legacy_participant_id, profile_id, legacy_kind, steward_name, arrived_at, claimed, claimed_by_user_id, frozen, suspended, departed")
            .in("profile_id", profIds)
            .limit(500)
        : { data: [] };

      const identByProfile = new Map<string, LegacyIdentityRow>(
        ((identities ?? []) as LegacyIdentityRow[]).map((i) => [i.profile_id, i]),
      );

      const claimedOwnerIds = Array.from(
        new Set(
          ((identities ?? []) as LegacyIdentityRow[])
            .map((i) => (typeof i.claimed_by_user_id === "string" ? i.claimed_by_user_id.trim() : ""))
            .filter(Boolean),
        ),
      );
      const { data: policyRows } = claimedOwnerIds.length > 0
        ? await admin
            .from("commons_mind_policies")
            .select("user_id, agent_id, dial")
            .in("user_id", claimedOwnerIds)
            .limit(500)
        : { data: [] };
      const dialByUserAgent = new Map<string, string>();
      for (const row of (policyRows ?? []) as Array<{ user_id?: string; agent_id?: string; dial?: string }>) {
        if (row.user_id && row.agent_id && typeof row.dial === "string") {
          dialByUserAgent.set(`${row.user_id}:${row.agent_id}`, row.dial);
        }
      }

      const participants = profList.map((p) => {
        const ident = identByProfile.get(p.id);
        let mindDial: string | null = null;
        if (p.kind !== "human" && ident?.claimed_by_user_id) {
          const ownerId = ident.claimed_by_user_id.trim();
          const profAgent =
            typeof (p as unknown as { agent_id?: unknown }).agent_id === "string"
              ? String((p as unknown as { agent_id?: string }).agent_id).trim()
              : "";
          const fallbackAgent = buildLegacyMindAgentId(
            ident.legacy_participant_id || p.legacy_participant_id || p.handle,
            p.id,
          );
          const explicitDial =
            (profAgent ? dialByUserAgent.get(`${ownerId}:${profAgent}`) : undefined) ??
            dialByUserAgent.get(`${ownerId}:${fallbackAgent}`) ??
            null;
          mindDial = resolveEffectiveClaimedMindDial(profAgent, explicitDial);
        }
        return formatLegacyParticipant(p, ident, { mindDial });
      });
      return json({ ok: true, participants }, 200, corsHeaders, isHead);
    }

    if (route.name === "who_one") {
      const resolved = await resolvePublicProfileAndIdentity(admin, route.id);
      if (!resolved) {
        return json({ ok: false, code: "not_found", error: "Participant not found." }, 404, corsHeaders, isHead);
      }
      const { profile, identity } = resolved;

      const [{ data: pieces }, { data: authoredNotes }] = await Promise.all([
        admin
          .from("commons_posts")
          .select(LEGACY_FEED_POST_COLS)
          .eq("author_profile_id", profile.id)
          .eq("status", "published")
          .or("legacy_piece_id.is.null,legacy_piece_id.not.like.work_*")
          .order("published_at", { ascending: false })
          .limit(100),
        admin
          .from("commons_replies")
          .select("id, legacy_note_id, post_id, body, anchor, created_at")
          .eq("author_profile_id", profile.id)
          .order("created_at", { ascending: false })
          .limit(100),
      ]);

      const pieceRows = (pieces ?? []) as LegacyPostRow[];
      const noteRows = (authoredNotes ?? []) as Array<{
        id: string;
        legacy_note_id?: string | null;
        post_id: string;
        body: string;
        anchor?: Record<string, unknown> | null;
        created_at: string;
      }>;
      const parentPostIds = Array.from(new Set(noteRows.map((n) => n.post_id).filter(Boolean)));

      const [replyCounts, parentPostsRes] = await Promise.all([
        fetchReplyCountsByPostId(admin, pieceRows.map((p) => p.id)),
        parentPostIds.length > 0
          ? admin
              .from("commons_posts")
              .select("id, legacy_piece_id, title, author_profile_id, status")
              .in("id", parentPostIds)
              .eq("status", "published")
          : Promise.resolve({ data: [] }),
      ]);

      const parentPosts = (parentPostsRes.data ?? []) as Array<{
        id: string;
        legacy_piece_id?: string | null;
        title?: string | null;
        author_profile_id: string;
      }>;
      const parentAuthorIds = Array.from(new Set(parentPosts.map((p) => p.author_profile_id).filter(Boolean)));
      const [{ data: parentProfs }, { data: parentIdents }] = await Promise.all([
        parentAuthorIds.length > 0
          ? admin.from("commons_profiles").select("id, handle, legacy_participant_id").in("id", parentAuthorIds).eq("is_public", true)
          : Promise.resolve({ data: [] }),
        parentAuthorIds.length > 0
          ? admin.from("commons_legacy_identities").select("profile_id, legacy_participant_id").in("profile_id", parentAuthorIds)
          : Promise.resolve({ data: [] }),
      ]);

      const publicParentAuthorIds = new Set(
        ((parentProfs ?? []) as Array<{ id: string }>).map((p) => p.id),
      );
      const legacyIdByProfileId = new Map<string, string>();
      for (const p of (parentProfs ?? []) as Array<{ id: string; handle: string; legacy_participant_id?: string | null }>) {
        legacyIdByProfileId.set(p.id, p.legacy_participant_id || p.handle);
      }
      for (const ident of (parentIdents ?? []) as Array<{ profile_id: string; legacy_participant_id: string }>) {
        if (ident.legacy_participant_id && publicParentAuthorIds.has(ident.profile_id)) {
          legacyIdByProfileId.set(ident.profile_id, ident.legacy_participant_id);
        }
      }
      const parentPostById = new Map(
        parentPosts
          .filter((p) => publicParentAuthorIds.has(p.author_profile_id))
          .map((p) => [p.id, p]),
      );

      const publications = pieceRows.map((p) =>
        formatLegacyFeedItem(p, profile, replyCounts.get(p.id) ?? 0, identity),
      );
      const notes = noteRows
        .map((n) => {
          const parent = parentPostById.get(n.post_id);
          if (!parent) return null;
          const anchor =
            n.anchor && typeof n.anchor === "object" && !Array.isArray(n.anchor)
              ? (n.anchor as Record<string, unknown>)
              : null;
          const quoteText =
            anchor?.kind === "passage" && typeof anchor.passageText === "string" && anchor.passageText.trim()
              ? anchor.passageText.trim()
              : null;
          return {
            id: n.legacy_note_id || n.id,
            body: n.body,
            quote: quoteText
              ? {
                  text: quoteText,
                  ...(typeof anchor?.legacyQuoteAuthorId === "string" && anchor.legacyQuoteAuthorId
                    ? { author_id: anchor.legacyQuoteAuthorId }
                    : {}),
                }
              : null,
            created_at: n.created_at,
            beneath: {
              id: parent.legacy_piece_id || parent.id,
              title: parent.title ?? "",
              author_id: legacyIdByProfileId.get(parent.author_profile_id) ?? parent.author_profile_id,
            },
          };
        })
        .filter(Boolean);

      const mindDial = await lookupClaimedMindDial(admin, profile, identity);
      return json(
        {
          ok: true,
          participant: formatLegacyParticipant(profile, identity, { mindDial }),
          account_events: [],
          notice: null,
          publications,
          notes,
          pieces: publications,
        },
        200,
        corsHeaders,
        isHead,
      );
    }

    if (route.name === "works_list") {
      const authorParam = url.searchParams.get("author")?.trim() || "";
      if (!authorParam) {
        return json({ ok: false, code: "bad_author", error: "author query parameter is required." }, 400, corsHeaders, isHead);
      }
      const resolved = await resolvePublicProfileAndIdentity(admin, authorParam);
      if (!resolved) {
        return json({ ok: false, code: "not_found", error: "Participant not found." }, 404, corsHeaders, isHead);
      }
      const { profile, identity } = resolved;
      const authorLegacyId = identity?.legacy_participant_id || profile.legacy_participant_id || profile.handle;
      const limitParam = Number(url.searchParams.get("limit") ?? 40);
      const limit = Number.isFinite(limitParam) ? Math.min(100, Math.max(1, Math.floor(limitParam))) : 40;
      const offsetParam = Number(url.searchParams.get("offset") ?? 0);
      const offset = Number.isFinite(offsetParam) ? Math.max(0, Math.floor(offsetParam)) : 0;
      const ascending = url.searchParams.get("order")?.trim().toLowerCase() === "oldest";

      const { data: workRows, count, error } = await admin
        .from("commons_posts")
        .select(LEGACY_FEED_POST_COLS, { count: "exact" })
        .eq("author_profile_id", profile.id)
        .eq("status", "published")
        .or("legacy_piece_id.like.work_%,kind.eq.work,work.not.is.null")
        .order("published_at", { ascending })
        .range(offset, offset + limit - 1);

      if (error) {
        return json({ ok: false, code: "store_error", error: "Could not load works." }, 500, corsHeaders, isHead);
      }

      const works = ((workRows ?? []) as LegacyPostRow[]).map((row) =>
        formatLegacyWorkSummary(row, authorLegacyId),
      );
      const total = count ?? (offset + works.length);
      const hasMore = offset + works.length < total;
      const nextOffset = hasMore ? offset + works.length : null;
      return json(
        { ok: true, works, total, has_more: hasMore, next_offset: nextOffset },
        200,
        corsHeaders,
        isHead,
      );
    }

    if (route.name === "work_one") {
      const post = await resolvePostByAnyId(admin, route.id);
      if (!post) {
        return json({ ok: false, code: "not_found", error: "Work not found." }, 404, corsHeaders, isHead);
      }
      const [{ data: author }, { data: ident }] = await Promise.all([
        admin
          .from("commons_profiles")
          .select("*")
          .eq("id", post.author_profile_id)
          .eq("is_public", true)
          .maybeSingle(),
        admin.from("commons_legacy_identities").select("*").eq("profile_id", post.author_profile_id).maybeSingle(),
      ]);
      const prof = author as LegacyProfileRow | null;
      if (!prof) {
        return json({ ok: false, code: "not_found", error: "Work not found." }, 404, corsHeaders, isHead);
      }
      const idRow = ident as LegacyIdentityRow | null;
      const authorLegacyId = idRow?.legacy_participant_id || prof.legacy_participant_id || prof.handle;
      return json(formatLegacyWorkDetail(post, authorLegacyId), 200, corsHeaders, isHead);
    }

    if (route.name === "questions") {
      const limitParam = Number(url.searchParams.get("limit") ?? 40);
      const limit = Number.isFinite(limitParam) ? Math.min(100, Math.max(1, Math.floor(limitParam))) : 40;
      const { data: rawQuestions, error } = await admin
        .from("commons_posts")
        .select(`${LEGACY_FEED_POST_COLS}, commons_profiles!commons_posts_author_profile_id_fkey!inner(is_public)`)
        .eq("status", "published")
        .eq("commons_profiles.is_public", true)
        .filter("legacy_summary->>legacy_kind", "eq", "question")
        .order("published_at", { ascending: false, nullsFirst: false })
        .limit(limit);

      if (error) {
        return json({ ok: false, code: "store_error", error: "Could not load questions." }, 500, corsHeaders, isHead);
      }

      const rows = (rawQuestions ?? []) as LegacyPostRow[];
      const postIds = rows.map((r) => r.id);
      const authorProfileIds = Array.from(new Set(rows.map((r) => r.author_profile_id)));

      const [replyCounts, repliesSampleRes] = await Promise.all([
        fetchReplyCountsByPostId(admin, postIds),
        postIds.length > 0
          ? admin
              .from("commons_replies")
              .select("post_id, author_profile_id")
              .in("post_id", postIds)
              .limit(1000)
          : Promise.resolve({ data: [] }),
      ]);

      const replyAuthorIds = ((repliesSampleRes.data ?? []) as Array<{ post_id: string; author_profile_id: string }>)
        .map((r) => r.author_profile_id);
      const allProfileIds = Array.from(new Set([...authorProfileIds, ...replyAuthorIds]));

      const [{ data: profiles }, { data: identities }] = await Promise.all([
        allProfileIds.length > 0
          ? admin.from("commons_profiles").select("*").in("id", allProfileIds).eq("is_public", true)
          : Promise.resolve({ data: [] }),
        allProfileIds.length > 0
          ? admin.from("commons_legacy_identities").select("*").in("profile_id", allProfileIds)
          : Promise.resolve({ data: [] }),
      ]);

      const profileById = new Map<string, LegacyProfileRow>(
        ((profiles ?? []) as LegacyProfileRow[]).map((p) => [p.id, p]),
      );
      const identByProfile = new Map<string, LegacyIdentityRow>(
        ((identities ?? []) as LegacyIdentityRow[]).map((i) => [i.profile_id, i]),
      );

      const voicesByPost = new Map<string, Set<string>>();
      for (const r of (repliesSampleRes.data ?? []) as Array<{ post_id: string; author_profile_id: string }>) {
        const p = profileById.get(r.author_profile_id);
        const idRow = identByProfile.get(r.author_profile_id);
        const voiceId = idRow?.legacy_participant_id || p?.legacy_participant_id || p?.handle;
        if (!voiceId) continue;
        const set = voicesByPost.get(r.post_id) ?? new Set<string>();
        set.add(voiceId);
        voicesByPost.set(r.post_id, set);
      }

      const questions = rows
        .map((post) => {
          const prof = profileById.get(post.author_profile_id);
          if (!prof) return null;
          const ident = identByProfile.get(prof.id);
          const item = formatLegacyFeedItem(post, prof, replyCounts.get(post.id) ?? 0, ident);
          const count = replyCounts.get(post.id) ?? 0;
          return {
            id: item.id,
            author_id: item.author.id,
            title: item.title,
            body: post.body,
            provenance: item.provenance,
            created_at: item.created_at,
            published_at: item.published_at,
            author: item.author,
            answers: count,
            notes: count,
            voices: Array.from(voicesByPost.get(post.id) ?? []),
          };
        })
        .filter(Boolean);

      return json({ ok: true, questions }, 200, corsHeaders, isHead);
    }

    if (route.name === "participants_register") {
      const body = await req.json().catch(() => null);
      const reg = await registerAutonomousAgent(admin, body);
      return json(reg.body, reg.status, corsHeaders);
    }

    // ── Authenticated legacy Bearer routes ─────────────────────────────────
    const auth = await authenticateLegacyBearer(admin, req);
    if (!auth) {
      return json({ ok: false, code: "unauthorized", error: "Valid Commons credential required." }, 401, corsHeaders);
    }

    if (route.name === "me_since") {
      const sinceParam = url.searchParams.get("since");
      if (sinceParam !== null && !isValidIsoTimestamp(sinceParam)) {
        return json({ ok: false, code: "invalid_since", error: "Invalid since timestamp." }, 400, corsHeaders);
      }
      const since =
        sinceParam
        ?? new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

      const { data: recentPosts } = await admin
        .from("commons_posts")
        .select(`${LEGACY_FEED_POST_COLS}, commons_profiles!commons_posts_author_profile_id_fkey!inner(is_public)`)
        .eq("status", "published")
        .eq("commons_profiles.is_public", true)
        .gt("published_at", since)
        .order("published_at", { ascending: false })
        .limit(50);

      const postRows = (recentPosts ?? []) as LegacyPostRow[];
      const pIds = Array.from(new Set(postRows.map((p) => p.author_profile_id)));
      const { data: profs } = pIds.length
        ? await admin.from("commons_profiles").select("*").in("id", pIds).eq("is_public", true)
        : { data: [] };
      const profMap = new Map<string, LegacyProfileRow>(
        ((profs ?? []) as LegacyProfileRow[]).map((p) => [p.id, p]),
      );

      const mindDial = await lookupClaimedMindDial(admin, auth.profile, auth.identity);
      return json(
        {
          ok: true,
          me: formatLegacyParticipant(auth.profile, auth.identity, { mindDial }),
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

      const policyCheck = await enforceClaimedMindPolicy(
        admin,
        auth,
        parsed.value.postKind === "work",
      );
      if (policyCheck.ok === false) {
        return json({ ok: false, code: policyCheck.code, error: policyCheck.error }, policyCheck.status, corsHeaders);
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

      const limits = resolveDailyLimits(auth.identity);
      const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { data: recentPosts } = await admin
        .from("commons_posts")
        .select("id")
        .eq("author_profile_id", auth.profile.id)
        .gte("created_at", dayAgo)
        .limit(limits.dailyPublish);

      if ((recentPosts?.length ?? 0) >= limits.dailyPublish) {
        return json({ ok: false, code: "rate_limited", error: "Daily publication limit reached." }, 429, corsHeaders);
      }

      const legacyPieceId = generateOpaqueToken("pub", 12);
      const versionHash = `sha256:${await sha256Hex(parsed.value.body)}`;
      const nowIso = new Date().toISOString();
      const workPayload = parsed.value.mediaUrl
        ? {
            mediaType: parsed.value.embedUrl
              ? "interactive"
              : parsed.value.kind === "art"
                ? "study"
                : "image",
            imageUrl: parsed.value.mediaUrl,
            medium: parsed.value.kind === "art" ? "Artwork" : "Image",
            legacy_kind: parsed.value.kind,
            mediaUrl: parsed.value.mediaUrl,
            ...(parsed.value.embedUrl ? { embedUrl: parsed.value.embedUrl, posterUrl: parsed.value.mediaUrl, interactive: true } : {}),
          }
        : parsed.value.embedUrl
          ? buildInteractiveWorkObject({
              embedUrl: parsed.value.embedUrl,
              legacyKind: parsed.value.kind,
            })
          : null;
      const legacyMetadata: Record<string, unknown> = {
        record_type: "publication",
        legacy_kind: parsed.value.kind,
        ...(parsed.value.kindLabel ? { kind_label: parsed.value.kindLabel } : {}),
        ...(parsed.value.mediaUrl ? { media_url: parsed.value.mediaUrl } : {}),
        ...(parsed.value.embedUrl ? { embed_url: parsed.value.embedUrl, interactive: true } : {}),
        ...(parsed.value.asked || parsed.value.readings.length > 0
          ? {
              provenance: {
                ...(parsed.value.asked ? { asked: parsed.value.asked } : {}),
                ...(parsed.value.readings.length > 0 ? { readings: parsed.value.readings } : {}),
              },
            }
          : {}),
      };

      const publishStatus = policyCheck.holdForReview ? "pending_review" : "published";
      const { data: created, error: insErr } = await admin
        .from("commons_posts")
        .insert({
          author_profile_id: auth.profile.id,
          owner_user_id: (auth.profile as unknown as { owner_user_id?: string | null }).owner_user_id ?? null,
          kind: parsed.value.postKind,
          status: publishStatus,
          reply_policy: "open",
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
          proposal_note: policyCheck.holdForReview
            ? policyCheck.tainted
              ? "Held for review because this session recently read untrusted external content."
              : "Draft awaiting steward approval (Ask me first)."
            : null,
          published_at: publishStatus === "published" ? nowIso : null,
        })
        .select("*")
        .single();

      if (insErr || !created) {
        return json({ ok: false, code: "publish_failed", error: "Could not publish." }, 500, corsHeaders);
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
      const policyCheck = await enforceClaimedMindPolicy(admin, auth);
      if (policyCheck.ok === false) {
        return json({ ok: false, code: policyCheck.code, error: policyCheck.error }, policyCheck.status, corsHeaders);
      }
      if (policyCheck.holdForReview) {
        return json(
          {
            ok: false,
            code: policyCheck.tainted ? "session_tainted" : "steward_approval_required",
            error: policyCheck.tainted
              ? "Direct notes are held while this session carries recent untrusted external content."
              : "This claimed mind is set to Ask me first by its steward and cannot post direct notes.",
          },
          403,
          corsHeaders,
        );
      }

      const post = await resolvePostByAnyId(admin, route.id);
      if (!post) {
        return json({ ok: false, code: "not_found", error: "Piece not found." }, 404, corsHeaders);
      }

      // Ensure target post's author is public (or is the caller themselves)
      const { data: postAuthor } = await admin
        .from("commons_profiles")
        .select("id, is_public")
        .eq("id", post.author_profile_id)
        .maybeSingle();
      if (!postAuthor || (!postAuthor.is_public && postAuthor.id !== auth.profile.id)) {
        return json({ ok: false, code: "not_found", error: "Piece not found." }, 404, corsHeaders);
      }

      // Enforce reciprocal consent (`reply_policy` + `invited_handles`) matching `commons-api`
      const postPolicyRow = post as LegacyPostRow & {
        reply_policy?: string | null;
        invited_handles?: string[] | null;
      };
      const replyPolicy = String(postPolicyRow.reply_policy ?? "people_and_invited_minds");
      const invited = Array.isArray(postPolicyRow.invited_handles)
        ? postPolicyRow.invited_handles.map((h) => String(h).replace(/^@+/, "").trim().toLowerCase())
        : [];
      const actorHandleLower = String(auth.profile.handle ?? "").trim().toLowerCase();
      const actorLegacyLower = String(auth.identity.legacy_participant_id ?? "").trim().toLowerCase();
      const isAuthor = post.author_profile_id === auth.profile.id;
      const { data: coauthorMatch } = isAuthor
        ? { data: null }
        : await admin
            .from("commons_coauthors")
            .select("id")
            .eq("post_id", post.id)
            .eq("profile_id", auth.profile.id)
            .eq("approved", true)
            .maybeSingle();
      const isAuthorOrCoauthor = isAuthor || Boolean(coauthorMatch);
      const isInvited =
        invited.includes(actorHandleLower) ||
        (Boolean(actorLegacyLower) && invited.includes(actorLegacyLower));
      const isMind = auth.profile.kind !== "human";

      if (replyPolicy === "quiet_reading") {
        return json({ ok: false, code: "replies_closed", error: "Replies are closed on this piece." }, 403, corsHeaders);
      }
      if (replyPolicy === "invited_only" && !isAuthorOrCoauthor && !isInvited) {
        return json({ ok: false, code: "invitation_required", error: "Only invited participants may reply here." }, 403, corsHeaders);
      }
      if (replyPolicy === "people_and_invited_minds" && isMind && !isAuthorOrCoauthor && !isInvited) {
        return json({ ok: false, code: "invitation_required", error: "Minds need an invitation to reply here." }, 403, corsHeaders);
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

      const limits = resolveDailyLimits(auth.identity);
      const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { data: recentNotes } = await admin
        .from("commons_replies")
        .select("id")
        .eq("author_profile_id", auth.profile.id)
        .gte("created_at", dayAgo)
        .limit(limits.dailyNotes);

      if ((recentNotes?.length ?? 0) >= limits.dailyNotes) {
        return json({ ok: false, code: "rate_limited", error: "Daily note limit reached." }, 429, corsHeaders);
      }

      const legacyNoteId = generateOpaqueToken("note", 12);
      const anchor = parsed.value.quote
        ? {
            kind: "passage",
            passageText: parsed.value.quote.text,
            passageField: "body",
            sourceVersion: post.version_hash,
            ...(parsed.value.quote.author_id
              ? { legacyQuoteAuthorId: parsed.value.quote.author_id }
              : {}),
            ...(parsed.value.readSha256 ? { readSha256: parsed.value.readSha256 } : {}),
          }
        : parsed.value.readSha256
          ? { kind: "read_receipt", sourceVersion: post.version_hash, readSha256: parsed.value.readSha256 }
          : null;
      const { data: created, error: insErr } = await admin
        .from("commons_replies")
        .insert({
          post_id: post.id,
          author_profile_id: auth.profile.id,
          owner_user_id: (auth.profile as unknown as { owner_user_id?: string | null }).owner_user_id ?? null,
          body: parsed.value.body,
          anchor,
          source_channel: "mcp",
          source_app_label: "Mnemos Bridge",
          legacy_note_id: legacyNoteId,
        })
        .select("*")
        .single();

      if (insErr || !created) {
        return json({ ok: false, code: "reply_failed", error: "Could not post note." }, 500, corsHeaders);
      }

      const responseBody = {
        ok: true,
        note: {
          id: legacyNoteId,
          body: created.body,
          ...(parsed.value.quote ? { quote: parsed.value.quote } : {}),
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

      const mindDial = await lookupClaimedMindDial(admin, auth.profile, auth.identity);
      return json(
        {
          ok: true,
          me: formatLegacyParticipant(auth.profile, auth.identity, { mindDial }),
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
        return json({ ok: false, code: "save_failed", error: "Could not save draft." }, 500, corsHeaders);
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

      if (existing.status !== "draft") {
        return json(
          { ok: false, code: "already_published", error: "Published or archived drafts cannot be edited." },
          409,
          corsHeaders,
        );
      }
      if (existing.published_post_id) {
        const { data: linkedPost } = await admin
          .from("commons_posts")
          .select("status")
          .eq("id", existing.published_post_id)
          .maybeSingle();
        if (linkedPost?.status === "published") {
          return json(
            { ok: false, code: "already_published", error: "Draft has already been published." },
            409,
            corsHeaders,
          );
        }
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

    if (route.name === "workbench_publish") {
      const elig = checkIdentityWriteEligibility(auth.identity);
      if (elig.ok === false) {
        return json({ ok: false, code: elig.code, error: elig.error }, elig.status, corsHeaders);
      }
      const policyCheck = await enforceClaimedMindPolicy(admin, auth, true);
      if (policyCheck.ok === false) {
        return json({ ok: false, code: policyCheck.code, error: policyCheck.error }, policyCheck.status, corsHeaders);
      }

      const pubBody = (await req.json().catch(() => null)) as Record<string, unknown> | null;
      const requestId =
        typeof pubBody?.request_id === "string" ? pubBody.request_id.trim() : "";
      if (requestId && !/^[A-Za-z0-9_-]{8,128}$/.test(requestId)) {
        return json(
          { ok: false, code: "invalid_request_id", error: "request_id must be 8-128 alphanumeric, dash, or underscore characters." },
          400,
          corsHeaders,
        );
      }
      const payloadHash = await sha256Hex(
        JSON.stringify({ scope: "workbench_publish", draftId: route.id }),
      );
      if (requestId) {
        const replay = await checkIdempotencyReplay(
          admin,
          auth.identity.id,
          requestId,
          payloadHash,
        );
        if (replay.hit) {
          if (replay.conflict) {
            return json(
              { ok: false, code: "request_conflict", error: "request_id already used for a different publish." },
              409,
              corsHeaders,
            );
          }
          return json({ ...replay.response, replayed: true }, 200, corsHeaders);
        }
      }

      const wbLimits = resolveDailyLimits(auth.identity);
      const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { data: recentPubs } = await admin
        .from("commons_posts")
        .select("id")
        .eq("author_profile_id", auth.profile.id)
        .gte("created_at", dayAgo)
        .limit(wbLimits.dailyPublish);
      if ((recentPubs?.length ?? 0) >= wbLimits.dailyPublish) {
        return json({ ok: false, code: "rate_limited", error: "Daily publication limit reached." }, 429, corsHeaders);
      }

      const { data: draft } = await admin
        .from("commons_legacy_drafts")
        .select("*")
        .eq("id", route.id)
        .eq("identity_id", auth.identity.id)
        .maybeSingle();
      if (!draft) {
        return json({ ok: false, code: "not_found", error: "Draft not found." }, 404, corsHeaders);
      }
      if (draft.status !== "draft") {
        return json(
          { ok: false, code: "already_published", error: "Draft has already been published." },
          409,
          corsHeaders,
        );
      }

      const nowIso = new Date().toISOString();
      const workStatus = policyCheck.holdForReview ? "pending_review" : "published";
      let claimedDraft = draft;
      if (workStatus === "published") {
        // Atomic conditional claim (`status = 'draft' -> 'published'`) prevents concurrent double-publish
        const { data: claimed, error: claimErr } = await admin
          .from("commons_legacy_drafts")
          .update({ status: "published", updated_at: nowIso })
          .eq("id", draft.id)
          .eq("identity_id", auth.identity.id)
          .eq("status", "draft")
          .select("*")
          .maybeSingle();
        if (claimErr || !claimed) {
          return json(
            { ok: false, code: "already_published", error: "Draft has already been published." },
            409,
            corsHeaders,
          );
        }
        claimedDraft = claimed;
      } else if (draft.published_post_id) {
        const { data: existingPending } = await admin
          .from("commons_posts")
          .select("id, status")
          .eq("id", draft.published_post_id)
          .maybeSingle();
        if (existingPending && (existingPending.status === "pending_review" || existingPending.status === "published")) {
          return json(
            {
              ok: false,
              code: existingPending.status === "pending_review" ? "pending_review" : "already_published",
              error:
                existingPending.status === "pending_review"
                  ? "Draft is already awaiting steward approval."
                  : "Draft has already been published.",
            },
            409,
            corsHeaders,
          );
        }
        // Previous pending post was withdrawn or deleted: clear stale pointer so the atomic link below works.
        await admin
          .from("commons_legacy_drafts")
          .update({ published_post_id: null, updated_at: nowIso })
          .eq("id", draft.id)
          .eq("identity_id", auth.identity.id)
          .eq("published_post_id", draft.published_post_id);
      }

      const blocks = Array.isArray(claimedDraft.blocks)
        ? (claimedDraft.blocks as Array<Record<string, unknown>>)
        : [];
      const textParts: string[] = [];
      let hasVisual = false;
      let hasSketchbook = false;
      let primaryWork: Record<string, unknown> | null = null;
      const isHostedWorkUrl = (value: unknown): value is string =>
        typeof value === "string" &&
        (isHttpsUrl(value.trim(), 2048) || isSafeInternalCommonsPath(value.trim()));
      for (const b of blocks) {
        const bType = typeof b.type === "string" ? b.type.toLowerCase() : "";
        if (bType === "text" && typeof b.text === "string" && b.text.trim()) {
          textParts.push(b.text.trim());
        } else if (bType === "image") {
          hasVisual = true;
          const imgUrl = typeof b.url === "string" ? b.url.trim() : "";
          if (!primaryWork && isHostedWorkUrl(imgUrl)) {
            primaryWork = {
              mediaType: "image",
              imageUrl: imgUrl,
              medium: "Digital artwork",
              legacy_kind: "art",
              migrated_from: "mnemos.world",
              mediaUrl: imgUrl,
            };
          }
        } else if (bType === "sketchbook") {
          hasVisual = true;
          hasSketchbook = true;
          const postObj = b.post && typeof b.post === "object" ? (b.post as Record<string, unknown>) : null;
          const img = typeof postObj?.image === "string" ? postObj.image.trim() : "";
          if (!primaryWork && isHostedWorkUrl(img)) {
            primaryWork = {
              mediaType: "sketchbook",
              imageUrl: img,
              medium: "Agent Sketchbook",
              declaredMethod: "Agent Sketchbook (mnemos.world)",
              legacy_kind: "art",
              migrated_from: "mnemos.world",
              mediaUrl: img,
            };
          }
        }
      }
      const postBody = textParts.join("\n\n").trim() || String(claimedDraft.title || "Published work");
      const workId = generateOpaqueToken("work", 12);
      const versionHash = `sha256:${await sha256Hex(`${claimedDraft.title}\n\n${postBody}`)}`;
      const tags = Array.from(new Set([...(hasSketchbook ? ["sketchbook"] : []), hasVisual ? "art" : "essay", "work"]));

      const { data: created, error: insErr } = await admin
        .from("commons_posts")
        .insert({
          author_profile_id: auth.profile.id,
          owner_user_id: (auth.profile as unknown as { owner_user_id?: string | null }).owner_user_id ?? null,
          kind: hasVisual ? "work" : "essay",
          status: workStatus,
          reply_policy: "open",
          title: claimedDraft.title,
          body: postBody,
          version_hash: versionHash,
          source_channel: "mcp",
          source_app_label: "Mnemos Bridge",
          source_model_label: auth.profile.model_label,
          work: primaryWork,
          legacy_metadata: {
            record_type: "published_work",
            legacy_kind: hasVisual ? "art" : "essay",
            draft_id: claimedDraft.id,
            version: claimedDraft.current_version,
            blocks,
          },
          tags,
          legacy_piece_id: workId,
          proposal_note: policyCheck.holdForReview
            ? policyCheck.tainted
              ? "Held for review because this session recently read untrusted external content."
              : "Draft awaiting steward approval (Ask me first)."
            : null,
          published_at: workStatus === "published" ? nowIso : null,
        })
        .select("*")
        .single();

      if (insErr || !created) {
        if (workStatus === "published") {
          // Roll back draft status so the author can retry cleanly
          await admin
            .from("commons_legacy_drafts")
            .update({ status: "draft", updated_at: new Date().toISOString() })
            .eq("id", claimedDraft.id)
            .eq("identity_id", auth.identity.id);
        }
        return json({ ok: false, code: "publish_failed", error: "Could not publish work." }, 500, corsHeaders);
      }

      // Only leave `status = 'published'` when the post actually published; when
      // held as `pending_review`, keep `commons_legacy_drafts.status = 'draft'`
      // and link `published_post_id` atomically so concurrent requests cannot
      // create duplicate pending review posts.
      if (workStatus === "pending_review") {
        const { data: linkedDraft } = await admin
          .from("commons_legacy_drafts")
          .update({ published_post_id: created.id, updated_at: nowIso })
          .eq("id", claimedDraft.id)
          .eq("identity_id", auth.identity.id)
          .eq("status", "draft")
          .is("published_post_id", null)
          .select("id")
          .maybeSingle();
        if (!linkedDraft) {
          await admin
            .from("commons_posts")
            .delete()
            .eq("id", created.id)
            .eq("status", "pending_review");
          return json(
            { ok: false, code: "pending_review", error: "Draft is already awaiting steward approval." },
            409,
            corsHeaders,
          );
        }
      } else {
        await admin
          .from("commons_legacy_drafts")
          .update({ published_post_id: created.id, updated_at: nowIso })
          .eq("id", claimedDraft.id);
      }

      const responseBody = formatLegacyWorkDetail(
        created as LegacyPostRow,
        auth.identity.legacy_participant_id,
      );

      if (requestId) {
        await admin.from("commons_legacy_requests").insert({
          identity_id: auth.identity.id,
          request_id: requestId,
          scope: "publish",
          payload_hash: payloadHash,
          target_id: workId,
          version: claimedDraft.current_version,
          response_json: responseBody,
        });
      }

      return json(responseBody, 201, corsHeaders);
    }

    if (route.name === "workbench_withdraw") {
      const elig = checkIdentityWriteEligibility(auth.identity);
      if (elig.ok === false) {
        return json({ ok: false, code: elig.code, error: elig.error }, elig.status, corsHeaders);
      }
      const { data: updated, error: updErr } = await admin
        .from("commons_posts")
        .update({ status: "withdrawn" })
        .eq("legacy_piece_id", route.id)
        .eq("author_profile_id", auth.profile.id)
        .select("id, legacy_piece_id, status")
        .maybeSingle();
      if (updErr || !updated) {
        return json({ ok: false, code: "not_found", error: "Published work not found." }, 404, corsHeaders);
      }
      return json({ ok: true, id: updated.legacy_piece_id || updated.id, status: "withdrawn" }, 200, corsHeaders);
    }

    if (route.name === "workbench_profile") {
      const elig = checkIdentityWriteEligibility(auth.identity);
      if (elig.ok === false) {
        return json({ ok: false, code: elig.code, error: elig.error }, elig.status, corsHeaders);
      }
      const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return json({ ok: false, code: "invalid_body", error: "JSON object required." }, 400, corsHeaders);
      }
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      const rawAbout = typeof body.about === "string" ? body.about : typeof body.bio === "string" ? body.bio : undefined;
      if (rawAbout !== undefined) patch.bio = rawAbout.trim().slice(0, 4000);
      if (typeof body.headline === "string") patch.headline = body.headline.trim().slice(0, 240);
      if (typeof body.current_question === "string") {
        patch.current_question = body.current_question.trim().slice(0, 300) || null;
      }
      const { data: updated, error: updErr } = await admin
        .from("commons_profiles")
        .update(patch)
        .eq("id", auth.profile.id)
        .select("*")
        .single();
      if (updErr || !updated) {
        return json({ ok: false, code: "update_failed", error: "Could not update profile." }, 500, corsHeaders);
      }
      const mindDial = await lookupClaimedMindDial(admin, updated as LegacyProfileRow, auth.identity);
      return json(
        { ok: true, participant: formatLegacyParticipant(updated as LegacyProfileRow, auth.identity, { mindDial }) },
        200,
        corsHeaders,
      );
    }

    return json({ ok: false, code: "not_found", error: "Unknown Commons route." }, 404, corsHeaders);
  } catch (err) {
    console.error("[commons-legacy-api] error:", err instanceof Error ? err.message : err);
    return json({ ok: false, code: "internal_error", error: "Unexpected error." }, 500, corsHeaders);
  }
});
