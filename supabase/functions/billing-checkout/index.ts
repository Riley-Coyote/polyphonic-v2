import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { z } from "npm:zod@3";
import type Stripe from "https://esm.sh/stripe@22.0.2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { BILLING_APP_URL, PRICE_CATALOG, sha256Hex, type BillingEnvironment } from "../_shared/imessage-billing.ts";
import { createStripeClient } from "../_shared/stripe.ts";
import { billingReturnOrigin, canPurchaseTopups, isSandboxBillingEnabled } from "../_shared/billing-lifecycle.ts";
import { reconcileCheckoutSubscription } from "../_shared/billing-fulfillment.ts";

const json = (req: Request, body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
});

let _db: SupabaseClient | null = null;
function db(): SupabaseClient {
  if (!_db) _db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  return _db;
}

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), token: z.string().regex(/^[A-Za-z0-9_-]{40,100}$/) }),
  z.object({ action: z.literal("status"), token: z.string().regex(/^[A-Za-z0-9_-]{40,100}$/) }),
]);

async function resolveOrCreateCustomer(
  stripe: ReturnType<typeof createStripeClient>,
  options: { email?: string; userId?: string },
): Promise<string> {
  if (options.userId && !/^[a-zA-Z0-9_-]+$/.test(options.userId)) throw new Error("Invalid userId");
  if (options.userId) {
    const found = await stripe.customers.search({ query: `metadata['userId']:'${options.userId}'`, limit: 1 });
    if (found.data.length) return found.data[0].id;
  }
  if (options.email) {
    const existing = await stripe.customers.list({ email: options.email, limit: 1 });
    if (existing.data.length) {
      const customer = existing.data[0];
      if (options.userId && customer.metadata?.userId !== options.userId) {
        await stripe.customers.update(customer.id, { metadata: { ...customer.metadata, userId: options.userId } });
      }
      return customer.id;
    }
  }
  const created = await stripe.customers.create({
    ...(options.email && { email: options.email }),
    ...(options.userId && { metadata: { userId: options.userId } }),
  });
  return created.id;
}

async function resolveWalletCustomer(
  stripe: ReturnType<typeof createStripeClient>,
  wallet: { id: string; user_id: string | null; stripe_customer_id: string | null },
): Promise<string> {
  if (wallet.stripe_customer_id) return wallet.stripe_customer_id;
  const customerId = wallet.user_id
    ? await resolveOrCreateCustomer(stripe, { userId: wallet.user_id })
    : await (async () => {
      const found = await stripe.customers.search({ query: `metadata['billingWalletId']:'${wallet.id}'`, limit: 1 });
      if (found.data.length) return found.data[0].id;
      const created = await stripe.customers.create({ metadata: { billingWalletId: wallet.id } });
      return created.id;
    })();
  await stripe.customers.update(customerId, {
    metadata: { billingWalletId: wallet.id, ...(wallet.user_id ? { userId: wallet.user_id } : {}) },
  });
  const { error } = await db().from("billing_wallets").update({ stripe_customer_id: customerId }).eq("id", wallet.id);
  if (error) throw error;
  return customerId;
}

async function intentForToken(token: string) {
  const tokenHash = await sha256Hex(token);
  const { data, error } = await db().from("billing_checkout_intents")
    .select("id,wallet_id,environment,price_id,kind,status,stripe_session_id,account_link_required,expires_at,quantity,checkout_origin,return_origin")
    .eq("token_hash", tokenHash).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return data;
}

