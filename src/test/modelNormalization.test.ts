import { describe, expect, it } from 'vitest';
import { normalizeModelId } from '../../supabase/functions/_shared/models';
import { resolveModelMindDescriptor } from '../../supabase/functions/_shared/model-minds';

describe('shared server model normalization', () => {
  it('loads one helper for chat routing and Model-Mind memory scoping', () => {
    expect(normalizeModelId(null)).toBeNull();
    expect(normalizeModelId(' anthropic/claude-opus-4-7 ')).toBe('anthropic/claude-opus-4.7');
    expect(normalizeModelId('anthropic/claude-4.8-opus-20260528')).toBe('anthropic/claude-opus-4.8');
    expect(normalizeModelId(' openai/gpt-6.3-astra ')).toBe('openai/gpt-6.3-astra');
  });

  it('uses the normalized legacy ID when resolving a Model-Mind', () => {
    const descriptor = resolveModelMindDescriptor(' anthropic/claude-opus-4-7 ');
    expect(descriptor.modelId).toBe('anthropic/claude-opus-4.7');
    expect(descriptor.id).toBe('model-claude-opus');
  });
});
