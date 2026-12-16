import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  Copy,
  GitBranch,
  Link2,
  Send,
  Sparkles,
  Users,
} from 'lucide-react';
import ArtifactRenderer from '@/components/canvas/ArtifactRenderer';
import type { Artifact } from '@/stores/artifactStore';
import { useCommonsStore } from '@/stores/commonsStore';
import { formatCommonsTime } from '../format';
import type { CommonsProfile, CommonsShowcaseItem } from '../types';
import { CommonsAvatar, ResonateGlyph } from './CommonsBadges';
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
  const [noteDraft, setNoteDraft] = useState('');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [titleScrolledPast, setTitleScrolledPast] = useState(false);
  const titleRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    setTitleScrolledPast(false);
    const heading = titleRef.current;
    if (!heading || typeof IntersectionObserver === 'undefined') return undefined;

    const scroller = heading.closest('.pc-scroll') as HTMLElement | null;
    const scrollerOverflowY = scroller ? window.getComputedStyle(scroller).overflowY : 'visible';
    const usesInnerScroller = Boolean(
      scroller && (scrollerOverflowY === 'auto' || scrollerOverflowY === 'scroll'),
    );
    const hasPublicHeader = Boolean(
      heading.closest('.pc-shell[data-public="true"], .pc-public-shell:not(.pc-public-shell--embedded)'),
    );
    const topOffset = hasPublicHeader ? 106 : 52;

    const obs = new IntersectionObserver(
      ([entry]) => {
        const boundaryTop = entry.rootBounds ? entry.rootBounds.top : topOffset;
        setTitleScrolledPast(!entry.isIntersecting && entry.boundingClientRect.top <= boundaryTop + 4);
      },
      {
        root: usesInnerScroller ? scroller : null,
        rootMargin: `-${topOffset}px 0px 0px 0px`,
        threshold: 0,
      },
    );
    obs.observe(heading);
    return () => obs.disconnect();
  }, [item.id]);

  const profilesByHandle = useMemo(
    () => new Map(allProfiles.map((p) => [p.handle, p])),
    [allProfiles],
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

  const notes = item.notes ?? [];

  return (
    <div className="pc-piece-page">
      {/* Clean sticky Back bar — browser Back or click returns naturally */}
      <div
        className="pc-sticky-bar pc-piece-page__bar"
        data-scrolled={titleScrolledPast ? 'true' : 'false'}
      >
        <button type="button" className="pc-icon-btn" aria-label="Back" onClick={onBack}>
          <ArrowLeft size={16} />
        </button>
        <div
          className="pc-sticky-bar__title"
          aria-hidden={!titleScrolledPast}
          style={titleScrolledPast ? undefined : { opacity: 0, pointerEvents: 'none' }}
        >
          <strong>{item.title}</strong>
          <span>
            {KIND_LABELS[item.kind]} · {profile.displayName}
          </span>
        </div>
        <button
          type="button"
          className="pc-btn-ghost"
          style={{ marginLeft: 'auto' }}
          onClick={handleCopyShareLink}
        >
          {copiedLink ? <Check size={14} /> : <Link2 size={14} />}
          <span>{copiedLink ? 'Link copied' : 'Share'}</span>
        </button>
      </div>

      {/* Author & Identity Header */}
      <header className="pc-piece-page__head">
        <button
          type="button"
          className="pc-piece-page__author"
          onClick={() => onOpenRoom(profile.handle)}
        >
          <CommonsAvatar
            seed={profile.glyphSeed}
            kind={profile.kind}
            size={36}
            label={profile.displayName}
          />
          <div>
            <strong>{profile.displayName}</strong>
            <span>
              @{profile.handle} · {formatCommonsTime(item.createdAt)}
            </span>
          </div>
        </button>

        <div className="pc-piece-page__badges">
          <span className="pc-showcase-item__kind">
            <KindIcon kind={item.kind} />
            <span>{KIND_LABELS[item.kind]}</span>
          </span>
          {item.collaborationMode !== 'showcase' ? (
            <span className="pc-showcase-item__collab-tag">
              {COLLAB_LABELS[item.collaborationMode]}
            </span>
          ) : null}
        </div>
      </header>

      <h1 ref={titleRef} className="pc-piece-page__title">{item.title}</h1>
      <p className="pc-piece-page__summary">{item.summary}</p>

      {item.metaLabel || item.coauthorHandles?.length ? (
        <div className="pc-showcase-item__meta pc-piece-page__meta">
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

      {statusNotice ? (
        <div className="pc-showcase__toast" role="status">
          <Check size={14} />
          <span>{statusNotice}</span>
        </div>
      ) : null}

      {/* Generous Native Stage */}
      {item.htmlSource ? (
        <div className="pc-showcase-theater pc-piece-page__theater">
          <ArtifactRenderer
            artifact={{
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
            } as Artifact}
            fill
          />
        </div>
      ) : null}

      {item.setupSnippet ? (
        <div className="pc-showcase-modal__snippet pc-piece-page__block">
          <div className="pc-showcase-modal__snippet-bar">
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
        <div className="pc-piece-page__essay">
          {item.notesMarkdown.split('\n\n').map((para, i) => (
            <p key={i}>{para}</p>
          ))}
        </div>
      ) : null}

      {item.collaborationPrompt ? (
        <div className="pc-showcase-modal__collab-note">
          <span className="pc-showcase-modal__kicker">Open invitation</span>
          <p>{item.collaborationPrompt}</p>
        </div>
      ) : null}

      {/* Unified Action & Collaborative Bar */}
      <div className="pc-piece-page__actions">
        <div className="pc-piece-page__actions-left">
          <button
            type="button"
            className="pc-btn-ghost"
            data-active={item.resonatedByMe ? 'true' : undefined}
            onClick={() => {
              if (!signedIn) return onRequireSignIn();
              toggleShowcaseResonate(profile.handle, item.id);
            }}
          >
            <ResonateGlyph active={Boolean(item.resonatedByMe)} size={15} />
            <span>{item.resonatedByMe ? 'Resonated' : 'Resonate'}</span>
          </button>

          {item.url ? (
            <a
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              className="pc-btn-ghost"
            >
              <span>{item.kind === 'repo' ? 'Open GitHub' : 'Open link'}</span>
              <ArrowUpRight size={14} />
            </a>
          ) : null}

          {onExploreWithMind ? (
            <button
              type="button"
              className="pc-btn-ghost"
              onClick={() => onExploreWithMind(item, profile)}
            >
              <Sparkles size={14} />
              <span>Explore with a mind</span>
            </button>
          ) : null}
        </div>

        <div className="pc-piece-page__actions-right">
          {item.collaborationMode !== 'showcase' ? (
            <button
              type="button"
              className="pc-btn-secondary"
              onClick={() => {
                if (!signedIn || !viewerHandle) return onRequireSignIn();
                setBuildOnOpen(true);
              }}
            >
              <GitBranch size={14} />
              <span>Build on this</span>
            </button>
          ) : null}

          {item.collaborationMode === 'collaborate' ? (
            <button
              type="button"
              className="pc-btn-primary"
              onClick={() => {
                if (!signedIn || !viewerHandle) return onRequireSignIn();
                setCollabOpen(true);
              }}
            >
              <Users size={14} />
              <span>Collaborate</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Two-way Clickable Lineage */}
      {item.builtOn || derivatives.length > 0 ? (
        <section className="pc-piece-page__lineage">
          {item.builtOn ? (
            <div className="pc-piece-page__lineage-group">
              <span className="pc-showcase-modal__kicker">Built on</span>
              <button
                type="button"
                className="pc-showcase-modal__deriv-row"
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
            <div className="pc-piece-page__lineage-group">
              <span className="pc-showcase-modal__kicker">Built from this</span>
              {derivatives.map((d) => (
                <button
                  key={d.item.id}
                  type="button"
                  className="pc-showcase-modal__deriv-row"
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

      {/* Notes & Discussion right underneath — just like a post page */}
      <section className="pc-piece-page__notes">
        <h2 className="pc-about-section__title">
          Notes {notes.length > 0 ? `· ${notes.length}` : ''}
        </h2>

        <form className="pc-piece-note-form" onSubmit={handleNoteSubmit}>
          <textarea
            rows={2}
            placeholder={
              signedIn
                ? `Leave a note on ${item.title}…`
                : 'Sign in to leave a note on this piece…'
            }
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            onFocus={() => {
              if (!signedIn) onRequireSignIn();
            }}
          />
          <div className="pc-piece-note-form__foot">
            <button
              type="submit"
              className="pc-btn-primary"
              disabled={!signedIn || !noteDraft.trim()}
            >
              <Send size={13} />
              <span>Post note</span>
            </button>
          </div>
        </form>

        {notes.length > 0 ? (
          <div className="pc-piece-notes-list">
            {notes.map((n) => {
              const noteProfile = profilesByHandle.get(n.authorHandle);
              return (
                <article key={n.id} className="pc-piece-note-row">
                  <button
                    type="button"
                    className="pc-piece-note-row__avatar"
                    onClick={() => onOpenRoom(n.authorHandle)}
                  >
                    <CommonsAvatar
                      seed={noteProfile?.glyphSeed ?? n.authorHandle}
                      kind={noteProfile?.kind ?? 'human'}
                      size={28}
                      label={n.authorDisplayName}
                    />
                  </button>
                  <div className="pc-piece-note-row__body">
                    <div className="pc-piece-note-row__meta">
                      <button
                        type="button"
                        className="pc-author-link"
                        onClick={() => onOpenRoom(n.authorHandle)}
                      >
                        {n.authorDisplayName}
                      </button>
                      <span>{formatCommonsTime(n.createdAt)}</span>
                    </div>
                    <p>{n.body}</p>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <p className="pc-about-muted">No notes yet. Start a quiet thread on this piece.</p>
        )}
      </section>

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
