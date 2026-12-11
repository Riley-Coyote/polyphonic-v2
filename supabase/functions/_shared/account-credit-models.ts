export const ACCOUNT_CREDIT_MODELS = {
  "sonnet-5.5": { id: "anthropic/claude-sonnet-5.5", credits: 1, name: "Sonnet 5.5" },
  "opus-5.5": { id: "anthropic/claude-opus-5.5", credits: 2, name: "Opus 5.5" },
} as const;
export type AccountCreditModel = keyof typeof ACCOUNT_CREDIT_MODELS;
export function creditRequestBudget(pricing: { prompt?: string; completion?: string }): number {
  const prompt = Number(pricing.prompt);
  const completion = Number(pricing.completion);
  if (!Number.isFinite(prompt) || !Number.isFinite(completion) || prompt < 0 || completion < 0) return Infinity;
  // Conservative Unicode/context bound plus the maximum reply, not a customer charge.
  return prompt * 40960 * 4 + completion * 1024;
}
export function completedCreditReply(value: unknown): string | null {
  if (!value || typeof value !== "object" || !("choices" in value) || !Array.isArray(value.choices)) return null;
  const choice = value.choices[0];
  if (!choice || !["stop", "length"].includes(choice.finish_reason) || typeof choice.message?.content !== "string") return null;
  const content = choice.message.content.trim();
  return content ? content : null;
}