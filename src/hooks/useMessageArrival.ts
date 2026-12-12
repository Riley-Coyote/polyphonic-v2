import { useLayoutEffect, useRef } from 'react';
import type { Message } from '@/stores/threadStore';
import type { GroupMessage } from '@/lib/groupRooms';
import { isSameVisibleAssistantAgent } from '@/lib/streamingMirror';

/**
 * How a message enters the conversation.
 *
 * Only a message that arrives while you're here moves: your own lands, someone
 * else's arrives. Everything that was already there is simply there: the
 * history a chat opens with, an older page loaded from the top, a saved row
 * replacing its local copy, and a reply whose words were already streaming in
 * front of you.
 */
export type ArrivalKind = 'own' | 'agent' | 'system';

/**
 * Rows created this long before the chat opened are history, however late
 * they load. Generous, so a clock a few seconds off never stills a live one.
 */
const LIVE_GRACE_MS = 10_000;

const NONE: ReadonlyMap<string, ArrivalKind> = new Map();

const plain = (value: string | null | undefined) => (value ?? '').replace(/\s+/g, ' ').trim();

/** The same message under a new id: the saved row replacing its local copy. */
const isTwin = (gone: Message, row: Message) =>
  gone.role === row.role &&
  (gone.agent ?? null) === (row.agent ?? null) &&
  (gone.metadata?.local_stream_stub === true || plain(gone.content) === plain(row.content));

type Record = {
  threadId: string | null | undefined;
  openedAt: number;
  /** The list the last commit showed (null before the first), and its rows by id. */
  list: readonly Message[] | null;
  byId: Map<string, Message>;
  standInShown: boolean;
};

/**
 * Which of this render's messages are live arrivals, and of which kind.
 * Worked out against what the last commit showed, so a render React repeats
 * gets the same answer; the record moves forward only on commit. A render
 * with the same list (a streaming chunk, a hover) does no work at all.
 */
export function useMessageArrivals(
  messages: readonly Message[],
  opts: {
    threadId: string | null | undefined;
    /** The agent whose reply is streaming (or still settling), else null. */
    streamAgent: string | null | undefined;
    streamActive: boolean;
    /** The first-send stand-in is showing your message until its real row exists. */
    ownStandIn: boolean;
  },
): ReadonlyMap<string, ArrivalKind> {
  const record = useRef<Record>({
    threadId: undefined,
    openedAt: 0,
    list: null,
    byId: new Map(),
    standInShown: false,
  });
  const { list, byId, openedAt, threadId, standInShown } = record.current;

  let arrivals = NONE;
  if (list !== null && list !== messages && threadId === opts.threadId) {
    const found = new Map<string, ArrivalKind>();
    const present = new Set(messages.map((m) => m.id));
    const vanished = list.filter((m) => !present.has(m.id));
    const cutoff = openedAt - LIVE_GRACE_MS;

    for (const m of messages) {
      if (byId.has(m.id)) continue;

      const twin = vanished.findIndex((gone) => isTwin(gone, m));
      if (twin >= 0) {
        vanished.splice(twin, 1);
        continue;
      }

      const created = Date.parse(m.created_at);
      if (Number.isFinite(created) && created < cutoff) continue;

      if (m.role === 'user') {
        // The stand-in already landed; its real row takes the place quietly.
        if (!opts.ownStandIn && !standInShown) found.set(m.id, 'own');
        continue;
      }

      // The reply's words were already on screen in the streaming row.
      if (opts.streamActive && isSameVisibleAssistantAgent(m.agent, opts.streamAgent)) continue;

      found.set(m.id, 'agent');
    }
    arrivals = found;
  }

  useLayoutEffect(() => {
    const current = record.current;
    const opened = current.list === null || current.threadId !== opts.threadId;
    if (opened) {
      current.threadId = opts.threadId;
      current.openedAt = Date.now();
    }
    if (opened || current.list !== messages) {
      current.list = messages;
      current.byId = new Map(messages.map((m) => [m.id, m]));
    }
    current.standInShown = opts.ownStandIn;
  });

  return arrivals;
}

const played = new WeakSet<Element>();

/**
 * Plays a row's arrival once, the first time its element is attached. The
 * mark lives outside React's props, so a re-render a frame later can't cut
 * the motion short, and it is taken away when the motion ends.
 */
