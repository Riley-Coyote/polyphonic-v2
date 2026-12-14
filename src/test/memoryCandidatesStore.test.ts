import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: { functions: { invoke: mocks.invoke } },
}));

import { useMemoryCandidatesStore, type MemoryCandidate } from '@/stores/memoryCandidatesStore';

const candidate: MemoryCandidate = {
  id: 'candidate-1',
  user_id: 'user-1',
  agent_id: 'luca',
  content: 'Remember this',
  memory_type: 'fact',
  confidence: 0.8,
  candidate_type: 'standard',
  rationale: 'Explicit request',
  source: null,
  status: 'pending',
  reviewed_at: null,
  created_at: '2026-12-14T00:00:00.000Z',
};

describe('memory candidate commit result', () => {
  beforeEach(() => {
    mocks.invoke.mockReset();
    useMemoryCandidatesStore.setState({ items: [candidate], loading: false, error: null });
  });

  it('returns false and restores the candidate when persistence fails', async () => {
    mocks.invoke.mockResolvedValue({ data: null, error: new Error('network failed') });
    await expect(useMemoryCandidatesStore.getState().commit(candidate.id)).resolves.toBe(false);
    expect(useMemoryCandidatesStore.getState().items).toEqual([candidate]);
  });

  it('returns true only after the keep action succeeds', async () => {
    mocks.invoke.mockResolvedValue({ data: { candidate: { ...candidate, status: 'committed' } }, error: null });
    await expect(useMemoryCandidatesStore.getState().commit(candidate.id)).resolves.toBe(true);
    expect(useMemoryCandidatesStore.getState().items).toEqual([]);
  });
});
