/**
 * ext-connections-manage (Wave 0)
 *
 * Authenticated CRUD surface for user-owned external integrations stored in
 * `public.external_connections` + `private.external_credentials`.
 *
 * Actions:
 * - `list`: lists user's active connections (metadata only, zero secrets) + provider OAuth readiness.
 * - `status`: reads single connection metadata by `connection_id`.
 * - `save_token`: encrypts & stores an API key / personal access token / Ghost admin key.
 * - `disconnect`: atomically clears encrypted secret, bumps version, and marks disabled.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import {
  assertUuid,
  ExternalVaultCipher,
  ExternalVaultError,
  isObject,
  resolveVaultKeyFromEnv,
  safeLabel,
} from "../_shared/external-vault/cipher.ts";
import {
  isProviderOAuthConfigured,
  listExternalOAuthProviders,
} from "../_shared/external-vault/oauth-engine.ts";
import {
  ExternalVaultStore,
  type ExternalVaultDatabase,
} from "../_shared/external-vault/store.ts";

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

    if (action === "list") {
      const { data, error } = await admin
        .from("external_connections")
        .select(
          "id,user_id,provider,label,account_id,account_handle,workspace_id,status,granted_scopes,metadata,expires_at,last_synced_at,last_error,created_at,updated_at",
        )
        .eq("user_id", userId)
        .neq("status", "disabled")
        .order("created_at", { ascending: true });

      if (error) {
        return json(req, { error: "Could not load external connections" }, 503);
      }

      const providerAvailability = Object.fromEntries(
        listExternalOAuthProviders().map((p) => [p.id, isProviderOAuthConfigured(p)]),
      );

      return json(req, {
        ok: true,
        connections: data ?? [],
        oauth_configured: providerAvailability,
      });
    }

    if (action === "status") {
      const rawId = typeof body?.connection_id === "string" ? body.connection_id.trim() : "";
      if (!rawId) return json(req, { error: "connection_id is required" }, 400);
      const connectionId = assertUuid(rawId);
      const { data, error } = await admin
        .from("external_connections")
        .select(
          "id,user_id,provider,label,account_id,account_handle,workspace_id,status,granted_scopes,metadata,expires_at,last_synced_at,last_error,created_at,updated_at",
        )
        .eq("id", connectionId)
        .eq("user_id", userId)
        .maybeSingle();

      if (error) return json(req, { error: "Could not load connection" }, 503);
      if (!data) return json(req, { error: "Connection not found" }, 404);
      return json(req, { ok: true, connection: data });
    }

    const cipher = await ExternalVaultCipher.create(resolveVaultKeyFromEnv());
    const store = new ExternalVaultStore(admin as unknown as ExternalVaultDatabase, cipher);

    if (action === "save_token") {
      const provider = typeof body?.provider === "string" ? body.provider.trim().toLowerCase() : "";
      const secret = body?.secret;
      const validSecret =
        (typeof secret === "string" && secret.trim().length > 0) ||
        (isObject(secret) && Object.keys(secret).length > 0);
      if (!provider || !validSecret) {
        return json(req, { error: "provider and non-empty secret are required" }, 400);
      }
      const existingId = typeof body?.connection_id === "string" ? body.connection_id.trim() : null;
      let connectionId = existingId ? assertUuid(existingId) : crypto.randomUUID();
      let version = 0;
      if (existingId) {
        const existing = await store.read(userId, connectionId);
        if (existing) {
          connectionId = existing.connection.id;
          version = existing.version;
        }
      }
      const saved = await store.save(
        userId,
        connectionId,
        {
          provider,
          label: safeLabel(body?.label, provider),
          account_handle: typeof body?.account_handle === "string" ? body.account_handle.slice(0, 120) : null,
          workspace_id: typeof body?.workspace_id === "string" ? body.workspace_id.slice(0, 120) : null,
          status: "connected",
          granted_scopes: Array.isArray(body?.granted_scopes)
            ? body.granted_scopes.filter((s): s is string => typeof s === "string").slice(0, 30)
            : [],
          metadata: body?.metadata && typeof body.metadata === "object" && !Array.isArray(body.metadata)
            ? (body.metadata as Record<string, unknown>)
            : {},
        },
        typeof secret === "string" ? { token: secret } : secret,
        version,
      );
      return json(req, { ok: true, connection: saved.connection });
    }

    if (action === "disconnect") {
      const connectionId = typeof body?.connection_id === "string" ? body.connection_id.trim() : "";
      if (!connectionId) return json(req, { error: "connection_id is required" }, 400);
      await store.disconnect(userId, connectionId);
      return json(req, { ok: true, disconnected: true, connection_id: connectionId });
    }

    return json(req, { error: `Unknown action: ${action}` }, 400);
  } catch (err) {
    if (err instanceof ExternalVaultError) {
      return json(req, { error: err.message, code: err.code }, err.status);
    }
    console.error("[ext-connections-manage] unexpected error:", err);
    return json(req, { error: "Internal server error" }, 500);
  }
});
