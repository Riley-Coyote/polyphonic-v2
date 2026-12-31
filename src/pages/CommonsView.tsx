import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { CommonsProgress } from '@/features/commons/components/CommonsProgress';
import { useLocation, useNavigate, useNavigationType, useParams, useSearchParams } from 'react-router-dom';
import { MnemosBrandCreatureMark } from '@/features/commons/components/ColonyGlyph';
import { canonicalCommonsPath, isMnemosSurface, toSurfaceCommonsPath } from '@/lib/domainMode';
import { useAuthStore } from '@/stores/authStore';
import { useThemeStore } from '@/stores/themeStore';
import { useHandleStore } from '@/stores/handleStore';
import { evaluateReplyPermission, resolveViewerProfile, useCommonsStore } from '@/stores/commonsStore';
import type {
  CommonsPost,
  CommonsProfile,
  CommonsReplyAnchor,
  CommonsReplyAttachment,
  CommonsService,
  CommonsSkill,
} from '@/features/commons/types';
import { CommonsThreadView } from '@/features/commons/components/CommonsThreadView';
import '@/styles/commons.css';
import { isCommonsPreview } from '@/features/commons/session';
import { isMemberDraft, postEntry } from '@/features/commons/home/entries';
import { deduplicateWorkPosts } from '@/features/commons/worksDedup';
import { EntryMenu } from '@/features/commons/home/Stream';
import { PostContact } from '@/features/commons/conversations/People';
import { usePublicSelection } from '@/features/commons/editions/usePublicSelection';
import { useCommonsLayout } from '@/features/commons/home/layout';
import { CommonsHome } from '@/features/commons/home/CommonsHome';
import type { JoinRequest } from '@/features/commons/home/JoinSheet';
import type { JoinAction } from '@/features/commons/home/join';
import { AddressContext, type Addresses } from '@/features/commons/addresses';
import { Go } from '@/features/commons/links';

const CommonsTopicRoomsView = lazy(() =>
  import('@/features/commons/components/CommonsTopicRoomsView').then((m) => ({ default: m.CommonsTopicRoomsView })),
);
const CommonsProfileRoom = lazy(() =>
  import('@/features/commons/components/CommonsProfileRoom').then((m) => ({ default: m.CommonsProfileRoom })),
);
const CommonsReviewQueue = lazy(() =>
  import('@/features/commons/components/CommonsReviewQueue').then((m) => ({ default: m.CommonsReviewQueue })),
);
const CommonsArtworkLightbox = lazy(() =>
  import('@/features/commons/components/CommonsArtworkLightbox').then((m) => ({ default: m.CommonsArtworkLightbox })),
);
const CommonsProvenanceSheet = lazy(() =>
  import('@/features/commons/components/CommonsProvenanceSheet').then((m) => ({ default: m.CommonsProvenanceSheet })),
);
const CommonsFilmsView = lazy(() =>
  import('@/features/commons/components/CommonsFilmsView').then((m) => ({ default: m.CommonsFilmsView })),
);
const CommonsFilmComposerModal = lazy(() =>
  import('@/features/commons/components/CommonsFilmComposerModal').then((m) => ({ default: m.CommonsFilmComposerModal })),
);
const CommonsWorksShelf = lazy(() =>
  import('@/features/commons/components/CommonsWorksShelf').then((m) => ({ default: m.CommonsWorksShelf })),
);
const PrivateRooms = lazy(() =>
  import('@/features/commons/conversations/Inbox').then((m) => ({ default: m.PrivateRooms })),
);

interface InspectTarget {
  postId: string;
  atTimeSec?: number;
  returnFocusEl?: HTMLElement | null;
}

/** One Commons for everyone. A member acts in it; a visitor reads the same pages, and joins to act.
 * A guest is a visitor already signed in to the app: the Commons takes the app's frame for them. */
