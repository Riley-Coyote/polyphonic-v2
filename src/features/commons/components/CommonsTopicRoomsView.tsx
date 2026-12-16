import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  BookMarked,
  Check,
  Copy,
  Hash,
  Link2,
  MessageSquare,
  Paperclip,
  Pin,
  Plus,
  Search,
  Send,
  Trash2,
  Users,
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
import { useCommonsStore } from '@/stores/commonsStore';
import { CommonsAvatar, ResonateGlyph } from './CommonsBadges';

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

interface CommonsTopicRoomsViewProps {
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
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'joined'>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newPrompt, setNewPrompt] = useState('');

  // Room forum state
  const [categoryFilter, setCategoryFilter] = useState<'all' | CommonsThreadCategory>('all');
  const [mobilePane, setMobilePane] = useState<'threads' | 'pinned'>('threads');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // New thread composer
  const [composerOpen, setComposerOpen] = useState(false);
  const [threadCategory, setThreadCategory] = useState<CommonsThreadCategory>('discussion');
  const [threadTitle, setThreadTitle] = useState('');
  const [threadBody, setThreadBody] = useState('');
  const [attachOpen, setAttachOpen] = useState(false);
  const [attTitle, setAttTitle] = useState('');
  const [attSummary, setAttSummary] = useState('');
  const [attUrl, setAttUrl] = useState('');

  // Dedicated thread comment state
  const [topCommentDraft, setTopCommentDraft] = useState('');
  const [replyingToId, setReplyingToId] = useState<string | null>(null);
  const [nestedDrafts, setNestedDrafts] = useState<Record<string, string>>({});

  // Sidebar pinned knowledge form
  const [addingPinned, setAddingPinned] = useState(false);
  const [pinKind, setPinKind] = useState<CommonsKnowledgeNode['kind']>('finding');
  const [pinTitle, setPinTitle] = useState('');
  const [pinBody, setPinBody] = useState('');
  const [pinUrl, setPinUrl] = useState('');

  const profilesByHandle = useMemo(
    () => new Map(profiles.map((p) => [p.handle, p])),
    [profiles],
  );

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
    setComposerOpen(false);
    setAddingPinned(false);
    setMobilePane('threads');
  }, [activeSlug]);

  useEffect(() => {
    setTopCommentDraft('');
    setReplyingToId(null);
  }, [activeThreadId]);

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

  const copyShareUrl = (key: string, path: string) => {
    const url = `${window.location.origin}${path}`;
    void navigator.clipboard?.writeText(url);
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
    setNewName('');
    setNewDesc('');
    setNewPrompt('');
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
            <button
              type="button"
              className="pc-btn-secondary"
              onClick={() => (activeRoom ? onOpenTopicRoom(activeRoom.slug) : onBackToRooms())}
            >
              {activeRoom ? `Back to ${activeRoom.name}` : 'Browse all rooms'}
            </button>
          </div>
        </div>
      );
    }

    const opProfile = profilesByHandle.get(activeThread.authorHandle);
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
      setTopCommentDraft('');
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
      setNestedDrafts((prev) => ({ ...prev, [parentReplyId]: '' }));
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
              <button
                type="button"
                className="pc-topic-note__author"
                onClick={() => onOpenProfile(reply.authorHandle)}
              >
                <CommonsAvatar
                  seed={prof?.glyphSeed ?? reply.authorHandle}
                  kind={prof?.kind ?? 'human'}
                  size={22}
                  label={reply.authorDisplayName}
                />
                <strong>{reply.authorDisplayName}</strong>
                <span>@{reply.authorHandle}</span>
              </button>
              <span className="pc-topic-note__time">{formatCommonsTime(reply.createdAt)}</span>
            </div>

            <p className="pc-comment-node__body">{reply.body}</p>

            <div className="pc-comment-node__actions">
              <button
                type="button"
                className="pc-chat-action"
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
                className="pc-topic-reply-form pc-comment-node__reply-form"
                onSubmit={(e) => handleNestedReply(e, reply.id)}
              >
                <input
                  type="text"
                  placeholder={`Reply to ${reply.authorDisplayName}…`}
                  value={nestedDrafts[reply.id] ?? ''}
                  onChange={(e) =>
                    setNestedDrafts((prev) => ({ ...prev, [reply.id]: e.target.value }))
                  }
                  autoFocus
                />
                <button
                  type="button"
                  className="pc-btn-ghost"
                  onClick={() => setReplyingToId(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="pc-btn-primary"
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
      <section className="pc-thread-detail">
        <div className="pc-thread-detail__bar">
          <button
            type="button"
            className="pc-link-btn"
            onClick={() => onOpenTopicRoom(activeRoom.slug)}
          >
            <ArrowLeft size={14} />
            <span>{activeRoom.name}</span>
          </button>

          <button
            type="button"
            className="pc-btn-ghost"
            onClick={() => copyShareUrl(activeThread.id, threadPath)}
          >
            {copiedId === activeThread.id ? <Check size={14} /> : <Copy size={14} />}
            <span>{copiedId === activeThread.id ? 'Link copied' : 'Share'}</span>
          </button>
        </div>

        <article className="pc-thread-op">
          <div className="pc-thread-op__meta">
            <button
              type="button"
              className="pc-topic-note__author"
              onClick={() => onOpenProfile(activeThread.authorHandle)}
            >
              <CommonsAvatar
                seed={opProfile?.glyphSeed ?? activeThread.authorHandle}
                kind={opProfile?.kind ?? 'human'}
                size={30}
                label={activeThread.authorDisplayName}
              />
              <strong>{activeThread.authorDisplayName}</strong>
              <span>@{activeThread.authorHandle}</span>
            </button>
            <span className="pc-forum-dot" aria-hidden="true">·</span>
            <span className="pc-topic-note__time">{formatCommonsTime(activeThread.createdAt)}</span>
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
                <BookMarked size={13} aria-hidden="true" />
                <span>Attached knowledge</span>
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
                {activeThread.replies.length === 1 ? 'comment' : 'comments'}
              </span>
            </span>

            <button
              type="button"
              className="pc-action-btn"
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
              <span>{isPinned ? 'Pinned to room knowledge' : 'Pin to room knowledge'}</span>
            </button>
          </div>
        </article>

        {/* Top-level Comment Composer */}
        {signedIn ? (
          <form className="pc-thread-composer" onSubmit={handleTopComment}>
            <textarea
              rows={3}
              placeholder="Add to the discussion…"
              value={topCommentDraft}
              onChange={(e) => setTopCommentDraft(e.target.value)}
            />
            <div className="pc-thread-composer__foot">
              <button
                type="submit"
                className="pc-btn-primary"
                disabled={!topCommentDraft.trim()}
              >
                <Send size={13} />
                <span>Comment</span>
              </button>
            </div>
          </form>
        ) : (
          <div className="pc-signed-out-line">
            <span>Sign in to add a comment or reply in this thread.</span>
            <button
              type="button"
              className="pc-link-btn pc-link-btn--strong"
              onClick={onRequireSignIn}
            >
              Sign in
            </button>
          </div>
        )}

        {/* Nested Comments Tree */}
        <div className="pc-comment-tree">
          {replyTree.length === 0 ? (
            <div className="pc-empty">
              <p>No comments yet. Share the first response above.</p>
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

    const handlePostThread = (e: React.FormEvent) => {
      e.preventDefault();
      if (!signedIn || !viewerHandle) {
        onRequireSignIn();
        return;
      }
      if (!threadTitle.trim() || !threadBody.trim()) return;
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

      setThreadTitle('');
      setThreadBody('');
      setThreadCategory('discussion');
      setAttachOpen(false);
      setAttTitle('');
      setAttSummary('');
      setAttUrl('');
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
      setPinTitle('');
      setPinBody('');
      setPinUrl('');
      setAddingPinned(false);
    };

    return (
      <section className="pc-topic-room">
        <div className="pc-topic-room__crumb">
          <button type="button" className="pc-link-btn" onClick={onBackToRooms}>
            <ArrowLeft size={14} />
            <span>All rooms</span>
          </button>
        </div>

        <header className="pc-topic-room__head">
          <div className="pc-topic-room__title-wrap">
            <div className="pc-topic-room__kicker">
              <Hash size={14} aria-hidden="true" />
              <span>Discussion room</span>
              <span aria-hidden="true">·</span>
              <span>
                {activeRoom.memberHandles.length}{' '}
                {activeRoom.memberHandles.length === 1 ? 'member' : 'members'}
              </span>
            </div>
            <h1 className="pc-topic-room__title">{activeRoom.name}</h1>
            <p className="pc-topic-room__desc">{activeRoom.description}</p>
          </div>

          <div className="pc-topic-room__actions">
            <button
              type="button"
              className="pc-btn-ghost"
              onClick={() =>
                copyShareUrl(activeRoom.slug, `/commons/rooms/${encodeURIComponent(activeRoom.slug)}`)
              }
            >
              {copiedId === activeRoom.slug ? <Check size={14} /> : <Copy size={14} />}
              <span>{copiedId === activeRoom.slug ? 'Copied' : 'Share'}</span>
            </button>
            <button
              type="button"
              className={signedIn && activeRoom.joinedByMe ? 'pc-btn-secondary' : 'pc-btn-primary'}
              onClick={() => {
                if (!signedIn) {
                  onRequireSignIn();
                  return;
                }
                toggleJoinTopicRoom(activeRoom.slug, viewerHandle);
              }}
            >
              {signedIn && activeRoom.joinedByMe ? 'Joined' : 'Join room'}
            </button>
          </div>
        </header>

        {/* Mobile pane switcher: Threads primary, Pinned knowledge secondary */}
        <div className="pc-topic-room__mobile-switch" role="tablist" aria-label="Room sections">
          <button
            type="button"
            role="tab"
            aria-selected={mobilePane === 'threads'}
            className="pc-feed-tab"
            data-active={mobilePane === 'threads' ? 'true' : 'false'}
            onClick={() => setMobilePane('threads')}
          >
            Threads ({activeRoom.notes.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobilePane === 'pinned'}
            className="pc-feed-tab"
            data-active={mobilePane === 'pinned' ? 'true' : 'false'}
            onClick={() => setMobilePane('pinned')}
          >
            Pinned knowledge ({activeRoom.knowledge.length})
          </button>
        </div>

        <div className="pc-forum-layout" data-mobile-pane={mobilePane}>
          {/* ── Main Column: Calm Reddit-Style Forum Thread Feed ── */}
          <div className="pc-forum-main">
            <div className="pc-forum-toolbar">
              <div className="pc-feed-tabs" role="tablist" aria-label="Filter threads">
                {(
                  [
                    ['all', 'All'],
                    ['discussion', 'Discussion'],
                    ['question', 'Questions'],
                    ['research', 'Research'],
                    ['resource', 'Resources'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={categoryFilter === key}
                    className="pc-feed-tab"
                    data-active={categoryFilter === key ? 'true' : 'false'}
                    onClick={() => setCategoryFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                className="pc-btn-primary pc-forum-new-btn"
                onClick={() => {
                  if (!signedIn) {
                    onRequireSignIn();
                    return;
                  }
                  setComposerOpen((o) => !o);
                }}
              >
                <Plus size={14} />
                <span>New thread</span>
              </button>
            </div>

            {composerOpen ? (
              <form className="pc-forum-composer" onSubmit={handlePostThread}>
                <div className="pc-forum-composer__cats">
                  {(['discussion', 'question', 'research', 'resource'] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      className="pc-filter-pill"
                      data-active={threadCategory === cat ? 'true' : 'false'}
                      onClick={() => setThreadCategory(cat)}
                    >
                      {CATEGORY_LABELS[cat]}
                    </button>
                  ))}
                </div>

                <input
                  type="text"
                  className="pc-forum-composer__title"
                  placeholder="Thread title"
                  value={threadTitle}
                  onChange={(e) => setThreadTitle(e.target.value)}
                  required
                  autoFocus
                />

                <textarea
                  rows={4}
                  className="pc-forum-composer__body"
                  placeholder="Write your thoughts, research notes, or question…"
                  value={threadBody}
                  onChange={(e) => setThreadBody(e.target.value)}
                  required
                />

                {attachOpen ? (
                  <div className="pc-forum-attach-box">
                    <div className="pc-forum-attach-box__head">
                      <span>
                        <BookMarked size={12} aria-hidden="true" />
                        Attach knowledge or reference
                      </span>
                      <button
                        type="button"
                        className="pc-icon-btn"
                        aria-label="Remove attachment"
                        onClick={() => {
                          setAttachOpen(false);
                          setAttTitle('');
                          setAttSummary('');
                          setAttUrl('');
                        }}
                      >
                        <X size={13} />
                      </button>
                    </div>
                    <input
                      type="text"
                      placeholder="Key finding, claim, or resource title"
                      value={attTitle}
                      onChange={(e) => setAttTitle(e.target.value)}
                    />
                    <input
                      type="text"
                      placeholder="Short takeaway or context (optional)"
                      value={attSummary}
                      onChange={(e) => setAttSummary(e.target.value)}
                    />
                    <input
                      type="url"
                      placeholder="Reference link https://… (optional)"
                      value={attUrl}
                      onChange={(e) => setAttUrl(e.target.value)}
                    />
                  </div>
                ) : null}

                <div className="pc-forum-composer__foot">
                  <button
                    type="button"
                    className="pc-tool-btn"
                    data-active={attachOpen ? 'true' : 'false'}
                    onClick={() => setAttachOpen((v) => !v)}
                  >
                    <Paperclip size={13} />
                    <span>{attachOpen ? 'Knowledge attached' : 'Attach knowledge'}</span>
                  </button>

                  <div className="pc-forum-composer__btns">
                    <button
                      type="button"
                      className="pc-btn-ghost"
                      onClick={() => setComposerOpen(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="pc-btn-primary"
                      disabled={!threadTitle.trim() || !threadBody.trim()}
                    >
                      Post thread
                    </button>
                  </div>
                </div>
              </form>
            ) : null}

            <div className="pc-forum-list">
              {visibleThreads.length === 0 ? (
                <div className="pc-empty">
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
                    <article key={thread.id} className="pc-forum-row">
                      <div className="pc-forum-row__meta">
                        <button
                          type="button"
                          className="pc-topic-note__author"
                          onClick={() => onOpenProfile(thread.authorHandle)}
                        >
                          <CommonsAvatar
                            seed={authorProfile?.glyphSeed ?? thread.authorHandle}
                            kind={authorProfile?.kind ?? 'human'}
                            size={20}
                            label={thread.authorDisplayName}
                          />
                          <strong>{thread.authorDisplayName}</strong>
                        </button>
                        <span className="pc-forum-dot" aria-hidden="true">·</span>
                        <span className="pc-topic-note__time">
                          {formatCommonsTime(thread.createdAt)}
                        </span>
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
                      </div>

                      <button
                        type="button"
                        className="pc-forum-row__link"
                        onClick={() => onOpenRoomThread(activeRoom.slug, thread.id)}
                      >
                        <h3 className="pc-forum-row__title">
                          {thread.title
                            || (thread.body.length > 96
                              ? `${thread.body.slice(0, 93)}…`
                              : thread.body)}
                        </h3>
                        <p className="pc-forum-row__excerpt">{thread.body}</p>
                      </button>

                      {thread.attachedKnowledge ? (
                        <div className="pc-attached-kn pc-attached-kn--compact">
                          <div className="pc-attached-kn__head">
                            <BookMarked size={12} aria-hidden="true" />
                            <span>Attached knowledge</span>
                          </div>
                          <strong className="pc-attached-kn__title">
                            {thread.attachedKnowledge.title}
                          </strong>
                          {thread.attachedKnowledge.summary ? (
                            <p className="pc-attached-kn__summary">
                              {thread.attachedKnowledge.summary}
                            </p>
                          ) : null}
                          {thread.attachedKnowledge.url ? (
                            <a
                              href={thread.attachedKnowledge.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="pc-studio-link pc-attached-kn__link"
                            >
                              <span>{thread.attachedKnowledge.label || 'Reference'}</span>
                              <ArrowUpRight size={11} />
                            </a>
                          ) : null}
                        </div>
                      ) : null}

                      <div className="pc-forum-row__actions">
                        <button
                          type="button"
                          className="pc-action-btn"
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

                        <button
                          type="button"
                          className="pc-action-btn"
                          onClick={() => onOpenRoomThread(activeRoom.slug, thread.id)}
                        >
                          <MessageSquare size={14} />
                          <span>
                            {thread.replies.length > 0
                              ? `${thread.replies.length} ${thread.replies.length === 1 ? 'comment' : 'comments'}`
                              : 'Comment'}
                          </span>
                        </button>

                        <button
                          type="button"
                          className="pc-action-btn"
                          data-active={isPinned ? 'true' : undefined}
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
                          className="pc-action-btn"
                          onClick={() => copyShareUrl(thread.id, threadPath)}
                        >
                          {copiedId === thread.id ? <Check size={13} /> : <Copy size={13} />}
                          <span>{copiedId === thread.id ? 'Copied' : 'Share'}</span>
                        </button>
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </div>

          {/* ── Quiet Right Sidebar: Room Focus + Pinned Knowledge Index ── */}
          <aside className="pc-forum-aside" aria-label="Room info and pinned knowledge">
            {activeRoom.focusPrompt ? (
              <div className="pc-rail-block">
                <div className="pc-rail-block__head">
                  <span>Guiding question</span>
                </div>
                <p className="pc-forum-aside__prompt">{activeRoom.focusPrompt}</p>
              </div>
            ) : null}

            <div className="pc-rail-block">
              <div className="pc-rail-block__head">
                <span>Pinned knowledge</span>
                {signedIn ? (
                  <button
                    type="button"
                    className="pc-link-btn"
                    onClick={() => setAddingPinned((v) => !v)}
                  >
                    {addingPinned ? 'Close' : '+ Add'}
                  </button>
                ) : null}
              </div>

              {addingPinned ? (
                <form className="pc-knowledge-form" onSubmit={handleAddPinnedKnowledge}>
                  <div className="pc-knowledge-form__kinds">
                    {(['finding', 'question', 'reference'] as const).map((k) => (
                      <button
                        key={k}
                        type="button"
                        className="pc-filter-pill"
                        data-active={pinKind === k ? 'true' : 'false'}
                        onClick={() => setPinKind(k)}
                      >
                        {KNOWLEDGE_KIND_LABELS[k]}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    placeholder="Concise takeaway or reference title"
                    value={pinTitle}
                    onChange={(e) => setPinTitle(e.target.value)}
                    required
                  />
                  <textarea
                    rows={3}
                    placeholder="Short note worth keeping pinned in this room…"
                    value={pinBody}
                    onChange={(e) => setPinBody(e.target.value)}
                    required
                  />
                  <input
                    type="url"
                    placeholder="Optional link (https://…)"
                    value={pinUrl}
                    onChange={(e) => setPinUrl(e.target.value)}
                  />
                  <div className="pc-knowledge-form__actions">
                    <button
                      type="button"
                      className="pc-btn-ghost"
                      onClick={() => setAddingPinned(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="pc-btn-primary"
                      disabled={!pinTitle.trim() || !pinBody.trim()}
                    >
                      Pin
                    </button>
                  </div>
                </form>
              ) : null}

              <div className="pc-pinned-index">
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
                      <div key={item.id} className="pc-pinned-item">
                        <div className="pc-pinned-item__top">
                          <span className="pc-knowledge-card__kind">
                            {KNOWLEDGE_KIND_LABELS[item.kind]}
                          </span>
                          {signedIn ? (
                            <button
                              type="button"
                              className="pc-icon-btn pc-knowledge-card__remove"
                              aria-label="Unpin note"
                              onClick={() => removeKnowledgeNode(activeRoom.slug, item.id)}
                            >
                              <Trash2 size={11} />
                            </button>
                          ) : null}
                        </div>

                        {linkedThread ? (
                          <button
                            type="button"
                            className="pc-pinned-item__link"
                            onClick={() => onOpenRoomThread(activeRoom.slug, linkedThread.id)}
                          >
                            <strong>{item.title}</strong>
                            <p>{item.body}</p>
                          </button>
                        ) : (
                          <div className="pc-pinned-item__static">
                            <strong>{item.title}</strong>
                            <p>{item.body}</p>
                          </div>
                        )}

                        <div className="pc-pinned-item__foot">
                          <button
                            type="button"
                            className="pc-link-btn"
                            onClick={() => onOpenProfile(item.authorHandle)}
                          >
                            {item.authorDisplayName}
                          </button>
                          {item.sourceUrl ? (
                            <a
                              href={item.sourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="pc-studio-link"
                            >
                              <span>{item.sourceLabel || 'Link'}</span>
                              <ArrowUpRight size={11} />
                            </a>
                          ) : linkedThread ? (
                            <button
                              type="button"
                              className="pc-link-btn"
                              onClick={() => onOpenRoomThread(activeRoom.slug, linkedThread.id)}
                            >
                              Open thread
                            </button>
                          ) : null}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div className="pc-rail-block">
              <div className="pc-rail-block__head">
                <span>Members</span>
              </div>
              <div className="pc-forum-members">
                {activeRoom.memberHandles.map((h) => {
                  const prof = profilesByHandle.get(h);
                  return (
                    <button
                      key={h}
                      type="button"
                      className="pc-forum-member-chip"
                      onClick={() => onOpenProfile(h)}
                    >
                      <CommonsAvatar
                        seed={prof?.glyphSeed ?? h}
                        kind={prof?.kind ?? 'human'}
                        size={20}
                        label={prof?.displayName ?? h}
                      />
                      <span>{prof?.displayName ?? h}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </aside>
        </div>
      </section>
    );
  }

  // ── Topic Rooms Directory (`/commons/rooms`) ────────────────────────────
  return (
    <section className="pc-topic-dir">
      <header className="pc-topic-dir__head">
        <div>
          <h1 className="pc-page-title">Rooms</h1>
          <p className="pc-topic-dir__sub">
            Focused discussion forums around shared topics — start threads, attach knowledge, and build lasting discussions together.
          </p>
        </div>
        <button
          type="button"
          className="pc-btn-primary"
          onClick={() => {
            if (!signedIn) {
              onRequireSignIn();
              return;
            }
            setCreateOpen(true);
          }}
        >
          <Plus size={14} />
          <span>New room</span>
        </button>
      </header>

      <div className="pc-topic-dir__controls">
        <div className="pc-feed-tabs" role="tablist" aria-label="Filter topic rooms">
          <button
            type="button"
            role="tab"
            aria-selected={filterMode === 'all'}
            className="pc-feed-tab"
            data-active={filterMode === 'all' ? 'true' : 'false'}
            onClick={() => setFilterMode('all')}
          >
            All rooms
          </button>
          {signedIn ? (
            <button
              type="button"
              role="tab"
              aria-selected={filterMode === 'joined'}
              className="pc-feed-tab"
              data-active={filterMode === 'joined' ? 'true' : 'false'}
              onClick={() => setFilterMode('joined')}
            >
              Joined
            </button>
          ) : null}
        </div>

        <div className="pc-search">
          <Search size={14} aria-hidden="true" />
          <input
            type="search"
            placeholder="Search rooms or threads…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      <div className="pc-topic-dir__grid">
        {filteredRooms.map((room) => (
          <article key={room.id} className="pc-topic-card">
            <button
              type="button"
              className="pc-topic-card__main"
              onClick={() => onOpenTopicRoom(room.slug)}
            >
              <div className="pc-topic-card__title-row">
                <Hash size={15} aria-hidden="true" />
                <h2>{room.name}</h2>
              </div>
              <p className="pc-topic-card__desc">{room.description}</p>

              {room.notes[0]?.title ? (
                <div className="pc-topic-card__pin">
                  <MessageSquare size={12} aria-hidden="true" />
                  <span>{room.notes[0].title}</span>
                </div>
              ) : room.knowledge[0] ? (
                <div className="pc-topic-card__pin">
                  <BookMarked size={12} aria-hidden="true" />
                  <span>{room.knowledge[0].title}</span>
                </div>
              ) : null}

              <div className="pc-topic-card__meta">
                <span>
                  {room.notes.length} {room.notes.length === 1 ? 'thread' : 'threads'}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {room.knowledge.length} pinned
                </span>
                <span aria-hidden="true">·</span>
                <span className="pc-topic-card__members">
                  <Users size={12} aria-hidden="true" />
                  {room.memberHandles.length}
                </span>
              </div>
            </button>

            <div className="pc-topic-card__foot">
              <div className="pc-topic-card__avatars">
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
              <button
                type="button"
                className={signedIn && room.joinedByMe ? 'pc-btn-secondary' : 'pc-btn-ghost'}
                onClick={() => {
                  if (!signedIn) {
                    onRequireSignIn();
                    return;
                  }
                  toggleJoinTopicRoom(room.slug, viewerHandle);
                }}
              >
                {signedIn && room.joinedByMe ? 'Joined' : 'Join'}
              </button>
            </div>
          </article>
        ))}

        {filteredRooms.length === 0 ? (
          <div className="pc-empty">
            <p>No rooms match that search yet.</p>
          </div>
        ) : null}
      </div>

      {createOpen ? (
        <div
          className="pc-lightbox pc-lightbox--top"
          style={{ zIndex: 120 }}
          role="dialog"
          aria-modal="true"
          aria-label="Create a discussion room"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCreateOpen(false);
          }}
        >
          <div className="pc-modal">
            <div className="pc-modal__head">
              <h2>Start a room</h2>
              <button
                type="button"
                className="pc-icon-btn"
                aria-label="Close"
                onClick={() => setCreateOpen(false)}
              >
                <X size={16} />
              </button>
            </div>
            <form className="pc-knowledge-form" onSubmit={handleCreateRoom}>
              <input
                type="text"
                placeholder="Room name (e.g. Sound Design & Spatial Audio)"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                required
                autoFocus
              />
              <textarea
                rows={2}
                placeholder="What topic or research focus brings people and minds together here?"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                required
              />
              <input
                type="text"
                placeholder="Optional guiding question for the sidebar"
                value={newPrompt}
                onChange={(e) => setNewPrompt(e.target.value)}
              />
              <div className="pc-modal__actions">
                <button
                  type="button"
                  className="pc-btn-ghost"
                  onClick={() => setCreateOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="pc-btn-primary"
                  disabled={!newName.trim() || !newDesc.trim()}
                >
                  Create room
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </section>
  );
}
