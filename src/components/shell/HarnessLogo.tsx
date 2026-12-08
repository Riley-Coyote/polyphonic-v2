export type HarnessId =
  | 'claude'
  | 'codex'
  | 'grok'
  | 'gemini'
  | 'antigravity'
  | 'kimi'
  | 'goose'
  | 'hermes'
  | 'openclaw'
  | 'other';

export const HARNESS_LABELS: Record<HarnessId, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  grok: 'Grok',
  gemini: 'Gemini',
  antigravity: 'Antigravity',
  kimi: 'Kimi Code',
  goose: 'Goose',
  hermes: 'Hermes',
  openclaw: 'OpenClaw',
  other: 'Runtime',
};

/** Resolve a canonical HarnessId from any model slug, provider string, or agent label. */
export function harnessIdFromRuntimeId(id: string | null | undefined): HarnessId {
  const normalized = id?.trim().toLowerCase() ?? '';
  if (!normalized) return 'other';
  if (normalized.includes('antigravity') || normalized.includes('agy')) return 'antigravity';
  if (normalized.includes('claude') || normalized.includes('anthropic') || normalized.includes('opus') || normalized.includes('sonnet') || normalized.includes('haiku')) return 'claude';
  if (normalized.includes('codex') || normalized.includes('openai') || normalized.includes('gpt') || normalized.includes('o1') || normalized.includes('o3') || normalized.includes('o4')) return 'codex';
  if (normalized.includes('grok') || normalized.includes('xai') || normalized.includes('x-ai')) return 'grok';
  if (normalized.includes('gemini') || normalized.includes('google')) return 'gemini';
  if (normalized.includes('kimi') || normalized.includes('moonshot')) return 'kimi';
  if (normalized.includes('goose')) return 'goose';
  if (normalized.includes('hermes')) return 'hermes';
  if (normalized.includes('openclaw')) return 'openclaw';
  return 'other';
}

export function harnessHasLogo(harness: HarnessId): boolean {
  return (
    harness === 'claude' ||
    harness === 'codex' ||
    harness === 'grok' ||
    harness === 'gemini' ||
    harness === 'antigravity' ||
    harness === 'kimi'
  );
}

export type HarnessLogoProps = {
  harness: HarnessId;
  /** CSS pixels. Defaults to 12px for inline message author runtime marks. */
  size?: number;
  appearance?: 'monochrome' | 'brand';
  accessibleName?: string;
  decorative?: boolean;
  className?: string;
  testId?: string;
};

/**
 * Crisp inline SVG harness/runtime mark (no external image fetches).
 * Monochrome mode renders in `currentColor` so it follows `[data-luca-shell]`
 * dark and Paper light ink polarity automatically (never bare OS `dark:`).
 */
