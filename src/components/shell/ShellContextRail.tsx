import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useSidebarStore } from '@/stores/sidebarStore';
import { resolveShellPlace, useShellStore } from '@/stores/shellStore';
import { ChatsRail } from './rails/ChatsRail';
import { AgentsRail } from './rails/AgentsRail';
import { MemoryRail } from './rails/MemoryRail';
import { ResearchRail } from './rails/ResearchRail';
import { ProfileRail } from './rails/ProfileRail';
import { SettingsRail } from './rails/SettingsRail';

function renderRailForPlace(pathname: string) {
  const place = resolveShellPlace(pathname);
  switch (place) {
    case 'agents':
      return <AgentsRail />;
    case 'memory':
      return <MemoryRail />;
    case 'research':
      return <ResearchRail />;
    case 'profile':
      return <ProfileRail />;
    case 'settings':
      return <SettingsRail />;
    case 'chats':
    default:
      return <ChatsRail />;
  }
}

/**
 * Fixed 220px context rail sitting transparently on the left of the shared
 * one-card surface, divided by a 0.5px inset hairline. Collapses inward over
 * 460ms (rows clipped, never reflowed) and peeks smoothly on left-edge hover.
 */
export function ShellContextRail() {
  const location = useLocation();
  const open = useSidebarStore((s) => s.visible);
  const peeking = useShellStore((s) => s.railPeeking);
  const setPeeking = useShellStore((s) => s.setRailPeeking);
  const leaveTimer = useRef<number | null>(null);
  const asideRef = useRef<HTMLElement>(null);
  const hidden = !open && !peeking;

  useEffect(() => {
    const el = asideRef.current;
    if (!el) return;
    if (hidden) el.setAttribute('inert', '');
    else el.removeAttribute('inert');
  }, [hidden]);

  useEffect(() => {
    if (open && peeking) setPeeking(false);
  }, [open, peeking, setPeeking]);

  useEffect(() => () => {
    if (leaveTimer.current !== null) window.clearTimeout(leaveTimer.current);
  }, []);

  const scheduleClosePeek = () => {
    if (leaveTimer.current !== null) window.clearTimeout(leaveTimer.current);
    leaveTimer.current = window.setTimeout(() => setPeeking(false), 220);
  };

  const cancelClosePeek = () => {
    if (leaveTimer.current !== null) {
      window.clearTimeout(leaveTimer.current);
      leaveTimer.current = null;
    }
  };

  return (
    <>
      {!open && !peeking ? (
        <div
          className="poly-rail-peek-zone"
          aria-hidden="true"
          onPointerEnter={() => {
            cancelClosePeek();
            setPeeking(true);
          }}
        />
      ) : null}

      <aside
        ref={asideRef}
        className="poly-rail-slot"
        data-open={open ? 'true' : 'false'}
        data-peek={!open && peeking ? 'true' : undefined}
        aria-label="Section sidebar"
        aria-hidden={hidden ? true : undefined}
        onPointerEnter={cancelClosePeek}
        onPointerLeave={() => {
          if (!open && peeking) scheduleClosePeek();
        }}
      >
        <div className="poly-rail-inner">
          {renderRailForPlace(location.pathname)}
        </div>
      </aside>
    </>
  );
}
