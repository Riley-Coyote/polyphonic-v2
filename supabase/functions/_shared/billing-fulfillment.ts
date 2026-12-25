import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { createStripeClient, type StripeEnv } from "./stripe.ts";
import { PRICE_CATALOG } from "./imessage-billing.ts";
import { upgradeCreditDifference } from "./billing-lifecycle.ts";

// Stripe moved subscription/period fields between API versions; support both wire shapes.
export function invoiceSubscriptionId(invoice: any): string | undefined {
  const value = invoice.parent?.subscription_details?.subscription ?? invoice.subscription;
  return typeof value === "string" ? value : value?.id;
}

export async function reconcileBillingSubscription(db: SupabaseClient, environment: StripeEnv, subscriptionId: string) {
  const stripe = createStripeClient(environment);
  const subscription = await stripe.subscriptions.retrieve(subscriptionId, { expand: ["latest_invoice"] });
  const item = subscription.items.data[0];
  if (!item) throw new Error("subscription_has_no_item");
  const priceId = item.price.lookup_key || item.price.metadata?.lovable_external_id;
  if (!priceId) throw new Error("subscription_price_lookup_missing");
  const walletId = subscription.metadata.billingWalletId;
  const userId = subscription.metadata.userId;
  const periodStart = item.current_period_start;
  const periodEnd = subscription.status === "canceled" && subscription.ended_at
    ? subscription.ended_at : item.current_period_end;
  const customerId = typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id;
  if (walletId) {
    const { error } = await db.rpc("billing_apply_subscription", {
      p_wallet_id: walletId, p_event_id: `reconcile:${subscription.id}`, p_environment: environment,
      p_subscription_id: subscription.id, p_customer_id: customerId, p_price_id: priceId,
      p_status: subscription.status, p_period_start: new Date(periodStart * 1000).toISOString(),
      p_period_end: new Date(periodEnd * 1000).toISOString(), p_cancel_at_period_end: subscription.cancel_at_period_end,
    });
    if (error) throw error;
  }
  if (userId) {
    const { error } = await db.from("subscriptions").upsert({
      user_id: userId, stripe_subscription_id: subscription.id, stripe_customer_id: customerId,
      environment, product_id: typeof item.price.product === "string" ? item.price.product : item.price.product.id,
      price_id: priceId, status: subscription.status, current_period_start: new Date(periodStart * 1000).toISOString(),
      current_period_end: new Date(periodEnd * 1000).toISOString(), cancel_at_period_end: subscription.cancel_at_period_end,
      updated_at: new Date().toISOString(),
    }, { onConflict: "stripe_subscription_id" });
    if (error) throw error;
  }
  const invoice = subscription.latest_invoice;
  if (walletId && invoice && typeof invoice !== "string" && invoice.status === "paid") {
    if (invoice.billing_reason === "subscription_update") {
      const allowances = { previous: 0, next: 0 };
      let previousFound = false;
      let nextFound = false;
      for (const line of invoice.lines.data) {
        if (!line.parent?.subscription_item_details?.proration) continue;
        const rawPrice = line.pricing?.price_details?.price;
        const price = typeof rawPrice === "string" ? await stripe.prices.retrieve(rawPrice) : rawPrice;
        const key = price?.lookup_key ?? price?.metadata?.lovable_external_id;
        const catalog = key && key in PRICE_CATALOG ? PRICE_CATALOG[key as keyof typeof PRICE_CATALOG] : undefined;
        if (!catalog || catalog.kind !== "plan") continue;
        if (line.amount < 0) { allowances.previous = catalog.credits; previousFound = true; }
        if (line.amount > 0) { allowances.next = catalog.credits; nextFound = true; }
      }
      const delta = upgradeCreditDifference(allowances.previous, allowances.next);
      if (previousFound && nextFound && delta > 0) {
        const { error } = await db.rpc("billing_grant_upgrade", {
          p_wallet_id: walletId, p_environment: environment, p_subscription_id: subscription.id,
          p_invoice_id: invoice.id, p_credits: delta, p_price_id: priceId,
        });
        if (error) throw error;
      }
    }
    const lines = invoice.lines.data.filter(line => !line.parent?.subscription_item_details?.proration);
    const line = lines.find(line => line.parent?.subscription_item_details?.subscription_item === item.id)
      ?? lines.find(line => line.pricing?.price_details?.price === item.price.id);
    if (line && invoice.billing_reason !== "subscription_update") {
      const { error } = await db.rpc("billing_record_paid_period", {
        p_wallet_id: walletId, p_environment: environment, p_subscription_id: subscription.id,
        p_price_id: priceId, p_period_start: new Date(line.period.start * 1000).toISOString(),
        p_period_end: new Date(line.period.end * 1000).toISOString(), p_invoice_id: invoice.id,
      });
      if (error) throw error;
      const { error: refreshError } = await db.rpc("billing_refresh_wallet", { p_wallet_id: walletId });
      if (refreshError) throw refreshError;
    }
  }
  return subscription;
}

