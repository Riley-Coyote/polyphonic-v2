import { createContext, useContext, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { isCommonsPreview } from '../session';
import type { Entry } from '../home/entries';
import type { CommonsProfile,CommonsArticle } from '../types';
import {
  InboxError,
  explain,
  explainLoad,
  type History,
  type Person,
  type Reference,
  type Request,
  type ResponseFor,
  type Snapshot,
  type Thread,
  type Write,
} from './model';

export type Dialog =
  | { type: 'message'; handle?: string; entry?: Entry; collaboration?: boolean; answer?: boolean }
  | { type: 'create'; with?: Person; source?: Reference }
  | { type: 'invite' | 'members' | 'details' | 'link'; thread: Thread }
  | { type: 'settings' | 'switch' }
  | { type: 'work'; threadId: string };

export interface PrivateDraft {
  body: string;
  article?: CommonsArticle;
  topics?: string;
  title?: string;
  source?: Reference;
  version?: string;
  nonce?: string;
}
interface Session {
  data: Snapshot | null;
  issue?: string;
  /** Why the conversation list last failed to load, so each page can name what it couldn't show. */
  failure?: unknown;
  request: Request;
  refresh: () => void;
  more: boolean;
  loadMore: () => void;
  dialog: Dialog | null;
  show: (value: Dialog | null) => void;
  go: (thread: Pick<Thread, 'kind' | 'id'>, source?: Reference) => void;
  drafts: Map<string, PrivateDraft>;
  closed: Set<string>;
  tick: number;
}
export const ConversationContext = createContext<Session | null>(null);
export function useConversations() {
  const value = useContext(ConversationContext);
  if (!value) throw new Error('Conversation context missing');
  return value;
}

export function canContact(profile: CommonsProfile | undefined, self: string) {
  return Boolean(
    profile &&
      profile.handle !== self &&
      profile.published !== false &&
      profile.availability !== 'quiet' &&
      (isCommonsPreview || !profile.isCuratedShowcase),
  );
}

// Preserve the operation id for the same unsent action, including an
// interrupted response. A new edit is a different action.
export function useAction() {
  const { request } = useConversations();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState<string>();
  const mounted = useRef(true);
  const last = useRef<{ body: string; nonce: string }>();
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  async function act<T extends Write>(input: T, onSuccess?: (result: ResponseFor<T>) => void) {
    if (pending.current) return;
    pending.current = true;
    const body = JSON.stringify(input);
    if (last.current?.body !== body) last.current = { body, nonce: input.nonce || crypto.randomUUID() };
    setBusy(true);
    fail(undefined);
    try {
      const result = await request<T>({ ...input, nonce: last.current.nonce });
      last.current = undefined;
      if (mounted.current) onSuccess?.(result);
    } catch (e) {
      if (mounted.current) fail(explain(e));
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  return { busy, error, act, clear: () => fail(undefined) };
}

export function useHistory(id: string, what = 'this conversation') {
  const { request, refresh, tick, closed } = useConversations();
  const [history, set] = useState<History>();
  const [issue, fail] = useState<string>();
  const [older, setOlder] = useState<History['events']>([]);
  const [loading, busy] = useState(false);
  const [start, atStart] = useState(false);
  const [gone, close] = useState(false);
  const previous = useRef<History>();
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  useEffect(() => {
    let cancelled = false;
    if (closed.has(id)) {
      set(undefined);
      setOlder([]);
      close(true);
      fail(new InboxError('unavailable').message);
      return;
    }
    request({ op: 'read', threadId: id })
      .then((latest) => {
        if (cancelled) return;
        // A new event pushes an item off the most recent page. Retain
        // those items when reading back, provided the windows still overlap.
        const last = previous.current;
        if (last?.thread.id === id && latest.events.length && last.events[0]?.id !== latest.events[0].id) {
          const cut = last.events.findIndex((ev) => ev.id === latest.events[0].id);
          if (cut > 0) setOlder((items) => [...items, ...last.events.slice(0, cut)]);
          else if (cut < 0) {
            setOlder([]);
            atStart(false);
          }
        }
        previous.current = latest;
        set(latest);
        close(false);
        fail(undefined);
      })
      .catch((e) => {
        if (!cancelled) {
          if (
            e instanceof InboxError &&
            ['unavailable', 'session_changed', 'inbox_unavailable'].includes(e.code)
          ) {
            set(undefined);
            setOlder([]);
            close(true);
          }
          fail(explainLoad(e, what));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [id, request, tick, closed, what]);
  const all = history
    ? [...older.filter((item) => !history.events.some((e) => e.id === item.id)), ...history.events]
    : [];
  async function earlier() {
    if (loading || !all[0]) return;
    busy(true);
    try {
      const page = await request({ op: 'read', threadId: id, before: all[0].id });
      if (!live.current || closed.has(id)) return;
      setOlder((items) => [...page.events, ...items]);
      atStart(!page.more);
    } catch (e) {
      fail(explainLoad(e, 'earlier messages'));
    } finally {
      busy(false);
    }
  }
  return {
    history,
    events: all,
    earlier,
    loading,
    more: Boolean(history?.more && !start),
    issue,
    gone,
    retry: refresh,
  };
}

export function sendOnEnter(e: KeyboardEvent<HTMLTextAreaElement>) {
  if (
    e.key === 'Enter' &&
    !e.shiftKey &&
    !e.nativeEvent.isComposing &&
    (!matchMedia('(pointer: coarse)').matches || e.metaKey || e.ctrlKey)
  ) {
    e.preventDefault();
    e.currentTarget.form?.requestSubmit();
  }
}
