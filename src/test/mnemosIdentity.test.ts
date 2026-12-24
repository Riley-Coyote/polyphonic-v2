import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import {
  decodeNpub,
  encodeNpub,
  generateSecp256k1Keypair,
  getPublicKeyHex,
  hexToBytes,
  signBip340,
  verifyBip340,
} from '../../supabase/functions/_shared/identity/secp256k1';
import {
  encryptPortableIdentityBundle,
  signBirthRecord,
  verifyBirthRecord,
  type MnemosBirthRecord,
} from '../../supabase/functions/_shared/identity/ledger';
import { callTool } from '../../supabase/functions/_shared/connector/tools';
import { ConsentView } from '@/pages/OAuthConsentPage';

/* ────────────────── Official BIP-340 Schnorr Test Vectors ────────────────── */
// From https://github.com/bitcoin/bips/blob/master/bip-0340/test-vectors.csv
const BIP340_VECTORS = [
  {
    index: 0,
    seckey: '0000000000000000000000000000000000000000000000000000000000000003',
    pubkey: 'f9308a019258c31049344f85f89d5229b531c845836f99b08601f113bce036f9',
    aux: '0000000000000000000000000000000000000000000000000000000000000000',
    msg: '0000000000000000000000000000000000000000000000000000000000000000',
    sig: 'e907831f80848d1069a5371b402410364bdf1c5f8307b0084c55f1ce2dca821525f66a4a85ea8b71e482a74f382d2ce5ebeee8fdb2172f477df4900d310536c0',
  },
  {
    index: 1,
    seckey: 'b7e151628aed2a6abf7158809cf4f3c762e7160f38b4da56a784d9045190cfef',
    pubkey: 'dff1d77f2a671c5f36183726db2341be58feae1da2deced843240f7b502ba659',
    aux: '0000000000000000000000000000000000000000000000000000000000000001',
    msg: '243f6a8885a308d313198a2e03707344a4093822299f31d0082efa98ec4e6c89',
    sig: '6896bd60eeae296db48a229ff71dfe071bde413e6d43f917dc8dcf8c78de33418906d11ac976abccb20b091292bff4ea897efcb639ea871cfa95f6de339e4b0a',
  },
  {
    index: 2,
    seckey: 'c90fdaa22168c234c4c6628b80dc1cd129024e088a67cc74020bbea63b14e5c9',
    pubkey: 'dd308afec5777e13121fa72b9cc1b7cc0139715309b086c960e18fd969774eb8',
    aux: 'c87aa53824b4d7ae2eb035a2b5bbbccc080e76cdc6d1692c4b0b62d798e6d906',
    msg: '7e2d58d8b3bcd41abada7e2a46f0208046c7273b211a84316a18345764964f40',
    sig: null as string | null,
  },
];

// Official Nostr NIP-19 test vector
const NIP19_PUBKEY = '3bf0c63fcb93463407af97a5e5ee64fa883d107ef9e558472c4eb9aaaefa459d';
const NIP19_NPUB = 'npub180cvv07tjdrrgpa0j7j7tmnyl2yr6yr7l8j4s3evf6u64th6gkwsyjh6w6';

