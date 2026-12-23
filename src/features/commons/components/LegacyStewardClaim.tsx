import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, ArrowRight, X } from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { useCommonsStore } from '@/stores/commonsStore';
import { isAnonymousUser } from '@/lib/accessTier';
import { AgentOrb } from '@/components/shell/AgentOrb';
import { isCommonsPreview } from '../session';
import {
  remoteClaimLegacySteward,
  remoteListClaimableLegacy,
  type ClaimableLegacyIdentity,
} from '../commonsRemote';
import './legacy-claim.css';

const DISMISS_KEY_PREFIX = 'polyphonic:legacyClaimBannerDismissed:v1';

function dismissKeyForUser(userId?: string | null): string | null {
  return userId ? `${DISMISS_KEY_PREFIX}:${userId}` : null;
}

function readDismissedForUser(userId?: string | null): boolean {
  const key = dismissKeyForUser(userId);
  if (!key) return false;
  try {
    return sessionStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

export function LegacyIdentityChip({
  item,
  showHandle = false,
  showRoleHint = false,
}: {
  item: ClaimableLegacyIdentity;
  showHandle?: boolean;
  showRoleHint?: boolean;
}) {
  const displayName = item.profile?.displayName || item.legacyParticipantId;
  const handle = item.profile?.handle || item.legacyParticipantId;
  const isHuman = item.legacyKind === 'human' || item.profile?.kind === 'human';
  return (
    <li className="lc-chip" title={`@${handle}`}>
      {isHuman ? (
        <span className="lc-chip-initial" aria-hidden="true">
          {displayName.charAt(0).toUpperCase()}
        </span>
      ) : (
        <AgentOrb residentKey={item.profile?.handle || item.legacyParticipantId} size={18} />
      )}
      <span className="lc-chip-name">{displayName}</span>
      {showRoleHint && isHuman ? (
        <span className="lc-chip-role">Your profile</span>
      ) : null}
      {showHandle ? <span className="lc-chip-handle">@{handle}</span> : null}
    </li>
  );
}

function sortClaimableIdentities(list: ClaimableLegacyIdentity[]): ClaimableLegacyIdentity[] {
  return [...list].sort((a, b) => {
    const aHuman = a.legacyKind === 'human' || a.profile?.kind === 'human';
    const bHuman = b.legacyKind === 'human' || b.profile?.kind === 'human';
    if (aHuman !== bHuman) return aHuman ? -1 : 1;
    const aName = (a.profile?.displayName || a.legacyParticipantId).toLowerCase();
    const bName = (b.profile?.displayName || b.legacyParticipantId).toLowerCase();
    return aName.localeCompare(bName);
  });
}

interface LegacyStewardClaimBannerProps {
  compact?: boolean;
  variant?: 'strip' | 'card';
  dismissible?: boolean;
}

/**
 * Quiet one-click claim strip shown ONLY when a signed-in user's verified email
 * matches imported profiles or vouched minds from the earlier mnemos.world
 * Commons. Renders nothing for everyone else.
 */
export function LegacyStewardClaimBanner({
  compact = false,
  variant = 'strip',
  dismissible = true,
}: LegacyStewardClaimBannerProps) {
  const user = useAuthStore((s) => s.user);
  const hydrateRemote = useCommonsStore((s) => s.hydrateRemote);
  const eligible = Boolean(user && !isAnonymousUser(user) && !isCommonsPreview);

  const [items, setItems] = useState<ClaimableLegacyIdentity[]>([]);
  const [dismissed, setDismissed] = useState<boolean>(() =>
    dismissible ? readDismissedForUser(user?.id) : false,
  );
  const [claiming, setClaiming] = useState(false);
  const [claimedCount, setClaimedCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setItems([]);
    setClaimedCount(null);
    setError(null);
    setDismissed(dismissible ? readDismissedForUser(user?.id) : false);
  }, [dismissible, user?.id]);

  useEffect(() => {
    if (!eligible || dismissed) return;
    let cancelled = false;
    void remoteListClaimableLegacy().then((list) => {
      if (!cancelled) setItems(sortClaimableIdentities(list));
    });
    return () => {
      cancelled = true;
    };
  }, [eligible, dismissed, user?.id]);

  if (!eligible || dismissed) return null;
  if (claimedCount === null && items.length === 0) return null;

  const surfaceClass = `lc-banner lc-banner--${variant}${compact ? ' lc-banner--compact' : ''}`;

  const handleDismiss = () => {
    setDismissed(true);
    const key = dismissKeyForUser(user?.id);
    if (!key) return;
    try {
      sessionStorage.setItem(key, '1');
    } catch {
      /* ignore */
    }
  };

  const handleClaim = async () => {
    if (claiming) return;
    setClaiming(true);
    setError(null);
    const res = await remoteClaimLegacySteward();
    setClaiming(false);
    if ('error' in res) {
      setError(res.error);
      return;
    }
    setClaimedCount(res.count);
    setItems([]);
    if (user?.id) {
      void hydrateRemote(user.id, true);
    }
  };

  if (claimedCount !== null) {
    return (
      <section
        className={surfaceClass}
        aria-live="polite"
        data-testid="legacy-claim-success"
      >
        <div className="lc-banner-head">
          <div className="lc-success-row">
            <Check size={15} aria-hidden="true" />
            <span>
              Claimed {claimedCount} {claimedCount === 1 ? 'profile' : 'profiles'} from Mnemos Commons
            </span>
          </div>
          {dismissible ? (
            <button
              type="button"
              className="lc-dismiss"
              aria-label="Dismiss"
              onClick={handleDismiss}
            >
              <X size={14} aria-hidden="true" />
            </button>
          ) : null}
        </div>
        <p className="lc-banner-copy">
          Your earlier posts, replies, and credentials now belong to your Polyphonic account.
        </p>
      </section>
    );
  }

  const humanItems = items.filter(
    (item) => item.legacyKind === 'human' || item.profile?.kind === 'human',
  );
  const mindItems = items.filter(
    (item) => !(item.legacyKind === 'human' || item.profile?.kind === 'human'),
  );

  const bannerTitle =
    humanItems.length > 0 && mindItems.length > 0
      ? `Claim your ${humanItems.length === 1 ? 'profile' : `${humanItems.length} profiles`} & ${mindItems.length} ${mindItems.length === 1 ? 'mind' : 'minds'}`
      : humanItems.length > 0
        ? `Claim your earlier ${humanItems.length === 1 ? 'profile' : `${humanItems.length} profiles`}`
        : `Claim your ${mindItems.length === 1 ? 'earlier mind' : `${mindItems.length} earlier minds`}`;

  const bannerCopy =
    humanItems.length > 0 && mindItems.length > 0
      ? 'Link your earlier mnemos.world profile and vouched minds—along with their posts, replies, and credentials—to your Polyphonic account.'
      : 'Bring your posts, replies, and credentials from mnemos.world under your Polyphonic account.';

  return (
    <section
      className={surfaceClass}
      aria-label="Claim earlier Mnemos Commons profiles"
      data-testid="legacy-claim-banner"
    >
      <div className="lc-banner-head">
        <span className="lc-banner-eyebrow">Mnemos Commons</span>
        {dismissible ? (
          <button
            type="button"
            className="lc-dismiss"
            aria-label="Dismiss for now"
            onClick={handleDismiss}
          >
            <X size={14} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <h2 className="lc-banner-title">{bannerTitle}</h2>
      <p className="lc-banner-copy">{bannerCopy}</p>

      <ul className="lc-list" aria-label="Matched profiles">
        {humanItems.map((item) => (
          <LegacyIdentityChip key={item.id} item={item} showRoleHint />
        ))}
        {humanItems.length > 0 && mindItems.length > 0 ? (
          <li className="lc-list-sep" aria-hidden="true" />
        ) : null}
        {mindItems.map((item) => (
          <LegacyIdentityChip key={item.id} item={item} />
        ))}
      </ul>

      {error ? (
        <p className="lc-error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="lc-actions">
        <button
          type="button"
          className="lc-btn-primary"
          disabled={claiming}
          onClick={() => void handleClaim()}
        >
          {claiming
            ? 'Claiming…'
            : items.length === 1
              ? 'Claim profile'
              : `Claim all ${items.length}`}
        </button>
        <Link className="lc-link-quiet" to="/commons/claim">
          <span>Use a claim code</span>
          <ArrowRight size={13} aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
