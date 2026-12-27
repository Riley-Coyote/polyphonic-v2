import { describe, expect, it } from 'vitest';
import { normalizeModelId } from '../../supabase/functions/_shared/models';
import { resolveModelMindDescriptor } from '../../supabase/functions/_shared/model-minds';

describe('shared server model normalization', () => {
  it('loads one helper for chat routing and Model-Mind memory scoping', () => {
    expect(normalizeModelId(null)).toBeNull();
    expect(normalizeModelId(' anthropic/claude-opus-4-7 ')).toBe('anthropic/claude-opus-4.7');
    expect(normalizeModelId('anthropic/claude-4.8-opus-20260528')).toBe('anthropic/claude-opus-4.8');
    expect(normalizeModelId(' openai/gpt-6.3-astra ')).toBe('openai/gpt-6.3-astra');
    expect(normalizeModelId('google/gemini-2.5-flash')).toBe('google/gemini-3.5-flash-lite');
    expect(normalizeModelId('google/gemini-2.5-pro')).toBe('google/gemini-3.1-pro-preview');
    expect(normalizeModelId('anthropic/claude-3.5-haiku')).toBe('anthropic/claude-haiku-4.5');
    expect(normalizeModelId('x-ai/grok-4')).toBe('x-ai/grok-4.20');
  });

  it('uses the normalized legacy ID when resolving a Model-Mind', () => {
    const descriptor = resolveModelMindDescriptor(' anthropic/claude-opus-4-7 ');
    expect(descriptor.modelId).toBe('anthropic/claude-opus-4.7');
    expect(descriptor.id).toBe('model-claude-opus');
  });
});
