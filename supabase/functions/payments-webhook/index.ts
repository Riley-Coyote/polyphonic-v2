import { createClient } from "npm:@supabase/supabase-js@2";
import { type StripeEnv, verifyWebhook } from "../_shared/stripe.ts";

// The billing tables are intentionally server-only and are not part of the
// generated browser Database type. Keep this administrative client untyped.
let _supabase: any = null;
function db(): any {
  if (!_supabase) _supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  return _supabase;
}

function fields(subscription: any) {
  const item = subscription.items?.data?.[0];
  const periodStart = item?.current_period_start ?? subscription.current_period_start;
  const periodEnd = item?.current_period_end ?? subscription.current_period_end;
  return {
    product_id: item?.price?.product,
    price_id: item?.price?.lookup_key || item?.price?.metadata?.lovable_external_id || item?.price?.id,
    status: subscription.status,
    current_period_start: periodStart ? new Date(periodStart * 1000).toISOString() : null,
    current_period_end: periodEnd ? new Date(periodEnd * 1000).toISOString() : null,
    cancel_at_period_end: subscription.cancel_at_period_end || false,
    updated_at: new Date().toISOString(),
  };
}

async function upsertSubscription(subscription: any, env: StripeEnv) {
  const userId = subscription.metadata?.userId;
  if (!userId) return;
  const { error } = await db().from("subscriptions").upsert({
    user_id: userId,
    stripe_subscription_id: subscription.id,
    stripe_customer_id: subscription.customer,
    environment: env,
    ...fields(subscription),
  }, { onConflict: "stripe_subscription_id" });
  if (error) throw error;
}

async function syncBillingSubscription(subscription: any, env: StripeEnv, eventId: string, deleted = false) {
  const walletId = subscription.metadata?.billingWalletId;
  if (!walletId) return;
  const subscriptionFields = fields(subscription);
  const { error } = await db().rpc("billing_apply_subscription", {
    p_wallet_id: walletId,
    p_event_id: eventId,
    p_environment: env,
    p_subscription_id: subscription.id,
    p_customer_id: subscription.customer,
    p_price_id: subscriptionFields.price_id,
    p_status: deleted ? "canceled" : subscription.status,
    p_period_start: subscriptionFields.current_period_start,
    p_period_end: deleted ? new Date().toISOString() : subscriptionFields.current_period_end,
    p_cancel_at_period_end: subscriptionFields.cancel_at_period_end,
  });
  if (error) throw error;
}

async function provisionPhoneOnlyAccount(session: any) {
  const walletId = session.metadata?.billingWalletId;
  const intentId = session.metadata?.billingIntentId;
  if (!walletId || !intentId) return;
  const { data: wallet, error: walletError } = await db().from("billing_wallets")
    .select("id,user_id").eq("id", walletId).maybeSingle();
  if (walletError) throw walletError;
  if (!wallet || wallet.user_id) return;

  const email = String(session.customer_details?.email || session.customer_email || "").trim().toLowerCase();
  if (!email || !email.includes("@")) return;
  const { data: existingUserId, error: lookupError } = await db().rpc("billing_user_id_by_email", { p_email: email });
  if (lookupError) throw lookupError;
  if (existingUserId) {
    const { error } = await db().from("billing_checkout_intents")
      .update({ account_link_required: true }).eq("id", intentId);
    if (error) throw error;
    return;
  }

  const { data: created, error: createError } = await db().auth.admin.createUser({
    email,
    email_confirm: false,
    user_metadata: { source: "imessage_billing" },
  });
  if (createError) {
    const { data: racedUserId } = await db().rpc("billing_user_id_by_email", { p_email: email });
    if (racedUserId) {
      await db().from("billing_checkout_intents").update({ account_link_required: true }).eq("id", intentId);
      return;
    }
    throw createError;
  }
  if (!created.user) throw new Error("Paid account creation returned no user");
  const { error: attachError } = await db().from("billing_wallets")
    .update({ user_id: created.user.id, updated_at: new Date().toISOString() }).eq("id", walletId).is("user_id", null);
  if (attachError) {
    await db().from("billing_checkout_intents").update({ account_link_required: true }).eq("id", intentId);
    console.error("Paid wallet attachment needs manual linking", attachError.message);
  }
}

async function fulfillCheckout(session: any, env: StripeEnv, eventId: string) {
  if (session.payment_status === "unpaid") return;
  const walletId = session.metadata?.billingWalletId;
  const intentId = session.metadata?.billingIntentId;
  if (!walletId || !intentId) return;

  if (session.metadata?.billingKind === "topup") {
    const { error } = await db().rpc("billing_fulfill_topup", {
      p_wallet_id: walletId,
      p_event_id: eventId,
      p_environment: env,
      p_price_id: session.metadata?.priceId,
    });
    if (error) throw error;
  }
  await provisionPhoneOnlyAccount(session);
  const { error } = await db().from("billing_checkout_intents").update({
    status: "complete",
    completed_at: new Date().toISOString(),
  }).eq("id", intentId);
  if (error) throw error;
}

async function handle(req: Request, env: StripeEnv) {
  const event = await verifyWebhook(req, env);
  const eventId = (event as unknown as { id?: string }).id;
  if (!eventId) throw new Error("Stripe event has no id");

  switch (event.type) {
    case "customer.subscription.created":
    case "customer.subscription.updated":
      await upsertSubscription(event.data.object, env);
      await syncBillingSubscription(event.data.object, env, eventId);
      break;
    case "customer.subscription.deleted": {
      const { error } = await db().from("subscriptions")
        .update({ status: "canceled", updated_at: new Date().toISOString() })
        .eq("stripe_subscription_id", event.data.object.id).eq("environment", env);
      if (error) throw error;
      await syncBillingSubscription(event.data.object, env, eventId, true);
      break;
    }
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      await fulfillCheckout(event.data.object, env, eventId);
      break;
    case "checkout.session.async_payment_failed":
      console.log("Delayed checkout payment failed; no credits granted");
      break;
    default:
      console.log("Unhandled event:", event.type);
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const rawEnv = new URL(req.url).searchParams.get("env");
  if (rawEnv !== "sandbox" && rawEnv !== "live") {
    return new Response(JSON.stringify({ received: true, ignored: "invalid env" }), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  try {
    await handle(req, rawEnv);
    return new Response(JSON.stringify({ received: true }), { status: 200, headers: { "Content-Type": "application/json" } });
  } catch (e) {
    console.error("Webhook error:", e);
    return new Response("Webhook error", { status: 400 });
  }
});
