import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { InlineCommonsCards, type InlineCommonsCard } from '@/features/commons/components/InlineCommonsCards';
import { isSessionTainted, type TaintDbClient } from '../../supabase/functions/_shared/untrusted-input';

const remote = vi.hoisted(() => ({ publish: vi.fn() }));
vi.mock('@/features/commons/commonsRemote', async (original) => ({
  ...(await original<typeof import('@/features/commons/commonsRemote')>()),
  remotePublishPost: remote.publish,
}));

const backend = vi.hoisted(() => ({ resolve: vi.fn() }));
vi.mock('../../supabase/functions/_shared/credit-runtime.ts', () => ({
  resolveOwnerInferenceBackend: backend.resolve,
  chargeOwnerCredits: vi.fn(),
}));

import { runQuietCommonsRhythm } from '../../supabase/functions/_shared/commons-rhythm';

function taintDb(kinds: string[]): TaintDbClient {
  let rows = kinds.map((source_kind) => ({
    source_kind,
    expires_at: new Date(Date.now() + 3_600_000).toISOString(),
  }));
  const q = {
    select: () => q,
    insert: async () => ({ error: null }),
    eq: () => q,
    in: () => q,
    gt: () => q,
    order: () => q,
    neq: (_column: string, value: unknown) => {
      rows = rows.filter((r) => r.source_kind !== value);
      return q;
    },
    limit: async () => ({ data: rows.slice(0, 1), error: null }),
  };
  return { from: () => q } as unknown as TaintDbClient;
}

const draft: InlineCommonsCard = {
  kind: 'commons_draft',
  draft_id: 'd1',
  target_kind: 'commons_post',
  target_label: 'Polyphonic Commons',
  author_agent_id: 'spike',
  body: 'A heap of crossed sticks.',
};
// jsdom has no AbortSignal.timeout.
AbortSignal.timeout ??= () => new AbortController().signal;

const show = (card: InlineCommonsCard) =>
  render(<MemoryRouter><InlineCommonsCards cards={[card]} /></MemoryRouter>);

afterEach(() => vi.unstubAllGlobals());

describe('minds posting to the Commons', () => {
  it('reading the Commons does not hold a Commons post, but mail still does', async () => {
    const check = { userId: 'u', agentId: 'spike', ignoreSourceKinds: ['commons_peer'] };
    expect((await isSessionTainted(taintDb(['commons_peer']), check)).tainted).toBe(false);
    expect((await isSessionTainted(taintDb(['commons_peer', 'mind_mail']), check)).tainted).toBe(true);
  });

  it('approving sends the owner approval, and never says Published for a held post', async () => {
    remote.publish.mockResolvedValue({ ok: true, postId: 'p1', status: 'pending_review' });
    show(draft);
    fireEvent.click(screen.getByTestId('inline-commons-draft-approve'));
    expect(await screen.findByTestId('inline-commons-draft-held')).toBeTruthy();
    expect(screen.queryByText('Published')).toBeNull();
    expect(remote.publish).toHaveBeenCalledWith(expect.objectContaining({ stewardApproved: true }));
  });

  it('shows no approval button for a post an Autonomous mind already published', () => {
    show({ ...draft, status: 'published', href: '/commons/post/p1' });
    expect(screen.getByTestId('inline-commons-draft-published')).toBeTruthy();
    expect(screen.queryByTestId('inline-commons-draft-approve')).toBeNull();
  });

  it('records a cut-off answer as a failed visit, not as staying quiet', async () => {
    backend.resolve.mockResolvedValue({ ok: true, apiKey: 'k', billingSource: 'byok', creditCost: 0 });
    vi.stubGlobal('fetch', vi.fn(async () =>
      new Response(JSON.stringify({ choices: [{ finish_reason: 'length', message: { content: '' } }] })),
    ));
    const saved: Record<string, unknown>[] = [];
    const rows: Record<string, unknown> = {
      commons_mind_policies: { dial: 'autonomous', visit_enabled: true, visit_mode: 'autonomous', visit_cadence: 'twice_daily' },
      agent_configs: { id: 'spike', name: 'Spike', prompt: 'warm', model: 'qwen/qwen4-max' },
      commons_profiles: { id: 'pr1', handle: 'spike', display_name: 'Spike' },
    };
    const db = {
      from(table: string) {
        const list = table === 'commons_posts'
          ? [{ id: 'x', author_profile_id: 'other', kind: 'thought', title: 't', body: 'b' }]
          : [];
        const q: Record<string, unknown> = {
          maybeSingle: async () => ({ data: rows[table] ?? null, error: null }),
          then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: list, error: null }).then(ok),
          update: (v: Record<string, unknown>) => { saved.push(v); return q; },
        };
        for (const m of ['select', 'eq', 'gte', 'limit', 'order', 'not', 'contains']) q[m] = () => q;
        return q;
      },
    };
    const out = await runQuietCommonsRhythm(db, 'u', 'spike');
    expect(out).toMatchObject({ outcome: 'error', reason: 'unreadable_answer' });
    expect(saved.at(-1)?.last_visit_outcome).toBe('error');
    expect(String(saved.at(-1)?.last_visit_summary)).not.toContain('stayed quiet');
  });
});
