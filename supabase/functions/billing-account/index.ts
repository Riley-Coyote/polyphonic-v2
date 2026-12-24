import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { z } from "npm:zod@3";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { isAnonymousUser } from "../_shared/secret-compare.ts";
import {
  BILLING_APP_URL,
  PRICE_CATALOG,
  defaultModelForPlan,
  newCheckoutToken,
  sha256Hex,
  type BillingEnvironment,
  type BillingPriceId,
} from "../_shared/imessage-billing.ts";
import { createStripeClient } from "../_shared/stripe.ts";
import {
  assertBillingEnvironmentAllowed,
  billingPortalReturn,
  billingReturnOrigin,
  canPurchaseTopups,
  hasExistingSubscription,
} from "../_shared/billing-lifecycle.ts";
import { billingPortalConfiguration } from "../_shared/billing-portal.ts";
import { accountCreditChatAvailable } from "../_shared/account-credit-readiness.ts";

const json = (req: Request, body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
});

let _db: SupabaseClient | null = null;
function db(): SupabaseClient {
  if (!_db) _db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  return _db;
}

const Environment = z.enum(["sandbox", "live"]);
const PriceId = z.enum(Object.keys(PRICE_CATALOG) as [BillingPriceId, ...BillingPriceId[]]);
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("summary"), environment: Environment }),
  z.object({ action: z.literal("activity"), environment: Environment, before_id: z.string().regex(/^\d+$/).optional() }),
  z.object({ action: z.literal("checkout"), environment: Environment, price_id: PriceId, quantity: z.number().int().min(1).max(100).default(1), return_origin: z.string().url().optional() }),
  z.object({ action: z.literal("portal"), environment: Environment, return_url: z.string().url().optional() }),
]);

interface WalletRow {
  id: string;
  environment: BillingEnvironment;
  user_id: string | null;
  founding_byok_free: boolean;
  byok_source: string;
  plan: string;
  status: string;
  monthly_balance: number;
  topup_balance: number;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  current_period_end: string | null;
  next_credit_grant_at: string | null;
  cancel_at_period_end: boolean;
}

const canBuyTopups = canPurchaseTopups;
const hasActiveStripeSubscription = hasExistingSubscription;

async function loadUserWallet(userId: string, environment: BillingEnvironment): Promise<WalletRow | null> {
  const { data, error } = await db()
    .from("billing_wallets")
    .select("id,environment,user_id,founding_byok_free,byok_source,plan,status,monthly_balance,topup_balance,stripe_customer_id,stripe_subscription_id,current_period_end,next_credit_grant_at,cancel_at_period_end")
    .eq("user_id", userId)
    .eq("environment", environment)
    .is("merged_into", null)
    .maybeSingle();
  if (error) throw error;
  return (data as WalletRow | null) ?? null;
}

async function handleSummary(req: Request, userId: string, environment: BillingEnvironment) {
  let wallet = await loadUserWallet(userId, environment);
  if (!wallet) {
    const { data, error } = await db().rpc("billing_find_or_create_user_wallet", { p_user_id: userId, p_environment: environment });
    if (error || !data) throw error ?? new Error("wallet_create_failed");
    wallet = await loadUserWallet(userId, environment);
  }
  if (wallet) {
    const { error: refreshError } = await db().rpc("billing_refresh_wallet", { p_wallet_id: wallet.id });
    if (refreshError) throw refreshError;
    wallet = await loadUserWallet(userId, environment);
  }

  if (!wallet) {
    return json(req, {
      ok: true,
      environment,
      has_wallet: false,
      plan: "none",
      status: "none",
      monthly_balance: 0,
      topup_balance: 0,
      total_balance: 0,
      founding_byok_free: false,
      byok_source: "none",
      byok_allowed: false,
      current_period_end: null,
      next_credit_grant_at: null,
      cancel_at_period_end: false,
      has_active_subscription: false,
      can_buy_topups: false,
      has_stripe_customer: false,
      default_model: "opus-5.5",
      ledger: [],
      ledger_next_cursor: null,
      monthly_allowance: 0,
      credit_chat_available: false,
    });
  }

  const { data: ledgerRows, error: ledgerError } = await db()
    .from("billing_ledger")
    .select("id,entry_kind,payment_source,credits,monthly_delta,topup_delta,breakdown,created_at")
    .eq("wallet_id", wallet.id)
    .order("id", { ascending: false })
    .limit(16);
  if (ledgerError) throw ledgerError;
  const { data: trialGrant, error: trialError } = await db().from("billing_ledger").select("credits").eq("wallet_id", wallet.id).eq("entry_kind", "trial_grant").order("id", { ascending: true }).limit(1).maybeSingle();
  if (trialError) throw trialError;
  const planCredits = Object.values(PRICE_CATALOG).find(item => item.kind === "plan" && item.plan === wallet.plan)?.credits;

  const byokAllowed = wallet.founding_byok_free
    || wallet.byok_source === "mnemos_holder"
    || canBuyTopups(wallet);

  return json(req, {
    ok: true,
    environment,
    has_wallet: true,
    plan: wallet.plan,
    status: wallet.status,
    monthly_balance: wallet.monthly_balance,
    topup_balance: wallet.topup_balance,
    total_balance: wallet.monthly_balance + wallet.topup_balance,
    founding_byok_free: wallet.founding_byok_free,
    byok_source: wallet.byok_source,
    byok_allowed: byokAllowed,
    current_period_end: wallet.current_period_end,
    next_credit_grant_at: wallet.next_credit_grant_at,
    cancel_at_period_end: wallet.cancel_at_period_end,
    has_active_subscription: hasActiveStripeSubscription(wallet),
    can_buy_topups: canBuyTopups(wallet),
    has_stripe_customer: Boolean(wallet.stripe_customer_id),
    default_model: defaultModelForPlan(wallet.plan),
    ledger: (ledgerRows ?? []).slice(0, 15),
    ledger_next_cursor: (ledgerRows?.length ?? 0) > 15 ? String(ledgerRows?.[14]?.id) : null,
    monthly_allowance: planCredits ?? trialGrant?.credits ?? wallet.monthly_balance,
    credit_chat_available: await accountCreditChatAvailable(),
  });
}

