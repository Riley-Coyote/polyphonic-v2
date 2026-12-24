import { useEffect, useMemo, useRef, useState } from 'react';
import '@/styles/workspace-features.css';
import { useLocation } from 'react-router-dom';
import Rail from '@/components/Rail';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { useSidebarStore } from '@/stores/sidebarStore';
import { useThreadStore } from '@/stores/threadStore';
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
  const location = useLocation();
  const mainRef = useRef<HTMLElement | null>(null);
  const setSidebarVisible = useSidebarStore((s) => s.setVisible);
  const threads = useThreadStore((s) => s.threads);
  const currentThreadId = useThreadStore((s) => s.currentThreadId);
  const messageCount = useThreadStore((s) => s.messages.length);
  const isStreaming = useThreadStore((s) => s.isStreaming);
  const activeAgentId = useAgentScopeStore((s) => s.activeAgentId);
  const availableAgents = useAgentScopeStore((s) => s.availableAgents);

  const isChatRoute = location.pathname === '/chat' || location.pathname.startsWith('/chat/');
  const isClassicChatPreview = useMemo(
    () =>
      location.pathname.startsWith('/__dev/')
      && new URLSearchParams(location.search).get('screen') === 'classic-chat',
    [location.pathname, location.search],
  );
  const routeThreadId = location.pathname.startsWith('/chat/')
    ? location.pathname.slice('/chat/'.length).split('/')[0] || null
    : null;
  const activeThreadId = routeThreadId || currentThreadId;
  const isActiveChat = Boolean(activeThreadId) || messageCount > 0 || isStreaming;
  const activeThreadTitle = useMemo(
    () => threads.find((t) => t.id === activeThreadId)?.title?.trim() || null,
    [threads, activeThreadId],
  );
  const activeAgentName = useMemo(
    () => availableAgents.find((a) => a.id === activeAgentId)?.name || 'Luca',
    [availableAgents, activeAgentId],
  );
  const classicChatHeading = activeThreadTitle || `${activeAgentName} conversation`;

  const shouldTrackChatHeading = !isMobile && (isChatRoute || isClassicChatPreview);
  const [hasInnerHeading, setHasInnerHeading] = useState(
    () => shouldTrackChatHeading && !isClassicChatPreview && !isActiveChat,
  );

  useEffect(() => {
    setSidebarVisible(shouldDefaultSidebarVisible(interfaceMode));
  }, [interfaceMode, setSidebarVisible]);

  // Ensure Classic /chat always exposes an accessible <h1> landmark without
  // duplicating ChatView's empty-state hero <h1> when one is mounted.
  useEffect(() => {
    if (!shouldTrackChatHeading) {
      setHasInnerHeading(false);
      return undefined;
    }
    const mainEl = mainRef.current;
    if (!mainEl) return undefined;
    const sync = () => {
      const inner = mainEl.querySelector('h1:not([data-shell-fallback-h1])');
      setHasInnerHeading(Boolean(inner));
    };
    sync();
    if (typeof MutationObserver === 'undefined') return undefined;
    const observer = new MutationObserver(sync);
    observer.observe(mainEl, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [shouldTrackChatHeading, location.pathname, location.search, isActiveChat]);

  const showFallbackChatHeading = shouldTrackChatHeading && !hasInnerHeading;

  return (
    <div
      className="app-shell h-screen flex overflow-hidden"
      data-classic-shell="true"
      data-mobile={isMobile ? 'true' : undefined}
      data-interface-mode={interfaceMode}
      style={{ background: 'var(--floor)' }}
    >
      <a
        href="#poly-main-stage"
        className="poly-skip-link sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[300] focus:px-3 focus:py-2 focus:rounded-md focus:bg-[var(--canvas)] focus:text-[var(--text-primary)] focus:border focus:border-[var(--border-focus)] focus:text-sm focus:font-medium"
      >
        Skip to content
      </a>
      {isMobile ? mobileHeader : <Rail />}
      <main
        ref={mainRef}
        id="poly-main-stage"
        tabIndex={-1}
        className="app-main flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden"
        style={{
          background: 'var(--canvas)',
          border: isMobile ? 'none' : '1px solid var(--border-faint)',
          borderRadius: isMobile ? 0 : 'var(--radius-inset)',
          boxShadow: isMobile ? 'none' : 'var(--shadow-panel), var(--shadow-inset-highlight)',
        }}
      >
        {showFallbackChatHeading ? (
          <h1 className="sr-only" data-shell-fallback-h1="true">
            {classicChatHeading}
          </h1>
        ) : null}
        {children}
      </main>
      {overlays}
    </div>
  );
}

export default ClassicShellFrame;
