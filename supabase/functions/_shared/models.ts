/**
 * Reasoning Model Registry
 *
 * Maps OpenRouter model IDs to their reasoning capabilities and
 * the correct parameter format for enabling thinking/reasoning.
 */

import {
  getDefaultMaxOutputTokens,
  getHistoryRowLimit,
  getInputTokenBudget,
  getModelCapabilities,
  normalizeReasoningEffort as normalizeCapabilityReasoningEffort,
  type ModelParameterStyle,
  type ModelReasoningEffort,
} from './modelCapabilities.ts';

export type ParamStyle = ModelParameterStyle;
export type ReasoningEffort = ModelReasoningEffort;

/** Normalize legacy model IDs before routing, reasoning lookup, or memory scoping. */
export function normalizeModelId(model: string | null | undefined): string | null {
  if (!model) return null;

  const normalized = model.trim();
  const aliases: Record<string, string> = {
    'anthropic/claude-sonnet-4-20250514': 'anthropic/claude-sonnet-4',
    'anthropic/claude-haiku-4-5': 'anthropic/claude-haiku-4.5',
    'anthropic/claude-haiku-4-5-20251001': 'anthropic/claude-haiku-4.5',
    'anthropic/claude-opus-4-8': 'anthropic/claude-opus-4.8',
    'anthropic/claude-4.8-opus-20260528': 'anthropic/claude-opus-4.8',
    'anthropic/claude-opus-4-7': 'anthropic/claude-opus-4.7',
    'anthropic/claude-4.7-opus-20260416': 'anthropic/claude-opus-4.7',
    'anthropic/claude-opus-4-5': 'anthropic/claude-opus-4.5',
    'anthropic/claude-4.5-opus-20251124': 'anthropic/claude-opus-4.5',
    'anthropic/claude-opus-4-1': 'anthropic/claude-opus-4.1',
    'anthropic/claude-4.1-opus-20250805': 'anthropic/claude-opus-4.1',
    'anthropic/claude-3.5-haiku': 'anthropic/claude-haiku-4.5',
    'google/gemini-2.5-flash': 'google/gemini-3.5-flash-lite',
    'google/gemini-2.5-pro': 'google/gemini-3.1-pro-preview',
    'google/gemini-3-pro-preview': 'google/gemini-3.1-pro-preview',
    'x-ai/grok-4': 'x-ai/grok-4.20',
  };

  return aliases[normalized] || normalized;
}

interface ModelMeta {
  reasoning: true;
  paramStyle: ParamStyle;
  label: string;
}

