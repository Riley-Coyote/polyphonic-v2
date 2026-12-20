/**
 * ext-oauth-callback (Wave 0)
 *
 * Public GET callback registered with external OAuth providers.
 * Verifies the `__Host-polyphonic-ext-oauth` browser-binding cookie + single-use
 * state atomically via `consumeOAuthState`, exchanges code + PKCE verifier for
 * tokens, seals them with AES-GCM AAD into `private.external_credentials`, and
 * redirects back to `/settings/connected-apps` without secrets in the URL.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import {
  ExternalVaultCipher,
  resolveVaultKeyFromEnv,
} from "../_shared/external-vault/cipher.ts";
import { handleExternalOAuthCallback } from "../_shared/external-vault/oauth-engine.ts";
import {
  ExternalVaultStore,
  type ExternalVaultDatabase,
} from "../_shared/external-vault/store.ts";

Deno.serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;

  const corsHeaders = getCorsHeaders(req);

  try {
    if (req.method !== "GET") {
      return new Response(JSON.stringify({ error: "Method not allowed" }), {
        status: 405,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !serviceRoleKey) {
      return new Response(JSON.stringify({ error: "Server configuration incomplete" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const cipher = await ExternalVaultCipher.create(resolveVaultKeyFromEnv());
    const store = new ExternalVaultStore(admin as unknown as ExternalVaultDatabase, cipher);

    return await handleExternalOAuthCallback(req, { store });
  } catch (err) {
    console.error("[ext-oauth-callback] unexpected error:", err);
    return new Response(null, {
      status: 303,
      headers: {
        ...corsHeaders,
        Location: "https://polyphonic.chat/settings/connected-apps#ext_error=vault_unavailable",
        "Cache-Control": "no-store",
      },
    });
  }
});
