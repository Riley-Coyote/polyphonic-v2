import { lazy, Suspense, useEffect, useRef, useState, type ComponentType } from 'react';
import { X } from 'lucide-react';
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { useAuthStore } from "@/stores/authStore";
import { useSettingsStore } from "@/stores/settingsStore";
import {
  hasExplicitChoiceForUser,
  isExistingAccountForRollout,
  useShellVersionStore,
} from "@/stores/shellVersionStore";
import { usePortraitGateStore } from "@/stores/portraitGateStore";
import { useThreadStore } from "@/stores/threadStore";
import { hasCachedOnboardedUser, isFirstRun } from "./lib/firstRun";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import MobileAppBar from "./components/mobile/MobileAppBar";
import { MobileBottomBar } from "./components/mobile/MobileBottomBar";
import type { DesktopShellFrameProps } from "./components/shell/DesktopShellFrame";
import { useDrawerStore } from "./stores/drawerStore";
import { useNotificationStore } from "./stores/notificationStore";
import { useAgentScopeStore } from "./stores/agentScopeStore";
import { useTokenGateStore } from "./stores/tokenGateStore";
import { useInterfaceModeStore } from "./stores/interfaceModeStore";
import { prefetchCoreSettingsRoutes, prefetchPrimaryNavRoutes } from "./lib/routePrefetch";
import { isAnonymousUser } from "./lib/accessTier";
import { buildAuthDestination, isCommonsHost, isMnemosSurface, isRealMnemosHost } from "./lib/domainMode";
import { readLandingChatTransitionFlag } from "./lib/guestChat";
import { commonsAccount, isCommonsPreview } from "./features/commons/session";
import { isOldCommonsAddress } from "./features/commons/home/layout";
import { Drawer, DrawerHeader, DrawerTitle, DrawerEscChip, DrawerCloseBtn, DrawerBody, DrawerSection } from "./components/ui/luca";
import UndoToast from "./components/subagents/UndoToast";
import { useSubagentRealtime } from "./hooks/useSubagentRealtime";
import ConnectionBanner from "./components/states/ConnectionBanner";
const LucaGuideOverlay = lazy(() => import("./components/guide/LucaGuideOverlay"));
import { useLiveMindStore } from "./stores/liveMindStore";
const LazyMindExpansionPortal = lazy(() => import("./components/shell/MindExpansionPortal"));

function MindExpansionPortalGate() {
  const active = useLiveMindStore((s) => s.expandedMind !== null);
  if (!active) return null;
  return (
    <Suspense fallback={null}>
      <LazyMindExpansionPortal />
    </Suspense>
  );
}
import { useGenesisStore } from "./stores/genesisStore";
const LazyAgentCreationShimmer = lazy(() => import("./components/agents/AgentCreationShimmer"));
const LazyImportProgressBanner = lazy(() => import("./components/ImportProgressBanner"));
const LazySplitChatWrapper = lazy(() =>
  import("./components/chat/SplitChatWrapper").then((m) => ({ default: m.SplitChatWrapper })),
);

function AgentCreationShimmerGate() {
  const active = useGenesisStore((s) => s.active);
  if (!active) return null;
  return (
    <Suspense fallback={null}>
      <LazyAgentCreationShimmer />
    </Suspense>
  );
}
import { BusyMark, LOADING_REVEAL_DELAY_MS } from "./components/shell/LoadingLanguage";
import { useIsMobile } from "./hooks/use-mobile";
import { FEATURE_ROUTES } from "./features/registry";

