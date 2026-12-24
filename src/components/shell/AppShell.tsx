import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { useSettingsStore } from '@/stores/settingsStore';
import {
  hasExplicitChoiceForUser,
  isExistingAccountForRollout,
  useShellVersionStore,
} from '@/stores/shellVersionStore';
import { usePortraitGateStore } from '@/stores/portraitGateStore';
import { useThreadStore } from '@/stores/threadStore';
import type { DesktopShellFrameProps } from '@/components/shell/DesktopShellFrame';
import { useDrawerStore } from '@/stores/drawerStore';
import { useNotificationStore } from '@/stores/notificationStore';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { useTokenGateStore } from '@/stores/tokenGateStore';
import { useInterfaceModeStore } from '@/stores/interfaceModeStore';
import { prefetchPrimaryNavRoutes } from '@/lib/routePrefetch';
import { isAnonymousUser } from '@/lib/accessTier';
import { isCommonsPreview } from '@/features/commons/session';
import {
  Drawer,
  DrawerHeader,
  DrawerTitle,
  DrawerEscChip,
  DrawerCloseBtn,
  DrawerBody,
  DrawerSection,
} from '@/components/ui/luca';
import UndoToast from '@/components/subagents/UndoToast';
import { useSubagentRealtime } from '@/hooks/useSubagentRealtime';
import ConnectionBanner from '@/components/states/ConnectionBanner';
import { useLiveMindStore } from '@/stores/liveMindStore';
import { useGenesisStore } from '@/stores/genesisStore';
import { usePaletteStore } from '@/stores/paletteStore';
import { BusyMark, LOADING_REVEAL_DELAY_MS } from '@/components/shell/LoadingLanguage';
import { useIsMobile } from '@/hooks/use-mobile';
import { AppQueryProvider, AppTooltipProvider } from './AppProviders';
import '@/styles/app-signedin.css';

const DesktopShellFrame = lazy(() =>
  import('@/components/shell/DesktopShellFrame').then((m) => ({ default: m.DesktopShellFrame })),
);
const ClassicShellFrame = lazy(() =>
  import('@/components/shell/ClassicShellFrame').then((m) => ({ default: m.ClassicShellFrame })),
);

const LazyMobileAppBar = lazy(() =>
  Promise.all([
    import('@/components/mobile/MobileAppBar'),
    import('@/styles/shell-chat.css'),
  ]).then(([m]) => m),
);
const LazyMobileBottomBar = lazy(() =>
  import('@/components/mobile/MobileBottomBar').then((m) => ({ default: m.MobileBottomBar })),
);

const MobileNavDrawer = lazy(() => import('@/components/mobile/MobileNavDrawer'));
const CommandPalette = lazy(() => import('@/components/palette/CommandPalette'));
const NotificationsDrawer = lazy(() => import('@/components/drawers/NotificationsDrawer'));
const ActivityTimelineDrawer = lazy(() => import('@/components/drawers/ActivityTimelineDrawer'));
const ThreadDetailDrawer = lazy(() => import('@/components/drawers/ThreadDetailDrawer'));
const MemoryDetailDrawer = lazy(() => import('@/components/drawers/MemoryDetailDrawer'));
const ContinuityTraceDrawer = lazy(() => import('@/components/drawers/ContinuityTraceDrawer'));
const LiveMindDrawer = lazy(() => import('@/components/drawers/LiveMindDrawer'));
const ObserverDrawer = lazy(() => import('@/components/drawers/ObserverDrawer'));
const AgentDialogueDrawer = lazy(() => import('@/components/drawers/AgentDialogueDrawer'));
const SubAgentOverlay = lazy(() => import('@/components/subagents/SubAgentOverlay'));
const PermissionModal = lazy(() => import('@/components/permissions/PermissionModal'));
const LazyMindExpansionPortal = lazy(() => import('@/components/shell/MindExpansionPortal'));
const LazyAgentCreationShimmer = lazy(() => import('@/components/agents/AgentCreationShimmer'));
const LazyImportProgressBanner = lazy(() => import('@/components/ImportProgressBanner'));

function MindExpansionPortalGate() {
  const active = useLiveMindStore((s) => s.expandedMind !== null);
  if (!active) return null;
  return (
    <Suspense fallback={null}>
      <LazyMindExpansionPortal />
    </Suspense>
  );
}

function AgentCreationShimmerGate() {
  const active = useGenesisStore((s) => s.active);
  if (!active) return null;
  return (
    <Suspense fallback={null}>
      <LazyAgentCreationShimmer />
    </Suspense>
  );
}

export type AppShellInnerProps = Pick<
  DesktopShellFrameProps,
  'children' | 'navigation' | 'sidebar' | 'overlays'
> & {
  commons?: boolean;
  guideOverlay?: ReactNode;
  routeFallback: ReactNode;
};

