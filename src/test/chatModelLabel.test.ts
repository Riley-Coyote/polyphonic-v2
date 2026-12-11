import { describe, expect, it } from 'vitest';
import { getChatModelLabel, normalizeChatModelId } from '@/lib/chatRuntime';

describe('getChatModelLabel', () => {
  it('returns labels for newly registered Claude Opus models', () => {
    expect(getChatModelLabel('anthropic/claude-opus-4.8')).toBe('Claude Opus 4.8');
    expect(getChatModelLabel('anthropic/claude-opus-4.5')).toBe('Claude Opus 4.5');
    expect(getChatModelLabel('anthropic/claude-opus-4.1')).toBe('Claude Opus 4.1');
  });

  it('normalizes canonical OpenRouter Claude Opus slugs', () => {
    expect(normalizeChatModelId('anthropic/claude-4.8-opus-20260528')).toBe('anthropic/claude-opus-4.8');
    expect(normalizeChatModelId('anthropic/claude-4.5-opus-20251124')).toBe('anthropic/claude-opus-4.5');
    expect(normalizeChatModelId('anthropic/claude-4.1-opus-20250805')).toBe('anthropic/claude-opus-4.1');
    expect(getChatModelLabel('anthropic/claude-4.8-opus-20260528')).toBe('Claude Opus 4.8');
  });

  it('returns the canonical label for the registered Claude Opus 4.7 id', () => {
    expect(getChatModelLabel('anthropic/claude-opus-4-7')).toBe('Claude Opus 4.7');
  });

  it('returns canonical labels for the useful current Moonshot models', () => {
    expect(getChatModelLabel('moonshotai/kimi-k3')).toBe('Kimi K3');
    expect(getChatModelLabel('moonshotai/kimi-k2.7-code')).toBe('Kimi K2.7 Code');
  });

  it('normalizes alternative Claude Opus 4.7 aliases to OpenRouter canonical dot id', () => {
    expect(getChatModelLabel('anthropic/claude-opus-4.7')).toBe('Claude Opus 4.7');
    expect(getChatModelLabel('anthropic/claude-opus-4-7')).toBe('Claude Opus 4.7');
    expect(getChatModelLabel('anthropic/claude-4.7-opus-20260416')).toBe('Claude Opus 4.7');
    expect(normalizeChatModelId('anthropic/claude-opus-4-7')).toBe('anthropic/claude-opus-4.7');
    expect(normalizeChatModelId('anthropic/claude-4.7-opus-20260416')).toBe('anthropic/claude-opus-4.7');
  });

  it('keeps unknown ids fully visible until the user replaces them', () => {
    expect(getChatModelLabel('some-provider/unknown-model')).toBe('some-provider/unknown-model');
  });
});
