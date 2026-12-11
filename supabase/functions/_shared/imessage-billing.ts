export const BILLING_APP_URL = "https://polyphonic.chat";
export const BILLING_MESSAGES_NUMBER = "+14158234581";

export const PRICE_CATALOG = {
  line_pass_monthly: { kind: "plan", plan: "line_pass", credits: 0, interval: "month" },
  line_pass_yearly: { kind: "plan", plan: "line_pass", credits: 0, interval: "year" },
  starter_monthly: { kind: "plan", plan: "starter", credits: 300, interval: "month" },
  starter_yearly: { kind: "plan", plan: "starter", credits: 300, interval: "year" },
  plus_monthly: { kind: "plan", plan: "plus", credits: 700, interval: "month" },
  plus_yearly: { kind: "plan", plan: "plus", credits: 700, interval: "year" },
  pro_monthly: { kind: "plan", plan: "pro", credits: 1800, interval: "month" },
  pro_yearly: { kind: "plan", plan: "pro", credits: 1800, interval: "year" },
  topup_500: { kind: "topup", plan: null, credits: 500, interval: null },
  topup_1000: { kind: "topup", plan: null, credits: 1000, interval: null },
} as const;

export type BillingPriceId = keyof typeof PRICE_CATALOG;
export type BillingEnvironment = "sandbox" | "live";

export interface DebitBreakdown {
  model: "sonnet-5.5" | "opus-5.5";
  replying_minds?: number;
  heavy_turn?: boolean;
  voice?: "none" | "openai_tts" | "elevenlabs";
  ai_images?: number;
}

export function calculateDebitCost(input: DebitBreakdown): number {
  const minds = input.replying_minds ?? 1;
  const modelCredits = input.model === "opus-5.5" ? 2 : 1;
  const perMind = modelCredits + (input.heavy_turn ? 1 : 0);
  const voice = input.voice === "elevenlabs" ? 2 : input.voice === "openai_tts" ? 1 : 0;
  return (perMind * minds) + voice + ((input.ai_images ?? 0) * 2);
}

export function defaultModelForPlan(plan: string): "opus-5.5" | "sonnet-5.5" {
  return plan === "starter" || plan === "plus" ? "sonnet-5.5" : "opus-5.5";
}

export function isOpaqueIMessageAccountId(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value)
    && !/^\+?[0-9][0-9 .()\-]{5,}$/.test(value);
}

export function messagesConnectUrl(): string {
  return `sms:${BILLING_MESSAGES_NUMBER}?&body=CONNECT`;
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function timingSafeSecretEqual(received: string, expected: string): Promise<boolean> {
  if (!received || !expected) return false;
  const [left, right] = await Promise.all([sha256Hex(received), sha256Hex(expected)]);
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

export function newCheckoutToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