function playArrival(el: HTMLElement, kind: ArrivalKind) {
  if (played.has(el)) return;
  played.add(el);
  el.setAttribute('data-arrive', kind);
  let fallback = 0;
  const settle = (event?: AnimationEvent) => {
    if (event && event.target !== el) return;
    el.removeAttribute('data-arrive');
    el.removeEventListener('animationend', settle);
    el.removeEventListener('animationcancel', settle);
    window.clearTimeout(fallback);
  };
  el.addEventListener('animationend', settle);
  el.addEventListener('animationcancel', settle);
  // Reduced motion gives the arrival no animation, so nothing else would end it.
  fallback = window.setTimeout(() => settle(), 1200);
}

/** A ref for a message row: plays its arrival when it mounts, if it has one. */
export function arrivalRef(kind: ArrivalKind | null | undefined) {
  return (el: HTMLElement | null) => {
    if (el && kind) playArrival(el, kind);
  };
}

function groupMessageClientId(message: GroupMessage): string | null {
  const raw = message.metadata?.client_message_id;
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
}

const isGroupTwin = (gone: GroupMessage, row: GroupMessage) => {
  const goneCid = groupMessageClientId(gone);
  const rowCid = groupMessageClientId(row);
  if (goneCid && rowCid && goneCid === rowCid) return true;
  return (
    gone.id.startsWith('optimistic:') &&
    gone.role === row.role &&
    gone.sender_user_id === row.sender_user_id &&
    plain(gone.content) === plain(row.content)
  );
};

type GroupRecord = {
  roomId: string | null | undefined;
  openedAt: number;
  list: readonly GroupMessage[] | null;
  byId: Map<string, GroupMessage>;
  byClientId: Set<string>;
  wasLoading: boolean;
};

/**
 * Live arrival detector for Group Rooms.
 *
 * Mirrors `useMessageArrivals` so room history on open, room switches, and
 * optimistic-to-persisted replacements stay still, while newly sent messages,
 * incoming model/companion/member replies, and live system notices glide in.
 */
export function useGroupMessageArrivals(
  messages: readonly GroupMessage[],
  opts: {
    roomId: string | null | undefined;
    selfUserId: string;
    loading?: boolean;
  },
): ReadonlyMap<string, ArrivalKind> {
  const record = useRef<GroupRecord>({
    roomId: undefined,
    openedAt: 0,
    list: null,
    byId: new Map(),
    byClientId: new Set(),
    wasLoading: false,
  });
  const { list, byId, byClientId, openedAt, roomId, wasLoading } = record.current;

  let arrivals = NONE;
  if (list !== null && list !== messages && roomId === opts.roomId) {
    const isInitialHydration = wasLoading && list.length === 0;
    const found = new Map<string, ArrivalKind>();
    const present = new Set(messages.map((m) => m.id));
    const vanished = list.filter((m) => !present.has(m.id));
    const cutoff = openedAt - LIVE_GRACE_MS;

    for (const m of messages) {
      if (byId.has(m.id)) continue;

      const cid = groupMessageClientId(m);
      if (cid && byClientId.has(cid)) continue;

      const twin = vanished.findIndex((gone) => isGroupTwin(gone, m));
      if (twin >= 0) {
        vanished.splice(twin, 1);
        continue;
      }

      const isOptimistic = m.id.startsWith('optimistic:');
      if (isInitialHydration && !isOptimistic) continue;
      if (!isOptimistic) {
        const created = Date.parse(m.created_at);
        if (Number.isFinite(created) && created < cutoff) continue;
      }

      if (m.role === 'system') {
        found.set(m.id, 'system');
      } else if (m.role === 'user' && (isOptimistic || (opts.selfUserId && m.sender_user_id === opts.selfUserId))) {
        found.set(m.id, 'own');
      } else {
        found.set(m.id, 'agent');
      }
    }
    arrivals = found;
  }

  useLayoutEffect(() => {
    const current = record.current;
    const opened = current.list === null || current.roomId !== opts.roomId;
    if (opened) {
      current.roomId = opts.roomId;
      current.openedAt = Date.now();
    }
    if (opened || current.list !== messages) {
      current.list = messages;
      current.byId = new Map(messages.map((m) => [m.id, m]));
      const nextCids = new Set<string>();
      for (const m of messages) {
        const cid = groupMessageClientId(m);
        if (cid) nextCids.add(cid);
      }
      current.byClientId = nextCids;
    }
    current.wasLoading = Boolean(opts.loading);
  });

  return arrivals;
}