async function handleActivity(req: Request, userId: string, environment: BillingEnvironment, beforeId?: string) {
  const wallet = await loadUserWallet(userId, environment);
  if (!wallet) return json(req, { ok: true, ledger: [], next_cursor: null });
  let query = db().from("billing_ledger").select("id,entry_kind,payment_source,credits,monthly_delta,topup_delta,breakdown,created_at").eq("wallet_id", wallet.id).order("id", { ascending: false }).limit(16);
  if (beforeId) query = query.lt("id", beforeId);
  const { data, error } = await query;
  if (error) throw error;
  return json(req, { ok: true, ledger: (data ?? []).slice(0, 15), next_cursor: (data?.length ?? 0) > 15 ? String(data?.[14]?.id) : null });
}

async function handleCheckout(req: Request, userId: string, environment: BillingEnvironment, priceId: BillingPriceId, quantity: number, requestedOrigin?: string) {
  const returnOrigin = billingReturnOrigin(requestedOrigin, environment);
  const catalog = PRICE_CATALOG[priceId];
  if (catalog.kind === "plan" && quantity !== 1) return json(req, { ok: false, reason: "invalid_quantity" }, 400);
  let wallet = await loadUserWallet(userId, environment);

  if (catalog.kind === "topup") {
    if (!canBuyTopups(wallet)) {
      return json(req, { ok: false, reason: "topup_requires_active_plan" }, 403);
    }
  } else if (hasActiveStripeSubscription(wallet)) {
    return json(req, { ok: false, reason: "use_portal_to_change_plan" }, 409);
  }

  if (!wallet) {
    const { data: walletId, error: walletError } = await db().rpc("billing_find_or_create_user_wallet", {
      p_user_id: userId,
      p_environment: environment,
    });
    if (walletError || !walletId) throw walletError ?? new Error("wallet_create_failed");
    wallet = await loadUserWallet(userId, environment);
    if (!wallet) throw new Error("wallet_not_found");
  }

  const token = newCheckoutToken();
  const tokenHash = await sha256Hex(token);
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

  const { error: intentError } = await db().from("billing_checkout_intents").insert({
    wallet_id: wallet.id,
    environment,
    token_hash: tokenHash,
    quantity,
    price_id: priceId,
    kind: catalog.kind,
    status: "open",
    expires_at: expiresAt,
    checkout_origin: "account",
    return_origin: returnOrigin,
  });
  if (intentError) throw intentError;

  return json(req, {
    ok: true,
    token,
    checkout_path: `/billing/checkout?token=${encodeURIComponent(token)}`,
    price_id: priceId,
    expires_at: expiresAt,
  });
}

async function handlePortal(req: Request, userId: string, environment: BillingEnvironment, returnUrl?: string) {
  const wallet = await loadUserWallet(userId, environment);
  if (!wallet?.stripe_customer_id) {
    return json(req, { ok: false, reason: "no_stripe_customer" }, 404);
  }
  const safeReturn = billingPortalReturn(returnUrl, environment);
  const stripe = createStripeClient(environment);
  const portal = await stripe.billingPortal.sessions.create({
    customer: wallet.stripe_customer_id,
    return_url: safeReturn,
    configuration: await billingPortalConfiguration(environment),
  });
  return json(req, { ok: true, portal_url: portal.url });
}

Deno.serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;
  if (req.method !== "POST") return json(req, { ok: false, reason: "method_not_allowed" }, 405);

  const authHeader = req.headers.get("Authorization");
  const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) return json(req, { ok: false, reason: "unauthorized" }, 401);

  const { data: { user }, error: authError } = await db().auth.getUser(token);
  if (authError || !user || isAnonymousUser(user)) return json(req, { ok: false, reason: "unauthorized" }, 401);

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json(req, { ok: false, reason: "invalid_request" }, 400);

  const envCheck = await assertBillingEnvironmentAllowed(db(), user.id, parsed.data.environment);
  if (!envCheck.ok) return json(req, { ok: false, reason: envCheck.reason }, envCheck.status);

  try {
    if (parsed.data.action === "summary") {
      return await handleSummary(req, user.id, parsed.data.environment);
    }
    if (parsed.data.action === "activity") return await handleActivity(req, user.id, parsed.data.environment, parsed.data.before_id);
    if (parsed.data.action === "checkout") {
      return await handleCheckout(req, user.id, parsed.data.environment, parsed.data.price_id, parsed.data.quantity, parsed.data.return_origin);
    }
    return await handlePortal(req, user.id, parsed.data.environment, parsed.data.return_url);
  } catch (error) {
    console.error("Account billing action failed", error instanceof Error ? error.message : "unknown_error");
    return json(req, { ok: false, reason: "billing_unavailable" }, 500);
  }
});