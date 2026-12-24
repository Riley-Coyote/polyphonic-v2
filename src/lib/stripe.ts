import type { Stripe } from "@stripe/stripe-js";

export type StripeEnv = "sandbox" | "live";
const clientToken = import.meta.env.VITE_PAYMENTS_CLIENT_TOKEN;

export function getStripeEnvironmentSafe(): StripeEnv | null {
  if (clientToken?.startsWith("pk_test_")) return "sandbox";
  if (clientToken?.startsWith("pk_live_")) return "live";
  return null;
}

export function isStripeConfigured(): boolean {
  return getStripeEnvironmentSafe() !== null;
}

function paymentsEnvironment(): StripeEnv {
  const env = getStripeEnvironmentSafe();
  if (env) return env;
  throw new Error("Stripe payments are not configured for this build.");
}

let stripePromise: Promise<Stripe | null> | null = null;

function loadStripeLazily(publishableKey: string): Promise<Stripe | null> {
  // Use the side-effect-free `/pure` entrypoint via dynamic import so reading
  // `getStripeEnvironment()` on `/chat` never injects `https://js.stripe.com/v3`.
  return import("@stripe/stripe-js/pure")
    .then(({ loadStripe }) => loadStripe(publishableKey))
    .catch((err) => {
      stripePromise = null;
      throw err;
    });
}

export function getStripeSafe(): Promise<Stripe | null> | null {
  if (!getStripeEnvironmentSafe() || !clientToken) return null;
  if (!stripePromise) {
    stripePromise = loadStripeLazily(clientToken);
  }
  return stripePromise;
}

export function getStripe(): Promise<Stripe | null> {
  if (!stripePromise) {
    paymentsEnvironment();
    stripePromise = loadStripeLazily(clientToken as string);
  }
  return stripePromise;
}

export function getStripeEnvironment(): StripeEnv {
  return paymentsEnvironment();
}
