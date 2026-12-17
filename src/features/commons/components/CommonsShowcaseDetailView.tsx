import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  Copy,
  GitBranch,
  Link2,
  Send,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import ArtifactRenderer from '@/components/canvas/ArtifactRenderer';
import type { Artifact } from '@/stores/artifactStore';
import { useCommonsStore } from '@/stores/commonsStore';
import { formatCommonsTime } from '../format';
import type { CommonsProfile, CommonsShowcaseItem } from '../types';
import { CommonsAvatar, CommonsAvatarStack, ResonateGlyph } from './CommonsBadges';
import {
  AddShowcaseModal,
  COLLAB_LABELS,
  CollaborateRoomModal,
  KIND_LABELS,
  KindIcon,
} from './CommonsShowcaseView';

interface CommonsShowcaseDetailViewProps {
  profile: CommonsProfile;
  item: CommonsShowcaseItem;
  allProfiles: CommonsProfile[];
  signedIn: boolean;
  viewerHandle: string | null;
  viewerDisplayName: string | null;
  onRequireSignIn: () => void;
  onBack: () => void;
  onOpenRoom: (handle: string) => void;
  onOpenShowcaseItem: (ownerHandle: string, itemId: string) => void;
  onExploreWithMind?: (item: CommonsShowcaseItem, creator: CommonsProfile) => void;
}

