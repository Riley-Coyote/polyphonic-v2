import { describe, expect, it, beforeEach } from 'vitest';
import { useLiveMindStore, type LiveMindBurst } from '@/stores/liveMindStore';

function makeBurst(overrides: Partial<LiveMindBurst> = {}): LiveMindBurst {
  return {
    key: 'trace:t-1:2:0',
    kind: 'recall',
    agentId: 'luca',
    threadId: 'thread-1',
    messageId: null,
    at: '2026-12-13T07:00:00.000Z',
    items: [
      { id: 'eng-1', excerpt: 'First memory', activation: 0.9, score: 0.9, tags: [], timestamp: null },
      { id: 'eng-2', excerpt: 'Second memory', activation: 0.7, score: 0.7, tags: [], timestamp: null },
    ],
    writes: [],
    animate: true,
    ...overrides,
  };
}

describe('useLiveMindStore live burst stability and identity scoping', () => {
  beforeEach(() => {
    useLiveMindStore.getState().clear();
    useLiveMindStore.getState().setActiveContext(null);
  });

  it('deduplicates repeated polling of the same trace key without re-firing waveSeq', () => {
    const store = useLiveMindStore.getState();
    store.pushBurst(makeBurst());
    expect(useLiveMindStore.getState().waveSeq).toBe(1);

    // Polling pushes the exact same trace key again with animate: true -> must NOT re-fire.
    useLiveMindStore.getState().pushBurst(makeBurst());
    expect(useLiveMindStore.getState().waveSeq).toBe(1);
    expect(useLiveMindStore.getState().recentBursts).toHaveLength(1);
  });

  it('merges a finalized DB trace onto a matching SSE recall burst without double-firing', () => {
    const store = useLiveMindStore.getState();
    store.pushBurst(
      makeBurst({
        key: 'sse:thread-1:model-gpt-astra:eng-1,eng-2',
        agentId: 'model-gpt-astra',
        threadId: 'thread-1',
        at: '2026-12-13T07:00:01.000Z',
        writes: [],
        animate: true,
      }),
    );
    expect(useLiveMindStore.getState().waveSeq).toBe(1);

    // 2 seconds later, continuity_turn_traces lands with the same memory IDs + writes.
    useLiveMindStore.getState().pushBurst(
      makeBurst({
        key: 'trace:row-99:2:1',
        agentId: 'model-gpt-astra',
        threadId: 'thread-1',
        messageId: 'msg-42',
        at: '2026-12-13T07:00:03.000Z',
        writes: [{ name: 'mnemos_encode', status: 'written_after_turn' }],
        animate: true,
      }),
    );

    const next = useLiveMindStore.getState();
    expect(next.waveSeq).toBe(1);
    expect(next.latestBurst?.key).toBe('trace:row-99:2:1');
    expect(next.latestBurst?.messageId).toBe('msg-42');
    expect(next.latestBurst?.writes).toHaveLength(1);
    expect(next.recentBursts).toHaveLength(1);
  });

  it('replays only the burst matching the requested agent and thread scope', () => {
    const store = useLiveMindStore.getState();
    store.pushBurst(
      makeBurst({
        key: 'trace:luca-1:1:0',
        agentId: 'luca',
        threadId: 'thread-luca',
        items: [{ id: 'luca-mem', excerpt: 'Luca memory', activation: 0.9, score: 0.9, tags: [], timestamp: null }],
      }),
    );
    store.pushBurst(
      makeBurst({
        key: 'trace:astra-1:1:0',
        agentId: 'model-gpt-astra',
        threadId: 'thread-astra',
        items: [{ id: 'astra-mem', excerpt: 'Astra memory', activation: 0.85, score: 0.85, tags: [], timestamp: null }],
      }),
    );
    expect(useLiveMindStore.getState().waveSeq).toBe(2);

    // Replaying Luca's thread must replay Luca's burst, NOT Astra's latestBurst.
    useLiveMindStore.getState().replayCurrent({ agentId: 'luca', threadId: 'thread-luca' });
    const after = useLiveMindStore.getState();
    expect(after.waveSeq).toBe(3);
    expect(after.latestBurst?.agentId).toBe('luca');
    expect(after.latestBurst?.threadId).toBe('thread-luca');
    expect(after.latestBurst?.kind).toBe('replay');
  });

  it('tracks live activeContext cleanly without triggering redundant updates', () => {
    const ctx = { agentId: 'model-gpt-astra', agentName: 'GPT-6.3 Astra', threadId: null };
    useLiveMindStore.getState().setActiveContext(ctx);
    const firstRef = useLiveMindStore.getState().activeContext;
    expect(firstRef).toEqual(ctx);

    useLiveMindStore.getState().setActiveContext({ ...ctx });
    expect(useLiveMindStore.getState().activeContext).toBe(firstRef);
  });
});
