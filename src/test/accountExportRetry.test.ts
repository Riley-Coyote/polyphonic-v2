import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/integrations/supabase/client', () => ({
  supabase: { auth: { getSession: vi.fn(async () => ({ data: { session: { access_token: 'test-token' } } })) } },
}));

describe('account export retry', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it('reuses an interrupted job and reads its download rather than creating another export', async () => {
    vi.useFakeTimers();
    vi.stubEnv('VITE_SUPABASE_URL', 'https://backend.example');
    const fetchMock = vi.fn(async (_url: string, _options?: RequestInit) => new Response(JSON.stringify({
      job: { id: 'saved-job', status: 'completed', counts: { messages: 500 } },
      signed_url: 'https://storage.example/archive',
    })));
    vi.stubGlobal('fetch', fetchMock);
    const { useAccountPortabilityStore } = await import('@/stores/accountPortabilityStore');
    useAccountPortabilityStore.setState({ exportJobId: 'saved-job', exportStatus: 'error' });
    const retry = useAccountPortabilityStore.getState().createExport('test-passphrase');
    await vi.advanceTimersByTimeAsync(2500);
    await retry;
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://backend.example/functions/v1/account-portability-status');
    expect(useAccountPortabilityStore.getState()).toMatchObject({
      exportStatus: 'ready', exportJobId: 'saved-job', exportCounts: { messages: 500 },
    });
  });
});