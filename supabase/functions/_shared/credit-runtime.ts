import { normalizeModelId } from "./models.ts";
import {
  assertBillingEnvironmentAllowed,
  isSandboxBillingEnabled,
  type PaymentEnvironment,
} from "./billing-lifecycle.ts";

/**
 * Structural subset of a Supabase service-role client used by credit runtime
 * helpers. Avoids pinning a specific `@supabase/supabase-js` URL version so
 * Edge Functions on both `@2` and `@2.45.0` (and `tsc -p tsconfig.app.json`)
 * type-check cleanly.
 */
export interface CreditRuntimeAdminClient {
  from: (table: string) => any;
  rpc: (fn: string, params?: Record<string, unknown>) => PromiseLike<{ data: any; error: any }>;
  auth: {
    admin: {
      getUserById: (id: string) => PromiseLike<{ data: { user: any } | null; error: any }>;
    };
  };
}

export type InferenceBillingSource = "byok" | "account_credits";

export interface ResolvedInferenceBackend {
  ok: true;
  apiKey: string;
  billingSource: InferenceBillingSource;
  creditCost: number;
  environment: PaymentEnvironment | null;
  remainingBalance: number | null;
}

export interface RejectedInferenceBackend {
  ok: false;
  reason:
    | "anonymous_not_allowed"
    | "missing_api_key"
    | "plan_required"
    | "insufficient_credits"
    | "credit_backend_unavailable";
  message: string;
  creditsRequired?: number;
  balance?: number;
}

export type InferenceBackendResolution = ResolvedInferenceBackend | RejectedInferenceBackend;

function readEnv(name: string): string {
  if (typeof Deno === "undefined" || !Deno?.env?.get) return "";
  try {
    return (Deno.env.get(name) ?? "").trim();
  } catch {
    return "";
  }
}

/**
 * Determine the billing environment for an incoming request.
 * Defaults strictly to "live" in production; never trusts caller Origin or
 * Stripe key presence. Returns "sandbox" ONLY when BOTH server opt-in flags
 * (`ALLOW_SANDBOX_BILLING="true"` and `BILLING_DEFAULT_ENVIRONMENT="sandbox"`)
 * are explicitly set, and callers must still enforce admin authorization via
 * `assertBillingEnvironmentAllowed`.
 */
export function resolveBillingEnvironment(_req?: Request): PaymentEnvironment {
  if (!isSandboxBillingEnabled()) return "live";
  const configured = readEnv("BILLING_DEFAULT_ENVIRONMENT").toLowerCase();
  if (configured === "sandbox") return "sandbox";
  return "live";
}

/**
 * Credit cost per turn for a model when running on Polyphonic account credits.
 * Mirrors Polyphonic's existing pricing (Sonnet 5.5 = 1, Opus 5.5 = 2) and extends
 * cleanly across all frontier models so credit users enjoy every app feature.
 */
