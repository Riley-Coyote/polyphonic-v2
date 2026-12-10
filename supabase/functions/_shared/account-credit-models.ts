export const ACCOUNT_CREDIT_MODELS = {
  "sonnet-5.5": { id: "anthropic/claude-sonnet-5.5", credits: 1, name: "Sonnet 5.5" },
  "opus-5.5": { id: "anthropic/claude-opus-5.5", credits: 2, name: "Opus 5.5" },
} as const;
export type AccountCreditModel = keyof typeof ACCOUNT_CREDIT_MODELS;
export function completedCreditReply(value: unknown): string | null {
  if (!value || typeof value !== "object" || !("choices" in value) || !Array.isArray(value.choices)) return null;
  const choice = value.choices[0];
  if (!choice || !["stop", "length"].includes(choice.finish_reason) || typeof choice.message?.content !== "string") return null;
  const content = choice.message.content.trim();
  return content ? content : null;
}