import { createClient } from "npm:@supabase/supabase-js@2";
import { isSandboxBillingEnabled } from "../_shared/billing-lifecycle.ts";
import { createStripeClient, type StripeEnv, verifyWebhook } from "../_shared/stripe.ts";
import { invoiceSubscriptionId, reconcileBillingSubscription, reconcileChargeRefund, reconcileCheckoutSubscription } from "../_shared/billing-fulfillment.ts";

// The billing tables are intentionally server-only and are not part of the
// generated browser Database type. Keep this administrative client untyped.
let _supabase: any = null;
function db(): any {
  if (!_supabase) _supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  return _supabase;
}

async function provisionPhoneOnlyAccount(session: any, env: StripeEnv) {
  const walletId = session.metadata?.billingWalletId;
  const intentId = session.metadata?.billingIntentId;
  if (!walletId || !intentId) return;
  const { data: wallet, error: walletError } = await db().from("billing_wallets")
    .select("id,user_id").eq("id", walletId).eq("environment", env).maybeSingle();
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

async function fulfillCheckout(session: any, env: StripeEnv) {
  if (session.payment_status === "unpaid") return;
  const walletId = session.metadata?.billingWalletId;
  const intentId = session.metadata?.billingIntentId;
  if (!walletId || !intentId) return;
  const { data: intent, error: intentError } = await db().from("billing_checkout_intents")
    .select("id,wallet_id,kind,stripe_session_id,status").eq("id", intentId).eq("environment", env).maybeSingle();
  if (intentError) throw intentError;
  if (!intent || intent.wallet_id !== walletId || intent.stripe_session_id !== session.id) throw new Error("checkout_intent_mismatch");
  if (intent.kind === "topup") {
    const { error } = await db().rpc("billing_fulfill_checkout_topup", {
      p_intent_id: intentId, p_session_id: session.id, p_environment: env,
    });
    if (error) throw error;
  } else {
    await reconcileCheckoutSubscription(db(), env, session);
    const { data: source, error: sourceError } = await db().from("billing_wallets")
      .select("id,merged_into").eq("id", walletId).eq("environment", env).single();
    if (sourceError) throw sourceError;
    const { data: wallet, error: walletError } = await db().from("billing_wallets")
      .select("paid_through,stripe_subscription_id").eq("id", source.merged_into ?? source.id).eq("environment", env).single();
    if (walletError) throw walletError;
    if (!wallet?.paid_through || !wallet.stripe_subscription_id) throw new Error("subscription_fulfillment_pending");
  }
  await provisionPhoneOnlyAccount(session, env);
  const { error } = await db().from("billing_checkout_intents").update({
    status: "complete", completed_at: new Date().toISOString(),
  }).eq("id", intentId).eq("environment", env).eq("stripe_session_id", session.id);
  if (error) throw error;
}

async function handle(req: Request, env: StripeEnv) {
  const event = await verifyWebhook(req, env);
  const stripe = createStripeClient(env);
  switch (event.type) {
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      // Read canonical Stripe state, not a delayed webhook snapshot.
      await reconcileBillingSubscription(db(), env, event.data.object.id);
      break;
    case "invoice.paid":
    case "invoice.payment_failed": {
      const invoice = await stripe.invoices.retrieve(event.data.object.id);
      const subscriptionId = invoiceSubscriptionId(invoice);
      if (subscriptionId) await reconcileBillingSubscription(db(), env, subscriptionId);
      break;
    }
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const session = await stripe.checkout.sessions.retrieve(event.data.object.id);
      await fulfillCheckout(session, env);
      break;
    }
    case "checkout.session.async_payment_failed":
    case "checkout.session.expired": {
      const session = event.data.object;
      const { error } = await db().from("billing_checkout_intents")
        .update({ status: event.type.endsWith("expired") ? "expired" : "failed" })
        .eq("stripe_session_id", session.id).eq("environment", env).neq("status", "complete");
      if (error) throw error;
      break;
    }
    case "charge.refunded": {
      const chargeId = typeof event.data.object?.id === "string" ? event.data.object.id : "";
      const rawEventId = (event as { id?: unknown }).id;
      const eventId = typeof rawEventId === "string" ? rawEventId : undefined;
      if (chargeId) {
        await reconcileChargeRefund(db(), env, chargeId, { eventId });
      }
      break;
    }
    case "charge.dispute.created": {
      const dispute = event.data.object;
      const chargeId = typeof dispute?.charge === "string" ? dispute.charge : dispute?.charge?.id ?? "";
      const rawEventId = (event as { id?: unknown }).id;
      const eventId = typeof rawEventId === "string" ? rawEventId : undefined;
      if (chargeId && typeof dispute?.id === "string") {
        await reconcileChargeRefund(db(), env, chargeId, {
          disputeId: dispute.id,
          disputeAmount: typeof dispute.amount === "number" ? dispute.amount : undefined,
          eventId,
        });
      }
      break;
    }
    default:
      console.log("Unhandled event:", event.type);
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const rawEnv = new URL(req.url).searchParams.get("env");
  if (rawEnv !== "sandbox" && rawEnv !== "live") {
    return new Response("Invalid webhook environment", { status: 400 });
  }
  if (rawEnv === "sandbox" && !isSandboxBillingEnabled()) {
    return new Response("Sandbox webhooks disabled", { status: 403 });
  }
  try {
    await handle(req, rawEnv);
    return new Response(JSON.stringify({ received: true }), { status: 200, headers: { "Content-Type": "application/json" } });
  } catch (e) {
    console.error("Webhook error:", e);
    return new Response("Webhook error", { status: 400 });
  }
});
