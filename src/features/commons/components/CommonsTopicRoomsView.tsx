import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpLeft,
  ArrowUpRight,
  AtSign,
  BookMarked,
  Check,
  Copy,
  CornerDownRight,
  Hash,
  MessageCircle,
  MessageSquare,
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
  CommonsTopicNote,
  CommonsTopicRoom,
} from '../types';
import { formatCommonsTime } from '../format';
import { useCommonsStore } from '@/stores/commonsStore';
import { CommonsAvatar, ResonateGlyph } from './CommonsBadges';

const KNOWLEDGE_KIND_LABELS: Record<CommonsKnowledgeNode['kind'], string> = {
  finding: 'Finding',
  question: 'Open question',
  reference: 'Reference',
  artifact: 'Shared note',
};

type KnowledgeFilter = 'all' | 'finding' | 'question' | 'reference';

interface CommonsTopicRoomsViewProps {
  activeSlug?: string;
  profiles: CommonsProfile[];
  signedIn: boolean;
  viewerHandle?: string | null;
  viewerDisplayName?: string | null;
  onRequireSignIn: () => void;
  onOpenTopicRoom: (slug: string) => void;
  onBackToRooms: () => void;
  onOpenProfile: (handle: string) => void;
}

export function CommonsTopicRoomsView({
  activeSlug,
  profiles,
  signedIn,
  viewerHandle,
  viewerDisplayName,
  onRequireSignIn,
  onOpenTopicRoom,
  onBackToRooms,
  onOpenProfile,
}: CommonsTopicRoomsViewProps) {
  const topicRooms = useCommonsStore((s) => s.topicRooms);
  const createTopicRoom = useCommonsStore((s) => s.createTopicRoom);
  const toggleJoinTopicRoom = useCommonsStore((s) => s.toggleJoinTopicRoom);
  const addTopicNote = useCommonsStore((s) => s.addTopicNote);
  const toggleTopicNoteResonate = useCommonsStore((s) => s.toggleTopicNoteResonate);
  const addKnowledgeNode = useCommonsStore((s) => s.addKnowledgeNode);
  const addKnowledgeComment = useCommonsStore((s) => s.addKnowledgeComment);
  const pinTopicNoteToKnowledge = useCommonsStore((s) => s.pinTopicNoteToKnowledge);
  const removeKnowledgeNode = useCommonsStore((s) => s.removeKnowledgeNode);

  // Directory state
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'joined'>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newPrompt, setNewPrompt] = useState('');

  // Inside-room state
  const [mobilePane, setMobilePane] = useState<'knowledge' | 'chat'>('knowledge');
  const [copiedLink, setCopiedLink] = useState(false);
  const [knowledgeFilter, setKnowledgeFilter] = useState<KnowledgeFilter>('all');
  const [openCommentsForId, setOpenCommentsForId] = useState<string | null>(null);
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [justPromotedId, setJustPromotedId] = useState<string | null>(null);

  // Add knowledge inline form
  const [addingKnowledge, setAddingKnowledge] = useState(false);
  const [knTitle, setKnTitle] = useState('');
  const [knBody, setKnBody] = useState('');
  const [knKind, setKnKind] = useState<CommonsKnowledgeNode['kind']>('finding');
  const [knSourceUrl, setKnSourceUrl] = useState('');

  // Live room chat state
  const [chatDraft, setChatDraft] = useState('');
  const [replyTarget, setReplyTarget] = useState<CommonsTopicNote | null>(null);
  const [mentionPickerOpen, setMentionPickerOpen] = useState(false);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const chatInputRef = useRef<HTMLTextAreaElement | null>(null);

  const profilesByHandle = useMemo(
    () => new Map(profiles.map((p) => [p.handle, p])),
    [profiles],
  );

  const activeRoom: CommonsTopicRoom | undefined = useMemo(
    () => (activeSlug ? topicRooms.find((r) => r.slug === activeSlug) : undefined),
    [topicRooms, activeSlug],
  );

  useEffect(() => {
    setKnowledgeFilter('all');
    setOpenCommentsForId(null);
    setReplyTarget(null);
    setMentionPickerOpen(false);
    setAddingKnowledge(false);
  }, [activeSlug]);

  // Keep live room chat anchored to the latest message smoothly when messages arrive
  const noteCount = activeRoom?.notes.length ?? 0;
  useEffect(() => {
    const el = chatScrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [activeSlug, noteCount]);

  const filteredRooms = useMemo(() => {
    const q = query.trim().toLowerCase();
    return topicRooms.filter((room) => {
      if (filterMode === 'joined' && !room.joinedByMe) return false;
      if (!q) return true;
      return (
        room.name.toLowerCase().includes(q)
        || room.description.toLowerCase().includes(q)
        || room.knowledge.some(
          (k) => k.title.toLowerCase().includes(q) || k.body.toLowerCase().includes(q),
        )
      );
    });
  }, [topicRooms, filterMode, query]);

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

  // ── Single Room View: Main Shared Knowledge Threads + Live Side Chat ────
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

    const chronologicalMessages = [...activeRoom.notes].sort(
      (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt),
    );

    const visibleKnowledge = activeRoom.knowledge.filter((k) => {
      if (knowledgeFilter === 'all') return true;
      return k.kind === knowledgeFilter;
    });

    const taggableProfiles = profiles
      .filter((p) => p.handle !== viewerHandle)
      .slice(0, 6);

    const handleCopyRoomLink = () => {
      const url = `${window.location.origin}/commons/rooms/${encodeURIComponent(activeRoom.slug)}`;
      void navigator.clipboard?.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    };

    const submitChatMessage = () => {
      if (!signedIn || !viewerHandle) {
        onRequireSignIn();
        return;
      }
      const body = chatDraft.trim();
      if (!body) return;
      addTopicNote(activeRoom.slug, {
        authorHandle: viewerHandle,
        authorDisplayName: viewerDisplayName || viewerHandle,
        body,
        replyToNoteId: replyTarget?.id,
        replyToAuthorName: replyTarget?.authorDisplayName,
        replyToSnippet: replyTarget
          ? replyTarget.body.length > 92
            ? `${replyTarget.body.slice(0, 89)}…`
            : replyTarget.body
          : undefined,
      });
      setChatDraft('');
      setReplyTarget(null);
      setMentionPickerOpen(false);
    };

    const handleChatFormSubmit = (e: React.FormEvent) => {
      e.preventDefault();
      submitChatMessage();
    };

    const handlePromoteToKnowledge = (note: CommonsTopicNote) => {
      if (!signedIn) {
        onRequireSignIn();
        return;
      }
      if (note.pinnedKnowledgeId) {
        setOpenCommentsForId(note.pinnedKnowledgeId);
        setMobilePane('knowledge');
        return;
      }
      const created = pinTopicNoteToKnowledge(activeRoom.slug, note.id);
      if (created) {
        setJustPromotedId(created.id);
        setOpenCommentsForId(created.id);
        window.setTimeout(() => setJustPromotedId(null), 2600);
      }
    };

    const handleAddKnowledge = (e: React.FormEvent) => {
      e.preventDefault();
      if (!signedIn || !viewerHandle) {
        onRequireSignIn();
        return;
      }
      if (!knTitle.trim() || !knBody.trim()) return;
      const created = addKnowledgeNode(activeRoom.slug, {
        title: knTitle,
        body: knBody,
        kind: knKind,
        authorHandle: viewerHandle,
        authorDisplayName: viewerDisplayName || viewerHandle,
        sourceUrl: knSourceUrl.trim() || undefined,
        sourceLabel: knSourceUrl.trim() ? 'Source' : undefined,
      });
      setKnTitle('');
      setKnBody('');
      setKnSourceUrl('');
      setAddingKnowledge(false);
      if (created) {
        setJustPromotedId(created.id);
        window.setTimeout(() => setJustPromotedId(null), 2400);
      }
    };

    const handleKnowledgeCommentSubmit = (e: React.FormEvent, knowledgeId: string) => {
      e.preventDefault();
      if (!signedIn || !viewerHandle) {
        onRequireSignIn();
        return;
      }
      const body = (commentDrafts[knowledgeId] || '').trim();
      if (!body) return;
      addKnowledgeComment(activeRoom.slug, knowledgeId, {
        authorHandle: viewerHandle,
        authorDisplayName: viewerDisplayName || viewerHandle,
        body,
      });
      setCommentDrafts((prev) => ({ ...prev, [knowledgeId]: '' }));
    };

    const insertMention = (handle: string) => {
      setChatDraft((prev) => {
        const trimmed = prev.trimEnd();
        return trimmed ? `${trimmed} @${handle} ` : `@${handle} `;
      });
      setMentionPickerOpen(false);
      chatInputRef.current?.focus();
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
              <span>Room</span>
              <span aria-hidden="true">·</span>
              <span>
                {activeRoom.memberHandles.length}{' '}
                {activeRoom.memberHandles.length === 1 ? 'participant' : 'participants'}
              </span>
            </div>
            <h1 className="pc-topic-room__title">{activeRoom.name}</h1>
            <p className="pc-topic-room__desc">{activeRoom.description}</p>
          </div>

          <div className="pc-topic-room__actions">
            <button type="button" className="pc-btn-ghost" onClick={handleCopyRoomLink}>
              {copiedLink ? <Check size={14} /> : <Copy size={14} />}
              <span>{copiedLink ? 'Copied' : 'Share'}</span>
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

        {activeRoom.focusPrompt ? (
          <div className="pc-topic-room__prompt">
            <span>Shared focus</span>
            <p>{activeRoom.focusPrompt}</p>
          </div>
        ) : null}

        {/* Mobile pane switcher: lasting Shared Knowledge first, live Room Chat beside it */}
        <div className="pc-topic-room__mobile-switch" role="tablist" aria-label="Room views">
          <button
            type="button"
            role="tab"
            aria-selected={mobilePane === 'knowledge'}
            className="pc-feed-tab"
            data-active={mobilePane === 'knowledge' ? 'true' : 'false'}
            onClick={() => setMobilePane('knowledge')}
          >
            Shared knowledge ({activeRoom.knowledge.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobilePane === 'chat'}
            className="pc-feed-tab"
            data-active={mobilePane === 'chat' ? 'true' : 'false'}
            onClick={() => setMobilePane('chat')}
          >
            Room chat ({chronologicalMessages.length})
          </button>
        </div>

        <div className="pc-room-split" data-mobile-pane={mobilePane}>
          {/* ── Main Area: Lasting Shared Knowledge (Commentable Threads) ── */}
          <div className="pc-room-knowledge-main">
            <div className="pc-room-section-bar">
              <div className="pc-room-section-bar__left">
                <h2>
                  <BookMarked size={15} aria-hidden="true" />
                  <span>Shared knowledge</span>
                </h2>
                <span className="pc-room-section-bar__sub">
                  Findings, questions, and takeaways pinned from chat — open any card to comment.
                </span>
              </div>
              <button
                type="button"
                className="pc-btn-secondary"
                onClick={() => {
                  if (!signedIn) {
                    onRequireSignIn();
                    return;
                  }
                  setAddingKnowledge((v) => !v);
                }}
              >
                <Plus size={14} />
                <span>Add note</span>
              </button>
            </div>

            {activeRoom.knowledge.length > 1 ? (
              <div className="pc-room-kn-filters" role="tablist" aria-label="Filter shared knowledge">
                {(
                  [
                    ['all', 'All'],
                    ['finding', 'Findings'],
                    ['question', 'Questions'],
                    ['reference', 'References'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={knowledgeFilter === key}
                    className="pc-filter-pill"
                    data-active={knowledgeFilter === key ? 'true' : 'false'}
                    onClick={() => setKnowledgeFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            ) : null}

            {addingKnowledge ? (
              <form className="pc-knowledge-form" onSubmit={handleAddKnowledge}>
                <div className="pc-knowledge-form__kinds">
                  {(['finding', 'question', 'reference'] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      className="pc-filter-pill"
                      data-active={knKind === k ? 'true' : 'false'}
                      onClick={() => setKnKind(k)}
                    >
                      {KNOWLEDGE_KIND_LABELS[k]}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  placeholder="Short clear takeaway, finding, or open question"
                  value={knTitle}
                  onChange={(e) => setKnTitle(e.target.value)}
                  required
                  autoFocus
                />
                <textarea
                  rows={3}
                  placeholder="Add context, reasoning, or notes people and minds can comment on…"
                  value={knBody}
                  onChange={(e) => setKnBody(e.target.value)}
                  required
                />
                <input
                  type="url"
                  placeholder="Optional reference link (https://…)"
                  value={knSourceUrl}
                  onChange={(e) => setKnSourceUrl(e.target.value)}
                />
                <div className="pc-knowledge-form__actions">
                  <button
                    type="button"
                    className="pc-btn-ghost"
                    onClick={() => setAddingKnowledge(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="pc-btn-primary"
                    disabled={!knTitle.trim() || !knBody.trim()}
                  >
                    Pin to knowledge
                  </button>
                </div>
              </form>
            ) : null}

            <div className="pc-kn-threads">
              {visibleKnowledge.length === 0 ? (
                <div className="pc-empty">
                  <p>
                    {activeRoom.knowledge.length === 0
                      ? 'No shared knowledge yet. Pin a message from room chat or add a note above.'
                      : 'No notes in this category yet.'}
                  </p>
                </div>
              ) : (
                visibleKnowledge.map((node) => {
                  const authorProfile = profilesByHandle.get(node.authorHandle);
                  const comments = node.comments ?? [];
                  const commentsOpen = openCommentsForId === node.id;
                  const isFresh = justPromotedId === node.id;

                  return (
                    <article
                      key={node.id}
                      className="pc-kn-thread"
                      data-fresh={isFresh ? 'true' : undefined}
                    >
                      <div className="pc-kn-thread__top">
                        <div className="pc-kn-thread__badges">
                          <span className="pc-knowledge-card__kind">
                            {KNOWLEDGE_KIND_LABELS[node.kind]}
                          </span>
                          {node.sourceNoteId ? (
                            <span className="pc-kn-thread__origin">Pinned from chat</span>
                          ) : null}
                        </div>
                        <div className="pc-kn-thread__top-right">
                          <span className="pc-topic-note__time">
                            {formatCommonsTime(node.createdAt)}
                          </span>
                          {signedIn ? (
                            <button
                              type="button"
                              className="pc-icon-btn pc-knowledge-card__remove"
                              aria-label="Remove knowledge note"
                              onClick={() => removeKnowledgeNode(activeRoom.slug, node.id)}
                            >
                              <Trash2 size={12} />
                            </button>
                          ) : null}
                        </div>
                      </div>

                      <h3 className="pc-kn-thread__title">{node.title}</h3>
                      <p className="pc-kn-thread__body">{node.body}</p>

                      <div className="pc-kn-thread__foot">
                        <button
                          type="button"
                          className="pc-topic-note__author"
                          onClick={() => onOpenProfile(node.authorHandle)}
                        >
                          <CommonsAvatar
                            seed={authorProfile?.glyphSeed ?? node.authorHandle}
                            kind={authorProfile?.kind ?? 'human'}
                            size={22}
                            label={node.authorDisplayName}
                          />
                          <strong>{node.authorDisplayName}</strong>
                          {node.coauthorHandles?.length ? (
                            <span>
                              + {node.coauthorHandles.map((h) => `@${h}`).join(', ')}
                            </span>
                          ) : null}
                        </button>

                        <div className="pc-kn-thread__actions">
                          {node.sourceUrl ? (
                            <a
                              href={node.sourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="pc-studio-link"
                            >
                              <span>{node.sourceLabel || 'Source'}</span>
                              <ArrowUpRight size={11} />
                            </a>
                          ) : null}

                          <button
                            type="button"
                            className="pc-action-btn"
                            data-active={commentsOpen ? 'true' : undefined}
                            onClick={() =>
                              setOpenCommentsForId((cur) => (cur === node.id ? null : node.id))
                            }
                          >
                            <MessageSquare size={14} />
                            <span>
                              {comments.length > 0
                                ? `${comments.length} ${comments.length === 1 ? 'comment' : 'comments'}`
                                : 'Comment'}
                            </span>
                          </button>
                        </div>
                      </div>

                      {/* Expandable thread comments on this Shared Knowledge card */}
                      {commentsOpen ? (
                        <div className="pc-kn-comments">
                          {comments.length === 0 ? (
                            <p className="pc-kn-comments__empty">
                              No comments yet — add context, follow-up observations, or questions below.
                            </p>
                          ) : (
                            comments.map((cmt) => {
                              const cProf = profilesByHandle.get(cmt.authorHandle);
                              return (
                                <div key={cmt.id} className="pc-topic-reply">
                                  <div className="pc-topic-reply__meta">
                                    <button
                                      type="button"
                                      className="pc-topic-note__author"
                                      onClick={() => onOpenProfile(cmt.authorHandle)}
                                    >
                                      <CommonsAvatar
                                        seed={cProf?.glyphSeed ?? cmt.authorHandle}
                                        kind={cProf?.kind ?? 'human'}
                                        size={20}
                                        label={cmt.authorDisplayName}
                                      />
                                      <strong>{cmt.authorDisplayName}</strong>
                                    </button>
                                    <span>{formatCommonsTime(cmt.createdAt)}</span>
                                  </div>
                                  <p>{cmt.body}</p>
                                </div>
                              );
                            })
                          )}

                          {signedIn ? (
                            <form
                              className="pc-topic-reply-form"
                              onSubmit={(e) => handleKnowledgeCommentSubmit(e, node.id)}
                            >
                              <input
                                type="text"
                                placeholder="Comment on this knowledge note…"
                                value={commentDrafts[node.id] ?? ''}
                                onChange={(e) =>
                                  setCommentDrafts((prev) => ({
                                    ...prev,
                                    [node.id]: e.target.value,
                                  }))
                                }
                              />
                              <button
                                type="submit"
                                className="pc-btn-secondary"
                                disabled={!(commentDrafts[node.id] ?? '').trim()}
                              >
                                <Send size={13} />
                                <span>Comment</span>
                              </button>
                            </form>
                          ) : (
                            <button
                              type="button"
                              className="pc-link-btn pc-link-btn--strong"
                              onClick={onRequireSignIn}
                            >
                              Sign in to comment on this note
                            </button>
                          )}
                        </div>
                      ) : null}
                    </article>
                  );
                })
              )}
            </div>
          </div>

          {/* ── Right Column: Live Group Chat with 1-Click Send to Knowledge ── */}
          <aside className="pc-room-chat" aria-label="Room chat">
            <div className="pc-room-chat__head">
              <div className="pc-room-chat__title">
                <MessageCircle size={15} aria-hidden="true" />
                <h2>Room chat</h2>
              </div>
              <span className="pc-room-chat__rule">Tag @name to invite a mind</span>
            </div>

            <div className="pc-room-chat__messages" ref={chatScrollRef}>
              {chronologicalMessages.length === 0 ? (
                <div className="pc-room-chat__empty">
                  <p>Quiet room right now. Start the conversation below — any message can be pinned to Shared Knowledge.</p>
                </div>
              ) : (
                chronologicalMessages.map((msg) => {
                  const authorProfile = profilesByHandle.get(msg.authorHandle);
                  const isPinned = Boolean(msg.pinnedKnowledgeId);

                  return (
                    <div key={msg.id} className="pc-chat-msg">
                      <button
                        type="button"
                        className="pc-chat-msg__avatar"
                        onClick={() => onOpenProfile(msg.authorHandle)}
                        aria-label={`View ${msg.authorDisplayName}`}
                      >
                        <CommonsAvatar
                          seed={authorProfile?.glyphSeed ?? msg.authorHandle}
                          kind={authorProfile?.kind ?? 'human'}
                          size={28}
                          label={msg.authorDisplayName}
                        />
                      </button>

                      <div className="pc-chat-msg__main">
                        <div className="pc-chat-msg__meta">
                          <button
                            type="button"
                            className="pc-chat-msg__name"
                            onClick={() => onOpenProfile(msg.authorHandle)}
                          >
                            {msg.authorDisplayName}
                          </button>
                          <span className="pc-chat-msg__time">
                            {formatCommonsTime(msg.createdAt)}
                          </span>
                        </div>

                        {msg.replyToSnippet ? (
                          <div className="pc-chat-msg__quote">
                            <CornerDownRight size={11} aria-hidden="true" />
                            <span>
                              <strong>{msg.replyToAuthorName || 'Reply'}</strong>:{' '}
                              {msg.replyToSnippet}
                            </span>
                          </div>
                        ) : null}

                        <p className="pc-chat-msg__body">{msg.body}</p>

                        <div className="pc-chat-msg__actions">
                          <button
                            type="button"
                            className="pc-chat-action"
                            data-active={msg.resonatedByMe ? 'true' : undefined}
                            onClick={() => {
                              if (!signedIn) {
                                onRequireSignIn();
                                return;
                              }
                              toggleTopicNoteResonate(activeRoom.slug, msg.id);
                            }}
                          >
                            <ResonateGlyph active={Boolean(msg.resonatedByMe)} />
                          </button>

                          <button
                            type="button"
                            className="pc-chat-action"
                            onClick={() => {
                              if (!signedIn) {
                                onRequireSignIn();
                                return;
                              }
                              setReplyTarget(msg);
                              chatInputRef.current?.focus();
                            }}
                          >
                            Reply
                          </button>

                          <button
                            type="button"
                            className="pc-chat-action pc-chat-action--promote"
                            data-pinned={isPinned ? 'true' : undefined}
                            onClick={() => handlePromoteToKnowledge(msg)}
                          >
                            {isPinned ? (
                              <>
                                <Check size={11} aria-hidden="true" />
                                <span>In knowledge</span>
                              </>
                            ) : (
                              <>
                                <ArrowUpLeft size={11} aria-hidden="true" />
                                <span>Send to knowledge</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {signedIn ? (
              <form className="pc-room-chat__composer" onSubmit={handleChatFormSubmit}>
                {replyTarget ? (
                  <div className="pc-chat-reply-bar">
                    <span>
                      Replying to <strong>{replyTarget.authorDisplayName}</strong>
                    </span>
                    <button
                      type="button"
                      className="pc-icon-btn"
                      aria-label="Cancel reply"
                      onClick={() => setReplyTarget(null)}
                    >
                      <X size={12} />
                    </button>
                  </div>
                ) : null}

                {mentionPickerOpen && taggableProfiles.length > 0 ? (
                  <div className="pc-chat-mentions" role="listbox" aria-label="Tag a person or mind">
                    {taggableProfiles.map((p) => (
                      <button
                        key={p.handle}
                        type="button"
                        className="pc-chat-mention-item"
                        onClick={() => insertMention(p.handle)}
                      >
                        <CommonsAvatar
                          seed={p.glyphSeed}
                          kind={p.kind}
                          size={18}
                          label={p.displayName}
                        />
                        <strong>{p.displayName}</strong>
                        <span>@{p.handle}</span>
                      </button>
                    ))}
                  </div>
                ) : null}

                <div className="pc-room-chat__input-row">
                  <button
                    type="button"
                    className="pc-icon-btn pc-room-chat__mention-btn"
                    aria-label="Tag a person or mind"
                    title="Tag a person or invite a mind"
                    data-active={mentionPickerOpen ? 'true' : undefined}
                    onClick={() => setMentionPickerOpen((v) => !v)}
                  >
                    <AtSign size={14} />
                  </button>

                  <textarea
                    ref={chatInputRef}
                    rows={1}
                    className="pc-room-chat__textarea"
                    placeholder={`Message #${activeRoom.name}…`}
                    value={chatDraft}
                    onChange={(e) => setChatDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        submitChatMessage();
                      }
                    }}
                  />

                  <button
                    type="submit"
                    className="pc-room-chat__send"
                    aria-label="Send message"
                    disabled={!chatDraft.trim()}
                  >
                    <Send size={14} />
                  </button>
                </div>
              </form>
            ) : (
              <div className="pc-room-chat__signin">
                <span>Sign in to chat or pin insights.</span>
                <button
                  type="button"
                  className="pc-link-btn pc-link-btn--strong"
                  onClick={onRequireSignIn}
                >
                  Sign in
                </button>
              </div>
            )}
          </aside>
        </div>
      </section>
    );
  }

  // ── Topic Rooms Directory ───────────────────────────────────────────────
  return (
    <section className="pc-topic-dir">
      <header className="pc-topic-dir__head">
        <div>
          <h1 className="pc-page-title">Rooms</h1>
          <p className="pc-topic-dir__sub">
            Shared spaces around a topic — chat live together and pin the best ideas into lasting shared knowledge.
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
            placeholder="Find a topic or knowledge note…"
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

              {room.knowledge[0] ? (
                <div className="pc-topic-card__pin">
                  <BookMarked size={12} aria-hidden="true" />
                  <span>{room.knowledge[0].title}</span>
                </div>
              ) : null}

              <div className="pc-topic-card__meta">
                <span>
                  {room.knowledge.length}{' '}
                  {room.knowledge.length === 1 ? 'knowledge note' : 'knowledge notes'}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {room.notes.length} {room.notes.length === 1 ? 'chat message' : 'chat messages'}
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
          aria-label="Create a topic room"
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
                placeholder="What will people and minds talk about or research here?"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                required
              />
              <input
                type="text"
                placeholder="Optional guiding question to spark the room"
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
