import { lazy, Suspense, useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useParams } from 'react-router-dom';
import { useAuthStore } from '@/stores/authStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import type { DesktopShellFrameProps } from './components/shell/DesktopShellFrame';
import { isAnonymousUser } from './lib/accessTier';
import { isCommonsHost, isMnemosSurface } from './lib/domainMode';
import { parseLegacyReadRoute } from './lib/legacyCommonsLinks';
import { readLandingChatTransitionFlag } from './lib/guestChat';
import { commonsAccount, isCommonsPreview } from './features/commons/session';
import { isOldCommonsAddress } from './features/commons/home/layout';
import { BusyMark, LOADING_REVEAL_DELAY_MS } from './components/shell/LoadingLanguage';
import { FEATURE_ROUTES } from './features/registry/routes';

// Lazy shell, providers, and overlays keep signed-in stores, Radix primitives,
// Sonner, and React Query completely out of the initial entry bundle on `/` and `/commons`.
const LazyAppShellInner = lazy(() =>
  import('./components/shell/AppShell').then((m) => ({ default: m.AppShellInner })),
);
const LazyDrawerRouterInner = lazy(() =>
  import('./components/shell/AppShell').then((m) => ({ default: m.DrawerRouterInner })),
);
const LazyAppFirstRunGate = lazy(() =>
  import('./components/shell/AppFirstRunGate').then((m) => ({ default: m.AppFirstRunGate })),
);
const LazyAppQueryProvider = lazy(() =>
  import('./components/shell/AppProviders').then((m) => ({ default: m.AppQueryProvider })),
);
const LazyAppTooltipProvider = lazy(() =>
  import('./components/shell/AppProviders').then((m) => ({ default: m.AppTooltipProvider })),
);
const LazyAppToasters = lazy(() =>
  import('./components/shell/AppProviders').then((m) => ({ default: m.AppToasters })),
);
const LucaGuideOverlay = lazy(() => import('./components/guide/LucaGuideOverlay'));
const ContinuityTraceDrawer = lazy(() => import('./components/drawers/ContinuityTraceDrawer'));
const LazySplitChatWrapper = lazy(() =>
  Promise.all([
    import('./components/chat/SplitChatWrapper'),
    import('./styles/shell-chat.css'),
    import('./styles/shell-media.css'),
  ]).then(([m]) => ({ default: m.SplitChatWrapper })),
);

const LandingPage = lazy(() => import('./pages/LandingPage'));
const LoginPage = lazy(() => import('./pages/LoginPage'));
const SignupPage = lazy(() => import('./pages/SignupPage'));
const ResetPasswordPage = lazy(() => import('./pages/ResetPasswordPage'));
const OpenRouterCallback = lazy(() => import('./pages/OpenRouterCallback'));
const PrivacyPage = lazy(() => import('./pages/PrivacyPage'));
const TermsPage = lazy(() => import('./pages/TermsPage'));
const TrustPage = lazy(() => import('./pages/TrustPage'));
const LivingInkShowcasePage = lazy(() =>
  Promise.all([
    import('./pages/LivingInkShowcasePage'),
    import('./styles/shell-chat.css'),
  ]).then(([m]) => m),
);
const ConnectPage = lazy(() => import('./pages/ConnectPage'));
const LegacyClaimPage = lazy(() => import('./pages/LegacyClaimPage'));
const OAuthConsentPage = lazy(() => import('./pages/OAuthConsentPage'));
const LinkedAccountReturn = lazy(() => import('./pages/LinkedAccountReturn'));
const LinkIMessagePage = lazy(() => import('./pages/LinkIMessagePage'));
const IMessageHubPage = lazy(() =>
  Promise.all([
    import('./pages/IMessageHubPage'),
    import('./styles/shell-media.css'),
  ]).then(([m]) => m),
);
const BillingCheckoutPage = lazy(() => import('./pages/BillingCheckoutPage'));
const BillingReturnPage = lazy(() => import('./pages/BillingReturnPage'));
const AccountCreditChatPage = lazy(() =>
  Promise.all([
    import('./pages/AccountCreditChatPage'),
    import('./styles/shell-chat.css'),
    import('./styles/shell-media.css'),
  ]).then(([m]) => m),
);
const CreditsPage = lazy(() => import('./pages/CreditsPage'));
const ChatView = lazy(() =>
  Promise.all([
    import('./pages/ChatView'),
    import('./styles/shell-chat.css'),
    import('./styles/shell-media.css'),
  ]).then(([m]) => m),
);
const MemoryView = lazy(() =>
  Promise.all([
    import('./pages/MemoryView'),
    import('./styles/shell-chat.css'),
    import('./styles/shell-media.css'),
  ]).then(([m]) => m),
);
const ResearchView = lazy(() =>
  Promise.all([
    import('./pages/ResearchView'),
    import('./styles/shell-media.css'),
  ]).then(([m]) => m),
);
const MindView = lazy(() =>
  Promise.all([
    import('./pages/MindView'),
    import('./styles/shell-chat.css'),
    import('./styles/shell-media.css'),
  ]).then(([m]) => m),
);
const JournalView = lazy(() =>
  Promise.all([
    import('./pages/JournalView'),
    import('./styles/shell-media.css'),
  ]).then(([m]) => m),
);
const ImportView = lazy(() => import('./pages/ImportView'));
const ProjectsView = lazy(() => import("./pages/ProjectsView"));
const ProfileView = lazy(() =>
  Promise.all([
    import('./pages/ProfileView'),
    import('./styles/shell-chat.css'),
  ]).then(([m]) => m),
);
const ProfileIdentityView = lazy(() => import('./pages/ProfileIdentityView'));
const ProfileSkillsView = lazy(() => import('./pages/ProfileSkillsView'));
const ProfileRevisionsView = lazy(() => import('./pages/ProfileRevisionsView'));
const ProfileScheduleView = lazy(() => import('./pages/ProfileScheduleView'));
const GroupsView = lazy(() =>
  Promise.all([
    import('./pages/GroupsView'),
    import('./styles/shell-chat.css'),
    import('./styles/shell-media.css'),
  ]).then(([m]) => m),
);
const CheckpointsView = lazy(() => import('./pages/CheckpointsView'));
const WorkspaceView = lazy(() => import('./pages/WorkspaceView'));
const Onboarding = lazy(() => import('./pages/Onboarding'));
const MobilePreview = lazy(() => import('./pages/MobilePreview'));
const MobileLivePreview = lazy(() => import('./pages/MobileLivePreview'));
const StyleGallery = lazy(() => import('./pages/StyleGallery'));
const ComposerGallery = lazy(() => import('./pages/ComposerGallery'));
/* DEV-only composer state harness. The guard is on the `lazy()` itself, not
   only on the route: `import.meta.env.DEV` is statically replaced with
   `false` in a production build, so the dynamic import is folded away and
   no harness chunk is emitted at all. */
