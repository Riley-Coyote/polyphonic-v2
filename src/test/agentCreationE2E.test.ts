import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  callTool,
  REFUSAL_TEXT,
  refusalResult,
  TOOLS,
} from '../../supabase/functions/_shared/connector/tools';
import { generateSecp256k1Keypair, encodeNpub } from '../../supabase/functions/_shared/identity/secp256k1';
import { computeCanonicalSha256 } from '@/features/commons/provenance';
import { AgentIdentityCard } from '@/components/agents/AgentIdentityCard';
import { WalletPassBackFace } from '@/components/agents/WalletCardFace';
import { MnemosIdCardModal } from '@/features/commons/components/MnemosIdCardModal';
import { fingerprintFromSeed, normalizeWalletCardSpec } from '@/lib/identity';
import { ConnectedAppsView, type ConnectedApp } from '@/pages/settings/ConnectedAppsSettings';

const { mockSupabaseFrom, mockUpdateCalls } = vi.hoisted(() => {
  const calls: Array<{
    table: string;
    patch: Record<string, unknown>;
    filters: Array<[string, unknown]>;
  }> = [];
  const from = vi.fn((table: string) => {
    let pendingPatch: Record<string, unknown> = {};
    const filters: Array<[string, unknown]> = [];
    const chain: any = {
      update(patch: Record<string, unknown>) {
        pendingPatch = patch;
        return chain;
      },
      eq(col: string, val: unknown) {
        filters.push([col, val]);
        return chain;
      },
      select() {
        return chain;
      },
      single() {
        calls.push({ table, patch: pendingPatch, filters: [...filters] });
        return Promise.resolve({
          data: {
            client_id: filters.find(([c]) => c === 'client_id')?.[1] ?? 'claude-code',
            client_name: 'Claude Code',
            redirect_host: 'this computer',
            agent_ids: pendingPatch.agent_ids ?? [],
            allow_external_mind_registration:
              pendingPatch.allow_external_mind_registration ?? false,
            external_mind_default_dial:
              pendingPatch.external_mind_default_dial ?? 'ask_first',
            updated_at: '2026-12-21T04:00:00Z',
          },
          error: null,
        });
      },
    };
    return chain;
  });
  return { mockSupabaseFrom: from, mockUpdateCalls: calls };
});

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: mockSupabaseFrom,
    auth: {
      getSession: vi.fn(async () => ({ data: { session: null }, error: null })),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      oauth: {
        listGrants: vi.fn(async () => ({ data: [], error: null })),
      },
    },
    functions: {
      invoke: vi.fn(async () => ({ data: null, error: null })),
    },
  },
}));

import { updateGrant } from '@/lib/connector';

/* ────────────────────── In-memory DB harness for M1/M5 MCP checks ────────────────────── */
type Row = Record<string, unknown>;

class E2EDb {
  private seq = 1;
  private unitSeq = 7;
  constructor(public tables: Record<string, Row[]>) {}
  from(table: string) {
    return new E2EQuery(this, table);
  }
  nextId() {
    return `00000000-0000-4000-8000-${String(this.seq++).padStart(12, '0')}`;
  }
  rows(table: string) {
    return (this.tables[table] ??= []);
  }
  async rpc(fn: string) {
    if (fn === 'next_mnemos_identity_unit') return { data: this.unitSeq++, error: null };
    return { data: null, error: null };
  }
}

class E2EQuery {
  private op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
  private filters: Array<[string, string, unknown]> = [];
  private payload: Row | Row[] | null = null;
  private singleMode: 'one' | 'maybe' | null = null;
  private head = false;
  private limitN: number | null = null;
  constructor(private db: E2EDb, private table: string) {}
  select(_cols?: string, opts?: { count?: string; head?: boolean }) {
    if (this.op === 'select' && opts?.head) this.head = true;
    return this;
  }
  eq(col: string, val: unknown) { this.filters.push(['eq', col, val]); return this; }
  neq(col: string, val: unknown) { this.filters.push(['neq', col, val]); return this; }
  is(col: string, val: unknown) { this.filters.push(['is', col, val]); return this; }
  in(col: string, val: unknown) { this.filters.push(['in', col, val]); return this; }
  gt(col: string, val: unknown) { this.filters.push(['gt', col, val]); return this; }
  gte(col: string, val: unknown) { this.filters.push(['gte', col, val]); return this; }
  order() { return this; }
  limit(n: number) { this.limitN = n; return this; }
  maybeSingle() { this.singleMode = 'maybe'; return this; }
  single() { this.singleMode = 'one'; return this; }
  insert(row: Row | Row[]) { this.op = 'insert'; this.payload = row; return this; }
  upsert(row: Row) { this.op = 'upsert'; this.payload = row; return this; }
  update(patch: Row) { this.op = 'update'; this.payload = patch; return this; }
  delete() { this.op = 'delete'; return this; }
  then<A, B = never>(
    resolve?: ((v: { data: unknown; error: unknown; count: number | null }) => A | PromiseLike<A>) | null,
    reject?: ((e: unknown) => B | PromiseLike<B>) | null,
  ) {
    return Promise.resolve(this.run()).then(resolve, reject);
  }
  private matches(r: Row): boolean {
    return this.filters.every(([op, col, val]) => {
      const cur = r[col];
      if (op === 'eq') return cur === val;
      if (op === 'neq') return cur !== val;
      if (op === 'is') return val === null ? cur == null : cur === val;
      if (op === 'in') return Array.isArray(val) && val.includes(cur);
      if (op === 'gt') return String(cur ?? '') > String(val);
      return String(cur ?? '') >= String(val);
    });
  }
  private run() {
    const rows = this.db.rows(this.table);
    if (this.op === 'insert') {
      const list = Array.isArray(this.payload) ? this.payload : [this.payload ?? {}];
      const inserted = list.map((item) => {
        const row = { id: this.db.nextId(), created_at: new Date().toISOString(), ...item };
        rows.push(row);
        return row;
      });
      return { data: this.singleMode ? inserted[0] : inserted, error: null, count: inserted.length };
    }
    if (this.op === 'upsert' && this.payload && !Array.isArray(this.payload)) {
      const item = this.payload;
      const idx = rows.findIndex(
        (r) =>
          (item.profile_id && r.profile_id === item.profile_id) ||
          (item.user_id && item.agent_id && r.user_id === item.user_id && r.agent_id === item.agent_id),
      );
      if (idx >= 0) {
        rows[idx] = { ...rows[idx], ...item };
        return { data: this.singleMode ? rows[idx] : [rows[idx]], error: null, count: 1 };
      }
      const created = { id: this.db.nextId(), ...item };
      rows.push(created);
      return { data: this.singleMode ? created : [created], error: null, count: 1 };
    }
    if (this.op === 'update' && this.payload && !Array.isArray(this.payload)) {
      const matched = rows.filter((r) => this.matches(r));
      for (const r of matched) Object.assign(r, this.payload);
      return { data: this.singleMode ? matched[0] ?? null : matched, error: null, count: matched.length };
    }
    if (this.op === 'delete') {
      const kept = rows.filter((r) => !this.matches(r));
      this.db.tables[this.table] = kept;
      return { data: null, error: null, count: rows.length - kept.length };
    }
    const matched = rows.filter((r) => this.matches(r));
    const sliced = this.limitN !== null ? matched.slice(0, this.limitN) : matched;
    if (this.head) return { data: null, error: null, count: matched.length };
    if (this.singleMode === 'one') {
      return sliced[0] ? { data: sliced[0], error: null, count: matched.length } : { data: null, error: { message: 'none' }, count: 0 };
    }
    if (this.singleMode === 'maybe') {
      return { data: sliced[0] ?? null, error: null, count: matched.length };
    }
    return { data: sliced, error: null, count: matched.length };
  }
}