const MobileNavDrawer = lazy(() => import("./components/mobile/MobileNavDrawer"));
const CommandPalette = lazy(() => import("./components/palette/CommandPalette"));
const NotificationsDrawer = lazy(() => import("./components/drawers/NotificationsDrawer"));
const ActivityTimelineDrawer = lazy(() => import("./components/drawers/ActivityTimelineDrawer"));
const MemoryDetailDrawer = lazy(() => import("./components/drawers/MemoryDetailDrawer"));
const ContinuityTraceDrawer = lazy(() => import("./components/drawers/ContinuityTraceDrawer"));
const LiveMindDrawer = lazy(() => import("./components/drawers/LiveMindDrawer"));
const ObserverDrawer = lazy(() => import("./components/drawers/ObserverDrawer"));
const AgentDialogueDrawer = lazy(() => import("./components/drawers/AgentDialogueDrawer"));
const SubAgentOverlay = lazy(() => import("./components/subagents/SubAgentOverlay"));
const PermissionModal = lazy(() => import("./components/permissions/PermissionModal"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      refetchOnWindowFocus: false,
    },
  },
});

const DesktopShellFrame = lazy(() =>
  import("./components/shell/DesktopShellFrame").then((m) => ({ default: m.DesktopShellFrame })),
);
const ClassicShellFrame = lazy(() =>
  import("./components/shell/ClassicShellFrame").then((m) => ({ default: m.ClassicShellFrame })),
);

const LandingPage = lazy(() => import("./pages/LandingPage"));
const LoginPage = lazy(() => import("./pages/LoginPage"));
const SignupPage = lazy(() => import("./pages/SignupPage"));
const ResetPasswordPage = lazy(() => import("./pages/ResetPasswordPage"));
const OpenRouterCallback = lazy(() => import("./pages/OpenRouterCallback"));
const PrivacyPage = lazy(() => import("./pages/PrivacyPage"));
const TermsPage = lazy(() => import("./pages/TermsPage"));
const TrustPage = lazy(() => import("./pages/TrustPage"));
const LivingInkShowcasePage = lazy(() => import("./pages/LivingInkShowcasePage"));
const ConnectPage = lazy(() => import("./pages/ConnectPage"));
const LegacyClaimPage = lazy(() => import("./pages/LegacyClaimPage"));
const OAuthConsentPage = lazy(() => import("./pages/OAuthConsentPage"));
const LinkedAccountReturn = lazy(() => import("./pages/LinkedAccountReturn"));
const LinkIMessagePage = lazy(() => import("./pages/LinkIMessagePage"));
const IMessageHubPage = lazy(() => import("./pages/IMessageHubPage"));
const BillingCheckoutPage = lazy(() => import("./pages/BillingCheckoutPage"));
const BillingReturnPage = lazy(() => import("./pages/BillingReturnPage"));
const AccountCreditChatPage = lazy(() => import("./pages/AccountCreditChatPage"));
const CreditsPage = lazy(() => import("./pages/CreditsPage"));
const ChatView = lazy(() => import("./pages/ChatView"));
const ThreadDetailDrawer = lazy(() => import("./components/drawers/ThreadDetailDrawer"));
const MemoryView = lazy(() => import("./pages/MemoryView"));
const ResearchView = lazy(() => import("./pages/ResearchView"));
const MindView = lazy(() => import("./pages/MindView"));
const JournalView = lazy(() => import("./pages/JournalView"));
const ImportView = lazy(() => import("./pages/ImportView"));
const ProjectsView = lazy(() => import("./pages/ProjectsView"));
const ProfileView = lazy(() => import("./pages/ProfileView"));
const ProfileIdentityView = lazy(() => import("./pages/ProfileIdentityView"));
const ProfileSkillsView = lazy(() => import("./pages/ProfileSkillsView"));
const ProfileRevisionsView = lazy(() => import("./pages/ProfileRevisionsView"));
const ProfileScheduleView = lazy(() => import("./pages/ProfileScheduleView"));
const GroupsView = lazy(() => import("./pages/GroupsView"));
const CheckpointsView = lazy(() => import("./pages/CheckpointsView"));
const WorkspaceView = lazy(() => import("./pages/WorkspaceView"));
const Onboarding = lazy(() => import("./pages/Onboarding"));
const MobilePreview = lazy(() => import("./pages/MobilePreview"));
const MobileLivePreview = lazy(() => import("./pages/MobileLivePreview"));
const StyleGallery = lazy(() => import("./pages/StyleGallery"));
const ComposerGallery = lazy(() => import("./pages/ComposerGallery"));
/* DEV-only composer state harness. The guard is on the `lazy()` itself, not
   only on the route: `import.meta.env.DEV` is statically replaced with
   `false` in a production build, so the dynamic import is folded away and
   no harness chunk is emitted at all. */
