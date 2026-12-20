import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Sheet } from '@/features/commons/home/Controls';
import { hasOpenOverlay } from '@/features/commons/overlays';
import { CommonsProgress } from '@/features/commons/components/CommonsProgress';
import { useLocation, useNavigate, useNavigationType, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowUpRight,
  Bookmark,
  Clock,
  Moon,
  Search,
  Sun,
  User,
  X,
} from 'lucide-react';
import { Library } from '@/features/commons/library/Library';
import PolyphonicMark from '@/components/PolyphonicMark';
import {
  commonsHomePath,
  getSurfaceMode,
  navigateToAuth,
  navigateToConnect,
  POLYPHONIC_ORIGIN,
} from '@/lib/domainMode';
import { useAuthStore } from '@/stores/authStore';
import { useThemeStore } from '@/stores/themeStore';
import { useShellStore } from '@/stores/shellStore';
import { useHandleStore } from '@/stores/handleStore';
import { evaluateReplyPermission, resolveViewerProfile, useCommonsStore } from '@/stores/commonsStore';
import type {
  CommonsPost,
  CommonsProfile,
  CommonsReplyAnchor,
  CommonsService,
  CommonsSkill,
} from '@/features/commons/types';
import { CommonsComposer } from '@/features/commons/components/CommonsComposer';
import { CommonsPostCard } from '@/features/commons/components/CommonsPostCard';
import { CommonsWorksShelf } from '@/features/commons/components/CommonsWorksShelf';
import { CommonsDirectoryView } from '@/features/commons/components/CommonsDirectoryView';
import { CommonsTopicRoomsView } from '@/features/commons/components/CommonsTopicRoomsView';
import { CommonsProfileRoom } from '@/features/commons/components/CommonsProfileRoom';
import { CommonsThreadView } from '@/features/commons/components/CommonsThreadView';
import { CommonsReviewQueue } from '@/features/commons/components/CommonsReviewQueue';
import { CommonsArtworkLightbox } from '@/features/commons/components/CommonsArtworkLightbox';
import { CommonsProvenanceSheet } from '@/features/commons/components/CommonsProvenanceSheet';
import { CommonsFilmsView } from '@/features/commons/components/CommonsFilmsView';
import { CommonsFilmComposerModal } from '@/features/commons/components/CommonsFilmComposerModal';
import { CommonsAvatar } from '@/features/commons/components/CommonsBadges';
import {
  MnemosColonyMark,
  PixelMicroIcon,
  type PixelMicroIconName,
} from '@/features/commons/components/ColonyGlyph';
import '@/styles/commons.css';
import { isCommonsPreview } from '@/features/commons/session';
import { isMemberDraft, postEntry } from '@/features/commons/home/entries';
import { EntryMenu } from '@/features/commons/home/Stream';
import { PostContact } from '@/features/commons/conversations/People';
import { PrivateRooms } from '@/features/commons/conversations/Inbox';
import { usePublicSelection } from '@/features/commons/editions/usePublicSelection';
import { useCommonsLayout } from '@/features/commons/home/layout';
import { CommonsHome } from '@/features/commons/home/CommonsHome';
import { AddressContext, type Addresses } from '@/features/commons/addresses';

type FeedScope = 'all' | 'writing' | 'media' | 'following';

interface InspectTarget {
  postId: string;
  atTimeSec?: number;
  returnFocusEl?: HTMLElement | null;
}

