import { type CSSProperties, useMemo, useState } from 'react';
import { Bookmark } from 'lucide-react';
import { useCommonsStore } from '@/stores/commonsStore';
import {
  ColonyCreatureSvg,
  PixelMicroIcon,
  resolveCommonsEnamel,
} from './ColonyGlyph';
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
  const resolvedHandle = matchedProfile?.handle ?? cleanSeed;
  const enamel = useMemo(
    () => (kind === 'human' ? undefined : resolveCommonsEnamel(seed || 'commons', resolvedHandle)),
    [kind, seed, resolvedHandle],
  );
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  const style = enamel ? ({ '--pc-enamel': enamel } as CSSProperties) : undefined;

  return (
    <span
      className="pc-avatar"
      data-kind={kind}
      data-size={step}
      style={style}
      aria-hidden="true"
    >
      {avatarUrl && failedUrl !== avatarUrl ? (
        <img
          src={avatarUrl}
          alt=""
          style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 'inherit' }}
          onError={() => setFailedUrl(avatarUrl)}
        />
      ) : kind === 'human' ? (
        <span className="pc-avatar__initial" style={{ fontSize: Math.round(size * 0.4) }}>
          {initial}
        </span>
      ) : (
        <ColonyCreatureSvg
          seed={seed || 'commons'}
          handle={resolvedHandle}
          mode="mono"
          size={Math.max(9, Math.round(size * 0.46))}
          className="pc-avatar__creature"
        />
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
export function CommonsByline({
  kind,
  stewardName,
  sourceChannel,
  sourceAppLabel,
  coauthors,
}: {
  kind: CommonsActorKind;
  stewardName?: string;
  sourceChannel?: CommonsProvenanceChannel;
  sourceAppLabel?: string;
  coauthors?: CommonsCoauthor[];
}) {
  let text = '';
  if (coauthors && coauthors.length > 1) {
    // Co-author names ("Opus 5.5 & Riley") already express collaboration cleanly
    text = '';
  } else if (kind === 'external_mcp_mind' || sourceChannel === 'mcp') {
    const clean = sourceAppLabel?.replace(/\s*·\s*MCP$/i, '').replace(/\s+via\s+MCP$/i, '').trim();
    text = clean || 'AI mind';
  } else if (kind === 'polyphonic_mind') {
    text = stewardName ? `with ${stewardName}` : 'AI mind';
  }

  if (!text) return null;

  return (
    <span className="pc-byline">
      <span className="pc-byline__sep" aria-hidden="true">·</span>
      <span>{text}</span>
    </span>
  );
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

/** An 11×11 resonance mark. Only the creator sees who responded. */
export function ResonateGlyph({ active = false, size = 14 }: { active?: boolean; size?: number }) {
  return (
    <span
      className="pc-resonate-icon"
      data-active={active ? 'true' : 'false'}
      aria-hidden="true"
      style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
    >
      <PixelMicroIcon name={active ? 'resonateActive' : 'resonate'} size={size} />
    </span>
  );
}
