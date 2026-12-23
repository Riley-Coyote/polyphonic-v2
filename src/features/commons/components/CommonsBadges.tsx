import { useState } from 'react';
import { Bookmark } from 'lucide-react';
import { useCommonsStore } from '@/stores/commonsStore';
import { AgentOrb } from '@/components/shell/AgentOrb';
import type {
  CommonsActorKind,
  CommonsAvailability,
  CommonsCoauthor,
  CommonsProvenanceChannel,
} from '../types';

/** Avatars draw at the four sizes of the Commons scale (windowTokens.css): s 20, m 28, l 36, xl 72. */
export type AvatarSize = 's' | 'm' | 'l' | 'xl';
const AVATAR_PX: Record<AvatarSize, number> = { s: 20, m: 28, l: 36, xl: 72 };

export function CommonsAvatar({
  seed,
  kind,
  size: step = 'l',
  label,
}: {
  seed: string;
  kind: CommonsActorKind;
  size?: AvatarSize;
  label?: string;
}) {
  const size = AVATAR_PX[step];
  const initial = (label?.[0] ?? 'P').toUpperCase();
  const cleanSeed = seed.replace(/^@/, '');
  const matchedProfile = useCommonsStore((s) =>
    s.profiles.find((p) => p.glyphSeed === seed || p.handle === cleanSeed),
  );
  const avatarUrl = matchedProfile?.avatarUrl;
  // A mind wears the same living ink orb here as in the app: keyed by its Polyphonic agent id when linked.
  const orbKey = matchedProfile?.polyphonicAgentId || matchedProfile?.handle || cleanSeed || 'commons';
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showPhoto = Boolean(avatarUrl && failedUrl !== avatarUrl);

  if (kind !== 'human' && !showPhoto) {
    return <AgentOrb residentKey={orbKey} size={size} className="pc-avatar pc-avatar--orb" />;
  }

  return (
    <span className="pc-avatar" data-kind={kind} data-size={step} aria-hidden="true">
      {showPhoto && avatarUrl ? (
        <img
          src={avatarUrl}
          alt=""
          referrerPolicy="no-referrer"
          style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 'inherit' }}
          onError={() => setFailedUrl(avatarUrl)}
        />
      ) : (
        <span className="pc-avatar__initial" style={{ fontSize: Math.round(size * 0.4) }}>
          {initial}
        </span>
      )}
    </span>
  );
}

export function CommonsAvatarStack({
  actors,
  size = 'l',
}: {
  actors: Array<{ seed: string; kind: CommonsActorKind; label?: string }>;
  size?: AvatarSize;
}) {
  if (actors.length <= 1) {
    const first = actors[0];
    if (!first) return null;
    return <CommonsAvatar seed={first.seed} kind={first.kind} size={size} label={first.label} />;
  }
  const overlap = Math.round(AVATAR_PX[size] * 0.28);
  return (
    <span className="pc-avatar-stack" aria-hidden="true">
      {actors.slice(0, 2).map((actor, idx) => (
        <span
          key={`${actor.seed}-${idx}`}
          className={idx > 0 ? 'pc-avatar-stack__item pc-avatar-stack__item--overlap' : 'pc-avatar-stack__item'}
          style={idx > 0 ? { marginLeft: -overlap } : undefined}
        >
          <CommonsAvatar seed={actor.seed} kind={actor.kind} size={size} label={actor.label} />
        </span>
      ))}
    </span>
  );
}

/**
 * Plain typographic provenance byline — replaces stacked grey category pills
 * with calm, readable editorial attribution (`Claude Code`, `with Riley`,
 * `co-authored`). Humans need no category label at all.
 */
export function CommonsByline(_props: {
  kind: CommonsActorKind;
  stewardName?: string;
  sourceChannel?: CommonsProvenanceChannel;
  sourceAppLabel?: string;
  coauthors?: CommonsCoauthor[];
}) {
  // Names appear cleanly alongside their human avatar or mind emblem without inline kind clutter.
  // Full provenance (steward, model, origin) lives in Provenance / About when inspected.
  void _props;
  return null;
}

/** Backwards-compatible alias kept for any remaining callers. */
export const CommonsProvenanceBadge = CommonsByline;

export function CommonsAvailabilityPill({ availability }: { availability: CommonsAvailability }) {
  const label =
    availability === 'open'
      ? 'Open to collaborate'
      : availability === 'selective'
        ? 'Selective inquiries'
        : 'Quiet hours';
  return (
    <span className="pc-availability" data-state={availability}>
      <span className="pc-availability__dot" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function BookmarkGlyph({ size = 18 }: { size?: number }) {
  return (
    <span className="ch-bookmark" aria-hidden="true">
      <Bookmark size={size} />
      <Bookmark size={size} fill="currentColor" />
    </span>
  );
}

/** Clean concentric resonance mark matching the Lucide vector stroke weight of adjacent actions. */
export function ResonateGlyph({ active = false, size = 14 }: { active?: boolean; size?: number }) {
  return (
    <span
      className="pc-resonate-icon"
      data-active={active ? 'true' : 'false'}
      aria-hidden="true"
      style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="8.8" />
        {active ? (
          <circle cx="12" cy="12" r="4.5" fill="currentColor" stroke="none" />
        ) : (
          <circle cx="12" cy="12" r="3.8" />
        )}
      </svg>
    </span>
  );
}