export const REASONING_MODELS: Record<string, ModelMeta> = {
  // Anthropic — uses thinking.type + budget_tokens
  'anthropic/claude-fable-5.2': { reasoning: true, paramStyle: 'anthropic', label: 'Claude Fable 5.2' },
  'anthropic/claude-fable-5.1': { reasoning: true, paramStyle: 'anthropic', label: 'Claude Fable 5.1' },
  'anthropic/claude-fable-5': { reasoning: true, paramStyle: 'anthropic', label: 'Claude Fable 5' },
  'anthropic/claude-opus-5.5': { reasoning: true, paramStyle: 'anthropic', label: 'Claude Opus 5.5' },
  'anthropic/claude-opus-5': { reasoning: true, paramStyle: 'anthropic', label: 'Claude Opus 5' },
  'anthropic/claude-sonnet-5.5': { reasoning: true, paramStyle: 'anthropic', label: 'Claude Sonnet 5.5' },
  'anthropic/claude-sonnet-5': { reasoning: true, paramStyle: 'anthropic', label: 'Claude Sonnet 5' },
  'anthropic/claude-haiku-5.5': { reasoning: true, paramStyle: 'anthropic', label: 'Claude Haiku 5.5' },
  'anthropic/claude-opus-4.8': { reasoning: true, paramStyle: 'anthropic', label: 'Claude Opus 4.8' },
  'anthropic/claude-4.8-opus-20260528': { reasoning: true, paramStyle: 'anthropic', label: 'Claude Opus 4.8' },
  'anthropic/claude-opus-4-7': { reasoning: true, paramStyle: 'anthropic', label: 'Claude Opus 4.7' },
  'anthropic/claude-opus-4.7': { reasoning: true, paramStyle: 'anthropic', label: 'Claude Opus 4.7' },
  'anthropic/claude-4.7-opus-20260416': { reasoning: true, paramStyle: 'anthropic', label: 'Claude Opus 4.7' },
  'anthropic/claude-opus-4.6': { reasoning: true, paramStyle: 'anthropic', label: 'Claude Opus 4.6' },
  'anthropic/claude-opus-4.6-fast': { reasoning: true, paramStyle: 'anthropic', label: 'Claude Opus 4.6 Fast' },
  'anthropic/claude-opus-4.5': { reasoning: true, paramStyle: 'anthropic', label: 'Claude Opus 4.5' },
  'anthropic/claude-4.5-opus-20251124': { reasoning: true, paramStyle: 'anthropic', label: 'Claude Opus 4.5' },
  'anthropic/claude-opus-4.1': { reasoning: true, paramStyle: 'anthropic', label: 'Claude Opus 4.1' },
  'anthropic/claude-4.1-opus-20250805': { reasoning: true, paramStyle: 'anthropic', label: 'Claude Opus 4.1' },
  'anthropic/claude-opus-4': { reasoning: true, paramStyle: 'anthropic', label: 'Claude Opus 4' },
  'anthropic/claude-sonnet-4.6': { reasoning: true, paramStyle: 'anthropic', label: 'Claude Sonnet 4.6' },
  'anthropic/claude-sonnet-4.5': { reasoning: true, paramStyle: 'anthropic', label: 'Claude Sonnet 4.5' },
  'anthropic/claude-sonnet-4': { reasoning: true, paramStyle: 'anthropic', label: 'Claude Sonnet 4' },
  'anthropic/claude-haiku-4.5': { reasoning: true, paramStyle: 'anthropic', label: 'Claude Haiku 4.5' },
  'anthropic/claude-3.7-sonnet': { reasoning: true, paramStyle: 'anthropic', label: 'Claude 3.7 Sonnet' },
  'anthropic/claude-3.7-sonnet:thinking': { reasoning: true, paramStyle: 'anthropic', label: 'Claude 3.7 Sonnet (thinking)' },

  // OpenAI GPT-5 / GPT-6 series — uses reasoning.effort + reasoning_details in response
  'openai/gpt-6.3-astra': { reasoning: true, paramStyle: 'openai', label: 'GPT-6.3 Astra' },
  'openai/gpt-6.2-astra-pro': { reasoning: true, paramStyle: 'openai', label: 'GPT-6.2 Astra Pro' },
  'openai/gpt-6.2-astra': { reasoning: true, paramStyle: 'openai', label: 'GPT-6.2 Astra' },
  'openai/gpt-6.2-sol-pro': { reasoning: true, paramStyle: 'openai', label: 'GPT-6.2 Sol Pro' },
  'openai/gpt-6.2-sol': { reasoning: true, paramStyle: 'openai', label: 'GPT-6.2 Sol' },
  'openai/gpt-6.1-terra-pro': { reasoning: true, paramStyle: 'openai', label: 'GPT-6.1 Terra Pro' },
  'openai/gpt-6.1-terra': { reasoning: true, paramStyle: 'openai', label: 'GPT-6.1 Terra' },
  'openai/gpt-6.1-sol': { reasoning: true, paramStyle: 'openai', label: 'GPT-6.1 Sol' },
  'openai/gpt-6-astra': { reasoning: true, paramStyle: 'openai', label: 'GPT-6 Astra' },
  'openai/gpt-6-luna': { reasoning: true, paramStyle: 'openai', label: 'GPT-6 Luna' },
  'openai/gpt-5.5-pro': { reasoning: true, paramStyle: 'openai', label: 'GPT-5.5 Pro' },
  'openai/gpt-5.5': { reasoning: true, paramStyle: 'openai', label: 'GPT-5.5' },
  'openai/gpt-5.4': { reasoning: true, paramStyle: 'openai', label: 'GPT-5.4' },
  'openai/gpt-5.4-mini': { reasoning: true, paramStyle: 'openai', label: 'GPT-5.4 Mini' },
  'openai/gpt-5.4-nano': { reasoning: true, paramStyle: 'openai', label: 'GPT-5.4 Nano' },
  'openai/gpt-5.4-pro': { reasoning: true, paramStyle: 'openai', label: 'GPT-5.4 Pro' },
  'openai/gpt-5.2': { reasoning: true, paramStyle: 'openai', label: 'GPT-5.2' },
  'openai/gpt-5.2-pro': { reasoning: true, paramStyle: 'openai', label: 'GPT-5.2 Pro' },
  'openai/gpt-5.1': { reasoning: true, paramStyle: 'openai', label: 'GPT-5.1' },
  'openai/gpt-5': { reasoning: true, paramStyle: 'openai', label: 'GPT-5' },
  'openai/gpt-5-mini': { reasoning: true, paramStyle: 'openai', label: 'GPT-5 Mini' },
  'openai/gpt-5-pro': { reasoning: true, paramStyle: 'openai', label: 'GPT-5 Pro' },

  // Moonshot Kimi
  'moonshotai/kimi-k3.1-pro': { reasoning: true, paramStyle: 'openai', label: 'Kimi K3.1 Pro' },
  // Moonshot Kimi K3 — OpenRouter exposes reasoning.effort and reasoning details.
  'moonshotai/kimi-k3': { reasoning: true, paramStyle: 'kimi-k3', label: 'Kimi K3' },

  // Google Gemini 4 & 3.x — uses thinking.thinkingLevel
  'google/gemini-4-neon': { reasoning: true, paramStyle: 'google-v3', label: 'Gemini 4 Neon' },
  'google/gemini-4-carbon': { reasoning: true, paramStyle: 'google-v3', label: 'Gemini 4 Carbon' },
  'google/gemini-4-argon': { reasoning: true, paramStyle: 'google-v3', label: 'Gemini 4 Argon' },
  'google/gemini-4-hydrogen': { reasoning: true, paramStyle: 'google-v3', label: 'Gemini 4 Hydrogen' },
  'google/gemini-3.8-flash': { reasoning: true, paramStyle: 'google-v3', label: 'Gemini 3.8 Flash' },
  'google/gemini-3.5-flash-lite': { reasoning: true, paramStyle: 'google-v3', label: 'Gemini 3.5 Flash Lite' },
  'google/gemini-3.1-pro-preview': { reasoning: true, paramStyle: 'google-v3', label: 'Gemini 3.1 Pro' },
  'google/gemini-3-flash-preview': { reasoning: true, paramStyle: 'google-v3', label: 'Gemini 3 Flash' },

  // Google Gemini 2.5 — uses thinking.enabled + budget_tokens
  'google/gemini-2.5-pro': { reasoning: true, paramStyle: 'google-v2', label: 'Gemini 2.5 Pro' },
  'google/gemini-2.5-flash': { reasoning: true, paramStyle: 'google-v2', label: 'Gemini 2.5 Flash' },

  // xAI Grok — unified OpenRouter reasoning.effort
  'x-ai/grok-4.7': { reasoning: true, paramStyle: 'openai', label: 'Grok 4.7' },
  'x-ai/grok-4.6': { reasoning: true, paramStyle: 'openai', label: 'Grok 4.6' },
  'x-ai/grok-4.5': { reasoning: true, paramStyle: 'openai', label: 'Grok 4.5' },
  'x-ai/grok-4.3': { reasoning: true, paramStyle: 'openai', label: 'Grok 4.3' },
  'x-ai/grok-4.20-multi-agent': { reasoning: true, paramStyle: 'openai', label: 'Grok 4.20 Multi-Agent' },

  // DeepSeek — unified OpenRouter reasoning.effort
  'deepseek/deepseek-v4.1-flash': { reasoning: true, paramStyle: 'openai', label: 'DeepSeek V4.1 Flash' },
  'deepseek/deepseek-v4-pro-0813': { reasoning: true, paramStyle: 'openai', label: 'DeepSeek V4 Pro (0813)' },
  'deepseek/deepseek-v4-pro': { reasoning: true, paramStyle: 'openai', label: 'DeepSeek V4 Pro' },
  'deepseek/deepseek-v4-flash': { reasoning: true, paramStyle: 'openai', label: 'DeepSeek V4 Flash' },

  // Qwen — unified OpenRouter reasoning.effort
  'qwen/qwen4-max': { reasoning: true, paramStyle: 'openai', label: 'Qwen4 Max' },
  'qwen/qwen4-35b-a3b': { reasoning: true, paramStyle: 'openai', label: 'Qwen4 35B A3B' },
  'qwen/qwen3.8-max-prime': { reasoning: true, paramStyle: 'openai', label: 'Qwen3.8 Max Prime' },

  // Meta Muse — unified OpenRouter reasoning.effort
  'meta/muse-wonder': { reasoning: true, paramStyle: 'openai', label: 'Muse Wonder' },
  'meta/muse-spark-1.3': { reasoning: true, paramStyle: 'openai', label: 'Muse Spark 1.3' },
  'meta/muse-spark-open': { reasoning: true, paramStyle: 'openai', label: 'Muse Spark Open' },
  'meta/muse-ember': { reasoning: true, paramStyle: 'openai', label: 'Muse Ember' },

  // Z.ai GLM — unified OpenRouter reasoning.effort
  'z-ai/glm-5.4': { reasoning: true, paramStyle: 'openai', label: 'GLM 5.4' },
  'z-ai/glm-5.3-prime': { reasoning: true, paramStyle: 'openai', label: 'GLM 5.3 Prime' },
  'z-ai/glm-5.3-flashx': { reasoning: true, paramStyle: 'openai', label: 'GLM 5.3 FlashX' },
  'z-ai/glm-5.3': { reasoning: true, paramStyle: 'openai', label: 'GLM 5.3' },

  // Mistral — unified OpenRouter reasoning.effort
  'mistralai/mistral-large-4-0': { reasoning: true, paramStyle: 'openai', label: 'Mistral Large 4' },
  'mistralai/mistral-medium-3-5': { reasoning: true, paramStyle: 'openai', label: 'Mistral Medium 3.5' },
  'mistralai/mistral-small-2603': { reasoning: true, paramStyle: 'openai', label: 'Mistral Small 4' },

  // MiniMax — unified OpenRouter reasoning.effort
  'minimax/minimax-m4': { reasoning: true, paramStyle: 'openai', label: 'MiniMax M4' },
  'minimax/minimax-m3.1-flash': { reasoning: true, paramStyle: 'openai', label: 'MiniMax M3.1 Flash' },
};