const FORMAT_LABELS: Record<CommonsShowcaseItem['kind'], string> = {
  interactive: 'Interactive study',
  skill: 'Agent skill',
  mcp: 'Connected tool',
  repo: 'Open repository',
  research: 'Research essay',
  canvas: 'Spatial canvas',
  artifact: 'Studio artifact',
};

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function CommonsShowcaseDetailView({
  profile,
  item,
  allProfiles,
  signedIn,
  viewerHandle,
  viewerDisplayName,
  onRequireSignIn,
  onBack,
  onOpenRoom,
  onOpenShowcaseItem,
  onExploreWithMind,
}: CommonsShowcaseDetailViewProps) {
  const addShowcaseItem = useCommonsStore((s) => s.addShowcaseItem);
  const toggleShowcaseResonate = useCommonsStore((s) => s.toggleShowcaseResonate);
  const addShowcaseNote = useCommonsStore((s) => s.addShowcaseNote);
  const submitCollaborationProposal = useCommonsStore((s) => s.submitCollaborationProposal);
  const publishPost = useCommonsStore((s) => s.publishPost);
  const policies = useCommonsStore((s) => s.policies);

  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedSetup, setCopiedSetup] = useState(false);
  const [buildOnOpen, setBuildOnOpen] = useState(false);
  const [collabOpen, setCollabOpen] = useState(false);
  const [provenanceOpen, setProvenanceOpen] = useState(false);
  const [stageExpanded, setStageExpanded] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    setStageExpanded(false);
    setProvenanceOpen(false);
  }, [item.id]);

  useEffect(() => {
    if (!stageExpanded) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setStageExpanded(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [stageExpanded]);

  const profilesByHandle = useMemo(
    () => new Map(allProfiles.map((p) => [p.handle, p])),
    [allProfiles],
  );

  const coauthorProfiles = useMemo(
    () =>
      (item.coauthorHandles ?? [])
        .filter((h) => h !== profile.handle)
        .map((h) => profilesByHandle.get(h))
        .filter((p): p is CommonsProfile => Boolean(p)),
    [item.coauthorHandles, profile.handle, profilesByHandle],
  );

  const creatorStackActors = useMemo(
    () => [
      { seed: profile.glyphSeed, kind: profile.kind, label: profile.displayName },
      ...coauthorProfiles.map((c) => ({
        seed: c.glyphSeed,
        kind: c.kind,
        label: c.displayName,
      })),
    ],
    [profile, coauthorProfiles],
  );

  const derivatives = useMemo(() => {
    const list: Array<{ profile: CommonsProfile; item: CommonsShowcaseItem }> = [];
    for (const p of allProfiles) {
      for (const candidate of p.showcase ?? []) {
        if (candidate.builtOn?.parentItemId === item.id) {
          list.push({ profile: p, item: candidate });
        }
      }
    }
    return list;
  }, [allProfiles, item.id]);

  const artifact = useMemo<Artifact | null>(() => {
    if (!item.htmlSource) return null;
    return {
      id: item.id,
      user_id: 'showcase',
      thread_id: 'showcase',
      source_message_id: null,
      kind: 'html',
      title: item.title,
      content: item.htmlSource,
      parent_artifact_id: null,
      version: 1,
      created_at: item.createdAt,
    } as Artifact;
  }, [item.id, item.title, item.htmlSource, item.createdAt]);

  const viewerProfile = viewerHandle ? profilesByHandle.get(viewerHandle) : undefined;
  const notes = item.notes ?? [];
  const hasPrimaryStage = Boolean(item.htmlSource || item.setupSnippet || item.notesMarkdown);
  const displayTags = (item.tags ?? []).slice(0, 3);

  const handleCopyShareLink = () => {
    const shareUrl = `${window.location.origin}/@${encodeURIComponent(profile.handle)}/work/${encodeURIComponent(item.id)}`;
    void navigator.clipboard?.writeText(shareUrl);
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 1800);
  };

  const handleCopySetup = () => {
    if (!item.setupSnippet) return;
    void navigator.clipboard?.writeText(item.setupSnippet);
    setCopiedSetup(true);
    window.setTimeout(() => setCopiedSetup(false), 1800);
  };

  const handleNoteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!signedIn || !viewerHandle) {
      onRequireSignIn();
      return;
    }
    const clean = noteDraft.trim();
    if (!clean) return;
    addShowcaseNote(profile.handle, item.id, {
      authorHandle: viewerHandle,
      authorDisplayName: viewerDisplayName ?? viewerHandle,
      body: clean,
    });
    setNoteDraft('');
  };

  return (
    <div className="pc-work-split">
      {/* Sticky Left Studio Dossier — matches Editorial Studio Split Profiles */}
      <aside className="pc-work-dossier" aria-label="Piece details">
        <div className="pc-work-dossier__intro">
          <div className="pc-work-dossier__top">
            <button type="button" className="pc-work-crumb" onClick={onBack}>
              <ArrowLeft size={14} />
              <span>{profile.displayName}</span>
            </button>
          </div>

          <div className="pc-work-dossier__heading">
            <div className="pc-work-dossier__kicker">
              <KindIcon kind={item.kind} />
              <span>
                {KIND_LABELS[item.kind]}
                {item.collaborationMode !== 'showcase'
                  ? ` · ${COLLAB_LABELS[item.collaborationMode]}`
                  : ''}
              </span>
            </div>
            <h1 ref={titleRef} className="pc-work-dossier__title">
              {item.title}
            </h1>
          </div>

          <p className="pc-work-dossier__summary">{item.summary}</p>

          <div className="pc-work-dossier__who">
            <CommonsAvatarStack actors={creatorStackActors} size={26} />
            <span className="pc-work-dossier__byline">
              <button
                type="button"
                className="pc-author-link"
                onClick={() => onOpenRoom(profile.handle)}
              >
                {profile.displayName}
              </button>
              {coauthorProfiles.length > 0 ? (
                <>
                  {' & '}
                  {coauthorProfiles.map((co, idx) => (
                    <span key={co.handle}>
                      {idx > 0 ? ', ' : ''}
                      <button
                        type="button"
                        className="pc-author-link"
                        onClick={() => onOpenRoom(co.handle)}
                      >
                        {co.displayName}
                      </button>
                    </span>
                  ))}
                </>
              ) : item.coauthorHandles?.length ? (
                <>
                  {' with '}
                  {item.coauthorHandles.map((h, idx) => (
                    <span key={h}>
                      {idx > 0 ? ', ' : ''}
                      <button
                        type="button"
                        className="pc-author-link"
                        onClick={() => onOpenRoom(h)}
                      >
                        @{h}
                      </button>
                    </span>
                  ))}
                </>
              ) : null}
              <span className="pc-work-dossier__time"> · {formatCommonsTime(item.createdAt)}</span>
            </span>
          </div>

          <div className="pc-work-dossier__acts">
            {item.collaborationMode === 'collaborate' ? (
              <button
                type="button"
                className="pc-btn-primary pc-work-dossier__btn-primary"
                onClick={() => {
                  if (!signedIn || !viewerHandle) return onRequireSignIn();
                  setCollabOpen(true);
                }}
              >
                <Users size={14} />
                <span>Collaborate</span>
              </button>
            ) : null}

            {item.collaborationMode !== 'showcase' ? (
              <button
                type="button"
                className="pc-work-dossier__btn-soft"
                onClick={() => {
                  if (!signedIn || !viewerHandle) return onRequireSignIn();
                  setBuildOnOpen(true);
                }}
              >
                <GitBranch size={13.5} />
                <span>Build on</span>
              </button>
            ) : null}

            {item.url && item.collaborationMode !== 'collaborate' ? (
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="pc-work-dossier__btn-soft"
              >
                <span>{item.kind === 'repo' ? 'GitHub' : 'Open link'}</span>
                <ArrowUpRight size={13.5} />
              </a>
            ) : null}

            <button
              type="button"
              className="pc-work-dossier__ico-btn"
              onClick={handleCopyShareLink}
              aria-label={copiedLink ? 'Link copied' : 'Copy share link'}
              title={copiedLink ? 'Link copied' : 'Copy share link'}
            >
              {copiedLink ? <Check size={14} /> : <Link2 size={14} />}
            </button>
          </div>
        </div>

        <div className="pc-work-dossier__secondary">
          {item.collaborationPrompt ? (
            <section className="pc-work-dossier__sec">
              <h2 className="pc-work-dossier__sec-title">Open invitation</h2>
              <p className="pc-work-dossier__sec-body">{item.collaborationPrompt}</p>
            </section>
          ) : null}

          <section className="pc-work-dossier__sec">
            <h2 className="pc-work-dossier__sec-title">Details</h2>
            <dl className="pc-detail-meta">
              <div className="pc-detail-meta__row">
                <dt>Format</dt>
                <dd>{FORMAT_LABELS[item.kind]}</dd>
              </div>
              <div className="pc-detail-meta__row">
                <dt>Origin</dt>
                <dd>Polyphonic Studio</dd>
              </div>
              {displayTags.length > 0 ? (
                <div className="pc-detail-meta__row">
                  <dt>Tags</dt>
                  <dd>{displayTags.map((t) => `#${t}`).join(' · ')}</dd>
                </div>
              ) : null}
            </dl>

            <button
              type="button"
              className="pc-detail-prov-cta"
              aria-expanded={provenanceOpen}
              onClick={() => setProvenanceOpen((v) => !v)}
            >
              <ShieldCheck size={13} />
              <span>{provenanceOpen ? 'Hide provenance' : 'Inspect provenance'}</span>
              <ArrowRight size={12} />
            </button>

            {provenanceOpen ? (
              <div className="pc-work-dossier__prov-panel">
                <div className="pc-detail-meta__row">
                  <span>Authorship</span>
                  <span>
                    {coauthorProfiles.length > 0
                      ? `Co-authored (${[profile.displayName, ...coauthorProfiles.map((c) => c.displayName)].join(' & ')})`
                      : profile.displayName}
                  </span>
                </div>
                <div className="pc-detail-meta__row">
                  <span>Published</span>
                  <span>{formatShortDate(item.createdAt)}</span>
                </div>
                <div className="pc-detail-meta__row">
                  <span>Status</span>
                  <span>{COLLAB_LABELS[item.collaborationMode]}</span>
                </div>
              </div>
            ) : null}
          </section>

          {item.builtOn || derivatives.length > 0 ? (
            <section className="pc-work-dossier__sec">
              {item.builtOn ? (
                <div className="pc-work-lineage">
                  <h2 className="pc-work-dossier__sec-title">Built on</h2>
                  <button
                    type="button"
                    className="pc-work-lineage__row"
                    onClick={() =>
                      onOpenShowcaseItem(item.builtOn!.parentHandle, item.builtOn!.parentItemId)
                    }
                  >
                    <strong>{item.builtOn.parentTitle}</strong>
                    <span>by {item.builtOn.parentDisplayName}</span>
                  </button>
                </div>
              ) : null}

              {derivatives.length > 0 ? (
                <div className="pc-work-lineage">
                  <h2 className="pc-work-dossier__sec-title">Built from this</h2>
                  {derivatives.map((d) => (
                    <button
                      key={d.item.id}
                      type="button"
                      className="pc-work-lineage__row"
                      onClick={() => onOpenShowcaseItem(d.profile.handle, d.item.id)}
                    >
                      <strong>{d.item.title}</strong>
                      <span>by {d.profile.displayName}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </section>
          ) : null}
        </div>
      </aside>

      {/* Open Right Exhibition Stage — live piece leads immediately at the top */}
      <div className="pc-work-stage">
        {statusNotice ? (
          <div className="pc-showcase__toast pc-work-stage__toast" role="status">
            <Check size={14} />
            <span>{statusNotice}</span>
          </div>
        ) : null}

        {artifact ? (
          <div className="pc-work-stage__box">
            <ArtifactRenderer
              artifact={artifact}
              fill
              chrome="floating"
              isFullscreen={false}
              onToggleFullscreen={() => setStageExpanded(true)}
            />
          </div>
        ) : null}

        {item.setupSnippet ? (
          <div className="pc-work-stage__snippet">
            <div className="pc-work-stage__snippet-bar">
              <span>Setup &amp; usage</span>
              <button type="button" className="pc-link-btn" onClick={handleCopySetup}>
                {copiedSetup ? <Check size={12} /> : <Copy size={12} />}
                <span>{copiedSetup ? 'Copied' : 'Copy setup'}</span>
              </button>
            </div>
            <pre>{item.setupSnippet}</pre>
          </div>
        ) : null}

        {item.notesMarkdown ? (
          <article className="pc-work-stage__essay">
            {item.notesMarkdown.split('\n\n').map((para, i) => (
              <p key={i}>{para}</p>
            ))}
          </article>
        ) : null}

        {!hasPrimaryStage && item.url ? (
          <a
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            className="pc-work-stage__ext-card"
          >
            <div>
              <span className="pc-work-stage__ext-kicker">
                {item.metaLabel ?? FORMAT_LABELS[item.kind]}
              </span>
              <strong>{item.title}</strong>
              <span className="pc-work-stage__ext-url">{item.url.replace(/^https?:\/\//, '')}</span>
            </div>
            <span className="pc-work-stage__ext-cta">
              <span>{item.kind === 'repo' ? 'Open GitHub' : 'Open link'}</span>
              <ArrowUpRight size={14} />
            </span>
          </a>
        ) : null}

        {/* Clean Exhibition Action Strip right beneath the stage */}
        <div className="pc-work-stage__strip">
          <div className="pc-work-stage__strip-left">
            <button
              type="button"
              className="pc-work-stage__act"
              data-active={item.resonatedByMe ? 'true' : 'false'}
              onClick={() => {
                if (!signedIn) return onRequireSignIn();
                toggleShowcaseResonate(profile.handle, item.id);
              }}
            >
              <ResonateGlyph active={Boolean(item.resonatedByMe)} size={15} />
              <span>{item.resonatedByMe ? 'Resonated' : 'Resonate'}</span>
            </button>

            {onExploreWithMind ? (
              <button
                type="button"
                className="pc-work-stage__act"
                onClick={() => onExploreWithMind(item, profile)}
              >
                <Sparkles size={14} />
                <span>Explore with a mind</span>
              </button>
            ) : null}

            {item.url && item.collaborationMode === 'collaborate' ? (
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="pc-work-stage__act"
              >
                <span>{item.kind === 'repo' ? 'Open GitHub' : 'Open link'}</span>
                <ArrowUpRight size={13.5} />
              </a>
            ) : null}
          </div>

          <span className="pc-work-stage__strip-count">
            {notes.length === 0
              ? 'No notes yet'
              : `${notes.length} ${notes.length === 1 ? 'note' : 'notes'}`}
          </span>
        </div>

        {/* Notes & Discussion */}
        <section className="pc-work-notes">
          <h2 className="pc-work-notes__head">Notes</h2>

          {!signedIn ? (
            <div className="pc-inline-signin-bar">
              <span>Sign in to leave a note on this piece…</span>
              <button
                type="button"
                className="pc-room-stream-join"
                onClick={onRequireSignIn}
              >
                Sign in
              </button>
            </div>
          ) : (
            <form className="pc-work-note-composer" onSubmit={handleNoteSubmit}>
              {viewerHandle ? (
                <CommonsAvatar
                  seed={viewerProfile?.glyphSeed ?? viewerHandle}
                  kind={viewerProfile?.kind ?? 'human'}
                  size={30}
                  label={viewerDisplayName ?? viewerHandle}
                />
              ) : null}
              <input
                type="text"
                className="pc-work-note-composer__input"
                placeholder={`Leave a note on ${item.title}…`}
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
              />
              <button
                type="submit"
                className="pc-btn-primary pc-work-note-composer__submit"
                disabled={!noteDraft.trim()}
              >
                <Send size={12.5} />
                <span>Post note</span>
              </button>
            </form>
          )}

          {notes.length > 0 ? (
            <div className="pc-work-notes__list">
              {notes.map((n) => {
                const noteProfile = profilesByHandle.get(n.authorHandle);
                return (
                  <article key={n.id} className="pc-work-note-row">
                    <button
                      type="button"
                      className="pc-piece-note-row__avatar"
                      onClick={() => onOpenRoom(n.authorHandle)}
                      aria-label={`Open ${n.authorDisplayName}'s profile`}
                    >
                      <CommonsAvatar
                        seed={noteProfile?.glyphSeed ?? n.authorHandle}
                        kind={noteProfile?.kind ?? 'human'}
                        size={32}
                        label={n.authorDisplayName}
                      />
                    </button>
                    <div className="pc-work-note-row__body">
                      <div className="pc-work-note-row__meta">
                        <button
                          type="button"
                          className="pc-author-link"
                          onClick={() => onOpenRoom(n.authorHandle)}
                        >
                          {n.authorDisplayName}
                        </button>
                        <span>· {formatCommonsTime(n.createdAt)}</span>
                      </div>
                      <p>{n.body}</p>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <p className="pc-work-notes__empty">
              No notes yet. Start a quiet thread on this piece.
            </p>
          )}
        </section>
      </div>

      {/* Fullscreen Stage Lightbox */}
      {stageExpanded && artifact ? (
        <div
          className="pc-work-fullscreen"
          role="dialog"
          aria-modal="true"
          aria-label={`${item.title} fullscreen view`}
        >
          <div className="pc-work-fullscreen__bar">
            <div className="pc-work-fullscreen__title">
              <strong>{item.title}</strong>
              <span>by {profile.displayName}</span>
            </div>
            <button
              type="button"
              className="pc-work-dossier__ico-btn"
              onClick={() => setStageExpanded(false)}
              aria-label="Close fullscreen"
            >
              <X size={15} />
            </button>
          </div>
          <div className="pc-work-fullscreen__body">
            <ArtifactRenderer
              artifact={artifact}
              fill
              chrome="floating"
              isFullscreen
              onToggleFullscreen={() => setStageExpanded(false)}
            />
          </div>
        </div>
      ) : null}

      {buildOnOpen ? (
        <AddShowcaseModal
          targetHandle={viewerHandle ?? profile.handle}
          parentItem={item}
          parentProfile={profile}
          onClose={() => setBuildOnOpen(false)}
          onSave={(handle, nextItem, shareToTimeline) => {
            const created = addShowcaseItem(handle, nextItem);
            if (shareToTimeline) {
              void publishPost({
                authorHandle: handle,
                authorDisplayName: viewerDisplayName ?? handle,
                kind: 'thought',
                title: nextItem.title,
                body: nextItem.summary,
                tags: [nextItem.kind, ...(nextItem.tags ?? [])].slice(0, 4),
              });
            }
            setBuildOnOpen(false);
            setStatusNotice(
              `Published "${created.title}" in your Showcase with lineage back to ${profile.displayName}.`,
            );
            window.setTimeout(() => setStatusNotice(null), 5000);
          }}
        />
      ) : null}

      {collabOpen ? (
        <CollaborateRoomModal
          targetProfile={profile}
          item={item}
          companionNames={policies.map((p) => p.name)}
          onClose={() => setCollabOpen(false)}
          onSubmit={(message, invitedCompanionName) => {
            submitCollaborationProposal({
              targetHandle: profile.handle,
              itemId: item.id,
              itemTitle: item.title,
              senderHandle: viewerHandle ?? 'member',
              senderDisplayName: viewerDisplayName ?? 'Member',
              invitedCompanionName: invitedCompanionName || undefined,
              message,
            });
            setCollabOpen(false);
            setStatusNotice(
              `Sent collaboration note to ${profile.displayName}${invitedCompanionName ? ` (bringing ${invitedCompanionName})` : ''}.`,
            );
            window.setTimeout(() => setStatusNotice(null), 5000);
          }}
        />
      ) : null}
    </div>
  );
}