export function AppShellInner({
  children,
  commons = false,
  navigation,
  sidebar,
  overlays: customOverlays,
  guideOverlay,
  routeFallback,
}: AppShellInnerProps) {
  const user = useAuthStore((s) => s.user);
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
  const paletteOpen = usePaletteStore((s) => s.open);
  const [paletteEverOpened, setPaletteEverOpened] = useState(() => usePaletteStore.getState().open);
  const isMobile = useIsMobile();

  useEffect(() => {
    if (paletteOpen && !paletteEverOpened) {
      setPaletteEverOpened(true);
    }
  }, [paletteOpen, paletteEverOpened]);

  // Keep global ⌘K / Ctrl+K active in both Desktop and Classic shells without
  // eagerly mounting CommandPalette (which pulls paletteSearch + commonsStore).
  // Once opened, CommandPalette mounts and owns ⌘K + scope hotkeys + Escape restore.
  useEffect(() => {
    if (paletteEverOpened) return;
    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const meta = e.metaKey || e.ctrlKey;
      if (!meta || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'k') return;
      const hasOtherModal = Boolean(
        document.querySelector(
          '[role="dialog"]:not([aria-hidden="true"]):not(.palette), [role="alertdialog"]:not([aria-hidden="true"])',
        ),
      );
      if (hasOtherModal) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      usePaletteStore.getState().setOpen(true);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [paletteEverOpened]);

  const userId = user?.id ?? null;

  useEffect(() => {
    if (!userId) return;
    const currentUser = useAuthStore.getState().user;
    if (!currentUser) return;
    let cancelled = false;
    void (async () => {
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
      const scopedAgent =
        settings.last_chat_target_kind === 'agent'
          ? settings.last_chat_target_id
          : settings.landing_agent_id;
      await loadAgentScopes(userId, scopedAgent);
    })();
    return () => {
      cancelled = true;
    };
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

  // Warm only lightweight primary chunks well after first paint settles, and
  // skip eager prefetching on mobile or Commons so the active surface keeps full bandwidth.
  useEffect(() => {
    if (isMobile || isCommonsPreview || commons) return;
    const t = window.setTimeout(() => prefetchPrimaryNavRoutes(), 2400);
    return () => window.clearTimeout(t);
  }, [isMobile, commons]);

  useSubagentRealtime();

  const awaitingShellResolution =
    Boolean(user) &&
    !isAnonymousUser(user) &&
    serverHydratedForUserId !== user?.id &&
    !hasExplicitChoiceForUser(user?.id);

  const isExistingUser = isExistingAccountForRollout({
    userCreatedAt: user?.created_at,
    onboardingCompletedAt: settingsLoaded ? onboardingCompletedAt : null,
    threadCount,
    isAnonymous: Boolean(user && isAnonymousUser(user)),
  });
  const showNewShellPrompt =
    !commons &&
    shellVersion === 'classic' &&
    !hasExplicitShellChoice &&
    !noticeDismissed &&
    Boolean(user) &&
    serverHydratedForUserId === user?.id &&
    isExistingUser;

  const overlays =
    customOverlays !== undefined ? (
      customOverlays
    ) : (
      <>
        <Suspense fallback={null}>
          {isMobile && <MobileNavDrawer />}
          {paletteEverOpened && <CommandPalette />}
          <SubAgentOverlay />
          <PermissionModal />
        </Suspense>
        <DrawerRouterInner />
        <UndoToast />
        {guideOverlay}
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
    return <>{routeFallback}</>;
  }

  const stage = (
    <>
      {!isCommonsPreview && <ConnectionBanner />}
      {!isCommonsPreview && (
        <Suspense fallback={null}>
          <LazyImportProgressBanner />
        </Suspense>
      )}
      {children}
    </>
  );

  const mobileHeader = isMobile ? (
    <Suspense
      fallback={
        <div
          className="mobile-app-bar"
          aria-hidden="true"
          style={{ minHeight: 'calc(env(safe-area-inset-top, 0px) + 60px)' }}
        />
      }
    >
      <LazyMobileAppBar />
    </Suspense>
  ) : null;

  const mobileFooter = isMobile ? (
    <Suspense fallback={null}>
      <LazyMobileBottomBar navigation={navigation} />
    </Suspense>
  ) : null;

  if (commons) {
    return (
      <AppQueryProvider>
        <AppTooltipProvider>
          <div className="flex flex-col h-dvh overflow-hidden">
            {stage}
            {overlays}
          </div>
          <MindExpansionPortalGate />
        </AppTooltipProvider>
      </AppQueryProvider>
    );
  }

  if (shellVersion === 'classic') {
    return (
      <AppQueryProvider>
        <AppTooltipProvider>
          <Suspense fallback={routeFallback}>
            <ClassicShellFrame
              isMobile={isMobile}
              interfaceMode={interfaceMode}
              mobileHeader={mobileHeader}
              overlays={overlays}
            >
              {stage}
            </ClassicShellFrame>
          </Suspense>
          <MindExpansionPortalGate />
        </AppTooltipProvider>
      </AppQueryProvider>
    );
  }

  return (
    <AppQueryProvider>
      <AppTooltipProvider>
        <Suspense fallback={routeFallback}>
          <DesktopShellFrame
            isMobile={isMobile}
            interfaceMode={interfaceMode}
            navigation={navigation}
            sidebar={sidebar}
            mobileHeader={mobileHeader}
            mobileFooter={mobileFooter}
            overlays={overlays}
          >
            {stage}
          </DesktopShellFrame>
        </Suspense>
        <MindExpansionPortalGate />
      </AppTooltipProvider>
    </AppQueryProvider>
  );
}

export function DrawerRouterInner({ children }: { children?: ReactNode } = {}) {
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
    active === 'notifications'
      ? 'Activity'
      : active === 'activity-timeline'
        ? 'Activity timeline'
        : active === 'thread-detail'
          ? 'Thread detail'
          : active === 'memory-detail'
            ? 'Memory detail'
            : active === 'continuity-trace'
              ? 'Continuity Trace'
              : active === 'live-mind'
                ? 'Live mind'
                : active === 'agent-inspector'
                  ? 'Agent inspector'
                  : active === 'agent-dialogue'
                    ? 'Agent dialogue'
                    : active === 'observer'
                      ? 'Observer'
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
      {active !== null &&
        active !== 'notifications' &&
        active !== 'activity-timeline' &&
        active !== 'thread-detail' &&
        active !== 'memory-detail' &&
        active !== 'continuity-trace' &&
        active !== 'live-mind' &&
        active !== 'observer' &&
        active !== 'agent-dialogue' && (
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
