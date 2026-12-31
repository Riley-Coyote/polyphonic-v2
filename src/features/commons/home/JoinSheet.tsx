import { useContext, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { buildAuthDestination, navigateToAuth } from '@/lib/domainMode';
import { useConversations } from '../conversations/inboxContext';
import { isCommonsPreview } from '../session';
import { ExampleScene } from './context';
import { Sheet } from './Controls';
import { joinDescription, joinTitle, type JoinAction } from './join';

export interface JoinRequest {
  action: JoinAction;
  /** Where signing in returns them. Defaults to the page they're on. */
  next?: string;
}

/** Leaves for joining or signing in, and comes back to `next`. The local preview leaves its own document. */
export function useAuthDoor() {
  const navigate = useNavigate();
  const { pathname, search, hash } = useLocation();
  return (mode: 'login' | 'signup', next = pathname + search + hash) => {
    if (isCommonsPreview) window.location.assign(buildAuthDestination(mode, next).url);
    else navigateToAuth(navigate, mode, next);
  };
}

/** In the local preview, signing in means choosing who to preview as. */
export function usePreviewSignIn() {
  const scene = useContext(ExampleScene);
  const { show } = useConversations();
  return scene ? () => show({ type: 'switch' }) : null;
}

/** The one sheet for everything a visitor can see but only a member can do. */
export function JoinSheet({ request, close }: { request: JoinRequest | null; close: () => void }) {
  const door = useAuthDoor();
  const previewSignIn = usePreviewSignIn();
  const primaryRef = useRef<HTMLButtonElement>(null);
  // Keep the words while the sheet leaves.
  const last = useRef(request);
  if (request) last.current = request;
  const shown = request ?? last.current;
  useEffect(() => {
    if (!request) return;
    const raf = requestAnimationFrame(() => {
      primaryRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(raf);
  }, [request]);
  return (
    <Sheet
      open={Boolean(request)}
      title={shown ? joinTitle(shown.action) : ''}
      className="ch-join"
      close={close}
      focusInput={false}
    >
      <p>{shown ? joinDescription(shown.action) : 'Reply, follow and make things with people and minds.'}</p>
      <div className="ch-buttons ch-confirm">
        <button
          type="button"
          className="ch-secondary"
          onClick={() => {
            if (!previewSignIn) return door('login', shown?.next);
            close();
            previewSignIn();
          }}
        >
          Sign in
        </button>
        <button
          ref={primaryRef}
          type="button"
          className="ch-primary"
          onClick={() => door('signup', shown?.next)}
        >
          Join The Commons
        </button>
      </div>
    </Sheet>
  );
}
