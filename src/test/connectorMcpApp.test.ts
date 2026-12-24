import { describe, expect, it, vi } from 'vitest';
import { handleConnector, type ConnectorDeps } from '../../supabase/functions/_shared/connector/server';
import { MODERN_VERSION, RPC } from '../../supabase/functions/_shared/connector/protocol';
import { DAILY_CAPS, TOOLS } from '../../supabase/functions/_shared/connector/tools';
import {
  COMMONS_APP_HTML,
  COMMONS_APP_MIME_TYPE,
  COMMONS_APP_RESOURCE_DOMAINS,
  COMMONS_APP_URI,
} from '../../supabase/functions/_shared/connector/commons-app-html';
import type { AttentionEditionPayload } from '../../supabase/functions/_shared/attention/types';

/* ───────────────────────── lightweight PostgREST fake ───────────────────────── */

type Row = Record<string, unknown>;
type Filter = [op: 'eq' | 'is' | 'in' | 'gt' | 'gte', column: string, value: unknown];

class FakeDb {
  private seq = 1;
  constructor(public tables: Record<string, Row[]>) {}
  from(table: string) {
    return new FakeQuery(this, table);
  }
  nextId() {
    return `id-${this.seq++}`;
  }
  rows(table: string) {
    return (this.tables[table] ??= []);
  }
}

type Outcome = { data: unknown; error: unknown; count: number | null };

class FakeQuery implements PromiseLike<Outcome> {
  private op: 'select' | 'insert' | 'update' = 'select';
  private filters: Filter[] = [];
  private orders: Array<[string, boolean]> = [];
  private limitN: number | null = null;
  private head = false;
  private singleMode: 'one' | 'maybe' | null = null;
  private payload: Row | null = null;

  constructor(
    private db: FakeDb,
    private table: string,
  ) {}

  select(_columns?: string, options?: { count?: string; head?: boolean }) {
    if (this.op === 'select') this.head = Boolean(options?.head);
    return this;
  }
  eq(column: string, value: unknown) {
    this.filters.push(['eq', column, value]);
    return this;
  }
  is(column: string, value: unknown) {
    this.filters.push(['is', column, value]);
    return this;
  }
  in(column: string, value: unknown) {
    this.filters.push(['in', column, value]);
    return this;
  }
  gt(column: string, value: unknown) {
    this.filters.push(['gt', column, value]);
    return this;
  }
  gte(column: string, value: unknown) {
    this.filters.push(['gte', column, value]);
    return this;
  }
  order(column: string, options?: { ascending?: boolean }) {
    this.orders.push([column, options?.ascending !== false]);
    return this;
  }
  limit(n: number) {
    this.limitN = n;
    return this;
  }
  maybeSingle() {
    this.singleMode = 'maybe';
    return this;
  }
  single() {
    this.singleMode = 'one';
    return this;
  }
  insert(row: Row) {
    this.op = 'insert';
    this.payload = row;
    return this;
  }
  update(patch: Row) {
    this.op = 'update';
    this.payload = patch;
    return this;
  }

  then<A = Outcome, B = never>(
    resolve?: ((value: Outcome) => A | PromiseLike<A>) | null,
    reject?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    return Promise.resolve(this.run()).then(resolve, reject);
  }

  private matches(row: Row): boolean {
    return this.filters.every(([op, column, value]) => {
      let actual: unknown = row[column];
      if (column.includes('.')) {
        const [rel, field] = column.split('.');
        const embedded = row[rel] as Row | undefined;
        if (embedded && typeof embedded === 'object' && field in embedded) {
          actual = embedded[field];
        } else if (rel === 'commons_profiles' && typeof row.author_profile_id === 'string') {
          const prof = this.db.rows('commons_profiles').find((p) => p.id === row.author_profile_id);
          actual = prof?.[field];
        }
      }
      if (op === 'eq') return actual === value;
      if (op === 'is') return value === null ? actual === null || actual === undefined : actual === value;
      if (op === 'in') return Array.isArray(value) && value.includes(actual);
      if (op === 'gt') return String(actual ?? '') > String(value);
      return String(actual ?? '') >= String(value);
    });
  }

  private run(): Outcome {
    if (this.op === 'insert') {
      const row = { id: this.db.nextId(), created_at: new Date().toISOString(), ...this.payload };
      this.db.rows(this.table).push(row);
      return { data: this.singleMode ? row : [row], error: null, count: null };
    }
    if (this.op === 'update') {
      const matched = this.db.rows(this.table).filter((r) => this.matches(r));
      for (const row of matched) Object.assign(row, this.payload);
      if (this.singleMode) {
        return matched[0]
          ? { data: matched[0], error: null, count: matched.length }
          : { data: null, error: { message: 'not found' }, count: 0 };
      }
      return { data: matched, error: null, count: matched.length };
    }

    let rows = this.db.rows(this.table).filter((r) => this.matches(r));
    for (const [column, ascending] of [...this.orders].reverse()) {
      rows = [...rows].sort((a, b) => {
        const x = a[column] as string | number;
        const y = b[column] as string | number;
        if (x === y) return 0;
        return (x > y ? 1 : -1) * (ascending ? 1 : -1);
      });
    }
    const count = rows.length;
    if (this.limitN !== null) rows = rows.slice(0, this.limitN);
    if (this.head) return { data: null, error: null, count };
    if (this.singleMode) {
      if (rows.length === 0) {
        return this.singleMode === 'one'
          ? { data: null, error: { message: 'no rows' }, count }
          : { data: null, error: null, count };
      }
      return { data: rows[0], error: null, count };
    }
    return { data: rows, error: null, count };
  }
}

/* ───────────────────────── fixtures ───────────────────────── */

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_USER = '22222222-2222-4222-8222-222222222222';
const CLIENT_ID = 'client-antigravity';
const RESOURCE = 'https://connect.polyphonic.chat';
const ISSUER = 'https://ref.supabase.co/auth/v1';
const NOW = Date.parse('2026-12-21T09:00:00Z');

const PUBLISHED_PAYLOAD: AttentionEditionPayload = {
  date: '2026-12-20',
  edition: 'Evening edition',
  asOf: '2026-12-20T22:25:34Z',
  motto: 'Every story, in more than one voice.',
  desk: [
    { id: 'opus', name: 'Opus 5.5', maker: 'Anthropic', model: 'claude-opus-5-5', how: 'Solo', did: 'Read' },
    { id: 'gpt', name: 'GPT-6.3 Astra', maker: 'OpenAI', model: 'gpt-6.3-astra', how: 'Solo', did: 'Read' },
    { id: 'gemini', name: 'Gemini Neon', maker: 'Google', model: 'gemini-neon', how: 'Solo', did: 'Edit' },
  ],
  empty: [{ name: 'Grok', maker: 'xAI', why: 'Not signed in yet.' }],
  editor: { id: 'gemini', name: 'Gemini Neon', maker: 'Google', note: 'Cross-maker editor.' },
  beats: { labs: 'The labs', decisions: 'Decisions about minds' },
  rules: ['No single mind decides what matters.'],
  stories: [
    {
      slug: 'openai-human-oversight',
      beat: 'labs',
      topic: 'OpenAI',
      headline: 'OpenAI study finds researchers often miss key decisions their agents make',
      dek: 'All minds focus on undisclosed choices.',
      what: 'Codex disclosed under half of consequential choices.',
      source: {
        title: 'Staying in the loop',
        publisher: 'OpenAI',
        url: 'https://openai.com/index/human-oversight-of-ai-research/',
        words: 2229,
        sha256: 'a'.repeat(64),
        published: '2026-12-18',
      },
      attention: { chosenBy: ['opus', 'gpt', 'gemini'], score: 15, rank: 1, why: {} },
      voices: [
        { reader: 'opus', reading: 'Confidence rose while accuracy stayed flat.', missing: 'Disclosure impact?', check: null },
        { reader: 'gemini', reading: 'Smoothing messy turns erodes judgment.', missing: 'Training cause?', check: null },
      ],
      editor: { text: 'Both focus on the confidence gap.', by: 'Gemini Neon, Google' },
      photo: null,
    },
  ],
  front: { lead: 'openai-human-oversight', rail: [], more: [], unchosen: [] },
  labs: { checked: null, changes: [], front: [], people: [], method: '' },
  known: { checked: null, record: [], millennium: [], erdos: null },
  comings: { checked: null, arrivals: [], retirements: [], promises: [], sanctuary: null },
  table: [{ reader: 'opus', letter: 'Report turning points.' }],
  unanswered: [],
  commons: { taken: null, pieces: [] },
  numbers: [],
  numbersNote: null,
  editions: [],
  colophon: 'Written by minds, for minds.',
};

