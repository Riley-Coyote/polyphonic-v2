import { getChatModelLabel, normalizeChatModelId } from '@/lib/chatRuntime';
import type { AvatarColor, Personality } from '@/stores/agentSettingsStore';

export const MODEL_MIND_ID_PREFIX = 'model-';
export const MODEL_MIND_ROLE = 'model_mind';

export interface ModelMindDescriptor {
  /** Stable URL-safe agent_configs.id anchored to the model line (e.g. "model-claude-opus"). */
  id: string;
  /** Exact normalized OpenRouter model slug (e.g. "anthropic/claude-opus-5.5"). */
  modelId: string;
  /** Default display name shown unless the user renames the mind (e.g. "Claude Opus 5.5"). */
  defaultName: string;
  /** Canonical model line key shared across minor version upgrades (e.g. "claude-opus"). */
  modelLine: string;
  /** Provider lab key (e.g. "anthropic", "openai", "google"). */
  lab: string;
  /** Subtle deterministic avatar palette token. */
  avatarColor: AvatarColor;
}

function slugPart(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export function avatarColorForModelLab(modelId: string): AvatarColor {
  const lab = modelId.split('/')[0]?.toLowerCase() || '';
  if (lab === 'anthropic') return 'ochre';
  if (lab === 'openai') return 'sage';
  if (lab === 'google' || lab === 'deepseek') return 'blue';
  if (lab === 'moonshotai' || lab === 'qwen' || lab === 'z-ai' || lab === 'minimax') return 'violet';
  return 'cream';
}

/**
 * Derives a stable model-line slug so minor version bumps in the same model
 * family (e.g. Claude Opus 5 -> Claude Opus 5.5, Grok 4.6 -> Grok 4.7) preserve
 * continuous Mnemos memory, while distinct model lines (Claude Opus vs Fable,
 * GPT Astra vs Sol, Gemini Neon vs Carbon) each keep their own uncontaminated mind.
 */
export function resolveModelLineSlug(rawModelId: string): string {
  const normalized = normalizeChatModelId(rawModelId).toLowerCase();
  const [rawLab = 'model', rawTail = normalized] = normalized.split('/');
  const lab = rawLab === 'meta-llama' ? 'meta' : rawLab;
  const tail = rawTail.split(':')[0] || rawTail;

  // Anthropic
  if (lab === 'anthropic') {
    if (tail.includes('fable')) return 'claude-fable';
    if (tail.includes('opus')) return 'claude-opus';
    if (tail.includes('sonnet')) return 'claude-sonnet';
    if (tail.includes('haiku')) return 'claude-haiku';
    return 'claude';
  }

  // OpenAI
  if (lab === 'openai') {
    if (tail.includes('astra')) return 'gpt-astra';
    if (tail.includes('sol')) return 'gpt-sol';
    if (tail.includes('terra')) return 'gpt-terra';
    if (tail.includes('luna')) return 'gpt-luna';
    if (tail.includes('mini') || tail.includes('nano')) return 'gpt-mini';
    if (tail.startsWith('o1') || tail.startsWith('o3') || tail.startsWith('o4')) return 'openai-o';
    return 'gpt';
  }

  // Google
  if (lab === 'google') {
    if (tail.includes('gemma')) return 'gemma';
    if (tail.includes('neon')) return 'gemini-neon';
    if (tail.includes('carbon')) return 'gemini-carbon';
    if (tail.includes('argon')) return 'gemini-argon';
    if (tail.includes('hydrogen')) return 'gemini-hydrogen';
    if (tail.includes('flash')) return 'gemini-flash';
    return 'gemini';
  }

  // xAI
  if (lab === 'x-ai') return 'grok';

  // Moonshot
  if (lab === 'moonshotai') {
    if (tail.includes('code')) return 'kimi-code';
    return 'kimi';
  }

  // DeepSeek
  if (lab === 'deepseek') {
    if (tail.includes('r1')) return 'deepseek-r1';
    if (tail.includes('flash')) return 'deepseek-flash';
    return 'deepseek';
  }

  // Qwen
  if (lab === 'qwen') {
    if (tail.includes('coder')) return 'qwen-coder';
    if (tail.includes('omni')) return 'qwen-omni';
    return 'qwen';
  }

  // Meta
  if (lab === 'meta') {
    if (tail.includes('llama')) return 'llama';
    if (tail.includes('muse')) return 'muse';
    return 'meta';
  }

  // Z.ai / Mistral / MiniMax
  if (lab === 'z-ai') return 'glm';
  if (lab === 'mistralai') {
    if (tail.includes('codestral')) return 'codestral';
    return 'mistral';
  }
  if (lab === 'minimax') return 'minimax';

  // Fallback for any arbitrary OpenRouter slug
  const cleanLab = slugPart(lab) || 'openrouter';
  const cleanTail = slugPart(tail.replace(/[-_.]?\d+(\.\d+)*/g, '')) || slugPart(tail) || 'chat';
  return `${cleanLab}-${cleanTail}`.slice(0, 38);
}

export function resolveModelMindDescriptor(rawModelId: string): ModelMindDescriptor {
  const modelId = normalizeChatModelId(rawModelId);
  const rawLab = modelId.split('/')[0]?.toLowerCase() || 'openrouter';
  const lab = rawLab === 'meta-llama' ? 'meta' : rawLab;
  const modelLine = resolveModelLineSlug(modelId);
  const id = `${MODEL_MIND_ID_PREFIX}${modelLine}`.slice(0, 48);
  return {
    id,
    modelId,
    defaultName: getChatModelLabel(modelId),
    modelLine,
    lab,
    avatarColor: avatarColorForModelLab(modelId),
  };
}

export function resolveModelMindId(rawModelId: string): string {
  return resolveModelMindDescriptor(rawModelId).id;
}

export function isModelMindId(agentId: string | null | undefined): boolean {
  return typeof agentId === 'string' && agentId.trim().toLowerCase().startsWith(MODEL_MIND_ID_PREFIX);
}

export function isModelMindConfig(
  agent: {
    id?: string | null;
    role?: string | null;
    personality?: Partial<Personality> & { model_mind?: boolean; name_customized?: boolean };
  } | null | undefined,
): boolean {
  if (!agent) return false;
  if (agent.role === MODEL_MIND_ROLE) return true;
  if (agent.personality?.model_mind === true) return true;
  return isModelMindId(agent.id);
}

export function isModelMindRenamed(
  agent: {
    id?: string | null;
    name?: string | null;
    model?: string | null;
    role?: string | null;
    personality?: Partial<Personality> & { model_mind?: boolean; name_customized?: boolean };
  } | null | undefined,
): boolean {
  if (!agent || !isModelMindConfig(agent)) return false;
  if (agent.personality?.name_customized === true) return true;
  if (!agent.name || !agent.model) return false;
  return agent.name.trim().toLowerCase() !== getChatModelLabel(agent.model).trim().toLowerCase();
}
