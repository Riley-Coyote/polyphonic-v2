import { getModelLabel, REASONING_MODELS } from "./models.ts";

export const BUILT_IN_COMPANION_IDS = ["luca", "anima", "vektor"] as const;
export type BuiltInCompanionId = (typeof BUILT_IN_COMPANION_IDS)[number];

export const MODEL_PARTICIPANT_PREFIX = "model:";

const MODEL_SLUG_RE = /^[a-z0-9][a-z0-9._-]{0,40}\/[a-z0-9][a-z0-9._:-]{0,80}$/i;

export const MODEL_FRIENDLY_ALIASES: Record<string, string> = {
  // OpenAI
  gpt: "openai/gpt-6.3-astra",
  chatgpt: "openai/gpt-6.3-astra",
  openai: "openai/gpt-6.3-astra",
  "gpt-6": "openai/gpt-6.3-astra",
  "gpt-6.3": "openai/gpt-6.3-astra",
  "gpt-6.3-astra": "openai/gpt-6.3-astra",
  "gpt63": "openai/gpt-6.3-astra",
  astra: "openai/gpt-6.3-astra",
  "gpt-6.2": "openai/gpt-6.2-astra",
  "gpt-6.2-astra": "openai/gpt-6.2-astra",
  "gpt-6.2-sol": "openai/gpt-6.2-sol",
  "gpt-5.5": "openai/gpt-5.5",
  "gpt-5.4": "openai/gpt-5.4",
  // Anthropic
  claude: "anthropic/claude-opus-5.5",
  anthropic: "anthropic/claude-opus-5.5",
  opus: "anthropic/claude-opus-5.5",
  "claude-opus": "anthropic/claude-opus-5.5",
  "claude-opus-5.5": "anthropic/claude-opus-5.5",
  fable: "anthropic/claude-fable-5.2",
  "claude-fable": "anthropic/claude-fable-5.2",
  "claude-fable-5.2": "anthropic/claude-fable-5.2",
  sonnet: "anthropic/claude-sonnet-5.5",
  "claude-sonnet": "anthropic/claude-sonnet-5.5",
  "claude-sonnet-5.5": "anthropic/claude-sonnet-5.5",
  haiku: "anthropic/claude-haiku-5.5",
  "claude-haiku": "anthropic/claude-haiku-5.5",
  // Google
  gemini: "google/gemini-4-neon",
  google: "google/gemini-4-neon",
  "gemini-4": "google/gemini-4-neon",
  "gemini-4-neon": "google/gemini-4-neon",
  neon: "google/gemini-4-neon",
  "gemini-4-carbon": "google/gemini-4-carbon",
  carbon: "google/gemini-4-carbon",
  "gemini-4-argon": "google/gemini-4-argon",
  argon: "google/gemini-4-argon",
  "gemini-4-hydrogen": "google/gemini-4-hydrogen",
  gemma: "google/gemma-4-31b-it",
  // xAI
  grok: "x-ai/grok-4.7",
  xai: "x-ai/grok-4.7",
  "grok-4": "x-ai/grok-4.7",
  "grok-4.7": "x-ai/grok-4.7",
  "grok-4.6": "x-ai/grok-4.6",
  // Moonshot (Kimi)
  kimi: "moonshotai/kimi-k3.1-pro",
  moonshot: "moonshotai/kimi-k3.1-pro",
  "kimi-k3": "moonshotai/kimi-k3",
  "kimi-k3.1": "moonshotai/kimi-k3.1-pro",
  "kimi-k3.1-pro": "moonshotai/kimi-k3.1-pro",
  "kimi-k2.6": "moonshotai/kimi-k2.6",
  // DeepSeek
  deepseek: "deepseek/deepseek-v4-pro",
  "deepseek-v4": "deepseek/deepseek-v4-pro",
  "deepseek-v4-pro": "deepseek/deepseek-v4-pro",
  "deepseek-r1": "deepseek/deepseek-r1-0528",
  // Qwen
  qwen: "qwen/qwen4-max",
  qwen4: "qwen/qwen4-max",
  "qwen4-max": "qwen/qwen4-max",
  // Meta
  llama: "meta-llama/llama-4-maverick",
  meta: "meta/muse-wonder",
  muse: "meta/muse-wonder",
  "muse-wonder": "meta/muse-wonder",
  // Z.ai / Mistral / MiniMax
  glm: "z-ai/glm-5.4",
  "glm-5.4": "z-ai/glm-5.4",
  mistral: "mistralai/mistral-large-4-0",
  "mistral-large": "mistralai/mistral-large-4-0",
  codestral: "mistralai/codestral-2508",
  minimax: "minimax/minimax-m4",
  "minimax-m4": "minimax/minimax-m4",
};