export function creditCostForModel(modelId: string | null | undefined): number {
  const normalized = (normalizeModelId(modelId) || String(modelId || "")).trim().toLowerCase();
  if (!normalized) return 1;

  // High-cost Pro tiers
  if (
    normalized.includes("gpt-6.2-astra-pro") ||
    normalized.includes("gpt-6.2-sol-pro") ||
    normalized.includes("gpt-6.1-terra-pro") ||
    normalized.includes("gpt-5.5-pro") ||
    normalized.includes("gpt-5.4-pro") ||
    normalized.includes("gpt-5.2-pro") ||
    normalized.includes("gpt-5-pro")
  ) {
    return 3;
  }

  // Economy / fast / standard 1-credit models (matches sonnet-5.5 = 1)
  if (
    normalized.includes("sonnet") ||
    normalized.includes("haiku") ||
    normalized.includes("flash") ||
    normalized.includes("mini") ||
    normalized.includes("nano") ||
    normalized.includes("lite") ||
    normalized.includes("scout") ||
    normalized.includes("ember") ||
    normalized.includes("small") ||
    normalized.includes("medium") ||
    normalized.includes("luna") ||
    normalized.includes("hydrogen") ||
    normalized.includes("gemma") ||
    normalized.includes("kimi-k2") ||
    normalized.includes("deepseek-v3") ||
    normalized.includes("qwen3-coder") ||
    normalized.includes("codestral") ||
    normalized.includes("gpt-chat-latest")
  ) {
    return 1;
  }

  // Frontier flagship models (Opus, Fable, GPT-6, Gemini 4 Neon/Carbon/Argon, Grok 4.x, etc.)
  if (
    normalized.includes("opus") ||
    normalized.includes("fable") ||
    normalized.includes("gpt-6") ||
    normalized.includes("gpt-5.5") ||
    normalized.includes("gpt-5.4") ||
    normalized.includes("gemini-4") ||
    normalized.includes("gemini-3.1-pro") ||
    normalized.includes("gemini-2.5-pro") ||
    normalized.includes("grok-4") ||
    normalized.includes("kimi-k3") ||
    normalized.includes("deepseek-v4-pro") ||
    normalized.includes("deepseek-r1") ||
    normalized.includes("qwen4-max") ||
    normalized.includes("qwen3.8-max") ||
    normalized.includes("glm-5.4") ||
    normalized.includes("mistral-large") ||
    normalized.includes("minimax-m4") ||
    normalized.includes("muse-wonder")
  ) {
    return 2;
  }

  return 1;
}

export function isAnonymousAuthUser(user: unknown): boolean {
  const u = (user || {}) as {
    is_anonymous?: boolean;
    app_metadata?: { provider?: string; providers?: string[] };
  };
  return (
    u.is_anonymous === true ||
    u.app_metadata?.provider === "anonymous" ||
    (Array.isArray(u.app_metadata?.providers) && u.app_metadata.providers.includes("anonymous"))
  );
}

/**
 * Resolve how an inference turn owned by `ownerUserId` should be funded:
 *  1. Personal OpenRouter BYOK key if connected (0 Polyphonic credits charged).
 *  2. Otherwise, Polyphonic account credits (trial, Starter/Plus/Pro, top-ups,
 *     or Founding/MNEMOS holder credit balance) backed by the server key — strictly
 *     blocking anonymous sessions and insufficient balances BEFORE calling upstream.
 */
