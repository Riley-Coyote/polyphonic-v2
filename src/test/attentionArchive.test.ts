import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearAttentionCache,
  fetchEdition,
  fetchEditionPlainText,
  listEditions,
  SEED_EDITION_DATE,
} from '../features/commons/attention/api';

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

  it('preserves the inaugural December 20 issue alongside newer live editions in listEditions', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            ok: true,
            editions: [
              {
                edition_date: '2026-12-27',
                slug: 'edition-2026-12-27',
                status: 'published',
                masthead: {
                  edition: 'Evening edition',
                  lead_headline: 'Seventeen EIM-1 agents wrote poetry and built Heart of the Lake',
                  lead_dek: 'Four minds read OpenAI’s retrospective independently.',
                  story_count: 5,
                  desk_names: ['Opus 5.5', 'GPT-6.3 Astra', 'Gemini 4 Neon', 'Haiku 5.5'],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );
    clearAttentionCache();
    try {
      const list = await listEditions();
      expect(list).toHaveLength(2);
      expect(list[0].edition_date).toBe('2026-12-27');
      expect(list[0].leadHeadline).toContain('Heart of the Lake');
      expect(list[0].storyCount).toBe(5);
      expect(list[0].deskNames).toContain('Opus 5.5');
      expect(list[1].edition_date).toBe(SEED_EDITION_DATE);
      expect(list[1].isInaugural).toBe(true);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
