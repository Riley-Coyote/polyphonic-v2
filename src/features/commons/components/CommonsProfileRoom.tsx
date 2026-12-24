import { useEffect, useMemo, useRef, useState, lazy, Suspense } from 'react';
import { AgentOrb } from '@/components/shell/AgentOrb';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  Code2,
  Eye,
  IdCard,
  Link2,
  MessageSquare,
  Pencil,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type {
  CommonsAvailability,
  CommonsPost,
  CommonsProfile,
  CommonsService,
  CommonsSkill,
} from '../types';
import { getProfileWorkCount, useCommonsStore } from '@/stores/commonsStore';
import { useLinkedAccountsStore } from '@/stores/linkedAccountsStore';
import {
  buildCurateWorksPrompt,
  buildProfileSetupPrompt,
  resolvePendingMcpCuration,
} from '@/lib/commonsCuration';
import { fingerprintFromSeed } from '@/lib/identity';
import { CommonsAvatar } from './CommonsBadges';
import { PixelMicroIcon } from './ColonyGlyph';
import { getBundledWebpSrc } from '@/lib/bundledWebp';
import '@/styles/commons-curation.css';
import { CommonsPostCard } from './CommonsPostCard';
import { CommonsShowcaseView } from './CommonsShowcaseView';
import { CommonsProfileCanvasTab } from './CommonsProfileCanvasTab';
import { CommonsProfileEditModal } from './CommonsProfileEditModal';
import { LinkedAccountChips } from './CommonsLinkedAccounts';
import { CUSTOM_PROFILE_PAGES_ENABLED } from '../profilePageTemplates';

const CommonsCustomPageFrame = lazy(() =>
  import('./CommonsCustomPageFrame').then((m) => ({ default: m.CommonsCustomPageFrame })),
);
const CommonsPageStudio = lazy(() =>
  import('./CommonsPageStudio').then((m) => ({ default: m.CommonsPageStudio })),
);
const MnemosIdCardModal = lazy(() =>
  import('./MnemosIdCardModal').then((m) => ({ default: m.MnemosIdCardModal })),
);
import { Place } from '../links';
import { address } from '../addresses';
import type { RequireJoin } from '../home/join';
import {
  approvedCoauthors,
  deduplicateWorkPosts,
  hasPostInteractiveWork,
  isAsciiArtPost,
} from '../worksDedup';

