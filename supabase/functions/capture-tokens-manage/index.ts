/**
 * capture-tokens-manage (Wave 2 — Team H)
 *
 * Authenticated CRUD surface for Apple Shortcuts / Lock-Screen Quick Capture tokens
 * (`public.personal_capture_tokens`) and recent captures (`public.quick_capture_items`).
 *
 * Actions:
 * - `list`: lists user's tokens (strictly omitting `token_hash`).
 * - `create`: mints `pc_cap_<32 random base64url bytes>`, stores SHA-256 hash only,
 *   returns raw token ONCE.
 * - `revoke`: 1-click instant revocation (`revoked_at = now()`).
 * - `list_recent_captures`: lists recent quick-capture items for this user.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { NON_SUBSTRATE_AGENT_IDS } from "../_shared/agent-scope.ts";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { assertUuid, ExternalVaultError, safeLabel } from "../_shared/external-vault/cipher.ts";
import {
  generateCaptureToken,
  normalizeCaptureScopes,
} from "../_shared/quick-capture/tokens.ts";

const MAX_ACTIVE_TOKENS_PER_USER = 20;

const SAFE_TOKEN_COLUMNS =
  "id,user_id,agent_id,label,token_prefix,scopes,allow_quick_ask,usage_count,last_used_at,expires_at,revoked_at,created_at";

function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...getCorsHeaders(req),
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  });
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

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const quickCaptureUrl = `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/quick-capture`;

    if (action === "list") {
      const { data, error } = await admin
        .from("personal_capture_tokens")
        .select(SAFE_TOKEN_COLUMNS)
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(50);

      if (error) {
        return json(req, { ok: false, error: "Could not load capture tokens" }, 503);
      }

      return json(req, {
        ok: true,
        tokens: data ?? [],
        quick_capture_url: quickCaptureUrl,
      });
    }

    if (action === "create") {
      const { data: activeTokens, error: countErr } = await admin
        .from("personal_capture_tokens")
        .select("id")
        .eq("user_id", userId)
        .is("revoked_at", null)
        .limit(MAX_ACTIVE_TOKENS_PER_USER);

      if (countErr) {
        return json(req, { ok: false, error: "Could not verify capture token limit" }, 503);
      }
      if ((activeTokens?.length ?? 0) >= MAX_ACTIVE_TOKENS_PER_USER) {
        return json(
          req,
          {
            ok: false,
            error: `You can have at most ${MAX_ACTIVE_TOKENS_PER_USER} active capture keys. Revoke an unused key first.`,
          },
          400,
        );
      }

      const rawAgentId = typeof body?.agent_id === "string" && body.agent_id.trim()
        ? body.agent_id.trim().slice(0, 120)
        : "luca";

      if (NON_SUBSTRATE_AGENT_IDS.has(rawAgentId.toLowerCase())) {
        return json(req, { ok: false, error: "Sidecar agents cannot be targeted by capture keys." }, 400);
      }

      if (rawAgentId !== "luca") {
        const { data: agentRow } = await admin
          .from("agent_configs")
          .select("id")
          .eq("user_id", userId)
          .eq("id", rawAgentId)
          .eq("pending", false)
          .maybeSingle();
        if (!agentRow) {
          return json(req, { ok: false, error: "Unknown companion for capture key." }, 400);
        }
      }

      const label = safeLabel(body?.label, "iPhone Action Button");
      const allowQuickAsk = body?.allow_quick_ask === true;
      const scopes = normalizeCaptureScopes(body?.scopes, allowQuickAsk);

      let expiresAt: string | null = null;
      if (body?.expires_in_days !== undefined && body?.expires_in_days !== null && body?.expires_in_days !== "") {
        const days = Number(body.expires_in_days);
        if (!Number.isFinite(days) || days < 1 || days > 365) {
          return json(req, { ok: false, error: "expires_in_days must be between 1 and 365." }, 400);
        }
        expiresAt = new Date(Date.now() + Math.round(days) * 24 * 60 * 60 * 1000).toISOString();
      }

      const minted = await generateCaptureToken();

      const { data: created, error: insertErr } = await admin
        .from("personal_capture_tokens")
        .insert({
          user_id: userId,
          agent_id: rawAgentId,
          label,
          token_prefix: minted.tokenPrefix,
          token_hash: minted.tokenHash,
          scopes,
          allow_quick_ask: allowQuickAsk,
          expires_at: expiresAt,
        })
        .select(SAFE_TOKEN_COLUMNS)
        .single();

      if (insertErr || !created) {
        console.error("[capture-tokens-manage] create failed:", insertErr);
        return json(req, { ok: false, error: "Could not create capture key." }, 503);
      }

      return json(req, {
        ok: true,
        token: minted.rawToken,
        record: created,
        quick_capture_url: quickCaptureUrl,
      });
    }

    if (action === "revoke") {
      const rawId = typeof body?.token_id === "string" ? body.token_id.trim() : "";
      if (!rawId) {
        return json(req, { ok: false, error: "token_id is required" }, 400);
      }
      const tokenId = assertUuid(rawId);
      const nowIso = new Date().toISOString();

      const { data: revoked, error: revErr } = await admin
        .from("personal_capture_tokens")
        .update({ revoked_at: nowIso })
        .eq("id", tokenId)
        .eq("user_id", userId)
        .is("revoked_at", null)
        .select(SAFE_TOKEN_COLUMNS)
        .maybeSingle();

      if (revErr) {
        return json(req, { ok: false, error: "Could not revoke capture key." }, 503);
      }
      if (!revoked) {
        return json(req, { ok: false, error: "Active capture key not found." }, 404);
      }

      return json(req, {
        ok: true,
        revoked: true,
        record: revoked,
      });
    }

    if (action === "list_recent_captures") {
      const rawLimit = typeof body?.limit === "number" && Number.isFinite(body.limit) ? body.limit : 20;
      const limit = Math.max(1, Math.min(50, Math.round(rawLimit)));

      const { data, error } = await admin
        .from("quick_capture_items")
        .select(
          "id,user_id,agent_id,token_id,mode,text_body,source_url,tags,attachment_id,sensory_memory_id,engram_id,local_sync_status,reply_text,created_at",
        )
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(limit);

      if (error) {
        return json(req, { ok: false, error: "Could not load recent captures." }, 503);
      }

      return json(req, {
        ok: true,
        items: data ?? [],
      });
    }

    return json(req, { ok: false, error: `Unknown action: ${action}` }, 400);
  } catch (err) {
    if (err instanceof ExternalVaultError) {
      return json(req, { ok: false, error: err.message, code: err.code }, err.status);
    }
    console.error("[capture-tokens-manage] unexpected error:", err);
    return json(req, { ok: false, error: "Internal server error" }, 500);
  }
});