export async function reconcileCheckoutSubscription(db: SupabaseClient, environment: StripeEnv, session: any) {
  if (!session.subscription) return;
  const id = typeof session.subscription === "string" ? session.subscription : session.subscription.id;
  await reconcileBillingSubscription(db, environment, id);
}

/**
 * Pure helper computing credits to claw back for a partial or full refund/dispute.
 * Rounds up so partial refunds never leave un-clawed refunded credits spendable.
 */
export function calculateRefundClawbackCredits(
  grantedCredits: number,
  chargeAmount: number,
  refundedAmount: number,
): number {
  if (!Number.isFinite(grantedCredits) || grantedCredits <= 0) return 0;
  if (!Number.isFinite(chargeAmount) || chargeAmount <= 0) return Math.floor(grantedCredits);
  if (!Number.isFinite(refundedAmount) || refundedAmount <= 0) return 0;
  const ratio = Math.min(1, Math.max(0, refundedAmount / chargeAmount));
  return Math.min(Math.floor(grantedCredits), Math.ceil(grantedCredits * ratio));
}

/**
 * Reconciles a Stripe refund (`charge.refunded`) or chargeback dispute
 * (`charge.dispute.created`) by retrieving the canonical Charge from Stripe
 * and idempotently clawing back the corresponding top-up or subscription
 * credits via `public.billing_apply_refund`.
 */
