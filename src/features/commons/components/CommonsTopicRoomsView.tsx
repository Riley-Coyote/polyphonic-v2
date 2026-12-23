import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { commonsLink, isCommonsPreview } from '../session';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  Ellipsis,
  Hash,
  Link2,
  Mail,
  MessageCircle,
  Paperclip,
  Plus,
  Send,
  Share,
  Trash2,
  X,
} from 'lucide-react';
import * as Menu from '@radix-ui/react-dropdown-menu';
import type {
  CommonsKnowledgeNode,
  CommonsProfile,
  CommonsThreadCategory,
  CommonsTopicNote,
  CommonsTopicReply,
  CommonsTopicRoom,
} from '../types';
import { formatCommonsTime } from '../format';
import { mapRemoteTopicRoom } from '../commonsRemote';
import { Place } from '../links';
import { address, useAddresses, type Address } from '../addresses';
import { useCommonsStore } from '@/stores/commonsStore';
import { CommonsProgress } from './CommonsProgress';
import { VoiceLine } from './VoiceLine';
import { Composer } from './Composer';
import { CommonsAvatar, ResonateGlyph } from './CommonsBadges';
import { By, SearchField, Sheet } from '../home/Controls';
import { useLineStarts } from './lineStarts';
import { canContact, useConversations } from '../conversations/inboxContext';
import { hasOpenOverlay } from '../overlays';
import './topicRooms.css';
import type { RequireJoin } from '../home/join';
import { PageBack, PageHead } from '../home/PageHead';

function isSafeHttpUrl(raw?: string | null): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function validateHttpsLink(raw: string): { url?: string; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  if (/^http:\/\//i.test(trimmed)) {
    return { error: 'Reference links must use https://.' };
  }
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed);
  if (hasScheme && !/^https:\/\//i.test(trimmed)) {
    return { error: 'Reference links must use https://.' };
  }
  const candidate = hasScheme ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' || !parsed.hostname || !parsed.hostname.includes('.')) {
      return { error: 'Enter a valid https:// link.' };
    }
    return { url: parsed.toString() };
  } catch {
    return { error: 'Enter a valid https:// link.' };
  }
}

async function fetchTopicRoomBySlug(
  slug: string,
  signal: AbortSignal,
): Promise<CommonsTopicRoom | null> {
  if (isCommonsPreview) return null;
  const rawBase = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
  if (!rawBase) return null;
  const baseUrl = `${rawBase.replace(/\/+$/, '')}/functions/v1/commons-api`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const anonKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim();
  if (anonKey) headers.apikey = anonKey;
  try {
    const { supabase } = await import('@/integrations/supabase/client');
    const { data } = await supabase.auth.getSession();
    if (data.session?.access_token) {
      headers.Authorization = `Bearer ${data.session.access_token}`;
    }
  } catch {
    /* continue unauthenticated */
  }
  try {
    const res = await fetch(
      `${baseUrl}?resource=topic_rooms&slug=${encodeURIComponent(slug)}`,
      { headers, signal },
    );
    if (!res.ok) return null;
    const json = (await res.json().catch(() => null)) as {
      topic_rooms?: Array<Record<string, unknown>>;
      joined_room_slugs?: string[];
      resonated_note_ids?: string[];
    } | null;
    const rawRooms = Array.isArray(json?.topic_rooms) ? json.topic_rooms : [];
    const joinedSlugs = new Set(Array.isArray(json?.joined_room_slugs) ? json.joined_room_slugs : []);
    const resonatedNoteIds = new Set(
      Array.isArray(json?.resonated_note_ids) ? json.resonated_note_ids : [],
    );
    for (const raw of rawRooms) {
      const mapped = mapRemoteTopicRoom(raw, { joinedSlugs, resonatedNoteIds });
      if (mapped && mapped.slug === slug) return mapped;
    }
    return null;
  } catch {
    return null;
  }
}

const CATEGORY_LABELS: Record<CommonsThreadCategory, string> = {
  discussion: 'Discussion',
  question: 'Question',
  research: 'Research',
  resource: 'Resource',
};

const KNOWLEDGE_KIND_LABELS: Record<CommonsKnowledgeNode['kind'], string> = {
  finding: 'Finding',
  question: 'Open question',
  reference: 'Reference',
  artifact: 'Note',
};

const THREAD_FILTERS = [
  ['all', 'All'],
  ['discussion', 'Discussion'],
  ['question', 'Questions'],
  ['research', 'Research'],
  ['resource', 'Resources'],
] as const;

const blankReference = { attachOpen: false, attTitle: '', attSummary: '', attUrl: '' };
const blankThread = {
  threadTitle: '',
  threadBody: '',
  threadCategory: 'discussion' as CommonsThreadCategory,
  ...blankReference,
};

// Browsing to another room keeps this view mounted. Keep unfinished text in
// memory with its author and destination, so Back can restore the right draft.
function useTopicDraft<T extends object>(key: string, blank: T) {
  const [drafts, setDrafts] = useState<Record<string, T>>({});
  const edit = (patch: Partial<T>) =>
    setDrafts((previous) => ({
      ...previous,
      [key]: { ...(previous[key] ?? blank), ...patch },
    }));
  return [drafts[key] ?? blank, edit] as const;
}

/** These filters are also available in the signed-out view, outside the member shell. */
function RoomTabs<T extends string>({
  label,
  items,
  value,
  select,
  className = '',
}: {
  label: string;
  items: readonly (readonly [T, string, number?])[];
  value: T;
  select: (key: T) => void;
  className?: string;
}) {
  const marker = useRef<HTMLSpanElement>(null);
  const from = useRef<DOMRect>();
  useLayoutEffect(() => {
    const line = marker.current;
    const rect = from.current;
    from.current = undefined;
    if (!line?.animate || !rect || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const to = line.getBoundingClientRect();
    if (!to.width) return;
    line.animate(
      [
        { transform: `translateX(${rect.left - to.left}px) scaleX(${rect.width / to.width})` },
        { transform: 'none' },
      ],
      // The marker travels through space, so it rides the one spring (windowTokens.css).
      {
        duration: parseFloat(getComputedStyle(line).getPropertyValue('--ch-spring-time')) || 350,
        easing: getComputedStyle(line).getPropertyValue('--ch-spring').trim() || 'ease-out',
      },
    );
  }, [value]);

  const activate = (key: T) => {
    if (key === value) return;
    from.current = marker.current?.getBoundingClientRect();
    select(key);
  };
  return (
    <div className={'ct-tabs ' + className} role="tablist" aria-label={label}>
      {items.map(([key, name, count], index) => (
        <button
          key={key}
          type="button"
          role="tab"
          tabIndex={key === value ? 0 : -1}
          aria-selected={key === value}
          onClick={() => activate(key)}
          onKeyDown={(event) => {
            if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            const count = items.length;
            const next = {
              ArrowLeft: (index + count - 1) % count,
              ArrowRight: (index + 1) % count,
              Home: 0,
              End: count - 1,
            }[event.key];
            if (typeof next !== 'number') return;
            event.preventDefault();
            (event.currentTarget.parentElement.children[next] as HTMLElement).focus();
            activate(items[next][0]);
          }}
        >
          {name}
          {count != null && <small>{count}</small>}
          {key === value && <span className="ch-tab-mark" ref={marker} aria-hidden="true" />}
        </button>
      ))}
    </div>
  );
}

function RoomTime({ at }: { at: string }) {
  return (
    <time className="pc-topic-note__time" dateTime={at} title={new Date(at).toLocaleString()}>
      {formatCommonsTime(at)}
    </time>
  );
}

/** What a thread is: its kind, and whether it is pinned or carries a reference note. */
function threadAbout(thread: CommonsTopicNote) {
  return [
    thread.category && thread.category !== 'discussion' && CATEGORY_LABELS[thread.category],
    thread.pinnedKnowledgeId && 'Pinned',
    thread.attachedKnowledge && 'Reference note',
  ]
    .filter(Boolean)
    .join('\u00a0· ');
}

/**
 * A thread's head, the feed card's own: the face, the name and its kind, what the thread is, and the time at the
 * right. On a row the time links to the thread.
 */
function ThreadHead({
  thread,
  profile,
  to,
  go,
}: {
  thread: CommonsTopicNote;
  profile?: CommonsProfile;
  to?: Address;
  go?: () => void;
}) {
  const line = useRef<HTMLDivElement>(null);
  const about = threadAbout(thread);
  useLineStarts(line, '.ch-maker, .ch-caption', [about, thread.authorHandle]);
  const time = <RoomTime at={thread.createdAt} />;
  return (
    <div className="ch-credit">
      <div className="ch-identity" ref={line}>
        <span className="ch-names">
          <span className="ch-maker">
            <By handle={thread.authorHandle} avatar={Boolean(profile)} size="s">
              <span>{profile?.displayName || thread.authorDisplayName}</span>
            </By>
          </span>
        </span>
        {about && <span className="ch-caption">{about}</span>}
      </div>
      {to && go ? (
        <Place className="ch-date" to={to} go={go}>
          {time}
        </Place>
      ) : (
        <span className="ch-date">{time}</span>
      )}
    </div>
  );
}

/** Writing to a thread's author is the quiet envelope, as on the feed. */
function ThreadContact({ handle, profile, viewer }: { handle: string; profile?: CommonsProfile; viewer: string }) {
  const { show } = useConversations();
  if (!canContact(profile, viewer)) return null;
  const label = 'Message ' + (profile?.displayName ?? handle);
  return (
    <button type="button" aria-label={label} title={label} onClick={() => show({ type: 'message', handle })}>
      <Mail />
    </button>
  );
}

/** A thread's ···: its author's profile, and pinning/unpinning it to the room. */
function ThreadMenu({
  pinned,
  signedIn,
  canUnpin,
  pin,
  unpin,
  openProfile,
}: {
  pinned: boolean;
  signedIn: boolean;
  canUnpin?: boolean;
  pin: () => void;
  unpin?: () => void;
  openProfile: () => void;
}) {
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger aria-label="More options" className="ch-icon">
        <Ellipsis />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="ch-menu" sideOffset={3} align="end" collisionPadding={10}>
          <Menu.Item onSelect={openProfile}>View profile</Menu.Item>
          {pinned && signedIn && canUnpin && unpin ? (
            <Menu.Item onSelect={unpin}>Unpin from room</Menu.Item>
          ) : (
            <Menu.Item disabled={pinned && signedIn} onSelect={pin}>
              {pinned ? 'Pinned to room' : 'Pin to room'}
            </Menu.Item>
          )}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

// A reply field opened on purpose takes the caret at once.
function focusOnMount(el: HTMLTextAreaElement | null) {
  el?.focus({ preventScroll: true });
}

// Only run on mount. A newly focused inline field may be visible while its
// submit and cancel actions are still behind the bottom bar.
function revealForm(el: HTMLElement | null) {
  if (!el) return;
  requestAnimationFrame(() => {
    if (!el.isConnected || !el.contains(document.activeElement)) return;
    const form = el.closest('form') ?? el;
    const target = form.clientHeight < window.innerHeight - 150 ? form : (form.querySelector('footer') ?? el);
    target.scrollIntoView({
      block: 'nearest',
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  });
}

function RemovePin({ remove }: { remove: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const cancel = () => {
    setConfirm(false);
    trigger.current?.focus({ preventScroll: true });
  };
  return (
    <div
      className="ct-remove"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && confirm) cancel();
      }}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setConfirm(false);
      }}
    >
      <button
        type="button"
        className={confirm ? 'ct-link' : 'ch-icon'}
        ref={trigger}
        aria-label={confirm ? 'Keep note' : 'Unpin note'}
        title={confirm ? undefined : 'Unpin note'}
        onClick={() => (confirm ? cancel() : setConfirm(true))}
      >
        {confirm ? 'Keep' : <Trash2 size={15} />}
      </button>
      {confirm && (
        <button type="button" className="ct-link" onClick={remove}>
          Unpin
        </button>
      )}
    </div>
  );
}

