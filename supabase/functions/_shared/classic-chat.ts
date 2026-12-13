import { resolveModelMindId } from "./model-minds.ts";

export type ChatRuntimeMode = "classic" | "agent";

/**
 * @deprecated Retired cross-model shared memory pool. Models now own isolated
 * per-model-line Mnemos identities (e.g. `model-claude-opus`, `model-gpt-astra`)
 * so memories stay strictly in each model's own handwriting without decoherence.
 */
export const CLASSIC_SHARED_MEMORY_AGENT_ID = "classic:shared";

export function normalizeChatRuntimeMode(
  value: unknown,
  fallback: ChatRuntimeMode = "classic",
): ChatRuntimeMode {
  return value === "agent" || value === "classic" ? value : fallback;
}

export function getModelFamily(modelId: string | null | undefined): string {
  const provider = String(modelId || "openrouter/model").split("/")[0]?.toLowerCase() || "openrouter";
  return provider.replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "") || "openrouter";
}

/**
 * Returns the isolated Model-Mind Mnemos scope for a direct model conversation.
 * Strictly returns ONLY that model line's own persistent mind ID — never a
 * cross-model shared pool — so every model recalls only memories written in its
 * own voice and handwriting.
 */
export function getClassicMemoryAgentIds(modelId: string | null | undefined): string[] {
  return [resolveModelMindId(String(modelId || "openrouter/model"))];
}

export function buildClassicChatSystemPrompt(input: {
  selectedModel: string;
  mindName?: string;
  customPrompt?: string;
  continuityBridge?: string;
  continuityNote?: string;
  hypomnemaBlock?: string;
  functionalMemoryBlock?: string;
  mnemosBlock?: string;
  projectContextBlock?: string;
}): string {
  const memoryBlocks = [
    input.continuityBridge,
    input.continuityNote,
    input.hypomnemaBlock,
    input.functionalMemoryBlock,
    input.mnemosBlock,
    input.projectContextBlock,
  ].filter((block) => typeof block === "string" && block.trim().length > 0);

  const displayName = (input.mindName || "").trim() || input.selectedModel;
  const customInstructions = (input.customPrompt || "").trim();

  return [
    `You are ${displayName} (${input.selectedModel}), responding in Polyphonic.`,
    "",
    customInstructions
      ? customInstructions
      : "Answer the user's message naturally in your own voice, with no invented companion persona, no journal or observer narration, and no mention of hidden memory systems unless the user directly asks how the app works.",
    "Any continuity notes below are your own past reflections and memories written in your own words. Use them naturally only when they help the answer, without over-explaining or volunteering unrelated personal details.",
    "When the user asks you to check with, consult, or get a second opinion from another frontier model or a companion (like Luca or Anima), you can weave their consulted reply directly into your answer.",
    memoryBlocks.length > 0 ? "\nYour continuity context:\n" + memoryBlocks.join("\n\n") : "",
  ].filter(Boolean).join("\n");
}
