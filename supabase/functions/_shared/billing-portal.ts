import { createStripeClient, type StripeEnv } from "./stripe.ts";
import { PRICE_CATALOG } from "./imessage-billing.ts";
import { PORTAL_POLICY } from "./billing-portal-policy.ts";

export async function billingPortalConfiguration(environment: StripeEnv): Promise<string> {
  const stripe = createStripeClient(environment);
  const configurations = await stripe.billingPortal.configurations.list({ active: true, limit: 100 });
  const existing = configurations.data.find(configuration => configuration.metadata?.polyphonic_policy === "2026-12-upgrade-now-downgrade-later");
  if (existing) return existing.id;
  const lookupKeys = Object.entries(PRICE_CATALOG).filter(([, value]) => value.kind === "plan").map(([key]) => key);
  const prices = await stripe.prices.list({ lookup_keys: lookupKeys, active: true, limit: 100 });
  if (prices.data.length !== lookupKeys.length) throw new Error("billing_portal_catalog_incomplete");
  const products = new Map<string, string[]>();
  for (const price of prices.data) {
    const productId = typeof price.product === "string" ? price.product : price.product.id;
    products.set(productId, [...(products.get(productId) ?? []), price.id]);
  }
  const configuration = await stripe.billingPortal.configurations.create({
    features: { ...PORTAL_POLICY, subscription_update: {
      ...PORTAL_POLICY.subscription_update, products: [...products.entries()].map(([product, prices]) => ({ product, prices })),
    } },
    metadata: { polyphonic_policy: "2026-12-upgrade-now-downgrade-later" },
    default_return_url: "https://polyphonic.chat/settings/account",
  }, { idempotencyKey: `polyphonic-portal-${environment}-2026-12-policy` });
  return configuration.id;
}