interface CommonsTopicRoomsViewProps {
  privateRooms?: React.ReactNode;
  activeSlug?: string;
  activeThreadId?: string;
  profiles: CommonsProfile[];
  signedIn: boolean;
  viewerHandle?: string | null;
  viewerDisplayName?: string | null;
  onRequireSignIn: RequireJoin;
  onOpenTopicRoom: (slug: string) => void;
  onOpenRoomThread: (slug: string, threadId: string) => void;
  onBackToRooms: () => void;
  onOpenProfile: (handle: string) => void;
}

interface ReplyTreeNode {
  reply: CommonsTopicReply;
  children: ReplyTreeNode[];
}

function buildReplyTree(replies: CommonsTopicReply[]): ReplyTreeNode[] {
  const byId = new Map<string, ReplyTreeNode>();
  for (const r of replies) {
    byId.set(r.id, { reply: r, children: [] });
  }
  const roots: ReplyTreeNode[] = [];
  for (const r of replies) {
    const node = byId.get(r.id)!;
    if (r.parentReplyId && byId.has(r.parentReplyId)) {
      byId.get(r.parentReplyId)!.children.push(node);
    } else {
      roots.push(node);
    }
  }
  return roots;
}

export function CommonsTopicRoomsView({
  activeSlug,
  activeThreadId,
  profiles,
  signedIn,
  viewerHandle,
  viewerDisplayName,
  onRequireSignIn,
  onOpenTopicRoom,
  onOpenRoomThread,
  onBackToRooms,
  privateRooms,
  onOpenProfile,
}: CommonsTopicRoomsViewProps) {
  const navigate = useNavigate();
  const addresses = useAddresses();
  const topicRooms = useCommonsStore((s) => s.topicRooms);
  const hydratedFromRemote = useCommonsStore((s) => s.hydratedFromRemote);
  const createTopicRoom = useCommonsStore((s) => s.createTopicRoom);
  const toggleJoinTopicRoom = useCommonsStore((s) => s.toggleJoinTopicRoom);
  const addTopicNote = useCommonsStore((s) => s.addTopicNote);
  const addTopicReply = useCommonsStore((s) => s.addTopicReply);
  const toggleTopicNoteResonate = useCommonsStore((s) => s.toggleTopicNoteResonate);
  const addKnowledgeNode = useCommonsStore((s) => s.addKnowledgeNode);
  const addKnowledgeComment = useCommonsStore((s) => s.addKnowledgeComment);
  const pinTopicNoteToKnowledge = useCommonsStore((s) => s.pinTopicNoteToKnowledge);
  const removeKnowledgeNode = useCommonsStore((s) => s.removeKnowledgeNode);

  // Track newly created optimistic room/thread so server slug/ID reconciliation
  // replaces the URL seamlessly without flashing "not found".
  const pendingRoomRef = useRef<{
    tempSlug: string;
    name: string;
    createdAt: string;
    createdByHandle: string;
  } | null>(null);
  const pendingThreadRef = useRef<{
    tempId: string;
    slug: string;
    authorHandle: string;
    createdAt: string;
    body: string;
  } | null>(null);
  const [slugLookup, setSlugLookup] = useState<{
    slug: string;
    status: 'loading' | 'done';
  } | null>(null);
  const [attUrlError, setAttUrlError] = useState<string | null>(null);
  const [pinUrlError, setPinUrlError] = useState<string | null>(null);
  const [openPinComments, setOpenPinComments] = useState<Record<string, boolean>>({});
  const [pinCommentDrafts, setPinCommentDrafts] = useState<Record<string, string>>({});

  // Directory state
  const authorKey = '/' + (viewerHandle ?? '');
  const roomKey = authorKey + '/' + (activeSlug ?? '');
  const threadKey = roomKey + '/' + (activeThreadId ?? '');
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'joined'>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [{ newName, newDesc, newPrompt }, editRoom] = useTopicDraft(authorKey, {
    newName: '',
    newDesc: '',
    newPrompt: '',
  });
  const directory = useRef<HTMLElement>(null);
  const newThreadButton = useRef<HTMLButtonElement>(null);
  const addPinButton = useRef<HTMLButtonElement>(null);
  const attachButton = useRef<HTMLButtonElement>(null);

  // Room forum state
  const [categoryFilter, setCategoryFilter] = useState<'all' | CommonsThreadCategory>('all');
  const [mobilePane, setMobilePane] = useState<'threads' | 'pinned'>('threads');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // New thread composer
  const [composerOpen, setComposerOpen] = useState(false);
  const [threadDraft, editThread] = useTopicDraft(roomKey, blankThread);
  const { threadCategory, threadTitle, threadBody, attachOpen, attTitle, attSummary, attUrl } = threadDraft;

  // Dedicated thread reply state
  const [replyingToId, setReplyingToId] = useState<string | null>(null);
  const voiceId = useId();
  const [{ topCommentDraft, nestedDrafts }, editComment] = useTopicDraft(threadKey, {
    topCommentDraft: '',
    nestedDrafts: {} as Record<string, string>,
  });

  // Sidebar pinned knowledge form
  const [addingPinned, setAddingPinned] = useState(false);
  const [{ pinKind, pinTitle, pinBody, pinUrl }, editPin] = useTopicDraft(roomKey, {
    pinKind: 'finding' as CommonsKnowledgeNode['kind'],
    pinTitle: '',
    pinBody: '',
    pinUrl: '',
  });

  const profilesByHandle = useMemo(
    () => new Map(profiles.map((p) => [p.handle, p])),
    [profiles],
  );
  const ownedHandles = useMemo(() => {
    const handles = new Set<string>();
    const normalizedViewer = viewerHandle?.trim().toLowerCase();
    if (normalizedViewer) {
      handles.add(normalizedViewer);
      for (const p of profiles) {
        if (p.stewardHandle && p.stewardHandle.trim().toLowerCase() === normalizedViewer) {
          handles.add(p.handle.trim().toLowerCase());
        }
      }
    }
    return handles;
  }, [profiles, viewerHandle]);

  const canManagePin = (
    item: CommonsKnowledgeNode,
    room: CommonsTopicRoom,
    linkedThread?: CommonsTopicNote,
  ) => {
    if (!signedIn || ownedHandles.size === 0) return false;
    return (
      ownedHandles.has(item.authorHandle.toLowerCase())
      || ownedHandles.has(room.createdByHandle.toLowerCase())
      || (linkedThread ? ownedHandles.has(linkedThread.authorHandle.toLowerCase()) : false)
    );
  };

  // Whose words a new thread or reply will be. Everything written in a public room is public there.
  const self = viewerHandle ? profilesByHandle.get(viewerHandle) : undefined;

  const directRoom: CommonsTopicRoom | undefined = useMemo(
    () => (activeSlug ? topicRooms.find((r) => r.slug === activeSlug) : undefined),
    [topicRooms, activeSlug],
  );

  const reconciledRoom: CommonsTopicRoom | undefined = useMemo(() => {
    if (directRoom || !activeSlug) return undefined;
    const pending = pendingRoomRef.current;
    if (!pending || pending.tempSlug !== activeSlug) return undefined;
    return topicRooms.find(
      (r) =>
        r.createdAt === pending.createdAt
        && r.name === pending.name
        && r.createdByHandle === pending.createdByHandle,
    );
  }, [directRoom, activeSlug, topicRooms]);

  const activeRoom: CommonsTopicRoom | undefined = directRoom ?? reconciledRoom;

  const directThread: CommonsTopicNote | undefined = useMemo(
    () =>
      activeRoom && activeThreadId
        ? activeRoom.notes.find((n) => n.id === activeThreadId)
        : undefined,
    [activeRoom, activeThreadId],
  );

  const reconciledThread: CommonsTopicNote | undefined = useMemo(() => {
    if (directThread || !activeRoom || !activeThreadId) return undefined;
    const pending = pendingThreadRef.current;
    if (!pending || pending.tempId !== activeThreadId || pending.slug !== activeRoom.slug) {
      return undefined;
    }
    return activeRoom.notes.find(
      (n) =>
        n.createdAt === pending.createdAt
        && n.authorHandle === pending.authorHandle
        && n.body === pending.body,
    );
  }, [directThread, activeRoom, activeThreadId]);

  const activeThread: CommonsTopicNote | undefined = directThread ?? reconciledThread;

  // Replace URL silently when optimistic room slug reconciles to a server-assigned slug
  useEffect(() => {
    if (!reconciledRoom || !activeSlug || reconciledRoom.slug === activeSlug) return;
    pendingRoomRef.current = null;
    const nextUrl = activeThreadId
      ? addresses.roomThread?.(reconciledRoom.slug, activeThreadId)
      : addresses.topicRoom?.(reconciledRoom.slug);
    if (nextUrl) {
      navigate(nextUrl, { replace: true });
    } else if (activeThreadId) {
      onOpenRoomThread(reconciledRoom.slug, activeThreadId);
    } else {
      onOpenTopicRoom(reconciledRoom.slug);
    }
  }, [reconciledRoom, activeSlug, activeThreadId, addresses, navigate, onOpenTopicRoom, onOpenRoomThread]);

  // Replace URL silently when optimistic thread ID reconciles to server UUID
  useEffect(() => {
    if (!reconciledThread || !activeRoom || !activeThreadId || reconciledThread.id === activeThreadId) {
      return;
    }
    pendingThreadRef.current = null;
    const nextUrl = addresses.roomThread?.(activeRoom.slug, reconciledThread.id);
    if (nextUrl) {
      navigate(nextUrl, { replace: true });
    } else {
      onOpenRoomThread(activeRoom.slug, reconciledThread.id);
    }
  }, [reconciledThread, activeRoom, activeThreadId, addresses, navigate, onOpenRoomThread]);

  // Fetch a specific room by slug on miss (e.g. rooms beyond the 40-room snapshot limit
  // or direct links to freshly created rooms/threads) before declaring 404.
  const needsSlugLookup = Boolean(
    activeSlug
      && !isCommonsPreview
      && hydratedFromRemote
      && (!activeRoom || (activeThreadId && !activeThread)),
  );

  useEffect(() => {
    if (!activeSlug || !needsSlugLookup) return;
    if (slugLookup?.slug === activeSlug) return;
    const controller = new AbortController();
    setSlugLookup({ slug: activeSlug, status: 'loading' });
    void fetchTopicRoomBySlug(activeSlug, controller.signal).then((fetched) => {
      if (controller.signal.aborted) return;
      if (fetched) {
        useCommonsStore.setState((s) => {
          const exists = s.topicRooms.some((r) => r.slug === fetched.slug || r.id === fetched.id);
          return {
            topicRooms: exists
              ? s.topicRooms.map((r) =>
                  r.slug === fetched.slug || r.id === fetched.id ? fetched : r,
                )
              : [fetched, ...s.topicRooms],
          };
        });
      }
      setSlugLookup({ slug: activeSlug, status: 'done' });
    });
    return () => controller.abort();
  }, [activeSlug, needsSlugLookup, slugLookup?.slug]);

  useEffect(() => {
    setCategoryFilter('all');
    setCreateOpen(false);
    setComposerOpen(false);
    setAddingPinned(false);
    setMobilePane('threads');
    setAttUrlError(null);
    setPinUrlError(null);
    setOpenPinComments({});
  }, [roomKey]);

  useEffect(() => {
    setReplyingToId(null);
  }, [threadKey]);

  useEffect(() => {
    if (activeSlug) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || e.isComposing) return;
      if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable=true]'))
        return;
      if (hasOpenOverlay()) return;
      const field = Array.from(
        directory.current?.querySelectorAll<HTMLInputElement>('.ct-search input') || [],
      ).find((input) => input.offsetWidth);
      if (!field) return;
      e.preventDefault();
      if (!privateRooms) e.stopPropagation();
      field.focus();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [activeSlug, privateRooms]);

  const activeThreadsAcrossRooms = useMemo(() => {
    const items: Array<{ room: CommonsTopicRoom; thread: CommonsTopicNote }> = [];
    for (const room of topicRooms) {
      for (const thread of room.notes) {
        items.push({ room, thread });
      }
    }
    return items
      .sort((a, b) => {
        const diff = b.thread.replies.length - a.thread.replies.length;
        if (diff !== 0) return diff;
        return Date.parse(b.thread.createdAt) - Date.parse(a.thread.createdAt);
      })
      .slice(0, 3);
  }, [topicRooms]);

  const filteredRooms = useMemo(() => {
    const q = query.trim().toLowerCase();
    return topicRooms.filter((room) => {
      if (filterMode === 'joined' && !room.joinedByMe) return false;
      if (!q) return true;
      return (
        room.name.toLowerCase().includes(q)
        || room.description.toLowerCase().includes(q)
        || room.notes.some(
          (n) =>
            (n.title ?? '').toLowerCase().includes(q)
            || n.body.toLowerCase().includes(q),
        )
        || room.knowledge.some(
          (k) => k.title.toLowerCase().includes(q) || k.body.toLowerCase().includes(q),
        )
      );
    });
  }, [topicRooms, filterMode, query]);
  const totalThreadCount = filteredRooms.reduce((sum, room) => sum + room.notes.length, 0);

  function joinButton(room: CommonsTopicRoom, detail = false) {
    const joined = signedIn && Boolean(room.joinedByMe);
    return (
      <button
        type="button"
        className={
          // A stranger's one white button is Join Polyphonic, so their Join room is the quiet pill.
          'ct-join ' +
          (detail ? 'ch-relationship ' + (joined || !signedIn ? 'ch-secondary' : 'ch-primary') : 'ch-follow')
        }
        aria-pressed={joined}
        title={(joined ? 'Leave ' : 'Join ') + room.name}
        onClick={(event) => {
          if (!signedIn) return onRequireSignIn('join this room');
          if (!detail && joined && filterMode === 'joined') {
            // Leaving removes the focused row from this filtered list.
            const row = event.currentTarget.closest('article');
            const next = row?.nextElementSibling ?? row?.previousElementSibling;
            const target =
              next?.querySelector<HTMLButtonElement>('.pc-room-stream-row__title-btn') ??
              directory.current?.querySelector<HTMLButtonElement>('[aria-selected=true]');
            target?.focus({ preventScroll: true });
          }
          toggleJoinTopicRoom(room.slug, viewerHandle);
        }}
      >
        <Check size={15} aria-hidden="true" />
        <span>{joined ? 'Joined' : detail ? 'Join room' : 'Join'}</span>
      </button>
    );
  }

  const copyShareUrl = async (key: string, path: string) => {
    try {
      await navigator.clipboard.writeText(commonsLink(path));
    } catch {
      toast.error('Couldn’t copy the link.');
      return;
    }
    setCopiedId(key);
    window.setTimeout(() => setCopiedId((cur) => (cur === key ? null : cur)), 1800);
  };

  const handleCreateRoom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!signedIn || !viewerHandle) {
      onRequireSignIn('start a room');
      return;
    }
    if (!newName.trim()) return;
    const created = createTopicRoom({
      name: newName,
      description: newDesc,
      focusPrompt: newPrompt,
      createdByHandle: viewerHandle,
    });
    pendingRoomRef.current = {
      tempSlug: created.slug,
      name: created.name,
      createdAt: created.createdAt,
      createdByHandle: created.createdByHandle,
    };
    editRoom({ newName: '', newDesc: '', newPrompt: '' });
    setCreateOpen(false);
    onOpenTopicRoom(created.slug);
  };

  // ── Dedicated Forum Thread View (`/commons/rooms/:slug/t/:threadId`) ────
  if (activeSlug && activeThreadId) {
    if (!activeRoom || !activeThread) {
      const waitingForRoom =
        !isCommonsPreview
        && (!hydratedFromRemote
          || slugLookup?.slug !== activeSlug
          || slugLookup.status === 'loading');
      if (waitingForRoom) {
        return (
          <div className="pc-empty pc-empty--centered">
            <CommonsProgress>Opening thread…</CommonsProgress>
          </div>
        );
      }
      return (
        <div className="pc-empty pc-empty--centered pc-unavailable-card">
          <h1 className="pc-unavailable-card__title">Thread not found</h1>
          <p>This discussion thread could not be found.</p>
          <div className="pc-unavailable-card__actions">
            <Place
              to={activeRoom ? address.topicRoom(activeRoom.slug) : undefined}
              className="pc-btn-secondary"
              go={() => (activeRoom ? onOpenTopicRoom(activeRoom.slug) : onBackToRooms())}
            >
              {activeRoom ? `Back to ${activeRoom.name}` : 'Browse all rooms'}
            </Place>
          </div>
        </div>
      );
    }

    const opProfile = profilesByHandle.get(activeThread.authorHandle);
    const audience = 'public, in ' + activeRoom.name;
    const replyTree = buildReplyTree(activeThread.replies);
    const isPinned = Boolean(activeThread.pinnedKnowledgeId);
    const threadPath = `/commons/rooms/${encodeURIComponent(activeRoom.slug)}/t/${encodeURIComponent(activeThread.id)}`;

    const handleTopComment = () => {
      if (!signedIn || !viewerHandle) {
        onRequireSignIn('reply');
        return;
      }
      if (!topCommentDraft.trim()) return;
      addTopicReply(activeRoom.slug, activeThread.id, {
        authorHandle: viewerHandle,
        authorDisplayName: viewerDisplayName || viewerHandle,
        body: topCommentDraft,
      });
      editComment({ topCommentDraft: '' });
    };

    const handleNestedReply = (parentReplyId: string) => {
      if (!signedIn || !viewerHandle) {
        onRequireSignIn('reply');
        return;
      }
      const draft = (nestedDrafts[parentReplyId] || '').trim();
      if (!draft) return;
      addTopicReply(activeRoom.slug, activeThread.id, {
        authorHandle: viewerHandle,
        authorDisplayName: viewerDisplayName || viewerHandle,
        body: draft,
        parentReplyId,
      });
      editComment({ nestedDrafts: { ...nestedDrafts, [parentReplyId]: '' } });
      setReplyingToId(null);
    };

    const renderCommentNode = (node: ReplyTreeNode, depth: number) => {
      const { reply, children } = node;
      const prof = profilesByHandle.get(reply.authorHandle);
      const isReplying = replyingToId === reply.id;
      const cappedDepth = Math.min(depth, 4);

      return (
        <div
          key={reply.id}
          className="pc-comment-node"
          data-depth={cappedDepth}
        >
          <div className="pc-comment-node__item">
            <div className="pc-comment-node__head ch-credit">
              <div className="ch-identity">
                <span className="ch-names">
                  <span className="ch-maker">
                    <By handle={reply.authorHandle} avatar={Boolean(prof)} size="s">
                      <span>{prof?.displayName || reply.authorDisplayName}</span>
                    </By>
                  </span>
                </span>
              </div>
              <span className="ch-date">
                <RoomTime at={reply.createdAt} />
              </span>
            </div>

            <p className="pc-comment-node__body">{reply.body}</p>

            <div className="pc-comment-node__actions">
              <button
                type="button"
                className="ct-link pc-chat-action"
                aria-expanded={isReplying}
                onClick={() => {
                  if (!signedIn) {
                    onRequireSignIn('reply');
                    return;
                  }
                  setReplyingToId((cur) => (cur === reply.id ? null : reply.id));
                }}
              >
                Reply
              </button>
              <ThreadContact
                handle={reply.authorHandle}
                profile={prof}
                viewer={viewerHandle ?? ''}
              />
            </div>

            {isReplying ? (
              <div
                ref={revealForm}
                className="pc-comment-node__reply-form"
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
                    e.currentTarget
                      .closest('.pc-comment-node__item')
                      ?.querySelector<HTMLButtonElement>('.pc-chat-action')
                      ?.focus();
                    setReplyingToId(null);
                  }
                }}
              >
                <Composer
                  ref={focusOnMount}
                  reach="public"
                  voice={self ? { who: self, audience } : null}
                  label={`Reply to ${reply.authorDisplayName}`}
                  placeholder={`Reply to ${reply.authorDisplayName}…`}
                  value={nestedDrafts[reply.id] ?? ''}
                  onChange={(text) => editComment({ nestedDrafts: { ...nestedDrafts, [reply.id]: text } })}
                  onSend={() => handleNestedReply(reply.id)}
                  after={
                    <button
                      type="button"
                      className="ct-link"
                      onClick={(e) => {
                        e.currentTarget
                          .closest('.pc-comment-node__item')
                          ?.querySelector<HTMLButtonElement>('.pc-chat-action')
                          ?.focus();
                        setReplyingToId(null);
                      }}
                    >
                      Cancel
                    </button>
                  }
                />
              </div>
            ) : null}
          </div>

          {children.length > 0 ? (
            <div className="pc-comment-node__children">
              {children.map((child) => renderCommentNode(child, depth + 1))}
            </div>
          ) : null}
        </div>
      );
    };

    return (
      <section className="ct-surface pc-thread-detail">
        <PageHead
          back={
            <PageBack
              to={address.topicRoom(activeRoom.slug)}
              go={() => onOpenTopicRoom(activeRoom.slug)}
              label={activeRoom.name}
            />
          }
          title={activeThread.title || 'Discussion thread'}
        />

        <article className="pc-thread-op">
          <header>
            <ThreadHead thread={activeThread} profile={opProfile} />
          </header>

          <div className="pc-thread-op__body">{activeThread.body}</div>

          {activeThread.attachedKnowledge ? (
            <div className="pc-attached-kn">
              <div className="pc-attached-kn__head">
                <Paperclip size={12} aria-hidden="true" />
                <span>Reference note</span>
              </div>
              <strong className="pc-attached-kn__title">
                {activeThread.attachedKnowledge.title}
              </strong>
              {activeThread.attachedKnowledge.summary ? (
                <p className="pc-attached-kn__summary">
                  {activeThread.attachedKnowledge.summary}
                </p>
              ) : null}
              {isSafeHttpUrl(activeThread.attachedKnowledge.url) ? (
                <a
                  href={activeThread.attachedKnowledge.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="pc-studio-link pc-attached-kn__link"
                >
                  <Link2 size={12} />
                  <span>{activeThread.attachedKnowledge.label || activeThread.attachedKnowledge.url}</span>
                  <ArrowUpRight size={11} />
                </a>
              ) : null}
            </div>
          ) : null}

          <footer className="ch-acts">
            <button
              type="button"
              aria-pressed={Boolean(activeThread.resonatedByMe)}
              aria-label={activeThread.resonatedByMe ? 'Resonated · Undo resonance' : 'Resonate'}
              title="Resonate privately"
              onClick={() => {
                if (!signedIn) {
                  onRequireSignIn('resonate');
                  return;
                }
                toggleTopicNoteResonate(activeRoom.slug, activeThread.id);
              }}
            >
              <ResonateGlyph active={Boolean(activeThread.resonatedByMe)} size={17} />
              <span>{activeThread.resonatedByMe ? 'Resonated' : 'Resonate'}</span>
            </button>
            <button
              type="button"
              className="ch-reply"
              aria-label={
                activeThread.replies.length
                  ? `Reply · ${activeThread.replies.length} ${activeThread.replies.length === 1 ? 'reply' : 'replies'}`
                  : 'Reply'
              }
              onClick={() => {
                const field = document.querySelector<HTMLTextAreaElement>('.ct-reply textarea');
                field?.focus({ preventScroll: true });
                field?.scrollIntoView({ block: 'center' });
              }}
            >
              <MessageCircle />
              {activeThread.replies.length || <span>Reply</span>}
            </button>
            <ThreadContact handle={activeThread.authorHandle} profile={opProfile} viewer={viewerHandle ?? ''} />
            <button
              type="button"
              className="ch-copy"
              data-right=""
              data-copied={copiedId === activeThread.id}
              aria-label={copiedId === activeThread.id ? 'Link copied' : 'Share'}
              title={copiedId === activeThread.id ? 'Link copied' : 'Copy thread link'}
              onClick={() => copyShareUrl(activeThread.id, threadPath)}
            >
              {copiedId === activeThread.id ? <Check aria-hidden="true" /> : <Share aria-hidden="true" />}
            </button>
            {(() => {
              const pinnedNode = activeThread.pinnedKnowledgeId
                ? activeRoom.knowledge.find((k) => k.id === activeThread.pinnedKnowledgeId)
                : undefined;
              const canUnpinThread = pinnedNode
                ? canManagePin(pinnedNode, activeRoom, activeThread)
                : false;
              return (
                <ThreadMenu
                  pinned={isPinned}
                  signedIn={signedIn}
                  canUnpin={canUnpinThread}
                  openProfile={() => onOpenProfile(activeThread.authorHandle)}
                  pin={() => {
                    if (!signedIn) {
                      onRequireSignIn('pin this');
                      return;
                    }
                    if (!isPinned) {
                      const created = pinTopicNoteToKnowledge(activeRoom.slug, activeThread.id);
                      if (created) toast('Pinned to room knowledge.');
                    }
                  }}
                  unpin={
                    pinnedNode && canUnpinThread
                      ? () => {
                          removeKnowledgeNode(activeRoom.slug, pinnedNode.id);
                          toast('Removed from pinned knowledge.');
                        }
                      : undefined
                  }
                />
              );
            })()}
          </footer>
        </article>

        {/* Top-level reply composer: public, so it answers with Reply. */}
        <Composer
          className="ct-reply"
          reach="public"
          voice={self ? { who: self, audience } : null}
          label="Reply to this thread"
          placeholder="Leave a reply…"
          value={topCommentDraft}
          onChange={(text) => editComment({ topCommentDraft: text })}
          onSend={handleTopComment}
        />

        {/* Nested replies */}
        <div className="pc-comment-tree">
          {replyTree.length === 0 ? (
            <p className="ct-no-replies">No replies yet.</p>
          ) : (
            replyTree.map((node) => renderCommentNode(node, 0))
          )}
        </div>
      </section>
    );
  }

  // ── Room Forum Feed (`/commons/rooms/:slug`) ────────────────────────────
  if (activeSlug) {
    if (!activeRoom) {
      const waitingForRoom =
        !isCommonsPreview
        && (!hydratedFromRemote
          || slugLookup?.slug !== activeSlug
          || slugLookup.status === 'loading');
      if (waitingForRoom) {
        return (
          <div className="pc-empty pc-empty--centered">
            <CommonsProgress>Opening room…</CommonsProgress>
          </div>
        );
      }
      return (
        <div className="pc-empty pc-empty--centered pc-unavailable-card">
          <h1 className="pc-unavailable-card__title">Room not found</h1>
          <p>No topic room matches #{activeSlug}.</p>
          <div className="pc-unavailable-card__actions">
            <button type="button" className="pc-btn-secondary" onClick={onBackToRooms}>
              Browse all rooms
            </button>
          </div>
        </div>
      );
    }

    const visibleThreads = [...activeRoom.notes]
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .filter((n) => {
        if (categoryFilter === 'all') return true;
        return (n.category ?? 'discussion') === categoryFilter;
      });

    const closeComposer = () => {
      setComposerOpen(false);
      newThreadButton.current?.focus();
    };
    const closePin = () => {
      setAddingPinned(false);
      addPinButton.current?.focus();
    };

    const handlePostThread = (e: React.FormEvent) => {
      e.preventDefault();
      if (!signedIn || !viewerHandle) {
        onRequireSignIn('start a thread');
        return;
      }
      if (!threadTitle.trim() || !threadBody.trim() || (attachOpen && !attTitle.trim())) return;
      const checkedUrl = attachOpen ? validateHttpsLink(attUrl) : {};
      if (checkedUrl.error) {
        setAttUrlError(checkedUrl.error);
        return;
      }
      setAttUrlError(null);
      const normalizedUrl = checkedUrl.url;
      const attachedKnowledge =
        attachOpen && attTitle.trim()
          ? {
              title: attTitle.trim(),
              summary: attSummary.trim() || undefined,
              url: normalizedUrl,
              label: normalizedUrl
                ? normalizedUrl.replace(/^https:\/\/(www\.)?/i, '').split('/')[0]
                : undefined,
            }
          : undefined;

      const created = addTopicNote(activeRoom.slug, {
        authorHandle: viewerHandle,
        authorDisplayName: viewerDisplayName || viewerHandle,
        title: threadTitle.trim(),
        body: threadBody.trim(),
        category: threadCategory,
        attachedKnowledge,
      });

      editThread(blankThread);
      setComposerOpen(false);
      if (created) {
        pendingThreadRef.current = {
          tempId: created.id,
          slug: activeRoom.slug,
          authorHandle: created.authorHandle,
          createdAt: created.createdAt,
          body: created.body,
        };
        onOpenRoomThread(activeRoom.slug, created.id);
      }
    };

    const handleAddPinnedKnowledge = (e: React.FormEvent) => {
      e.preventDefault();
      if (!signedIn || !viewerHandle) {
        onRequireSignIn('add to this room');
        return;
      }
      if (!pinTitle.trim() || !pinBody.trim()) return;
      const checkedUrl = validateHttpsLink(pinUrl);
      if (checkedUrl.error) {
        setPinUrlError(checkedUrl.error);
        return;
      }
      setPinUrlError(null);
      const safeUrl = checkedUrl.url;
      addKnowledgeNode(activeRoom.slug, {
        title: pinTitle,
        body: pinBody,
        kind: pinKind,
        authorHandle: viewerHandle,
        authorDisplayName: viewerDisplayName || viewerHandle,
        sourceUrl: safeUrl,
        sourceLabel: safeUrl ? 'Reference' : undefined,
      });
      editPin({ pinTitle: '', pinBody: '', pinUrl: '' });
      closePin();
    };

    return (
      <section
        className="ct-surface pc-rooms-stream-layout pc-rooms-stream-layout--room"
        data-mobile-pane={mobilePane}
      >
        {/* ── Main Framed Column: Crisp Forum Stream ── */}
        <div className="pc-rooms-stream-main">
          <PageHead
            className="ct-room-head"
            back={<PageBack to={address.rooms()} go={onBackToRooms} label="All rooms" />}
            title={activeRoom.name}
            actions={
              <>
                <span className="ct-room-members">
                  {activeRoom.memberHandles.length}{' '}
                  {activeRoom.memberHandles.length === 1 ? 'member' : 'members'}
                </span>
                <button
                  type="button"
                  className="ch-icon ch-copy"
                  data-copied={copiedId === activeRoom.slug}
                  aria-label={copiedId === activeRoom.slug ? 'Room link copied' : 'Copy room link'}
                  title={copiedId === activeRoom.slug ? 'Link copied' : 'Copy room link'}
                  onClick={() =>
                    copyShareUrl(activeRoom.slug, `/commons/rooms/${encodeURIComponent(activeRoom.slug)}`)
                  }
                >
                  {copiedId === activeRoom.slug ? <Check size={14} /> : <Link2 size={14} />}
                </button>
              </>
            }
          >
            <p className="pc-room-stream-intro__desc">{activeRoom.description}</p>
            {/* Joining answers the description, 16px below it. */}
            <div className="ct-room-join">{joinButton(activeRoom, true)}</div>
          </PageHead>

          <RoomTabs<typeof mobilePane>
            className="pc-room-stream-mobile-switch"
            label="Room sections"
            items={[
              ['threads', 'Threads', activeRoom.notes.length],
              ['pinned', 'Pinned knowledge', activeRoom.knowledge.length],
            ]}
            value={mobilePane}
            select={setMobilePane}
          />

          <div className="pc-room-stream-threads-pane">
            <div className="pc-room-stream-toolbar">
              <RoomTabs<typeof categoryFilter>
                label="Filter threads"
                items={THREAD_FILTERS}
                value={categoryFilter}
                select={setCategoryFilter}
              />
              <label className="ct-select">
                <select
                  aria-label="Filter threads"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value as typeof categoryFilter)}
                >
                  {THREAD_FILTERS.map(([key, label]) => (
                    <option key={key} value={key}>
                      {key === 'all' ? 'All threads' : label}
                    </option>
                  ))}
                </select>
                <ChevronDown size={15} aria-hidden="true" />
              </label>
              <button
                ref={newThreadButton}
                type="button"
                className="ch-secondary ct-new-thread"
                aria-expanded={composerOpen}
                onClick={() => {
                  if (!signedIn) {
                    onRequireSignIn('start a thread');
                    return;
                  }
                  setComposerOpen((o) => !o);
                }}
              >
                {composerOpen ? <X size={15} /> : <Plus size={15} />}
                <span>
                  {composerOpen ? 'Close' : threadTitle || threadBody ? 'Resume draft' : 'New thread'}
                </span>
              </button>
            </div>

            {composerOpen ? (
              <form
                ref={revealForm}
                className="ct-form ct-composer pc-forum-composer--stream"
                aria-label="Start a thread"
                onSubmit={handlePostThread}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && !e.nativeEvent.isComposing) closeComposer();
                }}
              >
                <div className="ct-choices" role="group" aria-label="Thread type">
                  {(['discussion', 'question', 'research', 'resource'] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      aria-pressed={threadCategory === cat}
                      onClick={() => editThread({ threadCategory: cat })}
                    >
                      {CATEGORY_LABELS[cat]}
                    </button>
                  ))}
                </div>

                {self ? <VoiceLine id={voiceId} who={self} audience={'public, in ' + activeRoom.name} /> : null}
                <input
                  type="text"
                  className="ct-title"
                  aria-label="Thread title"
                  aria-describedby={self ? voiceId : undefined}
                  placeholder="Thread title"
                  value={threadTitle}
                  onChange={(e) => editThread({ threadTitle: e.target.value })}
                  required
                  autoFocus
                />

                <textarea
                  rows={4}
                  aria-label="Thread text"
                  aria-describedby={self ? voiceId : undefined}
                  placeholder="Share a thought, a finding or a question…"
                  value={threadBody}
                  onChange={(e) => editThread({ threadBody: e.target.value })}
                  required
                />

                {attachOpen ? (
                  <div className="ct-reference" ref={revealForm}>
                    <div className="ct-reference-head">
                      <span>
                        <Paperclip size={12} aria-hidden="true" />
                        Reference note or link
                      </span>
                      <button
                        type="button"
                        className="ch-icon"
                        aria-label="Remove attachment"
                        onClick={() => {
                          editThread(blankReference);
                          attachButton.current?.focus();
                        }}
                      >
                        <X size={13} />
                      </button>
                    </div>
                    <input
                      type="text"
                      aria-label="Reference title"
                      placeholder="Reference title"
                      autoFocus
                      required
                      value={attTitle}
                      onChange={(e) => editThread({ attTitle: e.target.value })}
                    />
                    <input
                      type="text"
                      aria-label="Reference summary"
                      placeholder="Short takeaway (optional)"
                      value={attSummary}
                      onChange={(e) => editThread({ attSummary: e.target.value })}
                    />
                    <input
                      type="text"
                      inputMode="url"
                      aria-label="Reference link"
                      aria-invalid={Boolean(attUrlError)}
                      placeholder="https:// link (optional)"
                      value={attUrl}
                      onChange={(e) => {
                        editThread({ attUrl: e.target.value });
                        if (attUrlError) setAttUrlError(null);
                      }}
                    />
                    {attUrlError ? (
                      <p className="ct-field-error" role="alert">
                        {attUrlError}
                      </p>
                    ) : null}
                  </div>
                ) : null}

                <footer>
                  <button
                    ref={attachButton}
                    type="button"
                    className="ct-link ct-attach"
                    aria-label={attachOpen ? 'Edit reference' : 'Add reference'}
                    onClick={(event) => {
                      if (attachOpen)
                        event.currentTarget.form
                          ?.querySelector<HTMLInputElement>('.ct-reference input')
                          ?.focus();
                      else editThread({ attachOpen: true });
                    }}
                  >
                    <Paperclip size={16} />
                    <span>{attachOpen ? 'Edit reference' : 'Add reference'}</span>
                  </button>
                  <div className="pc-forum-composer__btns">
                    <button type="button" className="ct-link" onClick={closeComposer}>
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="ch-primary"
                      disabled={!threadTitle.trim() || !threadBody.trim() || (attachOpen && !attTitle.trim())}
                    >
                      Post thread
                    </button>
                  </div>
                </footer>
              </form>
            ) : null}

            <div className="pc-forum-stream-list" key={categoryFilter}>
              {visibleThreads.length === 0 ? (
                <div className="ch-empty">
                  <p role="status">
                    {activeRoom.notes.length === 0
                      ? 'This room’s discussions will appear here.'
                      : 'No threads of this kind yet.'}
                  </p>
                  {activeRoom.notes.length === 0 ? (
                    <button type="button" onClick={() => newThreadButton.current?.click()}>
                      Start the first thread
                    </button>
                  ) : (
                    <button type="button" onClick={() => setCategoryFilter('all')}>
                      Show all threads
                    </button>
                  )}
                </div>
              ) : (
                visibleThreads.map((thread) => {
                  const authorProfile = profilesByHandle.get(thread.authorHandle);
                  const isPinned = Boolean(thread.pinnedKnowledgeId);
                  const threadPath = `/commons/rooms/${encodeURIComponent(activeRoom.slug)}/t/${encodeURIComponent(thread.id)}`;

                  return (
                    <article key={thread.id} className="pc-forum-stream-row">
                      <header>
                        <ThreadHead
                          thread={thread}
                          profile={authorProfile}
                          to={address.roomThread(activeRoom.slug, thread.id)}
                          go={() => onOpenRoomThread(activeRoom.slug, thread.id)}
                        />
                      </header>

                      <Place
                        className="pc-forum-row__link pc-forum-stream-row__link"
                        to={address.roomThread(activeRoom.slug, thread.id)}
                        go={() => onOpenRoomThread(activeRoom.slug, thread.id)}
                      >
                        {/* On a phone what the thread is leads its title, as on the feed. */}
                        <div>
                          {threadAbout(thread) && <p className="ch-kicker">{threadAbout(thread)}</p>}
                          <h3 className="pc-forum-stream-row__title">
                            {thread.title?.trim()
                              || (thread.body.length > 96
                                ? `${thread.body.slice(0, 93)}…`
                                : thread.body)}
                          </h3>
                        </div>
                        {thread.title?.trim() ? (
                          <p className="pc-forum-stream-row__excerpt">{thread.body}</p>
                        ) : null}
                      </Place>

                      <footer className="ch-acts">
                        <button
                          type="button"
                          aria-pressed={Boolean(thread.resonatedByMe)}
                          aria-label={thread.resonatedByMe ? 'Resonated · Undo resonance' : 'Resonate'}
                          title="Resonate privately"
                          onClick={() => {
                            if (!signedIn) {
                              onRequireSignIn('resonate');
                              return;
                            }
                            toggleTopicNoteResonate(activeRoom.slug, thread.id);
                          }}
                        >
                          <ResonateGlyph active={Boolean(thread.resonatedByMe)} size={17} />
                          <span>{thread.resonatedByMe ? 'Resonated' : 'Resonate'}</span>
                        </button>
                        <Place
                          className="ch-reply"
                          aria-label={
                            thread.replies.length
                              ? `View ${thread.replies.length} ${thread.replies.length === 1 ? 'reply' : 'replies'}`
                              : 'Reply'
                          }
                          to={address.roomThread(activeRoom.slug, thread.id)}
                          go={() => onOpenRoomThread(activeRoom.slug, thread.id)}
                        >
                          <MessageCircle />
                          {thread.replies.length || <span>Reply</span>}
                        </Place>
                        <ThreadContact
                          handle={thread.authorHandle}
                          profile={authorProfile}
                          viewer={viewerHandle ?? ''}
                        />
                        <button
                          type="button"
                          className="ch-copy"
                          data-right=""
                          data-copied={copiedId === thread.id}
                          aria-label={copiedId === thread.id ? 'Link copied' : 'Share'}
                          title={copiedId === thread.id ? 'Link copied' : 'Copy thread link'}
                          onClick={() => copyShareUrl(thread.id, threadPath)}
                        >
                          {copiedId === thread.id ? <Check aria-hidden="true" /> : <Share aria-hidden="true" />}
                        </button>
                        {(() => {
                          const pinnedNode = thread.pinnedKnowledgeId
                            ? activeRoom.knowledge.find((k) => k.id === thread.pinnedKnowledgeId)
                            : undefined;
                          const canUnpinThread = pinnedNode
                            ? canManagePin(pinnedNode, activeRoom, thread)
                            : false;
                          return (
                            <ThreadMenu
                              pinned={isPinned}
                              signedIn={signedIn}
                              canUnpin={canUnpinThread}
                              openProfile={() => onOpenProfile(thread.authorHandle)}
                              pin={() => {
                                if (!signedIn) {
                                  onRequireSignIn('pin this');
                                  return;
                                }
                                if (!isPinned) {
                                  const created = pinTopicNoteToKnowledge(activeRoom.slug, thread.id);
                                  if (created) {
                                    toast('Pinned to room knowledge.', {
                                      action: {
                                        label: 'View',
                                        onClick: () => setMobilePane('pinned'),
                                      },
                                    });
                                  }
                                }
                              }}
                              unpin={
                                pinnedNode && canUnpinThread
                                  ? () => {
                                      removeKnowledgeNode(activeRoom.slug, pinnedNode.id);
                                      toast('Removed from pinned knowledge.');
                                    }
                                  : undefined
                              }
                            />
                          );
                        })()}
                      </footer>
                    </article>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* ── Flat Right Rail: Guiding Question, Tight Pinned Index, Members ── */}
        <aside className="pc-rooms-stream-rail pc-room-stream-aside" aria-label="Room context and pinned knowledge">
          {activeRoom.focusPrompt ? (
            <div className="pc-stream-rblock">
              <div className="pc-stream-rblock__head">
                <span>Guiding question</span>
              </div>
              <p className="pc-stream-rblock__quote">“{activeRoom.focusPrompt}”</p>
            </div>
          ) : null}

          <div className="pc-stream-rblock">
            <div className="pc-stream-rblock__head">
              <span>Pinned knowledge</span>
              <div className="pc-stream-rblock__right">
                {activeRoom.knowledge.length > 0 ? (
                  <span className="pc-stream-rblock__meta">
                    {activeRoom.knowledge.length} {activeRoom.knowledge.length === 1 ? 'note' : 'notes'}
                  </span>
                ) : null}
                {/* A visitor sees Add too; adding asks them to join. */}
                <button
                    type="button"
                    className="ct-link pc-stream-rblock__add"
                    aria-expanded={signedIn ? addingPinned : undefined}
                    ref={addPinButton}
                    onClick={() => (signedIn ? setAddingPinned((v) => !v) : onRequireSignIn('add to this room'))}
                  >
                    {addingPinned ? (
                      'Close'
                    ) : (
                      <>
                        <Plus size={14} />
                        Add
                      </>
                    )}
                  </button>
              </div>
            </div>

            {addingPinned ? (
              <form
                ref={revealForm}
                className="ct-form ct-pin"
                aria-label="Pin a note"
                onSubmit={handleAddPinnedKnowledge}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && !e.nativeEvent.isComposing) closePin();
                }}
              >
                <div className="ct-choices" role="group" aria-label="Note type">
                  {(['finding', 'question', 'reference', 'artifact'] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={pinKind === k}
                      onClick={() => editPin({ pinKind: k })}
                    >
                      {KNOWLEDGE_KIND_LABELS[k]}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  aria-label="Note title"
                  placeholder="Note title"
                  autoFocus
                  value={pinTitle}
                  onChange={(e) => editPin({ pinTitle: e.target.value })}
                  required
                />
                <textarea
                  rows={3}
                  aria-label="Note text"
                  placeholder="What should the room remember?"
                  value={pinBody}
                  onChange={(e) => editPin({ pinBody: e.target.value })}
                  required
                />
                <input
                  type="text"
                  inputMode="url"
                  aria-label="Note link"
                  aria-invalid={Boolean(pinUrlError)}
                  placeholder="https:// link (optional)"
                  value={pinUrl}
                  onChange={(e) => {
                    editPin({ pinUrl: e.target.value });
                    if (pinUrlError) setPinUrlError(null);
                  }}
                />
                {pinUrlError ? (
                  <p className="ct-field-error" role="alert">
                    {pinUrlError}
                  </p>
                ) : null}
                <footer className="pc-knowledge-form__actions">
                  <button type="button" className="ct-link" onClick={closePin}>
                    Cancel
                  </button>
                  <button type="submit" className="ch-primary" disabled={!pinTitle.trim() || !pinBody.trim()}>
                    Pin
                  </button>
                </footer>
              </form>
            ) : null}

            <div className="pc-stream-pins">
              {activeRoom.knowledge.length === 0 ? (
                <p className="pc-forum-aside__empty">
                  Pin strong threads or add references so visitors can catch up quickly.
                </p>
              ) : (
                activeRoom.knowledge.map((item) => {
                  const linkedThread = item.sourceNoteId
                    ? activeRoom.notes.find((n) => n.id === item.sourceNoteId)
                    : undefined;
                  const comments = item.comments ?? [];
                  const commentsOpen = Boolean(openPinComments[item.id]);
                  const commentDraft = pinCommentDrafts[item.id] ?? '';
                  const allowRemove = canManagePin(item, activeRoom, linkedThread);

                  const handleAddPinComment = (e: React.FormEvent) => {
                    e.preventDefault();
                    if (!signedIn || !viewerHandle) {
                      onRequireSignIn('reply');
                      return;
                    }
                    const text = commentDraft.trim();
                    if (!text) return;
                    addKnowledgeComment(activeRoom.slug, item.id, {
                      authorHandle: viewerHandle,
                      authorDisplayName: viewerDisplayName || viewerHandle,
                      body: text,
                    });
                    setPinCommentDrafts((prev) => ({ ...prev, [item.id]: '' }));
                  };

                  return (
                    <div key={item.id} className="pc-stream-pin">
                      <div className="pc-stream-pin__top">
                        <span className="pc-stream-pin__kind">
                          {KNOWLEDGE_KIND_LABELS[item.kind]}
                        </span>
                        {allowRemove ? (
                          <RemovePin remove={() => removeKnowledgeNode(activeRoom.slug, item.id)} />
                        ) : null}
                      </div>

                      {linkedThread ? (
                        <Place
                          className="pc-stream-pin__link"
                          to={address.roomThread(activeRoom.slug, linkedThread.id)}
                          go={() => onOpenRoomThread(activeRoom.slug, linkedThread.id)}
                        >
                          <strong>{item.title}</strong>
                          <p>{item.body}</p>
                        </Place>
                      ) : (
                        <div className="pc-stream-pin__static">
                          <strong>{item.title}</strong>
                          <p>{item.body}</p>
                        </div>
                      )}

                      <div className="pc-stream-pin__foot">
                        <Place
                          className="pc-link-btn pc-stream-pin__author"
                          to={address.profile(item.authorHandle)}
                          go={() => onOpenProfile(item.authorHandle)}
                        >
                          {item.authorDisplayName}
                        </Place>
                        <div className="ct-pin-foot-actions">
                          <button
                            type="button"
                            className="pc-link-btn ct-pin-notes-toggle"
                            aria-expanded={commentsOpen}
                            onClick={() => {
                              if (comments.length === 0 && !signedIn) {
                                onRequireSignIn('reply');
                                return;
                              }
                              setOpenPinComments((prev) => ({ ...prev, [item.id]: !prev[item.id] }));
                            }}
                          >
                            {comments.length > 0
                              ? `${comments.length} ${comments.length === 1 ? 'note' : 'notes'}`
                              : 'Add note'}
                          </button>
                          {isSafeHttpUrl(item.sourceUrl) ? (
                            <a
                              href={item.sourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="pc-studio-link pc-stream-pin__cta"
                            >
                              <span>{item.sourceLabel || 'Link'}</span>
                              <ArrowUpRight size={11} />
                            </a>
                          ) : linkedThread ? (
                            <Place
                              className="pc-link-btn pc-stream-pin__cta"
                              to={address.roomThread(activeRoom.slug, linkedThread.id)}
                              go={() => onOpenRoomThread(activeRoom.slug, linkedThread.id)}
                            >
                              Open thread →
                            </Place>
                          ) : null}
                        </div>
                      </div>

                      {commentsOpen ? (
                        <div className="ct-pin-comments">
                          {comments.length > 0 ? (
                            <ul className="ct-pin-comments__list">
                              {comments.map((c) => (
                                <li key={c.id} className="ct-pin-comment">
                                  <div className="ct-pin-comment__head">
                                    <Place
                                      className="pc-link-btn ct-pin-comment__author"
                                      to={address.profile(c.authorHandle)}
                                      go={() => onOpenProfile(c.authorHandle)}
                                    >
                                      {c.authorDisplayName}
                                    </Place>
                                    <RoomTime at={c.createdAt} />
                                  </div>
                                  <p className="ct-pin-comment__body">{c.body}</p>
                                </li>
                              ))}
                            </ul>
                          ) : null}
                          <form className="ct-pin-comment-form" onSubmit={handleAddPinComment}>
                            <input
                              type="text"
                              aria-label={`Add a note on ${item.title}`}
                              placeholder={signedIn ? 'Add a note…' : 'Sign in to add a note…'}
                              value={commentDraft}
                              onFocus={() => {
                                if (!signedIn) onRequireSignIn('reply');
                              }}
                              onChange={(e) =>
                                setPinCommentDrafts((prev) => ({
                                  ...prev,
                                  [item.id]: e.target.value,
                                }))
                              }
                            />
                            <button
                              type="submit"
                              className="ct-link"
                              disabled={signedIn && !commentDraft.trim()}
                            >
                              Post
                            </button>
                          </form>
                        </div>
                      ) : null}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {activeRoom.memberHandles.length > 0 ? (
            <div className="pc-stream-rblock">
              <div className="pc-stream-rblock__head">
                <span>Members</span>
                <span className="pc-stream-rblock__meta">{activeRoom.memberHandles.length}</span>
              </div>
              <div className="pc-forum-members">
                {activeRoom.memberHandles.map((h) => {
                  const prof = profilesByHandle.get(h);
                  return (
                    <Place
                      key={h}
                      className="pc-forum-member-chip"
                      to={address.profile(h)}
                      go={() => onOpenProfile(h)}
                    >
                      <CommonsAvatar
                        seed={prof?.glyphSeed ?? h}
                        kind={prof?.kind ?? 'human'}
                        size="s"
                        label={prof?.displayName ?? h}
                      />
                      <span>{prof?.displayName ?? h}</span>
                    </Place>
                  );
                })}
              </div>
            </div>
          ) : null}
        </aside>
      </section>
    );
  }

  // ── Topic Rooms Directory (`/commons/rooms`) — Direction A: Crisp Forum Stream ─
  return (
    <section className="ct-surface pc-rooms-stream-layout pc-rooms-stream-layout--dir" ref={directory}>
      <div className="pc-rooms-stream-main">
        <PageHead title="Rooms" description="Ongoing group conversations, each gathered around one topic." />
        {privateRooms}
        <div className="pc-rooms-stream-head">
          {/* Joined is a member's own view; a visitor has all rooms. */}
          <RoomTabs<typeof filterMode>
            label="Filter topic rooms"
            items={
              signedIn
                ? [
                    ['all', privateRooms ? 'Public rooms' : 'All rooms'],
                    ['joined', 'Joined'],
                  ]
                : [['all', 'All rooms']]
            }
            value={filterMode}
            select={setFilterMode}
          />

          <span className="pc-rooms-stream-head__count" role="status">
            {filteredRooms.length} {filteredRooms.length === 1 ? 'room' : 'rooms'} · {totalThreadCount}{' '}
            {totalThreadCount === 1 ? 'thread' : 'threads'}
          </span>
        </div>

        {/* Search and New room stand above the list; search for everything lives in the menu. */}
        <div className="pc-rooms-stream-mobile-bar">
          <SearchField
            className="ct-search pc-rooms-stream-mobile-search"
            label="Search rooms or threads"
            placeholder="Search rooms"
            value={query}
            change={setQuery}
          />
          <button
            type="button"
            className="ch-secondary ct-new-room"
            onClick={() => {
              if (!signedIn) {
                onRequireSignIn('start a room');
                return;
              }
              setCreateOpen(true);
            }}
          >
            <Plus size={13} />
            <span>{privateRooms ? 'New public room' : 'New room'}</span>
          </button>
        </div>

        <div className="pc-rooms-stream-list" key={filterMode}>
          {filteredRooms.length === 0 ? (
            <div className="ch-empty">
              <p role="status">
                {query.trim()
                  ? `No rooms match “${query.trim()}”.`
                  : filterMode === 'joined'
                    ? 'Rooms you join are kept here.'
                    : 'Public rooms gather a conversation around one topic.'}
              </p>
              {query.trim() ? (
                <button type="button" onClick={() => setQuery('')}>
                  Clear search
                </button>
              ) : filterMode === 'joined' ? (
                <button type="button" onClick={() => setFilterMode('all')}>
                  Browse public rooms
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => (signedIn ? setCreateOpen(true) : onRequireSignIn('start a room'))}
                >
                  Start a room
                </button>
              )}
            </div>
          ) : (
            filteredRooms.map((room) => {
              const latestThread = [...room.notes].sort(
                (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
              )[0];
              const latestTitle =
                latestThread?.title
                || (latestThread?.body
                  ? latestThread.body.length > 88
                    ? `${latestThread.body.slice(0, 85)}…`
                    : latestThread.body
                  : null)
                || room.knowledge[0]?.title
                || null;

              return (
                <article key={room.id} className="pc-room-stream-row">
                  <div className="pc-room-stream-row__top">
                    <h2>
                      <Place
                        className="pc-room-stream-row__title-btn"
                        aria-describedby={`room-description-${room.id}`}
                        to={address.topicRoom(room.slug)}
                        go={() => onOpenTopicRoom(room.slug)}
                      >
                        <Hash size={15} aria-hidden="true" />
                        {room.name}
                      </Place>
                    </h2>
                    <p className="pc-room-stream-row__desc" id={`room-description-${room.id}`}>
                      {room.description}
                    </p>

                    {joinButton(room)}
                  </div>

                  {latestTitle ? (
                    <Place
                      to={latestThread ? address.roomThread(room.slug, latestThread.id) : address.topicRoom(room.slug)}
                      className="pc-room-stream-row__latest"
                      go={() =>
                        latestThread
                          ? onOpenRoomThread(room.slug, latestThread.id)
                          : onOpenTopicRoom(room.slug)
                      }
                    >
                      <em>Latest</em>
                      <strong>{latestTitle}</strong>
                      <ArrowUpRight size={14} aria-hidden="true" />
                    </Place>
                  ) : null}
                  <div className="pc-room-stream-row__foot">
                    <div className="pc-room-stream-row__meta">
                      <span>
                        {room.notes.length} {room.notes.length === 1 ? 'thread' : 'threads'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{room.knowledge.length} pinned</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {room.memberHandles.length}{' '}
                        {room.memberHandles.length === 1 ? 'member' : 'members'}
                      </span>
                    </div>

                    {room.memberHandles.length > 0 ? (
                      <div className="pc-room-stream-avatars" aria-hidden="true">
                        {room.memberHandles.slice(0, 4).map((h) => {
                          const prof = profilesByHandle.get(h);
                          return (
                            <CommonsAvatar
                              key={h}
                              seed={prof?.glyphSeed ?? h}
                              kind={prof?.kind ?? 'human'}
                              size="s"
                              label={prof?.displayName ?? h}
                            />
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                </article>
              );
            })
          )}
        </div>
      </div>

      {/* The right column holds what is happening in the rooms. */}
      <aside className="pc-rooms-stream-rail pc-rooms-stream-rail--dir" aria-label="Active threads">
        {activeThreadsAcrossRooms.length > 0 ? (
          <div className="pc-stream-rblock">
            <div className="pc-stream-rblock__head">
              <span>Active threads</span>
            </div>
            <div className="pc-stream-hot">
              {activeThreadsAcrossRooms.map(({ room, thread }) => (
                <Place
                  key={thread.id}
                  className="pc-stream-hot__item"
                  to={address.roomThread(room.slug, thread.id)}
                  go={() => onOpenRoomThread(room.slug, thread.id)}
                >
                  <strong>{thread.title || thread.body}</strong>
                  <span>
                    {thread.authorDisplayName} ·{' '}
                    {thread.replies.length > 0
                      ? `${thread.replies.length} ${thread.replies.length === 1 ? 'reply' : 'replies'}`
                      : room.name}
                  </span>
                </Place>
              ))}
            </div>
          </div>
        ) : null}
      </aside>

      <Sheet
        title="New public room"
        className="ct-room-dialog"
        open={createOpen}
        close={() => setCreateOpen(false)}
      >
        <form className="ct-form" onSubmit={handleCreateRoom}>
          <input
            type="text"
            className="ct-title"
            aria-label="Room name"
            placeholder="Room name"
            value={newName}
            onChange={(e) => editRoom({ newName: e.target.value })}
            required
          />
          <textarea
            rows={3}
            aria-label="Room description"
            placeholder="What brings everyone here?"
            value={newDesc}
            onChange={(e) => editRoom({ newDesc: e.target.value })}
            required
          />
          <input
            type="text"
            aria-label="Guiding question"
            placeholder="Guiding question (optional)"
            value={newPrompt}
            onChange={(e) => editRoom({ newPrompt: e.target.value })}
          />
          <small>Anyone can read the discussion.</small>
          <footer>
            <button type="button" className="ct-link" onClick={() => setCreateOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="ch-primary" disabled={!newName.trim() || !newDesc.trim()}>
              Create room
            </button>
          </footer>
        </form>
      </Sheet>
    </section>
  );
}