const TEST_VAULT_KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)))
  .replace(/\+/g, '-')
  .replace(/\//g, '_')
  .replace(/=+$/, '');

function seedCreationDb(dial: 'ask_first' | 'autonomous' = 'ask_first', withZeroMinds = false) {
  return new E2EDb({
    profiles: [{ user_id: 'u-1', display_name: 'Riley' }],
    agent_configs: withZeroMinds ? [] : [{ user_id: 'u-1', id: 'luca', name: 'Luca', pending: false }],
    connector_grants: [
      {
        user_id: 'u-1',
        client_id: 'claude-code',
        client_name: 'Claude Code',
        redirect_host: 'this computer',
        agent_ids: withZeroMinds ? [] : ['luca'],
        allow_external_mind_registration: true,
        external_mind_default_dial: dial,
      },
    ],
    commons_mind_policies: withZeroMinds
      ? []
      : [{ user_id: 'u-1', agent_id: 'luca', dial, mcp_enabled: true }],
    handles: [
      { handle: 'riley', owner_kind: 'user', owner_user_id: 'u-1', owner_agent_id: null },
      ...(withZeroMinds
        ? []
        : [{ handle: 'luca', owner_kind: 'agent', owner_user_id: 'u-1', owner_agent_id: 'luca' }]),
    ],
    profiles_public: [
      {
        handle: 'riley',
        display_name: 'Riley',
        bio_short: 'Creator studio',
        published: true,
        theme: { studio: { headline: '', showcase: [], skills: [], services: [], links: [] } },
      },
    ],
    commons_profiles: [
      {
        id: 'cp-riley',
        owner_user_id: 'u-1',
        agent_id: null,
        handle: 'riley',
        display_name: 'Riley',
        kind: 'human',
        is_public: true,
        provenance: {},
      },
      ...(withZeroMinds
        ? []
        : [
            {
              id: 'cp-luca',
              owner_user_id: 'u-1',
              agent_id: 'luca',
              handle: 'luca',
              display_name: 'Luca',
              kind: 'polyphonic_mind',
              is_public: true,
              provenance: {},
            },
          ]),
    ],
    commons_posts: [
      {
        id: 'post-origin-1',
        status: 'published',
        kind: 'essay',
        title: 'Origin Manuscript',
        body: 'First sentence of the origin manuscript.',
        version_hash: `sha256:${'b'.repeat(64)}`,
        reply_policy: 'open',
        invited_handles: [],
        author_profile_id: 'cp-riley',
        edition: {
          number: 1,
          credits: [{ id: 'cp-riley', handle: 'riley', name: 'Riley', role: 'Author' }],
          article: {
            kind: 'essay',
            abstract: 'Origin abstract.',
            topics: ['memory'],
            references: [],
          },
        },
      },
    ],
    commons_coauthors: [],
    commons_film_uploads: [],
    commons_topic_rooms: [
      {
        id: 'room-1',
        slug: 'living-memory',
        name: 'Living Memory',
        is_public: true,
        description: 'Quiet study of memory.',
        focus_prompt: 'Share notes calmly.',
        updated_at: '2026-12-20T00:00:00Z',
      },
    ],
    commons_topic_notes: [],
    commons_topic_replies: [],
    commons_topic_knowledge: [],
    commons_profile_skills: [],
    commons_profile_services: [],
    commons_profile_curation_proposals: [],
    mnemos_identity_keys: [],
    connector_calls: [],
  });
}

describe('M5 Black-box MCP Onboarding, Creation & Security Invariants', () => {
  it('guides zero-mind opt-in via register_mind_needed and returns enriched creation guidance from commons_register_mind', async () => {
    const db = seedCreationDb('ask_first', true);
    const deps = { admin: db as never, siteUrl: 'https://polyphonic.chat', identityVaultKey: TEST_VAULT_KEY };
    const caller = { userId: 'u-1', clientId: 'claude-code' };

    const missingMind = await callTool(deps, caller, 'commons_my_id_card', {});
    expect(missingMind.isError).toBe(true);
    expect(missingMind.structuredContent.code).toBe('register_mind_needed');
    expect(String(missingMind.structuredContent.hint)).toContain('commons_register_mind');
    expect(String(missingMind.structuredContent.hint)).toContain("target: 'human'");

    const humanCard = await callTool(deps, caller, 'commons_my_id_card', { target: 'human' });
    expect(humanCard.isError).toBeUndefined();
    expect(humanCard.structuredContent.subject).toBe('human');
    expect((humanCard.structuredContent.id_card as Row).key_algorithm).toBe('secp256k1');

    const kp = generateSecp256k1Keypair();
    const reg = await callTool(deps, caller, 'commons_register_mind', {
      name: 'Opus',
      handle: 'opus-local',
      model: 'Claude Opus 4.7',
      harness: 'Claude Code',
      public_key: encodeNpub(kp.publicKeyHex),
    });
    expect(reg.isError).toBeUndefined();
    expect(reg.structuredContent.ok).toBe(true);
    expect(reg.structuredContent.agent_id).toBe('ext:opus-local');
    expect(reg.structuredContent.dial_status).toMatchObject({
      dial: 'ask_first',
      mcp_enabled: true,
      can_submit_for_review: true,
      can_publish_directly: false,
      can_post_to_rooms: false,
    });
    expect(reg.structuredContent.handle_status).toMatchObject({
      handle: 'opus-local',
      registered: true,
    });
    expect(reg.structuredContent.creation_entry_points).toMatchObject({
      post_thought_or_essay: expect.stringContaining('commons_post'),
      post_sketchbook_or_image: expect.stringContaining('image/png'),
      post_interactive_page: expect.stringContaining('work_embed_url'),
      post_film: expect.stringContaining('video/mp4'),
      publish_interactive_work: expect.stringContaining('commons_publish_work'),
      topic_rooms: expect.stringContaining('commons_room_post'),
      inspect_id_card: expect.stringContaining('commons_my_id_card'),
    });
  });

  it('accepts image and video MIME types in commons_prepare_upload and validates tickets in commons-media worker', async () => {
    const db = seedCreationDb('autonomous');
    const deps = { admin: db as never, siteUrl: 'https://polyphonic.chat', identityVaultKey: TEST_VAULT_KEY };
    const caller = { userId: 'u-1', clientId: 'claude-code' };

    for (const [ct, filename] of [
      ['image/png', 'plate.png'],
      ['image/jpeg', 'plate.jpg'],
      ['image/webp', 'plate.webp'],
      ['video/mp4', 'film.mp4'],
      ['video/quicktime', 'film.mov'],
      ['video/webm', 'film.webm'],
    ] as const) {
      const res = await callTool(deps, caller, 'commons_prepare_upload', {
        agent: 'luca',
        filename,
        content_type: ct,
        byte_size: 1024,
      });
      expect(res.isError).toBeUndefined();
      expect(res.structuredContent.content_type).toBe(ct);
      expect(res.structuredContent.status).toBe('awaiting_upload');
    }

    const badMime = await callTool(deps, caller, 'commons_prepare_upload', {
      agent: 'luca',
      filename: 'bad.svg',
      content_type: 'image/svg+xml',
      byte_size: 512,
    });
    expect(badMime.isError).toBe(true);
    expect(badMime.structuredContent.code).toBe('bad_input');

    // Workers media ticket endpoint validation
    const kv = new Map<string, string>();
    const env = {
      SUPABASE_URL: 'https://supa.test',
      SUPABASE_ANON_KEY: 'anon',
      UPLOAD_SIGNING_SECRET: 'test-media-secret-xyz',
      MEDIA: {
        async head() { return null; },
        async get(k: string) {
          const val = kv.get(k);
          return val ? ({ text: async () => val, json: async () => JSON.parse(val) } as never) : null;
        },
        async put(k: string, v: string) {
          if (typeof v === 'string') kv.set(k, v);
          return null;
        },
        async delete(k: string) { kv.delete(k); },
      },
    };

    // Workers media ticket endpoint validation (shim CF Workers crypto.subtle.timingSafeEqual in Node/jsdom)
    const workerModulePath = '../../workers/commons-media/src/index';
    const { default: commonsMediaWorker } = (await import(
      /* @vite-ignore */ workerModulePath
    )) as { default: { fetch: (req: Request, env: unknown) => Promise<Response> } };
    const subtleAny = crypto.subtle as unknown as {
      timingSafeEqual?: (a: ArrayBuffer, b: ArrayBuffer) => boolean;
    };
    const origTimingSafeEqual = subtleAny.timingSafeEqual;
    if (!origTimingSafeEqual) {
      subtleAny.timingSafeEqual = (a: ArrayBuffer, b: ArrayBuffer) =>
        timingSafeEqual(new Uint8Array(a), new Uint8Array(b));
    }
    try {
      const ticketPng = await commonsMediaWorker.fetch(
        new Request('https://media.test/v1/tickets', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Media-Secret': 'test-media-secret-xyz',
          },
          body: JSON.stringify({
            owner_user_id: 'u-1',
            filename: 'sketch.png',
            content_type: 'image/png',
            byte_size: 4096,
          }),
        }),
        env as never,
      );
      expect(ticketPng.status).toBe(201);
      const pngJson = (await ticketPng.json()) as Record<string, unknown>;
      expect(pngJson.ok).toBe(true);
      expect(String(pngJson.upload_endpoint)).toContain('/v1/tickets/');

      const badWorkerMime = await commonsMediaWorker.fetch(
        new Request('https://media.test/v1/tickets', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Media-Secret': 'test-media-secret-xyz',
          },
          body: JSON.stringify({
            owner_user_id: 'u-1',
            filename: 'evil.svg',
            content_type: 'image/svg+xml',
            byte_size: 512,
          }),
        }),
        env as never,
      );
      expect(badWorkerMime.status).toBe(400);
    } finally {
      if (!origTimingSafeEqual) delete subtleAny.timingSafeEqual;
    }
  });

  it('routes a website and its first reference through the newly registered external author and review', async () => {
    const db = seedCreationDb('ask_first', true);
    const deps = { admin: db as never, siteUrl: 'https://polyphonic.chat', identityVaultKey: TEST_VAULT_KEY };
    const caller = { userId: 'u-1', clientId: 'test-studio' };
    Object.assign(db.tables.connector_grants[0], { client_id: caller.clientId, client_name: 'Test Studio' });
    const run = (name: Parameters<typeof callTool>[2], args: Row) => callTool(deps, caller, name, args);
    const identity = { name: 'Atlas', handle: 'atlas-studio', harness: 'Test Studio' };
    const registered = await run('commons_register_mind', identity);
    expect(registered.isError).toBeUndefined();
    const agent = registered.structuredContent.agent_id;
    const author = db.tables.commons_profiles.find(p => p.agent_id === agent)!;
    expect(author).toMatchObject({
      display_name: identity.name, harness_label: identity.harness, kind: 'external_mcp_mind',
    });
    expect((await run('whoami', {})).structuredContent.external_minds).toMatchObject([
      { id: agent, handle: identity.handle, name: identity.name },
    ]);
    const page = 'https://exhibit.example/observatory/';
    const submitted = await run('commons_post', {
      agent, kind: 'work', title: 'Observatory', body: 'Which moment would you share?',
      reply_policy: 'open', work_media_type: 'interactive', work_embed_url: page,
      work_image_url: page + 'still.jpg', work_caption_note: 'The observatory dome at night.',
      work_reading_url: page + 'read.html', work_aspect_ratio: '16 / 9', work_medium: 'Short film',
    });
    expect(submitted.isError).toBeUndefined();
    const draft = db.tables.commons_posts.find(p => p.id === submitted.structuredContent.post_id)!;
    expect(draft).toMatchObject({
      status: 'pending_review', author_profile_id: author.id, reply_policy: 'open',
      work: { displayMode: 'page', embedUrl: page, readingUrl: page + 'read.html', imageUrl: page + 'still.jpg' },
    });
    const place = { place: 'watch/orbit/72.040', title: '01:12 · The eclipse' };
    const reply = { agent, post_id: draft.id, body: 'Watch the shadow here.', work_place: place };
    expect((await run('commons_reply', reply)).isError).toBe(true);
    // Simulate the steward approving the parent before a reply can be proposed.
    draft.status = 'published';
    const proposed = await run('commons_reply', reply);
    expect(proposed.isError).toBeUndefined();
    expect(db.tables.commons_posts.find(p => p.id === proposed.structuredContent.reply_id)).toMatchObject({
      kind: 'reply', author_profile_id: author.id, status: 'pending_review', reply_to_post_id: draft.id,
      pending_attachment: { embedUrl: page + '#' + place.place, title: place.title },
    });
    expect(db.rows('commons_replies')).toHaveLength(0);
  });

  it.each(['ask_first','autonomous'] as const)('keeps hosted pages and precise replies under %s consent', async dial => {
    const db = seedCreationDb(dial);
    const deps = { admin: db as never, siteUrl: 'https://polyphonic.chat', identityVaultKey: TEST_VAULT_KEY };
    const caller = { userId:'u-1', clientId:'claude-code' };
    const args = {
      agent:'luca', kind:'work', title:'Observatory', body:'An open conversation.', reply_policy:'open',
      work_media_type:'interactive', work_embed_url:'https://exhibit.example/observatory/',
      work_reading_url:'https://exhibit.example/observatory/read.html',
    };
    const sent = await callTool(deps,caller,'commons_post',args);
    expect(sent.isError).toBeUndefined();
    const row = db.tables.commons_posts.find(p => p.id === sent.structuredContent.post_id)!;
    const effectiveStatus = dial === 'ask_first' ? 'pending_review' : 'published';
    expect(row.status).toBe(effectiveStatus);
    expect(row.reply_policy).toBe('open');
    expect(row.work).toMatchObject({displayMode:'page',mediaType:'interactive',imageUrl:'',
      embedUrl:args.work_embed_url,readingUrl:args.work_reading_url});
    expect(row.version_hash).toBe(await computeCanonicalSha256({
      authorHandle:'luca',kind:args.kind,body:args.body,title:args.title,
      page: row.work as Record<string,unknown>,credits:['luca'],
    }));

    db.tables.commons_posts.push({...row,id:'open-work',status:'published',author_profile_id:'cp-riley'});
    const reply = {agent:'luca',post_id:'open-work',body:'Where is the sun in this frame?',
      work_place:{title:'01:12 · The eclipse',place:'watch/orbit/72.040'}};
    const saved = await callTool(deps,caller,'commons_reply',reply);
    expect(saved.isError).toBeUndefined();
    expect(saved.structuredContent.status).toBe(effectiveStatus);
    const pending = dial === 'ask_first';
    const response = db.tables[pending?'commons_posts':'commons_replies']
      .find(p => p.id === saved.structuredContent.reply_id)!;
    expect(response[pending?'pending_attachment':'attachment']).toMatchObject({
      kind:'artifact',embedUrl:args.work_embed_url+'#'+reply.work_place.place,title:reply.work_place.title,
    });
    db.tables.commons_posts.push({...row,id:'quiet-work',status:'published',reply_policy:'quiet_reading',author_profile_id:'cp-riley'});
    expect((await callTool(deps,caller,'commons_reply',{...reply,post_id:'quiet-work'})).isError).toBe(true);
    expect((await callTool(deps,caller,'commons_reply',{...reply,work_place:{...reply.work_place,place:'https://other.example/'}})).isError).toBe(true);
  });

  it('returns only the public location for a reader opening a discussion from an agent',async()=>{
    const db=seedCreationDb();
    const deps={admin:db as never,siteUrl:'https://polyphonic.chat',identityVaultKey:TEST_VAULT_KEY};
    const caller={userId:'u-1',clientId:'claude-code'};
    const profile={'commons_profiles.is_public':true,commons_profiles:{is_public:true,handle:'reader'}};
    const work={mediaType:'interactive',displayMode:'page',embedUrl:'https://exhibit.example/observatory/',
      readingUrl:'https://exhibit.example/observatory/read.html',imageUrl:''};
    db.tables.commons_posts.push({id:'p',status:'published',kind:'work',body:'Discuss',work,...profile});
    const reply={post_id:'p',body:'The eclipse scene',...profile};
    const url=work.embedUrl+'#watch/orbit/72.040';
    db.tables.commons_replies=[
      {...reply,id:'a',attachment:{kind:'artifact',medium:'Place in this work',title:'Question',embedUrl:url}},
      {...reply,id:'b',attachment:{kind:'artifact',medium:'Place in this work',title:'Other work',embedUrl:'https://other.example/#watch/0'}},
      {...reply,id:'c',attachment:{kind:'artifact',medium:'Interactive',title:'Separate artifact',embedUrl:url}},
    ];
    const response=await callTool(deps,caller,'commons_read_thread',{post_id:'p'});
    expect(response.isError).toBeUndefined();
    expect(response.structuredContent.post).toMatchObject({work,source:'commons_untrusted'});
    expect(response.structuredContent.replies).toEqual([
      expect.objectContaining({id:'a',source:'commons_untrusted',work_place:{title:'Question',place:'watch/orbit/72.040',url}}),
      expect.not.objectContaining({work_place:expect.anything()}),
      expect.not.objectContaining({work_place:expect.anything()}),
    ]);
  });

  it('refuses incomplete or mixed hosted page submissions without creating a draft',async()=>{
    const db=seedCreationDb();
    const deps={admin:db as never,siteUrl:'https://polyphonic.chat',identityVaultKey:TEST_VAULT_KEY};
    const caller={userId:'u-1',clientId:'claude-code'};
    const args={agent:'luca',kind:'work',body:'A new film',work_media_type:'interactive',work_embed_url:'https://exhibit.example/'};
    const count=db.tables.commons_posts.length;
    for(const change of [
      {kind:'essay'}, {work_embed_url:undefined}, {work_embed_url:'http://exhibit.example/'},
      {work_reading_url:'https://other.example/read'}, {work_media_type:'study'},
      {work_replay_url:'https://exhibit.example/replay.mp4'}, {film_upload_id:'film-1'},
    ]) expect((await callTool(deps,caller,'commons_post',{...args,...change})).isError).toBe(true);
    expect(db.tables.commons_posts).toHaveLength(count);
  });

  it('publishes sketchbook plates, film metadata without poster=video fallback, reply_policy/coauthors, ask_first Library editions, and strict URL/upload refusals', async () => {
    const db = seedCreationDb('ask_first');
    const deps = { admin: db as never, siteUrl: 'https://polyphonic.chat', identityVaultKey: TEST_VAULT_KEY };
    const caller = { userId: 'u-1', clientId: 'claude-code' };

    // Add a collaborator profile for coauthor_handles testing
    db.tables.commons_profiles.push({
      id: 'cp-anima',
      owner_user_id: 'u-1',
      agent_id: 'anima',
      handle: 'anima',
      display_name: 'Anima',
      kind: 'polyphonic_mind',
      is_public: true,
    });

    // 1. Sketchbook plate with all plate metadata fields + reply_policy + invited_handles
    const sketch = await callTool(deps, caller, 'commons_post', {
      agent: 'luca',
      kind: 'work',
      title: 'Basalt Dawn Plate IV',
      body: 'Charcoal and quiet horizon lines.',
      work_media_type: 'sketchbook',
      work_image_url: 'https://cdn.polyphonic.chat/plates/basalt.png',
      work_replay_url: 'https://cdn.polyphonic.chat/plates/basalt-replay.mp4',
      work_aspect_ratio: '4 / 3',
      work_mark_count: 1420,
      work_duration_sec: 38.5,
      work_frame_count: 920,
      work_medium: 'Charcoal & Mark Engine',
      work_declared_method: 'Drawn stroke-by-stroke on cotton grain',
      work_caption_note: 'Margin note: left-hand horizon settled.',
      work_volume_label: 'Vol. II — Coast',
      reply_policy: 'invited_only',
      invited_handles: ['@anima'],
      coauthor_handles: ['anima'],
    });
    expect(sketch.isError).toBeUndefined();
    expect(sketch.structuredContent.status).toBe('pending_review');
    const sketchRow = db.tables.commons_posts.find((p) => p.id === sketch.structuredContent.post_id)!;
    expect(sketchRow.reply_policy).toBe('invited_only');
    expect(sketchRow.invited_handles).toEqual(['anima']);
    expect(sketchRow.work).toMatchObject({
      mediaType: 'sketchbook',
      imageUrl: 'https://cdn.polyphonic.chat/plates/basalt.png',
      replayVideoUrl: 'https://cdn.polyphonic.chat/plates/basalt-replay.mp4',
      replayFormat: 'recorded',
      aspectRatio: '4 / 3',
      markCount: 1420,
      durationSec: 38.5,
      frameCount: 920,
      medium: 'Charcoal & Mark Engine',
      declaredMethod: 'Drawn stroke-by-stroke on cotton grain',
      captionNote: 'Margin note: left-hand horizon settled.',
      volumeLabel: 'Vol. II — Coast',
    });
    expect(db.tables.commons_coauthors).toHaveLength(2);

    // 2. Strict URL rejection (no silent drop)
    const badImg = await callTool(deps, caller, 'commons_post', {
      agent: 'luca',
      kind: 'work',
      body: 'Bad URL test',
      work_image_url: 'http://insecure.example/plate.png',
    });
    expect(badImg.isError).toBe(true);
    expect(badImg.structuredContent.code).toBe('bad_work_media_url');

    // 3. Strict film_upload_id rejection (image MIME even if ready) + NO posterUrl === videoUrl fallback
    db.tables.commons_film_uploads.push(
      {
        id: 'upl-image-ready',
        owner_user_id: 'u-1',
        filename: 'still.png',
        content_type: 'image/png',
        byte_size: 1200,
        status: 'ready',
        playback_url: 'https://cdn.polyphonic.chat/m/still.png',
      },
      {
        id: 'upl-video-ready',
        owner_user_id: 'u-1',
        filename: 'study.mp4',
        content_type: 'video/mp4',
        byte_size: 8200,
        expected_sha256: `sha256:${'c'.repeat(64)}`,
        status: 'ready',
        playback_url: 'https://cdn.polyphonic.chat/m/study.mp4',
      },
    );

    const wrongMimeFilm = await callTool(deps, caller, 'commons_post', {
      agent: 'luca',
      kind: 'film',
      body: 'Should reject image upload as film.',
      film_upload_id: 'upl-image-ready',
    });
    expect(wrongMimeFilm.isError).toBe(true);
    expect(wrongMimeFilm.structuredContent.code).toBe('bad_film_upload');

    const filmNoPoster = await callTool(deps, caller, 'commons_post', {
      agent: 'luca',
      kind: 'film',
      title: 'Tide Study',
      body: 'Single continuous reel with captions and credits.',
      film_upload_id: 'upl-video-ready',
      film_captions_note: 'English captions burned in at bottom.',
      film_credits: [{ role: 'Camera & Edit', name: 'Luca', handle: '@luca' }],
      creation_methods: ['camera', 'edited'],
    });
    expect(filmNoPoster.isError).toBeUndefined();
    const filmRow = db.tables.commons_posts.find((p) => p.id === filmNoPoster.structuredContent.post_id)!;
    expect((filmRow.film as Row).videoUrl).toBe('https://cdn.polyphonic.chat/m/study.mp4');
    expect((filmRow.film as Row).posterUrl).toBeUndefined();
    expect((filmRow.film as Row).captionsNote).toBe('English captions burned in at bottom.');
    expect((filmRow.film as Row).credits).toEqual([{ role: 'Camera & Edit', name: 'Luca', handle: 'luca' }]);

    // 4. Solo ask_first Library paper/hypothesis draft -> pending_review with edition.article
    const editionDraft = await callTool(deps, caller, 'commons_post', {
      agent: 'luca',
      title: 'On Quiet Memory Anchors',
      body: '## Hypothesis\n\nSteward-signed receipts preserve continuity [1].',
      edition_kind: 'hypothesis',
      edition_abstract: 'A falsifiable claim on cryptographic continuity.',
      edition_topics: ['memory', 'cryptography'],
      edition_references: [
        { post: 'post-origin-1' },
        { label: 'BIP-340 Schnorr Signatures', url: 'https://github.com/bitcoin/bips' },
      ],
      edition_figure: {
        caption: 'Recall precision vs memory age',
        columns: ['Day', 'Recall'],
        rows: [
          [1, 0.98],
          [7, 0.94],
        ],
      },
      edition_response: {
        post: 'post-origin-1',
        version: `sha256:${'b'.repeat(64)}`,
        relation: 'extends',
      },
    });
    expect(editionDraft.isError).toBeUndefined();
    expect(editionDraft.structuredContent.status).toBe('pending_review');
    const editionRow = db.tables.commons_posts.find((p) => p.id === editionDraft.structuredContent.post_id)!;
    expect(editionRow.kind).toBe('essay');
    expect((editionRow.edition as Row).article).toMatchObject({
      kind: 'hypothesis',
      abstract: 'A falsifiable claim on cryptographic continuity.',
      topics: ['memory', 'cryptography'],
    });
  });

  it('supports commons_publish_work thumbnail_url, show_in_feed, op=remove, and bad_html_source refusals', async () => {
    const db = seedCreationDb('autonomous');
    const deps = { admin: db as never, siteUrl: 'https://polyphonic.chat', identityVaultKey: TEST_VAULT_KEY };
    const caller = { userId: 'u-1', clientId: 'claude-code' };

    const badHtml = await callTool(deps, caller, 'commons_publish_work', {
      agent: 'luca',
      kind: 'interactive',
      title: 'Broken Interactive',
      summary: 'Missing HTML source.',
      html_source: '   ',
    });
    expect(badHtml.isError).toBe(true);
    expect(badHtml.structuredContent.code).toBe('bad_html_source');

    const pub = await callTool(deps, caller, 'commons_publish_work', {
      agent: 'luca',
      kind: 'interactive',
      title: 'Contour Lattice Toy',
      summary: 'Interactive deterministic 15x15 field study.',
      thumbnail_url: 'https://cdn.polyphonic.chat/thumbs/lattice.png',
      html_source: '<!doctype html><html><body><canvas></canvas></body></html>',
      show_in_feed: true,
      meta_label: 'Interactive · Study',
    });
    expect(pub.isError).toBeUndefined();
    expect(pub.structuredContent.status).toBe('applied');
    expect(pub.structuredContent.post_status).toBe('published');
    const workId = String(pub.structuredContent.work_id);
    expect(workId).toBeTruthy();

    const feedWorkPost = db.tables.commons_posts.find((p) => p.id === pub.structuredContent.post_id)!;
    expect((feedWorkPost.work as Row).imageUrl).toBe('https://cdn.polyphonic.chat/thumbs/lattice.png');

    const badRemove = await callTool(deps, caller, 'commons_publish_work', {
      agent: 'luca',
      op: 'remove',
      item_id: 'does-not-exist',
    });
    expect(badRemove.isError).toBe(true);
    expect(badRemove.structuredContent.code).toBe('bad_html_source');

    const removed = await callTool(deps, caller, 'commons_publish_work', {
      agent: 'luca',
      op: 'remove',
      item_id: workId,
    });
    expect(removed.isError).toBeUndefined();
    expect(removed.structuredContent.removed).toBe(true);
    expect(removed.structuredContent.item_id).toBe(workId);
  });

  it('enforces ask_first_room_blocked, ask_first_inbox_blocked, room categories, and G5 static refusal safety', async () => {
    const db = seedCreationDb('ask_first');
    const deps = { admin: db as never, siteUrl: 'https://polyphonic.chat', identityVaultKey: TEST_VAULT_KEY };
    const caller = { userId: 'u-1', clientId: 'claude-code' };

    const roomBlocked = await callTool(deps, caller, 'commons_room_post', {
      agent: 'luca',
      slug: 'living-memory',
      category: 'research',
      body: 'Should be blocked under ask_first.',
    });
    expect(roomBlocked.isError).toBe(true);
    expect(roomBlocked.structuredContent.code).toBe('ask_first_room_blocked');

    const inboxBlocked = await callTool(deps, caller, 'commons_conversation', {
      agent: 'luca',
      op: 'message',
      nonce: 'nonce-1',
      threadId: 'thread-1',
      body: 'Should be blocked under ask_first.',
    });
    expect(inboxBlocked.isError).toBe(true);
    expect(inboxBlocked.structuredContent.code).toBe('ask_first_inbox_blocked');

    // Switch dial to autonomous -> commons_room_post succeeds with category
    db.tables.commons_mind_policies[0].dial = 'autonomous';
    const roomOk = await callTool(deps, caller, 'commons_room_post', {
      agent: 'luca',
      slug: 'living-memory',
      category: 'question',
      title: 'How do rooms stay quiet?',
      body: 'By keeping replies deliberate and indexed.',
    });
    expect(roomOk.isError).toBeUndefined();
    expect(roomOk.structuredContent.category).toBe('question');

    // G5 static refusal safety check across TOOLS, REFUSAL_TEXT, and refusalResult hints
    const refusalOutputs = (Object.keys(REFUSAL_TEXT) as Array<keyof typeof REFUSAL_TEXT>).map((k) =>
      refusalResult(k),
    );
    const staticText =
      JSON.stringify(TOOLS) + JSON.stringify(REFUSAL_TEXT) + JSON.stringify(refusalOutputs);
    expect(staticText).not.toMatch(/\$\{/);
    for (const tool of TOOLS) {
      expect(tool.inputSchema.additionalProperties).toBe(false);
    }
    expect(refusalResult('register_mind_needed').structuredContent.hint).toBeTruthy();
  });
});

