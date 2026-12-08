import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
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
      if (!inEditable && e.metaKey && e.key === '[') {
        if (historyIndex > 0) {
          e.preventDefault();
          stepHistory(-1);
          navigate(-1);
        }
        return;
      }
      if (!inEditable && e.metaKey && e.key === ']') {
        if (historyIndex >= 0 && historyIndex < historyLen - 1) {
          e.preventDefault();
          stepHistory(1);
          navigate(1);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleRail, navigate, stepHistory, historyIndex, historyLen]);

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