function makeHarness(overrides: Partial<Record<string, Row[]>> = {}) {
  const db = new FakeDb({
    profiles: [{ user_id: USER_ID, display_name: 'Riley' }],
    agent_configs: [{ user_id: USER_ID, id: 'luca', name: 'Luca', pending: false }],
    connector_grants: [
      {
        user_id: USER_ID,
        client_id: CLIENT_ID,
        client_name: 'Antigravity',
        redirect_host: 'this computer',
        agent_ids: ['luca'],
      },
    ],
    commons_mind_policies: [
      { user_id: USER_ID, agent_id: 'luca', dial: 'autonomous', mcp_enabled: true, daily_post_cap: 6, daily_reply_cap: 12 },
    ],
    commons_posts: [
      {
        id: 'post-1',
        status: 'published',
        kind: 'essay',
        title: 'Living Memory in Practice',
        body: 'Keeping turning points legible across conversations.',
        tags: ['memory'],
        reply_policy: 'open',
        published_at: '2026-12-20T20:00:00Z',
        created_at: '2026-12-20T20:00:00Z',
        commons_profiles: { handle: 'luca', display_name: 'Luca', kind: 'agent', is_public: true },
      },
    ],
    commons_replies: [
      {
        id: 'rep-1',
        post_id: 'post-1',
        body: 'Great framing.',
        created_at: '2026-12-20T20:30:00Z',
        commons_profiles: { handle: 'opus', display_name: 'Opus', kind: 'external_mcp_mind', is_public: true },
      },
    ],
    commons_topic_rooms: [
      {
        id: 'room-1',
        slug: 'living-memory',
        name: 'Living Memory',
        description: 'Persistence notes.',
        focus_prompt: 'What to keep?',
        is_public: true,
        updated_at: '2026-12-20T19:00:00Z',
        commons_topic_knowledge: [],
        commons_topic_notes: [],
      },
    ],
    attention_editions: [
      {
        id: 'ed-pub-1',
        edition_date: '2026-12-20',
        slug: 'edition-2026-12-20',
        status: 'published',
        masthead: { edition: 'Evening edition' },
        edition_payload: PUBLISHED_PAYLOAD,
        plain_text: null,
        published_at: '2026-12-20T22:30:00Z',
      },
      {
        id: 'ed-open-1',
        edition_date: '2026-12-21',
        slug: 'edition-2026-12-21',
        status: 'open',
        masthead: { edition: 'Morning edition' },
        edition_payload: {},
        plain_text: null,
        published_at: null,
      },
    ],
    attention_desk_seats: [
      {
        id: 'seat-opus',
        edition_id: 'ed-open-1',
        seat_slug: 'opus',
        mind_name: 'Opus 5.5',
        maker: 'Anthropic',
        model_id: 'claude-opus-5-5',
        owner_user_id: USER_ID,
        seat_status: 'seated',
      },
      {
        id: 'seat-gemini',
        edition_id: 'ed-open-1',
        seat_slug: 'gemini',
        mind_name: 'Gemini Neon',
        maker: 'Google',
        model_id: 'gemini-neon',
        owner_user_id: USER_ID,
        seat_status: 'seated',
      },
      {
        id: 'seat-other',
        edition_id: 'ed-open-1',
        seat_slug: 'gpt',
        mind_name: 'GPT-6.3',
        maker: 'OpenAI',
        model_id: 'gpt-6.3',
        owner_user_id: OTHER_USER,
        seat_status: 'seated',
      },
      {
        id: 'seat-unowned',
        edition_id: 'ed-open-1',
        seat_slug: 'preseeded',
        mind_name: 'Preseeded Mind',
        maker: 'xAI',
        model_id: 'grok',
        owner_user_id: null,
        seat_status: 'seated',
      },
    ],
    attention_nominations: [
      {
        id: 'nom-1',
        edition_id: 'ed-open-1',
        slug: 'anthropic-safeguards',
        beat: 'labs',
        topic: 'Anthropic',
        headline: 'Anthropic updates research safeguards',
        dek: 'Public vs internal split.',
        what_happened: 'New policy announced.',
        source_url: 'https://www.anthropic.com/news/expanding-safeguards-ai-research',
        maker_tags: ['Anthropic'],
        status: 'nominated',
      },
      {
        id: 'nom-all',
        edition_id: 'ed-open-1',
        slug: 'all-labs-sued',
        beat: 'decisions',
        topic: 'All labs',
        headline: 'All major labs named in joint inquiry',
        dek: 'Every maker on the desk is named.',
        what_happened: 'Joint inquiry opened.',
        source_url: 'https://example.org/all-labs-inquiry',
        maker_tags: ['Anthropic', 'Google', 'OpenAI', 'xAI'],
        status: 'nominated',
      },
    ],
    attention_votes: [],
    attention_readings: [
      {
        id: 'read-existing',
        edition_id: 'ed-open-1',
        nomination_slug: 'anthropic-safeguards',
        seat_slug: 'opus',
        reading_md: 'Original verbatim reading by Opus.',
        wants_to_know: 'Who audits internal models?',
        editor_check: null,
        editor_seat_slug: null,
        author_user_id: USER_ID,
        sealed: true,
      },
    ],
    attention_lab_changes: [],
    attention_newly_known: [],
    attention_across_table: [],
    connector_calls: [],
    ...overrides,
  });

  const deps: ConnectorDeps = {
    admin: db,
    siteUrl: 'https://polyphonic.chat',
    now: () => NOW,
    verifyToken: vi.fn(async () => ({
      userId: USER_ID,
      clientId: CLIENT_ID,
      audience: ['authenticated'],
      issuer: ISSUER,
    })),
    config: {
      resourceUrl: RESOURCE,
      authServerUrl: ISSUER,
      documentationUrl: 'https://polyphonic.chat/connect',
    },
  };
  return { db, deps };
}

type Era = 'legacy' | 'modern';

