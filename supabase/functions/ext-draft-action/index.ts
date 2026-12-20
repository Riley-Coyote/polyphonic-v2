/**
 * ext-draft-action (Wave 0)
 *
 * Authenticated endpoint backing the Universal Draft-First Outbox (`public.external_drafts`).
 *
 * Actions:
 * - `list`: lists user's drafts (optional `status`, `provider`, `thread_id`, `limit`).
 * - `edit`: updates a `pending` draft's title, summary, or payload and recomputes SHA-256 `version_hash`.
 * - `approve_execute`: requires `draft_id` + `version_hash`, re-verifies SHA-256 `version_hash`
 *   server-side right before dispatching to the registered per-team DraftExecutor.
 * - `dismiss`: marks a `pending` draft as `dismissed`.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { assertUuid, ExternalVaultError } from "../_shared/external-vault/cipher.ts";
import {
  approveAndExecuteExternalDraft,
  dismissExternalDraft,
  editExternalDraft,
  type DraftDbClient,
} from "../_shared/external-vault/drafts.ts";
import { getRegisteredDraftExecutor } from "../_shared/tools/registry.ts";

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

Deno.serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;

  try {
    if (req.method !== "POST") {
      return json(req, { error: "Method not allowed" }, 405);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return json(req, { error: "Server configuration incomplete" }, 500);
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) {
      return json(req, { error: "Sign in required" }, 401);
    }
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: authErr } = await userClient.auth.getUser();
    if (authErr || !userData.user || userData.user.is_anonymous === true) {
      return json(req, { error: "Sign in required" }, 401);
    }
    const userId = userData.user.id;

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const action = typeof body?.action === "string" ? body.action.trim() : "";

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const draftDb = admin as unknown as DraftDbClient;

    if (action === "list") {
      let query = admin
        .from("external_drafts")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false });

      if (typeof body?.status === "string" && body.status.trim()) {
        query = query.eq("status", body.status.trim());
      }
      if (typeof body?.provider === "string" && body.provider.trim()) {
        query = query.eq("provider", body.provider.trim().toLowerCase());
      }
      if (typeof body?.thread_id === "string" && body.thread_id.trim()) {
        query = query.eq("thread_id", assertUuid(body.thread_id.trim()));
      }

      const rawLimit = typeof body?.limit === "number" && Number.isFinite(body.limit) ? body.limit : 40;
      const limit = Math.max(1, Math.min(100, Math.round(rawLimit)));
      const { data, error } = await query.limit(limit);
      if (error) return json(req, { error: "Could not load drafts" }, 503);
      return json(req, { ok: true, drafts: data ?? [] });
    }

    const rawDraftId = typeof body?.draft_id === "string" ? body.draft_id.trim() : "";
    if (!rawDraftId) {
      return json(req, { error: "draft_id is required" }, 400);
    }
    const draftId = assertUuid(rawDraftId);

    if (action === "edit") {
      const payload = body?.payload && typeof body.payload === "object" && !Array.isArray(body.payload)
        ? (body.payload as Record<string, unknown>)
        : undefined;
      const updated = await editExternalDraft(draftDb, userId, draftId, {
        title: typeof body?.title === "string" ? body.title : undefined,
        summary: body?.summary === null || typeof body?.summary === "string"
          ? (body.summary as string | null)
          : undefined,
        payload,
        expectedVersionHash: typeof body?.version_hash === "string" && body.version_hash.trim()
          ? body.version_hash.trim()
          : undefined,
      });
      return json(req, { ok: true, draft: updated });
    }

    if (action === "approve_execute") {
      const versionHash = typeof body?.version_hash === "string" ? body.version_hash.trim() : "";
      if (!versionHash) {
        return json(req, { error: "version_hash is required to approve and execute a draft" }, 400);
      }
      const executed = await approveAndExecuteExternalDraft(draftDb, {
        userId,
        draftId,
        expectedVersionHash: versionHash,
        resolveExecutor: getRegisteredDraftExecutor,
      });
      return json(req, { ok: executed.status === "executed", draft: executed });
    }

    if (action === "dismiss") {
      const dismissed = await dismissExternalDraft(draftDb, userId, draftId);
      return json(req, { ok: true, draft: dismissed });
    }

    return json(req, { error: `Unknown action: ${action}` }, 400);
  } catch (err) {
    if (err instanceof ExternalVaultError) {
      return json(req, { error: err.message, code: err.code }, err.status);
    }
    console.error("[ext-draft-action] unexpected error:", err);
    return json(req, { error: "Internal server error" }, 500);
  }
});