const EXTRA_MODEL_LABELS: Record<string, string> = {
  "openai/gpt-chat-latest": "GPT Chat Latest",
  "google/gemma-4-31b-it": "Gemma 4 31B",
  "google/gemma-4-26b-a4b-it": "Gemma 4 26B A4B",
  "moonshotai/kimi-k2.7-code": "Kimi K2.7 Code",
  "moonshotai/kimi-k2.6": "Kimi K2.6",
  "moonshotai/kimi-k2.5": "Kimi K2.5",
  "deepseek/deepseek-v3.2": "DeepSeek V3.2",
  "deepseek/deepseek-r1-0528": "DeepSeek R1",
  "qwen/qwen3-coder-next": "Qwen3 Coder Next",
  "meta-llama/llama-4-maverick": "Llama 4 Maverick",
  "meta-llama/llama-4-scout": "Llama 4 Scout",
  "mistralai/codestral-2508": "Codestral",
  "minimax/minimax-m3": "MiniMax M3",
};

export function isBuiltInCompanion(id: string | null | undefined): id is BuiltInCompanionId {
  const normalized = String(id || "").trim().toLowerCase();
  return normalized === "luca" || normalized === "anima" || normalized === "vektor";
}

export function isModelParticipantId(id: string | null | undefined): boolean {
  return typeof id === "string" && id.trim().toLowerCase().startsWith(MODEL_PARTICIPANT_PREFIX);
}

export function extractModelIdFromParticipant(id: string): string | null {
  const trimmed = id.trim();
  if (!trimmed.toLowerCase().startsWith(MODEL_PARTICIPANT_PREFIX)) return null;
  const rest = trimmed.slice(MODEL_PARTICIPANT_PREFIX.length).trim();
  return isValidOpenRouterModelSlug(rest) ? rest : null;
}

export function makeModelParticipantId(modelId: string): string {
  return `${MODEL_PARTICIPANT_PREFIX}${modelId.trim()}`;
}

export function isValidOpenRouterModelSlug(value: string): boolean {
  return MODEL_SLUG_RE.test(value.trim());
}

export function getFriendlyModelLabel(modelId: string): string {
  const clean = modelId.trim();
  if (REASONING_MODELS[clean]?.label) return REASONING_MODELS[clean].label;
  if (EXTRA_MODEL_LABELS[clean]) return EXTRA_MODEL_LABELS[clean];
  return getModelLabel(clean);
}

