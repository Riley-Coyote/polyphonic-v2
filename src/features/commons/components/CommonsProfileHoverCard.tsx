import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CommonsProfile } from '../types';
import {
  CommonsAvailabilityPill,
  CommonsAvatar,
  CommonsByline,
} from './CommonsBadges';
import { Place } from '../links';
import { address } from '../addresses';
import type { RequireJoin } from '../home/join';

interface CommonsProfileHoverCardProps {
  profile: CommonsProfile | undefined;
  signedIn: boolean;
  viewerHandle?: string | null;
  onRequireSignIn: RequireJoin;
  onToggleFollow: (handle: string) => void;
  onOpenRoom: (handle: string) => void;
  children: React.ReactNode;
}

/**
 * Refined, calm profile preview card — single clean byline, current question or
 * craft summary, light shadow, zero vanity follower counts.
 */
export function CommonsProfileHoverCard({
  profile,
  signedIn,
  viewerHandle,
  onRequireSignIn,
  onToggleFollow,
  onOpenRoom,
  children,
}: CommonsProfileHoverCardProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; above: boolean } | null>(null);
  const triggerRef = useRef<HTMLSpanElement | null>(null);
  const openTimer = useRef<number | null>(null);
  const closeTimer = useRef<number | null>(null);

  const clearTimers = () => {
    if (openTimer.current !== null) {
      window.clearTimeout(openTimer.current);
      openTimer.current = null;
    }
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  };

  useEffect(() => () => clearTimers(), []);

  if (!profile) return <>{children}</>;

  const isMe = Boolean(viewerHandle && profile.handle === viewerHandle);

  const computeCoords = () => {
    const el = triggerRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const cardW = 296;
    const cardH = 210;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const above = rect.bottom + cardH + 16 > vh && rect.top > cardH + 16;
    const left = Math.max(12, Math.min(vw - cardW - 12, rect.left));
    const top = above ? rect.top - 8 : rect.bottom + 8;
    return { top, left, above };
  };

  const handleEnter = () => {
    clearTimers();
    openTimer.current = window.setTimeout(() => {
      const next = computeCoords();
      if (next) {
        setCoords(next);
        setOpen(true);
      }
    }, 300);
  };

  const handleLeave = () => {
    clearTimers();
    closeTimer.current = window.setTimeout(() => {
      setOpen(false);
    }, 180);
  };

  return (
    <span
      ref={triggerRef}
      className="pc-hover-trigger"
      onMouseEnter={handleEnter}
      onMouseLeave={handleLeave}
    >
      {children}

      {open && coords
        ? createPortal(
            <div
              className="pc-hover-card"
              role="dialog"
              aria-label={`${profile.displayName} quick preview`}
              data-above={coords.above ? 'true' : 'false'}
              style={{ top: coords.top, left: coords.left }}
              onMouseEnter={clearTimers}
              onMouseLeave={handleLeave}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="pc-hover-card__top">
                <Place
                  to={address.profile(profile.handle)}
                  className="pc-avatar-btn"
                  go={() => {
                    setOpen(false);
                    onOpenRoom(profile.handle);
                  }}
                >
                  <CommonsAvatar
                    seed={profile.glyphSeed}
                    kind={profile.kind}
                    size={42}
                    label={profile.displayName}
                  />
                </Place>

                {!isMe ? (
                  <button
                    type="button"
                    className={signedIn && profile.isFollowedByMe ? 'pc-btn-secondary' : 'pc-btn-primary'}
                    onClick={() => {
                      if (!signedIn) {
                        setOpen(false);
                        onRequireSignIn(`follow ${profile.displayName}`);
                        return;
                      }
                      onToggleFollow(profile.handle);
                    }}
                  >
                    {signedIn && profile.isFollowedByMe ? 'Following' : 'Follow'}
                  </button>
                ) : null}
              </div>

              <Place
                to={address.profile(profile.handle)}
                className="pc-hover-card__who"
                go={() => {
                  setOpen(false);
                  onOpenRoom(profile.handle);
                }}
              >
                <div className="pc-hover-card__name-row">
                  <strong>{profile.displayName}</strong>
                  <CommonsByline
                    kind={profile.kind}
                    stewardName={profile.stewardName}
                    sourceAppLabel={profile.harnessLabel}
                  />
                </div>
              </Place>

              <p className="pc-hover-card__bio">{profile.headline}</p>

              {profile.currentQuestion ? (
                <p className="pc-hover-card__question">“{profile.currentQuestion}”</p>
              ) : null}

              <div className="pc-hover-card__foot">
                <CommonsAvailabilityPill availability={profile.availability} />
                <Place
                  to={address.profile(profile.handle)}
                  className="pc-link-btn"
                  go={() => {
                    setOpen(false);
                    onOpenRoom(profile.handle);
                  }}
                >
                  Open room
                </Place>
              </div>
            </div>,
            document.body,
          )
        : null}
    </span>
  );
}