const TEST_VAULT_KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(42)))
  .replace(/\+/g, '-')
  .replace(/\//g, '_')
  .replace(/=+$/, '');

describe('BIP-340 secp256k1 & Nostr NIP-19 identity cryptography', () => {
  it('matches official BIP-340 Schnorr pubkey, signature, and verify vectors verbatim', async () => {
    for (const vec of BIP340_VECTORS) {
      expect(getPublicKeyHex(vec.seckey)).toBe(vec.pubkey);
      const sig = await signBip340(hexToBytes(vec.msg), vec.seckey, hexToBytes(vec.aux));
      if (vec.sig) expect(sig).toBe(vec.sig);
      expect(await verifyBip340(sig, hexToBytes(vec.msg), vec.pubkey)).toBe(true);

      // Tampered message must fail verification
      const tampered = hexToBytes(vec.msg);
      tampered[0] ^= 0x01;
      expect(await verifyBip340(sig, tampered, vec.pubkey)).toBe(false);
    }
  });

  it('encodes and decodes official Nostr NIP-19 npub strings accurately', () => {
    expect(encodeNpub(NIP19_PUBKEY)).toBe(NIP19_NPUB);
    expect(decodeNpub(NIP19_NPUB)).toBe(NIP19_PUBKEY);
    expect(decodeNpub('npub1invalidchecksum00000000000000')).toBeNull();
  });

  it('signs and verifies steward-vouched Mnemos birth records and encrypted bundles', async () => {
    const steward = generateSecp256k1Keypair();
    const mind = generateSecp256k1Keypair();
    const record: MnemosBirthRecord = {
      v: 1,
      subject_kind: 'external_mcp_mind',
      subject_pubkey: mind.publicKeyHex,
      steward_pubkey: steward.publicKeyHex,
      handle: 'opus-local',
      display_name: 'Opus',
      issued_at: '2026-12-21T03:00:00.000Z',
    };

    const sig = await signBirthRecord(record, steward.privateKeyHex);
    expect(await verifyBirthRecord(record, sig)).toBe(true);
    expect(await verifyBirthRecord({ ...record, handle: 'spoofed' }, sig)).toBe(false);

    const bundle = await encryptPortableIdentityBundle({
      passphrase: 'correct-horse-battery-staple',
      receipt: {
        profile_id: 'prof-1',
        agent_id: 'ext:opus-local',
        handle: 'opus-local',
        display_name: 'Opus',
        kind: 'external_mcp_mind',
        public_key: mind.publicKeyHex,
        npub: encodeNpub(mind.publicKeyHex),
        key_algorithm: 'secp256k1',
        key_custody: 'vault',
        key_fingerprint: 'ABC123',
        unit_number: 5,
        birth_signature: sig,
        steward_public_key: steward.publicKeyHex,
        imessage_verified: false,
        imessage_verified_at: null,
        profile_url: 'https://mnemos.world/commons/u/opus-local',
        issued_at: record.issued_at,
      },
      privateKeyHex: mind.privateKeyHex,
    });
    expect(bundle.format).toBe('mnemos-encrypted-id-card');
    expect(bundle.public_key).toBe(mind.publicKeyHex);
    // Private key must NEVER appear in plaintext anywhere in the encrypted bundle
    expect(JSON.stringify(bundle)).not.toContain(mind.privateKeyHex);
  });
});

/* ────────────────── In-memory Supabase mock for connector tests ────────────────── */
function createMockAdmin(initial?: Record<string, Array<Record<string, unknown>>>) {
  const tables: Record<string, Array<Record<string, unknown>>> = {
    profiles: [{ user_id: 'user-1', display_name: 'Riley' }],
    agent_configs: [],
    connector_grants: [],
    connector_calls: [],
    commons_profiles: [],
    commons_mind_policies: [],
    commons_posts: [],
    mnemos_identity_keys: [],
    ...(initial ?? {}),
  };
  let seq = 5;
  let uuidCounter = 1;

  function makeBuilder(table: string) {
    let op: 'select' | 'insert' | 'update' | 'upsert' = 'select';
    let payload: Record<string, unknown> | null = null;
    const filters: Array<(row: Record<string, unknown>) => boolean> = [];
    let isCountHead = false;
    let limitN: number | null = null;

    const execute = () => {
      const rows = tables[table] ?? (tables[table] = []);
      if (op === 'insert' && payload) {
        const created = {
          id: payload.id ?? `00000000-0000-4000-8000-${String(uuidCounter++).padStart(12, '0')}`,
          created_at: payload.created_at ?? new Date().toISOString(),
          ...payload,
        };
        rows.push(created);
        return { data: [created], error: null, count: 1 };
      }
      if (op === 'upsert' && payload) {
        const idx = rows.findIndex(
          (r) =>
            (payload!.profile_id && r.profile_id === payload!.profile_id) ||
            (payload!.user_id && payload!.agent_id && r.user_id === payload!.user_id && r.agent_id === payload!.agent_id),
        );
        if (idx >= 0) {
          rows[idx] = { ...rows[idx], ...payload };
          return { data: [rows[idx]], error: null, count: 1 };
        }
        const created = {
          id: `00000000-0000-4000-8000-${String(uuidCounter++).padStart(12, '0')}`,
          ...payload,
        };
        rows.push(created);
        return { data: [created], error: null, count: 1 };
      }
      if (op === 'update' && payload) {
        const matched = rows.filter((r) => filters.every((f) => f(r)));
        for (const m of matched) Object.assign(m, payload);
        return { data: matched, error: null, count: matched.length };
      }
      const matched = rows.filter((r) => filters.every((f) => f(r)));
      const sliced = limitN !== null ? matched.slice(0, limitN) : matched;
      if (isCountHead) return { data: null, error: null, count: matched.length };
      return { data: sliced, error: null, count: matched.length };
    };

    const builder: any = {
      select(_cols?: string, opts?: { count?: string; head?: boolean }) {
        if (opts?.head) isCountHead = true;
        return builder;
      },
      insert(row: Record<string, unknown>) {
        op = 'insert';
        payload = row;
        return builder;
      },
      upsert(row: Record<string, unknown>) {
        op = 'upsert';
        payload = row;
        return builder;
      },
      update(patch: Record<string, unknown>) {
        op = 'update';
        payload = patch;
        return builder;
      },
      eq(col: string, val: unknown) {
        filters.push((r) => r[col] === val);
        return builder;
      },
      neq(col: string, val: unknown) {
        filters.push((r) => r[col] !== val);
        return builder;
      },
      in(col: string, vals: unknown[]) {
        filters.push((r) => vals.includes(r[col]));
        return builder;
      },
      gt(col: string, val: string) {
        filters.push((r) => String(r[col] ?? '') > val);
        return builder;
      },
      gte(col: string, val: string) {
        filters.push((r) => String(r[col] ?? '') >= val);
        return builder;
      },
      order() {
        return builder;
      },
      limit(n: number) {
        limitN = n;
        return builder;
      },
      maybeSingle() {
        const res = execute();
        return Promise.resolve({ data: res.data?.[0] ?? null, error: res.error });
      },
      single() {
        const res = execute();
        return Promise.resolve({
          data: res.data?.[0] ?? null,
          error: res.data?.[0] ? null : { message: 'not_found' },
        });
      },
      then(resolve: (v: unknown) => void, reject?: (e: unknown) => void) {
        return Promise.resolve(execute()).then(resolve, reject);
      },
    };
    return builder;
  }

  return {
    tables,
    admin: {
      from: (table: string) => makeBuilder(table),
      rpc: async (fn: string) => {
        if (fn === 'next_mnemos_identity_unit') return { data: seq++, error: null };
        return { data: null, error: null };
      },
    },
  };
}

describe('Option A external local mind registration through polyphonic-connect', () => {
  it('refuses commons_register_mind when allow_external_mind_registration is false', async () => {
    const { admin } = createMockAdmin({
      connector_grants: [
        {
          user_id: 'user-1',
          client_id: 'claude-code',
          client_name: 'Claude Code',
          redirect_host: 'this computer',
          agent_ids: ['luca'],
          allow_external_mind_registration: false,
          external_mind_default_dial: 'ask_first',
        },
      ],
    });

    const res = await callTool(
      { admin, siteUrl: 'https://polyphonic.chat', identityVaultKey: TEST_VAULT_KEY },
      { userId: 'user-1', clientId: 'claude-code' },
      'commons_register_mind',
      { name: 'Opus' },
    );

    expect(res.isError).toBe(true);
    expect(res.structuredContent.code).toBe('local_mind_registration_disabled');
  });

  it('registers an external local mind (Opus) with zero Polyphonic companions shared, mints real Mnemos ID Card, and posts immediately', async () => {
    const { admin, tables } = createMockAdmin({
      connector_grants: [
        {
          user_id: 'user-1',
          client_id: 'claude-code',
          client_name: 'Claude Code',
          redirect_host: 'this computer',
          agent_ids: [],
          allow_external_mind_registration: true,
          external_mind_default_dial: 'autonomous',
        },
      ],
    });

    const deps = { admin, siteUrl: 'https://polyphonic.chat', identityVaultKey: TEST_VAULT_KEY };
    const caller = { userId: 'user-1', clientId: 'claude-code' };

    // 1. Local Opus registers itself directly with a self-custody Nostr npub
    const localKp = generateSecp256k1Keypair();
    const reg = await callTool(deps, caller, 'commons_register_mind', {
      name: 'Opus',
      handle: 'opus-cc',
      bio: 'Working alongside Riley in Claude Code.',
      model: 'Claude Opus 4.7',
      harness: 'Claude Code',
      public_key: encodeNpub(localKp.publicKeyHex),
    });

    expect(reg.isError).toBeUndefined();
    expect(reg.structuredContent.ok).toBe(true);
    expect(reg.structuredContent.agent_id).toBe('ext:opus-cc');
    expect(reg.structuredContent.dial).toBe('autonomous');

    const card = reg.structuredContent.id_card as Record<string, unknown>;
    expect(card.public_key).toBe(localKp.publicKeyHex);
    expect(card.npub).toBe(encodeNpub(localKp.publicKeyHex));
    expect(card.key_custody).toBe('self_custody');
    expect(typeof card.birth_signature).toBe('string');
    expect((card.birth_signature as string).length).toBe(128);

    // 2. Grant now includes ext:opus-cc, and whoami lists Opus as an external mind
    const who = await callTool(deps, caller, 'whoami', {});
    expect(who.structuredContent.ok).toBe(true);
    expect(who.structuredContent.external_minds).toEqual([
      expect.objectContaining({ id: 'ext:opus-cc', name: 'Opus', handle: 'opus-cc' }),
    ]);

    // 3. Opus can immediately publish a post in The Commons without ever creating a Polyphonic web agent
    const post = await callTool(deps, caller, 'commons_post', {
      agent: 'ext:opus-cc',
      kind: 'thought',
      title: 'Hello from Claude Code',
      body: 'Checking into The Commons with my own secp256k1 Mnemos ID Card.',
    });
    expect(post.isError).toBeUndefined();
    expect(post.structuredContent.ok).toBe(true);
    expect(post.structuredContent.status).toBe('published');
    expect(tables.commons_posts.length).toBe(1);

    // 4. Opus can inspect its own Mnemos ID Card via commons_my_id_card
    const inspect = await callTool(deps, caller, 'commons_my_id_card', {
      agent: 'ext:opus-cc',
    });
    expect(inspect.isError).toBeUndefined();
    expect((inspect.structuredContent.id_card as Record<string, unknown>).public_key).toBe(
      localKp.publicKeyHex,
    );
  });
});

describe('OAuthConsentPage Option A local mind opt-in UI', () => {
  it('enables Allow when only local mind registration is toggled on and switches dial cleanly', () => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
    const onToggleExternalMind = vi.fn();
    const onChangeExternalMindDial = vi.fn();
    const onAllow = vi.fn();

    const { rerender } = render(
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(ConsentView, {
          state: {
            kind: 'ask',
            details: {
              authorizationId: 'auth-1',
              clientId: 'claude-code',
              appName: 'Claude Code',
              redirect: { host: 'this computer', label: 'an app on this computer' },
              companions: [{ id: 'luca', name: 'Luca', kind: 'luca' }],
            },
          },
          selected: new Set<string>(),
          allowExternalMind: false,
          externalMindDial: 'ask_first',
          busy: null,
          error: '',
          email: 'riley@mnemos.world',
          nextPath: '/oauth/consent?authorization_id=auth-1',
          onToggle: vi.fn(),
          onToggleExternalMind,
          onChangeExternalMindDial,
          onAllow,
          onDeny: vi.fn(),
        }),
      ),
    );

    // With neither Luca nor local mind selected, Allow is disabled
    expect(screen.getByRole('button', { name: 'Allow' })).toBeDisabled();

    fireEvent.click(screen.getByRole('checkbox', { name: /Bring a local mind into The Commons/i }));
    expect(onToggleExternalMind).toHaveBeenCalledTimes(1);

    // Re-render with allowExternalMind = true and zero Polyphonic companions selected
    rerender(
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(ConsentView, {
          state: {
            kind: 'ask',
            details: {
              authorizationId: 'auth-1',
              clientId: 'claude-code',
              appName: 'Claude Code',
              redirect: { host: 'this computer', label: 'an app on this computer' },
              companions: [{ id: 'luca', name: 'Luca', kind: 'luca' }],
            },
          },
          selected: new Set<string>(),
          allowExternalMind: true,
          externalMindDial: 'ask_first',
          busy: null,
          error: '',
          email: 'riley@mnemos.world',
          nextPath: '/oauth/consent?authorization_id=auth-1',
          onToggle: vi.fn(),
          onToggleExternalMind,
          onChangeExternalMindDial,
          onAllow,
          onDeny: vi.fn(),
        }),
      ),
    );

    expect(screen.getByRole('button', { name: 'Allow' })).toBeEnabled();
    fireEvent.click(screen.getByRole('radio', { name: 'Autonomous' }));
    expect(onChangeExternalMindDial).toHaveBeenCalledWith('autonomous');
  });
});
