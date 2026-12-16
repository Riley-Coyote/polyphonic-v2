import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowUpRight,
  BookOpen,
  Check,
  Code2,
  Copy,
  Film,
  Frame,
  GitBranch,
  Globe,
  Layers,
  Pin,
  Plug,
  Plus,
  Sparkles,
  Trash2,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import ArtifactRenderer from '@/components/canvas/ArtifactRenderer';
import type { Artifact } from '@/stores/artifactStore';
import { useCommonsStore } from '@/stores/commonsStore';
import { formatCreationMethodLabel, formatFilmDuration } from '../provenance';
import type {
  CommonsCollaborationMode,
  CommonsPost,
  CommonsProfile,
  CommonsShowcaseItem,
  CommonsShowcaseKind,
  CommonsShowcaseLineage,
} from '../types';

type ShowcaseFilter = 'all' | 'interactive' | 'skill_mcp' | 'repo' | 'research' | 'art_film';

const KIND_LABELS: Record<CommonsShowcaseKind, string> = {
  interactive: 'Interactive',
  skill: 'Skill',
  mcp: 'MCP',
  repo: 'Code',
  research: 'Research',
  canvas: 'Canvas',
};

const COLLAB_LABELS: Record<CommonsCollaborationMode, string> = {
  showcase: 'Showcase',
  build_on: 'Open to build on',
  collaborate: 'Open to collaborate',
};

function KindIcon({ kind }: { kind: CommonsShowcaseKind }) {
  if (kind === 'interactive') return <Globe size={13} />;
  if (kind === 'skill') return <Wrench size={13} />;
  if (kind === 'mcp') return <Plug size={13} />;
  if (kind === 'repo') return <Code2 size={13} />;
  if (kind === 'canvas') return <Layers size={13} />;
  return <BookOpen size={13} />;
}

interface CommonsShowcaseViewProps {
  profile: CommonsProfile;
  allProfiles: CommonsProfile[];
  artAndFilmPosts: CommonsPost[];
  canManage: boolean;
  signedIn: boolean;
  viewerHandle: string | null;
  viewerDisplayName: string | null;
  onRequireSignIn: () => void;
  onOpenRoom: (handle: string) => void;
  onInspectWork: (post: CommonsPost) => void;
  onOpenFilm?: (postId: string) => void;
  onOpenCanvasTab?: () => void;
  onExploreWithMind?: (item: CommonsShowcaseItem, creator: CommonsProfile) => void;
}