export function HarnessLogo({
  harness,
  size = 12,
  appearance = 'monochrome',
  accessibleName,
  decorative = true,
  className,
  testId,
}: HarnessLogoProps) {
  const label = accessibleName ?? HARNESS_LABELS[harness];
  const a11y = decorative
    ? ({ 'aria-hidden': true } as const)
    : ({ 'aria-label': label, role: 'img' } as const);

  const brandColor =
    appearance === 'brand'
      ? harness === 'claude'
        ? '#D97757'
        : harness === 'gemini'
          ? '#4E8EF7'
          : undefined
      : undefined;

  const baseClass = `luca-harness-logo${className ? ` ${className}` : ''}`;

  if (harness === 'claude') {
    // 12-ray tapered Anthropic/Claude starburst asterisk matching beta.14 screenshots.
    return (
      <span
        className={baseClass}
        data-harness={harness}
        data-harness-appearance={appearance}
        data-testid={testId}
        style={{ width: size, height: size, color: brandColor }}
        {...a11y}
      >
        <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true">
          <path d="M12 1.8l1.15 7.45 4.8-5.7-2.85 6.95 7.1-2.15-6.1 4.35 6.8 3.05-7.45.25 3.9 6.4-5.9-4.65-.65 7.45-1.15-7.45-4.8 5.7 2.85-6.95-7.1 2.15 6.1-4.35-6.8-3.05 7.45-.25-3.9-6.4 5.9 4.65L12 1.8z" />
        </svg>
      </span>
    );
  }

  if (harness === 'codex') {
    // Interwoven 6-lobe geometric knot mark.
    return (
      <span
        className={baseClass}
        data-harness={harness}
        data-harness-appearance={appearance}
        data-testid={testId}
        style={{ width: size, height: size }}
        {...a11y}
      >
        <svg
          viewBox="0 0 24 24"
          width={size}
          height={size}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.95"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 8.4l3.1 1.8v3.6L12 15.6l-3.1-1.8v-3.6L12 8.4z" />
          <path d="M8.9 10.2V6.6a3.4 3.4 0 0 1 6.1-2.05l2.6 1.5" />
          <path d="M12 8.4l3.1-1.8a3.4 3.4 0 0 1 4.83 4.25v3" />
          <path d="M15.1 10.2l3.1 1.8a3.4 3.4 0 0 1-1.27 6.32l-2.6 1.5" />
          <path d="M15.1 13.8v3.6a3.4 3.4 0 0 1-6.1 2.05l-2.6-1.5" />
          <path d="M12 15.6l-3.1 1.8a3.4 3.4 0 0 1-4.83-4.25v-3" />
          <path d="M8.9 13.8l-3.1-1.8a3.4 3.4 0 0 1 1.27-6.32l2.6-1.5" />
        </svg>
      </span>
    );
  }

  if (harness === 'grok') {
    // Exact canonical grok-mark.svg geometry in currentColor.
    return (
      <span
        className={baseClass}
        data-harness={harness}
        data-harness-appearance={appearance}
        data-testid={testId}
        style={{ width: size, height: size }}
        {...a11y}
      >
        <svg viewBox="40 40 432 432" width={size} height={size} fill="currentColor" aria-hidden="true">
          <path d="M210.484 312.759L343.465 210.383C349.984 205.364 359.302 207.322 362.408 215.117C378.758 256.231 371.454 305.64 338.925 339.563C306.397 373.487 261.137 380.927 219.768 363.983L174.577 385.803C239.394 432.008 318.104 420.581 367.289 369.251C406.303 328.564 418.386 273.104 407.088 223.091L407.19 223.198C390.807 149.726 411.218 120.359 453.03 60.3072C454.02 58.8833 455.01 57.4595 456 56L400.978 113.382V113.204L210.45 312.794" />
          <path d="M183.042 337.641C136.519 291.294 144.54 219.567 184.236 178.203C213.59 147.59 261.683 135.096 303.666 153.464L348.755 131.75C340.632 125.627 330.221 119.042 318.275 114.414C264.277 91.2407 199.63 102.774 155.735 148.516C113.513 192.549 100.236 260.254 123.036 318.027C140.069 361.206 112.148 391.748 84.0229 422.575C74.0561 433.503 64.0553 444.431 56 456L183.007 337.677" />
        </svg>
      </span>
    );
  }

  if (harness === 'antigravity') {
    // Exact canonical antigravity-mark.svg geometry in currentColor.
    return (
      <span
        className={baseClass}
        data-harness={harness}
        data-harness-appearance={appearance}
        data-testid={testId}
        style={{ width: size, height: size }}
        {...a11y}
      >
        <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true">
          <path d="M10.42 4.14A1.75 1.75 0 0 1 13.58 4.14L20.48 18.44A1.75 1.75 0 0 1 17.32 19.96L12.77 10.52Q12 8.93 11.23 10.52L6.68 19.96A1.75 1.75 0 0 1 3.52 18.44Z" />
          <circle cx="12" cy="18.2" r="2.1" />
        </svg>
      </span>
    );
  }

  if (harness === 'gemini') {
    // 4-point concave diamond sparkle.
    return (
      <span
        className={baseClass}
        data-harness={harness}
        data-harness-appearance={appearance}
        data-testid={testId}
        style={{ width: size, height: size, color: brandColor }}
        {...a11y}
      >
        <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true">
          <path d="M12 2C12.85 7.45 16.55 11.15 22 12C16.55 12.85 12.85 16.55 12 22C11.15 16.55 7.45 12.85 2 12C7.45 11.15 11.15 7.45 12 2Z" />
        </svg>
      </span>
    );
  }

  if (harness === 'kimi') {
    // Exact canonical kimi-mark.svg geometry.
    return (
      <span
        className={baseClass}
        data-harness={harness}
        data-harness-appearance={appearance}
        data-testid={testId}
        style={{ width: size, height: size }}
        {...a11y}
      >
        <svg viewBox="0 0 24 25" width={size} height={size} fill="none" aria-hidden="true">
          <path
            d="M21.7202 0.939941C22.9502 0.939941 23.9502 1.93994 23.9502 3.16994C23.9502 4.39994 22.9502 5.39994 21.7202 5.39994H19.7502C19.6002 5.39994 19.4902 5.27994 19.4902 5.13994V3.16994C19.4902 1.93994 20.4902 0.939941 21.7202 0.939941Z"
            fill={appearance === 'brand' ? '#1783FF' : 'currentColor'}
          />
          <path
            d="M9.39 13.9501L17.82 5.59012C17.98 5.43012 17.89 5.12012 17.68 5.12012H13.14C13.14 5.12012 13.04 5.14012 13 5.18012L3.92 14.1901C3.78 14.3301 3.57 14.2101 3.57 13.9801V5.39012C3.57 5.24012 3.47 5.12012 3.35 5.12012H0.219999C0.0999993 5.12012 0 5.24012 0 5.39012V23.9201C0 24.0701 0.0999993 24.1901 0.219999 24.1901H3.35C3.47 24.1901 3.57 24.0701 3.57 23.9201V20.1401C3.57 20.0601 3.6 19.9801 3.65 19.9301L6.47 17.1401C6.54 17.0701 6.63 17.0601 6.71 17.1101L14.24 22.6501C15.47 23.4801 16.85 23.9901 18.25 24.1401C18.37 24.1501 18.48 24.0301 18.48 23.8701V20.3101C18.48 20.1701 18.4 20.0601 18.29 20.0501C17.47 19.9201 16.66 19.6001 15.94 19.1101L9.42 14.3901C9.28 14.3001 9.27 14.0701 9.39 13.9501Z"
            fill="currentColor"
          />
        </svg>
      </span>
    );
  }

  // Quiet monogram fallback for harnesses without dedicated vector marks.
  return (
    <span
      className={baseClass}
      data-harness={harness}
      data-testid={testId}
      style={{
        width: size,
        height: size,
        borderRadius: '28%',
        background: 'hsl(var(--mn-ink) / 0.08)',
      }}
      {...a11y}
    >
      <svg viewBox="0 0 20 20" width={size} height={size} aria-hidden="true">
        <text
          x="10"
          y="10.5"
          textAnchor="middle"
          dominantBaseline="central"
          fill="currentColor"
          fontSize="11"
          fontWeight="500"
        >
          {HARNESS_LABELS[harness].slice(0, 1)}
        </text>
      </svg>
    </span>
  );
}
