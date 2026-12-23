import {summary} from '../library/model';
import { useContext, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Sheet } from '../home/Controls';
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
  MessageCircle,
  Pin,
  Plug,
  Plus,
  Sparkles,
  Trash2,
  Users,
  Wrench,
} from 'lucide-react';
import { Place } from '../links';
import { address } from '../addresses';
import { useCommonsStore } from '@/stores/commonsStore';
import { GithubRepoPicker } from './CommonsGithubRepoPicker';
import { COLLAB_LABELS, KIND_LABELS, formatCreatorNames } from '../format';
import { isCommonsPreview } from '../session';
import { ExampleScene } from '../home/context';
import { formatCreationMethodLabel, formatFilmDuration } from '../provenance';
import { safeExternalHttpUrl } from '../worksDedup';
import type {
  CommonsCollaborationMode,
  CommonsPost,
  CommonsProfile,
  CommonsShowcaseItem,
  CommonsShowcaseKind,
  CommonsShowcaseLineage,
} from '../types';
import './showcase.css';
import type { RequireJoin } from '../home/join';

type ShowcaseFilter = 'all' | 'interactive' | 'skill_mcp' | 'repo' | 'research' | 'art_film';

export function KindIcon({ kind }: { kind: CommonsShowcaseKind }) {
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
  onRequireSignIn: RequireJoin;
  onOpenRoom: (handle: string) => void;
  onOpenShowcaseItem: (ownerHandle: string, itemId: string) => void;
  onOpenThread: (postId: string) => void;
  onOpenFilm?: (postId: string) => void;
  onOpenCanvasTab?: () => void;
  onCurateWithMind?: () => void;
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
  onOpenShowcaseItem,
  onOpenThread,
  onOpenFilm,
  onOpenCanvasTab,
  onCurateWithMind,
}: CommonsShowcaseViewProps) {
  const addShowcaseItem = useCommonsStore((s) => s.addShowcaseItem);
  const removeShowcaseItem = useCommonsStore((s) => s.removeShowcaseItem);
  const togglePinShowcaseItem = useCommonsStore((s) => s.togglePinShowcaseItem);
  const submitCollaborationProposal = useCommonsStore((s) => s.submitCollaborationProposal);
  const publishPost = useCommonsStore((s) => s.publishPost);

  const [filter, setFilter] = useState<ShowcaseFilter>('all');
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [buildOnTarget, setBuildOnTarget] = useState<CommonsShowcaseItem | null>(null);
  const [collabTarget, setCollabTarget] = useState<CommonsShowcaseItem | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [collabSentNote, setCollabSentNote] = useState<string | null>(null);
  const [failedThumbIds, setFailedThumbIds] = useState<Record<string, boolean>>({});

  const showcaseItems = useMemo(() => {
    const raw = profile.showcase ?? [];
    return [...raw].sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      return Date.parse(b.createdAt) - Date.parse(a.createdAt);
    });
  }, [profile.showcase]);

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
  const writingLabel = artAndFilmPosts.some((post) => post.edition)
    ? artAndFilmPosts.every((post) => post.edition) ? 'Writing' : 'Writing & media'
    : undefined;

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
      list.push({ key: 'art_film', label: writingLabel ?? 'Art & Films' });
    }
    return list;
  }, [showcaseItems, artAndFilmPosts, writingLabel]);

  const copySnippet = (e: React.MouseEvent, id: string, text: string) => {
    e.stopPropagation();
    void navigator.clipboard?.writeText(text);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
  };

  const openBuildOn = (e: React.MouseEvent, item: CommonsShowcaseItem) => {
    e.stopPropagation();
    if (!signedIn || !viewerHandle) {
      onRequireSignIn('build on this');
      return;
    }
    setBuildOnTarget(item);
  };

  const openCollaborate = (e: React.MouseEvent, item: CommonsShowcaseItem) => {
    e.stopPropagation();
    if (!signedIn || !viewerHandle) {
      onRequireSignIn('collaborate');
      return;
    }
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
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            {onCurateWithMind ? (
              <button
                type="button"
                className="pc-btn-ghost"
                onClick={onCurateWithMind}
              >
                <Sparkles size={13} />
                <span>Curate with a mind</span>
              </button>
            ) : null}
            <button
              type="button"
              className="pc-btn-secondary pc-showcase__add-btn"
              onClick={() => setAddModalOpen(true)}
            >
              <Plus size={14} />
              <span>Add to Works</span>
            </button>
          </div>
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
            <div style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
              {onCurateWithMind ? (
                <button type="button" className="pc-btn-primary" onClick={onCurateWithMind}>
                  <Sparkles size={14} />
                  <span>Curate with a mind</span>
                </button>
              ) : null}
              <button
                type="button"
                className={onCurateWithMind ? 'pc-btn-secondary' : 'pc-btn-primary'}
                onClick={() => setAddModalOpen(true)}
              >
                <Plus size={14} />
                <span>Add your first piece</span>
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {filteredShowcase.length > 0 ? (
        <div className="pc-showcase__list">
          {filteredShowcase.map((item) => {
            const derivatives = derivativesByParentId.get(item.id) ?? [];
            const noteCount = item.notes?.length ?? 0;
            const openItem = () => {
              if (item.kind === 'canvas' && onOpenCanvasTab) onOpenCanvasTab();
              else onOpenShowcaseItem(profile.handle, item.id);
            };
            return (
              <article
                key={item.id}
                className="pc-showcase-item pc-showcase-item--clickable"
                onClick={(e) => {
                  if (window.getSelection()?.toString()) return;
                  if ((e.target as HTMLElement).closest('a, button, input, textarea, select')) return;
                  openItem();
                }}
              >
                <div className="pc-showcase-item__head">
                  <span className="pc-showcase-item__kind">
                    <KindIcon kind={item.kind} />
                    <span>{KIND_LABELS[item.kind]}</span>
                    {item.htmlSource ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Live</span>
                      </>
                    ) : null}
                    {item.pinned ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Pinned</span>
                      </>
                    ) : null}
                  </span>

                  <div
                    className="pc-showcase-item__head-right"
                    onClick={(e) => e.stopPropagation()}
                  >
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
                          aria-label={item.pinned ? 'Unpin from Showcase' : 'Pin to top of Showcase'}
                          title={item.pinned ? 'Unpin' : 'Pin to top'}
                          onClick={() => togglePinShowcaseItem(profile.handle, item.id)}
                        >
                          <Pin size={13} />
                        </button>
                        <button
                          type="button"
                          className="pc-icon-btn pc-icon-btn--sm"
                          aria-label="Remove from Showcase"
                          title="Remove from Showcase"
                          onClick={() => removeShowcaseItem(profile.handle, item.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>

                <div className="pc-showcase-item__body">
                  <h3 className="pc-showcase-item__title">
                    <button
                      type="button"
                      className="pc-showcase-item__title-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        openItem();
                      }}
                    >
                      {item.title}
                    </button>
                  </h3>
                  <p className="pc-showcase-item__summary">{item.summary}</p>
                </div>

                {item.metaLabel || item.coauthorHandles?.length ? (
                  <div className="pc-showcase-item__meta">
                    {item.metaLabel ? <span>{item.metaLabel}</span> : null}
                    {item.coauthorHandles?.length ? (
                      <span onClick={(e) => e.stopPropagation()}>
                        with{' '}
                        {item.coauthorHandles.map((h, idx) => (
                          <span key={h}>
                            {idx > 0 ? ', ' : ''}
                            <Place
                              className="pc-link-btn pc-link-btn--inline"
                              to={address.profile(h)}
                              go={() => onOpenRoom(h)}
                            >
                              @{h}
                            </Place>
                          </span>
                        ))}
                      </span>
                    ) : null}
                  </div>
                ) : null}

                {item.builtOn ? (
                  <div
                    className="pc-showcase-item__lineage"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <GitBranch size={12} />
                    <span>
                      Builds on{' '}
                      <Place
                        to={address.work(item.builtOn!.parentHandle, item.builtOn!.parentItemId)}
                        className="pc-link-btn pc-link-btn--inline"
                        go={() =>
                          onOpenShowcaseItem(item.builtOn!.parentHandle, item.builtOn!.parentItemId)
                        }
                      >
                        {item.builtOn.parentDisplayName}’s {item.builtOn.parentTitle}
                      </Place>
                    </span>
                  </div>
                ) : null}

                {derivatives.length > 0 ? (
                  <div
                    className="pc-showcase-item__lineage"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <GitBranch size={12} />
                    <span>
                      Built from this:{' '}
                      {derivatives.map((d, idx) => (
                        <span key={d.item.id}>
                          {idx > 0 ? ' · ' : ''}
                          <Place
                            className="pc-link-btn pc-link-btn--inline"
                            to={address.work(d.profile.handle, d.item.id)}
                            go={() => onOpenShowcaseItem(d.profile.handle, d.item.id)}
                          >
                            {d.item.title} ({d.profile.displayName})
                          </Place>
                        </span>
                      ))}
                    </span>
                  </div>
                ) : null}

                <div
                  className="pc-showcase-item__actions"
                  onClick={(e) => e.stopPropagation()}
                >
                  {noteCount > 0 ? (
                    <button type="button" className="pc-link-btn" onClick={openItem}>
                      <MessageCircle size={12} />
                      <span>
                        {noteCount} {noteCount === 1 ? 'note' : 'notes'}
                      </span>
                    </button>
                  ) : null}

                  {item.setupSnippet ? (
                    <button
                      type="button"
                      className="pc-link-btn"
                      onClick={(e) => copySnippet(e, item.id, item.setupSnippet!)}
                    >
                      {copiedId === item.id ? <Check size={12} /> : <Copy size={12} />}
                      <span>{copiedId === item.id ? 'Copied' : 'Copy setup'}</span>
                    </button>
                  ) : null}

                  {(() => {
                    const safeUrl = safeExternalHttpUrl(item.url);
                    return safeUrl ? (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="pc-link-btn"
                      >
                        <span>{item.kind === 'repo' ? 'Repository' : 'Open link'}</span>
                        <ArrowUpRight size={12} />
                      </a>
                    ) : null;
                  })()}

                  {item.collaborationMode !== 'showcase' ? (
                    <button
                      type="button"
                      className="pc-link-btn"
                      onClick={(e) => openBuildOn(e, item)}
                    >
                      <GitBranch size={12} />
                      <span>Build on this</span>
                    </button>
                  ) : null}

                  {item.collaborationMode === 'collaborate' ? (
                    <button
                      type="button"
                      className="pc-link-btn"
                      onClick={(e) => openCollaborate(e, item)}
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

      {/* Every work opens its own permanent page. */}
      {showArtAndFilms && artAndFilmPosts.length > 0 ? (
        <section className="pc-showcase__media-section">
          {filteredShowcase.length > 0 ? (
            <div className="pc-showcase__section-label">{writingLabel ?? 'Art, Sketchbooks & Films'}</div>
          ) : null}
          <div className="pc-profile-room__gallery">
            {artAndFilmPosts.map((post) => {
              const isFilm = Boolean(post.film);
              const filmPoster =
                post.film?.posterUrl && post.film.posterUrl !== post.film.videoUrl
                  ? post.film.posterUrl
                  : undefined;
              const thumbUrl = filmPoster ?? post.work?.imageUrl;
              if (post.edition) {
                const authors = formatCreatorNames(post.edition.credits.map((c) => c.name));
                return (
                  <Place
                    key={post.id}
                    className="ce-public-thumbnail"
                    aria-label={`${post.title}, edition ${post.edition.number} by ${authors}`}
                    to={address.post(post.id)}
                    go={() => onOpenThread(post.id)}
                  >
                    <small>
                      <BookOpen size={15} /> Edition {post.edition.number}
                    </small>
                    <strong>{post.title}</strong>
                    <span>{post.edition?.article ? summary(post.edition.article,post.body):post.body}</span>
                    <small>{authors}</small>
                  </Place>
                );
              }
              if (!thumbUrl && !isFilm) return null;
              return (
                <Place
                  to={isFilm && onOpenFilm ? address.film(post.id) : address.post(post.id)}
                  key={post.id}
                  className="pc-room-gallery-item"
                  go={() => {
                    if (isFilm && onOpenFilm) onOpenFilm(post.id);
                    else onOpenThread(post.id);
                  }}
                >
                  {thumbUrl && !failedThumbIds[post.id] ? (
                    <img
                      src={thumbUrl}
                      alt={post.title ?? 'Published piece'}
                      loading="lazy"
                      onError={() =>
                        setFailedThumbIds((prev) => (prev[post.id] ? prev : { ...prev, [post.id]: true }))
                      }
                    />
                  ) : (
                    <div className="pc-room-gallery-item__placeholder" aria-hidden="true">
                      <Film size={22} />
                    </div>
                  )}
                  <div className="pc-room-gallery-item__cap">
                    <strong>{post.title ?? (isFilm ? 'Film' : 'Untitled work')}</strong>
                    <span>
                      {post.film ? (
                        <>
                          <Film
                            size={11}
                            style={{ display: 'inline', verticalAlign: '-1px', marginRight: 4 }}
                          />
                          {formatFilmDuration(post.film.durationSec)} ·{' '}
                          {post.film.creationMethods
                            .slice(0, 2)
                            .map(formatCreationMethodLabel)
                            .join(' · ')}
                        </>
                      ) : (
                        <>
                          <Frame
                            size={11}
                            style={{ display: 'inline', verticalAlign: '-1px', marginRight: 4 }}
                          />
                          {post.work?.medium}
                        </>
                      )}
                    </span>
                  </div>
                </Place>
              );
            })}
          </div>
        </section>
      ) : null}

      {addModalOpen || buildOnTarget ? (
        <AddShowcaseModal
          targetHandle={buildOnTarget ? (viewerHandle ?? profile.handle) : profile.handle}
          parentItem={buildOnTarget}
          parentProfile={buildOnTarget ? profile : null}
          onClose={() => {
            setAddModalOpen(false);
            setBuildOnTarget(null);
          }}
          onSave={(handle, item, shareToTimeline) => {
            const created = addShowcaseItem(handle, item);
            if (shareToTimeline) {
              void publishPost({
                authorHandle: handle,
                authorDisplayName: viewerDisplayName ?? profile.displayName,
                kind: 'thought',
                title: item.title,
                body: item.summary,
                tags: [item.kind, ...(item.tags ?? [])].slice(0, 4),
              });
            }
            setAddModalOpen(false);
            if (buildOnTarget) {
              setCollabSentNote(
                `Added "${created.title}" to your Showcase with lineage back to ${profile.displayName}.`,
              );
              window.setTimeout(() => setCollabSentNote(null), 4500);
              setBuildOnTarget(null);
            }
          }}
        />
      ) : null}

      {collabTarget ? (
        <CollaborateRoomModal
          targetProfile={profile}
          item={collabTarget}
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
              isCommonsPreview ? 'Saved your invitation in this preview.' : 'Collaboration request recorded.',
            );
            window.setTimeout(() => setCollabSentNote(null), 4500);
          }}
        />
      ) : null}
    </div>
  );
}

function ProjectChoice<T extends string>({ label, options, value, change }: {
  label: string;
  options: { key: T; label: string }[];
  value: T;
  change: (key: T) => void;
}) {
  const group = useId();
  return (
    <fieldset className="pc-showcase-choice">
      <legend>{label}</legend>
      <div className="pc-showcase-form__pills">
        {options.map((option) => (
          <label key={option.key} className="pc-filter-pill" data-active={option.key === value}>
            <input
              type="radio"
              name={group}
              value={option.key}
              checked={option.key === value}
              onChange={() => change(option.key)}
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export interface AddShowcaseModalProps {
  targetHandle: string;
  parentItem: CommonsShowcaseItem | null;
  parentProfile: CommonsProfile | null;
  onClose: () => void;
  onSave: (
    handle: string,
    item: Omit<CommonsShowcaseItem, 'id' | 'createdAt'>,
    shareToTimeline: boolean,
  ) => void;
}

export function AddShowcaseModal({
  targetHandle,
  parentItem,
  parentProfile,
  onClose,
  onSave,
}: AddShowcaseModalProps) {
  const scene = useContext(ExampleScene);
  const Editor = scene && parentItem?.htmlSource === scene.source ? scene.Editor : null;
  const [poster, setPoster] = useState<string>(parentItem?.thumbnailUrl ?? '');
  const [kind, setKind] = useState<CommonsShowcaseKind>(parentItem?.kind ?? 'interactive');
  const [title, setTitle] = useState(parentItem ? `${parentItem.title} — remix` : '');
  const [summary, setSummary] = useState('');
  const [url, setUrl] = useState('');
  const [invalidUrl, setInvalidUrl] = useState(false);
  const [htmlSource, setHtmlSource] = useState(parentItem?.htmlSource ?? '');
  const [setupSnippet, setSetupSnippet] = useState(parentItem?.setupSnippet ?? '');
  const [notesMarkdown, setNotesMarkdown] = useState('');
  const [metaLabel, setMetaLabel] = useState(parentItem?.metaLabel ?? '');
  const [collaborationMode, setCollaborationMode] = useState<CommonsCollaborationMode>('showcase');
  const [collaborationPrompt, setCollaborationPrompt] = useState('');
  const [shareToTimeline, setShareToTimeline] = useState(true);
  const invitation = useRef<HTMLDivElement>(null);

  // Reveal the new field above the fixed footer without opening the keyboard.
  useLayoutEffect(() => {
    invitation.current?.scrollIntoView({
      block: 'nearest',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  }, [collaborationMode]);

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
    onSave(
      targetHandle,
      {
        kind,
        title: title.trim(),
        summary: summary.trim(),
        url: url.trim() || undefined,
        htmlSource: kind === 'interactive' && htmlSource.trim() ? htmlSource.trim() : undefined,
        thumbnailUrl: poster?.trim() || undefined,
        setupSnippet:
          (kind === 'skill' || kind === 'mcp') && setupSnippet.trim()
            ? setupSnippet.trim()
            : undefined,
        notesMarkdown: kind === 'research' && notesMarkdown.trim() ? notesMarkdown.trim() : undefined,
        metaLabel: metaLabel.trim() || KIND_LABELS[kind],
        collaborationMode,
        collaborationPrompt: collaborationPrompt.trim() || undefined,
        showInFeed: shareToTimeline,
        builtOn,
      },
      shareToTimeline,
    );
  };

  const kinds: Array<{ key: CommonsShowcaseKind; label: string }> = [
    { key: 'interactive', label: 'Interactive page' },
    { key: 'skill', label: 'Skill' },
    { key: 'mcp', label: 'MCP' },
    { key: 'repo', label: 'GitHub / Code' },
    { key: 'research', label: 'Research' },
  ];

  return (
    <Sheet
      title={parentItem ? 'Build on ' + parentItem.title : 'Share work'}
      close={onClose}
      className="ch-project"
      focusInput={!Editor && !window.matchMedia('(pointer: coarse)').matches}
    >
      <form className="pc-showcase-modal" onSubmit={handleSubmit}>
        <div className="pc-showcase-modal__body">
          {isCommonsPreview && !parentItem && (
            <p className="pc-showcase-modal__sub">Only visible in your local preview.</p>
          )}
          {parentItem && parentProfile && (
            <p className="pc-showcase-modal__sub">
              {isCommonsPreview && 'Local preview · '}Your version links back to the original and its creators.
            </p>
          )}
          <div className="pc-showcase-form">
            {Editor ? (
              <Editor
                source={htmlSource}
                onEdit={(html, image) => {
                  setHtmlSource(html);
                  setPoster(image);
                }}
              />
            ) : (
              <ProjectChoice<CommonsShowcaseKind> label="Format" options={kinds} value={kind} change={setKind} />
            )}

            {kind === 'repo' && !parentItem && !isCommonsPreview ? (
              <GithubRepoPicker
                selectedUrl={url}
                onPick={(repo) => {
                  setTitle(repo.name);
                  setSummary(repo.description || `${repo.fullName} on GitHub.`);
                  setUrl(repo.url);
                  setInvalidUrl(false);
                  setMetaLabel(
                    repo.metaLabel ||
                      [repo.latestReleaseTag ?? null, repo.language, repo.stars > 0 ? `${repo.stars} stars` : null, 'GitHub']
                        .filter(Boolean)
                        .join(' · '),
                  );
                }}
                onHydrated={(hydrated) => {
                  if (hydrated.metaLabel) {
                    setMetaLabel(hydrated.metaLabel);
                  }
                }}
              />
            ) : null}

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

            {!Editor && <div className="pc-showcase-form__field">
              <label htmlFor="sh-url">
                {kind === 'repo' ? 'GitHub URL' : 'Link (optional)'}
              </label>
              <input
                id="sh-url"
                type="url"
                autoCapitalize="off"
                spellCheck={false}
                pattern="https?://.+"
                title="Use an http or https link"
                placeholder={kind === 'repo' ? 'https://github.com/...' : 'https://...'}
                value={url}
                aria-invalid={invalidUrl || undefined}
                aria-describedby={invalidUrl ? 'sh-url-error' : undefined}
                onChange={(e) => {
                  setUrl(e.target.value);
                  if (invalidUrl) setInvalidUrl(!e.target.validity.valid);
                }}
                onBlur={(e) => setInvalidUrl(!e.currentTarget.validity.valid)}
                onInvalid={(e) => {
                  e.preventDefault();
                  setInvalidUrl(true);
                  e.currentTarget.focus();
                }}
              />
              {invalidUrl && (
                <span id="sh-url-error" role="alert">Use a complete link starting with http:// or https://.</span>
              )}
            </div>}

            {kind === 'interactive' && !Editor ? (
              <div className="pc-showcase-form__field">
                <label htmlFor="sh-html">Live HTML / SVG source (optional — runs directly on its page)</label>
                <textarea
                  id="sh-html"
                  rows={5}
                  className="pc-mono-input"
                  spellCheck={false}
                  autoCapitalize="off"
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
                  spellCheck={false}
                  autoCapitalize="off"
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

            {!Editor && <div className="pc-showcase-form__field">
              <label htmlFor="sh-thumb">Preview image URL (optional)</label>
              <input
                id="sh-thumb"
                type="url"
                autoCapitalize="off"
                spellCheck={false}
                pattern="https?://.+"
                title="Use an http or https image link"
                placeholder="https://..."
                value={poster}
                onChange={(e) => setPoster(e.target.value)}
              />
            </div>}

            {!Editor && <div className="pc-showcase-form__field">
              <label htmlFor="sh-meta">Details (optional)</label>
              <input
                id="sh-meta"
                type="text"
                placeholder="e.g. TypeScript · Open source, or Claude Code · Codex"
                value={metaLabel}
                onChange={(e) => setMetaLabel(e.target.value)}
              />
            </div>}

            <ProjectChoice<CommonsCollaborationMode>
              label="How can others participate?"
              options={(['showcase', 'build_on', 'collaborate'] as CommonsCollaborationMode[]).map((key) => ({
                key,
                label: COLLAB_LABELS[key],
              }))}
              value={collaborationMode}
              change={setCollaborationMode}
            />

            {collaborationMode !== 'showcase' ? (
              <div className="pc-showcase-form__field" ref={invitation}>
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

            <label className="pc-showcase-form__check">
              <input
                type="checkbox"
                checked={shareToTimeline}
                onChange={(e) => setShareToTimeline(e.target.checked)}
              />
              <span>Also share in the feed</span>
            </label>
          </div>
        </div>

        <div className="pc-showcase-modal__foot">
          <button type="button" className="ch-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="ch-primary"
            disabled={!title.trim() || !summary.trim() || invalidUrl}
          >
            {isCommonsPreview ? 'Add to preview' : parentItem ? 'Publish version' : 'Add to profile'}
          </button>
        </div>
      </form>
    </Sheet>
  );
}

export interface CollaborateRoomModalProps {
  targetProfile: CommonsProfile;
  item: CommonsShowcaseItem;
  onClose: () => void;
  onSubmit: (message: string, invitedCompanionName: string) => void;
}

export function CollaborateRoomModal({
  targetProfile,
  item,
  onClose,
  onSubmit,
}: CollaborateRoomModalProps) {
  const [message, setMessage] = useState('');
  const [companion, setCompanion] = useState('');
  const policies = useCommonsStore(s => s.policies);
  const profiles = useCommonsStore(s => s.profiles);
  const companionNames = Array.from(new Set(policies.filter(policy => {
    if (policy.dial === 'private' || policy.handle === targetProfile.handle) return false;
    const person = profiles.find(p => p.handle === policy.handle);
    return person && person.published !== false && person.availability !== 'quiet';
  }).map(p => p.name)));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;
    onSubmit(message.trim(), companionNames.includes(companion) ? companion : '');
  };

  return (
    <Sheet
      title={'Collaborate on ' + item.title}
      close={onClose}
      className="ch-project"
      focusInput={!window.matchMedia('(pointer: coarse)').matches}
    >
      <form className="pc-showcase-modal" onSubmit={handleSubmit}>
        <div className="pc-showcase-modal__body">
          <p className="pc-showcase-modal__sub">
            {isCommonsPreview ? 'This invitation stays in your local preview.'
              : `Invite ${targetProfile.displayName} to work with you. They can accept or decline.`}
          </p>
          <div className="pc-showcase-form">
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
                <label htmlFor="col-comp">Suggest another collaborator (optional)</label>
                <select
                  id="col-comp"
                  value={companion}
                  onChange={(e) => setCompanion(e.target.value)}
                >
                  <option value="">Just me</option>
                  {companionNames.map((name) => (
                    <option key={name} value={name}>
                      Suggest {name}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
          </div>
        </div>

        <div className="pc-showcase-modal__foot">
          <button type="button" className="ch-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="ch-primary" disabled={!message.trim()}>
            {isCommonsPreview ? 'Save invitation' : 'Send invitation'}
          </button>
        </div>
      </form>
    </Sheet>
  );
}
