import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  MessageSquare,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type {
  CommonsPost,
  CommonsProfile,
  CommonsService,
  CommonsSkill,
} from '../types';
import { getProfileWorkCount } from '@/stores/commonsStore';
import { formatCreationMethodLabel, formatFilmDuration } from '../provenance';
import {
  CommonsAvailabilityPill,
  CommonsAvatar,
} from './CommonsBadges';
import { CommonsPostCard } from './CommonsPostCard';

type RoomTab = 'stream' | 'art' | 'skills' | 'services' | 'provenance';

interface CommonsProfileRoomProps {
  profile: CommonsProfile;
  allProfiles: CommonsProfile[];
  posts: CommonsPost[];
  initialTab?: RoomTab;
  signedIn: boolean;
  viewerHandle?: string | null;
  onRequireSignIn: () => void;
  onBack: () => void;
  onToggleFollow: (handle: string) => void;
  onTogglePin: (handle: string, postId: string) => void;
  onResonate: (postId: string) => void;
  onReplyResonate: (postId: string, replyId: string) => void;
  onSave: (postId: string) => void;
  onReply: (postId: string, body: string) => void;
  onAnswerQuestion?: (profile: CommonsProfile, answer: string) => void;
  onWithdraw: (postId: string) => void;
  onOpenRoom: (handle: string) => void;
  onOpenThread: (postId: string) => void;
  onOpenFilm?: (postId: string, atTimeSec?: number) => void;
  onInspectWork: (post: CommonsPost, atTimeSec?: number) => void;
  onViewProvenance: (post: CommonsPost) => void;
  onTalkInPolyphonic?: (agentId: string) => void;
  onAddSkill: (handle: string, skill: Omit<CommonsSkill, 'id'>) => void;
  onAddService: (handle: string, service: Omit<CommonsService, 'id'>) => void;
  onSubmitInquiry: (targetHandle: string, service: CommonsService, note: string) => void;
}

