import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";
import {
  BILLING_APP_URL,
  PRICE_CATALOG,
  calculateDebitCost,
  isOpaqueIMessageAccountId,
  newCheckoutToken,
  sha256Hex,
  timingSafeSecretEqual,
  type BillingEnvironment,
} from "../_shared/imessage-billing.ts";
import { createStripeClient } from "../_shared/stripe.ts";
import { canPurchaseTopups, hasExistingSubscription, isSandboxBillingEnabled } from "../_shared/billing-lifecycle.ts";
import { billingPortalConfiguration } from "../_shared/billing-portal.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "Content-Type": "application/json" },
});

let _db: SupabaseClient | null = null;
function db(): SupabaseClient {
  if (!_db) {
    _db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  }
  return _db;
}

const Environment = z.enum(["sandbox", "live"]).default("live");
const AccountId = z.string().min(1).max(128).refine(isOpaqueIMessageAccountId, "invalid_imessage_account_id");
const PriceId = z.enum([
  "line_pass_monthly", "line_pass_yearly",
  "starter_monthly", "starter_yearly",
  "plus_monthly", "plus_yearly",
  "pro_monthly", "pro_yearly",
  "topup_500", "topup_1000",
]);
const Body = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("entitlement"),
    imessage_account_id: AccountId,
    environment: Environment,
    supabase_user_id: z.string().uuid().optional(),
  }),
  z.object({
    action: z.literal("debit"),
    imessage_account_id: AccountId,
    environment: Environment,
    turn_id: z.string().min(1).max(128),
    breakdown: z.object({
      model: z.enum(["sonnet-5.5", "opus-5.5"]),
      replying_minds: z.number().int().min(1).max(3).default(1),
      heavy_turn: z.boolean().default(false),
      voice: z.enum(["none", "openai_tts", "elevenlabs"]).default("none"),
      ai_images: z.number().int().min(0).max(10).default(0),
    }),
    allow_floor_zero: z.boolean().default(false),
  }),
  z.object({
    action: z.literal("checkout_link"),
    imessage_account_id: AccountId,
    environment: Environment,
    price_id: PriceId,
  }),
  z.object({
    action: z.literal("portal_link"),
    imessage_account_id: AccountId,
    environment: Environment,
  }),
]);

type BillingBody = z.infer<typeof Body>;

function one<T>(data: T[] | T | null): T | null {
  return Array.isArray(data) ? data[0] ?? null : data;
}

async function walletId(accountId: string, environment: BillingEnvironment): Promise<string> {
  const { data, error } = await db().rpc("billing_find_or_create_wallet", {
    p_imessage_account_id: accountId,
    p_environment: environment,
  });
  if (error || typeof data !== "string") throw new Error(error?.message || "wallet_unavailable");
  return data;
}

async function entitlement(input: Extract<BillingBody, { action: "entitlement" }>) {
  const { data, error } = await db().rpc("billing_entitlement", {
    p_imessage_account_id: input.imessage_account_id,
    p_environment: input.environment,
    p_user_id: input.supabase_user_id ?? null,
  });
  if (error) throw error;
  const row = one(data);
  if (!row) throw new Error("entitlement_unavailable");
  return row;
}

async function handle(body: BillingBody) {
  switch (body.action) {
    case "entitlement":
      return json(await entitlement(body));
    case "debit": {
      const cost = calculateDebitCost(body.breakdown);
      const { data, error } = await db().rpc("billing_debit", {
        p_imessage_account_id: body.imessage_account_id,
        p_environment: body.environment,
        p_turn_id: body.turn_id,
        p_cost: cost,
        p_allow_floor_zero: body.allow_floor_zero,
        p_breakdown: body.breakdown,
      });
      if (error) throw error;
      return json(one(data));
    }
    case "checkout_link": {
      const catalog = PRICE_CATALOG[body.price_id];
      const access = await entitlement({
        action: "entitlement",
        imessage_account_id: body.imessage_account_id,
        environment: body.environment,
      });
      const id = await walletId(body.imessage_account_id, body.environment);
      const { data: wallet, error: walletError } = await db().from("billing_wallets")
        .select("plan,status,current_period_end,founding_byok_free,stripe_subscription_id").eq("id", id).eq("environment", body.environment).single();
      if (walletError) throw walletError;
      if (catalog.kind === "topup" && !canPurchaseTopups(wallet)) {
        return json({ ok: false, reason: "active_plan_required" }, 409);
      }
      const paidActive = hasExistingSubscription(wallet);
      if (catalog.kind === "plan" && paidActive) {
        return json({ ok: false, reason: "subscription_already_active" }, 409);
      }

      const token = newCheckoutToken();
      const tokenHash = await sha256Hex(token);
      const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
      const { error } = await db().from("billing_checkout_intents").insert({
        wallet_id: id,
        environment: body.environment,
        token_hash: tokenHash,
        price_id: body.price_id,
        kind: catalog.kind,
        expires_at: expiresAt,
      });
      if (error) throw error;
      return json({
        ok: true,
        checkout_url: `${BILLING_APP_URL}/billing/checkout?token=${encodeURIComponent(token)}`,
        price_id: body.price_id,
        expires_at: expiresAt,
      });
    }
    case "portal_link": {
      const id = await walletId(body.imessage_account_id, body.environment);
      const { data: wallet, error } = await db().from("billing_wallets")
        .select("stripe_customer_id").eq("id", id).single();
      if (error) throw error;
      if (!wallet.stripe_customer_id) return json({ ok: false, reason: "no_billing_customer" }, 409);
      const stripe = createStripeClient(body.environment);
      const portal = await stripe.billingPortal.sessions.create({
        customer: wallet.stripe_customer_id,
        return_url: `${BILLING_APP_URL}/billing/return?portal=1`,
        configuration: await billingPortalConfiguration(body.environment),
      });
      return json({ ok: true, portal_url: portal.url });
    }
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ ok: false, reason: "method_not_allowed" }, 405);

  const secret = Deno.env.get("IMESSAGE_SYNC_SECRET");
  if (!secret) return json({ ok: false, reason: "server_not_configured" }, 500);
  const authorization = req.headers.get("Authorization") ?? "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!await timingSafeSecretEqual(token, secret)) return json({ ok: false, reason: "unauthorized" }, 401);

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return json({ ok: false, reason: "invalid_request", details: parsed.error.flatten().fieldErrors }, 400);
  }
  if (parsed.data.environment === "sandbox" && !isSandboxBillingEnabled()) {
    return json({ ok: false, reason: "sandbox_disabled" }, 403);
  }

  try {
    return await handle(parsed.data);
  } catch (error) {
    console.error("iMessage billing request failed", error instanceof Error ? error.message : "unknown_error");
    return json({ ok: false, reason: "billing_unavailable" }, 500);
  }
});
