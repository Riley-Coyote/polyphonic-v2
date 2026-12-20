/**
 * messaging-bridge-manage (Wave 2 — Team E)
 *
 * Authenticated owner management API for Everyday Messaging Bridges
 * (Telegram, Discord, Slack, WhatsApp).
 *
 * Actions:
 * - `list_links`: lists the owner's channel links, active pending pair-code metadata
 *   (never `code_hash`), assignable minds, and platform server readiness.
 * - `generate_pair_code`: creates a SHA-256 hashed 15-min single-use pairing code
 *   and returns the raw `XXXXX-XXXXX` code ONCE.
 * - `update_link`: updates assigned mind, `dm_only`, `allow_group_mentions`,
 *   `proactive_delivery_enabled`, `quiet_hours_respected`, and optional encrypted
 *   per-link bot secret stored in `private.messaging_channel_credentials`.
 * - `pause_link`: pauses an active channel link.
 * - `resume_link`: resumes a paused channel link.
 * - `revoke_link`: revokes a link and wipes any encrypted channel credentials.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { assertUuid, ExternalVaultError } from "../_shared/external-vault/cipher.ts";
import {
  createMessagingCredentialCipher,
  deleteChannelCredential,
  generatePairCode,
  hashPairCode,
  isValidMessagingPlatform,
  MESSAGING_PLATFORMS,
  PAIR_CODE_TTL_MS,
  saveChannelCredential,
  type MessagingBridgeDbClient,
  type MessagingPlatform,
} from "../_shared/messaging-bridge/index.ts";

const SIDECAR_IDS = new Set(["observer", "guardian"]);
const AGENT_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;

function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...getCorsHeaders(req),
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

function platformReadiness(supabaseUrl: string): Record<
  MessagingPlatform,
  { configured: boolean; webhook_url: string; bot_handle: string | null }
> {
  const base = supabaseUrl.replace(/\/+$/, "");
  const telegramConfigured = Boolean(
    (Deno.env.get("TELEGRAM_WEBHOOK_SECRET") ?? "").trim() &&
      (Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "").trim(),
  );
  const discordConfigured = Boolean((Deno.env.get("DISCORD_PUBLIC_KEY") ?? "").trim());
  const slackConfigured = Boolean((Deno.env.get("SLACK_SIGNING_SECRET") ?? "").trim());
  const whatsappConfigured = Boolean(
    (Deno.env.get("WHATSAPP_APP_SECRET") ?? "").trim() &&
      (Deno.env.get("WHATSAPP_VERIFY_TOKEN") ?? "").trim(),
  );

  const tgUser = (Deno.env.get("TELEGRAM_BOT_USERNAME") ?? "").trim();
  const discordApp = (Deno.env.get("DISCORD_BOT_HANDLE") ?? "").trim();
  const slackHandle = (Deno.env.get("SLACK_BOT_HANDLE") ?? "").trim();
  const waDisplay = (Deno.env.get("WHATSAPP_DISPLAY_NUMBER") ?? "").trim();

  return {
    telegram: {
      configured: telegramConfigured,
      webhook_url: `${base}/functions/v1/bridge-telegram`,
      bot_handle: tgUser ? (tgUser.startsWith("@") ? tgUser : `@${tgUser}`) : null,
    },
    discord: {
      configured: discordConfigured,
      webhook_url: `${base}/functions/v1/bridge-discord`,
      bot_handle: discordApp || null,
    },
    slack: {
      configured: slackConfigured,
      webhook_url: `${base}/functions/v1/bridge-slack`,
      bot_handle: slackHandle || null,
    },
    whatsapp: {
      configured: whatsappConfigured,
      webhook_url: `${base}/functions/v1/bridge-whatsapp`,
      bot_handle: waDisplay || null,
    },
  };
}

async function verifyOwnedAgent(
  admin: MessagingBridgeDbClient,
  userId: string,
  rawAgentId: unknown,
): Promise<{ ok: true; agentId: string } | { ok: false; error: string }> {
  const agentId = typeof rawAgentId === "string" && rawAgentId.trim() ? rawAgentId.trim() : "luca";
  if (!AGENT_ID_RE.test(agentId) || SIDECAR_IDS.has(agentId.toLowerCase())) {
    return { ok: false, error: "Invalid companion selection" };
  }
  if (agentId === "luca" || agentId === "anima") {
    return { ok: true, agentId };
  }
  const { data, error } = await admin
    .from("agent_configs")
    .select("id")
    .eq("user_id", userId)
    .eq("id", agentId)
    .eq("pending", false)
    .maybeSingle();
  if (error || !data) {
    return { ok: false, error: "Companion not found" };
  }
  return { ok: true, agentId };
}

Deno.serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;

  try {
    if (req.method !== "POST") {
      return json(req, { ok: false, error: "Method not allowed" }, 405);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return json(req, { ok: false, error: "Server configuration incomplete" }, 500);
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) {
      return json(req, { ok: false, error: "Sign in required" }, 401);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: authErr } = await userClient.auth.getUser();
    if (authErr || !userData.user || userData.user.is_anonymous === true) {
      return json(req, { ok: false, error: "Sign in required" }, 401);
    }

    const userId = userData.user.id;
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const action = typeof body?.action === "string" ? body.action.trim() : "";

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const admin = adminClient as unknown as MessagingBridgeDbClient;

    if (action === "list_links") {
      const includeRevoked = body?.include_revoked === true;
      let linksQuery = admin
        .from("messaging_channel_links")
        .select(
          "id, user_id, agent_id, platform, external_account_id, external_workspace_id, external_channel_id, external_username, status, dm_only, allow_group_mentions, proactive_delivery_enabled, quiet_hours_respected, created_at, updated_at",
        )
        .eq("user_id", userId);
      if (!includeRevoked) {
        linksQuery = linksQuery.neq("status", "revoked");
      }

      const nowIso = new Date().toISOString();
      const [linksRes, codesRes, agentsRes] = await Promise.all([
        linksQuery.order("updated_at", { ascending: false }).limit(50),
        admin
          .from("messaging_pair_codes")
          .select("agent_id, platform, expires_at, created_at")
          .eq("user_id", userId)
          .is("consumed_at", null)
          .gt("expires_at", nowIso)
          .order("created_at", { ascending: false })
          .limit(20),
        admin
          .from("agent_configs")
          .select("id, name, role, is_system")
          .eq("user_id", userId)
          .eq("pending", false)
          .order("is_system", { ascending: false })
          .limit(30),
      ]);

      if (linksRes.error) {
        return json(req, { ok: false, error: "Could not load messaging links" }, 500);
      }

      const rawAgents = Array.isArray(agentsRes.data)
        ? (agentsRes.data as Array<{ id: string; name?: string; role?: string; is_system?: boolean }>)
        : [];
      const mindsMap = new Map<string, { id: string; name: string; role: string }>();
      mindsMap.set("luca", { id: "luca", name: "Luca", role: "Primary companion" });
      for (const ag of rawAgents) {
        if (!ag?.id || SIDECAR_IDS.has(ag.id.toLowerCase())) continue;
        mindsMap.set(ag.id, {
          id: ag.id,
          name: (ag.name ?? "").trim() || (ag.id === "luca" ? "Luca" : ag.id),
          role: (ag.role ?? "").trim(),
        });
      }

      return json(req, {
        ok: true,
        links: Array.isArray(linksRes.data) ? linksRes.data : [],
        pending_codes: Array.isArray(codesRes.data) ? codesRes.data : [],
        minds: [...mindsMap.values()],
        platforms: platformReadiness(supabaseUrl),
      });
    }

    if (action === "generate_pair_code") {
      const platform = typeof body?.platform === "string" ? body.platform.trim().toLowerCase() : "";
      if (!isValidMessagingPlatform(platform)) {
        return json(
          req,
          { ok: false, error: `Platform must be one of: ${MESSAGING_PLATFORMS.join(", ")}` },
          400,
        );
      }

      const agentCheck = await verifyOwnedAgent(admin, userId, body?.agent_id);
      if (!agentCheck.ok) {
        return json(req, { ok: false, error: agentCheck.error }, 400);
      }

      // Prune expired codes and cap active unconsumed codes per (user, platform)
      const nowIso = new Date().toISOString();
      const pruneQuery = admin
        .from("messaging_pair_codes")
        .delete()
        .eq("user_id", userId)
        .eq("platform", platform);
      if (typeof pruneQuery.lt === "function") {
        await pruneQuery.lt("expires_at", nowIso);
      }

      const { count: activeCodeCount } = await admin
        .from("messaging_pair_codes")
        .select("platform", { count: "exact", head: true })
        .eq("user_id", userId)
        .eq("platform", platform)
        .is("consumed_at", null)
        .gt("expires_at", nowIso);

      if (typeof activeCodeCount === "number" && activeCodeCount >= 10) {
        return json(
          req,
          { ok: false, error: "Too many active pairing codes for this platform. Wait a few minutes and try again." },
          429,
        );
      }

      const rawCode = generatePairCode();
      const codeHash = await hashPairCode(rawCode);
      const expiresAt = new Date(Date.now() + PAIR_CODE_TTL_MS).toISOString();

      const { error: insertErr } = await admin.from("messaging_pair_codes").insert({
        code_hash: codeHash,
        user_id: userId,
        agent_id: agentCheck.agentId,
        platform,
        expires_at: expiresAt,
      });

      if (insertErr) {
        console.error("[messaging-bridge-manage] pair code insert failed:", insertErr);
        return json(req, { ok: false, error: "Could not generate pairing code" }, 500);
      }

      return json(req, {
        ok: true,
        platform,
        agent_id: agentCheck.agentId,
        pair_code: rawCode,
        expires_at: expiresAt,
        ttl_seconds: Math.floor(PAIR_CODE_TTL_MS / 1000),
      });
    }

    if (action === "update_link") {
      const linkId = assertUuid(body?.link_id);
      const { data: existing, error: fetchErr } = await admin
        .from("messaging_channel_links")
        .select("*")
        .eq("id", linkId)
        .eq("user_id", userId)
        .maybeSingle();

      if (fetchErr || !existing) {
        return json(req, { ok: false, error: "Channel link not found" }, 404);
      }
      const current = existing as Record<string, unknown>;
      if (current.status === "revoked") {
        return json(req, { ok: false, error: "Cannot edit a revoked channel link" }, 409);
      }

      const patch: Record<string, unknown> = {};
      if (body?.agent_id !== undefined) {
        const agentCheck = await verifyOwnedAgent(admin, userId, body.agent_id);
        if (!agentCheck.ok) {
          return json(req, { ok: false, error: agentCheck.error }, 400);
        }
        patch.agent_id = agentCheck.agentId;
      }

      const nextDmOnly = typeof body?.dm_only === "boolean"
        ? body.dm_only
        : Boolean(current.dm_only);
      let nextAllowGroups = typeof body?.allow_group_mentions === "boolean"
        ? body.allow_group_mentions
        : Boolean(current.allow_group_mentions);

      if (typeof body?.dm_only === "boolean") {
        patch.dm_only = nextDmOnly;
        // Safety invariant: enabling dm_only always disables group mentions
        if (nextDmOnly) {
          nextAllowGroups = false;
          patch.allow_group_mentions = false;
        }
      }
      if (typeof body?.allow_group_mentions === "boolean") {
        patch.allow_group_mentions =
          current.platform === "whatsapp" || nextDmOnly ? false : nextAllowGroups;
      }
      if (current.platform === "whatsapp") {
        patch.allow_group_mentions = false;
      }
      if (typeof body?.proactive_delivery_enabled === "boolean") {
        patch.proactive_delivery_enabled = body.proactive_delivery_enabled;
      }
      if (typeof body?.quiet_hours_respected === "boolean") {
        patch.quiet_hours_respected = body.quiet_hours_respected;
      }

      // Validate optional per-link bot secret and vault key BEFORE mutating link metadata
      const rawBotToken = typeof body?.bot_token === "string" ? body.bot_token.trim() : "";
      if (rawBotToken.length > 4096) {
        return json(req, { ok: false, error: "Bot token exceeds maximum length" }, 400);
      }
      const cipher = rawBotToken.length > 0 ? await createMessagingCredentialCipher() : null;
      if (rawBotToken.length > 0 && !cipher) {
        return json(
          req,
          { ok: false, error: "External vault encryption key is not configured on the server" },
          503,
        );
      }

      let updatedRow = existing;
      if (Object.keys(patch).length > 0) {
        const { data: updated, error: updateErr } = await admin
          .from("messaging_channel_links")
          .update(patch)
          .eq("id", linkId)
          .eq("user_id", userId)
          .select(
            "id, user_id, agent_id, platform, external_account_id, external_workspace_id, external_channel_id, external_username, status, dm_only, allow_group_mentions, proactive_delivery_enabled, quiet_hours_respected, created_at, updated_at",
          )
          .single();
        if (updateErr || !updated) {
          return json(req, { ok: false, error: "Could not update channel link" }, 500);
        }
        updatedRow = updated;

        // Enforce strict single-agent continuity: detach old thread bindings when switching minds
        if (typeof patch.agent_id === "string" && patch.agent_id !== current.agent_id) {
          await admin.from("messaging_thread_bindings").delete().eq("link_id", linkId);
        }
      }

      // Optional encrypted per-link bot/access token stored strictly in private.messaging_channel_credentials
      if (rawBotToken.length > 0 && cipher) {
        await saveChannelCredential(
          admin,
          userId,
          linkId,
          { bot_token: rawBotToken, updated_by: userId },
          cipher,
        );
      }

      return json(req, { ok: true, link: updatedRow });
    }

    if (action === "pause_link" || action === "resume_link") {
      const linkId = assertUuid(body?.link_id);
      const nextStatus = action === "pause_link" ? "paused" : "active";
      const { data: existing } = await admin
        .from("messaging_channel_links")
        .select("id, status")
        .eq("id", linkId)
        .eq("user_id", userId)
        .maybeSingle();

      if (!existing) {
        return json(req, { ok: false, error: "Channel link not found" }, 404);
      }
      if ((existing as { status?: string }).status === "revoked") {
        return json(req, { ok: false, error: "Revoked channels must be paired again" }, 409);
      }

      const { data: updated, error: updateErr } = await admin
        .from("messaging_channel_links")
        .update({ status: nextStatus })
        .eq("id", linkId)
        .eq("user_id", userId)
        .select(
          "id, user_id, agent_id, platform, external_account_id, external_workspace_id, external_channel_id, external_username, status, dm_only, allow_group_mentions, proactive_delivery_enabled, quiet_hours_respected, created_at, updated_at",
        )
        .single();

      if (updateErr || !updated) {
        return json(req, { ok: false, error: "Could not update channel status" }, 500);
      }
      return json(req, { ok: true, link: updated });
    }

    if (action === "revoke_link") {
      const linkId = assertUuid(body?.link_id);
      const { data: updated, error: updateErr } = await admin
        .from("messaging_channel_links")
        .update({
          status: "revoked",
          proactive_delivery_enabled: false,
          allow_group_mentions: false,
          dm_only: true,
        })
        .eq("id", linkId)
        .eq("user_id", userId)
        .select("id, status, platform")
        .maybeSingle();

      if (updateErr || !updated) {
        return json(req, { ok: false, error: "Channel link not found" }, 404);
      }

      await Promise.all([
        deleteChannelCredential(admin, userId, linkId).catch((err) => {
          console.warn("[messaging-bridge-manage] credential cleanup warning:", err);
        }),
        admin
          .from("messaging_thread_bindings")
          .delete()
          .eq("link_id", linkId),
      ]);

      return json(req, { ok: true, link: updated });
    }

    return json(req, { ok: false, error: `Unknown action: ${action || "(missing)"}` }, 400);
  } catch (err) {
    if (err instanceof ExternalVaultError) {
      return json(req, { ok: false, error: err.message, code: err.code }, err.status);
    }
    console.error("[messaging-bridge-manage] unexpected error:", err);
    return json(req, { ok: false, error: "Internal server error" }, 500);
  }
});
