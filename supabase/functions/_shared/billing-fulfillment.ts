import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { createStripeClient, type StripeEnv } from "./stripe.ts";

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
    // Prorated plan updates need the owner's explicit credit policy; never treat them as a full new allowance.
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