import { supabase } from "@/integrations/supabase/client";
import { getStripeEnvironment } from "@/lib/stripe";
import { billingErrorReason } from "@/lib/billingErrors";

export type BillingInterval = "month" | "year";
export type BillingPlanId = "none" | "trial" | "line_pass" | "starter" | "plus" | "pro";
export type BillingPriceId =
  | "line_pass_monthly"
  | "line_pass_yearly"
  | "starter_monthly"
  | "starter_yearly"
  | "plus_monthly"
  | "plus_yearly"
  | "pro_monthly"
  | "pro_yearly"
  | "topup_500"
  | "topup_1000";

export interface BillingLedgerItem {
  id: string;
  entry_kind: "trial_grant" | "monthly_grant" | "topup" | "debit" | "merge";
  payment_source: "stripe" | "solana_mnemos" | "promo";
  credits: number;
  monthly_delta: number;
  topup_delta: number;
  breakdown: Record<string, unknown>;
  created_at: string;
}

export interface BillingAccountSummary {
  ok: true;
  environment: "sandbox" | "live";
  has_wallet: boolean;
  plan: BillingPlanId;
  status: string;
  monthly_balance: number;
  topup_balance: number;
  total_balance: number;
  founding_byok_free: boolean;
  byok_source: string;
  byok_allowed: boolean;
  current_period_end: string | null;
  next_credit_grant_at: string | null;
  cancel_at_period_end: boolean;
  has_active_subscription: boolean;
  can_buy_topups: boolean;
  has_stripe_customer: boolean;
  default_model: string;
  ledger: BillingLedgerItem[];
  ledger_next_cursor?: string | null;
  monthly_allowance?: number;
  credit_chat_available?: boolean;
}

export interface PlanOption {
  id: Exclude<BillingPlanId, "none" | "trial">;
  name: string;
  monthlyPrice: string;
  yearlyPrice: string;
  monthlyPriceId: BillingPriceId;
  yearlyPriceId: BillingPriceId;
  creditsLabel: string;
  detail: string;
}

export const BILLING_PLANS: readonly PlanOption[] = [
  {
    id: "line_pass",
    name: "Line Pass",
    monthlyPrice: "$5/mo",
    yearlyPrice: "$49/yr",
    monthlyPriceId: "line_pass_monthly",
    yearlyPriceId: "line_pass_yearly",
    creditsLabel: "No monthly credits included",
    detail: "Your own key, with memory and conversations across Polyphonic and iMessage. Pay your AI provider directly for usage.",
  },
  {
    id: "starter",
    name: "Starter",
    monthlyPrice: "$10/mo",
    yearlyPrice: "$100/yr",
    monthlyPriceId: "starter_monthly",
    yearlyPriceId: "starter_yearly",
    creditsLabel: "300 credits / mo",
    detail: "Frontier intelligence for a thoughtful start. Included credits for conversations across Polyphonic and iMessage, with no key needed.",
  },
  {
    id: "plus",
    name: "Plus",
    monthlyPrice: "$20/mo",
    yearlyPrice: "$200/yr",
    monthlyPriceId: "plus_monthly",
    yearlyPriceId: "plus_yearly",
    creditsLabel: "700 credits / mo",
    detail: "Frontier intelligence for everyday thinking. More included credits for ongoing conversations across Polyphonic and iMessage, with no key needed.",
  },
  {
    id: "pro",
    name: "Pro",
    monthlyPrice: "$50/mo",
    yearlyPrice: "$500/yr",
    monthlyPriceId: "pro_monthly",
    yearlyPriceId: "pro_yearly",
    creditsLabel: "1,800 credits / mo",
    detail: "Frontier intelligence with our largest credit allowance. More room for deeper conversations across Polyphonic and iMessage, with no key needed.",
  },
] as const;

export const BILLING_SHARED_BENEFITS = [
  "Polyphonic web + iMessage",
  "Mnemos long-term memory",
  "Bring your own key on any plan",
  "Flexible credit top-ups",
] as const;

