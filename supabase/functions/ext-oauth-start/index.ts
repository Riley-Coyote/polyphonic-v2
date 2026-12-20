/**
 * ext-oauth-start (Wave 0)
 *
 * - POST (authenticated Supabase JWT): mints a browser-bound PKCE OAuth state +
 *   single-use ticket and returns `{ ok, provider, connection_id, ticket, bind_url, expires_at }`.
 * - GET ?ticket=... (browser navigation): binds the `__Host-polyphonic-ext-oauth`
 *   HttpOnly Secure cookie and 303-redirects to the external provider's authorize URL.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import {
  ExternalVaultCipher,
  ExternalVaultError,
  resolveVaultKeyFromEnv,
} from "../_shared/external-vault/cipher.ts";
import {
  bindExternalOAuthRedirect,
  startExternalOAuth,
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
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

Deno.serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return json(req, { error: "Server configuration incomplete" }, 500);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const cipher = await ExternalVaultCipher.create(resolveVaultKeyFromEnv());
    const store = new ExternalVaultStore(admin as unknown as ExternalVaultDatabase, cipher);

    if (req.method === "GET") {
      const url = new URL(req.url);
      const ticket = (url.searchParams.get("ticket") ?? "").trim();
      if (!ticket) {
        return json(req, { error: "Missing OAuth ticket" }, 400);
      }
      return await bindExternalOAuthRedirect({ store, ticket });
    }

    if (req.method !== "POST") {
      return json(req, { error: "Method not allowed" }, 405);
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

    const body = (await req.json().catch(() => null)) as {
      provider?: string;
      label?: string;
      scopes?: string[];
      return_origin?: string;
      connection_id?: string;
    } | null;

    const provider = typeof body?.provider === "string" ? body.provider.trim() : "";
    if (!provider) {
      return json(req, { error: "provider is required" }, 400);
    }

    const baseFnUrl = `${supabaseUrl.replace(/\/+$/, "")}/functions/v1`;
    const started = await startExternalOAuth({
      store,
      userId: userData.user.id,
      providerId: provider,
      callbackUrl: `${baseFnUrl}/ext-oauth-callback`,
      bindBaseUrl: `${baseFnUrl}/ext-oauth-start`,
      returnOrigin: body?.return_origin ?? req.headers.get("Origin"),
      label: body?.label ?? null,
      scopes: Array.isArray(body?.scopes)
        ? body.scopes.filter((s): s is string => typeof s === "string")
        : undefined,
      connectionId: typeof body?.connection_id === "string" ? body.connection_id : null,
    });

    return json(req, {
      ok: true,
      provider: started.provider,
      connection_id: started.connectionId,
      ticket: started.ticket,
      bind_url: started.bindUrl,
      expires_at: started.expiresAt,
    });
  } catch (err) {
    if (err instanceof ExternalVaultError) {
      return json(req, { error: err.message, code: err.code }, err.status);
    }
    console.error("[ext-oauth-start] unexpected error:", err);
    return json(req, { error: "Could not start external OAuth flow" }, 500);
  }
});