/** Check if a model supports reasoning/thinking output. */
export function isReasoningModel(modelId: string): boolean {
  return modelId in REASONING_MODELS;
}

/** Get display label for a model. */
export function getModelLabel(modelId: string): string {
  return REASONING_MODELS[modelId]?.label || modelId.split('/').pop() || modelId;
}

/** Normalize stale clients to the provider-supported effort for this model. */
export function normalizeReasoningEffort(modelId: string, effort: string | null | undefined): ReasoningEffort {
  return normalizeCapabilityReasoningEffort(modelId, effort);
}

export function getModelDefaultMaxOutputTokens(modelId: string, fallback = 16_000): number {
  return getDefaultMaxOutputTokens(modelId, fallback);
}

export function getModelInputTokenBudget(modelId: string): number | null {
  return getInputTokenBudget(modelId);
}

export function getModelHistoryRowLimit(modelId: string, fallback: number): number {
  return getHistoryRowLimit(modelId, fallback);
}

export function shouldPreserveReasoningDetails(modelId: string): boolean {
  return getModelCapabilities(modelId)?.reasoningPreservation === true;
}

/**
 * Build the correct reasoning/thinking parameters for a model's API request.
 * Returns an object to spread into the OpenRouter request body.
 */
export function buildReasoningParams(
  modelId: string,
  effort: ReasoningEffort = 'medium',
): Record<string, unknown> {
  const meta = REASONING_MODELS[modelId];
  if (!meta) return {};
  const normalizedEffort = normalizeReasoningEffort(modelId, effort);

  switch (meta.paramStyle) {
    case 'anthropic': {
      // Anthropic extended thinking via OpenRouter
      const budgetMap: Record<ReasoningEffort, number> = {
        low: 2048,
        medium: 8192,
        high: 32768,
        max: 65536,
      };
      return {
        thinking: {
          type: 'enabled',
          budget_tokens: budgetMap[normalizedEffort],
        },
      };
    }

    case 'openai': {
      // OpenAI GPT-5.x reasoning via OpenRouter
      return {
        reasoning: {
          effort: normalizedEffort,
        },
      };
    }

    case 'kimi-k3': {
      // K3 is not a K2 thinking model. OpenRouter expects the top-level field,
      // and the current release supports mandatory max reasoning only.
      return { reasoning_effort: normalizedEffort };
    }

    case 'google-v3': {
      // Gemini 3.x uses thinkingLevel
      return {
        thinking: {
          thinkingLevel: normalizedEffort === 'max' ? 'high' : normalizedEffort,
        },
      };
    }

    case 'google-v2': {
      // Gemini 2.5 uses enabled + budget_tokens
      const budgetMap: Record<ReasoningEffort, number> = {
        low: 2048,
        medium: 8192,
        high: 32768,
        max: 65536,
      };
      return {
        thinking: {
          enabled: true,
          budget_tokens: budgetMap[normalizedEffort],
        },
      };
    }

    default:
      return {};
  }
}

