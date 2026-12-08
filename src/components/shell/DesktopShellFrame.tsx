import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import '@/styles/shell-frame.css';
import '@/styles/shell-chat.css';
import '@/styles/shell-places.css';
import { useSidebarStore } from '@/stores/sidebarStore';
import { useShellStore } from '@/stores/shellStore';
import { ShellBackdrop } from './ShellBackdrop';
import { ShellLip } from './ShellLip';
import { ShellPlaces } from './ShellPlaces';
import { ShellContextRail } from './ShellContextRail';
import { useShellTabSync } from './useShellTabSync';

interface DesktopShellFrameProps {
  children: React.ReactNode;
  isMobile: boolean;
  interfaceMode: string;
  mobileHeader?: React.ReactNode;
  mobileFooter?: React.ReactNode;
  overlays?: React.ReactNode;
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
}: DesktopShellFrameProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const railOpen = useSidebarStore((s) => s.visible);
  const toggleRail = useSidebarStore((s) => s.toggle);
  const stepHistory = useShellStore((s) => s.stepHistory);
  const historyIndex = useShellStore((s) => s.historyIndex);
  const historyLen = useShellStore((s) => s.historyEntries.length);

  useShellTabSync();

  // Global shell shortcuts matching desktop (adapted cleanly for browser)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inEditable =
        target?.tagName === 'INPUT'
        || target?.tagName === 'TEXTAREA'
        || target?.tagName === 'SELECT'
        || target?.isContentEditable;

      if ((e.metaKey || e.ctrlKey) && e.key === '\\') {
        e.preventDefault();
        toggleRail();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === ',') {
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
        && !e.defaultPrevented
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
  }, [toggleRail, navigate, location.pathname, stepHistory, historyIndex, historyLen]);

  return (
    <div
      className="poly-shell app-shell"
      data-desktop-shell="true"
      data-rail-open={railOpen ? 'true' : 'false'}
      data-mobile={isMobile ? 'true' : undefined}
      data-interface-mode={interfaceMode}
    >
      {!isMobile ? <ShellBackdrop /> : null}
      {!isMobile ? (
        <div className="poly-shell-shadows" aria-hidden="true">
          <div className="poly-shell-shadow-main" />
        </div>
      ) : null}

      {!isMobile ? <ShellLip /> : mobileHeader}

      <div className="poly-shell-row">
        {!isMobile ? <ShellPlaces /> : null}
        <div className="poly-one-card" data-luca-one-card="">
          {!isMobile ? <ShellContextRail /> : null}
          <main className="poly-stage app-main">
            {children}
          </main>
        </div>
      </div>

      {isMobile ? mobileFooter : null}
      {overlays}
    </div>
  );
}