export function formatConsultActorLabel(raw: string | null | undefined): string {
  const clean = String(raw || "").trim();
  if (!clean) return "Luca";
  const lower = clean.toLowerCase();
  if (lower === "luca") return "Luca";
  if (lower === "anima") return "Anima";
  if (lower === "vektor") return "Vektor";
  if (lower.startsWith(MODEL_PARTICIPANT_PREFIX)) {
    return getFriendlyModelLabel(clean.slice(MODEL_PARTICIPANT_PREFIX.length));
  }
  if (isValidOpenRouterModelSlug(clean)) {
    return getFriendlyModelLabel(clean);
  }
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

function normalizeLookupKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^@+/, "")
    .replace(/^model:/, "")
    .replace(/[^a-z0-9./\s_-]/g, "")
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export function resolveModelReference(raw: string | null | undefined): { modelId: string; label: string } | null {
  const trimmed = String(raw || "").trim().replace(/^@+/, "");
  if (!trimmed) return null;

  const withoutPrefix = trimmed.toLowerCase().startsWith(MODEL_PARTICIPANT_PREFIX)
    ? trimmed.slice(MODEL_PARTICIPANT_PREFIX.length).trim()
    : trimmed;

  if (isValidOpenRouterModelSlug(withoutPrefix)) {
    const exactKey = Object.keys(REASONING_MODELS).find((k) => k.toLowerCase() === withoutPrefix.toLowerCase());
    const modelId = exactKey || withoutPrefix;
    return { modelId, label: getFriendlyModelLabel(modelId) };
  }

  const key = normalizeLookupKey(withoutPrefix);
  const compactKey = key.replace(/\./g, "");

  if (MODEL_FRIENDLY_ALIASES[key]) {
    const modelId = MODEL_FRIENDLY_ALIASES[key];
    return { modelId, label: getFriendlyModelLabel(modelId) };
  }
  if (MODEL_FRIENDLY_ALIASES[compactKey]) {
    const modelId = MODEL_FRIENDLY_ALIASES[compactKey];
    return { modelId, label: getFriendlyModelLabel(modelId) };
  }

  // Exact or close match against catalog labels and slugs
  for (const [modelId, meta] of Object.entries(REASONING_MODELS)) {
    const labelKey = normalizeLookupKey(meta.label);
    const slugTail = normalizeLookupKey(modelId.split("/").pop() || modelId);
    if (labelKey === key || labelKey.replace(/\./g, "") === compactKey || slugTail === key || slugTail.replace(/\./g, "") === compactKey) {
      return { modelId, label: meta.label };
    }
  }
  for (const [modelId, label] of Object.entries(EXTRA_MODEL_LABELS)) {
    const labelKey = normalizeLookupKey(label);
    const slugTail = normalizeLookupKey(modelId.split("/").pop() || modelId);
    if (labelKey === key || labelKey.replace(/\./g, "") === compactKey || slugTail === key) {
      return { modelId, label };
    }
  }

  return null;
}

const PEER_NAME_PATTERN =
  "anima|vektor|luca|claude|opus|fable|sonnet|haiku|gpt(?:[-\\s]?\\d(?:\\.\\d)?)?|chatgpt|openai|astra|gemini(?:[-\\s]?\\d(?:\\.\\d)?)?|grok(?:[-\\s]?\\d(?:\\.\\d)?)?|kimi(?:[-\\s]?k\\d(?:\\.\\d)?)?|deepseek|qwen(?:\\d)?|glm|mistral|minimax|llama|muse|another\\s+(?:model|agent|companion)";

const PEER_CONSULT_PATTERNS: readonly RegExp[] = [
  new RegExp(`\\b(?:ask|consult|check\\s+with|check\\s+in\\s+with|get\\s+(?:a\\s+)?(?:second\\s+opinion|take|perspective|read|input|thoughts?)\\s+from|bounce\\s+(?:this|it)\\s+off|run\\s+(?:this|it)\\s+by|have|let)\\s+@?(?:${PEER_NAME_PATTERN})\\b`, "i"),
  new RegExp(`\\bwhat\\s+(?:does|would|do)\\s+@?(?:${PEER_NAME_PATTERN})\\s+(?:think|say|recommend|suggest|make\\s+of)\\b`, "i"),
  new RegExp(`\\bsee\\s+what\\s+@?(?:${PEER_NAME_PATTERN})\\s+(?:thinks|says|has\\s+to\\s+say)\\b`, "i"),
  new RegExp(`\\bask\\s+(?:another\\s+)?(?:model|agent|companion)\\b`, "i"),
];

export function looksLikePeerConsultRequest(text: string): boolean {
  const clean = text.trim();
  if (!clean) return false;
  return PEER_CONSULT_PATTERNS.some((pattern) => pattern.test(clean));
}

export function labAvatarColorForModel(modelId: string): string {
  const lab = modelId.split("/")[0]?.toLowerCase() || "";
  if (lab === "anthropic") return "ochre";
  if (lab === "openai") return "sage";
  if (lab === "google") return "blue";
  if (lab === "x-ai") return "cream";
  if (lab === "moonshotai" || lab === "qwen") return "violet";
  if (lab === "deepseek") return "blue";
  return "cream";
}