const ComposerHarness = import.meta.env.DEV
  ? lazy(() => import("./dev/ComposerHarness"))
  : null;
/* DEV-only mobile drawer + app bar harness. Same guard, same reason: the
   drawer's conversation list needs ~70 seeded threads to be looked at. */
const MobileNavHarness = import.meta.env.DEV
  ? lazy(() => import("./dev/MobileNavHarness"))
  : null;
/* DEV-only connector harness: the consent page and Connected apps, fed
   fixture props, since both need a live sign-in to render for real. */
const ConnectorHarness = import.meta.env.DEV
  ? lazy(() => import("./dev/ConnectorHarness"))
  : null;
const ShellPreviewHarness = import.meta.env.DEV
  ? lazy(() => import("./dev/ShellPreviewHarness"))
  : null;
// Local-only dev harness: resolved by glob so the app still type-checks and
// builds when the file is not in the repository.
const launchFilmModules = import.meta.glob<{ default: ComponentType }>("./dev/launchFilm/LaunchFilmHarness.tsx");
const launchFilmLoader = launchFilmModules["./dev/launchFilm/LaunchFilmHarness.tsx"];
const LaunchFilmHarness = import.meta.env.DEV && launchFilmLoader
  ? lazy(launchFilmLoader)
  : null;
const PublicProfileView = lazy(() => import("./pages/PublicProfileView"));
const InvitationEntry = lazy(() => import('./features/commons/conversations/InvitationEntry'));
const CommonsView = lazy(() => import("./pages/CommonsView"));
const CommonsPreview = import.meta.env.DEV ? lazy(() => import("./dev/commons/CommonsPreview")) : null;
const AgentsList = lazy(() => import("./pages/settings/AgentsList"));
const AgentDetail = lazy(() => import("./pages/settings/AgentDetail"));
const AgentsRosterView = lazy(() => import("./pages/AgentsRosterView"));
const AgentRoomView = lazy(() => import("./pages/AgentRoomView"));
const SettingsPlaceholder = lazy(() => import("./pages/settings/SettingsPlaceholder"));
const GeneralSettings = lazy(() => import("./pages/settings/GeneralSettings"));
const ModelsSettings = lazy(() => import("./pages/settings/ModelsSettings"));
const AppearanceSettings = lazy(() => import("./pages/settings/AppearanceSettings"));
const VoiceSettings = lazy(() => import("./pages/settings/VoiceSettings"));
const AccountSettings = lazy(() => import("./pages/settings/AccountSettings"));
const LocalRuntimeSettings = lazy(() => import("./pages/settings/LocalRuntimeSettings"));
const ConnectedAppsSettings = lazy(() => import("./pages/settings/ConnectedAppsSettings"));
const PublicProfileSettings = lazy(() => import("./pages/settings/PublicProfileSettings"));
const CronHealthSettings = lazy(() => import("./pages/settings/CronHealthSettings"));
const HelpGuide = lazy(() => import("./pages/settings/HelpGuide"));
const CanvasPanel = lazy(() => import("./components/canvas/CanvasPanel"));
const AccessGatePage = lazy(() => import("./pages/AccessGatePage"));

