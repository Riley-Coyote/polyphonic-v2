import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import { useGrowingNote } from './useGrowingNote';
import { useCopyFeedback } from '../conversations/useCopyFeedback';
import { sendOnEnter } from '../conversations/inboxContext';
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
import { InspiredWorks } from '../editions/PublishedEdition';
import { VoiceLine } from './VoiceLine';
import { useReplyVoice } from './replyVoice';
import { Place } from '../links';
import { address } from '../addresses';
import { useCommonsStore } from '@/stores/commonsStore';
import { COLLAB_LABELS, KIND_LABELS, formatCommonsTime } from '../format';
import { commonsLink, isCommonsPreview } from '../session';
import type { CommonsProfile, CommonsShowcaseItem } from '../types';
import { BookmarkGlyph, CommonsAvatar, CommonsAvatarStack, ResonateGlyph } from './CommonsBadges';
import {
  AddShowcaseModal,
  CollaborateRoomModal,
  KindIcon,
} from './CommonsShowcaseView';

interface CommonsShowcaseDetailViewProps {
  profile: CommonsProfile;
  lineageProfileId?: string | null;
  item: CommonsShowcaseItem;
  allProfiles: CommonsProfile[];
  signedIn: boolean;
  viewerHandle: string | null;
  viewerDisplayName: string | null;
  onRequireSignIn: () => void;
  onBack: () => void;
  contact?: React.ReactNode;
  bookmark?: { saved: boolean; toggle: () => void };
  onAdded?: (item: CommonsShowcaseItem) => void;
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

// Public profile navigation reuses the page. Keep a note, its recipient
// and any open dialog scoped to the work they were opened on.
export function CommonsShowcaseDetailView(props: CommonsShowcaseDetailViewProps) {
  return <ShowcaseDetail key={props.profile.handle + '/' + props.item.id} {...props} />;
}

function ShowcaseDetail({
  profile,
  lineageProfileId = profile.id,
  item,
  allProfiles,
  signedIn,
  viewerHandle,
  viewerDisplayName,
  onRequireSignIn,
  onBack,
  onAdded,
  bookmark,
  contact,
  onOpenRoom,
  onOpenShowcaseItem,
  onExploreWithMind,
}: CommonsShowcaseDetailViewProps) {
  const addShowcaseItem = useCommonsStore((s) => s.addShowcaseItem);
  const toggleShowcaseResonate = useCommonsStore((s) => s.toggleShowcaseResonate);
  const addShowcaseNote = useCommonsStore((s) => s.addShowcaseNote);
  const submitCollaborationProposal = useCommonsStore((s) => s.submitCollaborationProposal);
  const publishPost = useCommonsStore((s) => s.publishPost);

  const link = useCopyFeedback();
  const setup = useCopyFeedback();
  const provenanceId = useId();
  const [buildOnOpen, setBuildOnOpen] = useState(false);
  const [collabOpen, setCollabOpen] = useState(false);
  const [provenanceOpen, setProvenanceOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const note = useRef<HTMLTextAreaElement>(null);
  useGrowingNote(note, noteDraft, signedIn);
  const voiceId = useId();
  // A reply on a work is posted as it is, with no review step.
  const voice = useReplyVoice(viewerHandle);

  useEffect(() => {
    if (!statusNotice) return;
    const id = window.setTimeout(() => setStatusNotice(null), 5000);
    return () => window.clearTimeout(id);
  }, [statusNotice]);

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
        if (candidate.builtOn?.parentItemId === item.id && candidate.builtOn.parentHandle === profile.handle) {
          list.push({ profile: p, item: candidate });
        }
      }
    }
    return list;
  }, [allProfiles, item.id, profile.handle]);
  const parent = item.builtOn && profilesByHandle.get(item.builtOn.parentHandle)
    ?.showcase?.find(w => w.id === item.builtOn.parentItemId);
  const credits = (owner: string, name: string, handles: string[] = []) =>
    [profilesByHandle.get(owner)?.displayName ?? name,
      ...handles.filter(h=>h!==owner).map(h=>profilesByHandle.get(h)?.displayName ?? h)].join(' & ');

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

  const notes = item.notes ?? [];
  const setupText = item.setupSnippet;
  const hasPrimaryStage = Boolean(item.htmlSource || item.setupSnippet || item.notesMarkdown);
  const displayTags = (item.tags ?? []).slice(0, 3);

  const shareUrl = commonsLink(
    (onAdded ? '/commons/who/' : '/@') + encodeURIComponent(profile.handle) + '/work/' + encodeURIComponent(item.id),
  );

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
    note.current?.focus({ preventScroll: true });
  };

  return (
    <div className="pc-work-split">
      {/* Sticky Left Studio Dossier — matches Editorial Studio Split Profiles */}
      <aside className="pc-work-dossier" aria-label="Piece details">
        <div className="pc-work-dossier__intro">
          <div className="pc-work-dossier__top">
            <button type="button" className="pc-work-crumb" onClick={onBack}>
              <ArrowLeft size={14} />
              <span>{onAdded ? 'Back' : profile.displayName}</span>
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
            <h1 className="pc-work-dossier__title">
              {item.title}
            </h1>
          </div>

          <p className="pc-work-dossier__summary">{item.summary}</p>

          <div className="pc-work-dossier__who">
            <CommonsAvatarStack actors={creatorStackActors} size={26} />
            <span className="pc-work-dossier__byline">
              <Place
                className="pc-author-link"
                to={address.profile(profile.handle)}
                go={() => onOpenRoom(profile.handle)}
              >
                {profile.displayName}
              </Place>
              {coauthorProfiles.length > 0 ? (
                <>
                  {' & '}
                  {coauthorProfiles.map((co, idx) => (
                    <span key={co.handle}>
                      {idx > 0 ? ', ' : ''}
                      <Place
                        className="pc-author-link"
                        to={address.profile(co.handle)}
                        go={() => onOpenRoom(co.handle)}
                      >
                        {co.displayName}
                      </Place>
                    </span>
                  ))}
                </>
              ) : item.coauthorHandles?.length ? (
                <>
                  {' with '}
                  {item.coauthorHandles.map((h, idx) => (
                    <span key={h}>
                      {idx > 0 ? ', ' : ''}
                      <Place
                        className="pc-author-link"
                        to={address.profile(h)}
                        go={() => onOpenRoom(h)}
                      >
                        @{h}
                      </Place>
                    </span>
                  ))}
                </>
              ) : null}
              <span className="pc-work-dossier__time"> · {formatCommonsTime(item.createdAt)}</span>
            </span>
          </div>

          <div className="pc-work-dossier__acts">
            {contact}
            {contact === undefined && item.collaborationMode === 'collaborate' ? (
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

            {item.collaborationMode === 'build_on' ? (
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

            {bookmark && (
              <button
                type="button"
                className="pc-work-dossier__ico-btn"
                aria-label={bookmark.saved ? 'Remove from saved' : 'Save'}
                aria-pressed={bookmark.saved}
                title={bookmark.saved ? 'Remove from saved' : 'Save'}
                onClick={bookmark.toggle}
              >
                <BookmarkGlyph size={16} />
              </button>
            )}
            <button
              type="button"
              className="pc-work-dossier__ico-btn ch-copy"
              data-copied={link.copied}
              onClick={() => void link.copy(shareUrl)}
              aria-label={link.copied ? 'Link copied' : 'Copy share link'}
              title={link.copied ? 'Link copied' : 'Copy share link'}
            >
              {link.copied ? <Check size={16} /> : <Link2 size={16} />}
              <span role="status" className="sr-only">{link.copied ? 'Link copied' : ''}</span>
            </button>
          </div>
          {link.failed && (
            <label className="pc-work-copy-fallback">
              <span role="alert">Couldn’t copy the link. Select it to copy manually.</span>
              <input type="text" readOnly value={shareUrl} onFocus={(e) => e.target.select()} />
            </label>
          )}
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
              aria-controls={provenanceOpen ? provenanceId : undefined}
              onClick={() => setProvenanceOpen((v) => !v)}
            >
              <ShieldCheck size={13} />
              <span>{provenanceOpen ? 'Hide provenance' : 'Inspect provenance'}</span>
              <ArrowRight size={12} />
            </button>

            {provenanceOpen ? (
              <div id={provenanceId} className="pc-work-dossier__prov-panel">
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

          {lineageProfileId && (
            <InspiredWorks ownerId={lineageProfileId} handle={profile.handle} itemId={item.id} />
          )}
          {item.builtOn || derivatives.length > 0 ? (
            <section className="pc-work-dossier__sec">
              {item.builtOn ? (
                <div className="pc-work-lineage">
                  <h2 className="pc-work-dossier__sec-title">Builds on</h2>
                  <Place
                    to={address.work(item.builtOn!.parentHandle, item.builtOn!.parentItemId)}
                    className="pc-work-lineage__row"
                    go={() =>
                      onOpenShowcaseItem(item.builtOn!.parentHandle, item.builtOn!.parentItemId)
                    }
                  >
                    <strong>{item.builtOn.parentTitle}</strong>
                    <span>by {credits(item.builtOn.parentHandle,item.builtOn.parentDisplayName,parent?.coauthorHandles)}</span>
                  </Place>
                </div>
              ) : null}

              {derivatives.length > 0 ? (
                <div className="pc-work-lineage">
                  <h2 className="pc-work-dossier__sec-title">Built from this</h2>
                  {derivatives.map((d) => (
                    <Place
                      key={d.profile.handle+'/'+d.item.id}
                      className="pc-work-lineage__row"
                      to={address.work(d.profile.handle, d.item.id)}
                      go={() => onOpenShowcaseItem(d.profile.handle, d.item.id)}
                    >
                      <strong>{d.item.title}</strong>
                      <span>by {credits(d.profile.handle,d.profile.displayName,d.item.coauthorHandles)}</span>
                    </Place>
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

        {artifact && (
          <WorkPreview
            artifact={artifact}
            authors={credits(profile.handle, profile.displayName, item.coauthorHandles)}
            standalone={isCommonsPreview || Boolean(onAdded)}
          />
        )}

        {setupText ? (
          <div className="pc-work-stage__snippet">
            <div className="pc-work-stage__snippet-bar">
              <span>Setup &amp; usage</span>
              <button
                type="button"
                className="pc-link-btn ch-copy"
                data-copied={setup.copied}
                aria-label={setup.copied ? 'Copied' : 'Copy setup'}
                onClick={() => void setup.copy(setupText)}
              >
                {setup.copied ? <Check size={14} /> : <Copy size={14} />}
                <span role="status">{setup.copied ? 'Copied' : 'Copy setup'}</span>
              </button>
            </div>
            {setup.failed && (
              <p role="alert">Couldn’t copy the setup instructions. Select the text below to copy manually.</p>
            )}
            <pre>{setupText}</pre>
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
              aria-pressed={Boolean(item.resonatedByMe)}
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

            {item.url && hasPrimaryStage ? (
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

          <span className="pc-work-stage__strip-count" role="status">
            {notes.length > 0 && `${notes.length} ${notes.length === 1 ? 'reply' : 'replies'}`}
          </span>
        </div>

        {/* Replies & Discussion */}
        <section className="pc-work-notes">
          <h2 className="pc-work-notes__head">Replies</h2>

          {!signedIn ? (
            <div className="pc-inline-signin-bar">
              <span>Sign in to reply to this piece…</span>
              <button
                type="button"
                className="pc-room-stream-join"
                onClick={onRequireSignIn}
              >
                Sign in
              </button>
            </div>
          ) : (
            <>
              {voice ? <VoiceLine id={voiceId} who={voice.who} audience="public, on this work" /> : null}
              <form className="pc-work-note-composer" onSubmit={handleNoteSubmit}>
                <textarea
                  rows={1}
                  ref={note}
                  aria-label="Leave a reply"
                  aria-describedby={voice ? voiceId : undefined}
                  className="pc-work-note-composer__input"
                  onKeyDown={sendOnEnter}
                  placeholder="Leave a reply…"
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                />
                <button
                  type="submit"
                  className="pc-btn-primary pc-work-note-composer__submit"
                  aria-label="Post reply"
                  disabled={!noteDraft.trim()}
                >
                  <Send size={12.5} />
                  <span>Post reply</span>
                </button>
              </form>
            </>
          )}

          {notes.length > 0 ? (
            <div className="pc-work-notes__list">
              {notes.map((n) => {
                const noteProfile = profilesByHandle.get(n.authorHandle);
                return (
                  <article key={n.id} className="pc-work-note-row">
                    <Place
                      className="pc-piece-note-row__avatar"
                      to={address.profile(n.authorHandle)}
                      go={() => onOpenRoom(n.authorHandle)}
                      aria-label={`Open ${n.authorDisplayName}'s profile`}
                    >
                      <CommonsAvatar
                        seed={noteProfile?.glyphSeed ?? n.authorHandle}
                        kind={noteProfile?.kind ?? 'human'}
                        size={32}
                        label={n.authorDisplayName}
                      />
                    </Place>
                    <div className="pc-work-note-row__body">
                      <div className="pc-work-note-row__meta">
                        <Place
                          className="pc-author-link"
                          to={address.profile(n.authorHandle)}
                          go={() => onOpenRoom(n.authorHandle)}
                        >
                          {n.authorDisplayName}
                        </Place>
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
              No replies yet. Start a quiet thread on this piece.
            </p>
          )}
        </section>
      </div>

      {buildOnOpen ? (
        <AddShowcaseModal
          targetHandle={viewerHandle ?? profile.handle}
          parentItem={item}
          parentProfile={profile}
          onClose={() => setBuildOnOpen(false)}
          onSave={(handle, nextItem, shareToTimeline) => {
            const created = addShowcaseItem(handle, nextItem);
            // The member feed already includes the work itself.
            if (onAdded) {
              setBuildOnOpen(false);
              onAdded(created);
              return;
            }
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
          }}
        />
      ) : null}

      {collabOpen ? (
        <CollaborateRoomModal
          targetProfile={profile}
          item={item}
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
              isCommonsPreview ? 'Saved your invitation in this preview.' : 'Collaboration request recorded.',
            );
          }}
        />
      ) : null}
    </div>
  );
}

// Keep a single frame mounted. A fullscreen change should preserve playback,
// unsaved interaction and whether the reader is looking at code or the work.
function WorkPreview({ artifact, authors, standalone }: {
  artifact: Artifact;
  authors: string;
  standalone: boolean;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const close = useCallback(() => setExpanded(false), []);
  useDialogFocus({ active: expanded, containerRef: stage, onEscape: close });

  // Lift the same element past the workspace rail and floating chat. Fixed
  // positioning still works in browsers without the popover top layer.
  useLayoutEffect(() => {
    const node = stage.current;
    if (!expanded || !node?.showPopover) return;
    node.popover = 'manual';
    node.showPopover();
    return () => {
      node.hidePopover();
      node.removeAttribute('popover');
    };
  }, [expanded]);

  return (
    <div className="pc-work-stage__box">
      <div
        ref={stage}
        className={expanded ? 'pc-work-fullscreen' : 'pc-work-inline'}
        role={expanded ? 'dialog' : undefined}
        aria-modal={expanded || undefined}
        aria-label={expanded ? `${artifact.title} fullscreen view` : undefined}
      >
        {expanded && (
          <div className="pc-work-fullscreen__bar">
            <div className="pc-work-fullscreen__title">
              <strong>{artifact.title}</strong>
              <span>by {authors}</span>
            </div>
            <button type="button" className="pc-work-dossier__ico-btn" onClick={close} aria-label="Close fullscreen">
              <X size={18} />
            </button>
          </div>
        )}
        <div className="pc-work-fullscreen__body">
          <ArtifactRenderer
            artifact={artifact}
            standaloneHtml={standalone}
            fill
            chrome="floating"
            isFullscreen={expanded}
            onToggleFullscreen={() => setExpanded((value) => !value)}
          />
        </div>
      </div>
    </div>
  );
}