/**
 * Extract thinking/reasoning content from a non-streaming OpenRouter response.
 * Different providers return reasoning in different fields.
 */
export function extractThinkingFromResponse(
  // deno-lint-ignore no-explicit-any
  data: any,
  modelId: string,
): string | null {
  const meta = REASONING_MODELS[modelId];
  if (!meta) return null;

  const choice = data?.choices?.[0];
  if (!choice) return null;

  // Anthropic: reasoning in message.reasoning_content or message.thinking
  if (meta.paramStyle === 'anthropic') {
    return choice.message?.reasoning_content || choice.message?.thinking || null;
  }

  // OpenAI GPT-5.x: reasoning in reasoning_details array
  if (meta.paramStyle === 'openai' || meta.paramStyle === 'kimi-k3') {
    const details = choice.message?.reasoning_details || choice.reasoning_details;
    if (Array.isArray(details)) {
      return details
        .filter((d: { type?: string; content?: string }) => d.type === 'thinking' && d.content)
        .map((d: { content: string }) => d.content)
        .join('\n') || null;
    }
    // Fallback: some models use reasoning_content directly
    return choice.message?.reasoning_content || null;
  }

  // Google Gemini: reasoning in message.thinking or message.reasoning_content
  if (meta.paramStyle === 'google-v3' || meta.paramStyle === 'google-v2') {
    return choice.message?.thinking || choice.message?.reasoning_content || null;
  }

  return null;
}
