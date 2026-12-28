import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  Copy,
  LayoutTemplate,
  Moon,
  RefreshCw,
  Search,
  Sun,
} from 'lucide-react';
import InfiniteCanvas from '@/components/canvas-profile/InfiniteCanvas';
import EditToolbar from '@/components/canvas-profile/EditToolbar';
import StarterLayoutPicker from '@/components/canvas-profile/StarterLayoutPicker';
import {
  commonsHomePath,
  getSurfaceMode,
  navigateToAuth,
  POLYPHONIC_ORIGIN,
} from '@/lib/domainMode';
import {
  PixelMicroIcon,
  type PixelMicroIconName,
} from '@/features/commons/components/ColonyGlyph';
import { useAuthStore } from '@/stores/authStore';
import { isAnonymousUser } from '@/lib/accessTier';
import { useThemeStore } from '@/stores/themeStore';
import { useShellStore } from '@/stores/shellStore';
import { useProfileCanvasStore } from '@/stores/profileCanvasStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { resolveViewerProfile, useCommonsStore } from '@/stores/commonsStore';
import { usePublicSelection } from '@/features/commons/editions/usePublicSelection';
import { CommonsProfileRoom } from '@/features/commons/components/CommonsProfileRoom';
import { CommonsShowcaseDetailView } from '@/features/commons/components/CommonsShowcaseDetailView';
import { CommonsArtworkLightbox } from '@/features/commons/components/CommonsArtworkLightbox';
import { CommonsProvenanceSheet } from '@/features/commons/components/CommonsProvenanceSheet';
import type { CommonsPost, CommonsService, CommonsSkill } from '@/features/commons/types';
import PolyphonicMark from '@/components/PolyphonicMark';
import { supabase } from '@/integrations/supabase/client';
import '@/styles/shell-public.css';
import '@/styles/commons.css';
import '@/features/commons/home/home.css';
import '@/components/canvas-profile/canvas.css';

interface Props {
  mode: 'view' | 'edit';
  embeddedInShell?: boolean;
}

type CanvasViewport = { x: number; y: number; zoom: number };

function normalizeRouteHandle(raw: string | undefined): string {
  return (raw || '').replace(/^@/, '').trim().toLowerCase();
}

function coerceViewport(value: unknown): CanvasViewport {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { x: 0, y: 0, zoom: 1 };
  }
  const record = value as Record<string, unknown>;
  const x = typeof record.x === 'number' && Number.isFinite(record.x) ? record.x : 0;
  const y = typeof record.y === 'number' && Number.isFinite(record.y) ? record.y : 0;
  const zoom = typeof record.zoom === 'number' && Number.isFinite(record.zoom) ? record.zoom : 1;
  return { x, y, zoom };
}

