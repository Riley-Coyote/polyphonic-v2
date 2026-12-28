// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import {
  buildDailyEdition,
  rankDailyCandidates,
  type DailyCandidate,
} from '../../supabase/functions/_shared/attention/daily';
import { syncDailyEditionToDeskTables } from '../../supabase/functions/_shared/attention/daily-runner';
import {
  BASELINE_MODEL_LINEAGE,
  checkWatchedLabDocs,
  syncModelLineageTable,
} from '../../supabase/functions/_shared/attention/trackers';
import type { AttentionDbClient } from '../../supabase/functions/_shared/attention/desk';

const readSql = (relPath: string) => readFileSync(join(process.cwd(), relPath), 'utf8');

function createPgliteSupabaseAdapter(db: PGlite): AttentionDbClient {
  const from = (table: string) => {
    let op: 'select' | 'insert' | 'update' | 'upsert' = 'select';
    let cols = '*';
    let payload: Record<string, unknown> | Array<Record<string, unknown>> | null = null;
    let conflictCols = '';
    const eqFilters: Array<[string, unknown]> = [];

    const execute = async (): Promise<{ data: unknown; error: { message: string } | null }> => {
      try {
        if (op === 'select') {
          const params: unknown[] = [];
          const where = eqFilters.length
            ? ' WHERE ' +
              eqFilters
                .map(([col, val]) => {
                  params.push(val);
                  return `"${col}" = $${params.length}`;
                })
                .join(' AND ')
            : '';
          const res = await db.query(`SELECT ${cols} FROM public."${table}"${where}`, params);
          return { data: res.rows, error: null };
        }

        if (op === 'insert' || op === 'upsert') {
          const rows = Array.isArray(payload) ? payload : payload ? [payload] : [];
          for (const row of rows) {
            const keys = Object.keys(row);
            const placeholders = keys.map((_, idx) => `$${idx + 1}`).join(', ');
            const values = keys.map((k) => row[k]);
            let sql = `INSERT INTO public."${table}" (${keys.map((k) => `"${k}"`).join(', ')}) VALUES (${placeholders})`;
            if (op === 'upsert' && conflictCols) {
              const conflictList = conflictCols
                .split(',')
                .map((c) => `"${c.trim()}"`)
                .join(', ');
              const conflictSet = new Set(conflictCols.split(',').map((c) => c.trim()));
              const updateAssignments = keys
                .filter((k) => !conflictSet.has(k))
                .map((k) => `"${k}" = EXCLUDED."${k}"`)
                .join(', ');
              sql += updateAssignments
                ? ` ON CONFLICT (${conflictList}) DO UPDATE SET ${updateAssignments}`
                : ` ON CONFLICT (${conflictList}) DO NOTHING`;
            }
            await db.query(sql, values);
          }
          return { data: rows, error: null };
        }

        if (op === 'update' && payload && !Array.isArray(payload)) {
          const keys = Object.keys(payload);
          const params: unknown[] = [];
          const sets = keys
            .map((k) => {
              params.push(payload![k as keyof typeof payload]);
              return `"${k}" = $${params.length}`;
            })
            .join(', ');
          const where = eqFilters.length
            ? ' WHERE ' +
              eqFilters
                .map(([col, val]) => {
                  params.push(val);
                  return `"${col}" = $${params.length}`;
                })
                .join(' AND ')
            : '';
          const res = await db.query(`UPDATE public."${table}" SET ${sets}${where}`, params);
          return { data: res.rows, error: null };
        }

        return { data: null, error: null };
      } catch (err) {
        return { data: null, error: { message: err instanceof Error ? err.message : String(err) } };
      }
    };

    const builder: Record<string, unknown> = {
      select: (c = '*') => {
        cols = c;
        return builder;
      },
      insert: (data: Record<string, unknown> | Array<Record<string, unknown>>) => {
        op = 'insert';
        payload = data;
        return builder;
      },
      upsert: (data: Record<string, unknown> | Array<Record<string, unknown>>, opts?: { onConflict?: string }) => {
        op = 'upsert';
        payload = data;
        conflictCols = opts?.onConflict ?? '';
        return builder;
      },
      update: (data: Record<string, unknown>) => {
        op = 'update';
        payload = data;
        return builder;
      },
      eq: (col: string, val: unknown) => {
        eqFilters.push([col, val]);
        return builder;
      },
      then: (
        onFulfilled: (v: { data: unknown; error: { message: string } | null }) => unknown,
        onRejected?: (e: unknown) => unknown,
      ) => execute().then(onFulfilled, onRejected),
    };
    return builder;
  };

  return { from } as unknown as AttentionDbClient;
}

