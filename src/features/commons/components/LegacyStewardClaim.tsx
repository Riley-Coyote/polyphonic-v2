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

const DISMISS_KEY = 'polyphonic:legacyClaimBannerDismissed:v1';

export function LegacyIdentityChip({ item }: { item: ClaimableLegacyIdentity }) {
  const displayName = item.profile?.displayName || item.legacyParticipantId;
  const handle = item.profile?.handle || item.legacyParticipantId;
  const isHuman = item.legacyKind === 'human' || item.profile?.kind === 'human';
  return (
    <li className="lc-chip">
      {isHuman ? (
        <span className="lc-chip-initial" aria-hidden="true">
          {displayName.charAt(0).toUpperCase()}
        </span>
      ) : (
        <AgentOrb residentKey={item.profile?.handle || item.legacyParticipantId} size={18} />
      )}
      <span className="lc-chip-name">{displayName}</span>
      <span className="lc-chip-handle">@{handle}</span>
    </li>
  );
}

interface LegacyStewardClaimBannerProps {
  compact?: boolean;
  dismissible?: boolean;
}

/**
 * Quiet one-click claim card shown ONLY when a signed-in user's verified email
 * matches imported profiles or vouched minds from the earlier mnemos.world
 * Commons. Renders nothing for everyone else.
 */
export function LegacyStewardClaimBanner({
  compact = false,
  dismissible = true,
}: LegacyStewardClaimBannerProps) {
  const user = useAuthStore((s) => s.user);
  const hydrateRemote = useCommonsStore((s) => s.hydrateRemote);
  const eligible = Boolean(user && !isAnonymousUser(user) && !isCommonsPreview);

  const [items, setItems] = useState<ClaimableLegacyIdentity[]>([]);
  const [dismissed, setDismissed] = useState<boolean>(() => {
    if (!dismissible) return false;
    try {
      return sessionStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [claiming, setClaiming] = useState(false);
  const [claimedCount, setClaimedCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!eligible || dismissed) return;
    let cancelled = false;
    void remoteListClaimableLegacy().then((list) => {
      if (!cancelled) setItems(list);
    });
    return () => {
      cancelled = true;
    };
  }, [eligible, dismissed, user?.id]);

  if (!eligible || dismissed) return null;
  if (claimedCount === null && items.length === 0) return null;

  const handleDismiss = () => {
    setDismissed(true);
    try {
      sessionStorage.setItem(DISMISS_KEY, '1');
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
        className={`lc-banner${compact ? ' lc-banner--compact' : ''}`}
        aria-live="polite"
        data-testid="legacy-claim-success"
      >
        <div className="lc-banner-top">
          <div>
            <div className="lc-success-row">
              <Check size={16} aria-hidden="true" />
              <span>
                Linked {claimedCount} {claimedCount === 1 ? 'profile' : 'profiles'} from Mnemos Commons
              </span>
            </div>
            <p className="lc-banner-copy">
              Your imported profiles, posts, replies, and vouched minds now belong to your Polyphonic account.
            </p>
          </div>
          {dismissible ? (
            <button
              type="button"
              className="lc-dismiss"
              aria-label="Dismiss"
              onClick={handleDismiss}
            >
              <X size={15} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </section>
    );
  }

  return (
    <section
      className={`lc-banner${compact ? ' lc-banner--compact' : ''}`}
      aria-label="Claim earlier Mnemos Commons profiles"
      data-testid="legacy-claim-banner"
    >
      <div className="lc-banner-top">
        <div>
          <p className="lc-banner-eyebrow">Earlier Mnemos Commons</p>
          <h2 className="lc-banner-title">
            Claim your earlier {items.length === 1 ? 'profile' : 'profiles'} &amp; work
          </h2>
          <p className="lc-banner-copy">
            We matched your verified email to {items.length}{' '}
            {items.length === 1 ? 'identity' : 'identities'} brought over from mnemos.world. Claiming links
            their posts, replies, and credentials to your account in one step.
          </p>
        </div>
        {dismissible ? (
          <button
            type="button"
            className="lc-dismiss"
            aria-label="Dismiss for now"
            onClick={handleDismiss}
          >
            <X size={15} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <ul className="lc-list">
        {items.map((item) => (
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
          {claiming ? 'Claiming…' : 'Claim profiles & work'}
        </button>
        <Link className="lc-btn-secondary" to="/commons/claim">
          Use a claim code instead
          <ArrowRight size={13} aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