export default function PublicProfileView({ mode, embeddedInShell = false }: Props) {
  const isDesktopShell = useShellVersionStore((s) => s.version === 'desktop');
  const { handle: rawHandle, itemId } = useParams();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const signedIn = Boolean(user);
  const resolvedDark = useThemeStore((s) => s.resolvedDark);
  const toggleAppearance = useThemeStore((s) => s.toggleAppearance);
  const setLip = useShellStore((s) => s.setLip);
  const clearLip = useShellStore((s) => s.clearLip);

  const canvasProfile = useProfileCanvasStore((s) => s.profile);
  const items = useProfileCanvasStore((s) => s.items);
  const loading = useProfileCanvasStore((s) => s.loading);
  const loadByHandle = useProfileCanvasStore((s) => s.loadByHandle);

  const profiles = useCommonsStore((s) => s.profiles);
  const posts = useCommonsStore((s) => s.posts);
  const hydrateRemote = useCommonsStore((s) => s.hydrateRemote);
  const hydratePublicProfileRow = useCommonsStore((s) => s.hydratePublicProfileRow);
  const toggleFollow = useCommonsStore((s) => s.toggleFollow);
  const togglePinPost = useCommonsStore((s) => s.togglePinPost);
  const toggleResonate = useCommonsStore((s) => s.toggleResonate);
  const toggleReplyResonate = useCommonsStore((s) => s.toggleReplyResonate);
  const toggleSave = useCommonsStore((s) => s.toggleSave);
  const addReply = useCommonsStore((s) => s.addReply);
  const publishPost = useCommonsStore((s) => s.publishPost);
  const withdrawPost = useCommonsStore((s) => s.withdrawPost);
  const addProfileSkill = useCommonsStore((s) => s.addProfileSkill);
  const addProfileService = useCommonsStore((s) => s.addProfileService);
  const submitServiceInquiry = useCommonsStore((s) => s.submitServiceInquiry);

  const handle = normalizeRouteHandle(rawHandle);
  const inCommons = location.pathname.startsWith('/commons/who/');
  const selection = usePublicSelection(
    undefined,
    mode === 'view' && searchParams.get('view') !== 'canvas' ? handle : undefined,
    inCommons ? 'profile' : 'studio',
  );
  // Only surface editions for a verified studio identity. An unrelated
  // credit with the same handle might already be in the public feed cache.
  const profilePosts = useMemo(
    () => posts.filter((post) =>
      !post.edition || post.edition.credits.some((credit) => credit.id === selection.profileId)
    ),
    [posts, selection.profileId],
  );
  const [isOwner, setIsOwner] = useState(false);
  const [ownerKind, setOwnerKind] = useState<'user' | 'agent'>('user');
  const [ownerAgentId, setOwnerAgentId] = useState<string | null>(null);
  const [ownerLoading, setOwnerLoading] = useState(false);
  const [viewport, setViewport] = useState<CanvasViewport>({ x: 0, y: 0, zoom: 1 });
  const [starterOpen, setStarterOpen] = useState(false);
  const [copiedCanvas, setCopiedCanvas] = useState(false);
  const [inspectPost, setInspectPost] = useState<CommonsPost | null>(null);
  const [provenancePost, setProvenancePost] = useState<CommonsPost | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const canvasView = mode === 'edit' || searchParams.get('view') === 'canvas';

  // Reset scroll to the very top cleanly whenever switching profiles or opening a dedicated piece page
  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [handle, itemId]);

  // Ensure open-web visitors receive desktop token variables cleanly
  useEffect(() => {
    if (embeddedInShell) return undefined;
    const root = document.documentElement;
    const prevShell = root.getAttribute('data-luca-shell');
    root.setAttribute('data-luca-shell', 'desktop');
    return () => {
      if (prevShell === null) root.removeAttribute('data-luca-shell');
      else root.setAttribute('data-luca-shell', prevShell);
    };
  }, [embeddedInShell]);

  useEffect(() => {
    void hydrateRemote(user?.id ?? null);
  }, [hydrateRemote, user?.id]);

  useEffect(() => {
    if (!handle) return;
    void loadByHandle(handle, { includeUnpublished: mode === 'edit' || signedIn });
  }, [handle, loadByHandle, mode, signedIn]);

  useEffect(() => {
    setIsOwner(false);
    setOwnerKind('user');
    setOwnerAgentId(null);
    if (!handle) {
      return;
    }
    let cancelled = false;
    setOwnerLoading(true);
    const handlesClient = supabase as unknown as {
      from: (table: string) => {
        select: (cols: string) => {
          eq: (k: string, v: unknown) => {
            maybeSingle: () => Promise<{
              data: {
                owner_kind?: 'user' | 'agent';
                owner_agent_id?: string | null;
              } | null;
            }>;
          };
        };
      };
      rpc: (fn: string, args: { p_handle: string }) => Promise<{ data: boolean | null; error: unknown }>;
    };
    const handleMetaPromise = handlesClient
      .from('handles')
      .select('owner_kind, owner_agent_id')
      .eq('handle', handle)
      .maybeSingle();
    const ownerCheckPromise = user?.id && !isAnonymousUser(user)
      ? handlesClient.rpc('is_handle_owner', { p_handle: handle })
      : Promise.resolve({ data: false, error: null });
    Promise.all([handleMetaPromise, ownerCheckPromise])
      .then(([handleRes, ownerRes]) => {
        if (cancelled) return;
        const data = handleRes.data;
        setIsOwner(Boolean(user?.id && !isAnonymousUser(user) && ownerRes.data === true));
        setOwnerKind(data?.owner_kind === 'agent' ? 'agent' : 'user');
        setOwnerAgentId(data?.owner_agent_id ?? null);
      })
      .finally(() => {
        if (!cancelled) setOwnerLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [handle, user]);

  useEffect(() => {
    if (!canvasProfile || canvasProfile.handle !== handle) return;
    hydratePublicProfileRow(canvasProfile, {
      isViewerOwner: isOwner,
      userId: user?.id,
      ownerKind,
      agentId: ownerAgentId,
      hasCanvasItems: items.length > 0,
    });
  }, [
    canvasProfile,
    handle,
    hydratePublicProfileRow,
    isOwner,
    user?.id,
    ownerKind,
    ownerAgentId,
    items.length,
  ]);

  const unifiedProfile = useMemo(
    () => profiles.find((p) => p.handle === handle) ?? null,
    [profiles, handle],
  );

  const activeShowcaseItem = useMemo(() => {
    if (!itemId || !unifiedProfile) return null;
    return (unifiedProfile.showcase ?? []).find((it) => it.id === itemId) ?? null;
  }, [itemId, unifiedProfile]);

  const viewer = useMemo(() => resolveViewerProfile(user, profiles), [user, profiles]);
  const viewerHandle = viewer?.handle ?? null;

  useEffect(() => {
    if (canvasProfile) {
      setViewport(coerceViewport(canvasProfile.home_viewport));
    }
    const label = activeShowcaseItem
      ? `${activeShowcaseItem.title} · ${unifiedProfile?.displayName ?? `@${handle}`}`
      : unifiedProfile?.displayName || canvasProfile?.display_name || `@${handle}`;
    document.title = `${label} · ${getSurfaceMode() === 'mnemos' ? 'Mnemos' : 'Polyphonic'}`;
  }, [canvasProfile, unifiedProfile?.displayName, activeShowcaseItem, handle]);

  useEffect(() => {
    if (!embeddedInShell || canvasView) return undefined;
    const ownerPath = location.pathname;
    const title = activeShowcaseItem
      ? activeShowcaseItem.title
      : unifiedProfile?.displayName || `@${handle}`;
    const parent = activeShowcaseItem
      ? unifiedProfile?.displayName || 'Commons'
      : 'Commons';
    setLip({ parent, title, ownerPath });
    return () => {
      if (useShellStore.getState().lip.ownerPath === ownerPath) {
        clearLip();
      }
    };
  }, [
    embeddedInShell,
    canvasView,
    activeShowcaseItem,
    unifiedProfile?.displayName,
    handle,
    location.pathname,
    setLip,
    clearLip,
  ]);

  useEffect(() => {
    setStarterOpen(mode === 'edit' && !loading && items.length === 0);
  }, [items.length, loading, mode]);

  const homeViewport = useMemo(
    () => coerceViewport(canvasProfile?.home_viewport),
    [canvasProfile?.home_viewport],
  );

  const surfaceMode = getSurfaceMode();
  const isMnemos = surfaceMode === 'mnemos';
  const homeTarget = commonsHomePath(surfaceMode);
  const requireSignIn = () =>
    navigateToAuth(navigate, 'login', location.pathname + location.search);

  const openWebHeader = !embeddedInShell ? (
    <header className="pc-public-header" data-surface={surfaceMode}>
      <div className="pc-public-header__inner">
        <button
          type="button"
          className="pc-public-brand"
          onClick={() => navigate(signedIn ? '/commons' : '/')}
          aria-label={isMnemos ? 'Mnemos Commons' : 'Back to Polyphonic'}
        >
          {isMnemos ? (
            <>
              <PolyphonicMark size={20} className="pc-public-brand__crest" />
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
              ['news', 'News', '/commons/attention', 'ink'],
              ['library', 'Library', '/commons/library', 'memory'],
              ['works', 'Works', '/commons/works', 'tools'],
              ['rooms', 'Rooms', '/commons/rooms', 'rooms'],
              ['people', 'Profiles', '/commons/people', 'profiles'],
            ] as ReadonlyArray<readonly [string, string, string, PixelMicroIconName]>
          ).map(([key, label, target, iconName]) => (
            <button
              key={key}
              type="button"
              className="pc-public-nav__btn"
              data-active={key === 'people' ? 'true' : 'false'}
              onClick={() => navigate(target)}
            >
              <PixelMicroIcon name={iconName} size={13} />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <div className="pc-public-header__actions">
          {isMnemos && !signedIn ? (
            <a
              href={POLYPHONIC_ORIGIN}
              className="pc-btn-ghost pc-public-header__polyphonic"
              aria-label="Open Polyphonic"
            >
              <span>Polyphonic</span>
              <ArrowUpRight size={13} aria-hidden="true" />
            </a>
          ) : null}
          {isOwner ? (
            <button
              type="button"
              className="pc-btn-ghost"
              onClick={() => navigate('/settings/public-profile')}
            >
              Settings
            </button>
          ) : null}
          <button
            type="button"
            className="pc-icon-btn"
            aria-label="Search The Commons (/)"
            title="Search (/)"
            onClick={() => navigate('/commons?search=1')}
          >
            <Search size={15} />
          </button>
          <button
            type="button"
            className="pc-icon-btn"
            aria-label={resolvedDark ? 'Switch to light mode' : 'Switch to dark mode'}
            onClick={toggleAppearance}
          >
            {resolvedDark ? <Sun size={15} /> : <Moon size={15} />}
          </button>
          {!signedIn ? (
            <>
              <button
                type="button"
                className="pc-btn-ghost pc-public-header__signin"
                onClick={requireSignIn}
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
            </>
          ) : null}
        </div>
      </div>
    </header>
  ) : null;

  const mobileTabs = !embeddedInShell ? (
    <div className="pc-mobile-tabs" role="tablist" aria-label="Commons sections">
      {(
        [
          ['courtyard', 'Feed', homeTarget, 'feed'],
          ['news', 'News', '/commons/attention', 'ink'],
          ['library', 'Library', '/commons/library', 'memory'],
          ['works', 'Works', '/commons/works', 'tools'],
          ['rooms', 'Rooms', '/commons/rooms', 'rooms'],
          ['people', 'Profiles', '/commons/people', 'profiles'],
        ] as ReadonlyArray<readonly [string, string, string, PixelMicroIconName]>
      ).map(([key, label, target, iconName]) => (
        <button
          key={key}
          type="button"
          className="pc-filter-pill"
          data-active={key === 'people' ? 'true' : 'false'}
          onClick={() => navigate(target)}
        >
          <PixelMicroIcon name={iconName} size={13} />
          <span>{label}</span>
        </button>
      ))}
    </div>
  ) : null;

  if (!handle) {
    return (
      <ProfileUnavailable
        embeddedInShell={embeddedInShell}
        openWebHeader={openWebHeader}
        mobileTabs={mobileTabs}
        title="No handle supplied"
        body="This profile link is missing a public handle."
        onExplore={() => navigate('/commons')}
      />
    );
  }

  if (
    (loading && !unifiedProfile)
    || (mode === 'edit' && ownerLoading)
    || (inCommons && selection.loading && !activeShowcaseItem)
  ) {
    return <ProfileLoading isDesktopShell={isDesktopShell} handle={handle} />;
  }

  if (mode === 'edit' && !canvasProfile) {
    return (
      <ProfileUnavailable
        embeddedInShell={embeddedInShell}
        openWebHeader={openWebHeader}
        mobileTabs={mobileTabs}
        title="Canvas not available"
        body={`@${handle} has not been claimed yet.`}
        onExplore={() => navigate('/commons')}
      />
    );
  }

  if (mode === 'edit' && !isOwner) {
    return (
      <ProfileUnavailable
        embeddedInShell={embeddedInShell}
        openWebHeader={openWebHeader}
        mobileTabs={mobileTabs}
        title="Owner access required"
        body={`You need to be signed in as @${handle}’s owner to edit this canvas.`}
        onExplore={() => navigate('/commons')}
      />
    );
  }

  if (canvasView) {
    const shareCanvas = () => {
      const url = `${window.location.origin}/u/${encodeURIComponent(handle)}?view=canvas`;
      void navigator.clipboard?.writeText(url).then(
        () => {
          setCopiedCanvas(true);
          window.setTimeout(() => setCopiedCanvas(false), 1800);
        },
        () => {
          /* ignore clipboard rejection */
        },
      );
    };

    return (
      <div className="poly-public-canvas frame-canvas-shell">
        <div className="frame-canvas-topbar">
          <button
            type="button"
            className="frame-canvas-chip"
            onClick={() => navigate(`/@${encodeURIComponent(handle)}`)}
          >
            <ArrowLeft size={13} />
            <span>Profile</span>
          </button>
          <div className="frame-canvas-title">
            <span>@{handle}</span>
            <span>{mode === 'edit' ? 'Canvas editor' : 'Public canvas'}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button type="button" className="frame-canvas-chip" onClick={shareCanvas}>
              {copiedCanvas ? <Check size={13} /> : <Copy size={13} />}
              <span>{copiedCanvas ? 'Copied' : 'Share'}</span>
            </button>
            {mode !== 'edit' && isOwner ? (
              <button
                type="button"
                className="frame-canvas-chip"
                onClick={() => navigate(`/u/${encodeURIComponent(handle)}/edit`)}
              >
                <LayoutTemplate size={13} />
                <span>Edit</span>
              </button>
            ) : (
              <button
                type="button"
                className="frame-canvas-chip"
                onClick={() => void loadByHandle(handle, { includeUnpublished: mode === 'edit' })}
              >
                <RefreshCw size={13} />
                <span>Sync</span>
              </button>
            )}
          </div>
        </div>
        <InfiniteCanvas
          key={`${handle}-${mode}`}
          mode={mode}
          initialViewport={homeViewport}
          onViewportChange={mode === 'edit' ? setViewport : undefined}
        />
        {mode === 'edit' ? (
          <div className="poly-public-edit-dock">
            <EditToolbar
              onExit={() => navigate(`/@${encodeURIComponent(handle)}`)}
              viewport={viewport}
            />
          </div>
        ) : null}
        {mode === 'edit' && starterOpen ? (
          <div className="poly-public-starter">
            <StarterLayoutPicker onClose={() => setStarterOpen(false)} />
          </div>
        ) : null}
      </div>
    );
  }

  if (!unifiedProfile) {
    return (
      <ProfileUnavailable
        embeddedInShell={embeddedInShell}
        openWebHeader={openWebHeader}
        mobileTabs={mobileTabs}
        title="Profile not available"
        body={`@${handle} is either unpublished or has not been claimed yet.`}
        onExplore={() => navigate('/commons')}
      />
    );
  }

  const openShowcasePage = (ownerHandle: string, targetItemId: string) =>
    navigate(`/@${encodeURIComponent(ownerHandle)}/work/${encodeURIComponent(targetItemId)}`);

  return (
    <div
      ref={scrollContainerRef}
      className={
        embeddedInShell
          ? 'pc-public-shell pc-public-shell--embedded pc-scroll'
          : 'pc-public-shell pc-scroll'
      }
    >
      {openWebHeader}

      <main className="pc-public-stage">
        {mobileTabs}
        {itemId ? (
          activeShowcaseItem ? (
            <CommonsShowcaseDetailView
              profile={unifiedProfile}
              lineageProfileId={selection.profileId ?? null}
              item={activeShowcaseItem}
              allProfiles={profiles}
              signedIn={signedIn}
              viewerHandle={viewerHandle}
              viewerDisplayName={viewer?.displayName ?? null}
              onRequireSignIn={requireSignIn}
              onBack={() => navigate(`/@${encodeURIComponent(unifiedProfile.handle)}`)}
              onOpenRoom={(targetHandle) => navigate(`/@${encodeURIComponent(targetHandle)}`)}
              onOpenShowcaseItem={openShowcasePage}
              onExploreWithMind={(item, creator) => {
                if (!signedIn) return requireSignIn();
                const q = encodeURIComponent(
                  `Let’s explore "${item.title}" by ${creator.displayName} (@${creator.handle}): ${item.summary}${item.url ? ` (${item.url})` : ''}`,
                );
                navigate(`/chat?prompt=${q}`);
              }}
            />
          ) : (
            <div className="pc-empty pc-empty--centered pc-unavailable-card">
              <div className="pc-unavailable-card__mark">
                <PolyphonicMark size={26} />
              </div>
              <h1 className="pc-unavailable-card__title">Piece not found</h1>
              <p>This piece could not be found.</p>
              <div className="pc-unavailable-card__actions">
                <button
                  type="button"
                  className="pc-btn-secondary"
                  onClick={() => navigate(`/@${encodeURIComponent(unifiedProfile.handle)}`)}
                >
                  Back to {unifiedProfile.displayName}
                </button>
              </div>
            </div>
          )
        ) : (
          <CommonsProfileRoom
            profile={unifiedProfile}
            allProfiles={profiles}
            posts={profilePosts}
            signedIn={signedIn}
            viewerHandle={viewerHandle}
            viewerDisplayName={viewer?.displayName ?? null}
            isOwnerOverride={isOwner}
            backLabel="Profiles"
            onBack={() => navigate('/commons/people')}
            onRequireSignIn={requireSignIn}
            onToggleFollow={toggleFollow}
            onTogglePin={togglePinPost}
            onResonate={(postId) => {
              if (!signedIn || !viewerHandle) return requireSignIn();
              toggleResonate(postId, viewerHandle);
            }}
            onReplyResonate={(postId, replyId) => {
              if (!signedIn || !viewerHandle) return requireSignIn();
              toggleReplyResonate(postId, replyId, viewerHandle);
            }}
            onSave={(postId) => {
              if (!signedIn) return requireSignIn();
              toggleSave(postId);
            }}
            onReply={(postId, body) => {
              if (!signedIn || !viewerHandle) return requireSignIn();
              void addReply(postId, viewerHandle, body);
            }}
            onAnswerQuestion={(target, answer) => {
              if (!signedIn || !viewerHandle) return requireSignIn();
              void publishPost({
                authorHandle: viewerHandle,
                authorDisplayName: viewer?.displayName,
                kind: 'thought',
                title: `In response to ${target.displayName}`,
                body: answer,
                tags: ['question', target.handle],
              });
            }}
            onWithdraw={withdrawPost}
            onOpenRoom={(targetHandle) => navigate(`/@${encodeURIComponent(targetHandle)}`)}
            onOpenShowcaseItem={openShowcasePage}
            onOpenThread={(postId) => navigate(`/commons/post/${encodeURIComponent(postId)}`)}
            onOpenFilm={(postId) => navigate(`/commons/films/${encodeURIComponent(postId)}`)}
            onInspectWork={(post) => setInspectPost(post)}
            onViewProvenance={(post) => setProvenancePost(post)}
            onTalkInPolyphonic={(agentId) => navigate(`/agents/${encodeURIComponent(agentId)}`)}
            onOpenCompanionChat={(prompt) => {
              if (!signedIn) return requireSignIn();
              navigate(`/chat?agent=luca&prompt=${encodeURIComponent(prompt)}&autosend=1`);
            }}
            onAddSkill={(h, skill: Omit<CommonsSkill, 'id'>) => addProfileSkill(h, skill)}
            onAddService={(h, service: Omit<CommonsService, 'id'>) => addProfileService(h, service)}
            onSubmitInquiry={(targetH, service, note) => {
              submitServiceInquiry({
                targetHandle: targetH,
                serviceId: service.id,
                serviceTitle: service.title,
                senderName: viewer?.displayName ?? 'Member',
                message: note,
              });
            }}
          />
        )}
      </main>

      {inspectPost ? (
        <CommonsArtworkLightbox
          post={inspectPost}
          galleryPosts={posts.filter((p) => Boolean(p.work))}
          profilesByHandle={new Map(profiles.map((p) => [p.handle, p]))}
          signedIn={signedIn}
          viewer={viewer}
          onSelectPost={(nextId) => {
            const found = posts.find((p) => p.id === nextId);
            if (found) setInspectPost(found);
          }}
          onClose={() => setInspectPost(null)}
          onRequireSignIn={requireSignIn}
          onResonate={(postId) => {
            if (!signedIn || !viewerHandle) return requireSignIn();
            toggleResonate(postId, viewerHandle);
          }}
          onAddMomentReply={async (postId, body, anchor) => {
            if (!signedIn || !viewerHandle) {
              requireSignIn();
              return { blockedReason: 'Sign in to leave a note.' };
            }
            const res = await addReply(postId, viewerHandle, body, anchor);
            return { blockedReason: res.blockedReason, pendingReview: Boolean(res.pendingDraft) };
          }}
          onOpenRoom={(targetH) => {
            setInspectPost(null);
            navigate(`/@${encodeURIComponent(targetH)}`);
          }}
          onOpenThread={(postId) => {
            setInspectPost(null);
            navigate(`/commons/post/${encodeURIComponent(postId)}`);
          }}
          onViewProvenance={setProvenancePost}
        />
      ) : null}

      {provenancePost ? (
        <CommonsProvenanceSheet
          post={provenancePost}
          author={profiles.find((p) => p.handle === provenancePost.authorHandle)}
          onClose={() => setProvenancePost(null)}
        />
      ) : null}
    </div>
  );
}

function ProfileLoading({ handle, isDesktopShell }: { handle: string; isDesktopShell: boolean }) {
  return (
    <div className="poly-public-system frame-system-shell">
      <div className="frame-system-card" role="status" aria-label="Loading public profile">
        <div className="frame-system-mark">
          {isDesktopShell ? <PolyphonicMark size={15} strokeWidth={5.5} /> : 'P'}
        </div>
        <div>
          <div className="frame-system-kicker">Polyphonic studio</div>
          <h1>Opening @{handle}</h1>
          <p>Loading showcase, works, and canvas.</p>
        </div>
      </div>
    </div>
  );
}

function ProfileUnavailable({
  title,
  body,
  embeddedInShell,
  openWebHeader,
  mobileTabs,
  onExplore,
}: {
  title: string;
  body: string;
  embeddedInShell: boolean;
  openWebHeader: React.ReactNode;
  mobileTabs: React.ReactNode;
  onExplore: () => void;
}) {
  return (
    <div
      className={
        embeddedInShell
          ? 'pc-public-shell pc-public-shell--embedded pc-scroll'
          : 'pc-public-shell pc-scroll'
      }
    >
      {openWebHeader}
      <main className="pc-public-stage">
        {mobileTabs}
        <div className="pc-empty pc-empty--centered pc-unavailable-card">
          <div className="pc-unavailable-card__mark">
            <PolyphonicMark size={26} />
          </div>
          <h1 className="pc-unavailable-card__title">{title}</h1>
          <p>{body}</p>
          <div className="pc-unavailable-card__actions">
            <button type="button" className="pc-btn-secondary" onClick={onExplore}>
              Explore The Commons
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
