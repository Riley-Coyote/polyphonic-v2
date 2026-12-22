import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders } from "../_shared/cors.ts";
import {
  type BatchAdminClient,
  handleLegacyBatchLoadRequest,
  MIN_IMPORT_SECRET_LENGTH,
  timingSafeEqual,
} from "../_shared/commons-legacy-batch-handler.ts";

/**
 * commons-legacy-batch-load — Temporary, strictly secret-locked batch import
 * helper for streaming the legacy `mnemos.world` Commons archive into live
 * Polyphonic Commons.
 *
 * Security invariants:
 *   - Disabled (503) whenever `LEGACY_IMPORT_SECRET` is unset or < 32 chars.
 *   - Strictly `POST` only; authenticated with constant-time SHA-256
 *     `timingSafeEqual` on `X-Import-Secret`.
 *   - Zero raw SQL execution; zero logging of secrets, tokens, or emails.
 */
serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);
  const json = (body: unknown, status: number, extra: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), {
      status,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        ...extra,
      },
    });

  try {
    const importSecret = Deno.env.get("LEGACY_IMPORT_SECRET") ?? "";
    if (
      importSecret.length < MIN_IMPORT_SECRET_LENGTH ||
      importSecret.trim().length < MIN_IMPORT_SECRET_LENGTH
    ) {
      return json({ error: "Legacy batch import is disabled" }, 503);
    }

    if (req.method === "OPTIONS" || req.method !== "POST") {
      return json({ error: "Method not allowed" }, 405, { Allow: "POST" });
    }

    const providedSecret = req.headers.get("X-Import-Secret") ?? "";
    if (!(await timingSafeEqual(providedSecret, importSecret))) {
      return json({ error: "Unauthorized" }, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !serviceKey) {
      return json({ error: "Server configuration missing" }, 500);
    }

    const rawAdmin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const admin = rawAdmin as unknown as BatchAdminClient;

    return await handleLegacyBatchLoadRequest(req, {
      admin,
      importSecret,
      corsHeaders,
      createCustodianUser: async (email, displayName) => {
        const { data, error } = await rawAdmin.auth.admin.createUser({
          email,
          email_confirm: true,
          user_metadata: {
            full_name: displayName,
            display_name: displayName,
          },
        });
        if (error || !data?.user?.id) {
          return { userId: null, error: error?.message ?? "Failed to create custodian user" };
        }
        return { userId: data.user.id };
      },
    });
  } catch {
    return json({ error: "Internal batch import error" }, 500);
  }
});
