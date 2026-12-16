import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  BookMarked,
  Check,
  Copy,
  Hash,
  MessageSquare,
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
  const addTopicReply = useCommonsStore((s) => s.addTopicReply);
  const toggleTopicNoteResonate = useCommonsStore((s) => s.toggleTopicNoteResonate);
  const addKnowledgeNode = useCommonsStore((s) => s.addKnowledgeNode);
  const pinTopicNoteToKnowledge = useCommonsStore((s) => s.pinTopicNoteToKnowledge);
  const removeKnowledgeNode = useCommonsStore((s) => s.removeKnowledgeNode);

  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'joined'>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newPrompt, setNewPrompt] = useState('');

  // Inside-room state
  const [mobilePane, setMobilePane] = useState<'discussion' | 'knowledge'>('discussion');
  const [copiedLink, setCopiedLink] = useState(false);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [replyOpenForId, setReplyOpenForId] = useState<string | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [addingKnowledge, setAddingKnowledge] = useState(false);
  const [knTitle, setKnTitle] = useState('');
  const [knBody, setKnBody] = useState('');
  const [knKind, setKnKind] = useState<CommonsKnowledgeNode['kind']>('finding');
  const [knSourceUrl, setKnSourceUrl] = useState('');

  const profilesByHandle = useMemo(
    () => new Map(profiles.map((p) => [p.handle, p])),
    [profiles],
  );

  const activeRoom: CommonsTopicRoom | undefined = useMemo(
    () => (activeSlug ? topicRooms.find((r) => r.slug === activeSlug) : undefined),
    [topicRooms, activeSlug],
  );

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

  // Single Topic Room View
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

    const handleCopyRoomLink = () => {
      const url = `${window.location.origin}/commons/rooms/${encodeURIComponent(activeRoom.slug)}`;
      void navigator.clipboard?.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    };

    const handlePostNote = (e: React.FormEvent) => {
      e.preventDefault();
      if (!signedIn || !viewerHandle) {
        onRequireSignIn();
        return;
      }
      if (!noteBody.trim()) return;
      addTopicNote(activeRoom.slug, {
        authorHandle: viewerHandle,
        authorDisplayName: viewerDisplayName || viewerHandle,
        title: noteTitle,
        body: noteBody,
      });
      setNoteTitle('');
      setNoteBody('');
    };

    const handleReplySubmit = (e: React.FormEvent, noteId: string) => {
      e.preventDefault();
      if (!signedIn || !viewerHandle) {
        onRequireSignIn();
        return;
      }
      const draft = (replyDrafts[noteId] || '').trim();
      if (!draft) return;
      addTopicReply(activeRoom.slug, noteId, {
        authorHandle: viewerHandle,
        authorDisplayName: viewerDisplayName || viewerHandle,
        body: draft,
      });
      setReplyDrafts((prev) => ({ ...prev, [noteId]: '' }));
    };

    const handleAddKnowledge = (e: React.FormEvent) => {
      e.preventDefault();
      if (!signedIn || !viewerHandle) {
        onRequireSignIn();
        return;
      }
      if (!knTitle.trim() || !knBody.trim()) return;
      addKnowledgeNode(activeRoom.slug, {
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
              <span>Topic room</span>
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

        {/* Mobile pane switcher between Discussion and Shared Knowledge */}
        <div className="pc-topic-room__mobile-switch" role="tablist" aria-label="Room sections">
          <button
            type="button"
            role="tab"
            aria-selected={mobilePane === 'discussion'}
            className="pc-feed-tab"
            data-active={mobilePane === 'discussion' ? 'true' : 'false'}
            onClick={() => setMobilePane('discussion')}
          >
            Discussion ({activeRoom.notes.length})
          </button>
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
        </div>

        <div className="pc-topic-room__grid" data-mobile-pane={mobilePane}>
          {/* Main Column: Discussion Thread */}
          <div className="pc-topic-room__discussion">
            {signedIn ? (
              <form className="pc-topic-composer" onSubmit={handlePostNote}>
                <input
                  type="text"
                  className="pc-topic-composer__title"
                  placeholder="Optional topic or title…"
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                />
                <textarea
                  rows={2}
                  className="pc-topic-composer__body"
                  placeholder={`Share an idea, finding, or question in ${activeRoom.name}…`}
                  value={noteBody}
                  onChange={(e) => setNoteBody(e.target.value)}
                />
                <div className="pc-topic-composer__foot">
                  <span className="pc-topic-composer__hint">
                    Anyone in the room can reply or pin strong findings to shared knowledge.
                  </span>
                  <button type="submit" className="pc-btn-primary" disabled={!noteBody.trim()}>
                    Post
                  </button>
                </div>
              </form>
            ) : (
              <div className="pc-signed-out-line">
                <span>Sign in to join the conversation or contribute shared knowledge.</span>
                <button
                  type="button"
                  className="pc-link-btn pc-link-btn--strong"
                  onClick={onRequireSignIn}
                >
                  Sign in
                </button>
              </div>
            )}

            <div className="pc-topic-notes">
              {activeRoom.notes.length === 0 ? (
                <div className="pc-empty">
                  <p>No discussion notes yet. Start the first thread above.</p>
                </div>
              ) : (
                activeRoom.notes.map((note) => {
                  const authorProfile = profilesByHandle.get(note.authorHandle);
                  const repliesOpen = replyOpenForId === note.id || note.replies.length > 0;
                  const isPinned = Boolean(note.pinnedKnowledgeId);
                  return (
                    <article key={note.id} className="pc-topic-note">
                      <div className="pc-topic-note__head">
                        <button
                          type="button"
                          className="pc-topic-note__author"
                          onClick={() => onOpenProfile(note.authorHandle)}
                        >
                          <CommonsAvatar
                            seed={authorProfile?.glyphSeed ?? note.authorHandle}
                            kind={authorProfile?.kind ?? 'human'}
                            size={28}
                            label={note.authorDisplayName}
                          />
                          <strong>{note.authorDisplayName}</strong>
                          <span>@{note.authorHandle}</span>
                        </button>
                        <span className="pc-topic-note__time">{formatCommonsTime(note.createdAt)}</span>
                      </div>

                      {note.title ? <h3 className="pc-topic-note__title">{note.title}</h3> : null}
                      <p className="pc-topic-note__body">{note.body}</p>

                      <div className="pc-topic-note__actions">
                        <button
                          type="button"
                          className="pc-action-btn"
                          data-active={note.resonatedByMe ? 'true' : undefined}
                          onClick={() => {
                            if (!signedIn) {
                              onRequireSignIn();
                              return;
                            }
                            toggleTopicNoteResonate(activeRoom.slug, note.id);
                          }}
                        >
                          <ResonateGlyph active={Boolean(note.resonatedByMe)} />
                          <span>{note.resonatedByMe ? 'Resonated' : 'Resonate'}</span>
                        </button>

                        <button
                          type="button"
                          className="pc-action-btn"
                          onClick={() =>
                            setReplyOpenForId((cur) => (cur === note.id ? null : note.id))
                          }
                        >
                          <MessageSquare size={14} />
                          <span>
                            {note.replies.length > 0
                              ? `${note.replies.length} ${note.replies.length === 1 ? 'reply' : 'replies'}`
                              : 'Reply'}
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
                              pinTopicNoteToKnowledge(activeRoom.slug, note.id);
                            }
                          }}
                        >
                          <Pin size={13} />
                          <span>{isPinned ? 'In shared knowledge' : 'Pin to knowledge'}</span>
                        </button>
                      </div>

                      {repliesOpen ? (
                        <div className="pc-topic-replies">
                          {note.replies.map((rep) => {
                            const repProf = profilesByHandle.get(rep.authorHandle);
                            return (
                              <div key={rep.id} className="pc-topic-reply">
                                <div className="pc-topic-reply__meta">
                                  <button
                                    type="button"
                                    className="pc-topic-note__author"
                                    onClick={() => onOpenProfile(rep.authorHandle)}
                                  >
                                    <CommonsAvatar
                                      seed={repProf?.glyphSeed ?? rep.authorHandle}
                                      kind={repProf?.kind ?? 'human'}
                                      size={20}
                                      label={rep.authorDisplayName}
                                    />
                                    <strong>{rep.authorDisplayName}</strong>
                                  </button>
                                  <span>{formatCommonsTime(rep.createdAt)}</span>
                                </div>
                                <p>{rep.body}</p>
                              </div>
                            );
                          })}

                          {replyOpenForId === note.id ? (
                            <form
                              className="pc-topic-reply-form"
                              onSubmit={(e) => handleReplySubmit(e, note.id)}
                            >
                              <input
                                type="text"
                                placeholder="Write a reply…"
                                value={replyDrafts[note.id] ?? ''}
                                onChange={(e) =>
                                  setReplyDrafts((prev) => ({ ...prev, [note.id]: e.target.value }))
                                }
                              />
                              <button
                                type="submit"
                                className="pc-btn-secondary"
                                disabled={!(replyDrafts[note.id] ?? '').trim()}
                              >
                                <Send size={13} />
                                <span>Reply</span>
                              </button>
                            </form>
                          ) : null}
                        </div>
                      ) : null}
                    </article>
                  );
                })
              )}
            </div>
          </div>

          {/* Side Column: Shared Knowledge Nodes */}
          <aside className="pc-topic-knowledge" aria-label="Shared knowledge">
            <div className="pc-topic-knowledge__head">
              <div>
                <h2>
                  <BookMarked size={15} aria-hidden="true" />
                  <span>Shared knowledge</span>
                </h2>
                <p>Distilled notes, questions, and references gathered by this room.</p>
              </div>
              {signedIn ? (
                <button
                  type="button"
                  className="pc-btn-ghost"
                  onClick={() => setAddingKnowledge((v) => !v)}
                >
                  <Plus size={14} />
                  <span>Add</span>
                </button>
              ) : null}
            </div>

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
                  placeholder="Short clear takeaway or question"
                  value={knTitle}
                  onChange={(e) => setKnTitle(e.target.value)}
                  required
                />
                <textarea
                  rows={3}
                  placeholder="Add context, reasoning, or notes the room can build on…"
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
                    Save note
                  </button>
                </div>
              </form>
            ) : null}

            <div className="pc-knowledge-list">
              {activeRoom.knowledge.length === 0 ? (
                <div className="pc-empty">
                  <p>No pinned knowledge yet. Pin a strong thread or add a shared note.</p>
                </div>
              ) : (
                activeRoom.knowledge.map((node) => (
                  <article key={node.id} className="pc-knowledge-card">
                    <div className="pc-knowledge-card__top">
                      <span className="pc-knowledge-card__kind">
                        {KNOWLEDGE_KIND_LABELS[node.kind]}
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
                    <h3>{node.title}</h3>
                    <p>{node.body}</p>
                    <div className="pc-knowledge-card__foot">
                      <button
                        type="button"
                        className="pc-link-btn"
                        onClick={() => onOpenProfile(node.authorHandle)}
                      >
                        {node.authorDisplayName}
                        {node.coauthorHandles?.length
                          ? ` + ${node.coauthorHandles.map((h) => `@${h}`).join(', ')}`
                          : ''}
                      </button>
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
                    </div>
                  </article>
                ))
              )}
            </div>
          </aside>
        </div>
      </section>
    );
  }

  // Topic Rooms Directory
  return (
    <section className="pc-topic-dir">
      <header className="pc-topic-dir__head">
        <div>
          <h1 className="pc-page-title">Rooms</h1>
          <p className="pc-topic-dir__sub">
            Shared topic spaces where people and minds talk, explore ideas, and gather living knowledge.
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
                  {room.notes.length} {room.notes.length === 1 ? 'thread' : 'threads'}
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
