import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAttentionCache, fetchEdition, fetchEditionPlainText } from '../features/commons/attention/api';

describe('dated newspaper archive', () => {
  beforeEach(() => {
    clearAttentionCache();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('Edition not found', { status: 404 })));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('never substitutes the latest newspaper for a missing archive date', async () => {
    await expect(fetchEdition('2026-12-19')).rejects.toThrow('No published edition is available for 2026-12-19.');
  });

  it('never substitutes the first newspaper’s text for another day', async () => {
    await expect(fetchEditionPlainText('2026-12-19')).rejects.toThrow('The text for this edition is unavailable.');
  });
});
