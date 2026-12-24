export type PaymentEnvironment = "sandbox" | "live";

/**
 * Sandbox billing is strictly opt-in via server environment flag so ordinary
 * production users can never request `environment: "sandbox"` to mint free
 * sandbox wallets or pay for live OpenRouter calls with test Stripe cards.
 */
export function isSandboxBillingEnabled(): boolean {
  const denoEnv = (globalThis as { Deno?: { env?: { get(k: string): string | undefined } } }).Deno?.env;
  return (denoEnv?.get("ALLOW_SANDBOX_BILLING") ?? "").trim().toLowerCase() === "true";
}

export async function assertBillingEnvironmentAllowed(
  db: { from: (table: string) => any },
  userId: string,
  environment: PaymentEnvironment,
): Promise<{ ok: true } | { ok: false; status: 403; reason: "sandbox_disabled" }> {
  if (environment === "live") return { ok: true };
  if (!isSandboxBillingEnabled()) {
    return { ok: false, status: 403, reason: "sandbox_disabled" };
  }
  const { data: role } = await db
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("role", "admin")
    .maybeSingle();
  if (!role) {
    return { ok: false, status: 403, reason: "sandbox_disabled" };
  }
  return { ok: true };
}

export function upgradeCreditDifference(previous: number, next: number): number {
  return Math.max(0, next - previous);
}

const APP_ORIGINS = new Set(["https://polyphonic.chat", "https://www.polyphonic.chat", "https://polyphonic-v2.lovable.app"]);
const PREVIEW_ORIGIN = "https://id-preview--483efe7e-e882-4d1d-8f74-8b9b0098170f.lovable.app";

export function billingReturnOrigin(value: string | undefined, environment: PaymentEnvironment): string {
  if (!value) return "https://polyphonic.chat";
  const url = new URL(value);
  if (url.username || url.password) throw new Error("invalid_return_origin");
  const allowed = APP_ORIGINS.has(url.origin) || (environment === "sandbox" && (
    url.origin === PREVIEW_ORIGIN || url.origin === "http://localhost:8080"
  ));
  if (!allowed) throw new Error("invalid_return_origin");
  return url.origin;
}

export function billingPortalReturn(value: string | undefined, environment: PaymentEnvironment): string {
  const origin = billingReturnOrigin(value, environment);
  return `${origin}/settings/account`;
}

export interface WalletAccess {
  plan: string;
  status: string;
  current_period_end: string | null;
  founding_byok_free: boolean;
  stripe_subscription_id?: string | null;
}

export function hasPaidAccess(wallet: WalletAccess, now = Date.now()): boolean {
  const future = wallet.current_period_end !== null && new Date(wallet.current_period_end).getTime() > now;
  if (wallet.status === "canceled") return future;
  return ["active", "trialing", "past_due"].includes(wallet.status) && (wallet.current_period_end === null || future);
}

export function canPurchaseTopups(wallet: WalletAccess | null, now = Date.now()): boolean {
  return Boolean(wallet && (wallet.founding_byok_free || (
    ["line_pass", "starter", "plus", "pro"].includes(wallet.plan) && hasPaidAccess(wallet, now)
  )));
}

export function hasExistingSubscription(wallet: WalletAccess | null): boolean {
  return Boolean(wallet?.stripe_subscription_id && !["canceled", "incomplete_expired"].includes(wallet.status));
}

export interface ReceiptStatus {
  status: string;
  payment_status: string;
  checkout_status: string;
}

export function receiptState(status: ReceiptStatus | null): "pending" | "fulfilling" | "complete" | "failed" | "expired" {
  if (!status) return "pending";
  if (status.status === "failed") return "failed";
  if (status.status === "expired" || status.checkout_status === "expired") return "expired";
  const paid = ["paid", "no_payment_required"].includes(status.payment_status);
  if (paid && status.status === "complete") return "complete";
  return paid ? "fulfilling" : "pending";
}