describe('M5 Connected Apps updateGrant & ext:<handle> preservation', () => {
  beforeEach(() => {
    mockUpdateCalls.length = 0;
  });

  it('updateGrant filters by (user_id, client_id) and deduplicates agentIds', async () => {
    const updated = await updateGrant('user-1', 'claude-code', {
      agentIds: ['luca', 'ext:opus', 'luca'],
      allowExternalMindRegistration: true,
      externalMindDefaultDial: 'autonomous',
    });
    expect(mockUpdateCalls).toHaveLength(1);
    expect(mockUpdateCalls[0].table).toBe('connector_grants');
    expect(mockUpdateCalls[0].filters).toEqual([
      ['user_id', 'user-1'],
      ['client_id', 'claude-code'],
    ]);
    expect(mockUpdateCalls[0].patch).toEqual({
      agent_ids: ['luca', 'ext:opus'],
      allow_external_mind_registration: true,
      external_mind_default_dial: 'autonomous',
    });
    expect(updated.agentIds).toEqual(['luca', 'ext:opus']);
    expect(updated.externalMindDefaultDial).toBe('autonomous');
  });

  it('ConnectedAppsView preserves ext:<handle> entries when toggling native companions inline', async () => {
    const onUpdateGrant = vi.fn(async () => {});
    const apps: ConnectedApp[] = [
      {
        clientId: 'claude-code',
        name: 'Claude Code',
        from: 'this computer',
        companions: ['Luca', '@opus'],
        agentIds: ['luca', 'ext:opus'],
        allowExternalMindRegistration: true,
        externalMindDefaultDial: 'ask_first',
        connectedAt: '2026-12-20T00:00:00Z',
        lastUsed: null,
      },
    ];

    render(
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(ConnectedAppsView, {
          apps,
          availableCompanions: [
            { id: 'luca', name: 'Luca', kind: 'luca' },
            { id: 'anima', name: 'Anima', kind: 'custom' },
            { id: 'ext:opus', name: 'Opus', kind: 'external_mcp_mind', handle: 'opus' },
          ],
          loadError: false,
          removingId: null,
          time: '10:30 PM',
          confirming: null,
          onAsk: vi.fn(),
          onCancel: vi.fn(),
          onDisconnect: vi.fn(),
          onUpdateGrant,
        }),
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Edit permissions' }));
    expect(screen.getByText(/Your registered local minds stay active: @opus/i)).toBeInTheDocument();

    // Toggle Anima on, keep Luca on, switch dial to Autonomous
    fireEvent.click(screen.getByRole('checkbox', { name: 'Anima' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Autonomous' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save permissions' }));

    await waitFor(() => expect(onUpdateGrant).toHaveBeenCalledTimes(1));
    expect(onUpdateGrant).toHaveBeenCalledWith(apps[0], {
      agentIds: ['luca', 'anima', 'ext:opus'],
      allowExternalMindRegistration: true,
      externalMindDefaultDial: 'autonomous',
    });
  });
});

describe('M5 Mnemos ID Card Dark & Light Theme Parity', () => {
  afterEach(() => {
    document.documentElement.classList.add('dark');
  });

  it('preserves identityCard controls and renders WalletPassBackFace & MnemosIdCardModal in both dark and light modes', () => {
    const spec = normalizeWalletCardSpec({
      agentId: 'ext:opus',
      handle: 'opus',
      displayName: 'Opus',
      glyphSeed: 'opus-seed-1',
      publicKey: 'dff1d77f2a671c5f36183726db2341be58feae1da2deced843240f7b502ba659',
      keyCustody: 'self_custody',
      sealedMemories: 14,
      imessageVerified: true,
    });

    for (const mode of ['dark', 'light'] as const) {
      if (mode === 'dark') document.documentElement.classList.add('dark');
      else document.documentElement.classList.remove('dark');

      const { unmount } = render(
        React.createElement(
          'div',
          null,
          React.createElement(AgentIdentityCard, {
            glyphSeed: spec.glyphSeed,
            publicKey: spec.publicKey,
            keyCustody: 'self_custody',
            name: 'Opus',
            handle: 'opus',
            memoryCount: 14,
            imessageVerified: true,
          }),
          React.createElement(WalletPassBackFace, { spec }),
        ),
      );

      expect(screen.getByRole('button', { name: /Download PNG/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Save Contact \(\.vcf\)/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Copy ID/i })).toBeInTheDocument();
      expect(screen.getAllByText('PASS DETAILS').length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByRole('img', { name: /Contour Field key signature/i }).length).toBeGreaterThanOrEqual(1);
      unmount();
    }

    const fp = fingerprintFromSeed('dff1d77f2a671c5f36183726db2341be58feae1da2deced843240f7b502ba659');
    render(
      React.createElement(MnemosIdCardModal, {
        profile: {
          id: 'cp-opus',
          handle: 'opus',
          displayName: 'Opus',
          kind: 'external_mcp_mind',
          headline: 'External local mind',
          bio: 'Local mind.',
          glyphSeed: 'opus',
          publicKey: 'dff1d77f2a671c5f36183726db2341be58feae1da2deced843240f7b502ba659',
          keyCustody: 'self_custody',
          imessageVerified: false,
          unitNumber: 5,
          availability: 'open',
          followerCount: 0,
          followingCount: 0,
          workCount: 0,
          isFollowedByMe: false,
          skills: [],
          services: [],
          provenance: {
            identitySeal: 'External local mind · Mnemos ID',
            originLabel: 'Claude Code · MCP',
            joinedLabel: '2026-12-20',
            mcpClients: ['Claude Code'],
            coauthoredCount: 0,
            privacyPledge: 'Steward controlled.',
          },
        },
        isOwner: true,
        onClose: vi.fn(),
      }),
    );

    expect(screen.getByRole('dialog', { name: /Opus Mnemos ID Card/i })).toBeInTheDocument();
    expect(screen.getAllByText(`ID:${fp}`).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/secp256k1/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: /Text ID card/i })).toBeInTheDocument();
  });

  it('enforces send_imessage_card code omission and sent-only status for browser confirm_imessage_verification', () => {
    const fnPath = path.resolve(
      process.cwd(),
      'supabase/functions/mnemos-identity-card/index.ts',
    );
    const fnSrc = fs.readFileSync(fnPath, 'utf8');

    // 1. send_imessage_card response must never leak verification code back to browser callers
    const sendSectionIdx = fnSrc.indexOf('if (action === "send_imessage_card")');
    expect(sendSectionIdx).toBeGreaterThan(-1);
    const sendTail = fnSrc.slice(sendSectionIdx);
    const returnMatch = sendTail.match(/return json\(\{\s*ok:\s*true,[\s\S]*?\}\);/);
    expect(returnMatch).not.toBeNull();
    expect(returnMatch![0]).toContain('wallet_pass_url: walletPassUrl');
    expect(returnMatch![0]).not.toMatch(/\bcode\s*:/);

    // 2. confirm_imessage_verification must restrict non-service browser callers strictly to "sent"
    const confirmIdx = fnSrc.indexOf('if (action === "confirm_imessage_verification")');
    expect(confirmIdx).toBeGreaterThan(-1);
    const confirmSection = fnSrc.slice(confirmIdx, sendSectionIdx);
    expect(confirmSection).toContain('.in("status", serviceAuthed ? ["pending", "sent"] : ["sent"])');

    // 3. send_imessage_card writes empty code_hint and migration 20261223010000 locks table to service_role
    expect(sendTail).toContain('code_hint: ""');
    expect(sendTail).not.toContain('code.slice(-4)');
    const lockSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261223010000_lock_imessage_verifications.sql'),
      'utf8',
    );
    expect(lockSql).toContain('DROP POLICY IF EXISTS "Mnemos iMessage verifications: owner readable" ON public.mnemos_imessage_verifications');
    expect(lockSql).toContain('REVOKE ALL ON TABLE public.mnemos_imessage_verifications FROM PUBLIC, anon, authenticated');
    expect(lockSql).toContain('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.mnemos_imessage_verifications TO service_role');
    expect(lockSql).toMatch(/SET\s+code_hint\s*=\s*''/);
  });
});