export const TOPUP_PACKS: readonly { id: BillingPriceId; credits: number; price: string }[] = [
  { id: "topup_500", credits: 500, price: "$15" },
  { id: "topup_1000", credits: 1000, price: "$25" },
] as const;

export function formatPlanLabel(plan: BillingPlanId, foundingByokFree = false): string {
  if (plan === "line_pass") return "Line Pass";
  if (plan === "starter") return "Starter";
  if (plan === "plus") return "Plus";
  if (plan === "pro") return "Pro";
  if (plan === "trial") return foundingByokFree ? "Founding 50" : "Trial";
  return "No plan";
}

export function formatStatusLabel(status: string, cancelAtPeriodEnd: boolean): string {
  if (status === "active" && cancelAtPeriodEnd) return "Canceling at period end";
  if (status === "active") return "Active";
  if (status === "trialing" || status === "trial") return "Trial";
  if (status === "past_due") return "Payment past due";
  if (status === "canceled") return "Canceled";
  if (status === "unpaid") return "Unpaid";
  return "Not subscribed";
}

export function formatLedgerLabel(item: BillingLedgerItem): string {
  if (item.entry_kind === "trial_grant") return "Starter credits";
  if (item.entry_kind === "monthly_grant") return "Monthly allowance refresh";
  if (item.entry_kind === "topup") return "Credit top-up";
  if (item.entry_kind === "merge") return "Linked wallet merged";
  if (item.entry_kind === "debit" && item.breakdown?.refund === true) {
    return item.breakdown?.dispute === true ? "Payment dispute adjustment" : "Refunded credit adjustment";
  }
  const model = typeof item.breakdown?.model === "string" ? item.breakdown.model : null;
  return model ? `Reply (${model})` : "Message usage";
}

export function formatBillingDate(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export async function fetchBillingSummary(): Promise<BillingAccountSummary> {
  const { data, error } = await supabase.functions.invoke<BillingAccountSummary | { ok: false; reason?: string }>(
    "billing-account",
    { body: { action: "summary", environment: getStripeEnvironment() } },
  );
  if (error || !data || !data.ok) {
    throw new Error("Could not load your subscription and credit balance.");
  }
  return data;
}

export async function startBillingCheckout(priceId: BillingPriceId, quantity = 1): Promise<{ checkout_path: string }> {
  const { data, error } = await supabase.functions.invoke<
    { ok: true; checkout_path: string } | { ok: false; reason?: string }
  >("billing-account", {
    body: { action: "checkout", environment: getStripeEnvironment(), price_id: priceId, quantity, return_origin: window.location.origin },
  });
  if (error || !data || !data.ok) {
    const reason = await billingErrorReason(error, data);
    if (reason === "topup_requires_active_plan") {
      throw new Error("Top-ups require Line Pass or an active plan.");
    }
    if (reason === "use_portal_to_change_plan") {
      throw new Error("Use Manage subscription to switch plans cleanly.");
    }
    if (reason === "subscription_checkout_in_progress") throw new Error("Another subscription checkout is open. Finish it, or wait for its link to expire.");
    throw new Error("Could not start checkout. Please try again.");
  }
  return { checkout_path: data.checkout_path };
}

export async function fetchBillingActivity(beforeId: string): Promise<{ ledger: BillingLedgerItem[]; next_cursor: string | null }> {
  const { data, error } = await supabase.functions.invoke("billing-account", { body: { action: "activity", environment: getStripeEnvironment(), before_id: beforeId } });
  if (error || !data?.ok) throw new Error("Could not load older credit activity.");
  return data;
}

export async function openBillingPortal(returnUrl?: string): Promise<string> {
  const { data, error } = await supabase.functions.invoke<
    { ok: true; portal_url: string } | { ok: false; reason?: string }
  >("billing-account", {
    body: {
      action: "portal",
      environment: getStripeEnvironment(),
      ...(returnUrl ? { return_url: returnUrl } : {}),
    },
  });
  if (error || !data || !data.ok) {
    throw new Error("Could not open the billing portal. You need an active or past subscription first.");
  }
  return data.portal_url;
}