const ComposerHarness = import.meta.env.DEV
  ? lazy(() => import('./dev/ComposerHarness'))
  : null;
/* DEV-only mobile drawer + app bar harness. Same guard, same reason: the
   drawer's conversation list needs ~70 seeded threads to be looked at. */
const MobileNavHarness = import.meta.env.DEV
  ? lazy(() => import('./dev/MobileNavHarness'))
  : null;
/* DEV-only connector harness: the consent page and Connected apps, fed
   fixture props, since both need a live sign-in to render for real. */
const ConnectorHarness = import.meta.env.DEV
  ? lazy(() => import('./dev/ConnectorHarness'))
  : null;
const ShellPreviewHarness = import.meta.env.DEV
  ? lazy(() => import('./dev/ShellPreviewHarness'))
  : null;
// Local-only dev harness: resolved by glob so the app still type-checks and
// builds when the file is not in the repository.
const launchFilmModules = import.meta.glob<{ default: ComponentType }>('./dev/launchFilm/LaunchFilmHarness.tsx');
const launchFilmLoader = launchFilmModules['./dev/launchFilm/LaunchFilmHarness.tsx'];
const LaunchFilmHarness = import.meta.env.DEV && launchFilmLoader
  ? lazy(launchFilmLoader)
  : null;
const PublicProfileView = lazy(() => import('./pages/PublicProfileView'));
const InvitationEntry = lazy(() => import('./features/commons/conversations/InvitationEntry'));
const CommonsView = lazy(() => import('./pages/CommonsView'));
const CommonsPreview = import.meta.env.DEV ? lazy(() => import('./dev/commons/CommonsPreview')) : null;
const AgentsList = lazy(() => import('./pages/settings/AgentsList'));
const AgentDetail = lazy(() => import('./pages/settings/AgentDetail'));
const AgentsRosterView = lazy(() =>
  Promise.all([
    import('./pages/AgentsRosterView'),
    import('./styles/shell-chat.css'),
  ]).then(([m]) => m),
);
const AgentRoomView = lazy(() =>
  Promise.all([
    import('./pages/AgentRoomView'),
    import('./styles/shell-chat.css'),
    import('./styles/shell-media.css'),
  ]).then(([m]) => m),
);
const GeneralSettings = lazy(() => import('./pages/settings/GeneralSettings'));
const ModelsSettings = lazy(() => import('./pages/settings/ModelsSettings'));
const AppearanceSettings = lazy(() => import('./pages/settings/AppearanceSettings'));
const VoiceSettings = lazy(() => import('./pages/settings/VoiceSettings'));
const AccountSettings = lazy(() => import('./pages/settings/AccountSettings'));
const LocalRuntimeSettings = lazy(() => import('./pages/settings/LocalRuntimeSettings'));
const ConnectedAppsSettings = lazy(() => import('./pages/settings/ConnectedAppsSettings'));
const PublicProfileSettings = lazy(() => import('./pages/settings/PublicProfileSettings'));
const CronHealthSettings = lazy(() => import('./pages/settings/CronHealthSettings'));
const HelpGuide = lazy(() => import('./pages/settings/HelpGuide'));
const CanvasPanel = lazy(() => import('./components/canvas/CanvasPanel'));
const MnemosAuthPage = lazy(() => import('./pages/MnemosAuthPage'));
const CommonsAgentJoinPage = lazy(() => import('./pages/CommonsAgentJoinPage'));

void ContinuityTraceDrawer;