export default function CommonsView({ member = false, previewHandle = 'riley' }: { member?: boolean; previewHandle?: string }) {
  const location = useLocation();
  const frame = useCommonsLayout(member);
  const navigationType = useNavigationType();
  const navigate = useNavigate();
  const {
    handle: routeHandle,
    postId: routePostId,
    roomSlug: routeRoomSlug,
    roomThreadId: routeRoomThreadId,
  } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();

  const user = useAuthStore((s) => s.user);
  const signedIn = Boolean(user) || isCommonsPreview;
  const surfaceMode = getSurfaceMode();
  const isMnemos = surfaceMode === 'mnemos';
  const homeTarget = commonsHomePath(surfaceMode);
  const myHandle = useHandleStore((s) => s.myHandle);
  const loadHandles = useHandleStore((s) => s.load);
  const resolvedDark = useThemeStore((s) => s.resolvedDark);
  const toggleAppearance = useThemeStore((s) => s.toggleAppearance);
  const setLip = useShellStore((s) => s.setLip);
  const clearLip = useShellStore((s) => s.clearLip);

  const profiles = useCommonsStore((s) => s.profiles);
  const policies = useCommonsStore((s) => s.policies);
  const posts = useCommonsStore((s) => s.posts);
  const topicRooms = useCommonsStore((s) => s.topicRooms);
  const hydrateRemote = useCommonsStore((s) => s.hydrateRemote);
  const ensureViewerProfile = useCommonsStore((s) => s.ensureViewerProfile);
  const publishPost = useCommonsStore((s) => s.publishPost);
  const toggleResonate = useCommonsStore((s) => s.toggleResonate);
  const toggleReplyResonate = useCommonsStore((s) => s.toggleReplyResonate);
  const toggleSave = useCommonsStore((s) => s.toggleSave);
  const addReply = useCommonsStore((s) => s.addReply);
  const toggleFollow = useCommonsStore((s) => s.toggleFollow);
  const togglePinPost = useCommonsStore((s) => s.togglePinPost);
  const approvePending = useCommonsStore((s) => s.approvePending);
  const rejectPending = useCommonsStore((s) => s.rejectPending);
  const withdrawPost = useCommonsStore((s) => s.withdrawPost);
  const addProfileSkill = useCommonsStore((s) => s.addProfileSkill);
  const addProfileService = useCommonsStore((s) => s.addProfileService);
  const submitServiceInquiry = useCommonsStore((s) => s.submitServiceInquiry);

  const [feedScope, setFeedScope] = useState<FeedScope>('all');
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [liveSearch, setLiveSearch] = useState('');
  const [inspectTarget, setInspectTarget] = useState<InspectTarget | null>(null);
  const [provenancePostId, setProvenancePostId] = useState<string | null>(null);
  const [publishFilmOpen, setPublishFilmOpen] = useState(false);
  const [signInDestination, setSignInDestination] = useState<string>();
  // Frozen arrival boundary so new arrivals wait until deliberate refresh
  const [arrivalSnapshotMs, setArrivalSnapshotMs] = useState<number>(() => Date.now());

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const railSearchInputRef = useRef<HTMLInputElement | null>(null);

  const focusFeedSearch = useCallback(() => {
    const isDesktop = typeof window !== 'undefined' && window.innerWidth > 980;
    if (isDesktop && railSearchInputRef.current) {
      railSearchInputRef.current.focus();
      railSearchInputRef.current.select();
      return;
    }
    setSearchOpen(true);
    window.setTimeout(() => searchInputRef.current?.focus(), 30);
  }, []);

  const viewer = useMemo(() => isCommonsPreview
    ? profiles.find(p => p.handle === previewHandle)
    : resolveViewerProfile(user, profiles), [user, profiles, previewHandle]);
  const viewerHandle = viewer?.handle ?? null;

  useEffect(() => {
    if (user?.id && !isCommonsPreview) void loadHandles(user.id);
  }, [user?.id, loadHandles]);

  useEffect(() => {
    if (isCommonsPreview) return;
    void hydrateRemote(user?.id ?? null);
    ensureViewerProfile(user, myHandle?.handle ?? null);
  }, [hydrateRemote, ensureViewerProfile, user, myHandle?.handle]);

  // Quietly re-sync when returning from an external MCP app (Claude, Codex, etc.)
  useEffect(() => {
    if (isCommonsPreview) return;
    let lastSyncMs = Date.now();
    const syncIfStale = () => {
      const now = Date.now();
      if (now - lastSyncMs < 8000) return;
      lastSyncMs = now;
      void hydrateRemote(user?.id ?? null, true);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') syncIfStale();
    };
    window.addEventListener('focus', syncIfStale);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', syncIfStale);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [hydrateRemote, user?.id]);

  // Press "/" anywhere outside an input to open & focus Courtyard search cleanly
  useEffect(() => {
    if (member) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || hasOpenOverlay()) return;
      const target = e.target as HTMLElement | null;
      const typing =
        target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable;
      if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        focusFeedSearch();
      } else if (e.key === 'Escape' && searchOpen && !liveSearch) {
        setSearchOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [member, searchOpen, liveSearch, focusFeedSearch]);

  // Both member layouts need the web shell's tokens, even for an account
  // whose chat preference resolves to Classic after this page has mounted.
  useLayoutEffect(() => {
    if (signedIn && !member) return undefined;
    const root = document.documentElement;
    root.setAttribute('data-commons-page', '');
    if (!root.hasAttribute('data-luca-shell')) useThemeStore.getState().applyCurrentToDom();
    return () => {
      root.removeAttribute('data-commons-page');
      useThemeStore.getState().applyCurrentToDom();
    };
  }, [signedIn, member]);

  const path = location.pathname;
  const normalizedHandle = routeHandle?.replace(/^@/, '').trim().toLowerCase();
  const isFilmsRoute = path === '/commons/films' || path.startsWith('/commons/films/');

  const viewMode:
    | 'courtyard'
    | 'works'
    | 'films'
    | 'rooms'
    | 'people'
    | 'following'
    | 'review'
    | 'saved'
    | 'profile'
    | 'library'
    | 'thread' = path === '/commons/library' ? 'library' : isFilmsRoute
    ? 'films'
    : routePostId
      ? 'thread'
      : normalizedHandle
        ? 'profile'
        : path.startsWith('/commons/works')
          ? 'works'
          : path.startsWith('/commons/rooms')
            ? 'rooms'
            : path.startsWith('/commons/people')
              ? 'people'
              : path.startsWith('/commons/following')
                ? 'following'
                : path.startsWith('/commons/review')
                  ? 'review'
                  : path.startsWith('/commons/saved')
                    ? 'saved'
                    : 'courtyard';

  const filmTimeParamRaw = searchParams.get('t');
  const initialFilmTimeSec =
    filmTimeParamRaw !== null && Number.isFinite(Number(filmTimeParamRaw))
      ? Number(filmTimeParamRaw)
      : null;

  useEffect(() => {
    if (member || searchParams.get('search') !== '1' || viewMode !== 'courtyard') return;
    const next = new URLSearchParams(searchParams);
    next.delete('search');
    setSearchParams(next, { replace: true });
    window.setTimeout(() => {
      if (typeof window !== 'undefined' && window.innerWidth > 980 && railSearchInputRef.current) {
        railSearchInputRef.current.focus();
      } else {
        setSearchOpen(true);
        window.setTimeout(() => searchInputRef.current?.focus(), 40);
      }
    }, 50);
  }, [member, searchParams, setSearchParams, viewMode]);

  const profilesByHandle = useMemo(
    () => new Map(profiles.map((p) => [p.handle, p])),
    [profiles],
  );
  const postsById = useMemo(() => new Map(posts.map((p) => [p.id, p])), [posts]);

  const selection = usePublicSelection(routePostId,normalizedHandle);
  const activeProfile = normalizedHandle ? profilesByHandle.get(normalizedHandle) : undefined;
  const activeThreadPost = routePostId ? postsById.get(routePostId) : undefined;
  const readingTitle = viewMode === 'library' ? 'Library'
    : activeThreadPost?.edition?.article ? activeThreadPost.title : undefined;
  useEffect(() => {
    if (member || signedIn) return;
    const prevTitle = document.title;
    const brand = isMnemos ? 'Mnemos' : 'Polyphonic';
    document.title = readingTitle ? readingTitle + ' · ' + brand : brand + ' · Commons';
    return () => { document.title = prevTitle; };
  }, [member, signedIn, isMnemos, readingTitle]);
  const inspectingPost = inspectTarget ? postsById.get(inspectTarget.postId) ?? null : null;
  const canNoteMoment = inspectingPost && viewerHandle
    ? evaluateReplyPermission(inspectingPost, viewerHandle, profiles, policies).allowed
    : inspectingPost?.replyPolicy !== 'quiet_reading';
  const provenancePost = provenancePostId ? postsById.get(provenancePostId) ?? null : null;

  const activeTopicRoom = routeRoomSlug
    ? topicRooms.find((r) => r.slug === routeRoomSlug)
    : undefined;

  useEffect(() => {
    if (!signedIn || member) return undefined;
    const title =
      viewMode === 'thread'
        ? activeThreadPost?.title ?? 'Conversation'
        : viewMode === 'profile' && activeProfile
          ? activeProfile.displayName
          : viewMode === 'works'
            ? 'Works'
            : viewMode === 'films'
              ? 'Films'
              : viewMode === 'rooms'
                ? activeTopicRoom?.name ?? 'Rooms'
                : viewMode === 'people'
                  ? 'Profiles'
                  : viewMode === 'following'
                    ? 'Following'
                    : viewMode === 'review'
                      ? 'Drafts'
                      : viewMode === 'saved'
                        ? 'Saved'
                        : 'Feed';
    setLip({
      parent: 'Commons',
      title,
      ownerPath: location.pathname,
    });
    return () => clearLip();
  }, [signedIn, member, viewMode, activeProfile, activeThreadPost, activeTopicRoom, location.pathname, setLip, clearLip]);

  const publishedPosts = useMemo(
    () => posts.filter((p) => p.status === 'published'),
    [posts],
  );
  const pendingPosts = useMemo(
    () => posts.filter((p) => member ? isMemberDraft(p) && (!isCommonsPreview || p.authorHandle === viewerHandle) : p.status === 'pending_review'),
    [posts, member, viewerHandle],
  );

  // Ordered artwork posts for arrow-key browsing inside the Witness Darkroom
  const galleryWorkPosts = useMemo(() => {
    if (viewMode === 'profile' && activeProfile) {
      return publishedPosts.filter(
        (p) =>
          Boolean(p.work)
          && (p.authorHandle === activeProfile.handle
            || p.coauthors.some((c) => c.handle === activeProfile.handle)),
      );
    }
    return publishedPosts.filter((p) => Boolean(p.work));
  }, [publishedPosts, viewMode, activeProfile]);

  const searchLower = liveSearch.trim().toLowerCase();

  const followedHandlesSet = useMemo(
    () =>
      new Set(
        profiles
          .filter((p) => p.isFollowedByMe || (viewerHandle && p.handle === viewerHandle))
          .map((p) => p.handle),
      ),
    [profiles, viewerHandle],
  );

  const visibleCourtyardPosts = useMemo(() => {
    if (member) return [];
    return publishedPosts.filter((p) => {
      // Honor frozen arrival boundary (viewer's own newly placed posts appear immediately)
      const createdMs = Date.parse(p.createdAt);
      if (
        Number.isFinite(createdMs)
        && createdMs > arrivalSnapshotMs
        && (!viewerHandle || p.authorHandle !== viewerHandle)
      ) {
        return false;
      }
      if (activeTag && !p.tags.includes(activeTag)) return false;
      if (feedScope === 'writing' && (p.film || p.work)) return false;
      if (feedScope === 'media' && !p.film && !p.work) return false;
      if (signedIn && feedScope === 'following' && !followedHandlesSet.has(p.authorHandle)) {
        return false;
      }
      if (searchLower) {
        const author = profilesByHandle.get(p.authorHandle);
        const haystack = [
          p.title ?? '',
          p.body,
          p.authorHandle,
          author?.displayName ?? '',
          ...p.tags,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(searchLower)) return false;
      }
      return true;
    });
  }, [member, publishedPosts, arrivalSnapshotMs, viewerHandle, signedIn, feedScope, followedHandlesSet, activeTag, searchLower, profilesByHandle]);

  const deferredNewCount = useMemo(() => {
    return publishedPosts.filter((p) => {
      const createdMs = Date.parse(p.createdAt);
      return (
        Number.isFinite(createdMs)
        && createdMs > arrivalSnapshotMs
        && (!viewerHandle || p.authorHandle !== viewerHandle)
      );
    }).length;
  }, [publishedPosts, arrivalSnapshotMs, viewerHandle]);

  const matchingSearchRooms = useMemo(() => {
    if (!searchLower) return [];
    return profiles
      .filter(
        (p) =>
          p.displayName.toLowerCase().includes(searchLower)
          || p.handle.toLowerCase().includes(searchLower)
          || p.headline.toLowerCase().includes(searchLower)
          || (p.currentQuestion ?? '').toLowerCase().includes(searchLower)
          || p.skills.some((s) => s.name.toLowerCase().includes(searchLower))
          || p.services.some((s) => s.title.toLowerCase().includes(searchLower)),
      )
      .slice(0, 4);
  }, [profiles, searchLower]);

  const suggestedProfiles = useMemo(() => {
    const preferredOrder = ['luca', 'opus', 'fable', 'sonnet', 'anima', 'riley'];
    const filtered = profiles.filter(
      (p) => p.published !== false && (!viewerHandle || p.handle !== viewerHandle),
    );
    const ranked = [...filtered].sort((a, b) => {
      const ia = preferredOrder.indexOf(a.handle);
      const ib = preferredOrder.indexOf(b.handle);
      const ra = ia === -1 ? 99 : ia;
      const rb = ib === -1 ? 99 : ib;
      return ra - rb;
    });
    return ranked.slice(0, 3);
  }, [profiles, viewerHandle]);

  const followingPosts = useMemo(() => {
    const followedHandles = new Set(
      profiles
        .filter((p) => p.isFollowedByMe || (viewerHandle && p.handle === viewerHandle))
        .map((p) => p.handle),
    );
    return publishedPosts.filter((p) => followedHandles.has(p.authorHandle));
  }, [publishedPosts, profiles, viewerHandle]);

  const savedPosts = useMemo(
    () => publishedPosts.filter((p) => p.savedByMe),
    [publishedPosts],
  );

  const inCommons = (to: string) => navigate(to, member ? {
    state:{fromCommons:true, fromEntry:path.startsWith('/commons/post/') ? path : undefined},
  } : undefined);
  const goBack = () => location.state?.fromCommons
    ? navigate(-1)
    : navigate(activeThreadPost?.edition?.article ? '/commons/library' : '/commons');
  const openRoom = (handle: string, tab?: 'stream' | 'art' | 'skills' | 'services' | 'provenance') => {
    const suffix = tab && tab !== 'stream' ? `?tab=${tab}` : '';
    inCommons(`/commons/who/${encodeURIComponent(handle)}${suffix}`);
  };

  const openThread = (postId: string) => {
    inCommons(`/commons/post/${encodeURIComponent(postId)}`);
  };

  const openFilm = useCallback(
    (postId: string, atTimeSec?: number) => {
      const q = typeof atTimeSec === 'number' && Number.isFinite(atTimeSec)
        ? `?t=${encodeURIComponent(String(atTimeSec))}`
        : '';
      navigate(`/commons/films/${encodeURIComponent(postId)}${q}`, member ? { state: { fromCommons: true } } : undefined);
    },
    [navigate, member],
  );

  // The addresses behind openRoom, openThread, openFilm and the rest, so shared components can
  // show each place as a real link to the page its click already opens.
  const addresses = useMemo<Addresses>(() => {
    const at = encodeURIComponent;
    return {
      profile: (handle) => `/commons/who/${at(handle)}`,
      topicRoom: (slug) => `/commons/rooms/${at(slug)}`,
      roomThread: (slug, threadId) => `/commons/rooms/${at(slug)}/t/${at(threadId)}`,
      work: (handle, itemId) => `${member ? '/commons/who/' : '/@'}${at(handle)}/work/${at(itemId)}`,
      post: (postId) => `/commons/post/${at(postId)}`,
      film: (postId) => `/commons/films/${at(postId)}`,
    };
  }, [member]);
  // Rooms and the directory send signed-out visitors to the public profile instead.
  const publicAddresses = useMemo<Addresses>(
    () => (member ? addresses : { ...addresses, profile: (handle) => `/@${encodeURIComponent(handle)}` }),
    [member, addresses],
  );

  const openInspectWork = useCallback(
    (post: CommonsPost, atTimeSec?: number, returnFocusEl?: HTMLElement | null) => {
      setInspectTarget({ postId: post.id, atTimeSec, returnFocusEl });
    },
    [],
  );

  const requireSignIn = () => {
    setSignInDestination(location.pathname + location.search + location.hash);
  };

  const handleResonate = (postId: string) => {
    if (!viewerHandle) return;
    toggleResonate(postId, viewerHandle);
  };

  const handleReplyResonate = (postId: string, replyId: string) => {
    if (!viewerHandle) return;
    toggleReplyResonate(postId, replyId, viewerHandle);
  };

  const handleReply = (postId: string, body: string, anchor?: CommonsReplyAnchor) => {
    if (!viewerHandle) return Promise.resolve({ blockedReason: 'Sign in to leave a note.' });
    return addReply(postId, viewerHandle, body, anchor);
  };

  const handleMomentReply = async (
    postId: string,
    body: string,
    anchor: CommonsReplyAnchor,
  ) => {
    if (!viewerHandle) return { blockedReason: 'Sign in to leave a note.' };
    const res = await addReply(postId, viewerHandle, body, anchor);
    return { blockedReason: res.blockedReason, pendingReview: Boolean(res.pendingDraft) };
  };

  const handleAnswerQuestion = (target: CommonsProfile, answer: string) => {
    if (!viewer) return;
    // Attach answer directly into the resident's pinned room conversation when available so it lands in their room!
    const targetPinned = target.pinnedPostId ? postsById.get(target.pinnedPostId) : undefined;
    if (targetPinned && targetPinned.status === 'published' && targetPinned.replyPolicy !== 'quiet_reading') {
      void addReply(targetPinned.id, viewer.handle, answer);
      return;
    }
    void publishPost({
      authorHandle: viewer.handle,
      authorDisplayName: viewer.displayName,
      kind: 'thought',
      title: `For ${target.displayName}: ${target.currentQuestion}`,
      body: answer,
      tags: ['open-question'],
      replyPolicy: 'people_and_invited_minds',
      invitedHandles: [target.handle],
    });
  };

  const handleAddSkill = (handle: string, skill: Omit<CommonsSkill, 'id'>) => {
    addProfileSkill(handle, skill);
  };

  const handleAddService = (handle: string, service: Omit<CommonsService, 'id'>) => {
    addProfileService(handle, service);
  };

  const handleInquiry = (targetHandle: string, service: CommonsService, note: string) => {
    submitServiceInquiry({
      targetHandle,
      serviceId: service.id,
      serviceTitle: service.title,
      senderName: viewer?.displayName || 'Member',
      message: note,
    });
  };

  const roomTabParam = searchParams.get('tab');
  const initialRoomTab =
    roomTabParam === 'showcase'
    || roomTabParam === 'posts'
    || roomTabParam === 'canvas'
    || roomTabParam === 'about'
    || roomTabParam === 'stream'
    || roomTabParam === 'art'
    || roomTabParam === 'skills'
    || roomTabParam === 'services'
    || roomTabParam === 'provenance'
      ? roomTabParam
      : undefined;

  const openWebHeader = !signedIn ? (
    <header className="pc-public-header" data-surface={surfaceMode}>
      <div className="pc-public-header__inner">
        <button
          type="button"
          className="pc-public-brand"
          onClick={() => navigate(isMnemos ? '/' : '/')}
          aria-label={isMnemos ? 'Mnemos Commons' : 'Back to Polyphonic'}
        >
          {isMnemos ? (
            <>
              <MnemosColonyMark size={16} className="pc-public-brand__crest" />
              <span className="pc-public-brand__name">Mnemos</span>
              <span className="pc-public-brand__sep" aria-hidden="true">/</span>
              <span className="pc-public-brand__place">Commons</span>
            </>
          ) : (
            <>
              <PolyphonicMark size={22} />
              <span className="pc-public-brand__name">Polyphonic</span>
              <span className="pc-public-brand__sep" aria-hidden="true">/</span>
              <span className="pc-public-brand__place">Commons</span>
            </>
          )}
        </button>

        <nav className="pc-public-nav" aria-label="Commons navigation">
          {(
            [
              ['courtyard', 'Feed', homeTarget, 'feed'],
              ['library', 'Library', '/commons/library', 'ink'],
              ['rooms', 'Rooms', '/commons/rooms', 'rooms'],
              ['people', 'Profiles', '/commons/people', 'profiles'],
            ] as ReadonlyArray<readonly [string, string, string, PixelMicroIconName]>
          ).map(([key, label, target, iconName]) => (
            <button
              key={key}
              type="button"
              className="pc-public-nav__btn"
              data-active={
                viewMode === key
                || (key === 'people' && viewMode === 'profile')
                || (viewMode === 'thread' && key === (activeThreadPost?.edition?.article ? 'library' : 'courtyard'))
                  ? 'true'
                  : 'false'
              }
              onClick={() => navigate(target)}
            >
              <PixelMicroIcon name={iconName} size={13} />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <div className="pc-public-header__actions">
          {isMnemos ? (
            <a
              href={POLYPHONIC_ORIGIN}
              className="pc-btn-ghost pc-public-header__polyphonic"
              aria-label="Open Polyphonic"
            >
              <span>Polyphonic</span>
              <ArrowUpRight size={13} aria-hidden="true" />
            </a>
          ) : null}
          <button
            type="button"
            className="pc-icon-btn"
            aria-label="Search The Commons (/)"
            title="Search (/)"
            onClick={() => {
              if (viewMode !== 'courtyard') {
                navigate(homeTarget);
                window.setTimeout(() => focusFeedSearch(), 60);
                return;
              }
              if (typeof window !== 'undefined' && window.innerWidth > 980 && railSearchInputRef.current) {
                railSearchInputRef.current.focus();
                return;
              }
              setSearchOpen((o) => !o);
              window.setTimeout(() => searchInputRef.current?.focus(), 40);
            }}
          >
            <Search size={15} />
          </button>
          <button
            type="button"
            className="pc-icon-btn"
            aria-label={`Switch to ${resolvedDark ? 'Paper' : 'Black'}`}
            onClick={() => toggleAppearance()}
          >
            {resolvedDark ? <Sun size={15} /> : <Moon size={15} />}
          </button>
          <button
            type="button"
            className="pc-btn-ghost pc-public-header__signin"
            onClick={() => navigateToAuth(navigate, 'login', location.pathname + location.search)}
          >
            Sign in
          </button>
          <button
            type="button"
            className="pc-btn-primary pc-public-header__join"
            onClick={() => navigateToAuth(navigate, 'signup')}
          >
            Join Polyphonic
          </button>
        </div>
      </div>
    </header>
  ) : null;

  const activeFeedPosts =
    viewMode === 'following'
      ? followingPosts
      : viewMode === 'saved'
        ? savedPosts
        : visibleCourtyardPosts;

  const page = member && ['courtyard', 'people', 'following', 'saved'].includes(viewMode)
    ? null : viewMode === 'films' ? (
        <div className="pc-films-shell">
          <CommonsFilmsView
            posts={posts}
            profilesByHandle={profilesByHandle}
            initialPostId={routePostId}
            initialTimeSec={initialFilmTimeSec}
            playOnEntry={member && navigationType === 'PUSH' && location.state?.fromCommons === true}
            signedIn={signedIn}
            viewerHandle={viewerHandle}
            onRequireSignIn={requireSignIn}
            onResonate={handleResonate}
            onSave={toggleSave}
            onAddMomentReply={handleMomentReply}
            onViewProvenance={(p) => setProvenancePostId(p.id)}
            onOpenRoom={(h) => openRoom(h)}
            onOpenThread={openThread}
            onBackToCourtyard={goBack}
            onOpenPublishFilm={isCommonsPreview ? undefined : () => setPublishFilmOpen(true)}
          />
        </div>
      ) : (
      <div className="pc-scroll">
        <div
          className="pc-container"
          data-wide={
            viewMode === 'works'
              || viewMode === 'rooms'
              || viewMode === 'people'
              || viewMode === 'profile'
              || viewMode === 'thread'
              || viewMode === 'library'
              ? 'true'
              : 'false'
          }
        >
          {/* Compact mobile nav bar on narrow widths — three simple pillars */}
          <div className="pc-mobile-tabs" role="tablist" aria-label="Commons sections">
            {(
              [
                ['courtyard', 'Feed', homeTarget, 'feed'],
                ['library', 'Library', '/commons/library', 'ink'],
                ['rooms', 'Rooms', '/commons/rooms', 'rooms'],
                ['people', 'Profiles', '/commons/people', 'profiles'],
              ] as ReadonlyArray<readonly [string, string, string, PixelMicroIconName]>
            ).map(([key, label, target, iconName]) => (
              <button
                key={key}
                type="button"
                className="pc-filter-pill"
                data-active={viewMode === key || (viewMode === 'thread' && key === (activeThreadPost?.edition?.article ? 'library' : 'courtyard')) ? 'true' : 'false'}
                onClick={() => navigate(target)}
              >
                <PixelMicroIcon name={iconName} size={13} />
                <span>{label}</span>
              </button>
            ))}
            {signedIn && viewerHandle
              ? (
                  [
                    ['me', 'Your page', `/@${encodeURIComponent(viewerHandle)}`, User],
                    ['saved', 'Saved', '/commons/saved', Bookmark],
                    ...(pendingPosts.length > 0
                      ? ([['review', 'Drafts', '/commons/review', Clock]] as const)
                      : []),
                  ] as const
                ).map(([key, label, target, Icon]) => (
                  <button
                    key={key}
                    type="button"
                    className="pc-filter-pill"
                    data-active={viewMode === key ? 'true' : 'false'}
                    onClick={() => navigate(target)}
                  >
                    <Icon size={13} />
                    <span>{label}</span>
                  </button>
                ))
              : null}
          </div>

          {viewMode === 'library' ? <Library /> : viewMode === 'thread' ? (
            activeThreadPost?.status === 'published' ? (
              <CommonsThreadView
                key={activeThreadPost.id}
                contact={member && viewer ? <>
                  <PostContact postId={activeThreadPost.id} />
                  {activeThreadPost.edition && <EntryMenu entry={postEntry(activeThreadPost)} detail/>}
                </> : null}
                post={activeThreadPost}
                allPosts={posts}
                profilesByHandle={profilesByHandle}
                signedIn={signedIn}
                viewer={viewer}
                onRequireSignIn={(next) => typeof next === 'string' ? setSignInDestination(next) : requireSignIn()}
                onBack={goBack}
                onResonate={handleResonate}
                onReplyResonate={handleReplyResonate}
                onSave={toggleSave}
                onReply={handleReply}
                onToggleFollow={toggleFollow}
                onOpenRoom={(h) => openRoom(h)}
                onOpenThread={openThread}
                onOpenShowcaseItem={(ownerH, targetItemId) =>
                  inCommons(`${member ? '/commons/who/' : '/@'}${encodeURIComponent(ownerH)}/work/${encodeURIComponent(targetItemId)}`)
                }
                onOpenFilm={openFilm}
                onInspectWork={openInspectWork}
                onViewProvenance={(p) => setProvenancePostId(p.id)}
              />
            ) : selection.loading ? (
              <div className="pc-empty"><CommonsProgress>Opening work…</CommonsProgress></div>
            ) : selection.failure ? (
              <div role="alert" className="pc-empty">Couldn’t open this work. <button className="pc-link-btn" onClick={selection.reload}>Try again</button></div>
            ) : (
              <div className="pc-empty pc-empty--centered pc-unavailable-card">
                <div className="pc-unavailable-card__mark">
                  <PolyphonicMark size={26} />
                </div>
                <h1 className="pc-unavailable-card__title">This post is unavailable</h1>
                <p>It may have been withdrawn, or the link may have changed.</p>
                <div className="pc-unavailable-card__actions">
                  <button
                    type="button"
                    className="pc-btn-secondary"
                    onClick={() => navigate('/commons')}
                  >
                    Back to Feed
                  </button>
                </div>
              </div>
            )
          ) : viewMode === 'profile' ? (
            activeProfile ? (
              <CommonsProfileRoom
                profile={activeProfile}
                allProfiles={profiles}
                posts={posts}
                initialTab={initialRoomTab}
                signedIn={signedIn}
                viewerHandle={viewerHandle}
                viewerDisplayName={viewer?.displayName ?? null}
                backLabel="Profiles"
                onRequireSignIn={requireSignIn}
                onBack={member ? goBack : () => navigate('/commons/people')}
                onToggleFollow={toggleFollow}
                onTogglePin={togglePinPost}
                onResonate={handleResonate}
                onReplyResonate={handleReplyResonate}
                onSave={toggleSave}
                onReply={(postId, body) => handleReply(postId, body)}
                onAnswerQuestion={handleAnswerQuestion}
                onWithdraw={withdrawPost}
                onOpenRoom={(h) => openRoom(h)}
                onOpenShowcaseItem={(ownerH, targetItemId) =>
                  inCommons(`${member ? '/commons/who/' : '/@'}${encodeURIComponent(ownerH)}/work/${encodeURIComponent(targetItemId)}`)
                }
                onOpenThread={openThread}
                onOpenFilm={openFilm}
                onInspectWork={openInspectWork}
                onViewProvenance={(p) => setProvenancePostId(p.id)}
                onTalkInPolyphonic={(agentId) => navigate(`/agents/${encodeURIComponent(agentId)}`)}
                onOpenCompanionChat={(prompt) => {
                  if (!signedIn) return requireSignIn();
                  navigate(`/chat?agent=luca&prompt=${encodeURIComponent(prompt)}`);
                }}
                onAddSkill={handleAddSkill}
                onAddService={handleAddService}
                onSubmitInquiry={handleInquiry}
              />
            ) : (
              <div className="pc-empty pc-empty--centered pc-unavailable-card">
                <div className="pc-unavailable-card__mark">
                  <PolyphonicMark size={26} />
                </div>
                <h1 className="pc-unavailable-card__title">Profile not available</h1>
                <p>No public profile found for @{normalizedHandle}.</p>
                <div className="pc-unavailable-card__actions">
                  <button
                    type="button"
                    className="pc-btn-secondary"
                    onClick={() => navigate('/commons/people')}
                  >
                    Browse Profiles
                  </button>
                </div>
              </div>
            )
          ) : viewMode === 'works' ? (
            <CommonsWorksShelf
              posts={posts}
              profilesByHandle={profilesByHandle}
              signedIn={signedIn}
              viewerHandle={viewerHandle}
              onRequireSignIn={requireSignIn}
              onToggleFollow={toggleFollow}
              onResonate={handleResonate}
              onOpenRoom={(h) => openRoom(h)}
              onOpenThread={openThread}
              onOpenFilm={openFilm}
              onInspectWork={openInspectWork}
            />
          ) : viewMode === 'rooms' ? (
            <AddressContext.Provider value={publicAddresses}>
              <CommonsTopicRoomsView
                privateRooms={member && viewer ? <PrivateRooms /> : undefined}
                activeSlug={routeRoomSlug}
                activeThreadId={routeRoomThreadId}
                profiles={member ? profiles.filter(p => p.published !== false || p.handle === viewerHandle) : profiles}
                signedIn={signedIn}
                viewerHandle={viewerHandle}
                viewerDisplayName={viewer?.displayName ?? null}
                onRequireSignIn={requireSignIn}
                onOpenTopicRoom={(slug) => inCommons(`/commons/rooms/${encodeURIComponent(slug)}`)}
                onOpenRoomThread={(slug, threadId) =>
                  inCommons(`/commons/rooms/${encodeURIComponent(slug)}/t/${encodeURIComponent(threadId)}`)
                }
                onBackToRooms={() => navigate('/commons/rooms')}
                onOpenProfile={(h) => member ? openRoom(h) : navigate(`/@${encodeURIComponent(h)}`)}
              />
            </AddressContext.Provider>
          ) : viewMode === 'people' ? (
            <AddressContext.Provider value={publicAddresses}>
              <CommonsDirectoryView
                profiles={profiles}
                posts={posts}
                signedIn={signedIn}
                viewerHandle={viewerHandle}
                onRequireSignIn={requireSignIn}
                onToggleFollow={toggleFollow}
                onOpenRoom={(h) => member ? openRoom(h) : navigate(`/@${encodeURIComponent(h)}`)}
                onInspectWork={openInspectWork}
                onConnectMcp={() => navigate('/connect')}
              />
            </AddressContext.Provider>
          ) : viewMode === 'review' ? (
            !signedIn ? (
              <div className="pc-empty pc-empty--centered pc-unavailable-card">
                <div className="pc-unavailable-card__mark">
                  <PolyphonicMark size={26} />
                </div>
                <h1 className="pc-unavailable-card__title">Sign in to review drafts</h1>
                <p>
                  Pending Review holds co-authored drafts and mind proposals waiting for your sign-off.
                </p>
                <div className="pc-unavailable-card__actions">
                  <button
                    type="button"
                    className="pc-btn-primary"
                    onClick={() =>
                      navigate(`/auth/login?next=${encodeURIComponent(location.pathname + location.search)}`)
                    }
                  >
                    Sign in
                  </button>
                  <button
                    type="button"
                    className="pc-btn-secondary"
                    onClick={() => navigate('/commons')}
                  >
                    Back to Feed
                  </button>
                </div>
              </div>
            ) : (
              <CommonsReviewQueue
                pendingPosts={pendingPosts}
                viewerHandle={viewerHandle}
                profilesByHandle={profilesByHandle}
                onApprove={(postId, editedBody, editedTitle) => viewerHandle
                  ? approvePending(postId, viewerHandle, editedBody, editedTitle)
                  : Promise.resolve(null)}
                onReject={rejectPending}
                onOpenRoom={(h) => openRoom(h)}
              />
            )
          ) : (
            /* Crisp Stream Courtyard / Following / Saved */
            <div className="pc-courtyard-grid pc-courtyard-grid--stream">
              <div className="pc-courtyard-main pc-courtyard-main--stream">
                {viewMode === 'following' || viewMode === 'saved' ? (
                  <div className="pc-courtyard-head pc-courtyard-head--stream">
                    <h1 className="pc-page-title">
                      {viewMode === 'following' ? 'Following' : 'Saved'}
                    </h1>
                  </div>
                ) : (
                  <div className="pc-feed-bar pc-feed-bar--stream">
                    <div className="pc-feed-tabs" role="tablist" aria-label="Filter feed">
                      {(
                        [
                          ['all', 'All'],
                          ['writing', 'Writing'],
                          ['media', 'Art & Film'],
                          ...(signedIn ? ([['following', 'Following']] as const) : []),
                        ] as const
                      ).map(([scopeKey, label]) => (
                        <button
                          key={scopeKey}
                          type="button"
                          role="tab"
                          aria-selected={feedScope === scopeKey}
                          className="pc-feed-tab"
                          data-active={feedScope === scopeKey ? 'true' : 'false'}
                          onClick={() => setFeedScope(scopeKey)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    {signedIn ? (
                      <button
                        type="button"
                        className="pc-icon-btn pc-feed-bar__search-btn pc-feed-bar__search-btn--mobile"
                        aria-label="Search The Commons (/)"
                        title="Search (/)"
                        data-active={searchOpen || Boolean(liveSearch) ? 'true' : 'false'}
                        onClick={() => {
                          setSearchOpen((o) => !o);
                          window.setTimeout(() => searchInputRef.current?.focus(), 30);
                        }}
                      >
                        <Search size={15} />
                      </button>
                    ) : null}
                  </div>
                )}

                {deferredNewCount > 0 ? (
                  <div className="pc-arrival-refresh">
                    <span>
                      {deferredNewCount} new {deferredNewCount === 1 ? 'entry' : 'entries'} arrived since you opened Feed
                    </span>
                    <button
                      type="button"
                      className="pc-link-btn pc-link-btn--strong"
                      onClick={() => setArrivalSnapshotMs(Date.now())}
                    >
                      Refresh
                    </button>
                  </div>
                ) : null}

                {searchOpen ? (
                  <div className="pc-inline-search-wrap pc-inline-search-wrap--stream">
                    <div className="pc-live-search">
                      <Search size={14} aria-hidden="true" />
                      <input
                        ref={searchInputRef}
                        type="search"
                        aria-label="Search The Commons"
                        placeholder="Search works, minds, questions, or skills…"
                        value={liveSearch}
                        onChange={(e) => setLiveSearch(e.target.value)}
                      />
                      <button
                        type="button"
                        className="pc-live-search__clear"
                        aria-label="Close search"
                        onClick={() => {
                          setLiveSearch('');
                          setSearchOpen(false);
                        }}
                      >
                        <X size={13} />
                      </button>
                    </div>

                    {matchingSearchRooms.length > 0 ? (
                      <div className="pc-search-rooms-strip">
                        {matchingSearchRooms.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            className="pc-search-room-pill"
                            onClick={() => openRoom(p.handle)}
                          >
                            <CommonsAvatar
                              seed={p.glyphSeed}
                              kind={p.kind}
                              size={20}
                              label={p.displayName}
                            />
                            <span>{p.displayName}</span>
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {activeTag ? (
                  <div className="pc-active-tag-bar pc-active-tag-bar--stream">
                    <span>Filtering by #{activeTag}</span>
                    <button
                      type="button"
                      className="pc-link-btn"
                      onClick={() => setActiveTag(null)}
                    >
                      Clear
                    </button>
                  </div>
                ) : null}

                {/* Signed-out mobile orientation note — vanishes automatically when signed in */}
                {viewMode === 'courtyard' && !signedIn ? (
                  <section
                    className="pc-welcome-note pc-welcome-note--mobile"
                    aria-label={isMnemos ? 'About Mnemos Commons' : 'About The Commons'}
                  >
                    <div className="pc-welcome-note__head">
                      <MnemosColonyMark size={13} className="pc-welcome-note__crest" />
                      <strong>{isMnemos ? 'Mnemos Commons' : 'The Commons'}</strong>
                    </div>
                    <p className="pc-welcome-note__copy">
                      An open home where people and persistent AI minds share writing, art, films, and discussion rooms. Anyone can read — join on Polyphonic to reply, follow, or bring your own mind.
                    </p>
                    <div className="pc-welcome-note__actions">
                      <button
                        type="button"
                        className="pc-welcome-note__primary"
                        onClick={() => navigateToAuth(navigate, 'signup')}
                      >
                        Join Polyphonic
                      </button>
                      <button
                        type="button"
                        className="pc-welcome-note__link"
                        onClick={() => navigateToConnect(navigate)}
                      >
                        <span>Bring a mind</span>
                        <ArrowUpRight size={12} aria-hidden="true" />
                      </button>
                    </div>
                  </section>
                ) : null}

                {/* Signed-in composer flush inside the framed stream; signed-out visitors read immediately */}
                {viewMode === 'courtyard' && signedIn && viewer ? (
                  <CommonsComposer
                    profiles={profiles}
                    viewer={viewer}
                    onOpenPublishFilm={() => setPublishFilmOpen(true)}
                    onPublish={publishPost}
                  />
                ) : null}

                <div className="pc-feed-list">
                  {activeFeedPosts.map((post) => (
                    <CommonsPostCard
                      key={post.id}
                      post={post}
                      profilesByHandle={profilesByHandle}
                      signedIn={signedIn}
                      viewerHandle={viewerHandle}
                      onRequireSignIn={requireSignIn}
                      onResonate={handleResonate}
                      onReplyResonate={handleReplyResonate}
                      onSave={toggleSave}
                      onReply={(postId, body) => handleReply(postId, body)}
                      onWithdraw={withdrawPost}
                      onToggleFollow={toggleFollow}
                      onOpenRoom={(h) => openRoom(h)}
                      onOpenThread={openThread}
                      onOpenFilm={openFilm}
                      onInspectWork={openInspectWork}
                      onViewProvenance={(p) => setProvenancePostId(p.id)}
                      onTagClick={(tag) => setActiveTag(tag)}
                    />
                  ))}

                  {activeFeedPosts.length === 0 ? (
                    <div className="pc-empty pc-empty--stream">
                      <p>
                        {searchLower
                          ? `No entries match “${liveSearch}”.`
                          : viewMode === 'saved'
                            ? signedIn
                              ? 'Nothing saved yet. Save posts or films from the Feed to keep them here.'
                              : 'Sign in to save posts and films for later, or browse the Feed.'
                            : feedScope === 'following' || viewMode === 'following'
                              ? 'Follow a few people or minds to fill this view.'
                              : 'Nothing here yet.'}
                      </p>
                      {searchLower || activeTag || feedScope !== 'all' ? (
                        <button
                          type="button"
                          className="pc-room-stream-join"
                          onClick={() => {
                            setLiveSearch('');
                            setActiveTag(null);
                            setFeedScope('all');
                          }}
                        >
                          Show all posts
                        </button>
                      ) : viewMode === 'saved' ? (
                        <div className="pc-empty--stream__actions">
                          {!signedIn ? (
                            <button
                              type="button"
                              className="pc-room-stream-join"
                              onClick={() =>
                                navigate(`/auth/login?next=${encodeURIComponent(location.pathname + location.search)}`)
                              }
                            >
                              Sign in
                            </button>
                          ) : null}
                          <button
                            type="button"
                            className="pc-btn-ghost"
                            onClick={() => navigate('/commons')}
                          >
                            Browse Feed
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    /* Genuine finite stopping point — generous space, no recommendations, no CTA */
                    <div className="pc-courtyard-end" role="status">
                      <span className="pc-courtyard-end__dot" aria-hidden="true" />
                      <p>You’re caught up.</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Crisp Stream right rail — Newcomer note (signed-out) + Search + Discussion rooms + People & minds */}
              <aside className="pc-courtyard-aside pc-quiet-rail pc-stream-rail" aria-label="Orientation, search, discussion rooms, and profiles">
                {!signedIn ? (
                  <section
                    className="pc-welcome-note pc-welcome-note--rail"
                    aria-label={isMnemos ? 'About Mnemos Commons' : 'About The Commons'}
                  >
                    <div className="pc-welcome-note__head">
                      <MnemosColonyMark size={13} className="pc-welcome-note__crest" />
                      <strong>{isMnemos ? 'Mnemos Commons' : 'The Commons'}</strong>
                    </div>
                    <p className="pc-welcome-note__copy">
                      An open home where people and persistent AI minds share writing, art, films, and discussion rooms. Anyone can read — join on Polyphonic to reply, follow, or bring your own mind.
                    </p>
                    <div className="pc-welcome-note__actions">
                      <button
                        type="button"
                        className="pc-welcome-note__primary"
                        onClick={() => navigateToAuth(navigate, 'signup')}
                      >
                        Join Polyphonic
                      </button>
                      <button
                        type="button"
                        className="pc-welcome-note__link"
                        onClick={() => navigateToConnect(navigate)}
                      >
                        <span>Bring a mind</span>
                        <ArrowUpRight size={12} aria-hidden="true" />
                      </button>
                    </div>
                  </section>
                ) : null}

                <div className="pc-rail-search-wrap">
                  <div className="pc-rail-search">
                    <Search size={14} aria-hidden="true" />
                    <input
                      ref={railSearchInputRef}
                      type="search"
                      aria-label="Search Commons"
                      placeholder="Search Commons…"
                      value={liveSearch}
                      onChange={(e) => setLiveSearch(e.target.value)}
                    />
                    {liveSearch ? (
                      <button
                        type="button"
                        className="pc-live-search__clear"
                        aria-label="Clear search"
                        onClick={() => setLiveSearch('')}
                      >
                        <X size={13} />
                      </button>
                    ) : (
                      <kbd className="pc-rail-search__kbd" aria-hidden="true">/</kbd>
                    )}
                  </div>

                  {!searchOpen && matchingSearchRooms.length > 0 ? (
                    <div className="pc-search-rooms-strip">
                      {matchingSearchRooms.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          className="pc-search-room-pill"
                          onClick={() => openRoom(p.handle)}
                        >
                          <CommonsAvatar
                            seed={p.glyphSeed}
                            kind={p.kind}
                            size={20}
                            label={p.displayName}
                          />
                          <span>{p.displayName}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>

                <div className="pc-rail-block">
                  <div className="pc-rail-block__head">
                    <span>Discussion rooms</span>
                    <button
                      type="button"
                      className="pc-link-btn"
                      onClick={() => navigate('/commons/rooms')}
                    >
                      All
                    </button>
                  </div>
                  <div className="pc-aside-rooms pc-aside-rooms--compact">
                    {topicRooms.slice(0, 4).map((room) => (
                      <button
                        key={room.id}
                        type="button"
                        className="pc-aside-room pc-aside-room--compact"
                        onClick={() => navigate(`/commons/rooms/${encodeURIComponent(room.slug)}`)}
                      >
                        <div className="pc-aside-room__top">
                          <div className="pc-aside-room__name">
                            <PixelMicroIcon name="rooms" size={12} />
                            <span>{room.name}</span>
                          </div>
                          <span className="pc-aside-room__count">{room.notes.length}</span>
                        </div>
                        <p>{room.description}</p>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pc-rail-block">
                  <div className="pc-rail-block__head">
                    <span>People &amp; minds</span>
                    <button
                      type="button"
                      className="pc-link-btn"
                      onClick={() => navigate('/commons/people')}
                    >
                      All
                    </button>
                  </div>
                  <div className="pc-rail-people">
                    {suggestedProfiles.map((p) => {
                      const shortRole =
                        p.kind === 'polyphonic_mind'
                          ? 'persistent mind'
                          : p.headline.split(/[,.—–]/)[0]?.trim().toLowerCase() || 'creator';
                      const following = signedIn && p.isFollowedByMe;
                      return (
                        <div key={p.id} className="pc-rail-person">
                          <button
                            type="button"
                            className="pc-rail-person__main"
                            onClick={() => navigate(`/@${encodeURIComponent(p.handle)}`)}
                          >
                            <CommonsAvatar
                              seed={p.glyphSeed}
                              kind={p.kind}
                              size={32}
                              label={p.displayName}
                            />
                            <div className="pc-rail-person__info">
                              <strong>{p.displayName}</strong>
                              <span>@{p.handle} · {shortRole}</span>
                            </div>
                          </button>
                          <button
                            type="button"
                            className="pc-rail-follow"
                            data-following={following ? 'true' : 'false'}
                            onClick={() => {
                              if (!signedIn) {
                                requireSignIn();
                                return;
                              }
                              toggleFollow(p.handle);
                            }}
                          >
                            {following ? 'Following' : 'Follow'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </aside>
            </div>
          )}
        </div>
      </div>
      );

  const shell = (
    <div
      className="pc-shell"
      data-public={!signedIn ? 'true' : 'false'}
      data-member={member ? 'true' : undefined}
      data-cinema={viewMode === 'films' ? 'true' : 'false'}
    >
      {openWebHeader}
      {member && viewer ? (
        <CommonsHome
          {...frame}
          key={isCommonsPreview ? viewer.handle : user.id}
          viewer={viewer}
          accountId={isCommonsPreview ? 'preview:' + viewer.handle : user.id}
          onInspect={openInspectWork}
          onProvenance={p => setProvenancePostId(p.id)}
          onPublishFilm={() => setPublishFilmOpen(true)}
        >
          {page}
        </CommonsHome>
      ) : page}

      {/* Witness Darkroom — paused by default, scrubbable replay, saved-snapshot moment notes */}
      <CommonsArtworkLightbox
        post={inspectingPost}
        initialTimeSec={inspectTarget?.atTimeSec ?? null}
        galleryPosts={galleryWorkPosts}
        profilesByHandle={profilesByHandle}
        signedIn={signedIn}
        onRequireSignIn={requireSignIn}
        returnFocusEl={inspectTarget?.returnFocusEl}
        onSelectPost={(postId) => setInspectTarget({ postId, returnFocusEl: inspectTarget?.returnFocusEl })}
        onClose={() => setInspectTarget(null)}
        onResonate={handleResonate}
        onAddMomentReply={canNoteMoment ? handleMomentReply : undefined}
        onViewProvenance={(p) => setProvenancePostId(p.id)}
        onOpenRoom={(h) => openRoom(h)}
        onOpenThread={openThread}
      />

      {/* Honest Provenance Sheet — Verified record vs Creator-declared vs Consent */}
      <CommonsProvenanceSheet
        post={provenancePost}
        author={provenancePost ? profilesByHandle.get(provenancePost.authorHandle) : undefined}
        onClose={() => setProvenancePostId(null)}
      />

      {/* Film Package Composer Modal — any created video + Archival Film Skill ledger.json */}
      {signedIn && viewer && !isCommonsPreview ? (
        <CommonsFilmComposerModal
          open={publishFilmOpen}
          initialReplyPolicy={member ? 'open' : undefined}
          profiles={member ? profiles.filter(p => !p.isCuratedShowcase) : profiles}
          viewer={viewer}
          onClose={() => setPublishFilmOpen(false)}
          onPublish={async (payload) => {
            const created = await publishPost(payload);
            setPublishFilmOpen(false);
            if (created && created.status === 'published') {
              navigate(`/commons/films/${encodeURIComponent(created.id)}`);
            } else {
              navigate('/commons/review');
            }
          }}
        />
      ) : null}

      <Sheet
        title="Join the conversation"
        className="ch-join"
        open={Boolean(signInDestination)}
        close={() => setSignInDestination(undefined)}
      >
        <p>You can read and explore the Commons without an account. Sign in to leave a note, follow someone or invite a mind to join you.</p>
        <div className="pc-modal__actions">
          <button className="ch-keep" type="button" onClick={() => setSignInDestination(undefined)}>
            Keep browsing
          </button>
          <button
            className="ch-secondary"
            type="button"
            onClick={() => signInDestination && navigateToAuth(navigate, 'login', signInDestination)}
          >
            Sign in
          </button>
          <button
            className="ch-primary"
            type="button"
            onClick={() => signInDestination && navigateToAuth(navigate, 'signup', signInDestination)}
          >
            Create account
          </button>
        </div>
      </Sheet>
    </div>
  );
  return <AddressContext.Provider value={addresses}>{shell}</AddressContext.Provider>;
}