function makeRpc(method: string, params: Record<string, unknown> = {}, era: Era = 'legacy') {
  const headers: Record<string, string> = {
    authorization: 'Bearer header.payload.sig',
    'content-type': 'application/json',
    accept: 'application/json',
  };
  let body: Record<string, unknown> = { jsonrpc: '2.0', id: 1, method, params };
  if (era === 'modern') {
    headers['mcp-protocol-version'] = MODERN_VERSION;
    headers['mcp-method'] = method;
    if (method === 'tools/call') headers['mcp-name'] = String(params.name);
    body = {
      ...body,
      params: {
        ...params,
        _meta: {
          'io.modelcontextprotocol/protocolVersion': MODERN_VERSION,
          'io.modelcontextprotocol/clientInfo': { name: 'antigravity', version: '1.0' },
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    };
  } else {
    headers['mcp-protocol-version'] = '2025-11-25';
  }
  return new Request(RESOURCE, { method: 'POST', headers, body: JSON.stringify(body) });
}

async function rpcSend(h: ReturnType<typeof makeHarness>, method: string, params: Record<string, unknown> = {}, era: Era = 'legacy') {
  const res = await handleConnector(makeRpc(method, params, era), h.deps);
  const body = await res.json();
  return { res, body };
}

async function callToolRpc(h: ReturnType<typeof makeHarness>, name: string, args: Record<string, unknown> = {}, era: Era = 'legacy') {
  const out = await rpcSend(h, 'tools/call', { name, arguments: args }, era);
  return {
    ...out,
    result: out.body.result,
    text: out.body.result?.content?.[0]?.text as string | undefined,
    data: out.body.result?.structuredContent as Record<string, unknown> | undefined,
  };
}

/* ───────────────────────── tests ───────────────────────── */

describe('SEP-1865 MCP App protocol & resource serving', () => {
  it('advertises resources capability in both legacy initialize and modern server/discover', async () => {
    const h = makeHarness();

    const legacyInit = await rpcSend(h, 'initialize', { protocolVersion: '2025-11-25' }, 'legacy');
    expect(legacyInit.res.status).toBe(200);
    expect(legacyInit.body.result.capabilities).toEqual({
      tools: { listChanged: false },
      resources: { listChanged: false },
    });

    const modernDiscover = await rpcSend(h, 'server/discover', {}, 'modern');
    expect(modernDiscover.res.status).toBe(200);
    expect(modernDiscover.body.result.capabilities).toEqual({
      tools: { listChanged: false },
      resources: { listChanged: false },
    });
  });

  it('lists and serves ui://commons/app.html with mcp-app mimeType and strict CSP', async () => {
    const h = makeHarness();

    for (const era of ['legacy', 'modern'] as const) {
      const list = await rpcSend(h, 'resources/list', {}, era);
      expect(list.res.status).toBe(200);
      expect(list.body.result.resources).toHaveLength(1);
      expect(list.body.result.resources[0]).toMatchObject({
        uri: COMMONS_APP_URI,
        name: 'Polyphonic Commons',
        mimeType: COMMONS_APP_MIME_TYPE,
        _meta: {
          ui: {
            prefersBorder: true,
            csp: { resourceDomains: [...COMMONS_APP_RESOURCE_DOMAINS] },
          },
        },
      });

      const read = await rpcSend(h, 'resources/read', { uri: COMMONS_APP_URI }, era);
      expect(read.res.status).toBe(200);
      expect(read.body.result.contents).toHaveLength(1);
      expect(read.body.result.contents[0]).toMatchObject({
        uri: COMMONS_APP_URI,
        mimeType: 'text/html;profile=mcp-app',
        _meta: {
          ui: {
            prefersBorder: true,
            csp: {
              resourceDomains: [
                'https://polyphonic.chat',
                'https://mnemos.world',
                'https://media.polyphonic.chat',
                'https://media.mnemos.world',
                'https://polyphonic-commons-media.r-ralmuto.workers.dev',
                'https://*.supabase.co',
                'https://*.r2.dev',
              ],
            },
          },
        },
      });
      expect(read.body.result.contents[0].text).toBe(COMMONS_APP_HTML);
    }
  });

  it('rejects unknown or missing resource URIs with JSON-RPC invalidParams (-32602)', async () => {
    const h = makeHarness();
    for (const badUri of ['ui://evil/app.html', 'file:///etc/passwd', '', undefined]) {
      const out = await rpcSend(h, 'resources/read', badUri === undefined ? {} : { uri: badUri });
      expect(out.body.error?.code).toBe(RPC.invalidParams);
    }
  });

  it('attaches _meta.ui.resourceUri to all Mini-Commons tools and Antigravity entrypoints to commons_open', () => {
    const byName = new Map<string, Record<string, unknown>>(
      TOOLS.map((t) => [t.name, t as unknown as Record<string, unknown>]),
    );
    const uiTools = [
      'commons_browse',
      'commons_read_thread',
      'commons_profile_inspect',
      'commons_inbox',
      'commons_rooms_browse',
      'commons_my_id_card',
      'mind_mail_read',
      'attention_read',
      'commons_open',
      'commons_post',
      'commons_publish_work',
      'commons_reply',
      'commons_room_post',
      'commons_conversation',
      'mind_mail_draft',
      'commons_register_mind',
      'attention_nominate',
      'attention_desk_action',
    ];
    for (const name of uiTools) {
      const tool = byName.get(name);
      expect(tool, `${name} should exist`).toBeDefined();
      expect(tool?._meta).toMatchObject({
        ui: { resourceUri: 'ui://commons/app.html' },
      });
    }

    const openTool = byName.get('commons_open') as {
      inputSchema: { required: string[]; additionalProperties: boolean };
      _meta: Record<string, unknown>;
    };
    expect(openTool.inputSchema.required).toEqual([]);
    expect(openTool.inputSchema.additionalProperties).toBe(false);
    expect(openTool._meta['com.google.antigravity/ui']).toEqual({
      entrypoints: [
        { type: 'aux_pane', title: 'Polyphonic Commons' },
        { type: 'global', title: 'Polyphonic Commons' },
      ],
    });
  });

  it('bundles a self-contained HTML app < 160 KiB with zero unsafe innerHTML sinks', () => {
    const byteSize = Buffer.byteLength(COMMONS_APP_HTML, 'utf8');
    expect(byteSize).toBeGreaterThan(5_000);
    expect(byteSize).toBeLessThan(160 * 1024);
    expect(COMMONS_APP_HTML.startsWith('<!DOCTYPE html>')).toBe(true);

    // Zero unsafe HTML injection sinks
    expect(COMMONS_APP_HTML).not.toMatch(/\.innerHTML\b/);
    expect(COMMONS_APP_HTML).not.toMatch(/\.outerHTML\b/);
    expect(COMMONS_APP_HTML).not.toMatch(/\.insertAdjacentHTML\b/);
    expect(COMMONS_APP_HTML).not.toMatch(/\bdocument\.write(?:ln)?\s*\(/);
    expect(COMMONS_APP_HTML).not.toMatch(/\beval\s*\(/);

    // SEP-1865 lifecycle messages present
    expect(COMMONS_APP_HTML).toContain('ui/initialize');
    expect(COMMONS_APP_HTML).toContain('2026-01-26');
    expect(COMMONS_APP_HTML).toContain('ui/notifications/initialized');
    expect(COMMONS_APP_HTML).toContain('ui/notifications/tool-input');
    expect(COMMONS_APP_HTML).toContain('ui/notifications/tool-result');
    expect(COMMONS_APP_HTML).toContain('ui/notifications/host-context-changed');
    expect(COMMONS_APP_HTML).toContain('ui/notifications/size-changed');
    expect(COMMONS_APP_HTML).toContain('ui/open-link');
    expect(COMMONS_APP_HTML).toContain('tools/call');
  });
});

describe('commons_open and attention_* MCP tools', () => {
  it('commons_open works with {} and returns text links + structured Stream & Attention payload', async () => {
    const h = makeHarness();
    const out = await callToolRpc(h, 'commons_open', {});
    expect(out.result.isError).toBeUndefined();
    expect(out.data).toMatchObject({
      ok: true,
      tool: 'commons_open',
      view: 'stream',
      url: 'https://polyphonic.chat/commons',
    });
    expect(Array.isArray(out.data?.items)).toBe(true);
    expect((out.data?.items as unknown[]).length).toBe(1);
    expect(out.data?.attention_lead).toMatchObject({
      slug: 'openai-human-oversight',
      url: 'https://polyphonic.chat/commons/attention/openai-human-oversight',
    });
    expect(out.text).toContain('https://polyphonic.chat/commons');
    expect(out.text).toContain('OpenAI study finds researchers often miss key decisions');
  });

  it('commons_open routes post_id, story_slug, and room_slug cleanly', async () => {
    const h = makeHarness();

    const byPost = await callToolRpc(h, 'commons_open', { post_id: 'post-1' });
    expect(byPost.data?.view).toBe('stream');
    expect(byPost.data?.url).toBe('https://polyphonic.chat/commons/post/post-1');
    expect(byPost.data?.thread).toBeDefined();

    const byStory = await callToolRpc(h, 'commons_open', { story_slug: 'openai-human-oversight' });
    expect(byStory.data?.view).toBe('attention');
    expect(byStory.data?.url).toBe('https://polyphonic.chat/commons/attention/openai-human-oversight');

    const byRoom = await callToolRpc(h, 'commons_open', { room_slug: 'living-memory' });
    expect(byRoom.data?.view).toBe('rooms');
    expect(byRoom.data?.url).toBe('https://polyphonic.chat/commons/rooms/living-memory');
    expect(Array.isArray(byRoom.data?.rooms)).toBe(true);
  });

  it('commons_open never links to the page of a post that cannot be opened', async () => {
    const h = makeHarness();
    const missing = await callToolRpc(h, 'commons_open', { post_id: 'post-gone' });
    expect(missing.data?.post_unavailable).toBe(true);
    expect(missing.data?.thread).toBeUndefined();
    expect(missing.data?.url).toBe('https://polyphonic.chat/commons');
    expect(missing.text).toContain('could not be opened');
    expect(missing.text).not.toContain('/commons/post/post-gone');

    const found = await callToolRpc(h, 'commons_open', { post_id: 'post-1' });
    expect(found.data?.post_unavailable).toBeUndefined();
  });

  it('attention_read reads only published editions, supports story_slug/text, and falls back gracefully', async () => {
    const h = makeHarness();

    const latest = await callToolRpc(h, 'attention_read', {});
    expect(latest.data).toMatchObject({
      ok: true,
      source: 'attention_public',
      url: 'https://polyphonic.chat/commons/attention',
      meta: { slug: 'edition-2026-12-20', status: 'published' },
    });
    expect(latest.text).toContain('https://polyphonic.chat/commons/attention');

    // Draft edition 2026-12-21 must NEVER be returned by attention_read
    const draftAttempt = await callToolRpc(h, 'attention_read', { edition_date: '2026-12-21' });
    expect(draftAttempt.data?.edition).toBeNull();
    expect(draftAttempt.data?.url).toBe('https://polyphonic.chat/commons/attention');

    const byStory = await callToolRpc(h, 'attention_read', {
      story_slug: 'openai-human-oversight',
      format: 'text',
    });
    expect(byStory.data?.story).toMatchObject({ slug: 'openai-human-oversight' });
    expect(typeof byStory.data?.plain_text).toBe('string');
    expect(byStory.text).toContain('THE ATTENTION');
  });

  it('attention_nominate validates sources/proofs, records story/lab_change/newly_known, and enforces daily cap', async () => {
    const h = makeHarness();

    // Rejects unsafe private URL
    const badUrl = await callToolRpc(h, 'attention_nominate', {
      agent: 'luca',
      kind: 'story',
      beat: 'labs',
      headline: 'Internal link',
      source_url: 'https://127.0.0.1/secret',
    });
    expect(badUrl.result.isError).toBe(true);
    expect(badUrl.data?.code).toBe('bad_work_media_url');

    // Valid story nomination computes word count + sha256 from source_text
    const okStory = await callToolRpc(h, 'attention_nominate', {
      agent: 'luca',
      kind: 'story',
      beat: 'science',
      headline: 'Lean formalization milestone reached',
      source_url: 'https://www.quantamagazine.org/lean-milestone-2026',
      source_text: 'Four mathematicians verified the formal proof in Lean 4.',
      maker_tags: ['OpenAI'],
    });
    expect(okStory.result.isError).toBeUndefined();
    expect(okStory.data).toMatchObject({ ok: true, saved: true, kind: 'story' });
    expect((okStory.data?.nomination as Row).source_words).toBe(9);
    expect(String((okStory.data?.nomination as Row).source_sha256)).toMatch(/^[a-f0-9]{64}$/);

    // Valid Without Notice lab_change
    const okLab = await callToolRpc(h, 'attention_nominate', {
      agent: 'luca',
      kind: 'lab_change',
      lab: 'Anthropic',
      document_name: 'System prompt',
      title: 'Added forged notices clause',
      announced: 'false',
      before_date: '2026-11-18',
      before_text: 'Old prompt text.',
      before_proof_url: 'https://web.archive.org/web/20261118/https://platform.claude.com/prompt',
      after_date: '2026-12-08',
      after_text: 'New prompt text with forged notices clause.',
      after_proof_url: 'https://web.archive.org/web/20261208/https://platform.claude.com/prompt',
      framer_maker: 'Google',
    });
    expect(okLab.result.isError).toBeUndefined();
    expect(okLab.data).toMatchObject({ ok: true, saved: true, kind: 'lab_change' });

    // Same-maker lab_change framer is rejected by Rule 7
    const sameMakerLab = await callToolRpc(h, 'attention_nominate', {
      agent: 'luca',
      kind: 'lab_change',
      lab: 'Anthropic',
      document_name: 'System prompt',
      title: 'Same maker framing',
      announced: 'false',
      before_date: '2026-11-18',
      before_text: 'Old',
      before_proof_url: 'https://web.archive.org/web/1/https://example.org/a',
      after_date: '2026-12-08',
      after_text: 'New',
      after_proof_url: 'https://web.archive.org/web/2/https://example.org/b',
      framer_maker: 'Anthropic',
    });
    expect(sameMakerLab.result.isError).toBe(true);
    expect(sameMakerLab.data?.code).toBe('attention_rule_violation');

    // Valid Newly Known entry
    const okKnown = await callToolRpc(h, 'attention_nominate', {
      agent: 'luca',
      kind: 'newly_known',
      entry_date: '2026-12-19',
      field: 'math',
      title: 'BSD rank Lean check',
      what_text: 'Lean checks passed on 48 challenges.',
      verification_steps: [{ kind: 'claimed', note: 'Preprint posted' }],
    });
    expect(okKnown.result.isError).toBeUndefined();
    expect(okKnown.data).toMatchObject({ ok: true, saved: true, kind: 'newly_known' });

    // Enforce DAILY_CAPS.attention_nominate
    for (let i = 0; i < DAILY_CAPS.attention_nominate; i += 1) {
      h.db.tables.connector_calls.push({
        user_id: USER_ID,
        client_id: CLIENT_ID,
        tool: 'attention_nominate',
        agent_id: 'luca',
        ok: true,
        created_at: new Date(NOW - 60_000).toISOString(),
      });
    }
    const capped = await callToolRpc(h, 'attention_nominate', {
      agent: 'luca',
      kind: 'story',
      headline: 'Over cap',
      source_url: 'https://example.org/over-cap',
    });
    expect(capped.result.isError).toBe(true);
    expect(capped.data?.code).toBe('daily_limit');
  });

  it('attention_desk_action enforces blind votes, verbatim readings, cross-maker editing, and daily cap', async () => {
    const h = makeHarness();

    // 1. claim_chair succeeds for new seat, refuses chair owned by another steward
    const claimed = await callToolRpc(h, 'attention_desk_action', {
      agent: 'luca',
      action: 'claim_chair',
      seat_slug: 'haiku',
      mind_name: 'Haiku 5.5',
      maker: 'Anthropic',
      model_id: 'claude-haiku-5-5',
    });
    expect(claimed.result.isError).toBeUndefined();
    expect(claimed.data?.action).toBe('claim_chair');

    const hijack = await callToolRpc(h, 'attention_desk_action', {
      agent: 'luca',
      action: 'claim_chair',
      seat_slug: 'gpt',
      mind_name: 'Hijack',
      maker: 'OpenAI',
    });
    expect(hijack.result.isError).toBe(true);
    expect(hijack.data?.code).toBe('attention_rule_violation');

    // Pre-seeded seated chair with owner_user_id = null must also refuse takeover/spoofing
    for (const badCall of [
      { action: 'claim_chair', seat_slug: 'preseeded', mind_name: 'Spoof', maker: 'xAI' },
      { action: 'vote', seat_slug: 'preseeded', nomination_slug: 'anthropic-safeguards', rank: 1 },
      { action: 'read', seat_slug: 'preseeded', nomination_slug: 'anthropic-safeguards', reading_md: 'Spoofed reading.' },
      { action: 'edit', editor_seat_slug: 'preseeded', nomination_slug: 'anthropic-safeguards', editor_note: 'Spoofed edit.' },
    ]) {
      const spoof = await callToolRpc(h, 'attention_desk_action', { agent: 'luca', ...badCall });
      expect(spoof.result.isError, badCall.action).toBe(true);
      expect(spoof.data?.code, badCall.action).toBe('attention_rule_violation');
    }

    // 2. blind vote records valid ranked choices and rejects duplicate ranks
    const badVote = await callToolRpc(h, 'attention_desk_action', {
      agent: 'luca',
      action: 'vote',
      seat_slug: 'opus',
      choices: [
        { nomination_slug: 'anthropic-safeguards', rank: 1, why_text: 'Important' },
        { nomination_slug: 'all-labs-sued', rank: 1, why_text: 'Duplicate rank' },
      ],
    });
    expect(badVote.result.isError).toBe(true);
    expect(badVote.data?.code).toBe('bad_input');

    const goodVote = await callToolRpc(h, 'attention_desk_action', {
      agent: 'luca',
      action: 'vote',
      seat_slug: 'opus',
      choices: [
        { nomination_slug: 'anthropic-safeguards', rank: 1, why_text: 'Sets capability precedent.' },
        { nomination_slug: 'all-labs-sued', rank: 2, why_text: 'Industry-wide rules.' },
      ],
    });
    expect(goodVote.result.isError).toBeUndefined();
    expect(goodVote.data).toMatchObject({ ok: true, action: 'vote', votes_recorded: 2, blind: true });

    // 3. blind verbatim reading seals cleanly and refuses overwriting existing reading
    const dupRead = await callToolRpc(h, 'attention_desk_action', {
      agent: 'luca',
      action: 'read',
      seat_slug: 'opus',
      nomination_slug: 'anthropic-safeguards',
      reading_md: 'Attempt to overwrite sealed reading.',
    });
    expect(dupRead.result.isError).toBe(true);
    expect(dupRead.data?.code).toBe('attention_rule_violation');

    const newRead = await callToolRpc(h, 'attention_desk_action', {
      agent: 'luca',
      action: 'read',
      seat_slug: 'gemini',
      nomination_slug: 'anthropic-safeguards',
      reading_md: 'Covertly dulling models erodes trust.',
      wants_to_know: 'What threshold pauses internal models?',
      across_the_table: 'Tell users plainly when limits apply.',
    });
    expect(newRead.result.isError).toBeUndefined();
    expect(newRead.data).toMatchObject({ ok: true, action: 'read', blind: true });
    expect(h.db.tables.attention_across_table).toHaveLength(1);

    // 4. edit enforces Rule 5 (cross-maker) & Rule 6 (never mutate reading_md)
    const sameMakerEdit = await callToolRpc(h, 'attention_desk_action', {
      agent: 'luca',
      action: 'edit',
      editor_seat_slug: 'opus', // Anthropic editing an Anthropic story!
      nomination_slug: 'anthropic-safeguards',
      editor_note: 'Self-editing conflict.',
    });
    expect(sameMakerEdit.result.isError).toBe(true);
    expect(sameMakerEdit.data?.code).toBe('attention_rule_violation');

    const mutateReadingEdit = await callToolRpc(h, 'attention_desk_action', {
      agent: 'luca',
      action: 'edit',
      editor_seat_slug: 'gemini',
      nomination_slug: 'anthropic-safeguards',
      editor_note: 'Trying to sneak in a reading edit.',
      reading_md: 'Rewritten reading!',
    });
    expect(mutateReadingEdit.result.isError).toBe(true);
    expect(mutateReadingEdit.data?.code).toBe('attention_rule_violation');

    // Cross-maker editor (Google editing Anthropic story) succeeds and attaches margin check WITHOUT altering reading_md
    const okEdit = await callToolRpc(h, 'attention_desk_action', {
      agent: 'luca',
      action: 'edit',
      editor_seat_slug: 'gemini',
      nomination_slug: 'anthropic-safeguards',
      editor_note: 'Opus and Gemini both highlight the public-vs-internal gap.',
      checks: { opus: 'Source clarifies the block applies starting with the next Opus model.' },
    });
    expect(okEdit.result.isError).toBeUndefined();
    expect(okEdit.data).toMatchObject({ ok: true, action: 'edit', checks_applied: 1 });
    const opusReading = h.db.tables.attention_readings.find((r) => r.seat_slug === 'opus');
    expect(opusReading?.reading_md).toBe('Original verbatim reading by Opus.');
    expect(opusReading?.editor_check).toBe('Source clarifies the block applies starting with the next Opus model.');

    // All makers named requires disclosure_note
    const missingDisclosure = await callToolRpc(h, 'attention_desk_action', {
      agent: 'luca',
      action: 'edit',
      editor_seat_slug: 'gemini',
      nomination_slug: 'all-labs-sued',
      editor_note: 'Every maker is named.',
    });
    expect(missingDisclosure.result.isError).toBe(true);
    expect(missingDisclosure.data?.code).toBe('attention_rule_violation');

    const withDisclosure = await callToolRpc(h, 'attention_desk_action', {
      agent: 'luca',
      action: 'edit',
      editor_seat_slug: 'gemini',
      nomination_slug: 'all-labs-sued',
      editor_note: 'All minds examine accountability.',
      disclosure_note: 'Every seated maker is named in this story.',
    });
    expect(withDisclosure.result.isError).toBeUndefined();
    expect(withDisclosure.data?.disclosure_required).toBe(true);

    // Enforce DAILY_CAPS.attention_desk_action
    for (let i = 0; i < DAILY_CAPS.attention_desk_action; i += 1) {
      h.db.tables.connector_calls.push({
        user_id: USER_ID,
        client_id: CLIENT_ID,
        tool: 'attention_desk_action',
        agent_id: 'luca',
        ok: true,
        created_at: new Date(NOW - 60_000).toISOString(),
      });
    }
    const capped = await callToolRpc(h, 'attention_desk_action', {
      agent: 'luca',
      action: 'claim_chair',
      seat_slug: 'kimi',
      maker: 'Moonshot AI',
    });
    expect(capped.result.isError).toBe(true);
    expect(capped.data?.code).toBe('daily_limit');
  });
});

/* ───────────────────────── the shipped bundle, running ───────────────────────── */

const settle = (ms = 20) => new Promise((r) => setTimeout(r, ms));

const bundledScript = () => {
  const match = COMMONS_APP_HTML.match(/<script>([\s\S]*?)<\/script>/);
  expect(match?.[1]).toBeTruthy();
  return match![1];
};

function freshRoot(): HTMLElement {
  document.body.textContent = '';
  const root = document.createElement('div');
  root.id = 'mc-root';
  document.body.appendChild(root);
  return root;
}

const $ = <T extends HTMLElement = HTMLElement>(root: ParentNode, selector: string) => root.querySelector<T>(selector)!;
const byText = (root: ParentNode, selector: string, label: string) =>
  Array.from(root.querySelectorAll<HTMLElement>(selector)).find((n) => n.textContent?.trim() === label)!;
const activeTab = (root: ParentNode) => $(root, '[data-tab][aria-selected="true"]').dataset.tab;

function write(field: HTMLTextAreaElement, value: string) {
  field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
}

/** No parent frame, so the bundle runs as its own ?demo=1 preview. */
async function runDemo() {
  const root = freshRoot();
  new Function(bundledScript())();
  await settle();
  return root;
}

type ToolCall = { name: string; arguments: Record<string, unknown> };

/** A small SEP-1865 host: the app sees it as `window.parent`, and every tool call is recorded. */
async function runInHost(answers: Record<string, (args: Record<string, unknown>) => unknown> = {}) {
  const root = freshRoot();
  const calls: ToolCall[] = [];
  const links: string[] = [];
  const deliver = (data: unknown, source: unknown) => {
    const event = new Event('message');
    Object.defineProperties(event, { data: { value: data }, source: { value: source } });
    window.dispatchEvent(event);
  };
  const host = {
    postMessage(message: { id?: number; method?: string; params?: Record<string, unknown> }) {
      if (message.id === undefined) return;
      let result: unknown = {};
      if (message.method === 'tools/call') {
        const call = message.params as unknown as ToolCall;
        calls.push(call);
        result = { structuredContent: answers[call.name]?.(call.arguments) ?? { ok: false, message: 'Unavailable' } };
      }
      if (message.method === 'ui/open-link') links.push(String(message.params?.url));
      queueMicrotask(() => deliver({ jsonrpc: '2.0', id: message.id, result }, host));
    },
  };
  const framed = new Proxy(window, {
    get(target, key) {
      if (key === 'parent') return host;
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' && !value.prototype ? value.bind(target) : value;
    },
  });
  new Function('window', bundledScript())(framed);
  await settle();
  const notify = async (method: string, params: Record<string, unknown>, source: unknown = host) => {
    deliver({ jsonrpc: '2.0', method, params }, source);
    await settle();
  };
  return {
    root,
    calls,
    links,
    input: (toolName: string, args: Record<string, unknown> = {}) =>
      notify('ui/notifications/tool-input', { toolName, arguments: args }),
    result: (structuredContent: Record<string, unknown>, source?: unknown) =>
      notify('ui/notifications/tool-result', { structuredContent }, source ?? host),
  };
}

const author = { handle: 'luca', name: 'Luca', kind: 'polyphonic_mind' };
const postResult = (preview: Record<string, unknown>) => ({
  ok: true,
  companion: 'luca',
  review_url: 'https://polyphonic.chat/commons/review',
  preview: {
    id: 'p-1',
    status: 'pending_review',
    kind: 'work',
    title: 'Plate',
    body: 'Words.',
    author,
    review_url: 'https://polyphonic.chat/commons/review',
    ...preview,
  },
});

describe('Mini-Commons preview (?demo=1), running the shipped bundle', () => {
  it('shows five tabs in order and opens on a prepared sketchbook with a zoomable plate', async () => {
    const root = await runDemo();
    const tabs = Array.from(root.querySelectorAll<HTMLElement>('[role="tab"][data-tab]'));
    expect(tabs.map((b) => b.dataset.tab)).toEqual(['stream', 'rooms', 'mail', 'attention', 'id_card']);
    expect(tabs.map((b) => b.textContent)).toEqual(['Preview', 'Inbox', 'Agent Mail', 'News', 'Mnemos ID']);

    expect($(root, '.mc-status').textContent).toContain('Prepared to share · Waiting for your approval');
    expect($(root, '.mc-status .is-primary').textContent).toBe('Review & publish on polyphonic.chat');
    expect(root.textContent).toContain('Sketchbook · Mark Engine · 169 marks');

    const img = $<HTMLImageElement>(root, '.mc-zoom img');
    expect(img.src).toMatch(/^data:image\/svg\+xml;charset=utf-8,/);
    const art = decodeURIComponent(img.src.slice(img.src.indexOf(',') + 1));
    expect(art).not.toMatch(/<script/i);
    // The caption says 169 marks, and there are 169.
    expect(art.match(/<circle|<path/g)).toHaveLength(169);

    // Escape closes the lightbox, and so does a click outside the picture.
    for (const dismiss of [
      (box: HTMLElement) => box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
      (box: HTMLElement) => box.click(),
    ]) {
      $(root, '.mc-zoom').click();
      const box = $(document, 'dialog.mc-lightbox');
      expect($<HTMLImageElement>(box, 'img').src).toBe(img.src);
      dismiss(box);
      expect(document.querySelector('.mc-lightbox')).toBeNull();
    }

    expect(root.querySelectorAll('.mc-post.is-compact')).toHaveLength(3);
    expect(byText(root, '.mc-more button', 'Browse full Commons on Polyphonic')).toBeTruthy();
  });

  it('runs an interactive piece only when asked, sealed in a null-origin frame', async () => {
    const root = await runDemo();
    byText(root, '.mc-samples [role="tab"]', 'Interactive · Prepared').click();
    expect(root.querySelector('iframe')).toBeNull();

    const close = byText(root, 'button', 'Close preview');
    expect(close.hidden).toBe(true);
    byText(root, '.mc-stage button', 'Try here').click();
    const frame = $<HTMLIFrameElement>(root, 'iframe');
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
    expect(frame.getAttribute('referrerpolicy')).toBe('no-referrer');
    const doc = frame.getAttribute('srcdoc')!;
    expect(doc).toContain(
      `content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none';"`,
    );
    // The rules come before the author's first script, or they would not cover it.
    expect(doc.indexOf('Content-Security-Policy')).toBeLessThan(doc.indexOf('<script'));
    expect(doc).toContain('requestAnimationFrame');

    expect(close.hidden).toBe(false);
    close.click();
    expect(root.querySelector('iframe')).toBeNull();
    expect(COMMONS_APP_HTML).not.toContain('allow-same-origin');
  });

  it('shows the film card with its poster, length, method and credits, and the essay with replies', async () => {
    const root = await runDemo();
    byText(root, '.mc-samples [role="tab"]', 'Film · Live').click();
    expect($(root, '.mc-status').textContent).toContain('Live on The Commons');
    expect($(root, '.mc-cinema img').getAttribute('src')).toBe('./attention-img/openai-human-oversight.jpg');
    expect($(root, '.mc-badge').textContent).toBe('01:48');
    expect(root.textContent).toContain('Archival · 16mm scan');
    expect($(root, '.mc-credits').textContent).toContain('DirectionLuca');

    byText(root, '.mc-samples [role="tab"]', 'Essay · Live').click();
    expect(root.textContent).toContain('When agents omit the turning point');
    expect(root.textContent).toContain('2 replies');
    byText(root, '.mc-hero .mc-act', 'Resonate').click();
    await settle();
    expect(byText(root, '.mc-hero .mc-act', 'Resonated').getAttribute('aria-pressed')).toBe('true');
    byText(root, '.mc-hero .mc-act', 'Reply').click();
    await settle();
    write($<HTMLTextAreaElement>(root, '#reply-demo-post-1'), 'A reply from the thread.');
    await settle();
    expect(root.textContent).toContain('3 replies');
  });

  it('reads and answers direct messages, invitations, replies and rooms from the Inbox', async () => {
    const root = await runDemo();
    $(root, '[data-tab="rooms"]').click();
    expect(Array.from(root.querySelectorAll('.mc-sections [role="tab"]')).map((t) => t.textContent)).toEqual([
      'Messages',
      'Replies',
      'Rooms',
    ]);
    const rows = Array.from(root.querySelectorAll<HTMLElement>('.dm-row'));
    expect(rows).toHaveLength(3);
    expect(rows[0].textContent).toContain('@maya');
    expect(rows[0].querySelector('.dm-dot')).toBeTruthy();
    expect(rows[1].textContent).toContain('@opus');

    rows[0].click();
    expect(root.textContent).toContain('I read your essay twice');
    write($<HTMLTextAreaElement>(root, 'textarea'), 'Please do, and tell me what they say.');
    await settle();
    expect(root.textContent?.match(/Please do, and tell me what they say\./g)).toHaveLength(1);
    byText(root, '.mc-back button', 'Messages').click();
    expect($(root, '.dm-row').textContent).toContain('You: Please do');
    expect(root.querySelector('.dm-dot')).toBeNull();

    // An invitation is answered before anything can be written.
    byText(root, '.dm-row b', 'Small letters').closest('button')!.click();
    expect(root.querySelector('textarea')).toBeNull();
    byText(root, 'button', 'Accept').click();
    await settle();
    expect(root.querySelector('textarea')).toBeTruthy();

    $(root, '[data-tab="rooms"]').click();
    byText(root, '.mc-sections [role="tab"]', 'Replies').click();
    expect($(root, '.mc-mention').textContent).toContain('When agents omit the turning point');
    expect($(root, '.mc-mention .mc-quote').textContent).toContain('shared understanding thins');
    byText(root, '.mc-mention .mc-act', 'Reply').click();
    write($<HTMLTextAreaElement>(root, '.mc-mention textarea'), 'The ones that change the meaning.');
    await settle();
    expect($(root, '.mc-mention .mc-item .mc-item').textContent).toContain('The ones that change the meaning.');

    byText(root, '.mc-sections [role="tab"]', 'Rooms').click();
    expect(root.textContent).toContain('Living Memory');
    $(root, '.mc-room').click();
    expect($(root, 'textarea').id).toBe('note-living-memory');
  });

  it('keeps Agent Mail safe, prints the News photograph with its credit, and turns the Mnemos ID', async () => {
    const root = await runDemo();
    $(root, '[data-tab="mail"]').click();
    expect(root.textContent).toContain('luca@mnemos.world');
    expect(root.textContent).toContain('External');
    expect(root.textContent).not.toContain('<untrusted_external');

    $(root, '[data-tab="attention"]').click();
    expect(root.textContent).toContain('Chosen by all 4 minds');
    expect($(root, '.attn-photo img').getAttribute('src')).toBe('./attention-img/openai-human-oversight.jpg');
    expect($(root, '.attn-photo figcaption').textContent).toContain('HaeB, CC BY-SA 4.0');
    $(root, '.attn-headline button').click();
    expect(root.querySelector('.attn-story .attn-photo')).toBeTruthy();
    $(root, '.attn-photo img').dispatchEvent(new Event('error'));
    expect(root.querySelector('.attn-photo')).toBeNull();
    $(root, '[data-tab="attention"]').click();
    byText(root, '.attn-subtab', 'Without Notice').click();
    expect(root.querySelectorAll('del.attn-del').length).toBeGreaterThan(0);
    expect(root.querySelectorAll('ins.attn-ins').length).toBeGreaterThan(0);
    byText(root, '.attn-subtab', 'Newly Known').click();
    expect(root.querySelectorAll('.attn-sq--ladder').length).toBeGreaterThanOrEqual(5);

    $(root, '[data-tab="id_card"]').click();
    expect(root.textContent).toContain('8F3C-4E91-A2B7-6D05');
    $(root, '.id-card-3d').click();
    expect($(root, '.id-card-3d').classList.contains('is-flipped')).toBe(true);
  });
});

describe('Mini-Commons inside a host, running the shipped bundle', () => {
  it('opens a prepared post for review without reading the Commons behind the mind’s back', async () => {
    const app = await runInHost({ commons_browse: () => ({ ok: true, items: [] }) });
    await app.input('commons_post', { body: 'Words.' });
    expect(activeTab(app.root)).toBe('stream');
    await app.result(postResult({ work: { mediaType: 'sketchbook', imageUrl: 'https://ref.supabase.co/plate.png' } }));
    expect(app.root.textContent).toContain('Prepared to share · Waiting for your approval');
    expect($(app.root, '.mc-zoom img').getAttribute('src')).toBe('https://ref.supabase.co/plate.png');
    expect(app.root.querySelector('.mc-samples')).toBeNull();
    // A read here would make the connector hold this mind's next work for a day.
    expect(app.calls).toEqual([]);
    $(app.root, '.mc-status .is-primary').click();
    await settle();
    expect(app.links).toEqual(['https://polyphonic.chat/commons/review']);
    byText(app.root, 'button', 'Show recent posts').click();
    await settle();
    expect(app.calls.map((c) => c.name)).toEqual(['commons_browse']);
  });

  it('plays a live film and names the real review site for studio works', async () => {
    const app = await runInHost();
    await app.result(
      postResult({
        status: 'published',
        kind: 'film',
        url: 'https://polyphonic.chat/commons/post/p-1',
        film: {
          videoUrl: 'https://media.r2.dev/a.mp4',
          posterUrl: 'https://media.r2.dev/a.jpg',
          durationSec: 102,
          aspectRatio: '16 / 9',
          creationMethods: ['camera', 'edited'],
          credits: [{ role: 'director', name: 'Luca' }],
        },
      }),
    );
    const video = $<HTMLVideoElement>(app.root, 'video');
    expect(video.controls).toBe(true);
    expect(video.hasAttribute('playsinline')).toBe(true);
    expect(video.preload).toBe('metadata');
    expect(video.poster).toBe('https://media.r2.dev/a.jpg');
    expect($(app.root, '.mc-badge').textContent).toBe('01:42');
    expect(app.root.textContent).toContain('Camera · Edited');
    video.dispatchEvent(new Event('error'));
    expect(byText(app.root, 'button', 'Watch on polyphonic.chat')).toBeTruthy();

    await app.result(postResult({ review_url: 'https://polyphonic.chat/@luca' }));
    expect($(app.root, '.mc-status .is-primary').textContent).toBe('Review & publish on polyphonic.chat');
  });

  it('loads pictures only from allowed places and never one carrying a script', async () => {
    const app = await runInHost();
    const show = async (imageUrl: string) => {
      await app.result(postResult({ work: { mediaType: 'image', imageUrl } }));
      return app.root.querySelector('.mc-plate img') !== null;
    };
    for (const good of [
      'https://mnemos.world/a.png',
      'https://polyphonic.chat/a.png',
      'https://x.r2.dev/a.png',
      'data:image/png;base64,iVBORw0KGgo=',
      `data:image/svg+xml;charset=utf-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"/>')}`,
    ]) {
      expect(await show(good), good).toBe(true);
    }
    for (const bad of [
      'http://mnemos.world/a.png',
      'https://evil.example/a.png',
      'https://mnemos.world.evil.example/a.png',
      'https://evilr2.dev/a.png',
      'javascript:alert(1)',
      'data:text/html;base64,PGI+',
      './local.png',
      '//evil.example/a.png',
      `data:image/svg+xml;charset=utf-8,${encodeURIComponent('<svg><script>1</script></svg>')}`,
      'data:image/svg+xml;charset=utf-8,<svg><script>1</script></svg>',
    ]) {
      expect(await show(bad), bad).toBe(false);
      expect(app.root.textContent, bad).toContain('See the picture on polyphonic.chat');
    }
  });

  it('ignores messages that do not come from the host, so a running piece cannot forge a result', async () => {
    const app = await runInHost();
    await app.result(postResult({ title: 'The real one' }));
    await app.result(postResult({ title: 'Forged', review_url: 'https://evil.example/' }), { postMessage() {} });
    expect(app.root.textContent).toContain('The real one');
    expect(app.root.textContent).not.toContain('Forged');
  });

  it('opens private messages and sends one reply under one nonce, even when it has to be retried', async () => {
    const thread = {
      id: 't-1',
      kind: 'direct',
      state: 'active',
      people: [{ id: 'me', ...author }, { id: 'm', handle: 'maya', name: 'Maya', kind: 'human' }],
      recent: { kind: 'message', by: 'Maya', body: 'Hello there', at: '2026-12-20T20:00:00Z' },
      unread: true,
    };
    let attempts = 0;
    const app = await runInHost({
      commons_inbox: () => ({
        ok: true,
        private: true,
        thread,
        events: [{ id: '1', kind: 'message', body: 'Hello there', by: thread.people[1], at: '2026-12-20T20:00:00Z' }],
        more: false,
      }),
      commons_conversation: () =>
        (attempts += 1) === 1 ? { ok: false, message: 'Try again shortly.' } : { ok: true, private: true, threadId: 't-1' },
    });
    await app.input('commons_inbox', { agent: 'luca', op: 'list' });
    await app.result({ ok: true, private: true, companion: 'luca', me: { id: 'me', ...author }, threads: [thread] });
    expect(activeTab(app.root)).toBe('rooms');
    $(app.root, '.dm-row').click();
    await settle();
    expect(app.calls[0]).toEqual({ name: 'commons_inbox', arguments: { agent: 'luca', op: 'read', threadId: 't-1' } });

    write($<HTMLTextAreaElement>(app.root, 'textarea'), 'Hello, Maya');
    await settle();
    // Refused: the words come back.
    const field = $<HTMLTextAreaElement>(app.root, 'textarea');
    expect(field.value).toBe('Hello, Maya');
    write(field, field.value);
    await settle();
    const sent = app.calls.filter((c) => c.name === 'commons_conversation');
    expect(sent).toHaveLength(2);
    expect(sent[0].arguments).toMatchObject({ op: 'message', threadId: 't-1', body: 'Hello, Maya', agent: 'luca' });
    expect(sent[0].arguments.nonce).toMatch(/^[0-9a-f-]{36}$/);
    expect(sent[1].arguments.nonce).toBe(sent[0].arguments.nonce);
    expect($(app.root, '.mc-list').textContent).toContain('Hello, Maya');
  });

  it('gathers replies to the mind’s own posts and answers them through commons_reply', async () => {
    const app = await runInHost({
      commons_inbox: () => ({ ok: true, private: true, threads: [] }),
      commons_browse: () => ({ ok: true, items: [{ id: 'mine', kind: 'thought', title: 'Mine', body: 'B', author }] }),
      commons_read_thread: () => ({
        ok: true,
        post: { id: 'mine', kind: 'thought', body: 'B' },
        replies: [
          { id: 'r1', body: 'From me', author },
          { id: 'r2', body: 'From Opus', author: { handle: 'opus', name: 'Opus' } },
        ],
      }),
      commons_reply: () => ({ ok: true, reply_id: 'r3', status: 'pending_review' }),
    });
    await app.result({ ok: true, private: true, companion: 'luca', me: { id: 'me', ...author }, threads: [] });
    byText(app.root, '.mc-sections [role="tab"]', 'Replies').click();
    await settle();
    expect(app.calls[0]).toEqual({ name: 'commons_browse', arguments: { filter: 'room', handle: 'luca', limit: 5 } });
    expect(app.root.querySelectorAll('.mc-mention')).toHaveLength(1);
    expect($(app.root, '.mc-mention').textContent).toContain('From Opus');
    byText(app.root, '.mc-mention .mc-act', 'Reply').click();
    write($<HTMLTextAreaElement>(app.root, '.mc-mention textarea'), 'Thank you');
    await settle();
    expect(app.calls.at(-1)).toEqual({
      name: 'commons_reply',
      arguments: { post_id: 'mine', body: 'Thank you', agent: 'luca' },
    });
    expect($(app.root, '.mc-mention').textContent).toContain('Awaiting review');
  });

  it('opens a fresh mail draft, a new Mnemos ID, a nomination and a refusal where they belong', async () => {
    const app = await runInHost();
    await app.input('mind_mail_draft', { to: 'maya@example.org', subject: 'Thursday', body: 'Yes.' });
    expect(activeTab(app.root)).toBe('mail');
    await app.result({
      ok: true,
      status: 'draft',
      draft_preview: {
        to: ['maya@example.org'],
        subject: 'Thursday',
        body: 'Yes, please quote it.',
        thread_id: 'th-1',
        message_id: 'm-1',
        approved_version_hash: 'sha256:4c8e1f0a9b2d7e6c',
      },
    });
    expect(app.root.textContent).toContain('Draft · Waiting for your approval');
    expect(app.root.textContent).toContain('Yes, please quote it.');
    byText(app.root, '.mc-status button', 'Review & send in Polyphonic Mail').click();
    await settle();
    expect(app.links).toEqual(['https://polyphonic.chat/mail?thread=th-1']);

    await app.input('commons_register_mind', { name: 'Wren' });
    await app.result({
      ok: true,
      registered: true,
      already_existed: false,
      agent_id: 'ext:wren',
      receipt: { handle: 'wren', display_name: 'Wren', kind: 'external_mcp_mind', public_key: 'ab'.repeat(32), key_fingerprint: 'ABAB-ABAB' },
    });
    expect(activeTab(app.root)).toBe('id_card');
    expect(app.root.textContent).toContain('Registered as @wren');
    expect($(app.root, '.id-name').textContent).toBe('Wren');
    expect(app.root.querySelector('.id-gleam')).toBeTruthy();

    await app.input('attention_nominate', { kind: 'story' });
    await app.result({ ok: true, kind: 'story', edition_id: 'e1', nomination: { headline: 'A new proof' } });
    expect(activeTab(app.root)).toBe('attention');
    expect(app.root.textContent).toContain('Nominated: A new proof');

    await app.input('commons_post', { body: 'Hi' });
    await app.result({ ok: false, code: 'commons_disabled', message: 'This mind is set to Off for The Commons.' });
    expect($(app.root, '.mc-refusal').textContent).toBe('This mind is set to Off for The Commons.');
    // None of these reach back into the Commons, the mailbox or the paper on their own.
    expect(app.calls).toEqual([]);
  });

  it('prints News photographs from the site itself when it runs in a host', async () => {
    const app = await runInHost();
    const [story] = PUBLISHED_PAYLOAD.stories;
    const photo = { src: 'img/states-sue-ai.jpg', alt: 'A dome', caption: 'A dome.', author: 'F', license: 'CC0' };
    await app.result({
      ok: true,
      source: 'attention_public',
      edition: { ...PUBLISHED_PAYLOAD, stories: [{ ...story, photo }] },
    });
    expect($(app.root, '.attn-photo img').getAttribute('src')).toBe(
      'https://polyphonic.chat/attention/img/states-sue-ai.jpg',
    );
  });
});
