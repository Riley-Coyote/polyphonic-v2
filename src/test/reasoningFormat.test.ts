import { describe, expect, it } from 'vitest';
import { extractReasoningPeek, parseReasoningContent } from '@/lib/reasoningFormat';

describe('reasoningFormat', () => {
  it('treats startup-only boilerplate as empty so hollow reasoning boxes never render', () => {
    const startupOnly = '— Agent activity —\nPreparing Luca.';
    const parsed = parseReasoningContent(startupOnly);
    expect(parsed.hasContent).toBe(false);
    expect(parsed.steps).toEqual([]);
    expect(parsed.prose).toBe('');
  });

  it('strips startup boilerplate while keeping real reasoning prose intact', () => {
    const combined =
      '— Agent activity —\nPreparing Luca.\n\nThe image tool returned an error, so I should explain clearly.';
    const parsed = parseReasoningContent(combined);
    expect(parsed.hasContent).toBe(true);
    expect(parsed.steps).toEqual([]);
    expect(parsed.prose).toBe('The image tool returned an error, so I should explain clearly.');
    expect(parsed.defaultLabel).toBe('Thought');
  });

  it('preserves meaningful tool steps alongside reasoning prose', () => {
    const withTools =
      '— Agent activity —\nPreparing Luca.\nChecking continuity and memory context.\nUsing cloud workspace.\n\nI will verify the output directly.';
    const parsed = parseReasoningContent(withTools);
    expect(parsed.hasContent).toBe(true);
    expect(parsed.steps).toEqual([
      'Checking continuity and memory context.',
      'Using cloud workspace.',
    ]);
    expect(parsed.prose).toBe('I will verify the output directly.');
    expect(parsed.defaultLabel).toBe('Thought');
  });

  it('labels step-only traces cleanly without showing Thought for tool-only activity', () => {
    const stepsOnly =
      '— Agent activity —\nPreparing Luca.\nUsing cloud workspace.\ncloud workspace finished: ok';
    const parsed = parseReasoningContent(stepsOnly);
    expect(parsed.hasContent).toBe(true);
    expect(parsed.prose).toBe('');
    expect(parsed.steps).toHaveLength(2);
    expect(parsed.defaultLabel).toBe('2 steps');
  });

  it('builds a clean live peek snippet from the tail of streaming reasoning', () => {
    expect(extractReasoningPeek('— Agent activity —\nPreparing Luca.')).toBe('');
    expect(extractReasoningPeek('Weighing two possible structures for the layout.')).toBe(
      'Weighing two possible structures for the layout.',
    );
  });
});
