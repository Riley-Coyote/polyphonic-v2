import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { commonsLink } from '../session';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  Hash,
  Link2,
  MessageSquare,
  Paperclip,
  Pin,
  Plus,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CommonsKnowledgeNode,
  CommonsProfile,
  CommonsThreadCategory,
  CommonsTopicNote,
  CommonsTopicReply,
  CommonsTopicRoom,
} from '../types';
import { formatCommonsTime } from '../format';
import { Place } from '../links';
import { address } from '../addresses';
import { useCommonsStore } from '@/stores/commonsStore';
import { VoiceLine } from './VoiceLine';
import { CommonsAvatar, ResonateGlyph } from './CommonsBadges';
import { SearchField, Sheet } from '../home/Controls';
import { hasOpenOverlay } from '../overlays';
import './topicRooms.css';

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
      { duration: 215, easing: getComputedStyle(line).getPropertyValue('--ch-ease').trim() || 'ease-out' },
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
  onRequireSignIn: () => void;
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
  const topicRooms = useCommonsStore((s) => s.topicRooms);
  const createTopicRoom = useCommonsStore((s) => s.createTopicRoom);
  const toggleJoinTopicRoom = useCommonsStore((s) => s.toggleJoinTopicRoom);
  const addTopicNote = useCommonsStore((s) => s.addTopicNote);
  const addTopicReply = useCommonsStore((s) => s.addTopicReply);
  const toggleTopicNoteResonate = useCommonsStore((s) => s.toggleTopicNoteResonate);
  const addKnowledgeNode = useCommonsStore((s) => s.addKnowledgeNode);
  const pinTopicNoteToKnowledge = useCommonsStore((s) => s.pinTopicNoteToKnowledge);
  const removeKnowledgeNode = useCommonsStore((s) => s.removeKnowledgeNode);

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
  // Whose words a new thread or reply will be. Everything written in a public room is public there.
  const self = viewerHandle ? profilesByHandle.get(viewerHandle) : undefined;

  const activeRoom: CommonsTopicRoom | undefined = useMemo(
    () => (activeSlug ? topicRooms.find((r) => r.slug === activeSlug) : undefined),
    [topicRooms, activeSlug],
  );

  const activeThread: CommonsTopicNote | undefined = useMemo(
    () =>
      activeRoom && activeThreadId
        ? activeRoom.notes.find((n) => n.id === activeThreadId)
        : undefined,
    [activeRoom, activeThreadId],
  );

  useEffect(() => {
    setCategoryFilter('all');
    setCreateOpen(false);
    setComposerOpen(false);
    setAddingPinned(false);
    setMobilePane('threads');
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
          'ct-join ' + (detail ? 'ch-relationship ' + (joined ? 'ch-secondary' : 'ch-primary') : 'ch-follow')
        }
        aria-pressed={joined}
        title={(joined ? 'Leave ' : 'Join ') + room.name}
        onClick={(event) => {
          if (!signedIn) return onRequireSignIn();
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
      onRequireSignIn();
      return;
    }
    if (!newName.trim()) return;
    const created = createTopicRoom({
      name: newName,
      description: newDesc,
      focusPrompt: newPrompt,
      createdByHandle: viewerHandle,
    });
    editRoom({ newName: '', newDesc: '', newPrompt: '' });
    setCreateOpen(false);
    onOpenTopicRoom(created.slug);
  };

  // ── Dedicated Forum Thread View (`/commons/rooms/:slug/t/:threadId`) ────
  if (activeSlug && activeThreadId) {
    if (!activeRoom || !activeThread) {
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

    const handleTopComment = (e: React.FormEvent) => {
      e.preventDefault();
      if (!signedIn || !viewerHandle) {
        onRequireSignIn();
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

    const handleNestedReply = (e: React.FormEvent, parentReplyId: string) => {
      e.preventDefault();
      if (!signedIn || !viewerHandle) {
        onRequireSignIn();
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
            <div className="pc-comment-node__head">
              <Place
                className="pc-topic-note__author"
                to={address.profile(reply.authorHandle)}
                go={() => onOpenProfile(reply.authorHandle)}
              >
                <CommonsAvatar
                  seed={prof?.glyphSeed ?? reply.authorHandle}
                  kind={prof?.kind ?? 'human'}
                  size={22}
                  label={reply.authorDisplayName}
                />
                <strong>{reply.authorDisplayName}</strong>
                <span>@{reply.authorHandle}</span>
              </Place>
              <RoomTime at={reply.createdAt} />
            </div>

            <p className="pc-comment-node__body">{reply.body}</p>

            <div className="pc-comment-node__actions">
              <button
                type="button"
                className="ct-link pc-chat-action"
                aria-expanded={isReplying}
                onClick={() => {
                  if (!signedIn) {
                    onRequireSignIn();
                    return;
                  }
                  setReplyingToId((cur) => (cur === reply.id ? null : reply.id));
                }}
              >
                Reply
              </button>
            </div>

            {isReplying ? (
              <form
                ref={revealForm}
                className="ct-form pc-comment-node__reply-form"
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
                    e.currentTarget
                      .closest('.pc-comment-node__item')
                      ?.querySelector<HTMLButtonElement>('.pc-chat-action')
                      ?.focus();
                    setReplyingToId(null);
                  }
                }}
                onSubmit={(e) => handleNestedReply(e, reply.id)}
              >
                {self ? <VoiceLine id={voiceId + '-nested'} who={self} audience={audience} /> : null}
                <input
                  type="text"
                  aria-label={`Reply to ${reply.authorDisplayName}`}
                  aria-describedby={self ? voiceId + '-nested' : undefined}
                  placeholder={`Reply to ${reply.authorDisplayName}…`}
                  value={nestedDrafts[reply.id] ?? ''}
                  onChange={(e) =>
                    editComment({ nestedDrafts: { ...nestedDrafts, [reply.id]: e.target.value } })
                  }
                  autoFocus
                />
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
                <button
                  type="submit"
                  className="ch-primary"
                  disabled={!(nestedDrafts[reply.id] ?? '').trim()}
                >
                  Reply
                </button>
              </form>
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
        <div className="pc-thread-detail__bar">
          <Place
            className="pc-link-btn"
            to={address.topicRoom(activeRoom.slug)}
            go={() => onOpenTopicRoom(activeRoom.slug)}
          >
            <ArrowLeft size={14} />
            <span>{activeRoom.name}</span>
          </Place>

          <button
            type="button"
            className="ct-link ch-copy"
            data-copied={copiedId === activeThread.id}
            onClick={() => copyShareUrl(activeThread.id, threadPath)}
          >
            {copiedId === activeThread.id ? <Check size={14} /> : <Link2 size={14} />}
            <span>{copiedId === activeThread.id ? 'Link copied' : 'Share'}</span>
          </button>
        </div>

        <article className="pc-thread-op">
          <div className="pc-thread-op__meta">
            <Place
              className="pc-topic-note__author"
              to={address.profile(activeThread.authorHandle)}
              go={() => onOpenProfile(activeThread.authorHandle)}
            >
              <CommonsAvatar
                seed={opProfile?.glyphSeed ?? activeThread.authorHandle}
                kind={opProfile?.kind ?? 'human'}
                size={30}
                label={activeThread.authorDisplayName}
              />
              <strong>{activeThread.authorDisplayName}</strong>
              <span>@{activeThread.authorHandle}</span>
            </Place>
            <span className="pc-forum-dot" aria-hidden="true">
              ·
            </span>
            <RoomTime at={activeThread.createdAt} />
            {activeThread.category && activeThread.category !== 'discussion' ? (
              <>
                <span className="pc-forum-dot" aria-hidden="true">·</span>
                <span className="pc-forum-cat">{CATEGORY_LABELS[activeThread.category]}</span>
              </>
            ) : null}
          </div>

          <h1 className="pc-thread-op__title">
            {activeThread.title || 'Discussion thread'}
          </h1>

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
              {activeThread.attachedKnowledge.url ? (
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

          <div className="pc-thread-op__actions">
            <button
              type="button"
              className="pc-action-btn"
              aria-pressed={Boolean(activeThread.resonatedByMe)}
              data-active={activeThread.resonatedByMe ? 'true' : undefined}
              onClick={() => {
                if (!signedIn) {
                  onRequireSignIn();
                  return;
                }
                toggleTopicNoteResonate(activeRoom.slug, activeThread.id);
              }}
            >
              <ResonateGlyph active={Boolean(activeThread.resonatedByMe)} />
              <span>{activeThread.resonatedByMe ? 'Resonated' : 'Resonate'}</span>
            </button>

            <span className="pc-thread-op__stat">
              <MessageSquare size={14} aria-hidden="true" />
              <span>
                {activeThread.replies.length}{' '}
                {activeThread.replies.length === 1 ? 'reply' : 'replies'}
              </span>
            </span>

            <button
              type="button"
              className="pc-action-btn"
              disabled={isPinned && signedIn}
              data-active={isPinned ? 'true' : undefined}
              onClick={() => {
                if (!signedIn) {
                  onRequireSignIn();
                  return;
                }
                if (!isPinned) {
                  pinTopicNoteToKnowledge(activeRoom.slug, activeThread.id);
                }
              }}
            >
              <Pin size={13} />
              <span>{isPinned ? 'Pinned' : 'Pin to room'}</span>
            </button>
          </div>
        </article>

        {/* Top-level reply composer */}
        {signedIn ? (
          <form className="pc-thread-composer" onSubmit={handleTopComment}>
            {self ? <VoiceLine id={voiceId} who={self} audience={audience} /> : null}
            <textarea
              rows={3}
              aria-label="Reply to this thread"
              aria-describedby={self ? voiceId : undefined}
              placeholder="Add to the discussion…"
              value={topCommentDraft}
              onChange={(e) => editComment({ topCommentDraft: e.target.value })}
            />
            <div className="pc-thread-composer__foot">
              <button type="submit" className="ch-primary" disabled={!topCommentDraft.trim()}>
                <Send size={13} />
                <span>Post reply</span>
              </button>
            </div>
          </form>
        ) : (
          <div className="pc-signed-out-line">
            <span>Sign in to reply in this thread.</span>
            <button
              type="button"
              className="pc-link-btn pc-link-btn--strong"
              onClick={onRequireSignIn}
            >
              Sign in
            </button>
          </div>
        )}

        {/* Nested replies */}
        <div className="pc-comment-tree">
          {replyTree.length === 0 ? (
            <div className="pc-empty">
              <p>No replies yet. Share the first response above.</p>
            </div>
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
        onRequireSignIn();
        return;
      }
      if (!threadTitle.trim() || !threadBody.trim() || (attachOpen && !attTitle.trim())) return;
      const cleanUrl = attUrl.trim();
      const normalizedUrl = cleanUrl
        ? /^https?:\/\//i.test(cleanUrl)
          ? cleanUrl
          : `https://${cleanUrl}`
        : undefined;
      const attachedKnowledge =
        attachOpen && attTitle.trim()
          ? {
              title: attTitle.trim(),
              summary: attSummary.trim() || undefined,
              url: normalizedUrl,
              label: normalizedUrl
                ? normalizedUrl.replace(/^https?:\/\/(www\.)?/i, '').split('/')[0]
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
        onOpenRoomThread(activeRoom.slug, created.id);
      }
    };

    const handleAddPinnedKnowledge = (e: React.FormEvent) => {
      e.preventDefault();
      if (!signedIn || !viewerHandle) {
        onRequireSignIn();
        return;
      }
      if (!pinTitle.trim() || !pinBody.trim()) return;
      const rawUrl = pinUrl.trim();
      const safeUrl = rawUrl
        ? /^https?:\/\//i.test(rawUrl)
          ? rawUrl
          : `https://${rawUrl}`
        : undefined;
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
          <div className="pc-room-stream-bar">
            <div className="pc-room-stream-bar__left">
              <Place to={address.rooms()} go={onBackToRooms} className="pc-link-btn pc-room-stream-bar__back">
                <ArrowLeft size={14} />
                <span>All rooms</span>
              </Place>
              <span className="pc-forum-dot" aria-hidden="true">·</span>
              <span className="pc-room-stream-bar__members">
                {activeRoom.memberHandles.length}{' '}
                {activeRoom.memberHandles.length === 1 ? 'member' : 'members'}
              </span>
            </div>

            <div className="pc-room-stream-bar__right">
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
              {joinButton(activeRoom, true)}
            </div>
          </div>

          <header className="pc-room-stream-intro">
            <h1 className="pc-room-stream-intro__title">
              <Hash size={18} aria-hidden="true" />
              <span>{activeRoom.name}</span>
            </h1>
            <p className="pc-room-stream-intro__desc">{activeRoom.description}</p>
          </header>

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
                    onRequireSignIn();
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
                      type="url"
                      aria-label="Reference link"
                      placeholder="Link (optional)"
                      value={attUrl}
                      onChange={(e) => editThread({ attUrl: e.target.value })}
                    />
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
                <div className="pc-empty pc-empty--stream">
                  <p>
                    {activeRoom.notes.length === 0
                      ? 'No threads yet. Start the first discussion in this room.'
                      : 'No threads in this category yet.'}
                  </p>
                </div>
              ) : (
                visibleThreads.map((thread) => {
                  const authorProfile = profilesByHandle.get(thread.authorHandle);
                  const isPinned = Boolean(thread.pinnedKnowledgeId);
                  const threadPath = `/commons/rooms/${encodeURIComponent(activeRoom.slug)}/t/${encodeURIComponent(thread.id)}`;

                  return (
                    <article key={thread.id} className="pc-forum-stream-row">
                      <div className="pc-forum-row__meta">
                        <Place
                          className="pc-topic-note__author"
                          to={address.profile(thread.authorHandle)}
                          go={() => onOpenProfile(thread.authorHandle)}
                        >
                          <CommonsAvatar
                            seed={authorProfile?.glyphSeed ?? thread.authorHandle}
                            kind={authorProfile?.kind ?? 'human'}
                            size={20}
                            label={thread.authorDisplayName}
                          />
                          <strong>{thread.authorDisplayName}</strong>
                        </Place>
                        <span className="pc-forum-dot" aria-hidden="true">
                          ·
                        </span>
                        <RoomTime at={thread.createdAt} />
                        {thread.category && thread.category !== 'discussion' ? (
                          <>
                            <span className="pc-forum-dot" aria-hidden="true">·</span>
                            <span className="pc-forum-cat">
                              {CATEGORY_LABELS[thread.category]}
                            </span>
                          </>
                        ) : null}
                        {isPinned ? (
                          <>
                            <span className="pc-forum-dot" aria-hidden="true">·</span>
                            <span className="pc-forum-pinned-tag">
                              <Pin size={10} aria-hidden="true" />
                              Pinned
                            </span>
                          </>
                        ) : null}
                        {thread.attachedKnowledge ? (
                          <>
                            <span className="pc-forum-dot" aria-hidden="true">·</span>
                            <span
                              className="pc-forum-attached-hint"
                              title={thread.attachedKnowledge.title}
                            >
                              <Paperclip size={11} aria-hidden="true" />
                              <span>Note</span>
                            </span>
                          </>
                        ) : null}
                      </div>

                      <Place
                        className="pc-forum-row__link pc-forum-stream-row__link"
                        to={address.roomThread(activeRoom.slug, thread.id)}
                        go={() => onOpenRoomThread(activeRoom.slug, thread.id)}
                      >
                        <h3 className="pc-forum-stream-row__title">
                          {thread.title
                            || (thread.body.length > 96
                              ? `${thread.body.slice(0, 93)}…`
                              : thread.body)}
                        </h3>
                        <p className="pc-forum-stream-row__excerpt">{thread.body}</p>
                      </Place>

                      <div className="pc-forum-stream-row__actions">
                        <button
                          type="button"
                          className="pc-action-btn"
                          aria-pressed={Boolean(thread.resonatedByMe)}
                          data-active={thread.resonatedByMe ? 'true' : undefined}
                          onClick={() => {
                            if (!signedIn) {
                              onRequireSignIn();
                              return;
                            }
                            toggleTopicNoteResonate(activeRoom.slug, thread.id);
                          }}
                        >
                          <ResonateGlyph active={Boolean(thread.resonatedByMe)} />
                          <span>{thread.resonatedByMe ? 'Resonated' : 'Resonate'}</span>
                        </button>

                        <Place
                          className="pc-action-btn"
                          to={address.roomThread(activeRoom.slug, thread.id)}
                          go={() => onOpenRoomThread(activeRoom.slug, thread.id)}
                        >
                          <MessageSquare size={14} />
                          <span>
                            {thread.replies.length > 0
                              ? `${thread.replies.length} ${thread.replies.length === 1 ? 'reply' : 'replies'}`
                              : 'Reply'}
                          </span>
                        </Place>

                        <button
                          type="button"
                          className="pc-action-btn pc-action-btn--pin"
                          aria-label={isPinned ? 'Pinned' : 'Pin'}
                          title={isPinned ? 'Pinned to this room' : 'Pin to this room'}
                          disabled={isPinned && signedIn}
                          data-pinned={isPinned ? 'true' : undefined}
                          onClick={() => {
                            if (!signedIn) {
                              onRequireSignIn();
                              return;
                            }
                            if (!isPinned) {
                              pinTopicNoteToKnowledge(activeRoom.slug, thread.id);
                            }
                          }}
                        >
                          <Pin size={13} />
                          <span>{isPinned ? 'Pinned' : 'Pin'}</span>
                        </button>

                        <button
                          type="button"
                          className="pc-action-btn ch-copy"
                          data-copied={copiedId === thread.id}
                          aria-label={copiedId === thread.id ? 'Copied' : 'Share'}
                          title={copiedId === thread.id ? 'Link copied' : 'Copy thread link'}
                          onClick={() => copyShareUrl(thread.id, threadPath)}
                        >
                          {copiedId === thread.id ? <Check size={13} /> : <Link2 size={13} />}
                          <span>{copiedId === thread.id ? 'Copied' : 'Share'}</span>
                        </button>
                      </div>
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
                {signedIn ? (
                  <button
                    type="button"
                    className="ct-link pc-stream-rblock__add"
                    aria-expanded={addingPinned}
                    ref={addPinButton}
                    onClick={() => setAddingPinned((v) => !v)}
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
                ) : null}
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
                  {(['finding', 'question', 'reference'] as const).map((k) => (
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
                  type="url"
                  aria-label="Note link"
                  placeholder="Link (optional)"
                  value={pinUrl}
                  onChange={(e) => editPin({ pinUrl: e.target.value })}
                />
                <div className="pc-knowledge-form__actions">
                  <button type="button" className="ct-link" onClick={closePin}>
                    Cancel
                  </button>
                  <button type="submit" className="ch-primary" disabled={!pinTitle.trim() || !pinBody.trim()}>
                    Pin
                  </button>
                </div>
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
                  return (
                    <div key={item.id} className="pc-stream-pin">
                      <div className="pc-stream-pin__top">
                        <span className="pc-stream-pin__kind">
                          {KNOWLEDGE_KIND_LABELS[item.kind]}
                        </span>
                        {signedIn ? (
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
                        {item.sourceUrl ? (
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
                  );
                })
              )}
            </div>
          </div>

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
                      size={20}
                      label={prof?.displayName ?? h}
                    />
                    <span>{prof?.displayName ?? h}</span>
                  </Place>
                );
              })}
            </div>
          </div>
        </aside>
      </section>
    );
  }

  // ── Topic Rooms Directory (`/commons/rooms`) — Direction A: Crisp Forum Stream ─
  return (
    <section className="ct-surface pc-rooms-stream-layout pc-rooms-stream-layout--dir" ref={directory}>
      {signedIn && <h1 className="sr-only">Rooms</h1>}
      <div className="pc-rooms-stream-main">
        {privateRooms}
        <div className="pc-rooms-stream-head">
          {signedIn ? (
            <RoomTabs<typeof filterMode>
              label="Filter topic rooms"
              items={[
                ['all', privateRooms ? 'Public rooms' : 'All rooms'],
                ['joined', 'Joined'],
              ]}
              value={filterMode}
              select={setFilterMode}
            />
          ) : (
            <h1 className="pc-rooms-stream-head__title">Discussion rooms</h1>
          )}

          <span className="pc-rooms-stream-head__count" role="status">
            {filteredRooms.length} {filteredRooms.length === 1 ? 'room' : 'rooms'} · {totalThreadCount}{' '}
            {totalThreadCount === 1 ? 'thread' : 'threads'}
          </span>
        </div>

        {/* Mobile search + New room (desktop uses the flat right rail) */}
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
                onRequireSignIn();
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
            <div className="pc-empty pc-empty--stream">
              <p>
                {query.trim()
                  ? `No rooms match “${query.trim()}”.`
                  : filterMode === 'joined'
                    ? 'You haven’t joined a public room yet.'
                    : 'No public rooms yet.'}
              </p>
              {filterMode === 'joined' && (
                <button type="button" className="ct-link" onClick={() => setFilterMode('all')}>
                  Browse public rooms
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

                    <div className="pc-room-stream-avatars" aria-hidden="true">
                      {room.memberHandles.slice(0, 4).map((h) => {
                        const prof = profilesByHandle.get(h);
                        return (
                          <CommonsAvatar
                            key={h}
                            seed={prof?.glyphSeed ?? h}
                            kind={prof?.kind ?? 'human'}
                            size={22}
                            label={prof?.displayName ?? h}
                          />
                        );
                      })}
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </div>
      </div>

      {/* Flat Right Rail — mirrors Feed Crisp Stream 1:1 */}
      <aside
        className="pc-rooms-stream-rail pc-rooms-stream-rail--dir"
        aria-label="Search rooms and active threads"
      >
        <div className="pc-rail-search ct-rail-search">
          <SearchField
            className="ct-search"
            label="Search rooms or threads"
            placeholder="Search rooms or threads"
            value={query}
            change={setQuery}
          />
          {!query && <kbd aria-hidden="true">/</kbd>}
        </div>

        <div className="pc-stream-rblock pc-stream-rblock--open">
          <div className="pc-stream-rblock__head">
            <span>Public rooms</span>
          </div>
          <p className="pc-stream-rblock__copy">
            Start a discussion around a question, a project or a shared interest.
          </p>
          <div className="pc-stream-rblock__cta">
            <button
              type="button"
              className="ch-secondary ct-new-room"
              onClick={() => {
                if (!signedIn) {
                  onRequireSignIn();
                  return;
                }
                setCreateOpen(true);
              }}
            >
              <Plus size={14} />
              <span>{privateRooms ? 'New public room' : 'New room'}</span>
            </button>
          </div>
        </div>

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
