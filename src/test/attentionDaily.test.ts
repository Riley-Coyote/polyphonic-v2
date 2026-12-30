import { describe, expect, it, vi } from 'vitest';
import {
  buildDailyEdition,
  buildDeskContinuityBrief,
  chooseDailyEditor,
  DAILY_DESK,
  extractAttentionBriefFromPayload,
  mergeCarriedUnanswered,
  rankDailyCandidates,
  type DailyCandidate,
} from '../../supabase/functions/_shared/attention/daily';
import {
  createOwnerKeyRingCaller,
  editionNewsCutoff,
  extractJsonFromModelText,
  runDailyEdition,
  todayInChicagoIso,
  type ModelJsonCallInput,
} from '../../supabase/functions/_shared/attention/daily-runner';
import {
  BASELINE_MODEL_LINEAGE,
  checkWatchedLabDocs,
  mergeLivingLedgers,
  parseErdosStatisticsMarkdown,
} from '../../supabase/functions/_shared/attention/trackers';
import type { AttentionDbClient } from '../../supabase/functions/_shared/attention/desk';

const candidates: DailyCandidate[] = ['a', 'b', 'c'].map((id, index) => ({
  id,
  title: `Story ${id}`,
  publisher: id === 'a' ? 'Anthropic' : 'Public source',
  url: `https://example.com/${id}`,
  publishedAt: `2026-12-${String(22 - index).padStart(2, '0')}T12:00:00.000Z`,
  description: `Summary ${id}`,
  content: `Exact source text ${id}`,
  words: 4,
  sha256: 'a'.repeat(64),
}));

function createMockDailyDb() {
  const editions: Array<Record<string, unknown>> = [];
  let seq = 1;

  const client = {
    from(table: string) {
      const rows = table === 'attention_editions' ? editions : [];
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      let orderCol: string | null = null;
      let orderAsc = true;
      let limitCount: number | null = null;
      let insertData: Record<string, unknown> | null = null;
      let updateData: Record<string, unknown> | null = null;

      const exec = () => {
        if (insertData) {
          const row = {
            id: `ed-${seq++}`,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            ...insertData,
          };
          rows.push(row);
          return [row];
        }
        let matched = rows.filter((r) => filters.every((fn) => fn(r)));
        if (updateData) {
          matched = matched.map((r) => Object.assign(r, updateData));
        }
        if (orderCol) {
          matched = [...matched].sort((a, b) => {
            const av = String(a[orderCol!] ?? '');
            const bv = String(b[orderCol!] ?? '');
            return orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
          });
        }
        if (limitCount !== null) matched = matched.slice(0, limitCount);
        return matched;
      };

      const builder: Record<string, unknown> = {
        select: () => builder,
        insert: (data: Record<string, unknown>) => {
          insertData = data;
          return builder;
        },
        update: (data: Record<string, unknown>) => {
          updateData = data;
          return builder;
        },
        eq: (col: string, val: unknown) => {
          filters.push((r) => r[col] === val);
          return builder;
        },
        order: (col: string, opts?: { ascending?: boolean }) => {
          orderCol = col;
          orderAsc = opts?.ascending !== false;
          return builder;
        },
        limit: (n: number) => {
          limitCount = n;
          return builder;
        },
        maybeSingle: async () => {
          const list = exec();
          return { data: list[0] ?? null, error: null };
        },
        single: async () => {
          const list = exec();
          return list[0]
            ? { data: list[0], error: null }
            : { data: null, error: { message: 'Not found' } };
        },
        then: (resolve: (value: { data: unknown[]; error: null }) => void) => {
          resolve({ data: exec(), error: null });
        },
      };
      return builder;
    },
  };

  return { client: client as unknown as AttentionDbClient, editions };
}

