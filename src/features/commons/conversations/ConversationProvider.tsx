import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { useLocation } from 'react-router-dom';
import { useCommonsStore } from '@/stores/commonsStore';
import { remoteInboxAction } from '../commonsRemote';
import { commonsAccount, isCommonsPreview } from '../session';
import { useMember } from '../home/context';
import { ConversationContext, type Dialog, type PrivateDraft } from './inboxContext';
import {
  InboxError,
  explainLoad,
  pathFor,
  type Command,
  type Reference,
  type ResponseFor,
  type Snapshot,
  type Thread,
} from './model';

const channel = 'polyphonic:commons:inbox:changed';
// A trip to Chat unmounts the conversation UI. Keep unsent writing in this
// tab for the lifetime of the identity, never in the public catalog or URL.
const copies = new Map<string, Map<string, PrivateDraft>>();
commonsAccount.subscribe(() => copies.clear());

function draftsFor(accountId: string) {
  if (!copies.has(accountId)) copies.set(accountId, new Map());
  return copies.get(accountId)!;
}

// A compile-time branch keeps the example catalog and worker out of published builds.
const previewDatabase = import.meta.env.DEV ? () => import('@/dev/commons/inbox') : null;
export function ConversationProvider({ accountId, children }: { accountId: string; children: ReactNode }) {
  const { viewer, open, visitor, join, profiles } = useMember();
  const { pathname } = useLocation();
  const active = /^\/commons\/(inbox|rooms\/private)(\/|$)/.test(pathname);
  const ready = useCommonsStore((s) => s.hydratedFromRemote);
  const [data, set] = useState<Snapshot | null>(null);
  const [failure, fail] = useState<unknown>();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  // A visitor has no conversations. Writing to someone asks them to join, naming who.
  const show = useCallback(
    (next: Dialog | null) => {
      if (!visitor || !next || next.type === 'switch') return setDialog(next);
      if (next.type !== 'message') return join('reply');
      if (next.answer) return join('answer');
      if (next.collaboration) return join('collaborate');
      const name = next.handle && (profiles.get(next.handle)?.displayName ?? next.handle);
      join(name ? `message ${name}` : 'message a maker');
    },
    [visitor, join, profiles],
  );
  const [tick, bump] = useState(0);
  const [limit, grow] = useState(60);
  const [more, setMore] = useState(false);
  const drafts = draftsFor(accountId);
  const closed = useRef(new Set<string>()).current;
  const broadcast = useRef<BroadcastChannel | null>(null);
  const alive = useRef(true);
  const refresh = useCallback(() => bump((v) => v + 1), []);
  const handle = viewer.handle;
  const request = useCallback(
    async <T extends Command>(input: T): Promise<ResponseFor<T>> => {
      if (previewDatabase && isCommonsPreview) {
        const { previewInbox } = await previewDatabase();
        return previewInbox(handle, input);
      }
      if (!accountId || commonsAccount.getState() !== accountId) throw new InboxError('session_changed');
      const result = await remoteInboxAction(input, accountId);
      if (!alive.current || commonsAccount.getState() !== accountId) throw new InboxError('session_changed');
      if (!result.ok || !result.data)
        throw new InboxError(
          String(
            result.data?.code ||
              (result.status === 0
                ? 'network'
                : result.status === 401
                  ? 'session_changed'
                  : result.status === 403
                    ? 'inbox_unavailable'
                    : 'service_unavailable'),
          ),
        );
      // A deployment that predates private rooms must never look like
      // a successful send or an empty, fully connected mailbox.
      const payload = result.data;
      if (
        Array.isArray(payload) ||
        (input.op === 'list' &&
          (!payload.me || !Array.isArray(payload.threads) || !Array.isArray(payload.blocked))) ||
        (input.op === 'read' && (!payload.thread || !Array.isArray(payload.events))) ||
        (input.op === 'people' && !Array.isArray(payload.people)) ||
        ((input.op === 'apps' || input.op === 'connect' || input.op === 'allow_publication') &&
          !Array.isArray(payload.apps)) ||
        ([
          'direct',
          'create',
          'message',
          'invite',
          'accept',
          'leave',
          'join_link',
          'draft',
          'propose_edition',
          'review_edition',
          'publish_edition',
        ].includes(input.op) &&
          !payload.threadId) ||
        (input.op === 'propose_edition' && !payload.editionId) ||
        ((input.op === 'withdraw_edition' || input.op === 'publish_edition') &&
          payload.postId !== input.editionId) ||
        (input.op === 'make_link' && !payload.token) ||
        (input.op === 'inspect_link' && !payload.by)
      )
        throw new InboxError('service_unavailable');
      return result.data as ResponseFor<T>;
    },
    [accountId, handle],
  );
  const execute = useCallback(
    async <T extends Command>(command: T) => {
      const result = await request(command);
      if (!alive.current) throw new InboxError('session_changed');
      if (!['list', 'read', 'people', 'apps', 'inspect_link'].includes(command.op)) {
        const action: Command = command;
        if (action.op === 'review_edition' || action.op === 'publish_edition' || action.op === 'draft') {
          // The write has been acknowledged. Retire the old inbox shortcut
          // even if the user goes straight back before the list refreshes.
          set(
            (prev) =>
              prev && {
                ...prev,
                threads: prev.threads.map((t) =>
                  t.id === action.threadId &&
                  t.review &&
                  (action.op === 'draft' || action.editionId === t.review.id)
                    ? { ...t, review: undefined }
                    : t,
                ),
              },
          );
        }
        if (action.op === 'withdraw_edition') {
          useCommonsStore.setState((s) => ({ posts: s.posts.filter((p) => p.id !== action.editionId) }));
          toast('Edition withdrawn from the feed and profiles.');
        }
        if (action.op === 'message' && action.nonce && drafts.get(action.threadId)?.nonce === action.nonce) {
          drafts.delete(action.threadId);
        }
        if (action.op === 'decline' || action.op === 'leave') {
          closed.add(action.threadId);
          drafts.delete(action.threadId);
          drafts.delete('page:' + action.threadId);
          drafts.delete('article:' + action.threadId);
          set((prev) => prev && { ...prev, threads: prev.threads.filter((t) => t.id !== action.threadId) });
        } else if (action.op === 'block' || action.op === 'withdraw') {
          set(
            (prev) =>
              prev && {
                ...prev,
                threads: prev.threads.filter((t) => {
                  if (action.op === 'withdraw') return t.id !== action.threadId || t.kind === 'room';
                  if (t.kind === 'direct') return !t.people.some((p) => p.id === action.target);
                  return t.state !== 'invited' || t.inviterId !== action.target;
                }),
              },
          );
        }
        refresh();
        // Cross-tab invalidation carries no participant, room or message data.
        broadcast.current?.postMessage('refresh');
      }
      return result;
    },
    [request, refresh, closed, drafts],
  );

  useEffect(() => {
    alive.current = true;
    if (typeof BroadcastChannel !== 'undefined') {
      broadcast.current = new BroadcastChannel(channel);
      broadcast.current.onmessage = () => {
        if (!document.hidden) refresh();
      };
    }
    return () => {
      alive.current = false;
      broadcast.current?.close();
      broadcast.current = null;
    };
  }, [refresh]);

  useEffect(() => {
    if (!previewDatabase || !isCommonsPreview || !ready) return;
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;
    void previewDatabase()
      .then(({ onPreviewReconnect }) => {
        if (!cancelled) unsubscribe = onPreviewReconnect(refresh);
      })
      .catch(() => {
        /* The mailbox load reports the connection error. */
      });
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [ready, refresh]);

  const authBlocked =
    failure instanceof InboxError &&
    (failure.code === 'session_changed' || failure.code === 'inbox_unavailable');

  useEffect(() => {
    const resume = () => {
      if (!document.hidden && !authBlocked && !visitor) refresh();
    };
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('online', resume);
    const timer =
      !isCommonsPreview && !authBlocked && !visitor && active
        ? window.setInterval(resume, 8500)
        : null;
    return () => {
      window.removeEventListener('online', resume);
      document.removeEventListener('visibilitychange', resume);
      if (timer !== null) window.clearInterval(timer);
    };
  }, [active, authBlocked, refresh, visitor]);

  useEffect(() => {
    if (!ready) return;
    if (visitor) {
      // The local preview publishes its papers with the first mailbox read. A visitor reads only those.
      if (previewDatabase && isCommonsPreview)
        void previewDatabase().then(({ refreshPreviewEditions }) => refreshPreviewEditions()).catch(() => {});
      return;
    }
    let cancelled = false;
    async function load() {
      const first = await request({ op: 'list' });
      let count = first.threads.length;
      if (count === 60 && limit > 60 && !cancelled) {
        const offsets: number[] = [];
        for (let offset = 60; offset < limit; offset += 60) offsets.push(offset);
        const pages = await Promise.all(offsets.map((offset) => request({ op: 'list', offset })));
        if (!cancelled) {
          const ids = new Set(first.threads.map((t) => t.id));
          for (const page of pages) {
            count = page.threads.length;
            for (const thread of page.threads) {
              if (!ids.has(thread.id)) {
                ids.add(thread.id);
                first.threads.push(thread);
              }
            }
            if (count < 60) break;
          }
        }
      }
      if (!cancelled) {
        set(first);
        fail(undefined);
        setMore(count === 60);
      }
    }
    void load().catch((e) => {
      if (!cancelled) fail(e ?? new InboxError('service_unavailable'));
    });
    return () => {
      cancelled = true;
    };
  }, [tick, limit, ready, request, visitor]);

  const go = useCallback(
    (thread: Pick<Thread, 'kind' | 'id'>, source?: Reference) => {
      if (source) drafts.set(thread.id, { body: drafts.get(thread.id)?.body || '', source });
      show(null);
      open(pathFor(thread));
    },
    [drafts, show, open],
  );
  const loadMore = useCallback(() => grow((n) => n + 60), []);
  const issue = useMemo(
    () => (failure ? explainLoad(failure, 'your conversations') : undefined),
    [failure],
  );
  const contextValue = useMemo(
    () => ({
      data,
      request: execute,
      issue,
      failure,
      refresh,
      dialog,
      show,
      drafts,
      closed,
      go,
      tick,
      more,
      loadMore,
    }),
    [data, execute, issue, failure, refresh, dialog, show, drafts, closed, go, tick, more, loadMore],
  );
  return (
    <ConversationContext.Provider value={contextValue}>
      {children}
    </ConversationContext.Provider>
  );
}
