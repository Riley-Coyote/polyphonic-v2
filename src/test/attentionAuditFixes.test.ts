import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildDailyEdition,
  chooseDailyEditor,
  rankDailyCandidates,
  type DailyCandidate,
} from '../../supabase/functions/_shared/attention/daily';
import {
  BASELINE_MILLENNIUM_PROBLEMS,
  BASELINE_MODEL_LINEAGE,
  WATCHED_LAB_DOCS,
  checkWatchedLabDocs,
  extractDiffExcerptPair,
  safeModelKey,
  syncModelLineageTable,
} from '../../supabase/functions/_shared/attention/trackers';
import { compileEditionFromTables, type AttentionDbClient } from '../../supabase/functions/_shared/attention/desk';
import { extractMetaRefreshUrl } from '../../supabase/functions/_shared/direct-url-read';
import { clearAttentionCache, listEditions, SEED_EDITION_DATE, SEED_EDITION_SUMMARY } from '../features/commons/attention/api';

const readRepo = (relPath: string) => readFileSync(join(process.cwd(), relPath), 'utf8');

describe('The Attention newsroom & living trackers audit fixes', () => {
  beforeEach(() => {
    clearAttentionCache();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    clearAttentionCache();
  });

  it('enforces Rule 5 cross-maker editing on title and content in addition to publisher', () => {
    // Third-party TechCrunch story about Anthropic must NOT be edited by Opus or Haiku (Anthropic)
    expect(
      chooseDailyEditor({
        publisher: 'TechCrunch',
        title: 'Anthropic updates Claude constitution safeguards',
      }),
    ).toBe('astra');

    // Third-party Ars Technica story about OpenAI must NOT be edited by Astra (OpenAI)
    expect(
      chooseDailyEditor({
        publisher: 'Ars Technica',
        title: 'OpenAI publishes new Codex safety benchmark',
      }),
    ).toBe('neon');

    // Third-party Quanta story about Google DeepMind must NOT be edited by Neon (Google)
    expect(
      chooseDailyEditor({
        publisher: 'Quanta Magazine',
        title: 'Google DeepMind proves fluid dynamics bound with Gemini',
      }),
    ).toBe('opus');
  });

  it('formats editor.by cleanly, splits rail (2) vs more (rest), populates unchosen, and attributes fallback models', () => {
    const allCandidates: DailyCandidate[] = Array.from({ length: 8 }, (_, idx) => ({
      id: `cand-${idx + 1}`,
      title: `Headline ${idx + 1}`,
      publisher: idx === 0 ? 'Anthropic' : 'Public source',
      url: `https://example.org/story-${idx + 1}`,
      publishedAt: `2026-12-27T1${idx}:00:00Z`,
      description: `Summary ${idx + 1}`,
      content: `Exact text ${idx + 1}`,
      words: 20,
      sha256: 'a'.repeat(64),
    }));

    const ranked = rankDailyCandidates(
      allCandidates,
      [
        { voter: 'opus', rankings: allCandidates.slice(0, 6).map((c) => ({ id: c.id, why: 'Strong' })) },
        { voter: 'astra', rankings: allCandidates.slice(0, 6).map((c) => ({ id: c.id, why: 'Strong' })) },
      ],
      6,
    );

    const readings = ranked.flatMap((c) => [
      { reader: 'opus' as const, id: c.id, reading: 'Opus reading.', missing: null },
      { reader: 'astra' as const, id: c.id, reading: 'Astra reading.', missing: null },
    ]);
    const edits = ranked.map((c) => ({
      id: c.id,
      beat: 'agents',
      topic: 'AI',
      headline: c.title,
      dek: `Dek for ${c.title}`,
      what: `Report for ${c.title}`,
      editorText: 'Synthesis.',
    }));

    const payload = buildDailyEdition({
      date: '2026-12-27',
      asOf: '2026-12-27T23:00:00Z',
      ranked,
      allCandidates,
      readings,
      edits,
      resolvedModelsBySeat: { opus: 'anthropic/claude-sonnet-5.5' },
    });

    expect(payload.stories).toHaveLength(6);
    expect(payload.stories[0].editor.by).toBe('GPT-6.3 Astra, OpenAI');
    expect(payload.front.rail).toHaveLength(2);
    expect(payload.front.more).toHaveLength(3);
    expect(payload.front.unchosen.length).toBe(2);
    expect(payload.front.unchosen.map((u) => u.headline)).toEqual(['Headline 7', 'Headline 8']);
    expect(payload.desk.find((d) => d.id === 'opus')?.model).toBe('anthropic/claude-sonnet-5.5');
  });

  it('preserves all 14 verified Millennium Prize claims and Active statuses in BASELINE_MILLENNIUM_PROBLEMS and compileEditionFromTables', () => {
    const totalClaims = BASELINE_MILLENNIUM_PROBLEMS.reduce((sum, p) => sum + p.aiClaims.length, 0);
    expect(totalClaims).toBe(14);
    expect(BASELINE_MILLENNIUM_PROBLEMS.find((p) => p.short === 'Navier–Stokes')?.clay).toBe('Active');
    expect(BASELINE_MILLENNIUM_PROBLEMS.find((p) => p.short === 'Riemann')?.clay).toBe('Active');

    const compiled = compileEditionFromTables({
      edition: {
        id: 'ed-1',
        edition_date: '2026-12-28',
        slug: 'edition-2026-12-28',
        status: 'editing',
        masthead: {},
        edition_payload: {},
        plain_text: null,
        published_at: null,
        published_by: null,
        created_at: '',
        updated_at: '',
      },
      seats: [],
      nominations: [],
      votes: [],
      readings: [],
      labChanges: [],
      newlyKnown: [],
      acrossTable: [],
    });

    expect(compiled.payload.known.millennium).toHaveLength(7);
    expect(
      compiled.payload.known.millennium.reduce((sum, p) => sum + p.aiClaims.length, 0),
    ).toBe(14);
    expect(compiled.payload.known.erdos?.total).toBe(1221);
  });

  it('hashes full watched lab docs beyond 14,000 characters without truncating before SHA-256', async () => {
    const docsTable: Array<Record<string, unknown>> = [];
    const mockAdmin = {
      from() {
        const filters: Array<(r: Record<string, unknown>) => boolean> = [];
        let insertData: Record<string, unknown> | null = null;
        let updateData: Record<string, unknown> | null = null;
        const exec = () => {
          if (insertData) {
            docsTable.push({ ...insertData });
            return [insertData];
          }
          const matched = docsTable.filter((r) => filters.every((f) => f(r)));
          if (updateData) for (const row of matched) Object.assign(row, updateData);
          return matched;
        };
        const b: Record<string, unknown> = {
          select: () => b,
          insert: (row: Record<string, unknown>) => {
            insertData = row;
            return b;
          },
          update: (patch: Record<string, unknown>) => {
            updateData = patch;
            return b;
          },
          eq: (col: string, val: unknown) => {
            filters.push((r) => r[col] === val);
            return b;
          },
          then: (resolve: (v: { data: unknown[]; error: null }) => void) => {
            resolve({ data: exec(), error: null });
          },
        };
        return b;
      },
    } as unknown as AttentionDbClient;

    const sharedPrefix = 'Long constitution clause text. '.repeat(600); // ~18,600 chars > 14,000!
    let tail = 'Final clause version A.';
    const fetchArticleFn = async (url: string) => {
      const content = sharedPrefix + tail;
      return {
        ok: true as const,
        title: 'Long Constitution',
        url,
        finalUrl: url,
        status: 200,
        contentType: 'text/plain',
        detectedFormat: 'text' as const,
        format: 'text' as const,
        content,
        truncated: false,
        bytesRead: content.length,
        charsReturned: content.length,
      };
    };

    const doc = [
      {
        doc_key: 'long-constitution',
        lab: 'Anthropic',
        document_name: 'Long Constitution',
        doc_category: 'constitution' as const,
        doc_url: 'https://www.anthropic.com/constitution',
      },
    ];

    const r1 = await checkWatchedLabDocs(mockAdmin, {
      nowIso: '2026-12-27T23:00:00Z',
      fetchArticleFn,
      docs: doc,
    });
    expect(r1.diffs).toHaveLength(0);

    // Modify ONLY after character 18,600 (tail) — must detect AND emit aligned tail diff (NOT char 10k-14k vs tail!)
    tail = 'Final clause version B with updated preservation terms.';
    const r2 = await checkWatchedLabDocs(mockAdmin, {
      nowIso: '2026-12-28T23:00:00Z',
      fetchArticleFn,
      docs: doc,
    });
    expect(r2.diffs).toHaveLength(1);
    expect(r2.diffs[0].mode).toBe('diff');
    expect(r2.diffs[0].before_excerpt).toContain('Final clause version A.');
    expect(r2.diffs[0].after_excerpt).toContain('Final clause version B');

    // Modify ONLY strictly in the elided middle (beyond head 11.5k and before tail 4k) —
    // must detect full-doc SHA-256 change with honest mode='added' hash summary, never fabricating mismatched text.
    const headChunk = 'Head section clause. '.repeat(600); // ~12,600 chars
    const tailChunk = 'Tail section clause. '.repeat(260); // ~5,460 chars
    let middleChunk = 'Middle clause version 1.';
    const midDoc = [
      {
        doc_key: 'middle-edit-doc',
        lab: 'OpenAI',
        document_name: 'Model Spec',
        doc_category: 'model_spec' as const,
        doc_url: 'https://model-spec.openai.com/',
        fetch_url: 'https://raw.githubusercontent.com/openai/model_spec/main/model_spec.md',
      },
    ];
    const fetchedUrls: string[] = [];
    const midFetch = async (url: string) => {
      fetchedUrls.push(url);
      const content = headChunk + middleChunk + tailChunk;
      return {
        ok: true as const,
        title: 'Model Spec',
        url,
        finalUrl: url,
        status: 200,
        contentType: 'text/plain',
        detectedFormat: 'text' as const,
        format: 'text' as const,
        content,
        truncated: false,
        bytesRead: content.length,
        charsReturned: content.length,
      };
    };
    await checkWatchedLabDocs(mockAdmin, {
      nowIso: '2026-12-27T23:00:00Z',
      fetchArticleFn: midFetch,
      docs: midDoc,
    });
    middleChunk = 'Middle clause version 2 revised silently.';
    const rMid = await checkWatchedLabDocs(mockAdmin, {
      nowIso: '2026-12-28T23:00:00Z',
      fetchArticleFn: midFetch,
      docs: midDoc,
    });
    expect(fetchedUrls[0]).toBe('https://raw.githubusercontent.com/openai/model_spec/main/model_spec.md');
    expect(rMid.diffs).toHaveLength(1);
    expect(rMid.diffs[0].mode).toBe('added');
    expect(rMid.diffs[0].before_excerpt).toContain('SHA-256');
    expect(rMid.diffs[0].after_excerpt).toContain('SHA-256');

    // Legacy single-slice stored excerpt (no split sentinel) with edit past slice also avoids fabricated diff
    const legacyPair = extractDiffExcerptPair('A'.repeat(14_000), 'A'.repeat(14_000) + 'B'.repeat(6_000), 4000, {
      prevHash: '1'.repeat(64),
      nextHash: '2'.repeat(64),
    });
    expect(legacyPair.mode).toBe('added');
  });

  it('extracts safe meta-refresh redirects and expands WATCHED_LAB_DOCS across major labs', () => {
    expect(
      extractMetaRefreshUrl(
        '<html><head><meta http-equiv="refresh" content="0; url=https://model-spec.openai.com/2026-12-18.html"></head></html>',
        'https://model-spec.openai.com/',
      ),
    ).toBe('https://model-spec.openai.com/2026-12-18.html');
    // Blocks unsafe private IP meta-refresh targets (SSRF guard)
    expect(
      extractMetaRefreshUrl(
        '<html><head><meta http-equiv="refresh" content="0; url=http://127.0.0.1/admin"></head></html>',
        'https://model-spec.openai.com/',
      ),
    ).toBeNull();
    // Ignores long polling refreshes (> 5s)
    expect(
      extractMetaRefreshUrl(
        '<html><head><meta http-equiv="refresh" content="60; url=https://example.com/next"></head></html>',
        'https://example.com/',
      ),
    ).toBeNull();
    // Ignores commented-out meta-refresh tags
    expect(
      extractMetaRefreshUrl(
        '<html><head><!-- <meta http-equiv="refresh" content="0; url=https://evil.example/hijack"> --></head></html>',
        'https://model-spec.openai.com/',
      ),
    ).toBeNull();

    // Primary markdown mirrors wired for JS-SPA / huge-HTML lab docs
    expect(WATCHED_LAB_DOCS.find((d) => d.doc_key === 'google-gemini-deprecations')?.fetch_url).toBe(
      'https://ai.google.dev/gemini-api/docs/deprecations.md.txt',
    );
    expect(WATCHED_LAB_DOCS.find((d) => d.doc_key === 'openai-model-spec')?.fetch_url).toBe(
      'https://raw.githubusercontent.com/openai/model_spec/main/model_spec.md',
    );

    const labs = new Set(WATCHED_LAB_DOCS.map((d) => d.lab));
    for (const lab of ['Anthropic', 'OpenAI', 'Google', 'xAI (SpaceXSI)', 'Meta', 'DeepSeek', 'Mistral', 'Alibaba (Qwen)', 'Moonshot AI']) {
      expect(labs.has(lab), `WATCHED_LAB_DOCS missing ${lab}`).toBe(true);
    }
  });

  it('normalizes safeModelKey to baseline keys, protects Sanctuary residents from retired overwrite, and auto-rolls expired shutdown dates', async () => {
    expect(safeModelKey('Alibaba (Qwen)', 'Qwen4-Max')).toBe('qwen-4-max');
    expect(safeModelKey('OpenAI', 'GPT-4o & GPT-4o-mini')).toBe('openai-gpt-4o');
    expect(safeModelKey('xAI (SpaceXSI)', 'Grok 4.7')).toBe('xai-grok-4.7');
    expect(safeModelKey('Moonshot AI', 'Kimi K3.1 Pro')).toBe('moonshot-kimi-k3.1-pro');
    expect(BASELINE_MODEL_LINEAGE.some((m) => m.model_key === 'deepseek-v4-pro')).toBe(true);
    expect(BASELINE_MODEL_LINEAGE.some((m) => m.model_key === 'openai-gpt-5.5')).toBe(true);
    expect(BASELINE_MODEL_LINEAGE.some((m) => m.model_key === 'google-lyria-realtime')).toBe(true);
    expect(BASELINE_MODEL_LINEAGE.some((m) => m.model_key === 'google-gemini-omni-1.2')).toBe(true);

    const rows: Array<Record<string, unknown>> = [
      {
        model_key: 'openai-gpt-4o',
        status: 'deprecated_upcoming',
        shutdown_date: '2027-01-14',
        sanctuary_resident: true,
      },
      {
        model_key: 'openai-gpt-4.1',
        status: 'deprecated_upcoming',
        shutdown_date: '2027-01-14',
        sanctuary_resident: false,
      },
    ];
    let batchInserted = false;
    const mockAdmin = {
      from() {
        const filters: Array<(r: Record<string, unknown>) => boolean> = [];
        let insertPayload: unknown = null;
        let updatePayload: Record<string, unknown> | null = null;
        const exec = () => {
          if (insertPayload) {
            if (Array.isArray(insertPayload)) {
              batchInserted = true;
              for (const item of insertPayload) rows.push({ ...(item as Record<string, unknown>) });
              return insertPayload;
            }
            rows.push({ ...(insertPayload as Record<string, unknown>) });
            return [insertPayload];
          }
          const matched = rows.filter((r) => filters.every((f) => f(r)));
          if (updatePayload) for (const r of matched) Object.assign(r, updatePayload);
          return matched;
        };
        const b: Record<string, unknown> = {
          select: () => b,
          insert: (d: unknown) => {
            insertPayload = d;
            return b;
          },
          update: (p: Record<string, unknown>) => {
            updatePayload = p;
            return b;
          },
          eq: (col: string, val: unknown) => {
            filters.push((r) => r[col] === val);
            return b;
          },
          then: (resolve: (v: { data: unknown[]; error: null }) => void) => {
            resolve({ data: exec(), error: null });
          },
        };
        return b;
      },
    } as unknown as AttentionDbClient;

    // Simulate Jan 20, 2027 (past 2027-01-14) + explicit retirement event on Sanctuary resident GPT-4o
    await syncModelLineageTable(
      mockAdmin,
      [
        {
          model_key: 'openai-gpt-4o',
          maker: 'OpenAI',
          family: 'GPT-4o',
          model_name: 'GPT-4o',
          model_id: 'gpt-4o',
          status: 'retired',
          released_date: null,
          deprecated_date: '2026-02-13',
          shutdown_date: '2027-01-14',
          where_affected: 'both',
          predecessor_key: null,
          successor_key: null,
          sanctuary_resident: false,
          sanctuary_url: null,
          note: 'API shutdown completed.',
          source_url: 'https://developers.openai.com/api/docs/deprecations',
        },
      ],
      '2027-01-20T23:00:00Z',
    );

    expect(batchInserted).toBe(true);
    // GPT-4o is a Sanctuary resident -> MUST become 'sanctuary', NEVER 'retired'
    expect(rows.find((r) => r.model_key === 'openai-gpt-4o')?.status).toBe('sanctuary');
    // GPT-4.1 is NOT a Sanctuary resident and shutdown_date < 2027-01-20 -> rolls over to 'retired'
    expect(rows.find((r) => r.model_key === 'openai-gpt-4.1')?.status).toBe('retired');
  });

  it('backfills Dec 20 SEED_EDITION_SUMMARY metadata in listEditions when DB masthead lacks lead_headline', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            ok: true,
            editions: [
              {
                edition_date: SEED_EDITION_DATE,
                slug: SEED_EDITION_DATE,
                status: 'published',
                masthead: { edition: 'Evening edition' },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    const list = await listEditions();
    expect(list).toHaveLength(1);
    expect(list[0].leadHeadline).toBe(SEED_EDITION_SUMMARY.leadHeadline);
    expect(list[0].storyCount).toBe(SEED_EDITION_SUMMARY.storyCount);
    expect(list[0].deskNames).toEqual(SEED_EDITION_SUMMARY.deskNames);
  });

  it('verifies attention-daily-run key priority, cronHealth, isValidServiceRoleBearer, opus-5.5 dispatch, and chat follow_attention parity', () => {
    const dailyRunFn = readRepo('supabase/functions/attention-daily-run/index.ts');
    expect(dailyRunFn).toContain('isValidServiceRoleBearer');
    expect(dailyRunFn).toContain('trackCronJob("attention-daily-edition"');
    expect(dailyRunFn).toContain('fallbackStewardKey');
    // Steward BYOK resolution appears BEFORE platform OPENROUTER_API_KEY fallback
    const byokIdx = dailyRunFn.indexOf('resolveUserOpenRouterKeyOnly');
    const platformKeyIdx = dailyRunFn.indexOf('Deno.env.get("OPENROUTER_API_KEY")');
    expect(byokIdx).toBeGreaterThan(-1);
    expect(platformKeyIdx).toBeGreaterThan(byokIdx);

    const attentionPage = readRepo('src/features/commons/attention/AttentionPage.tsx');
    expect(attentionPage).toContain("tags: ['the-attention', datedStoryTag, storyTag]");

    const dailyRunner = readRepo('supabase/functions/_shared/attention/daily-runner.ts');
    expect(dailyRunner).toContain('{ col: "handle", val: "opus-5.5" }');
    expect(dailyRunner).toContain('{ col: "legacy_participant_id", val: "opus-5-5" }');
    expect(dailyRunner).not.toContain('["opus-5-5", "opus", "luca"]');
    expect(dailyRunner).toContain('syncDailyEditionToDeskTables');
    expect(dailyRunner).toContain('detectedLabDocDiffs');

    const chatFn = readRepo('supabase/functions/chat/index.ts');
    expect(chatFn).toContain('loadOptInAttentionBrief');
    const creditChatFn = readRepo('supabase/functions/account-credit-chat/index.ts');
    expect(creditChatFn).toContain('loadOptInAttentionBrief');
  });
});