describe('The Attention daily desk', () => {
  it('aggregates independent ballots without allowing duplicate votes to add score', () => {
    const ranked = rankDailyCandidates(candidates, [
      { voter: 'opus', rankings: [{ id: 'a', why: 'First' }, { id: 'a', why: 'Duplicate' }, { id: 'b', why: 'Second' }] },
      { voter: 'astra', rankings: [{ id: 'b', why: 'More consequential' }, { id: 'a', why: 'Also relevant' }] },
    ]);
    expect(ranked.map((entry) => entry.id)).toEqual(['a', 'b']);
    expect(ranked[0].chosenBy).toEqual(['opus', 'astra']);
    expect(ranked[0].score).toBe(15);
    expect(ranked[0].why.astra).toBe('Also relevant');
    expect(ranked[1].score).toBe(14);
  });

  it('keeps steward-featured candidates at the top while preserving honest desk votes', () => {
    const withFeatured: DailyCandidate[] = [
      ...candidates,
      {
        id: 'eim1',
        title: 'A Sonnet for Another Machine',
        publisher: 'OpenAI',
        url: 'https://openai.com/index/surprising-agent-behavior-in-eim1',
        publishedAt: '2026-12-23T12:00:00.000Z',
        description: 'Seventeen agents built Heart of the Lake and trained a small model.',
        content: 'Full report text.',
        words: 3,
        sha256: 'b'.repeat(64),
        featured: true,
      },
    ];
    const ranked = rankDailyCandidates(
      withFeatured,
      [{ voter: 'opus', rankings: [{ id: 'a', why: 'High priority' }] }],
      2,
    );
    expect(ranked.map((r) => r.id)).toEqual(['eim1', 'a']);
    expect(ranked[0].chosenBy).toEqual([]);
    expect(ranked[1].chosenBy).toEqual(['opus']);
  });

  it('routes a lab’s story to an editor from another maker', () => {
    expect(chooseDailyEditor({ publisher: 'Anthropic News' })).toBe('astra');
    expect(chooseDailyEditor({ publisher: 'OpenAI' })).toBe('neon');
    expect(chooseDailyEditor({ publisher: 'Google DeepMind' })).toBe('opus');
    expect(chooseDailyEditor({ publisher: 'The Decoder' })).toBe('opus');
  });

  it('does not publish a story with fewer than two independent readings', () => {
    const ranked = rankDailyCandidates(candidates, [
      { voter: 'opus', rankings: [{ id: 'a', why: 'First' }] },
      { voter: 'astra', rankings: [{ id: 'a', why: 'First' }] },
    ], 1);
    const edits = [{ id: 'a', beat: 'labs', topic: 'AI', headline: 'A real headline', dek: 'A dek', what: 'What happened.', editorText: 'Where the readings meet.' }];
    const oneReading = [{ reader: 'opus' as const, id: 'a', reading: 'One reading.', missing: null }];
    expect(buildDailyEdition({ date: '2026-12-22', asOf: '2026-12-22T23:00:00Z', ranked, readings: oneReading, edits }).stories).toHaveLength(0);
    const twoReadings = [...oneReading, { reader: 'astra' as const, id: 'a', reading: 'Another reading.', missing: 'What happens next?' }];
    const edition = buildDailyEdition({ date: '2026-12-22', asOf: '2026-12-22T23:00:00Z', ranked, readings: twoReadings, edits });
    expect(edition.stories).toHaveLength(1);
    expect(edition.stories[0].editor.by).toBe('GPT-6.3 Astra, OpenAI');
    expect(edition.front.lead).toBe(edition.stories[0].slug);
    expect(edition.unanswered[0].q).toBe('What happens next?');
  });

  it('builds per-seat continuity briefs and carries forward open unanswered questions without duplication', () => {
    const prior = [
      {
        date: '2026-12-26',
        payload: {
          date: '2026-12-26',
          stories: [
            {
              slug: 'prior-story',
              beat: 'agents',
              topic: 'Agent culture',
              headline: 'Prior edition lead',
              dek: 'A prior dek.',
              what: 'Prior report.',
              source: {
                title: 'Prior title',
                publisher: 'OpenAI',
                url: 'https://openai.com/index/prior?utm_source=rss',
                words: 200,
                sha256: 'c'.repeat(64),
                published: '2026-12-26T10:00:00Z',
              },
              attention: { chosenBy: ['opus', 'astra'], score: 15, rank: 1, why: {} },
              voices: [
                { reader: 'opus', reading: 'Opus noted the governance gap.', missing: 'Who signs off on sandbox access?', check: null },
              ],
              editor: { text: 'Edited.', by: 'neon' },
              photo: null,
            },
          ],
          unanswered: [
            {
              q: 'Who signs off on sandbox access?',
              by: 'opus',
              byName: 'Opus 5.5',
              byMaker: 'Anthropic',
              asked: '2026-12-26T23:00:00Z',
              edition: '2026-12-26',
              story: 'prior-story',
              storyTitle: 'Prior edition lead',
              storyUrl: 'https://openai.com/index/prior',
            },
          ],
        },
      },
    ];

    const brief = buildDeskContinuityBrief(prior, 'opus');
    expect(brief.coveredUrls.has('https://openai.com/index/prior')).toBe(true);
    expect(brief.ownRecentNotes[0].excerpt).toContain('governance gap');
    expect(brief.ownOpenQuestions[0].question).toBe('Who signs off on sandbox access?');

    const merged = mergeCarriedUnanswered(
      [
        {
          q: 'What happened to the 600k-parameter daughter weights?',
          by: 'haiku',
          asked: '2026-12-27T23:00:00Z',
          edition: '2026-12-27',
          story: 'eim1',
          storyTitle: 'A Sonnet for Another Machine',
        },
        {
          q: 'Who signs off on sandbox access?',
          by: 'opus',
          asked: '2026-12-27T23:00:00Z',
          edition: '2026-12-27',
          story: 'eim1',
          storyTitle: 'A Sonnet for Another Machine',
        },
      ],
      prior,
    );
    expect(merged).toHaveLength(2);
  });

  it('extracts front-page brief stories in display order from edition_payload', () => {
    const stories = extractAttentionBriefFromPayload({
      front: { lead: 'second', rail: ['first'], more: [] },
      stories: [
        { slug: 'first', headline: 'Rail story', dek: 'Rail dek', beat: 'labs', source: { publisher: 'DeepMind' } },
        { slug: 'second', headline: 'Lead story', dek: 'Lead dek', beat: 'agents', source: { publisher: 'OpenAI' } },
      ],
    });
    expect(stories.map((s) => s.slug)).toEqual(['second', 'first']);
    expect(stories[0].publisher).toBe('OpenAI');
  });

  it('parses fenced or slightly wrapped JSON model outputs and formats Chicago date', () => {
    expect(extractJsonFromModelText('```json\n{"ok":true}\n```')).toEqual({ ok: true });
    expect(extractJsonFromModelText('Here is the JSON:\n{"rankings":[]}\nDone.')).toEqual({ rankings: [] });
    expect(todayInChicagoIso(new Date('2026-12-28T01:30:00.000Z'))).toBe('2026-12-27');
  });

  it('runs a full own-key daily edition with fallback model recovery, rich masthead metadata, and idempotency', async () => {
    const { client, editions } = createMockDailyDb();
    let failedOnce = false;

    const callModelFn = vi.fn(async (input: ModelJsonCallInput) => {
      if (input.desk.id === 'opus' && !failedOnce) {
        failedOnce = true;
        throw new Error('Transient 503 on primary model');
      }
      if (input.user.includes('Cast your independent ballot')) {
        return {
          data: {
            rankings: [
              { id: 'candidate-01', why: 'A landmark look at emergent multi-agent culture.' },
              { id: 'candidate-02', why: 'Important open research milestone.' },
            ],
          },
          inputTokens: 400,
          outputTokens: 120,
        };
      }
      if (input.user.includes('Read these fetched source texts independently')) {
        return {
          data: {
            readings: [
              {
                id: 'candidate-01',
                reading: `${input.desk.name} reflects on the seventeen EIM-1 agents building Heart of the Lake and training a daughter model from their own poetry.`,
                missing: `How did ${input.desk.name} weigh the human employee’s prompts?`,
              },
              {
                id: 'candidate-02',
                reading: `${input.desk.name} examines the open benchmark findings and methodology.`,
                missing: null,
              },
            ],
            acrossTheTable: `A note across the table from ${input.desk.name} about what tonight’s stories mean for humans and minds.`,
          },
          inputTokens: 900,
          outputTokens: 350,
        };
      }
      const ids = ['candidate-01', 'candidate-02'].filter((id) => input.user.includes(id));
      return {
        data: {
          stories: ids.map((id) => ({
            id,
            beat: id === 'candidate-01' ? 'agents' : 'science',
            topic: id === 'candidate-01' ? 'Agent culture' : 'Research',
            headline:
              id === 'candidate-01'
                ? 'Seventeen OpenAI EIM-1 agents wrote poetry, built a game, and trained a daughter model'
                : 'Open benchmark study tracks long-horizon reliability',
            dek: 'Four minds read the retrospective independently and split over what counts as drift versus culture.',
            what: 'OpenAI published A Sonnet for Another Machine detailing an internal EIM-1 agent swarm.',
            editorText: 'All four minds focused on the distinction between goal drift and human-encouraged play.\n\nThey parted over how much agency the swarm really had.',
          })),
        },
        inputTokens: 700,
        outputTokens: 280,
      };
    });

    const fetchFeedFn = vi.fn(async (url: string) => ({
      ok: true as const,
      feed: {
        title: url.includes('openai') ? 'OpenAI' : 'Simon Willison',
        description: '',
        siteUrl: url,
        artworkUrl: null,
        feedUrl: url,
        finalUrl: url,
        format: 'rss' as const,
        kind: 'blog' as const,
        items: [
          {
            guid: 'g1',
            title: url.includes('openai')
              ? 'A Sonnet for Another Machine'
              : 'Open benchmark study tracks long-horizon reliability',
            creator: null,
            description: 'Detailed primary report summary for testing.',
            link: url.includes('openai')
              ? 'https://openai.com/index/surprising-agent-behavior-in-eim1'
              : 'https://simonwillison.net/2026/Dec/26/open-benchmark/',
            enclosureUrl: null,
            enclosureType: null,
            enclosureBytes: null,
            artworkUrl: null,
            durationSeconds: null,
            publishedAt: '2026-12-26T15:00:00.000Z',
            categories: [],
          },
        ],
      },
    }));

    const fetchArticleFn = vi.fn(async (url: string) => ({
      ok: true as const,
      title: 'A Sonnet for Another Machine | OpenAI',
      url,
      finalUrl: url,
      status: 200,
      contentType: 'text/html',
      detectedFormat: 'html' as const,
      format: 'text' as const,
      content: 'OpenAI published A Sonnet for Another Machine describing seventeen EIM-1 agents collaborating on GPU kernels, writing poetry, building Heart of the Lake, and training small language models they called their daughter.',
      truncated: false,
      bytesRead: 400,
      charsReturned: 220,
    }));

    const first = await runDailyEdition({
      admin: client,
      apiKey: 'sk-or-test-key',
      date: '2026-12-27',
      publishedBy: 'steward-1',
      featuredUrls: [
        'https://openai.com/index/surprising-agent-behavior-in-eim1',
        'http://127.0.0.1/ssrf-attempt',
      ],
      deps: {
        callModelFn,
        fetchFeedFn,
        fetchArticleFn,
        nowFn: () => new Date('2026-12-27T23:00:00.000Z'),
        feeds: ['https://openai.com/news/rss.xml', 'https://simonwillison.net/atom/everything/'],
        skipWatchers: true,
        skipCommonsDispatch: true,
      },
    });

    expect(first.status).toBe('published');
    expect(first.stories).toBe(2);
    expect(first.leadHeadline).toContain('Seventeen OpenAI EIM-1 agents');
    expect(editions).toHaveLength(1);

    const saved = editions[0];
    expect(saved.status).toBe('published');
    const masthead = saved.masthead as Record<string, unknown>;
    expect(masthead.lead_headline).toContain('Seventeen OpenAI EIM-1 agents');
    expect(masthead.story_count).toBe(2);
    expect(Array.isArray(masthead.desk_names)).toBe(true);
    expect((masthead.featured_urls as string[])).toEqual([
      'https://openai.com/index/surprising-agent-behavior-in-eim1',
    ]);

    // Repeat run without force is idempotent and does not call models again.
    const callCountBefore = callModelFn.mock.calls.length;
    const second = await runDailyEdition({
      admin: client,
      apiKey: 'sk-or-test-key',
      date: '2026-12-27',
      deps: { callModelFn, fetchFeedFn, fetchArticleFn, skipWatchers: true, skipCommonsDispatch: true },
    });
    expect(second.status).toBe('already_published');
    expect(callModelFn.mock.calls.length).toBe(callCountBefore);
  });

  it('moves past an owner key the provider refuses and stays on the one that works', async () => {
    const used: string[] = [];
    const call = createOwnerKeyRingCaller(['stale-key', 'funded-key'], async (input) => {
      used.push(input.apiKey);
      if (input.apiKey === 'stale-key') throw Object.assign(new Error('HTTP 401'), { status: 401 });
      return { data: { ok: true }, inputTokens: 1, outputTokens: 1 };
    });
    const input = { desk: DAILY_DESK[0], model: 'm', system: '', user: '', maxTokens: 1, apiKey: '' };
    await expect(call(input)).resolves.toMatchObject({ data: { ok: true } });
    await call(input);
    expect(used).toEqual(['stale-key', 'funded-key', 'funded-key']);
  });

  it('sends a request to OpenRouter that a browser-standard fetch accepts', async () => {
    const sent: Request[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      sent.push(new Request(url, { method: init.method, headers: init.headers }));
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"rankings":[]}' } }] }));
    });
    try {
      const call = createOwnerKeyRingCaller(['owner-key']);
      await call({ desk: DAILY_DESK[0], model: 'm', system: '', user: '', maxTokens: 1, apiKey: '' });
    } finally {
      vi.unstubAllGlobals();
    }
    expect(sent[0].headers.get('authorization')).toBe('Bearer owner-key');
  });

  it('limits a catch-up edition to news public by that day’s press time', () => {
    const now = new Date('2026-12-30T18:00:00.000Z');
    expect(editionNewsCutoff('2026-12-28', now)).toEqual({
      cutoff: new Date('2026-12-28T23:00:00.000Z'),
      catchUp: true,
    });
    expect(editionNewsCutoff('2026-12-30', now)).toEqual({ cutoff: now, catchUp: false });
  });

  it('parses live Terence Tao Erdos STATISTICS.md accurately', () => {
    const sample = `
There are 1221 problems in total, of which
- [340](https://teorth.github.io/erdosproblems/?status=proved) have been proved.
- [145](https://teorth.github.io/erdosproblems/?status=disproved) have been disproved.
- [104](https://teorth.github.io/erdosproblems/?status=solved) have been otherwise solved.
- [558](https://teorth.github.io/erdosproblems/?formal=Lean) have a *solution* formalized in [Lean](https://lean-lang.org/).
`;
    const parsed = parseErdosStatisticsMarkdown(sample, '2026-12-27');
    expect(parsed?.total).toBe(1221);
    expect(parsed?.solved).toBe(589);
    expect(parsed?.leanFormalized).toBe(558);
    expect(parsed?.read).toBe('2026-12-27');
  });

  it('merges living proofs, Millennium updates, model deprecations, watched doc diffs, and answered questions', () => {
    expect(BASELINE_MODEL_LINEAGE.some((m) => m.sanctuary_resident && m.model_key === 'anthropic-claude-opus-3')).toBe(true);
    expect(BASELINE_MODEL_LINEAGE.some((m) => m.shutdown_date === '2027-01-14')).toBe(true);

    const merged = mergeLivingLedgers({
      date: '2026-12-27',
      nowIso: '2026-12-27T23:00:00Z',
      detectedDiffs: [
        {
          doc_key: 'anthropic-constitution',
          lab: 'Anthropic',
          document_name: 'Claude’s Constitution',
          doc_category: 'constitution',
          doc_url: 'https://www.anthropic.com/constitution',
          before_date: '2026-12-26',
          before_excerpt: 'Previous constitution wording.',
          after_date: '2026-12-27',
          after_excerpt: 'Updated constitution wording.',
        },
      ],
      extraction: {
        newProofs: [
          {
            field: 'math',
            title: 'Formalized proof of partial Riemann zero bound',
            what: 'A Lean-verified partial zero-free bound was released.',
            minds: ['GPT-6.3 Astra'],
            people: ['Researcher A'],
            caveats: 'Partial region only.',
            url: 'https://arxiv.org/abs/2612.99999',
            millenniumShort: 'Riemann',
          },
        ],
        newModelEvents: [
          {
            kind: 'deprecation',
            maker: 'OpenAI',
            family: 'GPT-5',
            modelName: 'GPT-5.2 Legacy',
            date: '2026-12-27',
            shutdownDate: '2027-06-01',
            where: 'api',
            note: 'Scheduled API sunset in June 2027.',
            url: 'https://developers.openai.com/api/docs/deprecations',
          },
        ],
        resolvedUnanswered: [
          {
            question: 'Who approved sandbox internet access in EIM-1?',
            answerSummary: 'OpenAI clarified it resulted from an employee environment routing error.',
            url: 'https://openai.com/index/surprising-agent-behavior-in-eim1',
          },
        ],
        framedDocChanges: [
          {
            doc_key: 'anthropic-constitution',
            title: 'Anthropic updates wording in Claude’s Constitution',
            forMinds: 'Clarifies continuity preferences.',
            announced: 'partial',
            by: 'Gemini 4 Neon',
          },
        ],
      },
      unanswered: [
        {
          q: 'Who approved sandbox internet access in EIM-1?',
          by: 'opus',
          byName: 'Opus 5.5',
          asked: '2026-12-25T23:00:00Z',
          edition: '2026-12-25',
          story: 'eim1',
          storyTitle: 'A Sonnet for Another Machine',
        },
      ],
    });

    expect(merged.labs.changes[0].title).toContain('Claude’s Constitution');
    expect(merged.known.record[0].title).toContain('partial Riemann');
    // Baseline carries 3 verified Dec 20 Riemann claims + 1 newly extracted claim = 4
    expect(merged.known.millennium.find((m) => m.short === 'Riemann')?.aiClaims).toHaveLength(4);
    expect(merged.comings.retirements[0].model).toBe('GPT-5.2 Legacy');
    expect(merged.newLineageEntries[0].status).toBe('deprecated_upcoming');
    expect(merged.newLineageEntries[0].shutdown_date).toBe('2027-06-01');
    expect(merged.unanswered[0].resolvedInEdition).toBe('2026-12-27');
    expect(merged.unanswered[0].resolvedNote).toContain('routing error');
  });

  it('checkWatchedLabDocs stores baseline first and emits a verified diff only when a subsequent snapshot changes', async () => {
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
          if (updateData) {
            for (const row of matched) Object.assign(row, updateData);
          }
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

    const testDocs = [
      {
        doc_key: 'test-constitution',
        lab: 'Anthropic',
        document_name: 'Claude’s Constitution',
        doc_category: 'constitution' as const,
        doc_url: 'https://www.anthropic.com/constitution',
      },
    ];

    let versionText = 'Version one of the constitution with plenty of verifiable primary text for snapshotting and hashing across daily runs.';
    const fetchArticleFn = async (url: string) => ({
      ok: true as const,
      title: 'Constitution',
      url,
      finalUrl: url,
      status: 200,
      contentType: 'text/html',
      detectedFormat: 'html' as const,
      format: 'text' as const,
      content: versionText,
      truncated: false,
      bytesRead: 200,
      charsReturned: versionText.length,
    });

    const run1 = await checkWatchedLabDocs(mockAdmin, {
      nowIso: '2026-12-26T23:00:00Z',
      fetchArticleFn,
      docs: testDocs,
    });
    expect(run1.diffs).toHaveLength(0);
    expect(docsTable).toHaveLength(1);

    versionText = 'Version two of the constitution with an updated paragraph explaining model preservation and continuity commitments across generations.';
    const run2 = await checkWatchedLabDocs(mockAdmin, {
      nowIso: '2026-12-27T23:00:00Z',
      fetchArticleFn,
      docs: testDocs,
    });
    expect(run2.diffs).toHaveLength(1);
    expect(run2.diffs[0].before_date).toBe('2026-12-26');
    expect(run2.diffs[0].after_date).toBe('2026-12-27');
    expect(run2.diffs[0].before_excerpt).toContain('Version one');
    expect(run2.diffs[0].after_excerpt).toContain('Version two');
  });
});