export async function resolveOwnerInferenceBackend(
  admin: CreditRuntimeAdminClient,
  opts: {
    ownerUserId: string;
    modelId: string;
    req?: Request;
    participantLabel?: string;
    isOwnerSelf?: boolean;
  },
): Promise<InferenceBackendResolution> {
  const { ownerUserId, modelId, req, participantLabel = "This mind", isOwnerSelf = true } = opts;

  const { data: apiKeyData, error: keyError } = await admin.rpc("decrypt_user_api_key", {
    p_user_id: ownerUserId,
  });
  if (keyError) throw keyError;

  const userKey = typeof apiKeyData === "string" ? apiKeyData.trim() : "";
  if (userKey) {
    return {
      ok: true,
      apiKey: userKey,
      billingSource: "byok",
      creditCost: 0,
      environment: null,
      remainingBalance: null,
    };
  }

  // Verify the billed owner is a real registered account (never an anonymous guest).
  const { data: ownerAuth, error: ownerAuthError } = await admin.auth.admin.getUserById(ownerUserId);
  if (ownerAuthError || !ownerAuth?.user || isAnonymousAuthUser(ownerAuth.user)) {
    return {
      ok: false,
      reason: "anonymous_not_allowed",
      message: "Sign in with a Polyphonic account to use credits or connect an OpenRouter key.",
    };
  }

  const platformKey = readEnv("OPENROUTER_API_KEY");
  if (!platformKey) {
    return {
      ok: false,
      reason: "missing_api_key",
      message: isOwnerSelf
        ? "Connect an OpenRouter key or add account credits in Settings to run this mind."
        : "The owner has not connected an OpenRouter key or enabled account credits.",
    };
  }

  const creditCost = creditCostForModel(modelId);
  let environment = resolveBillingEnvironment(req);
  if (environment === "sandbox") {
    const sandboxCheck = await assertBillingEnvironmentAllowed(admin, ownerUserId, "sandbox");
    if (!sandboxCheck.ok) {
      environment = "live";
    }
  }

  const { data: creditCheckRows, error: checkError } = await admin.rpc("billing_check_user_credits", {
    p_user_id: ownerUserId,
    p_environment: environment,
    p_min_cost: creditCost,
  });

  if (checkError) {
    console.warn("[credit-runtime] billing_check_user_credits unavailable:", checkError.message);
    return {
      ok: false,
      reason: "missing_api_key",
      message: isOwnerSelf
        ? "Connect an OpenRouter key or add account credits in Settings before replying."
        : "The owner has not connected an OpenRouter key.",
    };
  }

  const row = Array.isArray(creditCheckRows)
    ? (creditCheckRows[0] as {
      ok?: boolean;
      total_balance?: number;
      topup_balance?: number;
      has_access?: boolean;
    } | undefined)
    : (creditCheckRows as {
      ok?: boolean;
      total_balance?: number;
      topup_balance?: number;
      has_access?: boolean;
    } | null);

  const totalBalance = typeof row?.total_balance === "number" ? row.total_balance : 0;
  if (!row?.ok) {
    if (row?.has_access === false) {
      return {
        ok: false,
        reason: "plan_required",
        creditsRequired: creditCost,
        balance: totalBalance,
        message: isOwnerSelf
          ? totalBalance > 0
            ? `${participantLabel} needs an active Polyphonic plan to use your ${totalBalance} credit${totalBalance === 1 ? "" : "s"}. Reactivate your plan or connect an OpenRouter key in Settings.`
            : `${participantLabel} needs an active Polyphonic plan or an OpenRouter key in Settings to reply.`
          : `${participantLabel}'s owner does not have an active plan or OpenRouter key connected.`,
      };
    }
    return {
      ok: false,
      reason: "insufficient_credits",
      creditsRequired: creditCost,
      balance: totalBalance,
      message: isOwnerSelf
        ? `${participantLabel} needs ${creditCost} credit${creditCost === 1 ? "" : "s"} (you have ${totalBalance}). Add credits or connect an OpenRouter key in Settings.`
        : `${participantLabel}'s owner is out of credits and has no OpenRouter key connected.`,
    };
  }

  return {
    ok: true,
    apiKey: platformKey,
    billingSource: "account_credits",
    creditCost,
    environment,
    remainingBalance: totalBalance,
  };
}

export interface CreditDebitOutcome {
  ok: boolean;
  charged: number;
  remainingBalance: number | null;
  alreadyCharged: boolean;
}

/**
 * Atomically and idempotently charge account credits AFTER a reply succeeds.
 * Safe on retries (deduplicated by `turnId` in `billing_ledger`).
 */
export async function chargeOwnerCredits(
  admin: CreditRuntimeAdminClient,
  opts: {
    ownerUserId: string;
    environment: PaymentEnvironment;
    turnId: string;
    cost: number;
    breakdown: Record<string, unknown>;
  },
): Promise<CreditDebitOutcome> {
  const { data, error } = await admin.rpc("billing_debit_user_credits", {
    p_user_id: opts.ownerUserId,
    p_environment: opts.environment,
    p_turn_id: opts.turnId,
    p_cost: opts.cost,
    p_breakdown: opts.breakdown,
  });
  if (error) {
    console.error("[credit-runtime] billing_debit_user_credits failed:", error.message);
    return { ok: false, charged: 0, remainingBalance: null, alreadyCharged: false };
  }
  const row = Array.isArray(data)
    ? (data[0] as { ok?: boolean; already_charged?: boolean; charged?: number; remaining_balance?: number } | undefined)
    : (data as { ok?: boolean; already_charged?: boolean; charged?: number; remaining_balance?: number } | null);

  return {
    ok: Boolean(row?.ok),
    charged: typeof row?.charged === "number" ? row.charged : 0,
    remainingBalance: typeof row?.remaining_balance === "number" ? row.remaining_balance : null,
    alreadyCharged: Boolean(row?.already_charged),
  };
}
