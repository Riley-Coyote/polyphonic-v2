// Hard-deletes the calling user's auth account.
//
// Verifies the caller's JWT, then uses the service-role key to call
// supabase.auth.admin.deleteUser(), which triggers ON DELETE CASCADE
// on every table that references auth.users by FK. The user's email
// becomes available for re-signup immediately after.
//
// This is a one-way, destructive operation. The frontend must confirm
// intent before calling this endpoint.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCorsHeaders } from "../_shared/cors.ts";
import { isAnonymousUser } from "../_shared/secret-compare.ts";
import { createStripeClient } from "../_shared/stripe.ts";

Deno.serve(async (req) => {
  const corsHeaders: Record<string, string> = {
    ...getCorsHeaders(req),
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
  const jsonResponse = (body: unknown, status = 200): Response =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return jsonResponse({ error: "Missing Authorization header" }, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseAnon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const supabaseServiceRole = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    if (!supabaseUrl || !supabaseAnon || !supabaseServiceRole) {
      return jsonResponse(
        { error: "Server misconfigured: missing Supabase keys" },
        500,
      );
    }

    // Verify the caller using their JWT.
    const userClient = createClient(supabaseUrl, supabaseAnon, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData?.user) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }
    if (isAnonymousUser(userData.user)) {
      return jsonResponse({ error: "Sign in with an account to delete an account." }, 403);
    }
    const userId = userData.user.id;

    // Service-role client for the actual delete.
    const admin = createClient(supabaseUrl, supabaseServiceRole, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // Never remove the account while an external subscription can still charge it.
    const { data: wallets, error: billingError } = await admin.from("billing_wallets")
      .select("environment,stripe_customer_id").eq("user_id", userId);
    if (billingError) return jsonResponse({ error: "Could not verify subscriptions before account deletion." }, 503);
    for (const wallet of wallets ?? []) {
      if (!wallet.stripe_customer_id) continue;
      if (wallet.environment !== "sandbox" && wallet.environment !== "live") return jsonResponse({ error: "Billing configuration needs attention before account deletion." }, 409);
      const subscriptions = await createStripeClient(wallet.environment).subscriptions.list({ customer: wallet.stripe_customer_id, status: "all", limit: 100 });
      if (subscriptions.data.some(subscription => !["canceled", "incomplete_expired"].includes(subscription.status)) || subscriptions.has_more) {
        return jsonResponse({ error: "Cancel your subscription in Manage subscription before deleting this account. A scheduled cancellation must finish first." }, 409);
      }
    }

    const { error: groupCleanupErr } = await admin.rpc("anonymize_group_room_user", {
      p_user_id: userId,
    });
    if (groupCleanupErr) {
      console.error("[delete-user] group cleanup failed:", groupCleanupErr);
      return jsonResponse(
        { error: "Could not prepare group room data for account deletion." },
        500,
      );
    }

    const { error: deleteErr } = await admin.auth.admin.deleteUser(userId);
    if (deleteErr) {
      console.error("[delete-user] delete failed:", deleteErr);
      return jsonResponse(
        { error: "Could not delete account." },
        500,
      );
    }

    return jsonResponse({ ok: true, user_id: userId }, 200);
  } catch (err) {
    console.error("[delete-user] unexpected error:", err);
    return jsonResponse({ error: "Internal server error" }, 500);
  }
});
