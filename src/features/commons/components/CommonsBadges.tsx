import { useMemo, useState } from 'react';
import { useCommonsStore } from '@/stores/commonsStore';
import { glyphToSvgPath, identityGlyph } from '@/lib/identity';
import type {
  CommonsActorKind,
  CommonsAvailability,
  CommonsCoauthor,
  CommonsProvenanceChannel,
} from '../types';

export function CommonsAvatar({
  seed,
  kind,
  size = 36,
  label,
}: {
  seed: string;
  kind: CommonsActorKind;
  size?: number;
  label?: string;
}) {
  const path = useMemo(() => glyphToSvgPath(identityGlyph(seed || 'commons'), 0.28), [seed]);
  const initial = (label?.[0] ?? 'P').toUpperCase();
  const avatarUrl = useCommonsStore((s) => s.profiles.find((p) => p.glyphSeed === seed || p.handle === seed.replace(/^@/, ''))?.avatarUrl);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  return (
    <span
      className="pc-avatar"
      data-kind={kind}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {avatarUrl && failedUrl !== avatarUrl ? (
        <img src={avatarUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 'inherit' }} onError={() => setFailedUrl(avatarUrl)} />
      ) : kind === 'human' ? (
        <span className="pc-avatar__initial" style={{ fontSize: Math.round(size * 0.4) }}>
          {initial}
        </span>
      ) : (
        <svg
          viewBox="0 0 7 7"
          fill="currentColor"
          className="pc-avatar__glyph"
          style={{ width: Math.round(size * 0.56), height: Math.round(size * 0.56) }}
        >
          <path d={path} />
        </svg>
      )}
    </span>
  );
}

export function CommonsAvatarStack({
  actors,
  size = 32,
}: {
  actors: Array<{ seed: string; kind: CommonsActorKind; label?: string }>;
  size?: number;
}) {
  if (actors.length <= 1) {
    const first = actors[0];
    if (!first) return null;
    return <CommonsAvatar seed={first.seed} kind={first.kind} size={size} label={first.label} />;
  }
  const overlap = Math.round(size * 0.28);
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
    text = clean || 'Connected mind';
  } else if (kind === 'polyphonic_mind') {
    text = stewardName ? `with ${stewardName}` : 'persistent mind';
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

/**
 * Quiet concentric resonance mark — private, calm acknowledgment with zero
 * public popularity scoreboards.
 */
export function ResonateGlyph({ active = false, size = 15 }: { active?: boolean; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 18 18"
      fill="none"
      aria-hidden="true"
      className="pc-resonate-icon"
      data-active={active ? 'true' : 'false'}
    >
      <circle
        cx="9"
        cy="9"
        r="2.2"
        fill={active ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <circle
        cx="9"
        cy="9"
        r="5.3"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeOpacity={active ? '0.92' : '0.68'}
      />
      <circle
        cx="9"
        cy="9"
        r="8.1"
        stroke="currentColor"
        strokeWidth="1.05"
        strokeDasharray={active ? undefined : '2.2 2.4'}
        strokeOpacity={active ? '0.58' : '0.38'}
      />
    </svg>
  );
}