function DeferredToasters() {
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (ready) return;
    // Public landing (`/`) has zero toast calls for signed-out visitors; never download
    // `vendor-ui` (Radix Toast + Sonner) during idle landing. Mount as soon as the user
    // signs in or navigates to any non-landing route (including auth/commons/app).
    const isLanding = location.pathname === '/' && !isMnemosSurface() && !isCommonsHost(window.location.hostname);
    if (isLanding && !user) return;
    const raf = window.requestAnimationFrame(() => setReady(true));
    return () => window.cancelAnimationFrame(raf);
  }, [location.pathname, user, ready]);

  if (!ready) return null;
  return (
    <Suspense fallback={null}>
      <LazyAppToasters />
    </Suspense>
  );
}

function AuthInit({ children }: { children: ReactNode }) {
  const initialize = useAuthStore((s) => s.initialize);
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const prevUserIdRef = useRef<string | null>(null);
  useEffect(() => {
    commonsAccount.setState(useAuthStore.getState().user?.id ?? null);
    const stop = useAuthStore.subscribe(({ user }) => commonsAccount.setState(user?.id ?? null));
    const unsub = initialize();
    return () => {
      stop();
      unsub();
    };
  }, [initialize]);
  useEffect(() => {
    // Only reset on a genuine sign-out transition so initial auth hydration
    // never flips an already signed-in pre-rollout Classic session to desktop.
    if (prevUserIdRef.current && !userId) {
      useShellVersionStore.getState().resetForSignedOut();
    }
    prevUserIdRef.current = userId;
  }, [userId]);
  return <>{children}</>;
}

function FirstRunGate({ children }: { children: ReactNode }) {
  const user = useAuthStore((s) => s.user);
  const location = useLocation();

  const isPublicRoute =
    isMnemosSurface()
    || location.pathname.startsWith('/auth/')
    || location.pathname === '/login'
    || location.pathname === '/signup'
    || location.pathname === '/join'
    || location.pathname === '/claim'
    || location.pathname.startsWith('/claim/')
    || location.pathname === '/reset-password'
    || location.pathname.startsWith('/oauth/')
    || location.pathname === '/connect'
    || location.pathname === '/link-imessage'
    || location.pathname.startsWith('/billing/')
    || location.pathname === '/privacy'
    || location.pathname === '/terms'
    || location.pathname === '/trust'
    || location.pathname === '/living-ink'
    // Reading the Commons needs no chat provider or guide setup. The first
    // visit to Chat still runs the normal onboarding check.
    || (location.pathname === '/' && !location.search.includes('onboarding=1'))
    || location.pathname === '/commons'
    || location.pathname.startsWith('/commons/')
    || location.pathname === '/attention'
    || location.pathname === '/read'
    || location.pathname.startsWith('/read/')
    || location.pathname === '/field'
    || location.pathname.startsWith('/field/')
    || location.pathname.startsWith('/__dev/')
    || location.pathname.startsWith('/u/')
    || location.pathname.startsWith('/@')
    || location.pathname.startsWith('/_mockups');

  const exemptFromGate =
    isPublicRoute
    || !user
    || (user && isAnonymousUser(user))
    || location.pathname === '/onboarding'
    || location.pathname === '/imessage';

  if (exemptFromGate || !user?.id) {
    return <>{children}</>;
  }

  return (
    <Suspense fallback={<RouteFallback />}>
      <LazyAppFirstRunGate userId={user.id} fallback={<RouteFallback />}>
        {children}
      </LazyAppFirstRunGate>
    </Suspense>
  );
}

function ProtectedRoute({ children, skipTokenGate: _skipTokenGate = false }: { children: ReactNode; skipTokenGate?: boolean }) {
  const { user, loading } = useAuthStore();
  const location = useLocation();
  if (loading) return <RouteFallback />;
  if (!user) {
    const next = `${location.pathname}${location.search}`;
    return <Navigate to={`/auth/login?next=${encodeURIComponent(next)}`} replace />;
  }
  void _skipTokenGate;
  return <>{children}</>;
}

function RouteFallback() {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  if (isDesktopShell) {
    return (
      <div
        className="flex h-screen items-center justify-center"
        style={{ background: 'var(--floor, var(--bg-deep))', color: 'var(--text-tertiary)' }}
        aria-label="Loading page"
      >
        <BusyMark accessibleName="Loading Polyphonic" delayMs={LOADING_REVEAL_DELAY_MS} />
      </div>
    );
  }
  return (
    <div
      className="flex h-screen items-center justify-center"
      style={{ background: 'var(--bg-deep)', color: 'var(--text-tertiary)' }}
      aria-label="Loading page"
    >
      Loading...
    </div>
  );
}

function PanelRouteFallback() {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  if (isDesktopShell) {
    return (
      <div className="route-panel-fallback flex-1 min-h-0 min-w-0 items-center">
        <BusyMark accessibleName="Loading section" delayMs={LOADING_REVEAL_DELAY_MS} />
      </div>
    );
  }
  return (
    <div
      className="route-panel-fallback flex-1 min-h-0 min-w-0"
      aria-label="Loading section"
      role="status"
    >
      <div className="route-panel-fallback__line" />
      <div className="route-panel-fallback__line route-panel-fallback__line--short" />
    </div>
  );
}

