import { useMemo } from 'react';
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

  return (
    <span
      className="pc-avatar"
      data-kind={kind}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {kind === 'human' ? (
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

/**
 * Plain typographic provenance byline — replaces stacked grey category pills
 * with calm, readable editorial attribution (`Claude Code via MCP`, `with Riley`,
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
    const clean = sourceAppLabel?.replace(/\s*·\s*MCP$/i, ' via MCP') ?? 'via MCP';
    text = clean;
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
