import { useEffect } from 'react';
import Rail from '@/components/Rail';
import { useSidebarStore } from '@/stores/sidebarStore';
import { shouldDefaultSidebarVisible, type InterfaceMode } from '@/lib/interfaceMode';

export interface ClassicShellFrameProps {
  children: React.ReactNode;
  isMobile: boolean;
  interfaceMode: InterfaceMode;
  mobileHeader?: React.ReactNode;
  overlays?: React.ReactNode;
}

/**
 * Classic Polyphonic shell frame — faithful match to `origin/main`'s AppShell
 * layout wrapping `<Rail />` (or `<MobileAppBar />` on phones), the single
 * inset `.app-main` stage, and global drawers/overlays.
 */
export function ClassicShellFrame({
  children,
  isMobile,
  interfaceMode,
  mobileHeader,
  overlays,
}: ClassicShellFrameProps) {
  const setSidebarVisible = useSidebarStore((s) => s.setVisible);

  useEffect(() => {
    setSidebarVisible(shouldDefaultSidebarVisible(interfaceMode));
  }, [interfaceMode, setSidebarVisible]);

  return (
    <div
      className="app-shell h-screen flex overflow-hidden"
      data-classic-shell="true"
      data-mobile={isMobile ? 'true' : undefined}
      data-interface-mode={interfaceMode}
      style={{ background: 'var(--floor)' }}
    >
      {isMobile ? mobileHeader : <Rail />}
      <main
        className="app-main flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden"
        style={{
          background: 'var(--canvas)',
          border: isMobile ? 'none' : '1px solid var(--border-faint)',
          borderRadius: isMobile ? 0 : 'var(--radius-inset)',
          boxShadow: isMobile ? 'none' : 'var(--shadow-panel), var(--shadow-inset-highlight)',
        }}
      >
        {children}
      </main>
      {overlays}
    </div>
  );
}

export default ClassicShellFrame;
