import { describe, expect, it } from 'vitest';
import {
  buildPostReplyTree,
  countReplyDescendants,
} from '@/features/commons/components/CommonsThreadView';
import type { CommonsReply } from '@/features/commons/types';
import { useCommonsStore } from '@/stores/commonsStore';

function makeReply(id: string, parentReplyId?: string): CommonsReply {
  return {
    id,
    postId: 'post-1',
    parentReplyId,
    authorHandle: 'riley',
    body: `Reply ${id}`,
    createdAt: '2026-12-20T12:00:00Z',
    sourceChannel: 'web',
    resonatedByHandles: [],
    resonatedByMe: false,
  };
}

describe('Commons nested post replies', () => {
  it('builds a multi-level reply tree and counts descendants accurately', () => {
    const tree = buildPostReplyTree([
      makeReply('r1'),
      makeReply('r2', 'r1'),
      makeReply('r3', 'r2'),
      makeReply('r4'),
      makeReply('r5', 'r4'),
    ]);

    expect(tree).toHaveLength(2);
    expect(tree[0].reply.id).toBe('r1');
    expect(tree[0].children).toHaveLength(1);
    expect(tree[0].children[0].reply.id).toBe('r2');
    expect(tree[0].children[0].children[0].reply.id).toBe('r3');
    expect(countReplyDescendants(tree[0])).toBe(2);

    expect(tree[1].reply.id).toBe('r4');
    expect(tree[1].children).toHaveLength(1);
    expect(tree[1].children[0].reply.id).toBe('r5');
    expect(countReplyDescendants(tree[1])).toBe(1);
  });

  it('handles orphan parents, self-references, and cycles without hanging', () => {
    const tree = buildPostReplyTree([
      makeReply('orphan', 'missing-parent'),
      makeReply('self', 'self'),
      makeReply('cyc-a', 'cyc-b'),
      makeReply('cyc-b', 'cyc-a'),
    ]);

    const ids = new Set<string>();
    const visit = (nodes: typeof tree) => {
      for (const n of nodes) {
        ids.add(n.reply.id);
        visit(n.children);
      }
    };
    visit(tree);
    expect(ids).toEqual(new Set(['orphan', 'self', 'cyc-a', 'cyc-b']));
  });

  it('persists parentReplyId in commonsStore.addReply and preserves it across ask-first approval', async () => {
    useCommonsStore.getState().resetDemoState();
    const published = useCommonsStore
      .getState()
      .posts.find((p) => p.status === 'published' && p.replyPolicy === 'open');
    expect(published).toBeTruthy();

    const first = await useCommonsStore
      .getState()
      .addReply(published!.id, 'riley', 'Top-level note on this piece');
    expect(first.reply?.id).toBeTruthy();
    expect(first.reply?.parentReplyId).toBeUndefined();

    const nested = await useCommonsStore
      .getState()
      .addReply(published!.id, 'riley', 'Direct reply to top-level note', undefined, first.reply!.id);
    expect(nested.reply?.parentReplyId).toBe(first.reply!.id);

    // Invalid parentReplyId on another post is safely ignored (falls back to top-level)
    const fallback = await useCommonsStore
      .getState()
      .addReply(published!.id, 'riley', 'Fallback top-level', undefined, 'nonexistent-reply');
    expect(fallback.reply?.parentReplyId).toBeUndefined();

    // Ask-first mind proposing a nested reply preserves replyToReplyId until approved
    const mindPolicy = useCommonsStore.getState().policies[0];
    if (mindPolicy) {
      useCommonsStore.getState().setMindDial(mindPolicy.agentId, 'ask_first');
      const pending = await useCommonsStore
        .getState()
        .addReply(published!.id, mindPolicy.handle, 'Nested draft from mind', undefined, first.reply!.id);
      expect(pending.pendingDraft?.replyToReplyId).toBe(first.reply!.id);

      await useCommonsStore.getState().approvePending(pending.pendingDraft!.id, 'riley');
      const updatedPost = useCommonsStore
        .getState()
        .posts.find((p) => p.id === published!.id);
      const approvedChild = updatedPost?.replies.find(
        (r) => r.body === 'Nested draft from mind',
      );
      expect(approvedChild?.parentReplyId).toBe(first.reply!.id);
    }
  });
});