function AuthInit({ children }: { children: React.ReactNode }) {
  const initialize = useAuthStore((s) => s.initialize);
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const prevUserIdRef = useRef<string | null>(null);
  useEffect(() => {
    commonsAccount.setState(useAuthStore.getState().user?.id ?? null);
    const stop = useAuthStore.subscribe(({ user }) => commonsAccount.setState(user?.id ?? null));
    const unsub = initialize();
    return () => { stop(); unsub(); };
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

function FirstRunGate({ children }: { children: React.ReactNode }) {
  const user = useAuthStore((s) => s.user);
  const location = useLocation();
  const navigate = useNavigate();
  // First-run is a once-per-session, per-user decision — NOT a per-navigation
  // one. The previous version reset a `checked` flag at the top of an effect
  // keyed on location.pathname, so every click blanked the whole app to a
  // black "Loading..." screen while isFirstRun re-queried the DB. We instead
  // remember the user id we've already cleared and never re-gate after that.
  const clearedUserRef = useRef<string | null>(null);
  const [checking, setChecking] = useState(false);

  const isPublicRoute =
    location.pathname.startsWith('/auth/')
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

  const userId = user?.id;
  useEffect(() => {
    if (exemptFromGate || !userId) return;
    // Force re-entry via ?onboarding=1 (for QA)
    if (location.search.includes('onboarding=1')) {
      navigate('/onboarding', { replace: true });
      return;
    }
    // Already determined this user is past first-run — do not re-check or
    // gate on subsequent navigations. Also honor durable per-user local cache
    // so returning users never stall behind a full-screen loading gate on refresh.
    if (clearedUserRef.current === userId) return;
    if (hasCachedOnboardedUser(userId)) {
      clearedUserRef.current = userId;
      setChecking(false);
      return;
    }

    let cancelled = false;
    setChecking(true);
    // One-shot retry on isFirstRun failure — a single transient network
    // blip would otherwise risk throwing the user back to onboarding even
    // after they've completed it. Tara hit a related case (2026-05-10).
    const check = async () => {
      try {
        return await isFirstRun(userId);
      } catch (err) {
        if (cancelled) return false;
        console.warn('[FirstRunGate] isFirstRun first attempt failed, retrying once', err);
        await new Promise((r) => setTimeout(r, 400));
        try {
          return await isFirstRun(userId);
        } catch (err2) {
          console.warn('[FirstRunGate] isFirstRun retry failed, defaulting to NOT first-run', err2);
          return false;
        }
      }
    };
    check().then((first) => {
      if (cancelled) return;
      if (first) {
        navigate('/onboarding', { replace: true });
        return;
      }
      clearedUserRef.current = userId;
      setChecking(false);
    });
    return () => { cancelled = true; };
  }, [userId, location.pathname, location.search, navigate, exemptFromGate]);

  // Gate only while the *initial* check for this user is in flight. Once the
  // user is cleared, navigations never re-trigger this.
  const needsGate =
    !exemptFromGate
    && !!user
    && clearedUserRef.current !== user.id
    && checking;

  if (needsGate) {
    return <RouteFallback />;
  }

  return <>{children}</>;
}

function ProtectedRoute({ children, skipTokenGate: _skipTokenGate = false }: { children: React.ReactNode; skipTokenGate?: boolean }) {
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
  children: React.ReactNode;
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

export function AppShell({ children, commons = false, navigation, sidebar, overlays: customOverlays }: AppShellProps) {
  const user = useAuthStore((s) => s.user);
  const location = useLocation();
  const loadSettings = useSettingsStore((s) => s.loadSettings);
  const settingsLoaded = useSettingsStore((s) => s.loaded);
  const onboardingCompletedAt = useSettingsStore((s) => s.onboarding_completed_at);
  const loadNotifications = useNotificationStore((s) => s.load);
  const subscribeNotifications = useNotificationStore((s) => s.subscribe);
  const loadAgentScopes = useAgentScopeStore((s) => s.load);
  const tokenGateStatus = useTokenGateStore((s) => s.status);
  const hydrateTokenGate = useTokenGateStore((s) => s.hydrate);
  const interfaceMode = useInterfaceModeStore((s) => s.mode);
  const shellVersion = useShellVersionStore((s) => s.version);
  const hasExplicitShellChoice = useShellVersionStore((s) => s.hasExplicitChoice);
  const serverHydratedForUserId = useShellVersionStore((s) => s.serverHydratedForUserId);
  const setShellVersion = useShellVersionStore((s) => s.setVersion);
  const resolveShellForUser = useShellVersionStore((s) => s.resolveForUser);
  const noticeDismissed = useShellVersionStore((s) => s.noticeDismissed);
  const dismissNotice = useShellVersionStore((s) => s.dismissNotice);
  const checkPortraitGate = usePortraitGateStore((s) => s.check);
  const resetPortraitGate = usePortraitGateStore((s) => s.reset);
  const threadCount = useThreadStore((s) => s.threads.length);
  const isMobile = useIsMobile();

  const userId = user?.id ?? null;

  useEffect(() => {
    if (!userId) return;
    const currentUser = useAuthStore.getState().user;
    if (!currentUser) return;
    let cancelled = false;
    void (async () => {
      // Load settings first so both shell opt-in status and the adopted landing
      // agent are known before revealing the shell frame or seeding scopes.
      let loadedOk = false;
      try {
        await loadSettings(userId);
        loadedOk = true;
      } catch {
        loadedOk = false;
      }
      if (cancelled) return;
      const latestUser = useAuthStore.getState().user ?? currentUser;
      const settings = useSettingsStore.getState();
      resolveShellForUser({
        userId,
        rawPrefs: loadedOk ? settings.onboarding_preferences : null,
        settingsLoaded: loadedOk && settings.loaded,
        userCreatedAt: latestUser.created_at,
        onboardingCompletedAt: loadedOk ? settings.onboarding_completed_at : null,
        threadCount: useThreadStore.getState().threads.length,
        isAnonymous: isAnonymousUser(latestUser),
      });
      if (!loadedOk) return;
      const scopedAgent = settings.last_chat_target_kind === 'agent'
        ? settings.last_chat_target_id
        : settings.landing_agent_id;
      await loadAgentScopes(userId, scopedAgent);
    })();
    return () => { cancelled = true; };
  }, [userId, loadSettings, loadAgentScopes, resolveShellForUser]);

  const portraitUserId = userId;
  useEffect(() => {
    if (!portraitUserId) {
      resetPortraitGate();
      return;
    }
    void checkPortraitGate(portraitUserId);
  }, [portraitUserId, checkPortraitGate, resetPortraitGate]);

  useEffect(() => {
    if (userId && tokenGateStatus === 'unknown') {
      void hydrateTokenGate();
    }
  }, [userId, tokenGateStatus, hydrateTokenGate]);

  useEffect(() => {
    if (!userId) return;
    loadNotifications(userId);
    const unsub = subscribeNotifications(userId);
    return unsub;
  }, [userId, loadNotifications, subscribeNotifications]);

  useEffect(() => {
    if (!isCommonsPreview && location.pathname.startsWith('/settings')) {
      prefetchCoreSettingsRoutes();
    }
  }, [location.pathname]);

  // Warm only lightweight primary chunks well after first paint settles, and
  // skip eager prefetching on mobile or Commons so the active surface keeps full bandwidth.
  useEffect(() => {
    if (isMobile || isCommonsPreview || commons) return;
    const t = window.setTimeout(() => prefetchPrimaryNavRoutes(), 2400);
    return () => window.clearTimeout(t);
  }, [isMobile, commons]);

  useSubagentRealtime();

  const awaitingShellResolution =
    Boolean(user)
    && !isAnonymousUser(user)
    && serverHydratedForUserId !== user?.id
    && !hasExplicitChoiceForUser(user?.id);

  const isExistingUser = isExistingAccountForRollout({
    userCreatedAt: user?.created_at,
    onboardingCompletedAt: settingsLoaded ? onboardingCompletedAt : null,
    threadCount,
    isAnonymous: Boolean(user && isAnonymousUser(user)),
  });
  const showNewShellPrompt =
    !commons && shellVersion === 'classic'
    && !hasExplicitShellChoice
    && !noticeDismissed
    && Boolean(user)
    && serverHydratedForUserId === user?.id
    && isExistingUser;

  const overlays = customOverlays !== undefined ? customOverlays : (
    <>
      <Suspense fallback={null}>
        {isMobile && <MobileNavDrawer />}
        <CommandPalette />
        <SubAgentOverlay />
        <PermissionModal />
      </Suspense>
      <DrawerRouter />
      <UndoToast />
      {!commons && <Suspense fallback={null}><LucaGuideOverlay /></Suspense>}
      <AgentCreationShimmerGate />
      {showNewShellPrompt ? (
        <div
          className="classic-shell-prompt"
          role="region"
          aria-label="New Polyphonic design available"
          data-testid="shell-version-notice"
        >
          <span className="classic-shell-prompt__copy">A new Polyphonic look is ready</span>
          <button
            type="button"
            className="classic-shell-prompt__primary"
            aria-label="Switch to the new Polyphonic design"
            onClick={() => {
              void setShellVersion('desktop', { userId: user?.id });
            }}
          >
            Switch
          </button>
          <button
            type="button"
            className="classic-shell-prompt__secondary"
            onClick={() => {
              dismissNotice();
              void setShellVersion('classic', { userId: user?.id });
            }}
          >
            Stay on Classic
          </button>
          <button
            type="button"
            className="classic-shell-prompt__dismiss"
            aria-label="Dismiss prompt"
            onClick={() => {
              dismissNotice();
              void setShellVersion('classic', { userId: user?.id });
            }}
          >
            <X size={12} strokeWidth={1.8} />
          </button>
        </div>
      ) : null}
    </>
  );

  if (!commons && awaitingShellResolution) {
    return <RouteFallback />;
  }

  const stage = (
    <>
      {!isCommonsPreview && <ConnectionBanner />}
      {!isCommonsPreview && (
        <Suspense fallback={null}>
          <LazyImportProgressBanner />
        </Suspense>
      )}
      <Suspense fallback={<PanelRouteFallback />}>
        <div className="route-transition-stage flex-1 min-h-0 min-w-0 flex flex-col">
          {children}
        </div>
      </Suspense>
    </>
  );

  // Commons owns the frame inside its conversation provider, so the shell's
  // contextual sidebar can use the same inbox, composer and profile as the page.
  if (commons) {
    return <div className="flex flex-col h-dvh overflow-hidden">{stage}{overlays}</div>;
  }

  if (shellVersion === 'classic') {
    return (
      <Suspense fallback={<RouteFallback />}>
        <ClassicShellFrame
          isMobile={isMobile}
          interfaceMode={interfaceMode}
          mobileHeader={<MobileAppBar />}
          overlays={overlays}
        >
          {stage}
        </ClassicShellFrame>
      </Suspense>
    );
  }

  return (
    <Suspense fallback={<RouteFallback />}>
      <DesktopShellFrame
        isMobile={isMobile}
        interfaceMode={interfaceMode}
        navigation={navigation}
        sidebar={sidebar}
        mobileHeader={<MobileAppBar />}
        mobileFooter={<MobileBottomBar navigation={navigation} />}
        overlays={overlays}
      >
        {stage}
      </DesktopShellFrame>
    </Suspense>
  );
}

export function DrawerRouter({ children }: { children?: React.ReactNode } = {}) {
  const active = useDrawerStore((s) => s.active);
  const close = useDrawerStore((s) => s.close);
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  const isMobile = useIsMobile();
  const [isWideDesktop, setIsWideDesktop] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return true;
    return window.matchMedia('(min-width: 1080px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia('(min-width: 1080px)');
    const sync = () => setIsWideDesktop(mql.matches);
    sync();
    mql.addEventListener('change', sync);
    return () => mql.removeEventListener('change', sync);
  }, []);

  const open = active !== null;
  const isActivity = active === 'notifications' || active === 'activity-timeline';
  const useDesktopPlacement = isDesktopShell && !isMobile;

  const label =
    active === 'notifications' ? 'Activity'
    : active === 'activity-timeline' ? 'Activity timeline'
    : active === 'thread-detail' ? 'Thread detail'
    : active === 'memory-detail' ? 'Memory detail'
    : active === 'continuity-trace' ? 'Continuity Trace'
    : active === 'live-mind' ? 'Live mind'
    : active === 'agent-inspector' ? 'Agent inspector'
    : active === 'agent-dialogue' ? 'Agent dialogue'
    : active === 'observer' ? 'Observer'
    : '';

  const placement = useDesktopPlacement
    ? isActivity
      ? 'left-popover'
      : isWideDesktop
        ? 'docked-right'
        : 'right'
    : 'right';

  const portalTargetId = placement === 'docked-right' ? 'poly-right-inspector-slot' : undefined;
  const ignoreOutsideSelector = useDesktopPlacement
    ? isActivity
      ? '[data-guide-id="rail-activity"], [aria-label*="Activity"]'
      : '.luca-lip-pill, .luca-lip-button, [data-drawer-toggle], .msg-trace-button'
    : undefined;

  // Classic shell: Memory detail floats over the page so the graph stays visible;
  // other drawers keep the backdrop. Desktop shell: companion cards dock beside
  // the canvas or float cleanly without dimming/blurring on desktop viewports.
  const showBackdrop = useDesktopPlacement ? false : active !== 'memory-detail' || isMobile;
  const drawerWidth = useDesktopPlacement
    ? active === 'notifications' || active === 'activity-timeline'
      ? 412
      : active === 'live-mind'
        ? 432
        : active === 'continuity-trace'
        ? 396
        : active === 'thread-detail'
          ? 378
          : active === 'observer'
            ? 360
            : active === 'agent-dialogue'
              ? 380
              : active === 'memory-detail'
                ? 344
                : 378
    : active === 'memory-detail' && !isMobile
      ? 320
      : active === 'continuity-trace' && !isMobile
        ? 460
        : undefined;

  return (
    <Drawer
      open={open}
      onClose={close}
      ariaLabel={label || 'Drawer'}
      showBackdrop={showBackdrop}
      width={drawerWidth}
      placement={placement}
      portalTargetId={portalTargetId}
      ignoreOutsideSelector={ignoreOutsideSelector}
    >
      <Suspense
        fallback={
          <DrawerBody>
            <div className="drawer-loading">
              <BusyMark label="Loading details" delayMs={LOADING_REVEAL_DELAY_MS} />
            </div>
          </DrawerBody>
        }
      >
        {children ?? (
          <>
            {active === 'notifications' && <NotificationsDrawer />}
            {active === 'activity-timeline' && <ActivityTimelineDrawer />}
            {active === 'thread-detail' && <ThreadDetailDrawer />}
            {active === 'memory-detail' && <MemoryDetailDrawer />}
            {active === 'continuity-trace' && <ContinuityTraceDrawer />}
            {active === 'live-mind' && <LiveMindDrawer />}
            {active === 'observer' && <ObserverDrawer />}
            {active === 'agent-dialogue' && <AgentDialogueDrawer />}
          </>
        )}
      </Suspense>
      {active !== null
        && active !== 'notifications'
        && active !== 'activity-timeline'
        && active !== 'thread-detail'
        && active !== 'memory-detail'
        && active !== 'continuity-trace'
        && active !== 'live-mind'
        && active !== 'observer'
        && active !== 'agent-dialogue' && (
        <>
          <DrawerHeader>
            <DrawerTitle>{label}</DrawerTitle>
            <DrawerEscChip />
            <DrawerCloseBtn onClick={close} />
          </DrawerHeader>
          <DrawerBody>
            <DrawerSection>
              <p style={{ color: 'var(--text-ghost)', fontSize: 13, lineHeight: 1.6 }}>
                Nothing to show here yet.
              </p>
            </DrawerSection>
          </DrawerBody>
        </>
      )}
    </Drawer>
  );
}

function MnemosAuthHandoff({ mode }: { mode: 'login' | 'signup' }) {
  const location = useLocation();
  const realMnemos = isRealMnemosHost();

  useEffect(() => {
    if (!realMnemos) return;
    const params = new URLSearchParams(location.search);
    const next = params.get('next') ?? undefined;
    const dest = buildAuthDestination(mode, next);
    if (dest.external) {
      window.location.replace(dest.url);
    }
  }, [realMnemos, mode, location.search]);

  if (realMnemos) {
    return <RouteFallback />;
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
  const member = Boolean(user && !isAnonymousUser(user) && !isMnemosSurface()
    && location.pathname.startsWith('/commons'));
  if (loading) return <RouteFallback />;
  // The old public addresses (/read, /field) take a signed-in member to their own Commons, in place of
  // the old entry in history. Strangers and mnemos.world still read the public Commons there.
  if (user && !isAnonymousUser(user) && !isMnemosSurface() && isOldCommonsAddress(location.pathname)) {
    return <Navigate to="/commons" replace />;
  }
  // A deliberate visit from the local exhibition crosses into the normal
  // authenticated document. Carry a reading destination, never preview state.
  const params = new URLSearchParams(location.search);
  const sample = import.meta.env.DEV && location.pathname === '/commons/library' && /^[1-9]$/.test(params.get('sample') ?? '');
  if (!member && !isMnemosSurface() && (sample || params.get('read') === '1')
      && /^\/commons\/(?:library|post\/[^/]+)$/.test(location.pathname)) {
    return <Navigate to={'/auth/login?next=' + encodeURIComponent(location.pathname + location.search + location.hash)} replace />;
  }
  if (!member && location.pathname.replace(/\/+$/, '') === '/commons/invitation') return <InvitationEntry />;
  // A visitor reads the member Commons. Its own pages (Drafts, Write) open the feed with the join
  // sheet, so only guest inbox/private rooms without a Commons profile redirect to Groups.
  if (user && !member && !isMnemosSurface() && (location.pathname.startsWith('/commons/inbox') || location.pathname.startsWith('/commons/rooms/private/'))) {
    return <Navigate to="/groups" replace />;
  }
  // A signed-in guest gets the Commons in the app's frame, drawn once by the Commons itself.
  return user ? (
    <AppShell commons>
      <CommonsView key={user.id} member={member} guest={!member} />
    </AppShell>
  ) : (
    <CommonsView />
  );
}

function PublicStudioRoute({ mode }: { mode: 'view' | 'edit' }) {
  const { user, loading } = useAuthStore();
  const location = useLocation();
  const isCanvasView = mode === 'edit' || new URLSearchParams(location.search).get('view') === 'canvas';
  if (mode === 'edit') {
    return (
      <ProtectedRoute>
        <PublicProfileView mode="edit" />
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
  return <PublicProfileView mode="view" />;
}

function CommonsNewsSlugRedirect() {
  const { slug } = useParams();
  return <Navigate to={slug ? `/commons/attention/${encodeURIComponent(slug)}` : '/commons/attention'} replace />;
}

function AtHandlePublicRoute({ mode }: { mode: 'view' | 'edit' }) {
  const { handle } = useParams();
  if (!handle || !handle.startsWith('@')) {
    return <Navigate to="/" replace />;
  }
  return <PublicStudioRoute mode={mode} />;
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      {isCommonsPreview && CommonsPreview ? (
        <Suspense fallback={<RouteFallback />}><CommonsPreview /></Suspense>
      ) : <BrowserRouter>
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
                <Route path="/attention" element={<Navigate to="/commons/attention" replace />} />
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
                <Route path="/commons/who/:handle/work/:itemId" element={<CommonsRoute />} />
                <Route path="/commons/who/:handle" element={<CommonsRoute />} />
                <Route path="/commons/*" element={<Navigate to="/commons" replace />} />
                {/* Legacy mnemos.world bookmarks land seamlessly in the new Commons */}
                <Route path="/read" element={<CommonsRoute />} />
                <Route path="/read/*" element={<CommonsRoute />} />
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
                <Route path="/onboarding" element={<ProtectedRoute skipTokenGate><Onboarding /></ProtectedRoute>} />
                <Route path="/access" element={<ProtectedRoute skipTokenGate><AccessGatePage /></ProtectedRoute>} />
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
                  let node: React.ReactNode = <RouteComponent />;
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
            <MindExpansionPortalGate />
          </FirstRunGate>
        </AuthInit>
      </BrowserRouter>}
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