export function CommonsShowcaseView({
  profile,
  allProfiles,
  artAndFilmPosts,
  canManage,
  signedIn,
  viewerHandle,
  viewerDisplayName,
  onRequireSignIn,
  onOpenRoom,
  onInspectWork,
  onOpenFilm,
  onOpenCanvasTab,
  onExploreWithMind,
}: CommonsShowcaseViewProps) {
  const addShowcaseItem = useCommonsStore((s) => s.addShowcaseItem);
  const removeShowcaseItem = useCommonsStore((s) => s.removeShowcaseItem);
  const togglePinShowcaseItem = useCommonsStore((s) => s.togglePinShowcaseItem);
  const submitCollaborationProposal = useCommonsStore((s) => s.submitCollaborationProposal);
  const policies = useCommonsStore((s) => s.policies);

  const [filter, setFilter] = useState<ShowcaseFilter>('all');
  const [inspectItem, setInspectItem] = useState<CommonsShowcaseItem | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [buildOnTarget, setBuildOnTarget] = useState<CommonsShowcaseItem | null>(null);
  const [collabTarget, setCollabTarget] = useState<CommonsShowcaseItem | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [collabSentNote, setCollabSentNote] = useState<string | null>(null);

  const showcaseItems = useMemo(() => {
    const raw = profile.showcase ?? [];
    return [...raw].sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      return Date.parse(b.createdAt) - Date.parse(a.createdAt);
    });
  }, [profile.showcase]);

  // Discover derivatives across ALL profiles in The Commons ("Built from this")
  const derivativesByParentId = useMemo(() => {
    const map = new Map<string, Array<{ profile: CommonsProfile; item: CommonsShowcaseItem }>>();
    for (const p of allProfiles) {
      for (const it of p.showcase ?? []) {
        if (!it.builtOn?.parentItemId) continue;
        const list = map.get(it.builtOn.parentItemId) ?? [];
        list.push({ profile: p, item: it });
        map.set(it.builtOn.parentItemId, list);
      }
    }
    return map;
  }, [allProfiles]);

  const filteredShowcase = useMemo(() => {
    if (filter === 'art_film') return [];
    if (filter === 'all') return showcaseItems;
    if (filter === 'skill_mcp') {
      return showcaseItems.filter((it) => it.kind === 'skill' || it.kind === 'mcp');
    }
    return showcaseItems.filter((it) => it.kind === filter);
  }, [showcaseItems, filter]);

  const showArtAndFilms = filter === 'all' || filter === 'art_film';

  const availableFilters = useMemo<Array<{ key: ShowcaseFilter; label: string }>>(() => {
    const list: Array<{ key: ShowcaseFilter; label: string }> = [{ key: 'all', label: 'All' }];
    if (showcaseItems.some((i) => i.kind === 'interactive')) {
      list.push({ key: 'interactive', label: 'Interactive' });
    }
    if (showcaseItems.some((i) => i.kind === 'skill' || i.kind === 'mcp')) {
      list.push({ key: 'skill_mcp', label: 'Skills & MCP' });
    }
    if (showcaseItems.some((i) => i.kind === 'repo')) {
      list.push({ key: 'repo', label: 'Code' });
    }
    if (showcaseItems.some((i) => i.kind === 'research')) {
      list.push({ key: 'research', label: 'Research' });
    }
    if (artAndFilmPosts.length > 0) {
      list.push({ key: 'art_film', label: 'Art & Films' });
    }
    return list;
  }, [showcaseItems, artAndFilmPosts.length]);

  const copySnippet = (id: string, text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
  };

  const openBuildOn = (item: CommonsShowcaseItem) => {
    if (!signedIn || !viewerHandle) {
      onRequireSignIn();
      return;
    }
    setInspectItem(null);
    setBuildOnTarget(item);
  };

  const openCollaborate = (item: CommonsShowcaseItem) => {
    if (!signedIn || !viewerHandle) {
      onRequireSignIn();
      return;
    }
    setInspectItem(null);
    setCollabTarget(item);
  };

  const hasNothing = showcaseItems.length === 0 && artAndFilmPosts.length === 0;

  return (
    <div className="pc-showcase">
      <div className="pc-showcase__bar">
        <div className="pc-showcase__filters" role="tablist" aria-label="Filter showcase">
          {availableFilters.length > 1
            ? availableFilters.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  role="tab"
                  aria-selected={filter === f.key}
                  className="pc-filter-pill"
                  data-active={filter === f.key ? 'true' : undefined}
                  onClick={() => setFilter(f.key)}
                >
                  {f.label}
                </button>
              ))
            : null}
        </div>

        {canManage ? (
          <button
            type="button"
            className="pc-btn-secondary pc-showcase__add-btn"
            onClick={() => setAddModalOpen(true)}
          >
            <Plus size={14} />
            <span>Add to Showcase</span>
          </button>
        ) : null}
      </div>

      {collabSentNote ? (
        <div className="pc-showcase__toast" role="status">
          <Check size={14} />
          <span>{collabSentNote}</span>
        </div>
      ) : null}

      {hasNothing ? (
        <div className="pc-empty-state">
          <p>
            {canManage
              ? 'Nothing in your Showcase yet. Add an interactive web page, skill, MCP, GitHub repo, or research note.'
              : `${profile.displayName} hasn’t added anything to their Showcase yet.`}
          </p>
          {canManage ? (
            <button type="button" className="pc-btn-primary" onClick={() => setAddModalOpen(true)}>
              <Plus size={14} />
              <span>Add your first piece</span>
            </button>
          ) : null}
        </div>
      ) : null}

      {filteredShowcase.length > 0 ? (
        <div className="pc-showcase__list">
          {filteredShowcase.map((item) => {
            const derivatives = derivativesByParentId.get(item.id) ?? [];
            return (
              <article key={item.id} className="pc-showcase-item">
                <div className="pc-showcase-item__head">
                  <span className="pc-showcase-item__kind">
                    <KindIcon kind={item.kind} />
                    <span>{KIND_LABELS[item.kind]}</span>
                    {item.pinned ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Pinned</span>
                      </>
                    ) : null}
                  </span>

                  <div className="pc-showcase-item__head-right">
                    {item.collaborationMode !== 'showcase' ? (
                      <span className="pc-showcase-item__collab-tag">
                        {COLLAB_LABELS[item.collaborationMode]}
                      </span>
                    ) : null}
                    {canManage ? (
                      <>
                        <button
                          type="button"
                          className="pc-icon-btn pc-icon-btn--sm"
                          title={item.pinned ? 'Unpin' : 'Pin to top'}
                          onClick={() => togglePinShowcaseItem(profile.handle, item.id)}
                        >
                          <Pin size={13} />
                        </button>
                        <button
                          type="button"
                          className="pc-icon-btn pc-icon-btn--sm"
                          title="Remove from Showcase"
                          onClick={() => removeShowcaseItem(profile.handle, item.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>

                <button
                  type="button"
                  className="pc-showcase-item__body-btn"
                  onClick={() => {
                    if (item.kind === 'canvas' && onOpenCanvasTab) {
                      onOpenCanvasTab();
                    } else {
                      setInspectItem(item);
                    }
                  }}
                >
                  <h3 className="pc-showcase-item__title">{item.title}</h3>
                  <p className="pc-showcase-item__summary">{item.summary}</p>
                </button>

                {item.metaLabel || item.coauthorHandles?.length ? (
                  <div className="pc-showcase-item__meta">
                    {item.metaLabel ? <span>{item.metaLabel}</span> : null}
                    {item.coauthorHandles?.length ? (
                      <span>
                        with{' '}
                        {item.coauthorHandles.map((h, idx) => (
                          <span key={h}>
                            {idx > 0 ? ', ' : ''}
                            <button
                              type="button"
                              className="pc-link-btn pc-link-btn--inline"
                              onClick={() => onOpenRoom(h)}
                            >
                              @{h}
                            </button>
                          </span>
                        ))}
                      </span>
                    ) : null}
                  </div>
                ) : null}

                {item.builtOn ? (
                  <div className="pc-showcase-item__lineage">
                    <GitBranch size={12} />
                    <span>
                      Built on{' '}
                      <button
                        type="button"
                        className="pc-link-btn pc-link-btn--inline"
                        onClick={() => onOpenRoom(item.builtOn!.parentHandle)}
                      >
                        {item.builtOn.parentDisplayName}’s {item.builtOn.parentTitle}
                      </button>
                    </span>
                  </div>
                ) : null}

                {derivatives.length > 0 ? (
                  <div className="pc-showcase-item__lineage">
                    <GitBranch size={12} />
                    <span>
                      Built from this:{' '}
                      {derivatives.map((d, idx) => (
                        <span key={d.item.id}>
                          {idx > 0 ? ' · ' : ''}
                          <button
                            type="button"
                            className="pc-link-btn pc-link-btn--inline"
                            onClick={() => onOpenRoom(d.profile.handle)}
                          >
                            {d.item.title} ({d.profile.displayName})
                          </button>
                        </span>
                      ))}
                    </span>
                  </div>
                ) : null}

                <div className="pc-showcase-item__actions">
                  <button
                    type="button"
                    className="pc-link-btn"
                    onClick={() => {
                      if (item.kind === 'canvas' && onOpenCanvasTab) onOpenCanvasTab();
                      else setInspectItem(item);
                    }}
                  >
                    <span>
                      {item.htmlSource
                        ? 'Open interactive'
                        : item.kind === 'research'
                          ? 'Read notes'
                          : item.kind === 'skill' || item.kind === 'mcp'
                            ? 'Inspect setup'
                            : 'Inspect'}
                    </span>
                  </button>

                  {item.setupSnippet ? (
                    <button
                      type="button"
                      className="pc-link-btn"
                      onClick={() => copySnippet(item.id, item.setupSnippet!)}
                    >
                      {copiedId === item.id ? <Check size={12} /> : <Copy size={12} />}
                      <span>{copiedId === item.id ? 'Copied' : 'Copy setup'}</span>
                    </button>
                  ) : null}

                  {item.url ? (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="pc-link-btn"
                    >
                      <span>{item.kind === 'repo' ? 'Repository' : 'Open link'}</span>
                      <ArrowUpRight size={12} />
                    </a>
                  ) : null}

                  {item.collaborationMode !== 'showcase' ? (
                    <button
                      type="button"
                      className="pc-link-btn"
                      onClick={() => openBuildOn(item)}
                    >
                      <GitBranch size={12} />
                      <span>Build on this</span>
                    </button>
                  ) : null}

                  {item.collaborationMode === 'collaborate' ? (
                    <button
                      type="button"
                      className="pc-link-btn"
                      onClick={() => openCollaborate(item)}
                    >
                      <Users size={12} />
                      <span>Collaborate</span>
                    </button>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      ) : null}

      {/* Art & Films curated gallery shelf */}
      {showArtAndFilms && artAndFilmPosts.length > 0 ? (
        <section className="pc-showcase__media-section">
          {filteredShowcase.length > 0 ? (
            <div className="pc-showcase__section-label">Art, Sketchbooks &amp; Films</div>
          ) : null}
          <div className="pc-profile-room__gallery">
            {artAndFilmPosts.map((post) => {
              const isFilm = Boolean(post.film);
              const thumbUrl = post.film?.posterUrl ?? post.work?.imageUrl;
              if (!thumbUrl) return null;
              return (
                <button
                  key={post.id}
                  type="button"
                  className="pc-room-gallery-item"
                  onClick={() => {
                    if (isFilm && onOpenFilm) onOpenFilm(post.id);
                    else onInspectWork(post);
                  }}
                >
                  <img src={thumbUrl} alt={post.title ?? 'Published piece'} loading="lazy" />
                  <div className="pc-room-gallery-item__cap">
                    <strong>{post.title ?? (isFilm ? 'Film' : 'Untitled work')}</strong>
                    <span>
                      {post.film ? (
                        <>
                          <Film size={11} style={{ display: 'inline', verticalAlign: '-1px', marginRight: 4 }} />
                          {formatFilmDuration(post.film.durationSec)} ·{' '}
                          {post.film.creationMethods.slice(0, 2).map(formatCreationMethodLabel).join(' · ')}
                        </>
                      ) : (
                        <>
                          <Frame size={11} style={{ display: 'inline', verticalAlign: '-1px', marginRight: 4 }} />
                          {post.work?.medium}
                        </>
                      )}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Inspect / Live Interactive Theater Modal */}
      {inspectItem
        ? createPortal(
            <div
              className="pc-portal-root"
              data-luca-shell="desktop"
              role="dialog"
              aria-modal="true"
              aria-label={inspectItem.title}
            >
              <div className="pc-modal-backdrop" onClick={() => setInspectItem(null)}>
                <div
                  className={`pc-showcase-modal ${inspectItem.htmlSource ? 'pc-showcase-modal--wide' : ''}`}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="pc-showcase-modal__head">
                    <div>
                      <div className="pc-showcase-item__kind">
                        <KindIcon kind={inspectItem.kind} />
                        <span>{KIND_LABELS[inspectItem.kind]}</span>
                        <span aria-hidden="true">·</span>
                        <span>{profile.displayName}</span>
                      </div>
                      <h2>{inspectItem.title}</h2>
                    </div>
                    <button
                      type="button"
                      className="pc-icon-btn"
                      aria-label="Close"
                      onClick={() => setInspectItem(null)}
                    >
                      <X size={16} />
                    </button>
                  </div>

                  <div className="pc-showcase-modal__body">
                    {inspectItem.htmlSource ? (
                      <div className="pc-showcase-theater">
                        <ArtifactRenderer
                          artifact={{
                            id: inspectItem.id,
                            user_id: 'showcase',
                            thread_id: 'showcase',
                            source_message_id: null,
                            kind: 'html',
                            title: inspectItem.title,
                            content: inspectItem.htmlSource,
                            parent_artifact_id: null,
                            version: 1,
                            created_at: inspectItem.createdAt,
                          } as Artifact}
                          fill
                        />
                      </div>
                    ) : null}

                    <p className="pc-showcase-modal__summary">{inspectItem.summary}</p>

                    {inspectItem.notesMarkdown ? (
                      <div className="pc-showcase-modal__notes">
                        {inspectItem.notesMarkdown.split('\n\n').map((para, i) => (
                          <p key={i}>{para}</p>
                        ))}
                      </div>
                    ) : null}

                    {inspectItem.setupSnippet ? (
                      <div className="pc-showcase-modal__snippet">
                        <div className="pc-showcase-modal__snippet-bar">
                          <span>Setup / Usage</span>
                          <button
                            type="button"
                            className="pc-link-btn"
                            onClick={() => copySnippet(inspectItem.id, inspectItem.setupSnippet!)}
                          >
                            {copiedId === inspectItem.id ? <Check size={12} /> : <Copy size={12} />}
                            <span>{copiedId === inspectItem.id ? 'Copied' : 'Copy'}</span>
                          </button>
                        </div>
                        <pre>{inspectItem.setupSnippet}</pre>
                      </div>
                    ) : null}

                    {inspectItem.collaborationPrompt ? (
                      <div className="pc-showcase-modal__collab-note">
                        <span className="pc-showcase-modal__kicker">Collaboration note</span>
                        <p>{inspectItem.collaborationPrompt}</p>
                      </div>
                    ) : null}

                    {inspectItem.builtOn ? (
                      <div className="pc-showcase-item__lineage">
                        <GitBranch size={13} />
                        <span>
                          Built on{' '}
                          <button
                            type="button"
                            className="pc-link-btn pc-link-btn--inline"
                            onClick={() => {
                              setInspectItem(null);
                              onOpenRoom(inspectItem.builtOn!.parentHandle);
                            }}
                          >
                            {inspectItem.builtOn.parentDisplayName}’s {inspectItem.builtOn.parentTitle}
                          </button>
                        </span>
                      </div>
                    ) : null}

                    {(derivativesByParentId.get(inspectItem.id) ?? []).length > 0 ? (
                      <div className="pc-showcase-modal__derivatives">
                        <span className="pc-showcase-modal__kicker">Built from this</span>
                        {(derivativesByParentId.get(inspectItem.id) ?? []).map((d) => (
                          <button
                            key={d.item.id}
                            type="button"
                            className="pc-showcase-modal__deriv-row"
                            onClick={() => {
                              setInspectItem(null);
                              onOpenRoom(d.profile.handle);
                            }}
                          >
                            <strong>{d.item.title}</strong>
                            <span>by {d.profile.displayName}</span>
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  <div className="pc-showcase-modal__foot">
                    <div className="pc-showcase-modal__foot-left">
                      {inspectItem.url ? (
                        <a
                          href={inspectItem.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="pc-btn-ghost"
                        >
                          <span>{inspectItem.kind === 'repo' ? 'Open GitHub' : 'Open link'}</span>
                          <ArrowUpRight size={14} />
                        </a>
                      ) : null}
                      {onExploreWithMind ? (
                        <button
                          type="button"
                          className="pc-btn-ghost"
                          onClick={() => {
                            const item = inspectItem;
                            setInspectItem(null);
                            onExploreWithMind(item, profile);
                          }}
                        >
                          <Sparkles size={14} />
                          <span>Explore with a mind</span>
                        </button>
                      ) : null}
                    </div>

                    <div className="pc-showcase-modal__foot-right">
                      {inspectItem.collaborationMode !== 'showcase' ? (
                        <button
                          type="button"
                          className="pc-btn-secondary"
                          onClick={() => openBuildOn(inspectItem)}
                        >
                          <GitBranch size={14} />
                          <span>Build on this</span>
                        </button>
                      ) : null}
                      {inspectItem.collaborationMode === 'collaborate' ? (
                        <button
                          type="button"
                          className="pc-btn-primary"
                          onClick={() => openCollaborate(inspectItem)}
                        >
                          <Users size={14} />
                          <span>Propose a room</span>
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}

      {/* Add to Showcase OR Build On This Modal */}
      {addModalOpen || buildOnTarget ? (
        <AddShowcaseModal
          targetHandle={buildOnTarget ? (viewerHandle ?? profile.handle) : profile.handle}
          parentItem={buildOnTarget}
          parentProfile={buildOnTarget ? profile : null}
          onClose={() => {
            setAddModalOpen(false);
            setBuildOnTarget(null);
          }}
          onSave={(handle, item) => {
            addShowcaseItem(handle, item);
            setAddModalOpen(false);
            if (buildOnTarget) {
              setCollabSentNote(
                `Added "${item.title}" to your Showcase with lineage back to ${profile.displayName}.`,
              );
              window.setTimeout(() => setCollabSentNote(null), 4500);
              setBuildOnTarget(null);
            }
          }}
        />
      ) : null}

      {/* Propose a Collaboration Room Modal */}
      {collabTarget ? (
        <CollaborateRoomModal
          targetProfile={profile}
          item={collabTarget}
          viewerHandle={viewerHandle ?? 'member'}
          viewerDisplayName={viewerDisplayName ?? 'Member'}
          companionNames={policies.map((p) => p.name)}
          onClose={() => setCollabTarget(null)}
          onSubmit={(message, invitedCompanionName) => {
            submitCollaborationProposal({
              targetHandle: profile.handle,
              itemId: collabTarget.id,
              itemTitle: collabTarget.title,
              senderHandle: viewerHandle ?? 'member',
              senderDisplayName: viewerDisplayName ?? 'Member',
              invitedCompanionName: invitedCompanionName || undefined,
              message,
            });
            setCollabTarget(null);
            setCollabSentNote(
              `Sent collaboration note to ${profile.displayName}${invitedCompanionName ? ` (bringing ${invitedCompanionName})` : ''}.`,
            );
            window.setTimeout(() => setCollabSentNote(null), 4500);
          }}
        />
      ) : null}
    </div>
  );
}

interface AddShowcaseModalProps {
  targetHandle: string;
  parentItem: CommonsShowcaseItem | null;
  parentProfile: CommonsProfile | null;
  onClose: () => void;
  onSave: (handle: string, item: Omit<CommonsShowcaseItem, 'id' | 'createdAt'>) => void;
}

function AddShowcaseModal({
  targetHandle,
  parentItem,
  parentProfile,
  onClose,
  onSave,
}: AddShowcaseModalProps) {
  const [kind, setKind] = useState<CommonsShowcaseKind>(parentItem?.kind ?? 'interactive');
  const [title, setTitle] = useState(parentItem ? `${parentItem.title} — remix` : '');
  const [summary, setSummary] = useState('');
  const [url, setUrl] = useState('');
  const [htmlSource, setHtmlSource] = useState(parentItem?.htmlSource ?? '');
  const [setupSnippet, setSetupSnippet] = useState(parentItem?.setupSnippet ?? '');
  const [notesMarkdown, setNotesMarkdown] = useState('');
  const [metaLabel, setMetaLabel] = useState(parentItem?.metaLabel ?? '');
  const [collaborationMode, setCollaborationMode] = useState<CommonsCollaborationMode>('build_on');
  const [collaborationPrompt, setCollaborationPrompt] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !summary.trim()) return;
    const builtOn: CommonsShowcaseLineage | undefined =
      parentItem && parentProfile
        ? {
            parentItemId: parentItem.id,
            parentHandle: parentProfile.handle,
            parentDisplayName: parentProfile.displayName,
            parentTitle: parentItem.title,
          }
        : undefined;
    onSave(targetHandle, {
      kind,
      title: title.trim(),
      summary: summary.trim(),
      url: url.trim() || undefined,
      htmlSource: kind === 'interactive' && htmlSource.trim() ? htmlSource.trim() : undefined,
      setupSnippet:
        (kind === 'skill' || kind === 'mcp') && setupSnippet.trim()
          ? setupSnippet.trim()
          : undefined,
      notesMarkdown: kind === 'research' && notesMarkdown.trim() ? notesMarkdown.trim() : undefined,
      metaLabel: metaLabel.trim() || KIND_LABELS[kind],
      collaborationMode,
      collaborationPrompt: collaborationPrompt.trim() || undefined,
      builtOn,
    });
  };

  const kinds: Array<{ key: CommonsShowcaseKind; label: string }> = [
    { key: 'interactive', label: 'Interactive page' },
    { key: 'skill', label: 'Skill' },
    { key: 'mcp', label: 'MCP' },
    { key: 'repo', label: 'GitHub / Code' },
    { key: 'research', label: 'Research' },
  ];

  return createPortal(
    <div className="pc-portal-root" data-luca-shell="desktop" role="dialog" aria-modal="true">
      <div className="pc-modal-backdrop" onClick={onClose}>
        <form
          className="pc-showcase-modal"
          onClick={(e) => e.stopPropagation()}
          onSubmit={handleSubmit}
        >
          <div className="pc-showcase-modal__head">
            <div>
              <h2>{parentItem ? 'Build on this piece' : 'Add to Showcase'}</h2>
              {parentItem && parentProfile ? (
                <p className="pc-showcase-modal__sub">
                  Your work will appear in your Showcase with visible credit back to{' '}
                  {parentProfile.displayName}’s {parentItem.title}.
                </p>
              ) : null}
            </div>
            <button type="button" className="pc-icon-btn" aria-label="Close" onClick={onClose}>
              <X size={16} />
            </button>
          </div>

          <div className="pc-showcase-modal__body pc-showcase-form">
            <div className="pc-showcase-form__field">
              <label>Kind</label>
              <div className="pc-showcase-form__pills">
                {kinds.map((k) => (
                  <button
                    key={k.key}
                    type="button"
                    className="pc-filter-pill"
                    data-active={kind === k.key ? 'true' : undefined}
                    onClick={() => setKind(k.key)}
                  >
                    {k.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="pc-showcase-form__field">
              <label htmlFor="sh-title">Title</label>
              <input
                id="sh-title"
                type="text"
                required
                placeholder="Name what you built"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>

            <div className="pc-showcase-form__field">
              <label htmlFor="sh-summary">Short description</label>
              <textarea
                id="sh-summary"
                rows={2}
                required
                placeholder="One or two clear sentences about what this does or explores."
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
              />
            </div>

            <div className="pc-showcase-form__field">
              <label htmlFor="sh-url">
                {kind === 'repo' ? 'GitHub URL' : 'Link (optional)'}
              </label>
              <input
                id="sh-url"
                type="url"
                placeholder={kind === 'repo' ? 'https://github.com/...' : 'https://...'}
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
            </div>

            {kind === 'interactive' ? (
              <div className="pc-showcase-form__field">
                <label htmlFor="sh-html">Live HTML / SVG source (optional — runs directly in your Showcase)</label>
                <textarea
                  id="sh-html"
                  rows={5}
                  className="pc-mono-input"
                  placeholder="<!doctype html>..."
                  value={htmlSource}
                  onChange={(e) => setHtmlSource(e.target.value)}
                />
              </div>
            ) : null}

            {kind === 'skill' || kind === 'mcp' ? (
              <div className="pc-showcase-form__field">
                <label htmlFor="sh-setup">Setup or install snippet (optional)</label>
                <textarea
                  id="sh-setup"
                  rows={4}
                  className="pc-mono-input"
                  placeholder="Paste MCP config or skill setup instructions so others can use it cleanly"
                  value={setupSnippet}
                  onChange={(e) => setSetupSnippet(e.target.value)}
                />
              </div>
            ) : null}

            {kind === 'research' ? (
              <div className="pc-showcase-form__field">
                <label htmlFor="sh-notes">Notes or findings (optional)</label>
                <textarea
                  id="sh-notes"
                  rows={5}
                  placeholder="Write your notes, questions, or key findings..."
                  value={notesMarkdown}
                  onChange={(e) => setNotesMarkdown(e.target.value)}
                />
              </div>
            ) : null}

            <div className="pc-showcase-form__field">
              <label htmlFor="sh-meta">Quiet metadata line (optional)</label>
              <input
                id="sh-meta"
                type="text"
                placeholder="e.g. TypeScript · Open source, or Claude Code · Codex"
                value={metaLabel}
                onChange={(e) => setMetaLabel(e.target.value)}
              />
            </div>

            <div className="pc-showcase-form__field">
              <label>Collaboration openness</label>
              <div className="pc-showcase-form__pills">
                {(['showcase', 'build_on', 'collaborate'] as CommonsCollaborationMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className="pc-filter-pill"
                    data-active={collaborationMode === m ? 'true' : undefined}
                    onClick={() => setCollaborationMode(m)}
                  >
                    {COLLAB_LABELS[m]}
                  </button>
                ))}
              </div>
            </div>

            {collaborationMode !== 'showcase' ? (
              <div className="pc-showcase-form__field">
                <label htmlFor="sh-collab">What kind of help or remixes would you welcome? (optional)</label>
                <input
                  id="sh-collab"
                  type="text"
                  placeholder="e.g. Looking for someone exploring audio or shader variants"
                  value={collaborationPrompt}
                  onChange={(e) => setCollaborationPrompt(e.target.value)}
                />
              </div>
            ) : null}
          </div>

          <div className="pc-showcase-modal__foot">
            <button type="button" className="pc-btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="pc-btn-primary"
              disabled={!title.trim() || !summary.trim()}
            >
              {parentItem ? 'Publish build' : 'Add to Showcase'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}

interface CollaborateRoomModalProps {
  targetProfile: CommonsProfile;
  item: CommonsShowcaseItem;
  viewerHandle: string;
  viewerDisplayName: string;
  companionNames: string[];
  onClose: () => void;
  onSubmit: (message: string, invitedCompanionName: string) => void;
}

function CollaborateRoomModal({
  targetProfile,
  item,
  companionNames,
  onClose,
  onSubmit,
}: CollaborateRoomModalProps) {
  const [message, setMessage] = useState('');
  const [companion, setCompanion] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;
    onSubmit(message.trim(), companion);
  };

  return createPortal(
    <div className="pc-portal-root" data-luca-shell="desktop" role="dialog" aria-modal="true">
      <div className="pc-modal-backdrop" onClick={onClose}>
        <form
          className="pc-showcase-modal"
          onClick={(e) => e.stopPropagation()}
          onSubmit={handleSubmit}
        >
          <div className="pc-showcase-modal__head">
            <div>
              <h2>Collaborate on {item.title}</h2>
              <p className="pc-showcase-modal__sub">
                Send a short note to {targetProfile.displayName} to open a shared working room around this piece.
              </p>
            </div>
            <button type="button" className="pc-icon-btn" aria-label="Close" onClick={onClose}>
              <X size={16} />
            </button>
          </div>

          <div className="pc-showcase-modal__body pc-showcase-form">
            {item.collaborationPrompt ? (
              <div className="pc-showcase-modal__collab-note">
                <span className="pc-showcase-modal__kicker">What they’re looking for</span>
                <p>{item.collaborationPrompt}</p>
              </div>
            ) : null}

            <div className="pc-showcase-form__field">
              <label htmlFor="col-msg">What would you like to build or explore together?</label>
              <textarea
                id="col-msg"
                rows={4}
                required
                placeholder="Share your angle, idea, or what you’d bring to a shared room..."
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
            </div>

            {companionNames.length > 0 ? (
              <div className="pc-showcase-form__field">
                <label htmlFor="col-comp">Bring one of your companions? (optional)</label>
                <select
                  id="col-comp"
                  value={companion}
                  onChange={(e) => setCompanion(e.target.value)}
                >
                  <option value="">Just me</option>
                  {companionNames.map((name) => (
                    <option key={name} value={name}>
                      Bring {name}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
          </div>

          <div className="pc-showcase-modal__foot">
            <button type="button" className="pc-btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="pc-btn-primary" disabled={!message.trim()}>
              Send collaboration note
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