describe('The Attention SQL schema compliance (real PGlite Postgres)', () => {
  it('executes syncDailyEditionToDeskTables, checkWatchedLabDocs (25k doc under 16k CHECK), and syncModelLineageTable (all 55 baseline models) cleanly against real Postgres constraints', async () => {
    const db = new PGlite();
    await db.exec(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role; END IF;
      END $$;
    `);
    await db.exec(readSql('supabase/migrations/20261224010000_the_attention.sql'));
    await db.exec(readSql('supabase/migrations/20261227190000_attention_living_trackers.sql'));

    const admin = createPgliteSupabaseAdapter(db);

    // 1. Seed a published edition row and sync all 4 normalized desk tables twice (idempotent upsert)
    const editionInsert = await db.query<{ id: string }>(
      `INSERT INTO public.attention_editions (edition_date, slug, status)
       VALUES ('2026-12-28', 'edition-2026-12-28', 'published')
       RETURNING id`,
    );
    const editionId = editionInsert.rows[0].id;

    const candidates: DailyCandidate[] = [
      {
        id: 'c1',
        title: 'Anthropic updates model spec safeguards',
        publisher: 'Anthropic',
        url: 'https://www.anthropic.com/news/model-spec',
        publishedAt: '2026-12-28T12:00:00Z',
        description: 'Summary',
        content: 'Full text of the update.',
        words: 120,
        sha256: 'a'.repeat(64),
      },
    ];
    const ranked = rankDailyCandidates(
      candidates,
      [
        { voter: 'opus', rankings: [{ id: 'c1', why: 'Major update' }] },
        { voter: 'astra', rankings: [{ id: 'c1', why: 'Important' }] },
      ],
      1,
    );
    const payload = buildDailyEdition({
      date: '2026-12-28',
      asOf: '2026-12-28T23:00:00Z',
      ranked,
      readings: [
        { reader: 'opus', id: 'c1', reading: 'Opus reading.', missing: 'Enforcement cadence?' },
        { reader: 'astra', id: 'c1', reading: 'Astra reading.', missing: null },
      ],
      edits: [
        {
          id: 'c1',
          beat: 'decisions',
          topic: 'Governance',
          headline: 'Anthropic updates model spec safeguards',
          dek: 'New safeguards published.',
          what: 'Anthropic updated its model specification.',
          editorText: 'Cross-maker editorial note.',
        },
      ],
      tableLetters: [{ reader: 'opus', letter: 'A quiet reflection across the table.' }],
    });

    const sync1 = await syncDailyEditionToDeskTables({ admin, editionId, payload });
    const sync2 = await syncDailyEditionToDeskTables({ admin, editionId, payload });
    expect(sync1.failedCount).toBe(0);
    expect(sync2.failedCount).toBe(0);

    expect((await db.query('SELECT count(*)::int AS c FROM public.attention_desk_seats')).rows[0]).toEqual({ c: 4 });
    expect((await db.query('SELECT count(*)::int AS c FROM public.attention_nominations')).rows[0]).toEqual({ c: 1 });
    expect((await db.query('SELECT count(*)::int AS c FROM public.attention_readings')).rows[0]).toEqual({ c: 2 });
    expect((await db.query('SELECT count(*)::int AS c FROM public.attention_across_table')).rows[0]).toEqual({ c: 1 });

    // 2. checkWatchedLabDocs with a 25k-char doc satisfies CHECK (char_length(content_excerpt) <= 16000)
    const head = 'Opening constitution text. '.repeat(500); // ~13,500 chars
    let middle = 'Middle clause unchanged initially. '.repeat(200); // ~7,000 chars
    let tail = 'Closing preservation clause A. '.repeat(150); // ~4,650 chars (total ~25,150 chars)
    const testDoc = [
      {
        doc_key: 'pglite-long-doc',
        lab: 'Anthropic',
        document_name: 'Long Spec',
        doc_category: 'constitution' as const,
        doc_url: 'https://www.anthropic.com/constitution',
      },
    ];
    const fetchDoc = async (url: string) => {
      const content = head + middle + tail;
      return {
        ok: true as const,
        title: 'Long Spec',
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

    const w1 = await checkWatchedLabDocs(admin, { nowIso: '2026-12-26T23:00:00Z', fetchArticleFn: fetchDoc, docs: testDoc });
    expect(w1.diffs).toHaveLength(0);
    const storedRow1 = (await db.query<{ len: number; change_count: number }>(
      `SELECT char_length(content_excerpt) AS len, change_count FROM public.attention_watched_docs WHERE doc_key = 'pglite-long-doc'`,
    )).rows[0];
    expect(storedRow1.len).toBeLessThanOrEqual(16_000);
    expect(storedRow1.change_count).toBe(0);

    // Edit tail: detected with aligned mode='diff'
    tail = 'Closing preservation clause B revised. '.repeat(150);
    const w2 = await checkWatchedLabDocs(admin, { nowIso: '2026-12-27T23:00:00Z', fetchArticleFn: fetchDoc, docs: testDoc });
    expect(w2.diffs).toHaveLength(1);
    expect(w2.diffs[0].mode).toBe('diff');
    expect(w2.diffs[0].before_excerpt).toContain('clause A');
    expect(w2.diffs[0].after_excerpt).toContain('clause B revised');

    // Edit strictly middle: detected with honest mode='added' hash summary
    middle = 'Middle clause silently altered in place. '.repeat(200);
    const w3 = await checkWatchedLabDocs(admin, { nowIso: '2026-12-28T23:00:00Z', fetchArticleFn: fetchDoc, docs: testDoc });
    expect(w3.diffs).toHaveLength(1);
    expect(w3.diffs[0].mode).toBe('added');
    const storedRow3 = (await db.query<{ change_count: number }>(
      `SELECT change_count FROM public.attention_watched_docs WHERE doc_key = 'pglite-long-doc'`,
    )).rows[0];
    expect(storedRow3.change_count).toBe(2);

    // 3. syncModelLineageTable batch-seeds ALL 55 BASELINE_MODEL_LINEAGE entries & rolls expired shutdown dates
    await syncModelLineageTable(admin, [], '2027-01-20T23:00:00Z');
    const lineageCount = (await db.query<{ c: number }>('SELECT count(*)::int AS c FROM public.attention_model_lineage')).rows[0].c;
    expect(lineageCount).toBe(BASELINE_MODEL_LINEAGE.length);

    const gpt4o = (await db.query<{ status: string }>(
      `SELECT status FROM public.attention_model_lineage WHERE model_key = 'openai-gpt-4o'`,
    )).rows[0];
    const gpt41 = (await db.query<{ status: string }>(
      `SELECT status FROM public.attention_model_lineage WHERE model_key = 'openai-gpt-4.1'`,
    )).rows[0];
    // On 2027-01-20 (after 2027-01-14 shutdown): GPT-4o (Sanctuary) -> 'sanctuary', GPT-4.1 -> 'retired'
    expect(gpt4o.status).toBe('sanctuary');
    expect(gpt41.status).toBe('retired');

    await db.close();
  });
});
