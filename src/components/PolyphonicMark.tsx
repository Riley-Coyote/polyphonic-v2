import type { CSSProperties } from 'react';
import markSmallDarkUrl from '@/assets/brand/mark-small-dark.svg';
import markSmallLightUrl from '@/assets/brand/mark-small-light.svg';
import ringDarkUrl from '@/assets/brand/ring-dark.svg';
import ringLightUrl from '@/assets/brand/ring-light.svg';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { useThemeStore } from '@/stores/themeStore';

/**
 * PolyphonicMark — the canonical Polyphonic pulled-ring dusk halo symbol.
 *
 * Uses the canonical vector assets matching Polyphonic iMessage:
 * - Dark mode (and Classic shell): dusk halo bands over a pure `#000000` disc.
 * - Light mode (Paper / Alabaster / Studio Paper): six bright bands over a pure `#ffffff` disc.
 * - Small inline sizes (`<= 22px`) swap to the optical small-size cut so every
 *   band stays distinct beside captions, card eyebrows, and sidebar rails.
 */
export default function PolyphonicMark({
  size = 16,
  strokeWidth: _strokeWidth,
  variant = 'auto',
  className,
  style,
  title,
}: {
  size?: number;
  /** Retained for caller compatibility with the earlier stroked glyph signature. */
  strokeWidth?: number;
  /** Defaults to `'auto'`, tracking the active dark/light palette (Classic stays dark). */
  variant?: 'auto' | 'dark' | 'light';
  className?: string;
  style?: CSSProperties;
  title?: string;
}) {
  void _strokeWidth;
  const resolvedDark = useThemeStore((s) => s.resolvedDark);
  const isClassic = useShellVersionStore((s) => s.version) === 'classic';
  const useDark = variant === 'dark' || (variant === 'auto' && (isClassic || resolvedDark));
  const useOpticalSmall = size <= 22;

  const src = useOpticalSmall
    ? (useDark ? markSmallDarkUrl : markSmallLightUrl)
    : (useDark ? ringDarkUrl : ringLightUrl);

  return (
    <img
      src={src}
      width={size}
      height={size}
      alt={title ?? ''}
      aria-hidden={title ? undefined : true}
      draggable={false}
      decoding="async"
      className={className}
      style={{
        display: 'inline-block',
        width: size,
        height: size,
        flexShrink: 0,
        verticalAlign: 'middle',
        userSelect: 'none',
        ...style,
      }}
    />
  );
}
