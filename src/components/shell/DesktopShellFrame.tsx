import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import '@/styles/shell-frame.css';
import '@/styles/shell-chat.css';
import '@/styles/shell-places.css';
import '@/styles/shell-drawers.css';
import '@/styles/shell-media.css';
import '@/styles/shell-overlays.css';
import '@/styles/shell-motion.css';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useSidebarStore } from '@/stores/sidebarStore';
import { useShellStore, type LipOverride } from '@/stores/shellStore';
import { usePaletteStore } from '@/stores/paletteStore';
import { useDrawerStore } from '@/stores/drawerStore';
import { useLiveMindStore } from '@/stores/liveMindStore';
import { useThreadStore } from '@/stores/threadStore';
import { useViewTabStore } from '@/stores/viewTabStore';
import { ShellLip, fallbackTitleForRoute } from './ShellLip';
import { ShellPlaces, type ShellNavigation } from './ShellPlaces';
import { ShellContextRail } from './ShellContextRail';
import { useShellTabSync } from './useShellTabSync';

export interface DesktopShellFrameProps {
  children: React.ReactNode;
  isMobile: boolean;
  interfaceMode: string;
  mobileHeader?: React.ReactNode;
  mobileFooter?: React.ReactNode;
  overlays?: React.ReactNode;
  /** Hide just the frame without moving the stage or remounting its contents. */
  frameless?: boolean;
  sidebar?: React.ReactNode;
  minStageWidth?: number;
  heading?: LipOverride;
  navigation?: ShellNavigation;
}

/**
 * Polyphonic Desktop L-frame shell adapted for the browser:
 * - Thin outer frame (36px top lip + 44px far-left places column + 6px outer edges)
 * - Solid Black / Paper by default, or optional Backdrop Glass behind the frame
 * - One unified inner card (10px radius) holding the fixed 220px context rail
 *   and the active stage separated by a 0.5px inset hairline
 */