async function createCheckout(req: Request, token: string) {
  const intent = await intentForToken(token);
  if (!intent) return json(req, { ok: false, reason: "checkout_not_found" }, 404);
  if (intent.status === "complete") return json(req, { ok: false, reason: "checkout_complete" }, 409);
  if (intent.status !== "open" || new Date(intent.expires_at).getTime() <= Date.now()) {
    return json(req, { ok: false, reason: "checkout_expired" }, 410);
  }

  if (intent.environment !== "sandbox" && intent.environment !== "live") return json(req, { ok: false, reason: "invalid_environment" }, 400);
  if (intent.environment === "sandbox" && !isSandboxBillingEnabled()) {
    return json(req, { ok: false, reason: "sandbox_disabled" }, 403);
  }
  const stripe = createStripeClient(intent.environment);
  if (intent.stripe_session_id) {
    const existing = await stripe.checkout.sessions.retrieve(intent.stripe_session_id);
    if (existing.status === "complete") return json(req, { ok: false, reason: "checkout_complete" }, 409);
    if (existing.status === "expired") return json(req, { ok: false, reason: "checkout_expired" }, 410);
    if (existing.client_secret) return json(req, { ok: true, clientSecret: existing.client_secret, environment: intent.environment });
  }

  const { data: wallet, error: walletError } = await db().from("billing_wallets")
    .select("id,user_id,stripe_customer_id,plan,status,current_period_end,founding_byok_free").eq("id", intent.wallet_id).eq("environment", intent.environment).is("merged_into", null).single();
  if (walletError) throw walletError;
  const catalog = PRICE_CATALOG[intent.price_id as keyof typeof PRICE_CATALOG];
  if (!catalog) return json(req, { ok: false, reason: "unknown_price" }, 400);

  const prices = await stripe.prices.list({ lookup_keys: [intent.price_id] });
  if (!prices.data.length) return json(req, { ok: false, reason: "price_not_found" }, 404);
  const stripePrice = prices.data[0];
  const recurring = stripePrice.type === "recurring";
  if (recurring !== (catalog.kind === "plan")) return json(req, { ok: false, reason: "price_kind_mismatch" }, 400);
  if (!recurring && !canPurchaseTopups(wallet)) return json(req, { ok: false, reason: "topup_requires_active_plan" }, 403);
  if (recurring) {
    const { error: reserveError } = await db().rpc("billing_reserve_subscription_checkout", { p_intent_id: intent.id, p_environment: intent.environment });
    if (reserveError) return json(req, { ok: false, reason: reserveError.message }, 409);
  }
  const customerId = await resolveWalletCustomer(stripe, wallet);
  if (recurring) {
    const subscriptions = await stripe.subscriptions.list({ customer: customerId, status: "all", limit: 100 });
    if (subscriptions.data.some(subscription => !["canceled", "incomplete_expired"].includes(subscription.status))) {
      return json(req, { ok: false, reason: "use_portal_to_change_plan" }, 409);
    }
  }

  let productDescription: string | undefined;
  if (!recurring) {
    const productId = typeof stripePrice.product === "string" ? stripePrice.product : stripePrice.product.id;
    const product = await stripe.products.retrieve(productId);
    productDescription = product.name;
  }

  const metadata: Record<string, string> = {
    billingWalletId: wallet.id,
    billingIntentId: intent.id,
    priceId: intent.price_id,
    billingKind: intent.kind,
    environment: intent.environment,
    managed_payments: "true",
    customer_country: "unknown",
    ...(wallet.user_id ? { userId: wallet.user_id } : {}),
  };
  const returnOrigin = billingReturnOrigin(intent.return_origin, intent.environment);
  const returnUrl = `${returnOrigin}/billing/return?session_id={CHECKOUT_SESSION_ID}&token=${encodeURIComponent(token)}`;
  const sessionParams: Stripe.Checkout.SessionCreateParams & { managed_payments: { enabled: boolean } } = {
    line_items: [{ price: stripePrice.id, quantity: recurring ? 1 : intent.quantity }],
    mode: recurring ? "subscription" : "payment",
    ui_mode: "embedded_page",
    return_url: returnUrl,
    customer: customerId,
    managed_payments: { enabled: true },
    expires_at: Math.floor(Date.now() / 1000) + 30 * 60,
    metadata,
    ...(recurring ? { subscription_data: { metadata } } : {}),
    ...(!recurring ? { payment_intent_data: { description: productDescription, metadata } } : {}),
  };
  const session = await stripe.checkout.sessions.create(sessionParams, {
    idempotencyKey: `polyphonic_billing_intent_${intent.id}`,
  });

  const { error } = await db().from("billing_checkout_intents")
    .update({ stripe_session_id: session.id }).eq("id", intent.id).is("stripe_session_id", null);
  if (error) throw error;
  return json(req, { ok: true, clientSecret: session.client_secret, environment: intent.environment });
}

async function checkoutStatus(req: Request, token: string) {
  const intent = await intentForToken(token);
  if (!intent) return json(req, { ok: false, reason: "checkout_not_found" }, 404);
  if (intent.environment === "sandbox" && !isSandboxBillingEnabled()) {
    return json(req, { ok: false, reason: "sandbox_disabled" }, 403);
  }
  let paymentStatus = "pending";
  let checkoutStatus = "open";
  if (intent.stripe_session_id) {
    if (intent.environment !== "sandbox" && intent.environment !== "live") return json(req, { ok: false, reason: "invalid_environment" }, 400);
    const stripe = createStripeClient(intent.environment);
    const session = await stripe.checkout.sessions.retrieve(intent.stripe_session_id);
    paymentStatus = session.payment_status;
    checkoutStatus = session.status ?? "open";
    if (paymentStatus !== "unpaid" && checkoutStatus === "complete" && session.mode === "subscription") {
      await reconcileCheckoutSubscription(db(), intent.environment, session);
    }
  }
  return json(req, {
    ok: true,
    status: intent.status,
    payment_status: paymentStatus,
    checkout_status: checkoutStatus,
    price_id: intent.price_id,
    kind: intent.kind,
    account_link_required: intent.account_link_required,
    checkout_origin: intent.checkout_origin,
  });
}

Deno.serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;
  if (req.method !== "POST") return json(req, { ok: false, reason: "method_not_allowed" }, 405);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json(req, { ok: false, reason: "invalid_request" }, 400);
  try {
    return parsed.data.action === "create"
      ? await createCheckout(req, parsed.data.token)
      : await checkoutStatus(req, parsed.data.token);
  } catch (error) {
    console.error("Browser checkout failed", error instanceof Error ? error.message : "unknown_error");
    return json(req, { ok: false, reason: "checkout_unavailable" }, 500);
  }
});