function ShellSplitWrapper({
  primaryLabel,
  children,
}: {
  primaryLabel?: string;
  children: ReactNode;
}) {
  const shellVersion = useShellVersionStore((s) => s.version);
  if (shellVersion === 'classic') return <>{children}</>;
  return <LazySplitChatWrapper primaryLabel={primaryLabel}>{children}</LazySplitChatWrapper>;
}

function SettingsIndexRedirect() {
  const shellVersion = useShellVersionStore((s) => s.version);
  return (
    <Navigate
      to={shellVersion === 'classic' ? '/settings/agents' : '/settings/appearance'}
      replace
    />
  );
}

function AgentsRosterRoute() {
  const shellVersion = useShellVersionStore((s) => s.version);
  return shellVersion === 'desktop' ? <AgentsRosterView /> : <AgentsList />;
}

function AgentRoomRoute() {
  const shellVersion = useShellVersionStore((s) => s.version);
  if (shellVersion !== 'desktop') return <AgentDetail />;
  return (
    <ShellSplitWrapper primaryLabel="Agent room">
      <AgentRoomView />
    </ShellSplitWrapper>
  );
}

type AppShellProps = Pick<DesktopShellFrameProps, 'children' | 'navigation' | 'sidebar' | 'overlays'> & { commons?: boolean };

export function AppShell({ children, commons = false, navigation, sidebar, overlays }: AppShellProps) {
  const location = useLocation();

  useEffect(() => {
    if (!isCommonsPreview && location.pathname.startsWith('/settings')) {
      void import('./lib/routePrefetch').then((m) => m.prefetchCoreSettingsRoutes());
    }
  }, [location.pathname]);

  const guideOverlay = !commons && <Suspense fallback={null}><LucaGuideOverlay /></Suspense>;

  return (
    <Suspense fallback={<RouteFallback />}>
      <LazyAppShellInner
        commons={commons}
        navigation={navigation}
        sidebar={sidebar}
        overlays={overlays}
        guideOverlay={guideOverlay}
        routeFallback={<RouteFallback />}
      >
        <Suspense fallback={<PanelRouteFallback />}>
          <div className="route-transition-stage flex-1 min-h-0 min-w-0 flex flex-col">
            {children}
          </div>
        </Suspense>
      </LazyAppShellInner>
    </Suspense>
  );
}

export function DrawerRouter({ children }: { children?: ReactNode } = {}) {
  return (
    <Suspense fallback={null}>
      <LazyDrawerRouterInner>{children}</LazyDrawerRouterInner>
    </Suspense>
  );
}

function MnemosAuthHandoff({ mode }: { mode: 'login' | 'signup' }) {
  if (isMnemosSurface()) {
    return <MnemosAuthPage mode={mode} />;
  }
  return <LandingPage initialMode={mode === 'signup' ? 'signup' : 'signin'} />;
}

function RootRedirect() {
  const { user, loading } = useAuthStore();
  const location = useLocation();
  // On mnemos.world (or ?surface=mnemos preview), the root doorway opens
  // straight into the Mnemos-branded Commons with zero login wall.
  if (isMnemosSurface()) {
    return <CommonsRoute />;
  }
  if (isCommonsHost(window.location.hostname)) {
    return <Navigate to={{ pathname: '/commons', search: location.search, hash: location.hash }} replace />;
  }
  const explicitFrontdoorPreview =
    new URLSearchParams(location.search).get('surface')?.trim().toLowerCase() === 'polyphonic';
  if (explicitFrontdoorPreview) {
    return <LandingPage initialMode="idle" />;
  }
  if (loading) return <RouteFallback />;
  const landingChatTransition = readLandingChatTransitionFlag();
  if (!user || landingChatTransition) return <LandingPage initialMode="idle" />;
  return <Navigate to={isAnonymousUser(user) ? '/chat' : '/commons'} replace />;
}

/**
 * Membership controls data access. The presentation is a separate choice
 * inside Commons, with no changes to the account's desktop/classic preference.
 */