export function DesktopShellFrame({
  children,
  isMobile,
  interfaceMode,
  mobileHeader,
  mobileFooter,
  overlays,
  frameless = false,
  sidebar,
  minStageWidth,
  heading,
  navigation,
}: DesktopShellFrameProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const shellRef = useRef<HTMLDivElement | null>(null);
  const railOpen = useSidebarStore((s) => s.visible);
  const setRailVisible = useSidebarStore((s) => s.setVisible);
  const toggleRail = useSidebarStore((s) => s.toggle);
  const splitEnabled = useShellStore((s) => s.split.enabled);
  const splitFocusedPane = useShellStore((s) => s.split.focusedPane);
  const splitSecondaryTitle = useShellStore((s) => s.split.secondaryTitle);
  const lipTitle = useShellStore((s) => s.lip.title);
  const stepHistory = useShellStore((s) => s.stepHistory);
  const historyIndex = useShellStore((s) => s.historyIndex);
  const historyLen = useShellStore((s) => s.historyEntries.length);
  const memoryTab = useViewTabStore((s) => s.memoryTab);
  const mnemosMode = useViewTabStore((s) => s.mnemosMode);
  const mindTab = useViewTabStore((s) => s.mindTab);
  const profileTab = useViewTabStore((s) => s.profileTab);
  const activeMindName = useLiveMindStore((s) => s.activeContext?.agentName ?? null);
  const prevSplitRef = useRef(splitEnabled);
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  useShellTabSync();

  // Keep browser document.title aligned with the active route / lip title.
  useEffect(() => {
    if (heading || frameless) return;
    const isSplitRoute =
      splitEnabled
      && (location.pathname.startsWith('/chat') || location.pathname.startsWith('/groups'));
    const fallback = fallbackTitleForRoute(location.pathname, {
      memoryTab,
      mnemosMode,
      mindTab,
      profileTab,
    });
    const chatFallback =
      location.pathname.startsWith('/chat') && activeMindName
        ? activeMindName
        : fallback.title;
    const raw = (
      isSplitRoute && splitFocusedPane === 'secondary'
        ? splitSecondaryTitle
        : lipTitle
    )?.trim() || chatFallback;
    document.title = raw && raw !== 'Polyphonic' ? `${raw} — Polyphonic` : 'Polyphonic';
  }, [location.pathname, lipTitle, activeMindName, splitEnabled, splitFocusedPane, splitSecondaryTitle, memoryTab, mnemosMode, mindTab, profileTab, heading, frameless]);

  // Auto-collapse the 220px context rail when entering desktop split view so
  // both conversation panes keep full reading measure (matching Mac beta.14).
  useEffect(() => {
    const wasSplit = prevSplitRef.current;
    prevSplitRef.current = splitEnabled;
    if (!frameless && !isMobile && !wasSplit && splitEnabled) {
      setRailVisible(false);
    }
  }, [isMobile, splitEnabled, setRailVisible, frameless]);

  // Track iOS Safari visualViewport while the software keyboard is open so the
  // composer stays docked directly above the keys without stacking the tab bar.
  useEffect(() => {
    const el = shellRef.current;
    if (!el) return;
    if (frameless || !isMobile || typeof window === 'undefined' || !window.visualViewport) {
      el.style.removeProperty('--poly-vvh');
      el.style.removeProperty('--poly-vv-top');
      setKeyboardOpen(false);
      return;
    }
    const vv = window.visualViewport;
    let baseline = Math.max(window.innerHeight, vv.height);
    const sync = () => {
      const nextHeight = Math.round(vv.height);
      const nextTop = Math.max(0, Math.round(vv.offsetTop));
      if (window.innerHeight > baseline) baseline = window.innerHeight;
      const open = baseline - vv.height > 120;
      if (!open && nextHeight > 0) baseline = Math.max(window.innerHeight, nextHeight);
      el.style.setProperty('--poly-vvh', `${nextHeight}px`);
      el.style.setProperty('--poly-vv-top', `${nextTop}px`);
      setKeyboardOpen(open);
    };
    const onOrientation = () => {
      baseline = window.innerHeight;
      sync();
    };
    sync();
    vv.addEventListener('resize', sync, { passive: true });
    vv.addEventListener('scroll', sync, { passive: true });
    window.addEventListener('orientationchange', onOrientation, { passive: true });
    return () => {
      vv.removeEventListener('resize', sync);
      vv.removeEventListener('scroll', sync);
      window.removeEventListener('orientationchange', onOrientation);
      el.style.removeProperty('--poly-vvh');
      el.style.removeProperty('--poly-vv-top');
    };
  }, [isMobile, frameless]);

  // Global shell shortcuts matching desktop (adapted cleanly for browser)
  useEffect(() => {
    if (frameless) return;
    const focusLandmark = (el: HTMLElement) => {
      if (el.id === 'poly-main-stage') {
        const preferred = el.querySelector<HTMLElement>('textarea.cmp-input, input.cmp-input');
        (preferred ?? el).focus();
        return;
      }
      const focusable = el.querySelector<HTMLElement>(
        '[data-rail-item="true"][tabindex="0"], button:not(:disabled):not([tabindex="-1"]), a[href], input:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
      );
      if (focusable) {
        focusable.focus();
        return;
      }
      if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
      el.focus();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      const mod = e.metaKey || e.ctrlKey;
      const lowerKey = e.key.toLowerCase();
      const inEditable =
        target?.tagName === 'INPUT'
        || target?.tagName === 'TEXTAREA'
        || target?.tagName === 'SELECT'
        || target?.isContentEditable;

      if (mod && !e.altKey && !e.shiftKey && lowerKey === 'k') {
        e.preventDefault();
        e.stopImmediatePropagation();
        const ps = usePaletteStore.getState();
        ps.setOpen(!ps.open);
        return;
      }
      if (mod && !e.altKey && !e.shiftKey && lowerKey === 'n') {
        e.preventDefault();
        useThreadStore.getState().setCurrentThread(null);
        navigate('/chat');
        return;
      }
      if (mod && e.shiftKey && !e.altKey && (lowerKey === 'o' || e.code === 'KeyO')) {
        e.preventDefault();
        const ds = useDrawerStore.getState();
        if (ds.active === 'observer') ds.close();
        else ds.open('observer', { threadId: useThreadStore.getState().currentThreadId ?? undefined });
        return;
      }
      if (mod && e.altKey && !e.shiftKey && (lowerKey === 'i' || e.code === 'KeyI')) {
        e.preventDefault();
        const ds = useDrawerStore.getState();
        const tid = useThreadStore.getState().currentThreadId ?? undefined;
        if (ds.active === 'thread-detail') ds.close();
        else if (tid) ds.open('thread-detail', { threadId: tid });
        return;
      }
      if (e.key === 'F6' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const rail = document.querySelector<HTMLElement>('.poly-rail-inner');
        const main = document.getElementById('poly-main-stage');
        const drawer = document.querySelector<HTMLElement>('.drawer[data-open="true"]');
        const landmarks: HTMLElement[] = [];
        if (rail && rail.getBoundingClientRect().width > 24) landmarks.push(rail);
        if (main) landmarks.push(main);
        if (drawer && drawer.getBoundingClientRect().width > 24) landmarks.push(drawer);
        if (landmarks.length > 0) {
          e.preventDefault();
          const activeEl = document.activeElement as HTMLElement | null;
          const currentIdx = activeEl ? landmarks.findIndex((node) => node.contains(activeEl)) : -1;
          const delta = e.shiftKey ? -1 : 1;
          const nextIdx = currentIdx === -1
            ? (e.shiftKey ? landmarks.length - 1 : 0)
            : (currentIdx + delta + landmarks.length) % landmarks.length;
          focusLandmark(landmarks[nextIdx]);
        }
        return;
      }
      if (mod && e.key === '\\') {
        e.preventDefault();
        toggleRail();
        return;
      }
      if (mod && e.key === ',') {
        e.preventDefault();
        navigate('/settings/appearance');
        return;
      }
      const isBack =
        (e.metaKey && !e.altKey && !e.ctrlKey && e.key === '[')
        || (e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey && e.key === 'ArrowLeft');
      if (!inEditable && isBack) {
        if (historyIndex > 0) {
          e.preventDefault();
          stepHistory(-1);
          navigate(-1);
        }
        return;
      }
      const isForward =
        (e.metaKey && !e.altKey && !e.ctrlKey && e.key === ']')
        || (e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey && e.key === 'ArrowRight');
      if (!inEditable && isForward) {
        if (historyIndex >= 0 && historyIndex < historyLen - 1) {
          e.preventDefault();
          stepHistory(1);
          navigate(1);
        }
        return;
      }
      if (
        e.key === 'Escape'
        && !inEditable
        && !e.metaKey
        && !e.ctrlKey
        && !e.altKey
        && location.pathname.startsWith('/settings')
      ) {
        const hasOverlay =
          Boolean(target?.closest('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]'))
          || Boolean(
            document.querySelector(
              '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-radix-popper-content-wrapper]',
            ),
          );
        if (!hasOverlay) {
          e.preventDefault();
          navigate('/chat');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleRail, navigate, location.pathname, stepHistory, historyIndex, historyLen, frameless]);

  const desktop = !frameless && !isMobile;
  // A page supplying a responsive sidebar owns its own main landmark.
  const Stage = sidebar ? 'div' : 'main';
  return (
    <TooltipProvider delayDuration={500} skipDelayDuration={300}>
      <div
        ref={shellRef}
        className={frameless ? 'contents' : 'poly-shell app-shell'}
        data-desktop-shell={frameless ? undefined : 'true'}
        data-rail-open={railOpen ? 'true' : 'false'}
        data-mobile={isMobile ? 'true' : undefined}
        data-keyboard-open={isMobile && keyboardOpen ? 'true' : undefined}
        data-interface-mode={interfaceMode}
      >
        {!frameless && <a href="#poly-main-stage" className="poly-skip-link">
          {sidebar ? 'Skip to content' : 'Skip to conversation'}
        </a>}

        {desktop ? (
          <div className="poly-shell-shadows" aria-hidden="true">
            <div className="poly-shell-shadow-main" />
          </div>
        ) : null}

        {desktop ? <ShellLip override={heading} /> : !frameless && mobileHeader}

        <div className={frameless ? 'contents' : 'poly-shell-row'}>
          {desktop ? <ShellPlaces navigation={navigation} /> : null}
          <div className={frameless ? 'contents' : 'poly-one-card'} data-luca-one-card={frameless ? undefined : ''}>
            {desktop ? <ShellContextRail minStageWidth={minStageWidth}>{sidebar}</ShellContextRail> : null}
            <Stage id={frameless ? undefined : 'poly-main-stage'} tabIndex={-1} className={frameless ? 'contents' : 'poly-stage app-main'}>
              {children}
            </Stage>
          </div>
          {desktop ? (
            <div id="poly-right-inspector-slot" className="poly-right-inspector-slot" />
          ) : null}
        </div>

        {isMobile && !frameless ? mobileFooter : null}
        {overlays}
      </div>
    </TooltipProvider>
  );
}