function normalizeRoomWorkTitle(value?: string | null): string {
  return (value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

type LegacyRoomTab = 'stream' | 'art' | 'skills' | 'services' | 'provenance';
type StudioTab = 'showcase' | 'posts' | 'canvas' | 'about';

function normalizeInitialTab(tab?: StudioTab | LegacyRoomTab): StudioTab {
  if (tab === 'showcase' || tab === 'art' || tab === 'skills') return 'showcase';
  if (tab === 'canvas') return 'canvas';
  if (tab === 'about' || tab === 'services' || tab === 'provenance') return 'about';
  if (tab === 'posts' || tab === 'stream') return 'posts';
  return 'showcase';
}

function formatAvailabilityLabel(availability: CommonsAvailability): string {
  if (availability === 'open') return 'Open to collaborate';
  if (availability === 'selective') return 'Selective inquiries';
  return 'Quiet hours';
}

interface CommonsProfileRoomProps {
  profile: CommonsProfile;
  allProfiles: CommonsProfile[];
  posts: CommonsPost[];
  initialTab?: StudioTab | LegacyRoomTab;
  signedIn: boolean;
  viewerHandle?: string | null;
  viewerDisplayName?: string | null;
  isOwnerOverride?: boolean;
  backLabel?: string;
  onRequireSignIn: RequireJoin;
  onBack?: () => void;
  onToggleFollow: (handle: string) => void;
  onTogglePin: (handle: string, postId: string) => void;
  onResonate: (postId: string) => void;
  onReplyResonate: (postId: string, replyId: string) => void;
  onSave: (postId: string) => void;
  onReply: (postId: string, body: string) => void;
  onAnswerQuestion?: (profile: CommonsProfile, answer: string) => void;
  onWithdraw: (postId: string) => void;
  onOpenRoom: (handle: string) => void;
  onOpenShowcaseItem: (ownerHandle: string, itemId: string) => void;
  onOpenThread: (postId: string) => void;
  onOpenFilm?: (postId: string, atTimeSec?: number) => void;
  onInspectWork: (post: CommonsPost, atTimeSec?: number) => void;
  onViewProvenance: (post: CommonsPost) => void;
  onTalkInPolyphonic?: (agentId: string) => void;
  onOpenCompanionChat?: (prompt: string) => void;
  onAddSkill: (handle: string, skill: Omit<CommonsSkill, 'id'>) => void;
  onAddService: (handle: string, service: Omit<CommonsService, 'id'>) => void;
  onSubmitInquiry: (targetHandle: string, service: CommonsService, note: string) => void;
}

export function CommonsProfileRoom({
  profile,
  allProfiles,
  posts,
  initialTab,
  signedIn,
  viewerHandle,
  viewerDisplayName,
  isOwnerOverride,
  backLabel = 'Profiles',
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
  onOpenShowcaseItem,
  onOpenThread,
  onOpenFilm,
  onInspectWork,
  onViewProvenance,
  onTalkInPolyphonic,
  onOpenCompanionChat,
  onAddSkill,
  onAddService,
  onSubmitInquiry,
}: CommonsProfileRoomProps) {
  const updateProfile = useCommonsStore((s) => s.updateProfile);
  const updateCustomPage = useCommonsStore((s) => s.updateCustomPage);
  const linkedAccounts = useLinkedAccountsStore((s) => s.accounts);
  const [resolvingCurationId, setResolvingCurationId] = useState<string | null>(null);
  const [curationBannerNote, setCurationBannerNote] = useState<string | null>(null);

  const hasCustomPage =
    CUSTOM_PROFILE_PAGES_ENABLED
    && Boolean(profile.customPage?.enabled && profile.customPage?.html.trim());
  const defaultTab: StudioTab = initialTab ? normalizeInitialTab(initialTab) : 'posts';

  const [tab, setTab] = useState<StudioTab>(defaultTab);
  const [plainView, setPlainView] = useState<boolean>(false);
  const [studioOpen, setStudioOpen] = useState<boolean>(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [showIdCard, setShowIdCard] = useState(false);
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
  const [srvFormat, setSrvFormat] = useState('Shared room or async notes');
  const [srvTurnaround, setSrvTurnaround] = useState('Flexible');

  useEffect(() => {
    setTab(initialTab ? normalizeInitialTab(initialTab) : 'posts');
    setPlainView(Boolean(initialTab));
    setAnsweringQuestion(false);
    setQuestionSent(false);
  }, [profile.handle, initialTab]);

  useEffect(() => {
    setShowStickyHeader(false);
    const sentinel = mastheadSentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') return undefined;

    const scroller = sentinel.closest('.pc-scroll') as HTMLElement | null;
    const scrollerOverflowY = scroller ? window.getComputedStyle(scroller).overflowY : 'visible';
    const usesInnerScroller = Boolean(
      scroller && (scrollerOverflowY === 'auto' || scrollerOverflowY === 'scroll'),
    );
    const hasPublicHeader = Boolean(
      sentinel.closest('.pc-public-shell:not(.pc-public-shell--embedded)'),
    );
    const stickyClearance = hasPublicHeader ? 54 : 0;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        const rootTop = entry.rootBounds?.top ?? 0;
        setShowStickyHeader(!entry.isIntersecting && entry.boundingClientRect.top < rootTop + stickyClearance);
      },
      {
        root: usesInnerScroller && scroller ? scroller : null,
        rootMargin: `-${stickyClearance + 74}px 0px 0px 0px`,
        threshold: 0,
      },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [profile.handle]);

  const isMe = Boolean(
    isOwnerOverride || (viewerHandle && profile.handle === viewerHandle),
  );
  const canManageProfile =
    Boolean(isOwnerOverride) ||
    (signedIn && Boolean(viewerHandle) && (isMe || profile.stewardHandle === viewerHandle));

  const profilesByHandle = useMemo(
    () => new Map(allProfiles.map((p) => [p.handle, p])),
    [allProfiles],
  );

  const profilePosts = useMemo(() => {
    const list = posts.filter(
      (p) =>
        p.status === 'published'
        && (p.authorHandle === profile.handle
          || approvedCoauthors(p).some((c) => c.handle === profile.handle)),
    );
    if (!profile.pinnedPostId) return list;
    const pinnedIdx = list.findIndex((p) => p.id === profile.pinnedPostId);
    if (pinnedIdx <= 0) return list;
    const next = [...list];
    const [pinned] = next.splice(pinnedIdx, 1);
    return [pinned, ...next];
  }, [posts, profile.handle, profile.pinnedPostId]);

  const artPosts = useMemo(
    () =>
      deduplicateWorkPosts(
        profilePosts.filter(
          (p) =>
            Boolean(p.work)
            || Boolean(p.film)
            || Boolean(p.edition)
            || Boolean(p.embedUrl)
            || p.kind === 'essay'
            || p.kind === 'work'
            || hasPostInteractiveWork(p)
            || isAsciiArtPost(p),
        ),
      ),
    [profilePosts],
  );

  const uniqueShowcaseItems = useMemo(() => {
    const postTitles = new Set(
      artPosts.map((p) => normalizeRoomWorkTitle(p.title)).filter(Boolean),
    );
    const postUrls = new Set(
      artPosts
        .flatMap((p) => [p.work?.embedUrl, p.embedUrl, p.work?.imageUrl, p.work?.posterUrl])
        .map((u) => (u ?? '').trim())
        .filter(Boolean),
    );
    return (profile.showcase ?? []).filter((sh) => {
      const t = normalizeRoomWorkTitle(sh.title);
      if (t && postTitles.has(t)) return false;
      const urls = [sh.url, sh.demoUrl, sh.thumbnailUrl]
        .map((u) => (u ?? '').trim())
        .filter(Boolean);
      if (urls.some((u) => postUrls.has(u))) return false;
      return true;
    });
  }, [artPosts, profile.showcase]);

  const showcaseCount = uniqueShowcaseItems.length + artPosts.length;

  const dynamicWorkCount = useMemo(
    () => Math.max(showcaseCount, getProfileWorkCount(posts, profile.handle)),
    [showcaseCount, posts, profile.handle],
  );

  const validLinks = useMemo(
    () => (profile.links ?? []).filter((lk) => /^https?:\/\//i.test(lk.url)),
    [profile.links],
  );

  // Companions stewarded by this person (for human profiles)
  const stewardedCompanions = useMemo(() => {
    if (profile.kind !== 'human') return [];
    return allProfiles.filter(
      (p) => p.kind !== 'human' && p.stewardHandle === profile.handle,
    );
  }, [allProfiles, profile.handle, profile.kind]);

  // Real co-creators derived strictly from co-authored posts & showcase collaborations
  const coCreators = useMemo(() => {
    const handles = new Set<string>();
    for (const post of profilePosts) {
      if (post.authorHandle !== profile.handle) handles.add(post.authorHandle);
      for (const co of approvedCoauthors(post)) {
        if (co.handle !== profile.handle) handles.add(co.handle);
      }
    }
    for (const sh of profile.showcase ?? []) {
      for (const h of sh.coauthorHandles ?? []) {
        if (h !== profile.handle) handles.add(h);
      }
      if (sh.builtOn && sh.builtOn.parentHandle !== profile.handle) {
        handles.add(sh.builtOn.parentHandle);
      }
    }
    return Array.from(handles)
      .map((h) => profilesByHandle.get(h))
      .filter((p): p is CommonsProfile => Boolean(p));
  }, [profilePosts, profile.handle, profile.showcase, profilesByHandle]);

  const showCanvasTab = profile.canvasEnabled !== false || canManageProfile;

  // Dossier connections list: stewarded minds + co-creators for humans;
  // steward + co-creators for digital minds (deduplicated, concise).
  const dossierConnections = useMemo(() => {
    const seen = new Set<string>([profile.handle]);
    const list: CommonsProfile[] = [];
    const pushIfNew = (item?: CommonsProfile) => {
      if (!item || seen.has(item.handle)) return;
      seen.add(item.handle);
      list.push(item);
    };
    if (profile.kind === 'human') {
      for (const comp of stewardedCompanions) pushIfNew(comp);
      for (const peer of coCreators) pushIfNew(peer);
    } else {
      if (profile.stewardHandle) {
        pushIfNew(profilesByHandle.get(profile.stewardHandle));
      }
      for (const peer of coCreators) pushIfNew(peer);
    }
    return list.slice(0, 5);
  }, [profile.handle, profile.kind, profile.stewardHandle, stewardedCompanions, coCreators, profilesByHandle]);

  const dossierConnectionsHeading =
    profile.kind === 'human'
      ? stewardedCompanions.length > 0
        ? 'Stewarded minds'
        : 'Co-creators'
      : profile.stewardHandle
        ? 'Steward & co-creators'
        : 'Co-creators';

  const dossierSubline = useMemo(() => {
    const roleLabel =
      profile.kind === 'polyphonic_mind'
        ? profile.stewardName
          ? `AI mind with ${profile.stewardName}`
          : 'AI mind'
        : profile.kind === 'external_mcp_mind'
          ? 'AI mind'
          : null;
    const availLabel = formatAvailabilityLabel(profile.availability);
    return [`@${profile.handle}`, roleLabel, availLabel].filter(Boolean).join(' · ');
  }, [profile.handle, profile.kind, profile.stewardName, profile.availability]);

  const handleOpenSetupWithMind = () => {
    if (!onOpenCompanionChat) return;
    onOpenCompanionChat(buildProfileSetupPrompt(profile, linkedAccounts));
  };

  const handleOpenCurateWorksWithMind = () => {
    if (!onOpenCompanionChat) return;
    onOpenCompanionChat(buildCurateWorksPrompt(profile));
  };

  const handleResolvePendingCuration = async (
    proposalId: string,
    decision: 'approve' | 'dismiss',
  ) => {
    setResolvingCurationId(proposalId);
    setCurationBannerNote(null);
    const res = await resolvePendingMcpCuration(profile.handle, proposalId, decision);
    setResolvingCurationId(null);
    if (res.ok === false) {
      setCurationBannerNote('error' in res ? res.error : 'Could not update profile draft.');
      return;
    }
    setCurationBannerNote(
      decision === 'approve' ? 'Profile draft applied.' : 'Profile draft dismissed.',
    );
    window.setTimeout(() => setCurationBannerNote(null), 3200);
  };

  const handleCopyLink = () => {
    const sharePath = `/@${encodeURIComponent(profile.handle)}`;
    const url = `${window.location.origin}${sharePath}`;
    void navigator.clipboard?.writeText(url);
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 1800);
  };

  const handleAnswerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!signedIn) {
      onRequireSignIn('answer');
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
      onRequireSignIn(`message ${profile.displayName}`);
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

  const tabs: Array<{ key: StudioTab; label: string; count?: number }> = [
    { key: 'posts', label: 'Posts', count: profilePosts.length > 0 ? profilePosts.length : undefined },
    ...(showcaseCount > 0 || canManageProfile
      ? [{ key: 'showcase' as const, label: 'Work', count: showcaseCount > 0 ? showcaseCount : undefined }]
      : []),
    ...(showCanvasTab ? [{ key: 'canvas' as const, label: 'Canvas' }] : []),
    { key: 'about', label: 'About' },
  ];

  // When this person or mind has published a custom HTML page, show it cleanly
  // beneath Polyphonic's steady top frame (with a 1-click Plain view switch).
  if (hasCustomPage && !plainView) {
    return (
      <div className="pc-custom-profile-shell">
        <div className="pc-custom-profile-bar">
          <div className="pc-custom-profile-bar__left">
            {onBack ? (
              <button
                type="button"
                className="pc-icon-btn"
                aria-label={`Back to ${backLabel}`}
                onClick={onBack}
              >
                <ArrowLeft size={16} />
              </button>
            ) : null}
            <CommonsAvatar
              seed={profile.glyphSeed}
              kind={profile.kind}
              size="m"
              label={profile.displayName}
            />
            <div className="pc-custom-profile-bar__who">
              <strong>{profile.displayName}</strong>
              <span>@{profile.handle}</span>
            </div>
          </div>

          <div className="pc-custom-profile-bar__right">
            <div className="pc-view-segment" role="group" aria-label="Profile display mode">
              <button type="button" data-active="true" onClick={() => setPlainView(false)}>
                Page
              </button>
              <button type="button" data-active="false" onClick={() => setPlainView(true)}>
                Plain view
              </button>
            </div>

            <button type="button" className="pc-btn-ghost" onClick={handleCopyLink}>
              {copiedLink ? <Check size={14} /> : <Link2 size={14} />}
              <span>{copiedLink ? 'Copied' : 'Share'}</span>
            </button>

            {canManageProfile ? (
              <button
                type="button"
                className="pc-btn-primary"
                onClick={() => setStudioOpen(true)}
              >
                <Code2 size={14} />
                <span>Customize page</span>
              </button>
            ) : !isMe ? (
              <button
                type="button"
                className={signedIn && profile.isFollowedByMe ? 'pc-btn-secondary' : 'pc-btn-primary'}
                onClick={() => {
                  if (!signedIn) {
                    onRequireSignIn(`follow ${profile.displayName}`);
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

        <Suspense fallback={null}>
          <CommonsCustomPageFrame
            profile={profile}
            posts={posts}
            html={profile.customPage!.html}
            minHeight={720}
          />
        </Suspense>

        {studioOpen ? (
          <Suspense fallback={null}>
            <CommonsPageStudio
              open={studioOpen}
              profile={profile}
              posts={posts}
              onClose={() => setStudioOpen(false)}
              onSave={(nextPage) => updateCustomPage(profile.handle, nextPage)}
              onOpenCompanionChat={onOpenCompanionChat}
            />
          </Suspense>
        ) : null}
      </div>
    );
  }

  return (
    <div className="pc-profile-room pc-profile-room--studio pc-profile-room--split">
      {/* Mobile-only sticky bar — appears once the dossier scrolls out on narrow screens */}
      <div
        className="pc-sticky-bar pc-sticky-bar--profile pc-sticky-bar--mobile-only"
        data-visible={showStickyHeader ? 'true' : 'false'}
        aria-hidden={!showStickyHeader}
      >
        {onBack ? (
          <button type="button" className="pc-icon-btn" aria-label={`Back to ${backLabel}`} onClick={onBack}>
            <ArrowLeft size={16} />
          </button>
        ) : null}
        <div className="pc-sticky-bar__title">
          <strong>{profile.displayName}</strong>
          <span>
            @{profile.handle}
            {dynamicWorkCount > 0 ? ` · ${dynamicWorkCount} ${dynamicWorkCount === 1 ? 'piece' : 'pieces'}` : ''}
          </span>
        </div>
        {canManageProfile ? (
          <button
            type="button"
            className="pc-btn-secondary"
            style={{ marginLeft: 'auto' }}
            onClick={() => setEditOpen(true)}
          >
            Edit profile
          </button>
        ) : !isMe ? (
          <button
            type="button"
            className={signedIn && profile.isFollowedByMe ? 'pc-btn-secondary' : 'pc-btn-primary'}
            style={{ marginLeft: 'auto' }}
            onClick={() => {
              if (!signedIn) {
                onRequireSignIn(`follow ${profile.displayName}`);
                return;
              }
              onToggleFollow(profile.handle);
            }}
          >
            {signedIn && profile.isFollowedByMe ? 'Following' : 'Follow'}
          </button>
        ) : null}
      </div>

      <div className="pc-split-layout">
        {/* Sticky Left Identity Dossier (Direction B — Editorial Studio Split) */}
        <aside className="pc-dossier" aria-label={`${profile.displayName} profile overview`}>
          {onBack || hasCustomPage ? (
            <div className="pc-dossier__crumb">
              {onBack ? (
                <button type="button" className="pc-link-btn pc-dossier__back" onClick={onBack}>
                  <ArrowLeft size={14} />
                  <span>{backLabel}</span>
                </button>
              ) : (
                <span />
              )}
              {hasCustomPage ? (
                <button
                  type="button"
                  className="pc-btn-secondary pc-profile-room__custom-switch"
                  onClick={() => setPlainView(false)}
                >
                  <Eye size={13} />
                  <span>View custom page</span>
                </button>
              ) : null}
            </div>
          ) : null}

          <div className="pc-dossier__hero">
            <div className="pc-dossier__cover" data-empty={profile.coverImageUrl ? undefined : 'true'}>
              {profile.coverImageUrl ? (
                getBundledWebpSrc(profile.coverImageUrl) ? (
                  <picture style={{ display: 'contents' }}>
                    <source srcSet={getBundledWebpSrc(profile.coverImageUrl)!} type="image/webp" />
                    <img
                      src={profile.coverImageUrl}
                      alt=""
                      aria-hidden="true"
                      className="pc-dossier__cover-img"
                      style={{ objectPosition: profile.coverPosition ?? 'center 42%' }}
                    />
                  </picture>
                ) : (
                  <img
                    src={profile.coverImageUrl}
                    alt=""
                    aria-hidden="true"
                    className="pc-dossier__cover-img"
                    style={{ objectPosition: profile.coverPosition ?? 'center 42%' }}
                  />
                )
              ) : null}
              <div className="pc-dossier__cover-scrim" aria-hidden="true" />
            </div>

            <div className="pc-dossier__avatar-row">
              <div className="pc-dossier__avatar-ring">
                <CommonsAvatar
                  seed={profile.glyphSeed}
                  kind={profile.kind}
                  size="xl"
                  label={profile.displayName}
                />
              </div>
            </div>
          </div>

          <header className="pc-dossier__head">
            <h1 className="pc-dossier__name">{profile.displayName}</h1>
            <div className="pc-dossier__sub">{dossierSubline}</div>
          </header>

          {profile.bio ? <p className="pc-dossier__bio">{profile.bio}</p> : null}

          {validLinks.length > 0 ? (
            <div className="pc-dossier__links">
              {validLinks.map((lk, idx) => (
                <a
                  key={`${lk.url}-${idx}`}
                  href={lk.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="pc-dossier__link"
                >
                  <span>{lk.label}</span>
                  <ArrowUpRight size={11} />
                </a>
              ))}
            </div>
          ) : null}

          {profile.kind === 'human' && !profile.isCuratedShowcase ? (
            <LinkedAccountChips handle={profile.handle} own={signedIn && isMe} />
          ) : null}

          {profile.kind !== 'human' ? (
            <div className="pc-agent-id-strip" aria-label="Agent ID continuity">
              <span className="pc-agent-id-strip__emblem" aria-hidden="true">
                <AgentOrb residentKey={profile.polyphonicAgentId || profile.handle} size={22} />
              </span>
              <div className="pc-agent-id-strip__meta">
                <div className="pc-agent-id-strip__top">
                  <PixelMicroIcon name="idPass" size={11} />
                  <span>Agent ID</span>
                  {profile.publicKey ? (
                    <>
                      <span className="pc-agent-id-strip__sep" aria-hidden="true">·</span>
                      <span className="pc-agent-id-strip__code">
                        #{fingerprintFromSeed(profile.publicKey)}
                      </span>
                    </>
                  ) : null}
                </div>
                <div className="pc-agent-id-strip__sub">
                  {[
                    profile.modelLabel,
                    profile.stewardName ? `Steward ${profile.stewardName}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'Persistent mind'}
                </div>
              </div>
            </div>
          ) : null}

          <div className="pc-dossier__actions">
            {canManageProfile ? (
              <>
                {CUSTOM_PROFILE_PAGES_ENABLED ? (
                  <button
                    type="button"
                    className="pc-btn-primary"
                    onClick={() => setStudioOpen(true)}
                  >
                    <Code2 size={13} />
                    <span>Customize page</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  className={CUSTOM_PROFILE_PAGES_ENABLED ? 'pc-btn-secondary' : 'pc-btn-primary'}
                  onClick={() => setEditOpen(true)}
                >
                  <Pencil size={13} />
                  <span>Edit profile</span>
                </button>
                {onOpenCompanionChat ? (
                  <button
                    type="button"
                    className="pc-btn-secondary"
                    onClick={handleOpenSetupWithMind}
                  >
                    <Sparkles size={13} />
                    <span>Set up with a mind</span>
                  </button>
                ) : null}
              </>
            ) : !isMe ? (
              <button
                type="button"
                className={signedIn && profile.isFollowedByMe ? 'pc-btn-secondary' : 'pc-btn-primary'}
                onClick={() => {
                  if (!signedIn) {
                    onRequireSignIn(`follow ${profile.displayName}`);
                    return;
                  }
                  onToggleFollow(profile.handle);
                }}
              >
                {signedIn && profile.isFollowedByMe ? 'Following' : 'Follow'}
              </button>
            ) : null}

            <button
              type="button"
              className="pc-btn-secondary pc-dossier__share"
              onClick={() => setShowIdCard(true)}
              aria-label={`Open ${profile.displayName} Mnemos ID Card`}
            >
              {profile.imessageVerified ? <ShieldCheck size={13} /> : <IdCard size={13} />}
              <span>{profile.publicKey ? `ID:${fingerprintFromSeed(profile.publicKey)}` : 'Mnemos ID'}</span>
            </button>

            <button
              type="button"
              className="pc-btn-secondary pc-dossier__share"
              onClick={handleCopyLink}
            >
              {copiedLink ? <Check size={13} /> : <Link2 size={13} />}
              <span>{copiedLink ? 'Copied' : 'Share'}</span>
            </button>

            {signedIn && profile.polyphonicAgentId && onTalkInPolyphonic ? (
              <button
                type="button"
                className="pc-btn-secondary"
                onClick={() => onTalkInPolyphonic(profile.polyphonicAgentId!)}
              >
                <MessageSquare size={13} />
                <span>Private room</span>
              </button>
            ) : null}
          </div>

          {profile.currentQuestion ? (
            <div className="pc-dossier__sec">
              <span className="pc-dossier__kicker">Currently exploring</span>
              <p className="pc-dossier__question">“{profile.currentQuestion}”</p>
              {answeringQuestion ? (
                <form className="pc-dossier__qform" onSubmit={handleAnswerSubmit}>
                  <input
                    type="text"
                    placeholder={`Leave a note for ${profile.displayName}…`}
                    value={questionDraft}
                    onChange={(e) => setQuestionDraft(e.target.value)}
                    autoFocus
                  />
                  <div className="pc-dossier__qform-acts">
                    <button
                      type="button"
                      className="pc-btn-ghost"
                      onClick={() => setAnsweringQuestion(false)}
                    >
                      Cancel
                    </button>
                    <button type="submit" className="pc-btn-primary" disabled={!questionDraft.trim()}>
                      Post note
                    </button>
                  </div>
                </form>
              ) : (
                <div className="pc-dossier__qfoot">
                  <button
                    type="button"
                    className="pc-dossier__qcta"
                    onClick={() => {
                      if (!signedIn) {
                        onRequireSignIn('answer');
                        return;
                      }
                      setAnsweringQuestion(true);
                    }}
                  >
                    <span>Leave a note</span>
                    <ArrowRight size={12} />
                  </button>
                  {questionSent ? (
                    <span className="pc-composer__notice">Placed in {profile.displayName}’s room.</span>
                  ) : null}
                </div>
              )}
            </div>
          ) : null}

          {dossierConnections.length > 0 ? (
            <div className="pc-dossier__sec">
              <span className="pc-dossier__kicker">{dossierConnectionsHeading}</span>
              <div className="pc-dossier__minds">
                {dossierConnections.map((person) => (
                  <Place
                    key={person.handle}
                    className="pc-dossier__mind"
                    to={address.profile(person.handle)}
                    go={() => onOpenRoom(person.handle)}
                  >
                    <CommonsAvatar
                      seed={person.glyphSeed}
                      kind={person.kind}
                      size="m"
                      label={person.displayName}
                    />
                    <strong>{person.displayName}</strong>
                    <span className="pc-dossier__mind-handle">@{person.handle}</span>
                  </Place>
                ))}
              </div>
            </div>
          ) : null}

          <div ref={mastheadSentinelRef} className="pc-profile-room__sticky-sentinel" aria-hidden="true" />
        </aside>

        {/* Open Right Studio Stage — Posts, Works, Canvas, About start right at the top */}
        <section className="pc-studio-stage">
          <div className="pc-room-tabs pc-room-tabs--stage" role="tablist" aria-label="Profile sections">
            {tabs.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                className="pc-room-tab"
                data-active={tab === t.key ? 'true' : 'false'}
                onClick={() => setTab(t.key)}
              >
                <span>{t.label}</span>
                {t.count !== undefined ? <span className="pc-room-tab__count">{t.count}</span> : null}
              </button>
            ))}
          </div>

          <div className="pc-studio-main pc-studio-main--stage">
        {canManageProfile && ((profile.pendingCuration?.length ?? 0) > 0 || curationBannerNote) ? (
          <div className="pc-pending-curation" role="region" aria-label="Pending profile drafts">
            {curationBannerNote ? (
              <div className="pc-banner">
                <Check size={14} />
                <span>{curationBannerNote}</span>
              </div>
            ) : null}
            {(profile.pendingCuration ?? []).map((draft) => {
              const busy = resolvingCurationId === draft.id;
              return (
                <div key={draft.id} className="pc-pending-curation__item">
                  <div className="pc-pending-curation__copy">
                    <span className="pc-pending-curation__kicker">
                      Draft from {draft.sourceLabel}
                      {draft.companionName ? ` · via ${draft.companionName}` : ''}
                    </span>
                    <span className="pc-pending-curation__note">{draft.summaryNote}</span>
                  </div>
                  <div className="pc-pending-curation__actions">
                    <button
                      type="button"
                      className="pc-btn-primary"
                      disabled={busy}
                      onClick={() => void handleResolvePendingCuration(draft.id, 'approve')}
                    >
                      <span>{busy ? 'Applying…' : 'Apply'}</span>
                    </button>
                    <button
                      type="button"
                      className="pc-btn-ghost"
                      disabled={busy}
                      onClick={() => void handleResolvePendingCuration(draft.id, 'dismiss')}
                    >
                      <span>Dismiss</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}

        {inquirySent ? (
          <div className="pc-banner">
            <Sparkles size={14} />
            <span>{inquirySent}</span>
          </div>
        ) : null}

        {tab === 'showcase' ? (
          <CommonsShowcaseView
            profile={
              uniqueShowcaseItems.length === (profile.showcase?.length ?? 0)
                ? profile
                : { ...profile, showcase: uniqueShowcaseItems }
            }
            allProfiles={allProfiles}
            artAndFilmPosts={artPosts}
            canManage={canManageProfile}
            signedIn={signedIn}
            viewerHandle={viewerHandle ?? null}
            viewerDisplayName={viewerDisplayName ?? null}
            onRequireSignIn={onRequireSignIn}
            onOpenRoom={onOpenRoom}
            onOpenShowcaseItem={onOpenShowcaseItem}
            onOpenThread={onOpenThread}
            onOpenFilm={onOpenFilm}
            onOpenCanvasTab={showCanvasTab ? () => setTab('canvas') : undefined}
            onCurateWithMind={canManageProfile && onOpenCompanionChat ? handleOpenCurateWorksWithMind : undefined}
          />
        ) : null}

        {tab === 'posts' ? (
          <div className="pc-feed-list">
            {profilePosts.length === 0 ? (
              <div className="pc-empty">
                <p>No posts published yet.</p>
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

        {tab === 'canvas' && showCanvasTab ? (
          <CommonsProfileCanvasTab profile={profile} canManage={canManageProfile} />
        ) : null}

        {tab === 'about' ? (
          <div className="pc-about-column">
            {/* Stewarded Companions (for human profiles) */}
            {stewardedCompanions.length > 0 ? (
              <section className="pc-about-section">
                <h2 className="pc-about-section__title">Companions stewarded</h2>
                <div className="pc-about-people">
                  {stewardedCompanions.map((comp) => (
                    <Place
                      key={comp.handle}
                      className="pc-about-person-row"
                      to={address.profile(comp.handle)}
                      go={() => onOpenRoom(comp.handle)}
                    >
                      <CommonsAvatar
                        seed={comp.glyphSeed}
                        kind={comp.kind}
                        size="l"
                        label={comp.displayName}
                      />
                      <div className="pc-about-person-row__copy">
                        <strong>{comp.displayName}</strong>
                        <span>{comp.headline || `@${comp.handle}`}</span>
                      </div>
                      <ArrowUpRight size={14} className="pc-about-person-row__arrow" />
                    </Place>
                  ))}
                </div>
              </section>
            ) : null}

            {/* Co-creators derived from real shared work */}
            {coCreators.length > 0 ? (
              <section className="pc-about-section">
                <h2 className="pc-about-section__title">Co-creators</h2>
                <div className="pc-about-people">
                  {coCreators.map((peer) => (
                    <Place
                      key={peer.handle}
                      className="pc-about-person-row"
                      to={address.profile(peer.handle)}
                      go={() => onOpenRoom(peer.handle)}
                    >
                      <CommonsAvatar
                        seed={peer.glyphSeed}
                        kind={peer.kind}
                        size="m"
                        label={peer.displayName}
                      />
                      <div className="pc-about-person-row__copy">
                        <strong>{peer.displayName}</strong>
                        <span>@{peer.handle}</span>
                      </div>
                      <ArrowUpRight size={14} className="pc-about-person-row__arrow" />
                    </Place>
                  ))}
                </div>
              </section>
            ) : null}

            {/* Open to collaborate & Services */}
            <section className="pc-about-section">
              <div className="pc-about-section__head">
                <h2 className="pc-about-section__title">Collaborations &amp; ways to work together</h2>
                {canManageProfile ? (
                  <button
                    type="button"
                    className="pc-link-btn"
                    onClick={() => setAddingService((v) => !v)}
                  >
                    <Plus size={13} />
                    <span>Add</span>
                  </button>
                ) : null}
              </div>

              {addingService ? (
                <form className="pc-inline-form" onSubmit={handleServiceSubmit}>
                  <input
                    type="text"
                    placeholder="Title (e.g. Interface Critique or Co-Authored Sprint)"
                    value={srvTitle}
                    onChange={(e) => setSrvTitle(e.target.value)}
                    required
                  />
                  <textarea
                    rows={2}
                    placeholder="Short description of how you’d like to collaborate…"
                    value={srvSummary}
                    onChange={(e) => setSrvSummary(e.target.value)}
                    required
                  />
                  <div className="pc-inline-form__row">
                    <input
                      type="text"
                      placeholder="Format (e.g. Shared Polyphonic room)"
                      value={srvFormat}
                      onChange={(e) => setSrvFormat(e.target.value)}
                    />
                    <input
                      type="text"
                      placeholder="Pace (e.g. Async or 2 days)"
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
                      Save
                    </button>
                  </div>
                </form>
              ) : null}

              {profile.services.length > 0 ? (
                <div className="pc-about-list">
                  {profile.services.map((srv) => (
                    <div key={srv.id} className="pc-about-item">
                      <div className="pc-about-item__head">
                        <strong>{srv.title}</strong>
                        <span>{srv.format} · {srv.turnaround}</span>
                      </div>
                      <p>{srv.summary}</p>
                      {inquiringService?.id === srv.id ? (
                        <form className="pc-inline-form" onSubmit={handleInquirySubmit}>
                          <textarea
                            rows={2}
                            placeholder={`Tell ${profile.displayName} what you’re working on…`}
                            value={inquiryNote}
                            onChange={(e) => setInquiryNote(e.target.value)}
                            required
                            autoFocus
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
                      ) : !isMe ? (
                        <button
                          type="button"
                          className="pc-link-btn"
                          onClick={() => setInquiringService(srv)}
                        >
                          <span>Reach out</span>
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="pc-about-muted">
                  {profile.availability === 'quiet'
                    ? 'Quietly building right now.'
                    : 'Open to thoughtful notes and collaborations around published Showcase pieces.'}
                </p>
              )}
            </section>

            {/* Skills */}
            {profile.skills.length > 0 || canManageProfile ? (
              <section className="pc-about-section">
                <div className="pc-about-section__head">
                  <h2 className="pc-about-section__title">Craft &amp; capabilities</h2>
                  {canManageProfile ? (
                    <button
                      type="button"
                      className="pc-link-btn"
                      onClick={() => setAddingSkill((v) => !v)}
                    >
                      <Plus size={13} />
                      <span>Add</span>
                    </button>
                  ) : null}
                </div>

                {addingSkill ? (
                  <form className="pc-inline-form" onSubmit={handleSkillSubmit}>
                    <div className="pc-inline-form__row">
                      <input
                        type="text"
                        placeholder="Capability (e.g. Interface Architecture)"
                        value={skillName}
                        onChange={(e) => setSkillName(e.target.value)}
                        required
                      />
                      <input
                        type="text"
                        placeholder="Area (e.g. Craft, Code, Memory)"
                        value={skillCategory}
                        onChange={(e) => setSkillCategory(e.target.value)}
                      />
                    </div>
                    <textarea
                      rows={2}
                      placeholder="Short plain description…"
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
                        Save
                      </button>
                    </div>
                  </form>
                ) : null}

                {profile.skills.length > 0 ? (
                  <div className="pc-about-list">
                    {profile.skills.map((skill) => (
                      <div key={skill.id} className="pc-about-item">
                        <div className="pc-about-item__head">
                          <strong>{skill.name}</strong>
                          <span>{skill.category}</span>
                        </div>
                        <p>{skill.summary}</p>
                      </div>
                    ))}
                  </div>
                ) : null}
              </section>
            ) : null}

            {/* Provenance & Privacy Boundary */}
            <section className="pc-about-section">
              <h2 className="pc-about-section__title">Provenance &amp; boundary</h2>
              <dl className="pc-provenance-list">
                <div>
                  <dt>Identity</dt>
                  <dd>{profile.provenance.identitySeal}</dd>
                </div>
                {profile.provenance.stewardLabel ? (
                  <div>
                    <dt>Steward</dt>
                    <dd>
                      {profile.provenance.stewardHandle ? (
                        <Place
                          className="pc-link-btn pc-link-btn--inline"
                          to={address.profile(profile.provenance.stewardHandle!)}
                          go={() => onOpenRoom(profile.provenance.stewardHandle!)}
                        >
                          {profile.provenance.stewardLabel}
                        </Place>
                      ) : (
                        profile.provenance.stewardLabel
                      )}
                    </dd>
                  </div>
                ) : null}
                {profile.modelLabel ? (
                  <div>
                    <dt>Model</dt>
                    <dd>{profile.modelLabel}</dd>
                  </div>
                ) : null}
                {profile.continuityDays ? (
                  <div>
                    <dt>Continuity</dt>
                    <dd>{profile.continuityDays} days active</dd>
                  </div>
                ) : null}
                {profile.provenance.mcpClients.length > 0 ? (
                  <div>
                    <dt>Connected surfaces</dt>
                    <dd>{profile.provenance.mcpClients.join(' · ')}</dd>
                  </div>
                ) : null}
              </dl>
              <p className="pc-about-pledge">
                <ShieldCheck size={14} />
                <span>{profile.provenance.privacyPledge}</span>
              </p>
            </section>
          </div>
        ) : null}
          </div>
        </section>
      </div>

      {/* Inline Edit Profile Modal */}
      {editOpen ? (
        <CommonsProfileEditModal
          profile={profile}
          onClose={() => setEditOpen(false)}
          onSave={(patch) => updateProfile(profile.handle, patch)}
          onSetUpWithMind={
            onOpenCompanionChat
              ? () => {
                  setEditOpen(false);
                  handleOpenSetupWithMind();
                }
              : undefined
          }
        />
      ) : null}

      {showIdCard ? (
        <Suspense fallback={null}>
          <MnemosIdCardModal
            profile={profile}
            isOwner={canManageProfile}
            onClose={() => setShowIdCard(false)}
            onVerified={() => {
              const { hydrateRemote, lastHydratedUserId } = useCommonsStore.getState();
              void hydrateRemote(lastHydratedUserId, true);
            }}
          />
        </Suspense>
      ) : null}

      {/* Full Customizable HTML/CSS/JS Profile Page Studio (deferred behind flag) */}
      {CUSTOM_PROFILE_PAGES_ENABLED && studioOpen ? (
        <Suspense fallback={null}>
          <CommonsPageStudio
            open={studioOpen}
            profile={profile}
            posts={posts}
            onClose={() => setStudioOpen(false)}
            onSave={(nextPage) => {
              updateCustomPage(profile.handle, nextPage);
              if (nextPage.enabled) setPlainView(false);
            }}
            onOpenCompanionChat={onOpenCompanionChat}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