export async function reconcileChargeRefund(
  db: SupabaseClient,
  environment: StripeEnv,
  chargeId: string,
  options: { disputeId?: string; disputeAmount?: number; eventId?: string } = {},
) {
  const stripe = createStripeClient(environment);
  const charge = await stripe.charges.retrieve(chargeId);
  const totalAmount = typeof charge.amount === "number" ? charge.amount : 0;
  const isDispute = Boolean(options.disputeId);
  const refundedAmount = isDispute
    ? (typeof options.disputeAmount === "number" && options.disputeAmount > 0 ? options.disputeAmount : totalAmount)
    : (typeof charge.amount_refunded === "number" ? charge.amount_refunded : 0);

  if (refundedAmount <= 0) return { applied: false, reason: "no_refund_amount" };

  const paymentIntentId = typeof charge.payment_intent === "string"
    ? charge.payment_intent
    : charge.payment_intent?.id ?? null;
  const invoiceId = typeof (charge as any).invoice === "string"
    ? (charge as any).invoice
    : (charge as any).invoice?.id ?? null;

  let walletId: string | null =
    typeof charge.metadata?.billingWalletId === "string" && charge.metadata.billingWalletId
      ? charge.metadata.billingWalletId
      : null;
  let topupCredits = 0;
  let monthlyCredits = 0;
  let priceId: string | null =
    typeof charge.metadata?.priceId === "string" && charge.metadata.priceId
      ? charge.metadata.priceId
      : null;
  let sessionId: string | null = null;

  // 1. Top-up checkout resolution via Checkout Session lookup on payment_intent
  //    (works for both legacy charges without payment_intent metadata and new ones).
  if (paymentIntentId) {
    const sessions = await stripe.checkout.sessions.list({ payment_intent: paymentIntentId, limit: 1 });
    const session = sessions.data[0];
    if (session) {
      sessionId = session.id;
      if (!walletId && typeof session.metadata?.billingWalletId === "string") {
        walletId = session.metadata.billingWalletId;
      }
      if (!priceId && typeof session.metadata?.priceId === "string") {
        priceId = session.metadata.priceId;
      }
      const { data: intent } = await db
        .from("billing_checkout_intents")
        .select("id, wallet_id, kind, price_id, quantity, status")
        .eq("stripe_session_id", session.id)
        .eq("environment", environment)
        .maybeSingle();

      if (intent) {
        walletId = walletId ?? intent.wallet_id;
        priceId = priceId ?? intent.price_id;
        const catalog = intent.price_id && intent.price_id in PRICE_CATALOG
          ? PRICE_CATALOG[intent.price_id as keyof typeof PRICE_CATALOG]
          : undefined;
        if (intent.kind === "topup" && catalog && catalog.kind === "topup") {
          const qty = typeof intent.quantity === "number" && intent.quantity > 0 ? intent.quantity : 1;
          topupCredits = calculateRefundClawbackCredits(catalog.credits * qty, totalAmount, refundedAmount);
        }
      }
    }
  }

  // Fallback for direct top-up metadata when checkout session list is empty.
  if (topupCredits === 0 && priceId && priceId in PRICE_CATALOG) {
    const catalog = PRICE_CATALOG[priceId as keyof typeof PRICE_CATALOG];
    if (catalog.kind === "topup") {
      topupCredits = calculateRefundClawbackCredits(catalog.credits, totalAmount, refundedAmount);
    }
  }

  // 2. Subscription invoice refund resolution.
  if (invoiceId) {
    const invoice = await stripe.invoices.retrieve(invoiceId);
    const subscriptionId = invoiceSubscriptionId(invoice);
    if (subscriptionId) {
      const subscription = await reconcileBillingSubscription(db, environment, subscriptionId);
      if (!walletId && typeof subscription.metadata?.billingWalletId === "string") {
        walletId = subscription.metadata.billingWalletId;
      }
      const item = subscription.items.data[0];
      const subPriceId = item?.price?.lookup_key || item?.price?.metadata?.lovable_external_id;
      const catalog = subPriceId && subPriceId in PRICE_CATALOG
        ? PRICE_CATALOG[subPriceId as keyof typeof PRICE_CATALOG]
        : undefined;
      if (catalog && catalog.kind === "plan" && catalog.credits > 0) {
        monthlyCredits = calculateRefundClawbackCredits(catalog.credits, totalAmount, refundedAmount);
      }
    }
  }

  // 3. Fallback wallet lookup by Stripe customer ID if metadata was absent.
  if (!walletId && charge.customer) {
    const customerId = typeof charge.customer === "string" ? charge.customer : charge.customer.id;
    const { data: walletRow } = await db
      .from("billing_wallets")
      .select("id")
      .eq("stripe_customer_id", customerId)
      .eq("environment", environment)
      .is("merged_into", null)
      .maybeSingle();
    if (walletRow?.id) walletId = walletRow.id;
  }

  if (!walletId || (topupCredits <= 0 && monthlyCredits <= 0)) {
    return { applied: false, reason: "no_refundable_credits_found" };
  }

  // Support incremental partial refunds cleanly: compute delta against already-clawed-back
  // credits for this exact charge so multiple partial refunds never double-deduct.
  const txPrefix = isDispute
    ? `dispute:${environment}:${options.disputeId}`
    : `refund:${environment}:${charge.id}:${refundedAmount}`;

  if (!isDispute) {
    const { data: priorRows } = await db
      .from("billing_ledger")
      .select("topup_delta, monthly_delta")
      .eq("wallet_id", walletId)
      .eq("entry_kind", "debit")
      .like("external_tx_id", `refund:${environment}:${charge.id}:%`);
    let priorTopup = 0;
    let priorMonthly = 0;
    for (const row of (priorRows ?? []) as Array<{ topup_delta?: number; monthly_delta?: number }>) {
      if (typeof row.topup_delta === "number" && row.topup_delta < 0) priorTopup += -row.topup_delta;
      if (typeof row.monthly_delta === "number" && row.monthly_delta < 0) priorMonthly += -row.monthly_delta;
    }
    topupCredits = Math.max(0, topupCredits - priorTopup);
    monthlyCredits = Math.max(0, monthlyCredits - priorMonthly);
    if (topupCredits <= 0 && monthlyCredits <= 0) {
      return { applied: false, reason: "already_clawed_back" };
    }
  }

  const { data, error } = await db.rpc("billing_apply_refund", {
    p_wallet_id: walletId,
    p_environment: environment,
    p_external_tx_id: txPrefix,
    p_topup_credits: topupCredits,
    p_monthly_credits: monthlyCredits,
    p_breakdown: {
      refund: true,
      dispute: isDispute,
      charge_id: charge.id,
      ...(options.disputeId ? { dispute_id: options.disputeId } : {}),
      ...(options.eventId ? { stripe_event_id: options.eventId } : {}),
      ...(sessionId ? { stripe_session_id: sessionId } : {}),
      ...(invoiceId ? { invoice_id: invoiceId } : {}),
      ...(priceId ? { price_id: priceId } : {}),
      charge_amount: totalAmount,
      refunded_amount: refundedAmount,
    },
  });
  if (error) throw error;
  return { applied: true, result: data };
}