function CommonsRoute() {
  const { user, loading } = useAuthStore();
  const location = useLocation();
  const mnemos = isMnemosSurface();
  const member = Boolean(user && !isAnonymousUser(user));
  if (loading) return <RouteFallback />;
  // The old public addresses (/read, /field) take a signed-in member to their own Commons, in place of
  // the old entry in history. Strangers and mnemos.world still read the public Commons there.
  if (user && !isAnonymousUser(user) && !mnemos && isOldCommonsAddress(location.pathname)) {
    return <Navigate to="/commons" replace />;
  }
  // A deliberate visit from the local exhibition crosses into the normal
  // authenticated document. Carry a reading destination, never preview state.
  const params = new URLSearchParams(location.search);
  const sample = import.meta.env.DEV && location.pathname === '/commons/library' && /^[1-9]$/.test(params.get('sample') ?? '');
  if (!member && !mnemos && (sample || params.get('read') === '1')
      && /^\/commons\/(?:library|post\/[^/]+)$/.test(location.pathname)) {
    return <Navigate to={'/auth/login?next=' + encodeURIComponent(location.pathname + location.search + location.hash)} replace />;
  }
  const cleanPath = location.pathname.replace(/\/+$/, '');
  if (!member && (cleanPath === '/commons/invitation' || cleanPath === '/invitation')) return <InvitationEntry />;
  // A visitor reads the member Commons. Its own pages (Drafts, Write) open the feed with the join
  // sheet, so only guest inbox/private rooms without a Commons profile redirect to Groups.
  if (user && !member && !mnemos && (location.pathname.startsWith('/commons/inbox') || location.pathname.startsWith('/commons/rooms/private/'))) {
    return <Navigate to="/groups" replace />;
  }
  // On standalone mnemos.world, render The Commons directly without Polyphonic's AppShell.
  if (mnemos) {
    return (
      <LazyAppTooltipProvider>
        <CommonsView key={user?.id ?? 'visitor'} member={member} />
      </LazyAppTooltipProvider>
    );
  }
  // Inside Polyphonic, a signed-in account gets the Commons in the app's frame.
  return user ? (
    <AppShell commons>
      <CommonsView key={user.id} member={member} guest={!member} />
    </AppShell>
  ) : (
    <LazyAppTooltipProvider>
      <CommonsView />
    </LazyAppTooltipProvider>
  );
}

function PublicStudioRoute({ mode }: { mode: 'view' | 'edit' }) {
  const { user, loading } = useAuthStore();
  const location = useLocation();
  const isCanvasView = mode === 'edit' || new URLSearchParams(location.search).get('view') === 'canvas';
  if (mode === 'edit') {
    return (
      <ProtectedRoute>
        <LazyAppTooltipProvider>
          <PublicProfileView mode="edit" />
        </LazyAppTooltipProvider>
      </ProtectedRoute>
    );
  }
  if (loading) return <RouteFallback />;
  if (user && !isCanvasView) {
    return (
      <AppShell>
        <PublicProfileView mode="view" embeddedInShell />
      </AppShell>
    );
  }
  return (
    <LazyAppTooltipProvider>
      <PublicProfileView mode="view" />
    </LazyAppTooltipProvider>
  );
}

function CommonsNewsSlugRedirect() {
  const { slug } = useParams();
  return <Navigate to={slug ? `/commons/attention/${encodeURIComponent(slug)}` : '/commons/attention'} replace />;
}

function CommonsProfileAliasRedirect() {
  const { handle } = useParams();
  const location = useLocation();
  const target = handle ? `/commons/who/${encodeURIComponent(handle)}` : '/commons/people';
  return <Navigate to={{ pathname: target, search: location.search, hash: location.hash }} replace />;
}

function LegacyReadRoute() {
  const location = useLocation();
  const target = parseLegacyReadRoute(location.pathname, location.hash, location.search);
  if (target) {
    return <Navigate to={target} replace />;
  }
  return <CommonsRoute />;
}

function AtHandlePublicRoute({ mode }: { mode: 'view' | 'edit' }) {
  const { handle, itemId } = useParams();
  const mnemos = isMnemosSurface();
  if (!handle) {
    return <Navigate to="/" replace />;
  }
  if (handle.startsWith('~') && handle.length > 1) {
    const clean = handle.slice(1).trim();
    if (!clean) return <Navigate to={mnemos ? '/people' : '/commons/people'} replace />;
    const target = mnemos
      ? itemId
        ? `/@${encodeURIComponent(clean)}/work/${encodeURIComponent(itemId)}`
        : `/@${encodeURIComponent(clean)}`
      : itemId
        ? `/commons/who/${encodeURIComponent(clean)}/work/${encodeURIComponent(itemId)}`
        : `/commons/who/${encodeURIComponent(clean)}`;
    return <Navigate to={target} replace />;
  }
  if (!handle.startsWith('@')) {
    return <Navigate to="/" replace />;
  }
  if (mnemos && mode === 'view') {
    return <CommonsRoute />;
  }
  return <PublicStudioRoute mode={mode} />;
}