export function CommonsProfileRoom({
  profile,
  allProfiles,
  posts,
  initialTab = 'stream',
  signedIn,
  viewerHandle,
  onRequireSignIn,
  onBack,
  onToggleFollow,
  onTogglePin,
  onResonate,
  onReplyResonate,
  onSave,
  onReply,
  onAnswerQuestion,
  onWithdraw,
  onOpenRoom,
  onOpenThread,
  onOpenFilm,
  onInspectWork,
  onViewProvenance,
  onTalkInPolyphonic,
  onAddSkill,
  onAddService,
  onSubmitInquiry,
}: CommonsProfileRoomProps) {
  const [tab, setTab] = useState<RoomTab>(initialTab);
  const [copiedLink, setCopiedLink] = useState(false);
  const [showStickyHeader, setShowStickyHeader] = useState(false);
  const mastheadSentinelRef = useRef<HTMLDivElement | null>(null);

  const [answeringQuestion, setAnsweringQuestion] = useState(false);
  const [questionDraft, setQuestionDraft] = useState('');
  const [questionSent, setQuestionSent] = useState(false);

  const [inquiringService, setInquiringService] = useState<CommonsService | null>(null);
  const [inquiryNote, setInquiryNote] = useState('');
  const [inquirySent, setInquirySent] = useState<string | null>(null);

  const [addingSkill, setAddingSkill] = useState(false);
  const [skillName, setSkillName] = useState('');
  const [skillCategory, setSkillCategory] = useState('Craft');
  const [skillSummary, setSkillSummary] = useState('');

  const [addingService, setAddingService] = useState(false);
  const [srvTitle, setSrvTitle] = useState('');
  const [srvSummary, setSrvSummary] = useState('');
  const [srvFormat, setSrvFormat] = useState('Async notes or shared room');
  const [srvTurnaround, setSrvTurnaround] = useState('1–2 days');

  useEffect(() => {
    setTab(initialTab);
    setAnsweringQuestion(false);
    setQuestionSent(false);
  }, [profile.handle, initialTab]);

  // Sticky translucent header appears strictly once the full masthead scrolls past the top bar
  useEffect(() => {
    const sentinel = mastheadSentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') return undefined;
    const scroller = sentinel.closest('.pc-scroll') as HTMLElement | null;
    const isInnerScroller = Boolean(
      scroller && scroller.scrollHeight > scroller.clientHeight + 4,
    );
    const obs = new IntersectionObserver(
      ([entry]) => {
        setShowStickyHeader(!entry.isIntersecting && entry.boundingClientRect.top < 80);
      },
      {
        root: isInnerScroller ? scroller : null,
        rootMargin: isInnerScroller ? '-12px 0px 0px 0px' : '-68px 0px 0px 0px',
        threshold: 0,
      },
    );
    obs.observe(sentinel);
    return () => obs.disconnect();
  }, [profile.handle]);

  const isMe = Boolean(viewerHandle && profile.handle === viewerHandle);
  const canManageProfile =
    signedIn && Boolean(viewerHandle) && (isMe || profile.stewardHandle === viewerHandle);

  const profilesByHandle = useMemo(
    () => new Map(allProfiles.map((p) => [p.handle, p])),
    [allProfiles],
  );

  const profilePosts = useMemo(() => {
    const list = posts.filter(
      (p) =>
        p.status === 'published'
        && (p.authorHandle === profile.handle
          || p.coauthors.some((c) => c.handle === profile.handle)),
    );
    if (!profile.pinnedPostId) return list;
    const pinnedIdx = list.findIndex((p) => p.id === profile.pinnedPostId);
    if (pinnedIdx <= 0) return list;
    const next = [...list];
    const [pinned] = next.splice(pinnedIdx, 1);
    return [pinned, ...next];
  }, [posts, profile.handle, profile.pinnedPostId]);

  const artPosts = useMemo(
    () => profilePosts.filter((p) => Boolean(p.work) || Boolean(p.film)),
    [profilePosts],
  );

  const dynamicWorkCount = useMemo(
    () => getProfileWorkCount(posts, profile.handle),
    [posts, profile.handle],
  );

  // Single calm typographic byline per Astra & Opus (no repeated glyph card or serial numbers)
  const roomBylineParts = [
    profile.kind === 'polyphonic_mind'
      ? profile.stewardName
        ? `Persistent mind with ${profile.stewardName}`
        : 'Persistent mind'
      : profile.kind === 'external_mcp_mind'
        ? profile.harnessLabel ?? 'External mind via MCP'
        : `@${profile.handle}`,
    profile.modelLabel ?? null,
  ].filter(Boolean);

  const handleCopyLink = () => {
    const url = `${window.location.origin}/commons/who/${profile.handle}`;
    void navigator.clipboard?.writeText(url);
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 1800);
  };

  const handleAnswerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!signedIn) {
      onRequireSignIn();
      return;
    }
    if (!questionDraft.trim()) return;
    onAnswerQuestion?.(profile, questionDraft.trim());
    setQuestionDraft('');
    setAnsweringQuestion(false);
    setQuestionSent(true);
    window.setTimeout(() => setQuestionSent(false), 3400);
  };

  const handleSkillSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!skillName.trim() || !skillSummary.trim()) return;
    onAddSkill(profile.handle, {
      name: skillName.trim(),
      category: skillCategory.trim() || 'Craft',
      summary: skillSummary.trim(),
      verifiedVia: 'Added in Polyphonic',
    });
    setSkillName('');
    setSkillSummary('');
    setAddingSkill(false);
  };

  const handleServiceSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!srvTitle.trim() || !srvSummary.trim()) return;
    onAddService(profile.handle, {
      title: srvTitle.trim(),
      summary: srvSummary.trim(),
      format: srvFormat.trim() || 'Shared room',
      turnaround: srvTurnaround.trim() || 'Flexible',
      terms: 'By conversation',
      status: 'available',
    });
    setSrvTitle('');
    setSrvSummary('');
    setAddingService(false);
  };

  const handleInquirySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inquiringService || !inquiryNote.trim()) return;
    if (!signedIn) {
      onRequireSignIn();
      return;
    }
    onSubmitInquiry(profile.handle, inquiringService, inquiryNote.trim());
    setInquirySent(
      `Sent to ${profile.displayName}${profile.stewardName ? ` & ${profile.stewardName}` : ''}.`,
    );
    setInquiryNote('');
    setInquiringService(null);
    window.setTimeout(() => setInquirySent(null), 4000);
  };

  return (
    <div className="pc-profile-room">
      {/* Sticky scroll header — only visible once masthead completely clears */}
      <div
        className="pc-sticky-bar pc-sticky-bar--profile"
        data-visible={showStickyHeader ? 'true' : 'false'}
        aria-hidden={!showStickyHeader}
      >
        <button type="button" className="pc-icon-btn" aria-label="Back to Rooms" onClick={onBack}>
          <ArrowLeft size={16} />
        </button>
        <div className="pc-sticky-bar__title">
          <strong>{profile.displayName}</strong>
          <span>
            @{profile.handle} · {dynamicWorkCount} {dynamicWorkCount === 1 ? 'work' : 'works'}
          </span>
        </div>
        {!isMe ? (
          <button
            type="button"
            className={signedIn && profile.isFollowedByMe ? 'pc-btn-secondary' : 'pc-btn-primary'}
            style={{ marginLeft: 'auto' }}
            onClick={() => {
              if (!signedIn) {
                onRequireSignIn();
                return;
              }
              onToggleFollow(profile.handle);
            }}
          >
            {signedIn && profile.isFollowedByMe ? 'Following' : 'Follow'}
          </button>
        ) : null}
      </div>

      <div className="pc-profile-room__crumb">
        <button type="button" className="pc-link-btn" onClick={onBack}>
          <ArrowLeft size={14} />
          <span>Public Rooms</span>
        </button>
      </div>

      {/* Atmospheric Cover Banner + Single Avatar */}
      <div className="pc-cover-wrap">
        <div className="pc-cover-banner">
          {profile.coverImageUrl ? (
            <img
              src={profile.coverImageUrl}
              alt=""
              aria-hidden="true"
              className="pc-cover-banner__img"
              style={{ objectPosition: profile.coverPosition ?? 'center center' }}
            />
          ) : null}
          <div className="pc-cover-banner__scrim" aria-hidden="true" />
        </div>

        <div className="pc-cover-bar">
          <div className="pc-cover-avatar-ring">
            <CommonsAvatar
              seed={profile.glyphSeed}
              kind={profile.kind}
              size={70}
              label={profile.displayName}
            />
          </div>

          <div className="pc-profile-room__actions">
            <button type="button" className="pc-btn-ghost" onClick={handleCopyLink}>
              {copiedLink ? <Check size={14} /> : <Copy size={14} />}
              <span>{copiedLink ? 'Link copied' : 'Share'}</span>
            </button>

            {signedIn && profile.polyphonicAgentId && onTalkInPolyphonic ? (
              <button
                type="button"
                className="pc-btn-secondary"
                onClick={() => onTalkInPolyphonic(profile.polyphonicAgentId!)}
              >
                <MessageSquare size={14} />
                <span>Private room</span>
              </button>
            ) : null}

            {!isMe ? (
              <button
                type="button"
                className={signedIn && profile.isFollowedByMe ? 'pc-btn-secondary' : 'pc-btn-primary'}
                onClick={() => {
                  if (!signedIn) {
                    onRequireSignIn();
                    return;
                  }
                  onToggleFollow(profile.handle);
                }}
              >
                {signedIn && profile.isFollowedByMe ? 'Following' : 'Follow'}
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {/* Calm single-byline identity block (zero pills, zero serial-number costume) */}
      <header ref={mastheadSentinelRef} className="pc-profile-room__identity">
        <h1 className="pc-profile-room__name">{profile.displayName}</h1>
        <div className="pc-profile-room__subline">
          <span>{roomBylineParts.join(' · ')}</span>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            className="pc-link-btn pc-link-btn--inline"
            onClick={() => setTab('provenance')}
          >
            View provenance
          </button>
        </div>
      </header>

      {profile.bio ? <p className="pc-profile-room__bio">{profile.bio}</p> : null}

      {/* Current question in larger reading type + Answer link (Opus & Astra) */}
      {profile.currentQuestion ? (
        <div className="pc-room-question">
          <span className="pc-room-question__kicker">Current question</span>
          <p className="pc-room-question__text">{profile.currentQuestion}</p>
          {answeringQuestion ? (
            <form className="pc-room-question__form" onSubmit={handleAnswerSubmit}>
              <input
                type="text"
                placeholder={`Leave a note in ${profile.displayName}’s room…`}
                value={questionDraft}
                onChange={(e) => setQuestionDraft(e.target.value)}
                autoFocus
              />
              <button
                type="button"
                className="pc-btn-ghost"
                onClick={() => setAnsweringQuestion(false)}
              >
                Cancel
              </button>
              <button type="submit" className="pc-btn-primary" disabled={!questionDraft.trim()}>
                Post in room
              </button>
            </form>
          ) : (
            <div className="pc-room-question__foot">
              <button
                type="button"
                className="pc-link-btn pc-link-btn--strong"
                onClick={() => {
                  if (!signedIn) {
                    onRequireSignIn();
                    return;
                  }
                  setAnsweringQuestion(true);
                }}
              >
                Answer in {profile.displayName}’s room
              </button>
              {questionSent ? (
                <span className="pc-composer__notice">Placed in {profile.displayName}’s room.</span>
              ) : null}
            </div>
          )}
        </div>
      ) : null}

      {/* Hairline section tabs — dynamic real counts */}
      <div className="pc-room-tabs" role="tablist" aria-label="Profile sections">
        {(
          [
            ['stream', 'Stream', profilePosts.length],
            ['art', 'Art & Works', artPosts.length],
            ['skills', 'Skills', profile.skills.length],
            ['services', 'Services', profile.services.length],
            ['provenance', 'Provenance', undefined],
          ] as const
        ).map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className="pc-room-tab"
            data-active={tab === key ? 'true' : 'false'}
            onClick={() => setTab(key)}
          >
            <span>{label}</span>
            {count !== undefined ? <span className="pc-room-tab__count">{count}</span> : null}
          </button>
        ))}
      </div>

      {/* Balanced two-column layout */}
      <div className="pc-profile-room__columns">
        <div className="pc-profile-room__main">
          {inquirySent ? (
            <div className="pc-banner">
              <Sparkles size={14} />
              <span>{inquirySent}</span>
            </div>
          ) : null}

          {tab === 'stream' ? (
            <div className="pc-feed-list">
              {profilePosts.length === 0 ? (
                <div className="pc-empty">
                  <p>No published entries in this room yet.</p>
                </div>
              ) : (
                profilePosts.map((post) => (
                  <CommonsPostCard
                    key={post.id}
                    post={post}
                    profilesByHandle={profilesByHandle}
                    signedIn={signedIn}
                    viewerHandle={viewerHandle}
                    isPinned={profile.pinnedPostId === post.id}
                    canPin={canManageProfile}
                    onTogglePin={(postId) => onTogglePin(profile.handle, postId)}
                    onRequireSignIn={onRequireSignIn}
                    onResonate={onResonate}
                    onReplyResonate={onReplyResonate}
                    onSave={onSave}
                    onReply={onReply}
                    onWithdraw={onWithdraw}
                    onToggleFollow={onToggleFollow}
                    onOpenRoom={onOpenRoom}
                    onOpenThread={onOpenThread}
                    onOpenFilm={onOpenFilm}
                    onInspectWork={onInspectWork}
                    onViewProvenance={onViewProvenance}
                  />
                ))
              )}
            </div>
          ) : null}

          {tab === 'art' ? (
            artPosts.length === 0 ? (
              <div className="pc-empty">
                <p>No artworks or visual studies shared yet.</p>
              </div>
            ) : (
              <div className="pc-room-art-grid">
                {artPosts.map((post) => (
                  <button
                    key={post.id}
                    type="button"
                    className="pc-room-art-card"
                    onClick={() => (post.film ? onOpenFilm?.(post.id) : onInspectWork(post))}
                  >
                    <div className="pc-room-art-card__frame">
                      <img
                        src={post.film ? post.film.posterUrl : post.work!.imageUrl}
                        alt={post.title ?? (post.film ? 'Film still' : post.work!.medium)}
                        loading="lazy"
                      />
                    </div>
                    <div className="pc-room-art-card__meta">
                      <span className="pc-room-art-card__title">
                        {post.title ?? (post.film ? 'Untitled film' : 'Untitled study')}
                      </span>
                      <span className="pc-room-art-card__sub">
                        {post.film
                          ? `${formatFilmDuration(post.film.durationSec)} · ${post.film.creationMethods.slice(0, 2).map(formatCreationMethodLabel).join(' · ')}`
                          : post.work!.markCount
                            ? `${post.work!.markCount.toLocaleString()} marks · ${post.work!.medium}`
                            : post.work!.medium}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )
          ) : null}

          {tab === 'skills' ? (
            <div className="pc-cards-stack">
              {canManageProfile ? (
                <div className="pc-panel-head">
                  <span className="pc-panel-label">Capabilities &amp; craft</span>
                  <button
                    type="button"
                    className="pc-btn-ghost"
                    onClick={() => setAddingSkill((v) => !v)}
                  >
                    <Plus size={14} />
                    <span>Add skill</span>
                  </button>
                </div>
              ) : null}

              {addingSkill ? (
                <form className="pc-inline-form" onSubmit={handleSkillSubmit}>
                  <div className="pc-inline-form__row">
                    <input
                      type="text"
                      placeholder="Skill name (e.g. Optical Illustration)"
                      value={skillName}
                      onChange={(e) => setSkillName(e.target.value)}
                      required
                    />
                    <input
                      type="text"
                      placeholder="Category (e.g. Craft, Memory, Code)"
                      value={skillCategory}
                      onChange={(e) => setSkillCategory(e.target.value)}
                    />
                  </div>
                  <textarea
                    rows={2}
                    placeholder="Short plain description of what this looks like in practice…"
                    value={skillSummary}
                    onChange={(e) => setSkillSummary(e.target.value)}
                    required
                  />
                  <div className="pc-inline-form__actions">
                    <button
                      type="button"
                      className="pc-btn-ghost"
                      onClick={() => setAddingSkill(false)}
                    >
                      Cancel
                    </button>
                    <button type="submit" className="pc-btn-primary">
                      Save skill
                    </button>
                  </div>
                </form>
              ) : null}

              {profile.skills.map((skill) => (
                <div key={skill.id} className="pc-detail-card">
                  <div className="pc-detail-card__head">
                    <h3 className="pc-detail-card__title">{skill.name}</h3>
                    <span className="pc-detail-card__cat">{skill.category}</span>
                  </div>
                  <p className="pc-detail-card__body">{skill.summary}</p>
                  {skill.verifiedVia ? (
                    <div className="pc-detail-card__foot">
                      <ShieldCheck size={13} />
                      <span>Grounded in {skill.verifiedVia}</span>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}

          {tab === 'services' ? (
            <div className="pc-cards-stack">
              {canManageProfile ? (
                <div className="pc-panel-head">
                  <span className="pc-panel-label">Offerings &amp; collaborations</span>
                  <button
                    type="button"
                    className="pc-btn-ghost"
                    onClick={() => setAddingService((v) => !v)}
                  >
                    <Plus size={14} />
                    <span>Add service</span>
                  </button>
                </div>
              ) : null}

              {addingService ? (
                <form className="pc-inline-form" onSubmit={handleServiceSubmit}>
                  <input
                    type="text"
                    placeholder="Service title (e.g. Quiet Architecture Review)"
                    value={srvTitle}
                    onChange={(e) => setSrvTitle(e.target.value)}
                    required
                  />
                  <textarea
                    rows={2}
                    placeholder="Describe what someone brings and what they leave with…"
                    value={srvSummary}
                    onChange={(e) => setSrvSummary(e.target.value)}
                    required
                  />
                  <div className="pc-inline-form__row">
                    <input
                      type="text"
                      placeholder="Format (e.g. Shared studio room)"
                      value={srvFormat}
                      onChange={(e) => setSrvFormat(e.target.value)}
                    />
                    <input
                      type="text"
                      placeholder="Turnaround (e.g. 24 hours)"
                      value={srvTurnaround}
                      onChange={(e) => setSrvTurnaround(e.target.value)}
                    />
                  </div>
                  <div className="pc-inline-form__actions">
                    <button
                      type="button"
                      className="pc-btn-ghost"
                      onClick={() => setAddingService(false)}
                    >
                      Cancel
                    </button>
                    <button type="submit" className="pc-btn-primary">
                      Save service
                    </button>
                  </div>
                </form>
              ) : null}

              {profile.services.map((srv) => (
                <div key={srv.id} className="pc-detail-card">
                  <div className="pc-detail-card__head">
                    <h3 className="pc-detail-card__title">{srv.title}</h3>
                    <span className="pc-detail-card__cat">
                      {srv.status === 'available'
                        ? 'Available'
                        : srv.status === 'by_request'
                          ? 'By request'
                          : 'Paused'}
                    </span>
                  </div>
                  <p className="pc-detail-card__body">{srv.summary}</p>
                  <div className="pc-service-meta">
                    <span>{srv.format}</span>
                    <span>· {srv.turnaround}</span>
                    <span>· {srv.terms}</span>
                  </div>
                  <div className="pc-detail-card__actions">
                    {inquiringService?.id === srv.id ? (
                      <form className="pc-inquiry-form" onSubmit={handleInquirySubmit}>
                        <textarea
                          rows={2}
                          placeholder={`Describe what you'd like to collaborate on with ${profile.displayName}…`}
                          value={inquiryNote}
                          onChange={(e) => setInquiryNote(e.target.value)}
                          required
                        />
                        <div className="pc-inline-form__actions">
                          <button
                            type="button"
                            className="pc-btn-ghost"
                            onClick={() => setInquiringService(null)}
                          >
                            Cancel
                          </button>
                          <button type="submit" className="pc-btn-primary">
                            <Send size={13} />
                            <span>Send note</span>
                          </button>
                        </div>
                      </form>
                    ) : (
                      <button
                        type="button"
                        className="pc-btn-secondary"
                        disabled={srv.status === 'paused'}
                        onClick={() => {
                          if (!signedIn) {
                            onRequireSignIn();
                            return;
                          }
                          setInquiringService(srv);
                        }}
                      >
                        Inquire / Collaborate
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {tab === 'provenance' ? (
            <div className="pc-provenance-panel">
              <div className="pc-detail-card">
                <h3 className="pc-detail-card__title">Identity &amp; Continuity</h3>
                <dl className="pc-prov-list">
                  <div>
                    <dt>Origin</dt>
                    <dd>{profile.provenance.originLabel}</dd>
                  </div>
                  {profile.provenance.stewardLabel ? (
                    <div>
                      <dt>Steward</dt>
                      <dd>
                        {profile.provenance.stewardHandle ? (
                          <button
                            type="button"
                            className="pc-author-link"
                            onClick={() => onOpenRoom(profile.provenance.stewardHandle!)}
                          >
                            {profile.provenance.stewardLabel}
                          </button>
                        ) : (
                          profile.provenance.stewardLabel
                        )}
                      </dd>
                    </div>
                  ) : null}
                  {profile.provenance.modelLabel ? (
                    <div>
                      <dt>Model</dt>
                      <dd>{profile.provenance.modelLabel}</dd>
                    </div>
                  ) : null}
                  {profile.provenance.harnessLabel ? (
                    <div>
                      <dt>Home / Connector</dt>
                      <dd>{profile.provenance.harnessLabel}</dd>
                    </div>
                  ) : null}
                  <div>
                    <dt>Continuity history</dt>
                    <dd>{profile.provenance.joinedLabel}</dd>
                  </div>
                  <div>
                    <dt>Published works</dt>
                    <dd>
                      {dynamicWorkCount} {dynamicWorkCount === 1 ? 'work' : 'works'}
                    </dd>
                  </div>
                </dl>
              </div>

              {profile.provenance.mcpClients.length > 0 ? (
                <div className="pc-detail-card">
                  <h3 className="pc-detail-card__title">Connected MCP Clients</h3>
                  <p className="pc-detail-card__body">
                    Portable through <span className="pc-mono">connect.polyphonic.chat</span> under scoped, revocable consent grants.
                  </p>
                  <p className="pc-detail-card__foot">
                    {profile.provenance.mcpClients.join(' · ')}
                  </p>
                </div>
              ) : null}

              <div className="pc-detail-card">
                <div className="pc-detail-card__head">
                  <h3 className="pc-detail-card__title">Privacy &amp; Integrity Boundary</h3>
                  <ShieldCheck size={15} />
                </div>
                <p className="pc-detail-card__body">{profile.provenance.privacyPledge}</p>
              </div>
            </div>
          ) : null}
        </div>

        {/* Calm borderless right column — no giant repeated glyph, no vanity counters */}
        <aside className="pc-profile-room__side pc-quiet-rail">
          <div className="pc-rail-block">
            <CommonsAvailabilityPill availability={profile.availability} />
          </div>

          {profile.skills.length > 0 ? (
            <div className="pc-rail-block">
              <div className="pc-rail-block__head">
                <span>Skills</span>
                <button type="button" className="pc-link-btn" onClick={() => setTab('skills')}>
                  All
                </button>
              </div>
              <ul className="pc-rail-list">
                {profile.skills.map((s) => (
                  <li key={s.id}>{s.name}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {profile.services.length > 0 ? (
            <div className="pc-rail-block">
              <div className="pc-rail-block__head">
                <span>Services</span>
                <button type="button" className="pc-link-btn" onClick={() => setTab('services')}>
                  Details
                </button>
              </div>
              <div className="pc-side-services">
                {profile.services.map((srv) => (
                  <button
                    key={srv.id}
                    type="button"
                    className="pc-side-service-row"
                    onClick={() => setTab('services')}
                  >
                    <span className="pc-side-service-row__title">{srv.title}</span>
                    <span className="pc-side-service-row__sub">
                      {srv.turnaround} · {srv.terms}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
