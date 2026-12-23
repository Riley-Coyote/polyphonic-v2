export type ThreadRuntimeMode = 'classic' | 'agent';
export type ChatTargetKind = 'agent' | 'model';
export type { ModelCapabilities, ModelReasoningEffort as ReasoningEffort } from '../../shared/modelCapabilities';
import {
  getModelCapabilities,
  getSupportedReasoningEfforts,
  normalizeReasoningEffort,
  type ModelCapabilities,
  type ModelReasoningEffort,
} from '../../shared/modelCapabilities';

export interface ChatTargetPreference {
  kind: ChatTargetKind;
  id: string;
}

export interface ChatModelOption {
  id: string;
  name: string;
  flags: { label: string; variant?: 'reasoning' | 'multimodal' | 'default' | 'new' }[];
  featured?: boolean;
  capabilities?: ModelCapabilities;
}

export const DEFAULT_CHAT_MODEL = 'moonshotai/kimi-k2.6';

export const CHAT_MODEL_OPTIONS: ChatModelOption[] = [
  // Anthropic
  { id: 'anthropic/claude-fable-5.2', name: 'Claude Fable 5.2', featured: true, flags: [{ label: 'Just released', variant: 'new' }, { label: 'Reasoning', variant: 'reasoning' }, { label: 'Multimodal', variant: 'multimodal' }] },
  { id: 'anthropic/claude-opus-5.5', name: 'Claude Opus 5.5', featured: true, flags: [{ label: 'Reasoning', variant: 'reasoning' }, { label: 'Multimodal', variant: 'multimodal' }] },
  { id: 'anthropic/claude-sonnet-5.5', name: 'Claude Sonnet 5.5', flags: [{ label: 'Reasoning', variant: 'reasoning' }, { label: 'Multimodal', variant: 'multimodal' }] },
  { id: 'anthropic/claude-haiku-5.5', name: 'Claude Haiku 5.5', flags: [{ label: 'Fast' }, { label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'anthropic/claude-fable-5.1', name: 'Claude Fable 5.1', flags: [{ label: 'Reasoning', variant: 'reasoning' }, { label: 'Multimodal', variant: 'multimodal' }] },
  { id: 'anthropic/claude-opus-5', name: 'Claude Opus 5', flags: [{ label: 'Reasoning', variant: 'reasoning' }, { label: 'Multimodal', variant: 'multimodal' }] },
  { id: 'anthropic/claude-sonnet-5', name: 'Claude Sonnet 5', flags: [{ label: 'Reasoning', variant: 'reasoning' }, { label: 'Multimodal', variant: 'multimodal' }] },
  { id: 'anthropic/claude-fable-5', name: 'Claude Fable 5', flags: [{ label: 'Reasoning', variant: 'reasoning' }, { label: 'Multimodal', variant: 'multimodal' }] },
  { id: 'anthropic/claude-opus-4.8', name: 'Claude Opus 4.8', flags: [{ label: 'Reasoning', variant: 'reasoning' }, { label: 'Multimodal', variant: 'multimodal' }] },
  { id: 'anthropic/claude-opus-4.7', name: 'Claude Opus 4.7', flags: [{ label: 'Reasoning', variant: 'reasoning' }, { label: 'Multimodal', variant: 'multimodal' }] },
  { id: 'anthropic/claude-sonnet-4.6', name: 'Claude Sonnet 4.6', flags: [{ label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'anthropic/claude-opus-4.6', name: 'Claude Opus 4.6', flags: [{ label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'anthropic/claude-opus-4.5', name: 'Claude Opus 4.5', flags: [{ label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'anthropic/claude-sonnet-4.5', name: 'Claude Sonnet 4.5', flags: [{ label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'anthropic/claude-haiku-4.5', name: 'Claude Haiku 4.5', flags: [{ label: 'Fast' }] },
  { id: 'anthropic/claude-opus-4.1', name: 'Claude Opus 4.1', flags: [{ label: 'Reasoning', variant: 'reasoning' }] },

  // OpenAI
  { id: 'openai/gpt-6.3-astra', name: 'GPT-6.3 Astra', featured: true, flags: [{ label: 'Just released', variant: 'new' }, { label: 'Reasoning', variant: 'reasoning' }, { label: 'Multimodal', variant: 'multimodal' }] },
  { id: 'openai/gpt-6.2-astra-pro', name: 'GPT-6.2 Astra Pro', flags: [{ label: 'Pro' }, { label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'openai/gpt-6.2-astra', name: 'GPT-6.2 Astra', featured: true, flags: [{ label: 'Reasoning', variant: 'reasoning' }, { label: 'Multimodal', variant: 'multimodal' }] },
  { id: 'openai/gpt-6.2-sol-pro', name: 'GPT-6.2 Sol Pro', flags: [{ label: 'Pro' }, { label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'openai/gpt-6.2-sol', name: 'GPT-6.2 Sol', flags: [{ label: 'Reasoning', variant: 'reasoning' }, { label: 'Multimodal', variant: 'multimodal' }] },
  { id: 'openai/gpt-6.1-terra-pro', name: 'GPT-6.1 Terra Pro', flags: [{ label: 'Pro' }, { label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'openai/gpt-6.1-terra', name: 'GPT-6.1 Terra', flags: [{ label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'openai/gpt-6.1-sol', name: 'GPT-6.1 Sol', flags: [{ label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'openai/gpt-6-astra', name: 'GPT-6 Astra', flags: [{ label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'openai/gpt-6-luna', name: 'GPT-6 Luna', flags: [{ label: 'Fast' }, { label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'openai/gpt-chat-latest', name: 'GPT Chat Latest', flags: [{ label: 'Instant' }] },
  { id: 'openai/gpt-5.5-pro', name: 'GPT-5.5 Pro', flags: [{ label: 'Pro' }, { label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'openai/gpt-5.5', name: 'GPT-5.5', flags: [{ label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'openai/gpt-5.4-pro', name: 'GPT-5.4 Pro', flags: [{ label: 'Pro' }, { label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'openai/gpt-5.4', name: 'GPT-5.4', flags: [{ label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'openai/gpt-5.4-mini', name: 'GPT-5.4 Mini', flags: [{ label: 'Fast' }, { label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'openai/gpt-5.4-nano', name: 'GPT-5.4 Nano', flags: [{ label: 'Fast' }] },
  { id: 'openai/gpt-5.2', name: 'GPT-5.2', flags: [{ label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'openai/gpt-5.1', name: 'GPT-5.1', flags: [{ label: 'Reasoning', variant: 'reasoning' }] },

  // Google
  { id: 'google/gemini-4-neon', name: 'Gemini 4 Neon', featured: true, flags: [{ label: 'Just released', variant: 'new' }, { label: 'Coding' }, { label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'google/gemini-4-carbon', name: 'Gemini 4 Carbon', featured: true, flags: [{ label: 'Just released', variant: 'new' }, { label: 'Reasoning', variant: 'reasoning' }, { label: 'Multimodal', variant: 'multimodal' }] },
  { id: 'google/gemini-4-argon', name: 'Gemini 4 Argon', flags: [{ label: 'Flagship' }, { label: 'Reasoning', variant: 'reasoning' }, { label: 'Multimodal', variant: 'multimodal' }] },
  { id: 'google/gemini-4-hydrogen', name: 'Gemini 4 Hydrogen', flags: [{ label: 'Fast' }, { label: 'Reasoning', variant: 'reasoning' }, { label: 'Multimodal', variant: 'multimodal' }] },
  { id: 'google/gemini-3.8-flash', name: 'Gemini 3.8 Flash', flags: [{ label: 'Fast' }, { label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'google/gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash Lite', flags: [{ label: 'Fast' }] },
  { id: 'google/gemini-3.1-pro-preview', name: 'Gemini 3.1 Pro', flags: [{ label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'google/gemini-3-flash-preview', name: 'Gemini 3 Flash', flags: [{ label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'google/gemma-4-31b-it', name: 'Gemma 4 31B', flags: [{ label: 'Open' }, { label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'google/gemma-4-26b-a4b-it', name: 'Gemma 4 26B A4B', flags: [{ label: 'Open' }, { label: 'Fast' }] },

  // xAI
  { id: 'x-ai/grok-4.7', name: 'Grok 4.7', featured: true, flags: [{ label: 'Just released', variant: 'new' }, { label: 'Reasoning', variant: 'reasoning' }, { label: 'Multimodal', variant: 'multimodal' }] },
  { id: 'x-ai/grok-4.6', name: 'Grok 4.6', flags: [{ label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'x-ai/grok-4.5', name: 'Grok 4.5', flags: [{ label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'x-ai/grok-4.3', name: 'Grok 4.3', flags: [{ label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'x-ai/grok-4.20-multi-agent', name: 'Grok 4.20 Multi-Agent', flags: [{ label: 'Multi-agent' }, { label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'x-ai/grok-4.20', name: 'Grok 4.20', flags: [{ label: 'Reasoning', variant: 'reasoning' }] },

  // Moonshot (Kimi)
  { id: 'moonshotai/kimi-k3.1-pro', name: 'Kimi K3.1 Pro', featured: true, flags: [{ label: 'Just released', variant: 'new' }, { label: 'Reasoning', variant: 'reasoning' }, { label: 'Multimodal', variant: 'multimodal' }] },
  { id: 'moonshotai/kimi-k3', name: 'Kimi K3', featured: true, capabilities: getModelCapabilities('moonshotai/kimi-k3') || undefined, flags: [{ label: 'Just released', variant: 'new' }, { label: 'Reasoning', variant: 'reasoning' }, { label: 'Multimodal', variant: 'multimodal' }] },
  { id: 'moonshotai/kimi-k2.7-code', name: 'Kimi K2.7 Code', flags: [{ label: 'Coding' }, { label: 'Multimodal', variant: 'multimodal' }] },
  { id: 'moonshotai/kimi-k2.6', name: 'Kimi K2.6', flags: [{ label: 'Default', variant: 'default' }, { label: 'Multimodal', variant: 'multimodal' }] },
  { id: 'moonshotai/kimi-k2.5', name: 'Kimi K2.5', flags: [{ label: 'Multimodal', variant: 'multimodal' }] },

  // DeepSeek
  { id: 'deepseek/deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash', flags: [{ label: 'Fast' }, { label: 'Reasoning', variant: 'reasoning' }, { label: 'Multimodal', variant: 'multimodal' }] },
  { id: 'deepseek/deepseek-v4-pro-0813', name: 'DeepSeek V4 Pro (0813)', flags: [{ label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'deepseek/deepseek-v4-pro', name: 'DeepSeek V4 Pro', flags: [{ label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'deepseek/deepseek-v4-flash', name: 'DeepSeek V4 Flash', flags: [{ label: 'Fast' }, { label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'deepseek/deepseek-v3.2', name: 'DeepSeek V3.2', flags: [{ label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'deepseek/deepseek-r1-0528', name: 'DeepSeek R1', flags: [{ label: 'Reasoning', variant: 'reasoning' }] },

  // Qwen
  { id: 'qwen/qwen4-max', name: 'Qwen4 Max', featured: true, flags: [{ label: 'Just released', variant: 'new' }, { label: 'Reasoning', variant: 'reasoning' }, { label: 'Multimodal', variant: 'multimodal' }] },
  { id: 'qwen/qwen4-35b-a3b', name: 'Qwen4 35B A3B', flags: [{ label: 'Open' }, { label: 'Fast' }, { label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'qwen/qwen3.8-max-prime', name: 'Qwen3.8 Max Prime', flags: [{ label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'qwen/qwen3.8-omni-flash', name: 'Qwen3.8 Omni Flash', flags: [{ label: 'Omni' }, { label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'qwen/qwen3.8-flash', name: 'Qwen3.8 Flash', flags: [{ label: 'Fast' }, { label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'qwen/qwen3.7-max', name: 'Qwen3.7 Max', flags: [{ label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'qwen/qwen3-coder-next', name: 'Qwen3 Coder Next', flags: [{ label: 'Coding' }] },

  // Meta
  { id: 'meta/muse-wonder', name: 'Muse Wonder', flags: [{ label: 'Reasoning', variant: 'reasoning' }, { label: 'Multimodal', variant: 'multimodal' }] },
  { id: 'meta/muse-spark-1.3', name: 'Muse Spark 1.3', flags: [{ label: 'Reasoning', variant: 'reasoning' }, { label: 'Multimodal', variant: 'multimodal' }] },
  { id: 'meta/muse-spark-open', name: 'Muse Spark Open', flags: [{ label: 'Coding' }, { label: 'Open' }] },
  { id: 'meta/muse-ember', name: 'Muse Ember', flags: [{ label: 'Fast' }, { label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'meta-llama/llama-4-maverick', name: 'Llama 4 Maverick', flags: [{ label: 'Multimodal', variant: 'multimodal' }] },
  { id: 'meta-llama/llama-4-scout', name: 'Llama 4 Scout', flags: [{ label: 'Fast' }] },

  // Z.ai (GLM)
  { id: 'z-ai/glm-5.4', name: 'GLM 5.4', featured: true, flags: [{ label: 'Just released', variant: 'new' }, { label: 'Reasoning', variant: 'reasoning' }, { label: 'Multimodal', variant: 'multimodal' }] },
  { id: 'z-ai/glm-5.3-prime', name: 'GLM 5.3 Prime', flags: [{ label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'z-ai/glm-5.3-flashx', name: 'GLM 5.3 FlashX', flags: [{ label: 'Fast' }, { label: 'Multimodal', variant: 'multimodal' }] },
  { id: 'z-ai/glm-5.3', name: 'GLM 5.3', flags: [{ label: 'Reasoning', variant: 'reasoning' }] },

  // Mistral
  { id: 'mistralai/mistral-large-4-0', name: 'Mistral Large 4', flags: [{ label: 'Reasoning', variant: 'reasoning' }, { label: 'Multimodal', variant: 'multimodal' }] },
  { id: 'mistralai/mistral-medium-3-5', name: 'Mistral Medium 3.5', flags: [{ label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'mistralai/mistral-small-2603', name: 'Mistral Small 4', flags: [{ label: 'Fast' }, { label: 'Reasoning', variant: 'reasoning' }] },
  { id: 'mistralai/codestral-2508', name: 'Codestral', flags: [{ label: 'Coding' }] },

  // MiniMax
  { id: 'minimax/minimax-m4', name: 'MiniMax M4', flags: [{ label: 'Just released', variant: 'new' }, { label: 'Reasoning', variant: 'reasoning' }, { label: 'Multimodal', variant: 'multimodal' }] },
  { id: 'minimax/minimax-m3.1-flash', name: 'MiniMax M3.1 Flash', flags: [{ label: 'Fast' }, { label: 'Multimodal', variant: 'multimodal' }] },
  { id: 'minimax/minimax-m3', name: 'MiniMax M3', flags: [{ label: 'Reasoning', variant: 'reasoning' }] },
];

export const CHAT_MODEL_SELECT_OPTIONS: ReadonlyArray<{ value: string; label: string }> =
  CHAT_MODEL_OPTIONS.map((model) => ({ value: model.id, label: model.name }));

export function normalizeThreadRuntimeMode(
  value: string | null | undefined,
  fallback: ThreadRuntimeMode = 'classic',
): ThreadRuntimeMode {
  return value === 'agent' || value === 'classic' ? value : fallback;
}

export function normalizeChatTargetKind(value: string | null | undefined): ChatTargetKind {
  return value === 'model' ? 'model' : 'agent';
}

export function normalizeChatTargetPreference(
  kind: string | null | undefined,
  id: string | null | undefined,
  fallbackModel: string = DEFAULT_CHAT_MODEL,
): ChatTargetPreference {
  const normalizedKind = normalizeChatTargetKind(kind);
  const normalizedId = String(id || '').trim();
  if (normalizedKind === 'model') {
    return { kind: 'model', id: normalizedId || fallbackModel };
  }
  return { kind: 'agent', id: normalizedId || 'luca' };
}

export function defaultRuntimeForAgent(agentId: string | null | undefined): ThreadRuntimeMode {
  return 'agent';
}

const MODEL_ID_ALIASES: Record<string, string> = {
  'anthropic/claude-fable-5-2': 'anthropic/claude-fable-5.2',
  'anthropic/claude-fable-5-1': 'anthropic/claude-fable-5.1',
  'anthropic/claude-opus-5-5': 'anthropic/claude-opus-5.5',
  'anthropic/claude-sonnet-5-5': 'anthropic/claude-sonnet-5.5',
  'anthropic/claude-haiku-5-5': 'anthropic/claude-haiku-5.5',
  'anthropic/claude-opus-4-8': 'anthropic/claude-opus-4.8',
  'anthropic/claude-4.8-opus-20260528': 'anthropic/claude-opus-4.8',
  'anthropic/claude-opus-4-7': 'anthropic/claude-opus-4.7',
  'anthropic/claude-4.7-opus-20260416': 'anthropic/claude-opus-4.7',
  'anthropic/claude-sonnet-4-6': 'anthropic/claude-sonnet-4.6',
  'anthropic/claude-opus-4-6': 'anthropic/claude-opus-4.6',
  'anthropic/claude-opus-4-5': 'anthropic/claude-opus-4.5',
  'anthropic/claude-4.5-opus-20251124': 'anthropic/claude-opus-4.5',
  'anthropic/claude-sonnet-4-5': 'anthropic/claude-sonnet-4.5',
  'anthropic/claude-haiku-4-5': 'anthropic/claude-haiku-4.5',
  'anthropic/claude-opus-4-1': 'anthropic/claude-opus-4.1',
  'anthropic/claude-4.1-opus-20250805': 'anthropic/claude-opus-4.1',
};

export function normalizeChatModelId(modelId: string | null | undefined): string {
  const id = modelId || DEFAULT_CHAT_MODEL;
  return MODEL_ID_ALIASES[id] || id;
}

export function getChatModelLabel(modelId: string | null | undefined): string {
  const id = normalizeChatModelId(modelId);
  return CHAT_MODEL_OPTIONS.find((model) => model.id === id)?.name || id;
}

export function getChatModelCapabilities(modelId: string | null | undefined): ModelCapabilities | null {
  return getModelCapabilities(normalizeChatModelId(modelId));
}

export function getChatModelReasoningEfforts(modelId: string | null | undefined): ModelReasoningEffort[] {
  return getSupportedReasoningEfforts(normalizeChatModelId(modelId));
}

export function normalizeChatModelReasoningEffort(
  modelId: string | null | undefined,
  effort: string | null | undefined,
): ModelReasoningEffort {
  return normalizeReasoningEffort(normalizeChatModelId(modelId), effort);
}

export function getReasoningEffortLabel(effort: ModelReasoningEffort): string {
  return ({ low: 'Light', medium: 'Medium', high: 'Deep', max: 'Max' } as const)[effort];
}

export function getModelFamily(modelId: string | null | undefined): string {
  const provider = String(modelId || DEFAULT_CHAT_MODEL).split('/')[0]?.toLowerCase() || 'openrouter';
  return provider.replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'openrouter';
}