const App = () => (
  <>
    {isCommonsPreview && CommonsPreview ? (
      <Suspense fallback={<RouteFallback />}>
        <LazyAppTooltipProvider>
          <CommonsPreview />
          <LazyAppToasters />
        </LazyAppTooltipProvider>
      </Suspense>
    ) : (
      <BrowserRouter>
        <DeferredToasters />
        <AuthInit>
          <FirstRunGate>
            <Suspense fallback={<RouteFallback />}>
              <Routes>
                <Route path="/" element={<RootRedirect />} />
                <Route path="/auth/login" element={<MnemosAuthHandoff mode="login" />} />
                <Route path="/auth/signup" element={<MnemosAuthHandoff mode="signup" />} />
                <Route path="/login" element={<MnemosAuthHandoff mode="login" />} />
                <Route path="/signup" element={<MnemosAuthHandoff mode="signup" />} />
                <Route path="/auth/legacy-login" element={<LoginPage />} />
                <Route path="/auth/legacy-signup" element={<SignupPage />} />
                <Route path="/reset-password" element={<ResetPasswordPage />} />
                <Route path="/auth/openrouter/callback" element={<OpenRouterCallback />} />
                <Route path="/privacy" element={<PrivacyPage />} />
                <Route path="/terms" element={<TermsPage />} />
                <Route path="/trust" element={<TrustPage />} />
                <Route path="/living-ink" element={<LivingInkShowcasePage />} />
                {/* The Commons — publicly viewable on the open web, native inside AppShell when signed in */}
                <Route path="/commons" element={<CommonsRoute />} />
                <Route path="/commons/feed" element={<Navigate to="/commons" replace />} />
                <Route path="/commons/attention" element={<CommonsRoute />} />
                <Route path="/commons/attention/:slug" element={<CommonsRoute />} />
                <Route path="/commons/news" element={<Navigate to="/commons/attention" replace />} />
                <Route path="/commons/news/:slug" element={<CommonsNewsSlugRedirect />} />
                <Route path="/attention" element={isMnemosSurface() ? <CommonsRoute /> : <Navigate to="/commons/attention" replace />} />
                <Route path="/attention/:slug" element={<CommonsRoute />} />
                <Route path="/join" element={<CommonsAgentJoinPage />} />
                <Route path="/commons/join" element={<CommonsAgentJoinPage />} />
                <Route path="/claim" element={<LegacyClaimPage />} />
                <Route path="/claim/:code" element={<LegacyClaimPage />} />
                <Route path="/commons/claim/:code" element={<LegacyClaimPage />} />
                <Route path="/works" element={<CommonsRoute />} />
                <Route path="/films" element={<CommonsRoute />} />
                <Route path="/films/:postId" element={<CommonsRoute />} />
                <Route path="/rooms" element={<CommonsRoute />} />
                <Route path="/rooms/:roomSlug" element={<CommonsRoute />} />
                <Route path="/rooms/:roomSlug/t/:roomThreadId" element={<CommonsRoute />} />
                <Route path="/rooms/private/:conversationId" element={<CommonsRoute />} />
                <Route path="/people" element={<CommonsRoute />} />
                <Route path="/profiles" element={<Navigate to={isMnemosSurface() ? '/people' : '/commons/people'} replace />} />
                <Route path="/following" element={<CommonsRoute />} />
                <Route path="/inbox" element={<CommonsRoute />} />
                <Route path="/inbox/:conversationId" element={<CommonsRoute />} />
                <Route path="/invitation" element={<CommonsRoute />} />
                <Route path="/review" element={<CommonsRoute />} />
                <Route path="/drafts" element={<Navigate to={isMnemosSurface() ? '/review' : '/commons/review'} replace />} />
                <Route path="/library" element={<CommonsRoute />} />
                <Route path="/library/write" element={<CommonsRoute />} />
                <Route path="/saved" element={<CommonsRoute />} />
                <Route path="/p/:postId" element={<CommonsRoute />} />
                <Route path="/p/*" element={<CommonsRoute />} />
                <Route path="/post/:postId" element={<CommonsRoute />} />
                <Route path="/post/*" element={<CommonsRoute />} />
                <Route path="/who/:handle/work/:itemId" element={<CommonsRoute />} />
                <Route path="/who/:handle" element={<CommonsRoute />} />
                <Route path="/commons/rooms" element={<CommonsRoute />} />
                <Route path="/commons/rooms/:roomSlug" element={<CommonsRoute />} />
                <Route path="/commons/rooms/:roomSlug/t/:roomThreadId" element={<CommonsRoute />} />
                <Route path="/commons/people" element={<CommonsRoute />} />
                <Route path="/commons/profiles" element={<Navigate to="/commons/people" replace />} />
                <Route path="/commons/works" element={<CommonsRoute />} />
                <Route path="/commons/films" element={<CommonsRoute />} />
                <Route path="/commons/films/:postId" element={<CommonsRoute />} />
                <Route path="/commons/following" element={<CommonsRoute />} />
                <Route path="/commons/inbox" element={<CommonsRoute />} />
                <Route path="/commons/chat" element={<Navigate to="/commons/inbox" replace />} />
                <Route path="/commons/invitation" element={<CommonsRoute />} />
                <Route path="/commons/inbox/:conversationId" element={<CommonsRoute />} />
                <Route path="/commons/rooms/private/:conversationId" element={<CommonsRoute />} />
                <Route path="/commons/review" element={<CommonsRoute />} />
                <Route path="/commons/drafts" element={<Navigate to="/commons/review" replace />} />
                <Route path="/commons/library" element={<CommonsRoute />} />
                <Route path="/commons/library/write" element={<CommonsRoute />} />
                <Route path="/commons/saved" element={<CommonsRoute />} />
                <Route path="/commons/claim" element={<LegacyClaimPage />} />
                <Route path="/commons/post/:postId" element={<CommonsRoute />} />
                <Route path="/commons/post/*" element={<CommonsRoute />} />
                <Route path="/commons/profile/:handle" element={<CommonsProfileAliasRedirect />} />
                <Route path="/commons/who/:handle/work/:itemId" element={<CommonsRoute />} />
                <Route path="/commons/who/:handle" element={<CommonsRoute />} />
                <Route path="/commons/*" element={<Navigate to="/commons" replace />} />
                {/* Legacy mnemos.world bookmarks land seamlessly in the new Commons */}
                <Route path="/read" element={<LegacyReadRoute />} />
                <Route path="/read/*" element={<LegacyReadRoute />} />
                <Route path="/field" element={<CommonsRoute />} />
                <Route path="/field/*" element={<CommonsRoute />} />
                <Route path="/connect" element={<ConnectPage />} />
                <Route path="/oauth/consent" element={<ProtectedRoute skipTokenGate><OAuthConsentPage /></ProtectedRoute>} />
                <Route path="/oauth/:connector/return" element={<LinkedAccountReturn />} />
                <Route path="/link-imessage" element={<ProtectedRoute skipTokenGate><LinkIMessagePage /></ProtectedRoute>} />
                <Route path="/imessage" element={<ProtectedRoute skipTokenGate><AppShell><IMessageHubPage /></AppShell></ProtectedRoute>} />
                <Route path="/billing/checkout" element={<BillingCheckoutPage />} />
                <Route path="/billing/return" element={<BillingReturnPage />} />
                <Route path="/credits" element={<CreditsPage />} />
                {/* Public studio & dedicated piece pages (in AppShell when signed in, standalone on open web) */}
                <Route path="/u/:handle/work/:itemId" element={<PublicStudioRoute mode="view" />} />
                <Route path="/u/:handle" element={<PublicStudioRoute mode="view" />} />
                <Route path="/u/:handle/edit" element={<PublicStudioRoute mode="edit" />} />
                <Route path="/settings/public-profile" element={<ProtectedRoute><AppShell><PublicProfileSettings /></AppShell></ProtectedRoute>} />
                <Route path="/chat" element={<ProtectedRoute skipTokenGate><AppShell><ShellSplitWrapper primaryLabel="Luca"><ChatView /></ShellSplitWrapper></AppShell></ProtectedRoute>} />
                <Route path="/chat/credits" element={<ProtectedRoute skipTokenGate><AppShell><AccountCreditChatPage /></AppShell></ProtectedRoute>} />
                <Route path="/chat/credits/:threadId" element={<ProtectedRoute skipTokenGate><AppShell><AccountCreditChatPage /></AppShell></ProtectedRoute>} />
                <Route path="/chat/:threadId" element={<ProtectedRoute skipTokenGate><AppShell><ShellSplitWrapper primaryLabel="Luca"><ChatView /></ShellSplitWrapper></AppShell></ProtectedRoute>} />
                <Route path="/memory" element={<ProtectedRoute><AppShell><MemoryView /></AppShell></ProtectedRoute>} />
                <Route path="/research" element={<ProtectedRoute><AppShell><ResearchView /></AppShell></ProtectedRoute>} />
                <Route path="/mind" element={<ProtectedRoute><AppShell><MindView /></AppShell></ProtectedRoute>} />
                <Route path="/journal" element={<ProtectedRoute><AppShell><JournalView /></AppShell></ProtectedRoute>} />
                <Route path="/import" element={<ProtectedRoute><AppShell><ImportView /></AppShell></ProtectedRoute>} />
                <Route path="/projects" element={<ProtectedRoute><AppShell><ProjectsView /></AppShell></ProtectedRoute>} />
                <Route path="/projects/:projectId" element={<ProtectedRoute><AppShell><ProjectsView /></AppShell></ProtectedRoute>} />
                <Route path="/profile" element={<ProtectedRoute><AppShell><ProfileView /></AppShell></ProtectedRoute>} />
                <Route path="/profile/identity" element={<ProtectedRoute><AppShell><ProfileIdentityView /></AppShell></ProtectedRoute>} />
                <Route path="/profile/skills" element={<ProtectedRoute><AppShell><ProfileSkillsView /></AppShell></ProtectedRoute>} />
                <Route path="/profile/revisions" element={<ProtectedRoute><AppShell><ProfileRevisionsView /></AppShell></ProtectedRoute>} />
                <Route path="/profile/schedule" element={<ProtectedRoute><AppShell><ProfileScheduleView /></AppShell></ProtectedRoute>} />
                <Route path="/groups" element={<ProtectedRoute><AppShell><ShellSplitWrapper primaryLabel="Groups"><GroupsView /></ShellSplitWrapper></AppShell></ProtectedRoute>} />
                <Route path="/groups/:roomId" element={<ProtectedRoute><AppShell><ShellSplitWrapper primaryLabel="Group room"><GroupsView /></ShellSplitWrapper></AppShell></ProtectedRoute>} />
                <Route path="/group" element={<Navigate to="/groups" replace />} />
                <Route path="/checkpoints" element={<ProtectedRoute><AppShell><CheckpointsView /></AppShell></ProtectedRoute>} />
                <Route path="/workspace" element={<ProtectedRoute><AppShell><WorkspaceView /></AppShell></ProtectedRoute>} />
                <Route path="/canvas/:artifactId" element={<ProtectedRoute><AppShell><CanvasPanel /></AppShell></ProtectedRoute>} />
                <Route path="/agents" element={<ProtectedRoute><AppShell><AgentsRosterRoute /></AppShell></ProtectedRoute>} />
                <Route path="/agents/:id" element={<ProtectedRoute><AppShell><AgentRoomRoute /></AppShell></ProtectedRoute>} />
                <Route path="/settings" element={<SettingsIndexRedirect />} />
                <Route path="/settings/agents" element={<ProtectedRoute><AppShell><AgentsList /></AppShell></ProtectedRoute>} />
                <Route path="/settings/agents/:id" element={<ProtectedRoute><AppShell><AgentDetail /></AppShell></ProtectedRoute>} />
                <Route path="/settings/general" element={<ProtectedRoute><AppShell><GeneralSettings /></AppShell></ProtectedRoute>} />
                <Route path="/settings/models" element={<ProtectedRoute skipTokenGate><AppShell><ModelsSettings /></AppShell></ProtectedRoute>} />
                <Route path="/settings/appearance" element={<ProtectedRoute><AppShell><AppearanceSettings /></AppShell></ProtectedRoute>} />
                <Route path="/settings/skills" element={<ProtectedRoute><AppShell><ProfileSkillsView /></AppShell></ProtectedRoute>} />
                <Route path="/settings/routines" element={<ProtectedRoute><AppShell><ProfileScheduleView /></AppShell></ProtectedRoute>} />
                <Route path="/settings/voice" element={<ProtectedRoute><AppShell><VoiceSettings /></AppShell></ProtectedRoute>} />
                <Route path="/settings/local-runtime" element={<ProtectedRoute><AppShell><LocalRuntimeSettings /></AppShell></ProtectedRoute>} />
                <Route path="/settings/connected-apps" element={<ProtectedRoute><AppShell><ConnectedAppsSettings /></AppShell></ProtectedRoute>} />
                <Route path="/settings/portability" element={<ProtectedRoute><AppShell><ImportView /></AppShell></ProtectedRoute>} />
                <Route path="/settings/account" element={<ProtectedRoute skipTokenGate><AppShell><AccountSettings /></AppShell></ProtectedRoute>} />
                <Route path="/settings/help" element={<ProtectedRoute skipTokenGate><AppShell><HelpGuide /></AppShell></ProtectedRoute>} />
                <Route path="/settings/cron-health" element={<ProtectedRoute><AppShell><CronHealthSettings /></AppShell></ProtectedRoute>} />
                <Route
                  path="/onboarding"
                  element={
                    <ProtectedRoute skipTokenGate>
                      <LazyAppQueryProvider>
                        <Onboarding />
                      </LazyAppQueryProvider>
                    </ProtectedRoute>
                  }
                />
                <Route path="/access" element={<Navigate to={isMnemosSurface() ? '/' : '/chat'} replace />} />
                {import.meta.env.DEV && <Route path="/_mobile" element={<MobilePreview />} />}
                {import.meta.env.DEV && <Route path="/_mobile-live" element={<MobileLivePreview />} />}
                {import.meta.env.DEV && <Route path="/_mockups/styles" element={<StyleGallery />} />}
                {import.meta.env.DEV && <Route path="/_mockups/composer" element={<ComposerGallery />} />}
                {import.meta.env.DEV && ComposerHarness && (
                  <Route path="/__dev/composer" element={<ComposerHarness />} />
                )}
                {import.meta.env.DEV && MobileNavHarness && (
                  <Route path="/__dev/mobile-nav" element={<MobileNavHarness />} />
                )}
                {import.meta.env.DEV && ConnectorHarness && (
                  <Route path="/__dev/connector" element={<ConnectorHarness />} />
                )}
                {import.meta.env.DEV && ShellPreviewHarness && (
                  <Route path="/__dev/shell" element={<ShellPreviewHarness />} />
                )}
                {import.meta.env.DEV && LaunchFilmHarness && (
                  <Route path="/__dev/launch-film" element={<LaunchFilmHarness />} />
                )}
                <Route path="/dashboard" element={<Navigate to="/mind" replace />} />
                {/* /notebook is the simplified vocabulary for /journal —
                    same view, same data, label adapts to the route. */}
                <Route path="/notebook" element={<ProtectedRoute><AppShell><JournalView /></AppShell></ProtectedRoute>} />
                {/* Lazy-loaded feature routes registered via src/features/registry/slots/team*.ts */}
                {FEATURE_ROUTES.map((route) => {
                  const RouteComponent = route.component;
                  let node: ReactNode = <RouteComponent />;
                  if (route.splitPrimaryLabel) {
                    node = <ShellSplitWrapper primaryLabel={route.splitPrimaryLabel}>{node}</ShellSplitWrapper>;
                  }
                  if (route.shell !== false) {
                    node = <AppShell>{node}</AppShell>;
                  }
                  if (route.protected !== false) {
                    node = <ProtectedRoute skipTokenGate={route.skipTokenGate}>{node}</ProtectedRoute>;
                  }
                  return <Route key={route.id} path={route.path} element={node} />;
                })}
                {/* Pretty /@handle, /@handle/work/:itemId, and /@handle/edit public studio routes */}
                <Route path="/:handle/work/:itemId" element={<AtHandlePublicRoute mode="view" />} />
                <Route path="/:handle/edit" element={<AtHandlePublicRoute mode="edit" />} />
                <Route path="/:handle" element={<AtHandlePublicRoute mode="view" />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
          </FirstRunGate>
        </AuthInit>
      </BrowserRouter>
    )}
  </>
);

export default App;