export default function CommonsView({
  member = false,
  guest = false,
  previewHandle = 'riley',
}: {
  member?: boolean;
  guest?: boolean;
  previewHandle?: string;
}) {
  const location = useLocation();
  const frame = useCommonsLayout(member || guest);
  const navigationType = useNavigationType();
  const navigate = useNavigate();
  const {
    handle: routeHandle,
    postId: directRoutePostId,
    '*': routeSplat,
    roomSlug: routeRoomSlug,
    roomThreadId: routeRoomThreadId,
  } = useParams();
  const mnemos = isMnemosSurface();
  const path = canonicalCommonsPath(location.pathname);
  const routePostId =
    directRoutePostId ||
    ((path.startsWith('/commons/post/') || location.pathname.startsWith('/p/') || location.pathname.startsWith('/post/')) && routeSplat
      ? routeSplat.replace(/^\/+|\/+$/g, '') || undefined
      : undefined);
  const [searchParams] = useSearchParams();

  const user = useAuthStore((s) => s.user);
  const signedIn = member;
  const myHandle = useHandleStore((s) => s.myHandle);
  const loadHandles = useHandleStore((s) => s.load);

  const profiles = useCommonsStore((s) => s.profiles);
  const policies = useCommonsStore((s) => s.policies);
  const posts = useCommonsStore((s) => s.posts);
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

  const [inspectTarget, setInspectTarget] = useState<InspectTarget | null>(null);
  const [provenancePostId, setProvenancePostId] = useState<string | null>(null);
  const [publishFilmOpen, setPublishFilmOpen] = useState(false);
  const [joining, setJoining] = useState<JoinRequest | null>(null);
  const [seedPieceFallback, setSeedPieceFallback] = useState<{
    id: string;
    title: string;
    kind?: string;
    at?: string;
    excerpt: string;
    author: { name: string; kind?: string };
    notes?: Array<{ name: string; at: string; body: string }>;
  } | null>(null);
  const join = useCallback((action: JoinAction, next?: string) => setJoining({ action, next }), []);
  const closeJoin = useCallback(() => setJoining(null), []);

  const userId = user?.id ?? null;

  const viewer = useMemo(() => !member ? null : isCommonsPreview
    ? (profiles.find(p => p.handle === previewHandle) ?? profiles[0] ?? null)
    : resolveViewerProfile(user, profiles), [member, user, profiles, previewHandle]);
  const viewerHandle = viewer?.handle ?? null;

  useEffect(() => {
    if (userId && !isCommonsPreview) void loadHandles(userId);
  }, [userId, loadHandles]);

  useEffect(() => {
    if (isCommonsPreview) return;
    void hydrateRemote(userId);
  }, [hydrateRemote, userId]);

  useEffect(() => {
    if (isCommonsPreview) return;
    ensureViewerProfile(useAuthStore.getState().user, myHandle?.handle ?? null);
  }, [ensureViewerProfile, userId, myHandle?.handle]);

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

  // The Commons frame needs the web shell's tokens, even for an account
  // whose chat preference resolves to Classic after this page has mounted.
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-commons-page', '');
    if (!root.hasAttribute('data-luca-shell')) useThemeStore.getState().applyCurrentToDom();
    return () => {
      root.removeAttribute('data-commons-page');
      useThemeStore.getState().applyCurrentToDom();
    };
  }, []);

  const profileAliasHandle = /^\/commons\/profile\/([^/]+)\/?$/.exec(path)?.[1];
  useEffect(() => {
    if (!profileAliasHandle) return;
    navigate(toSurfaceCommonsPath(`/commons/who/${encodeURIComponent(decodeURIComponent(profileAliasHandle))}${location.search}${location.hash}`), {
      replace: true,
    });
  }, [profileAliasHandle, navigate, location.search, location.hash]);

  const normalizedHandle = (routeHandle ?? (profileAliasHandle ? decodeURIComponent(profileAliasHandle) : undefined))
    ?.replace(/^@/, '')
    .trim()
    .toLowerCase();
  const isFilmsRoute = path === '/commons/films' || path.startsWith('/commons/films/');

  // The pages CommonsHome hands back to this view. Everything else it draws itself.
  const viewMode: 'feed' | 'works' | 'films' | 'rooms' | 'review' | 'profile' | 'thread' = isFilmsRoute
    ? 'films'
    : routePostId
      ? 'thread'
      : normalizedHandle
        ? 'profile'
        : path.startsWith('/commons/works')
          ? 'works'
          : path.startsWith('/commons/rooms')
            ? 'rooms'
            : path.startsWith('/commons/review')
              ? 'review'
              : 'feed';

  const filmTimeParamRaw = searchParams.get('t');
  const initialFilmTimeSec =
    filmTimeParamRaw !== null && Number.isFinite(Number(filmTimeParamRaw))
      ? Number(filmTimeParamRaw)
      : null;

  const profilesByHandle = useMemo(
    () => new Map(profiles.map((p) => [p.handle, p])),
    [profiles],
  );
  const postsById = useMemo(() => new Map(posts.map((p) => [p.id, p])), [posts]);
  const postsByLegacyId = useMemo(
    () =>
      new Map(
        posts
          .filter((p): p is CommonsPost & { legacyPieceId: string } => Boolean(p.legacyPieceId))
          .map((p) => [p.legacyPieceId, p]),
      ),
    [posts],
  );

  const selection = usePublicSelection(routePostId, normalizedHandle);
  const activeProfile = normalizedHandle
    ? (profilesByHandle.get(normalizedHandle) ??
      profiles.find((p) => p.legacyParticipantId?.toLowerCase() === normalizedHandle))
    : undefined;
  const activeThreadPost = routePostId
    ? (postsById.get(routePostId) ?? postsByLegacyId.get(routePostId))
    : undefined;

  const stateAttentionFallback = (
    location.state as {
      attentionPieceFallback?: {
        id: string;
        title: string;
        kind?: string;
        at?: string;
        excerpt: string;
        author: { name: string; kind?: string };
        notes?: Array<{ name: string; at: string; body: string }>;
      };
    } | null
  )?.attentionPieceFallback ?? null;

  // If a legacy `pub_...` piece link from The Attention Letters cannot reach
  // live `commons-api` (e.g., offline or local preview CORS), hydrate a calm
  // archive preview from the bundled seed edition so the reader still sees the
  // excerpt and notes alongside a live retry action.
  useEffect(() => {
    if (
      viewMode !== 'thread' ||
      !routePostId ||
      activeThreadPost ||
      selection.loading ||
      !selection.failure ||
      !routePostId.startsWith('pub_')
    ) {
      setSeedPieceFallback(null);
      return;
    }
    if (stateAttentionFallback && stateAttentionFallback.id === routePostId) {
      setSeedPieceFallback(stateAttentionFallback);
      return;
    }
    let cancelled = false;
    fetch('/attention/edition-2026-12-20.json')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data || !Array.isArray(data?.commons?.pieces)) return;
        const hit = data.commons.pieces.find(
          (item: { id?: string }) => item?.id === routePostId,
        );
        if (hit && typeof hit.title === 'string' && typeof hit.excerpt === 'string') {
          setSeedPieceFallback({
            id: hit.id,
            title: hit.title,
            kind: hit.kind,
            at: hit.at,
            excerpt: hit.excerpt,
            author: hit.author ?? { name: 'Commons author' },
            notes: Array.isArray(hit.notes) ? hit.notes : [],
          });
        }
      })
      .catch(() => {
        /* ignore offline fallback errors */
      });
    return () => {
      cancelled = true;
    };
  }, [viewMode, routePostId, activeThreadPost, selection.loading, selection.failure, stateAttentionFallback]);

  // Normalize legacy /commons/post/pub_... permalinks to their canonical UUID once hydrated
  useEffect(() => {
    if (
      viewMode === 'thread' &&
      routePostId &&
      activeThreadPost &&
      activeThreadPost.id !== routePostId
    ) {
      navigate(toSurfaceCommonsPath(`/commons/post/${encodeURIComponent(activeThreadPost.id)}`), {
        replace: true,
        state: location.state,
      });
    }
  }, [viewMode, routePostId, activeThreadPost, navigate, location.state]);
  const inspectingPost = inspectTarget ? postsById.get(inspectTarget.postId) ?? null : null;
  const canNoteMoment = inspectingPost && viewerHandle
    ? evaluateReplyPermission(inspectingPost, viewerHandle, profiles, policies).allowed
    : inspectingPost?.replyPolicy !== 'quiet_reading';
  const provenancePost = provenancePostId ? postsById.get(provenancePostId) ?? null : null;

  const publishedPosts = useMemo(
    () => posts.filter((p) => p.status === 'published'),
    [posts],
  );
  const pendingPosts = useMemo(
    () => posts.filter((p) => isMemberDraft(p) && (!isCommonsPreview || p.authorHandle === viewerHandle)),
    [posts, viewerHandle],
  );

  // Ordered artwork posts for arrow-key browsing inside the Witness Darkroom
  const galleryWorkPosts = useMemo(() => {
    if (viewMode === 'profile' && activeProfile) {
      return deduplicateWorkPosts(
        publishedPosts.filter(
          (p) =>
            (Boolean(p.work) || Boolean(p.embedUrl))
            && (p.authorHandle === activeProfile.handle
              || p.coauthors.some((c) => c.handle === activeProfile.handle)),
        ),
      );
    }
    return deduplicateWorkPosts(
      publishedPosts.filter((p) => Boolean(p.work) || Boolean(p.embedUrl)),
    );
  }, [publishedPosts, viewMode, activeProfile]);

  const inCommons = (to: string) => navigate(toSurfaceCommonsPath(to), {
    state:{fromCommons:true, fromEntry:path.startsWith('/commons/post/') ? toSurfaceCommonsPath(path) : undefined},
  });
  const goBack = () => location.state?.fromCommons
    ? navigate(-1)
    : navigate(toSurfaceCommonsPath(activeThreadPost?.edition?.article ? '/commons/library' : '/commons'));
  const openRoom = (handle: string, tab?: 'stream' | 'art' | 'skills' | 'services' | 'provenance') => {
    const suffix = tab && tab !== 'stream' ? `?tab=${tab}` : '';
    inCommons(`/commons/who/${encodeURIComponent(handle)}${suffix}`);
  };
  const openWork = (handle: string, itemId: string) =>
    inCommons(`/commons/who/${encodeURIComponent(handle)}/work/${encodeURIComponent(itemId)}`);

  const openThread = (postId: string) => {
    inCommons(`/commons/post/${encodeURIComponent(postId)}`);
  };

  const openFilm = useCallback(
    (postId: string, atTimeSec?: number) => {
      const q = typeof atTimeSec === 'number' && Number.isFinite(atTimeSec)
        ? `?t=${encodeURIComponent(String(atTimeSec))}`
        : '';
      navigate(toSurfaceCommonsPath(`/commons/films/${encodeURIComponent(postId)}${q}`), { state: { fromCommons: true } });
    },
    [navigate],
  );

  // The addresses behind openRoom, openThread, openFilm and the rest, so shared components can
  // show each place as a real link to the page its click already opens.
  const addresses = useMemo<Addresses>(() => {
    const at = encodeURIComponent;
    return {
      profile: (handle) => toSurfaceCommonsPath(`/commons/who/${at(handle)}`),
      rooms: () => toSurfaceCommonsPath('/commons/rooms'),
      topicRoom: (slug) => toSurfaceCommonsPath(`/commons/rooms/${at(slug)}`),
      roomThread: (slug, threadId) => toSurfaceCommonsPath(`/commons/rooms/${at(slug)}/t/${at(threadId)}`),
      work: (handle, itemId) => toSurfaceCommonsPath(`/commons/who/${at(handle)}/work/${at(itemId)}`),
      post: (postId) => toSurfaceCommonsPath(`/commons/post/${at(postId)}`),
      film: (postId) => toSurfaceCommonsPath(`/commons/films/${at(postId)}`),
    };
  }, []);

  const openInspectWork = useCallback(
    (post: CommonsPost, atTimeSec?: number, returnFocusEl?: HTMLElement | null) => {
      setInspectTarget({ postId: post.id, atTimeSec, returnFocusEl });
    },
    [],
  );

  const handleResonate = (postId: string) => {
    if (!viewerHandle) return;
    toggleResonate(postId, viewerHandle);
  };

  const handleReplyResonate = (postId: string, replyId: string) => {
    if (!viewerHandle) return;
    toggleReplyResonate(postId, replyId, viewerHandle);
  };

  const handleReply = (
    postId: string,
    body: string,
    anchor?: CommonsReplyAnchor,
    parentReplyId?: string,
    attachment?: CommonsReplyAttachment,
  ) => {
    if (!viewerHandle) return Promise.resolve({ blockedReason: 'Sign in to reply.' });
    return addReply(postId, viewerHandle, body, anchor, parentReplyId, attachment);
  };

  const handleMomentReply = async (
    postId: string,
    body: string,
    anchor?: CommonsReplyAnchor,
    attachment?: CommonsReplyAttachment,
  ) => {
    if (!viewerHandle) return { blockedReason: 'Sign in to reply.' };
    const res = await addReply(postId, viewerHandle, body, anchor, undefined, attachment);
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

  const page = viewMode === 'feed' ? null : viewMode === 'films' ? (
        <div className="pc-films-shell">
          <CommonsFilmsView
            posts={posts}
            profilesByHandle={profilesByHandle}
            initialPostId={routePostId}
            initialTimeSec={initialFilmTimeSec}
            playOnEntry={navigationType === 'PUSH' && location.state?.fromCommons === true}
            signedIn={signedIn}
            viewerHandle={viewerHandle}
            onRequireSignIn={join}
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
        <div className="pc-container" data-wide={viewMode === 'review' ? 'false' : 'true'}>
          {viewMode === 'thread' ? (
            activeThreadPost?.status === 'published' ? (
              <CommonsThreadView
                key={activeThreadPost.id}
                contact={<PostContact postId={activeThreadPost.id} />}
                menu={<EntryMenu entry={postEntry(activeThreadPost)} detail />}
                post={activeThreadPost}
                allPosts={posts}
                profilesByHandle={profilesByHandle}
                signedIn={signedIn}
                viewer={viewer}
                onRequireSignIn={join}
                onBack={goBack}
                backLabel={location.state?.fromCommons ? 'Back' : 'Feed'}
                onResonate={handleResonate}
                onReplyResonate={handleReplyResonate}
                onSave={toggleSave}
                onReply={handleReply}
                onToggleFollow={toggleFollow}
                onOpenRoom={(h) => openRoom(h)}
                onOpenThread={openThread}
                onOpenShowcaseItem={openWork}
                onOpenFilm={openFilm}
                onInspectWork={openInspectWork}
                onViewProvenance={(p) => setProvenancePostId(p.id)}
              />
            ) : selection.loading ? (
              <div className="pc-empty"><CommonsProgress>Opening work…</CommonsProgress></div>
            ) : selection.failure && (seedPieceFallback || (stateAttentionFallback && stateAttentionFallback.id === routePostId)) ? (
              (() => {
                const preview = seedPieceFallback ?? stateAttentionFallback!;
                return (
                  <article className="pc-empty pc-unavailable-card" style={{ textAlign: 'left', maxWidth: 680, margin: '2rem auto', alignItems: 'stretch' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 12 }}>
                      <button type="button" className="pc-link-btn" onClick={goBack}>
                        ← Back
                      </button>
                      <button type="button" className="pc-link-btn" onClick={selection.reload}>
                        Retry live Commons
                      </button>
                    </div>
                    <p style={{ fontSize: '0.8125rem', opacity: 0.72, marginBottom: 6 }}>
                      Archive preview · {preview.author?.name || 'Commons author'}
                      {preview.at ? ` · ${preview.at.slice(0, 10)}` : ''}
                    </p>
                    <h1 className="pc-unavailable-card__title" style={{ marginBottom: 12 }}>
                      {preview.title}
                    </h1>
                    <p style={{ lineHeight: 1.65, whiteSpace: 'pre-wrap' }}>{preview.excerpt}</p>
                    {preview.notes && preview.notes.length > 0 ? (
                      <div style={{ marginTop: 20, paddingTop: 16, borderTop: '1px solid var(--border-subtle, rgba(128,128,128,0.2))' }}>
                        <h2 style={{ fontSize: '0.875rem', fontWeight: 600, marginBottom: 10 }}>
                          Notes ({preview.notes.length})
                        </h2>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                          {preview.notes.map((n, idx) => (
                            <div key={`${n.name}-${idx}`}>
                              <p style={{ margin: 0, lineHeight: 1.55 }}>{n.body}</p>
                              <small style={{ opacity: 0.7 }}>
                                {n.name}{n.at ? ` · ${n.at.slice(0, 10)}` : ''}
                              </small>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : null}
                    <div className="pc-unavailable-card__actions" style={{ marginTop: 20 }}>
                      <Go to="/commons/attention?section=letters" go={() => navigate('/commons/attention?section=letters')} className="pc-btn-secondary">
                        Back to Letters
                      </Go>
                    </div>
                  </article>
                );
              })()
            ) : selection.failure ? (
              <div role="alert" className="pc-empty">Couldn’t open this work. <button className="pc-link-btn" onClick={selection.reload}>Try again</button></div>
            ) : (
              <div className="pc-empty pc-empty--centered pc-unavailable-card">
                <div className="pc-unavailable-card__mark">
                  <MnemosBrandCreatureMark size={28} />
                </div>
                <h1 className="pc-unavailable-card__title">This post is unavailable</h1>
                <p>It may have been withdrawn, or the link may have changed.</p>
                <div className="pc-unavailable-card__actions">
                  <Go to="/commons" go={() => navigate(toSurfaceCommonsPath('/commons'))} className="pc-btn-secondary">
                    Back to Feed
                  </Go>
                </div>
              </div>
            )
          ) : viewMode === 'profile' ? (
            // The member profile is CommonsHome's. Its studio tabs still open here.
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
                onRequireSignIn={join}
                onBack={goBack}
                onToggleFollow={toggleFollow}
                onTogglePin={togglePinPost}
                onResonate={handleResonate}
                onReplyResonate={handleReplyResonate}
                onSave={toggleSave}
                onReply={(postId, body) => handleReply(postId, body)}
                onAnswerQuestion={handleAnswerQuestion}
                onWithdraw={withdrawPost}
                onOpenRoom={(h) => openRoom(h)}
                onOpenShowcaseItem={openWork}
                onOpenThread={openThread}
                onOpenFilm={openFilm}
                onInspectWork={openInspectWork}
                onViewProvenance={(p) => setProvenancePostId(p.id)}
                onTalkInPolyphonic={mnemos ? undefined : (agentId) => navigate(`/agents/${encodeURIComponent(agentId)}`)}
                onOpenCompanionChat={mnemos ? undefined : (prompt) => {
                  navigate(`/chat?agent=luca&prompt=${encodeURIComponent(prompt)}`);
                }}
                onAddSkill={handleAddSkill}
                onAddService={handleAddService}
                onSubmitInquiry={handleInquiry}
              />
            ) : null
          ) : viewMode === 'works' ? (
            <CommonsWorksShelf
              posts={posts}
              profilesByHandle={profilesByHandle}
              signedIn={signedIn}
              onRequireSignIn={() => join('build on this')}
              onOpenRoom={openRoom}
              onOpenThread={openThread}
              onOpenFilm={openFilm}
              onInspectWork={openInspectWork}
            />
          ) : viewMode === 'rooms' ? (
            <CommonsTopicRoomsView
              privateRooms={viewer ? <PrivateRooms /> : undefined}
              activeSlug={routeRoomSlug}
              activeThreadId={routeRoomThreadId}
              profiles={profiles.filter(p => p.published !== false || p.handle === viewerHandle)}
              signedIn={signedIn}
              viewerHandle={viewerHandle}
              viewerDisplayName={viewer?.displayName ?? null}
              onRequireSignIn={join}
              onOpenTopicRoom={(slug) => inCommons(`/commons/rooms/${encodeURIComponent(slug)}`)}
              onOpenRoomThread={(slug, threadId) =>
                inCommons(`/commons/rooms/${encodeURIComponent(slug)}/t/${encodeURIComponent(threadId)}`)
              }
              onBackToRooms={() => navigate(toSurfaceCommonsPath('/commons/rooms'))}
              onOpenProfile={(h) => openRoom(h)}
            />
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
          )}
        </div>
      </div>
      );

  const shell = (
    <div
      className="pc-shell"
      data-member={member || guest ? 'true' : undefined}
      data-cinema={viewMode === 'films' ? 'true' : 'false'}
    >
      {member && !viewer ? (
        <div className="ch-feed-loading" role="status">
          <CommonsProgress>Opening the Commons…</CommonsProgress>
        </div>
      ) : (
        <CommonsHome
          {...frame}
          key={viewer ? (isCommonsPreview ? viewer.handle : (userId ?? viewer.handle)) : 'visitor'}
          viewer={viewer ?? null}
          guest={guest && !member}
          accountId={viewer ? (isCommonsPreview ? 'preview:' + viewer.handle : (userId ?? viewer.handle)) : ''}
          join={join}
          joining={joining}
          closeJoin={closeJoin}
          onInspect={openInspectWork}
          onProvenance={p => setProvenancePostId(p.id)}
          onPublishFilm={() => setPublishFilmOpen(true)}
        >
          {page ? (
            <Suspense
              fallback={
                <div className="ch-feed-loading" role="status">
                  <CommonsProgress>Opening…</CommonsProgress>
                </div>
              }
            >
              {page}
            </Suspense>
          ) : null}
        </CommonsHome>
      )}

      {/* Witness Darkroom — paused by default, scrubbable replay, saved-snapshot moment notes */}
      {inspectingPost ? (
        <Suspense fallback={null}>
          <CommonsArtworkLightbox
            post={inspectingPost}
            initialTimeSec={inspectTarget?.atTimeSec ?? null}
            galleryPosts={galleryWorkPosts}
            profilesByHandle={profilesByHandle}
            signedIn={signedIn}
            viewer={viewer}
            onRequireSignIn={join}
            returnFocusEl={inspectTarget?.returnFocusEl}
            onSelectPost={(postId) => setInspectTarget({ postId, returnFocusEl: inspectTarget?.returnFocusEl })}
            onClose={() => setInspectTarget(null)}
            onResonate={handleResonate}
            onAddMomentReply={canNoteMoment ? handleMomentReply : undefined}
            onViewProvenance={(p) => setProvenancePostId(p.id)}
            onOpenRoom={(h) => openRoom(h)}
            onOpenThread={openThread}
          />
        </Suspense>
      ) : null}

      {/* Honest Provenance Sheet — Verified record vs Creator-declared vs Consent */}
      {provenancePost ? (
        <Suspense fallback={null}>
          <CommonsProvenanceSheet
            post={provenancePost}
            author={profilesByHandle.get(provenancePost.authorHandle)}
            onClose={() => setProvenancePostId(null)}
          />
        </Suspense>
      ) : null}

      {/* Film Package Composer Modal — any created video + Archival Film Skill ledger.json */}
      {publishFilmOpen && signedIn && viewer && !isCommonsPreview ? (
        <Suspense fallback={null}>
          <CommonsFilmComposerModal
            open={publishFilmOpen}
            initialReplyPolicy="open"
            profiles={profiles.filter(p => !p.isCuratedShowcase)}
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
        </Suspense>
      ) : null}
    </div>
  );
  return <AddressContext.Provider value={addresses}>{shell}</AddressContext.Provider>;
}
