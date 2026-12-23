import type { OnboardingIntent, TechnicalComfort } from '@/lib/interfaceMode';
import { useThemeStore } from '@/stores/themeStore';

export type MorphogenesisStage =
  | 'seed'
  | 'intent'
  | 'comfort'
  | 'expectations'
  | 'connect'
  | 'handoff';

export interface MorphogenesisGlyphProps {
  stage: MorphogenesisStage;
  intent?: OnboardingIntent | null;
  comfort?: TechnicalComfort | null;
  /** Number of selected onboarding expectations (0–5) that sprout filaments. */
  branchCount?: number;
  /** Square display size in CSS pixels. */
  size?: number;
  className?: string;
}

const EXPECTATION_RAYS = [
  { angle: -90, len: 21, ctrlAngle: -80 },
  { angle: -18, len: 20, ctrlAngle: -28 },
  { angle: 54, len: 21, ctrlAngle: 44 },
  { angle: 126, len: 20, ctrlAngle: 136 },
  { angle: 198, len: 21, ctrlAngle: 188 },
] as const;

const HANDOFF_STEMS = [
  { angle: -90, len: 22, fork: 24 },
  { angle: -30, len: 21, fork: 22 },
  { angle: 30, len: 22, fork: 24 },
  { angle: 90, len: 21, fork: 22 },
  { angle: 150, len: 22, fork: 24 },
  { angle: 210, len: 21, fork: 22 },
] as const;

const STIPPLE_RING = Array.from({ length: 12 }, (_, i) => {
  const rad = ((i * 30 + 11) * Math.PI) / 180;
  const r = i % 2 === 0 ? 15.5 : 18.2;
  return {
    cx: Number((60 + Math.cos(rad) * r).toFixed(2)),
    cy: Number((60 + Math.sin(rad) * r).toFixed(2)),
    r: i % 3 === 0 ? 1.05 : 0.72,
  };
});

function polar(cx: number, cy: number, deg: number, r: number): [number, number] {
  const rad = (deg * Math.PI) / 180;
  return [cx + Math.cos(rad) * r, cy + Math.sin(rad) * r];
}

/**
 * Pure achromatic vector specimen mark rooted in cellular morphogenesis.
 * Inherits `currentColor` so dark mode reads as silver-on-black dark-field
 * optics and light paper modes read as fine graphite phase-contrast ink.
 */
export function MorphogenesisGlyph({
  stage,
  intent = null,
  comfort = null,
  branchCount = 0,
  size = 88,
  className = '',
}: MorphogenesisGlyphProps) {
  const activeBranches = Math.max(0, Math.min(EXPECTATION_RAYS.length, branchCount));
  const resolvedDark = useThemeStore((s) => s.resolvedDark);

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      aria-hidden="true"
      className={`poly-morph-glyph ${className}`.trim()}
      data-stage={stage}
    >
      {/* Subtle outer optical diffraction ring shared across every stage */}
      <circle
        cx="60"
        cy="60"
        r="50"
        stroke="currentColor"
        strokeOpacity={resolvedDark ? '0.1' : '0.16'}
        strokeWidth="0.75"
        strokeDasharray={stage === 'connect' ? '220 94' : undefined}
        transform={stage === 'connect' ? 'rotate(-36 60 60)' : undefined}
        className="poly-morph-glyph__halo"
        style={{ transition: 'stroke-opacity 180ms ease' }}
      />

      {stage === 'seed' && (
        <g className="poly-morph-glyph__core">
          <path
            d="M60 22 C82 22, 97 38, 96 60 C95 81, 79 97, 59 97 C38 97, 23 80, 24 58 C25 37, 40 22, 60 22 Z"
            stroke="currentColor"
            strokeOpacity="0.52"
            strokeWidth="1.2"
          />
          <path
            d="M60 27.5 C78.5 27.5, 91 41, 90.2 59.8 C89.4 77.6, 76 91.2, 59.2 91.2 C41.8 91.2, 29.2 77, 30 58.6 C30.8 40.8, 43.2 27.5, 60 27.5 Z"
            stroke="currentColor"
            strokeOpacity="0.22"
            strokeWidth="0.85"
          />
          <circle cx="57" cy="61.5" r="14.5" stroke="currentColor" strokeOpacity="0.26" strokeWidth="0.85" />
          <circle cx="58.5" cy="60" r="4.2" fill="currentColor" fillOpacity="0.78" />
          {[0, 90, 180, 270].map((deg) => {
            const [x1, y1] = polar(60, 60, deg, 39);
            const [x2, y2] = polar(60, 60, deg, 45);
            return (
              <line
                key={deg}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke="currentColor"
                strokeOpacity="0.28"
                strokeWidth="0.85"
                strokeLinecap="round"
              />
            );
          })}
        </g>
      )}

      {stage === 'intent' && (
        <g className="poly-morph-glyph__core">
          {intent === 'chat_models' ? (
            <>
              {/* Clean multi-model constellation: frontier nodes in dialogue */}
              <circle cx="60" cy="60" r="31" stroke="currentColor" strokeOpacity="0.22" strokeWidth="0.75" />
              <line x1="60" y1="29" x2="87" y2="60" stroke="currentColor" strokeOpacity="0.18" strokeWidth="0.75" />
              <line x1="87" y1="60" x2="60" y2="91" stroke="currentColor" strokeOpacity="0.18" strokeWidth="0.75" />
              <line x1="60" y1="91" x2="33" y2="60" stroke="currentColor" strokeOpacity="0.18" strokeWidth="0.75" />
              <line x1="33" y1="60" x2="60" y2="29" stroke="currentColor" strokeOpacity="0.18" strokeWidth="0.75" />
              <line x1="33" y1="60" x2="87" y2="60" stroke="currentColor" strokeOpacity="0.12" strokeWidth="0.65" />
              <circle cx="60" cy="29" r="3.4" fill="currentColor" fillOpacity="0.82" />
              <circle cx="87" cy="60" r="3" fill="currentColor" fillOpacity="0.68" />
              <circle cx="60" cy="91" r="2.8" fill="currentColor" fillOpacity="0.56" />
              <circle cx="33" cy="60" r="3" fill="currentColor" fillOpacity="0.68" />
              <circle cx="60" cy="60" r="4.5" stroke="currentColor" strokeOpacity="0.45" strokeWidth="0.9" />
              <circle cx="60" cy="60" r="1.8" fill="currentColor" fillOpacity="0.9" />
            </>
          ) : intent === 'talk_residents' ? (
            <>
              {/* Awake twin presence: Luca and Anima resting in resonance */}
              <circle cx="51" cy="60" r="24" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.05" />
              <circle cx="69" cy="60" r="24" stroke="currentColor" strokeOpacity="0.34" strokeWidth="0.9" />
              <circle cx="48.5" cy="60" r="3.2" fill="currentColor" fillOpacity="0.84" />
              <circle cx="71.5" cy="60" r="2.6" fill="currentColor" fillOpacity="0.58" />
              <circle cx="60" cy="60" r="1.4" fill="currentColor" fillOpacity="0.36" />
            </>
          ) : intent === 'bring_existing' ? (
            <>
              {/* Paired translucent continuity rings nested in alignment */}
              <circle cx="49.5" cy="60" r="27" stroke="currentColor" strokeOpacity="0.48" strokeWidth="1.05" />
              <circle cx="70.5" cy="60" r="27" stroke="currentColor" strokeOpacity="0.48" strokeWidth="1.05" />
              <circle cx="49.5" cy="60" r="21.5" stroke="currentColor" strokeOpacity="0.16" strokeWidth="0.7" />
              <circle cx="70.5" cy="60" r="21.5" stroke="currentColor" strokeOpacity="0.16" strokeWidth="0.7" />
              <line x1="49.5" y1="60" x2="70.5" y2="60" stroke="currentColor" strokeOpacity="0.24" strokeWidth="0.7" />
              <circle cx="47.5" cy="60" r="3" fill="currentColor" fillOpacity="0.52" />
              <circle cx="72.5" cy="60" r="3" fill="currentColor" fillOpacity="0.82" />
              <circle cx="60" cy="60" r="1.4" fill="currentColor" fillOpacity="0.4" />
            </>
          ) : intent === 'explore_first' ? (
            <>
              {/* Serene concentric optical aperture rings */}
              <circle cx="60" cy="60" r="35" stroke="currentColor" strokeOpacity="0.46" strokeWidth="1.05" />
              <circle cx="60" cy="60" r="24.5" stroke="currentColor" strokeOpacity="0.28" strokeWidth="0.8" />
              <circle cx="60" cy="60" r="14" stroke="currentColor" strokeOpacity="0.2" strokeWidth="0.75" />
              <circle cx="60" cy="60" r="3.4" fill="currentColor" fillOpacity="0.72" />
            </>
          ) : (
            <>
              {/* Single nascent cell gathering density toward its first bud */}
              <path
                d="M60 24 C81 24, 95.5 39, 94.5 60 C93.5 80.5, 78.5 95.5, 59 95.5 C39 95.5, 24.5 79.5, 25.5 58.5 C26.5 38.5, 41 24, 60 24 Z"
                stroke="currentColor"
                strokeOpacity="0.5"
                strokeWidth="1.05"
              />
              <path
                d="M60 29 C77.5 29, 90 42, 89 59.5 C88 76.8, 75.2 90, 59.2 90 C42.4 90, 30.2 76.4, 31 58.8 C31.8 42, 43.8 29, 60 29 Z"
                stroke="currentColor"
                strokeOpacity="0.18"
                strokeWidth="0.75"
              />
              {STIPPLE_RING.map((p, idx) => (
                <circle
                  key={idx}
                  cx={p.cx}
                  cy={p.cy}
                  r={p.r}
                  fill="currentColor"
                  fillOpacity="0.28"
                />
              ))}
              <circle cx="58" cy="61" r="10.5" stroke="currentColor" strokeOpacity="0.3" strokeWidth="0.8" />
              <circle cx="59.5" cy="59.5" r="3.8" fill="currentColor" fillOpacity="0.8" />
              {/* Subtle budding crest */}
              <circle cx="81.5" cy="34.5" r="3.2" stroke="currentColor" strokeOpacity="0.4" strokeWidth="0.8" />
            </>
          )}
        </g>
      )}

      {stage === 'comfort' && (
        <g className="poly-morph-glyph__core">
          {comfort === 'low' ? (
            <>
              <circle cx="60" cy="60" r="33" stroke="currentColor" strokeOpacity="0.48" strokeWidth="1.05" />
              <circle cx="60" cy="60" r="27.5" stroke="currentColor" strokeOpacity="0.16" strokeWidth="0.7" />
              <circle cx="60" cy="60" r="4" fill="currentColor" fillOpacity="0.78" />
            </>
          ) : comfort === 'high' ? (
            <>
              {/* Four-cell harmonic rosette enclosed inside an outer hairline membrane */}
              <circle cx="60" cy="60" r="40" stroke="currentColor" strokeOpacity="0.24" strokeWidth="0.8" />
              {[
                [46, 46],
                [74, 46],
                [46, 74],
                [74, 74],
              ].map(([cx, cy], i) => (
                <g key={i}>
                  <circle cx={cx} cy={cy} r="17.5" stroke="currentColor" strokeOpacity="0.46" strokeWidth="0.95" />
                  <circle cx={cx} cy={cy} r="2.6" fill="currentColor" fillOpacity="0.74" />
                </g>
              ))}
              <circle cx="60" cy="60" r="2" fill="currentColor" fillOpacity="0.32" />
            </>
          ) : (
            <>
              {/* Balanced twin daughter cells bridged across a calm cleavage waist */}
              <path
                d="M24 60 C24 41, 39 32, 52 39 C57 41.8, 63 41.8, 68 39 C81 32, 96 41, 96 60 C96 79, 81 88, 68 81 C63 78.2, 57 78.2, 52 81 C39 88, 24 79, 24 60 Z"
                stroke="currentColor"
                strokeOpacity="0.5"
                strokeWidth="1.05"
              />
              <path
                d="M44 60 Q60 51 76 60 M44 60 Q60 69 76 60"
                stroke="currentColor"
                strokeOpacity="0.2"
                strokeWidth="0.7"
              />
              <circle cx="43.5" cy="60" r="9.5" stroke="currentColor" strokeOpacity="0.28" strokeWidth="0.75" />
              <circle cx="76.5" cy="60" r="9.5" stroke="currentColor" strokeOpacity="0.28" strokeWidth="0.75" />
              <circle cx="43.5" cy="60" r="3.1" fill="currentColor" fillOpacity="0.76" />
              <circle cx="76.5" cy="60" r="3.1" fill="currentColor" fillOpacity="0.76" />
            </>
          )}
        </g>
      )}

      {stage === 'expectations' && (
        <g className="poly-morph-glyph__core">
          <circle cx="60" cy="60" r="22" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.05" />
          <circle cx="60" cy="60" r="16.5" stroke="currentColor" strokeOpacity="0.18" strokeWidth="0.7" />
          <circle cx="60" cy="60" r="3.8" fill="currentColor" fillOpacity="0.82" />
          {EXPECTATION_RAYS.map((ray, idx) => {
            const on = idx < activeBranches;
            const [x0, y0] = polar(60, 60, ray.angle, 22);
            const [cx, cy] = polar(60, 60, ray.ctrlAngle, 22 + ray.len * 0.55);
            const [x1, y1] = polar(60, 60, ray.angle, 22 + ray.len);
            const [bx, by] = polar(x1, y1, ray.angle + 30, 6.5);
            const [gx, gy] = polar(x1, y1, ray.angle - 28, 5.5);
            return (
              <g
                key={ray.angle}
                className="poly-morph-glyph__branch"
                style={{ opacity: on ? 1 : 0.14, transition: 'opacity 180ms ease' }}
              >
                <path
                  d={`M${x0.toFixed(1)} ${y0.toFixed(1)} Q${cx.toFixed(1)} ${cy.toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}`}
                  stroke="currentColor"
                  strokeOpacity={on ? '0.62' : '0.45'}
                  strokeWidth={on ? '1.05' : '0.7'}
                  strokeLinecap="round"
                />
                {on && (
                  <>
                    <line
                      x1={x1}
                      y1={y1}
                      x2={bx}
                      y2={by}
                      stroke="currentColor"
                      strokeOpacity="0.34"
                      strokeWidth="0.75"
                      strokeLinecap="round"
                    />
                    <line
                      x1={x1}
                      y1={y1}
                      x2={gx}
                      y2={gy}
                      stroke="currentColor"
                      strokeOpacity="0.28"
                      strokeWidth="0.7"
                      strokeLinecap="round"
                    />
                  </>
                )}
                <circle
                  cx={x1}
                  cy={y1}
                  r={on ? 2.4 : 1.3}
                  fill="currentColor"
                  fillOpacity={on ? '0.82' : '0.4'}
                />
              </g>
            );
          })}
        </g>
      )}

      {stage === 'connect' && (
        <g className="poly-morph-glyph__core">
          <circle cx="46" cy="60" r="22" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.05" />
          <circle cx="46" cy="60" r="16" stroke="currentColor" strokeOpacity="0.18" strokeWidth="0.7" />
          <circle cx="46" cy="60" r="3.6" fill="currentColor" fillOpacity="0.82" />
          {/* Delicate filament bridge extending toward the external model threshold */}
          <path
            d="M68 55 Q79 52 88 57.5 M68 60 L87 60 M68 65 Q79 68 88 62.5"
            stroke="currentColor"
            strokeOpacity="0.36"
            strokeWidth="0.8"
            strokeLinecap="round"
          />
          <circle cx="94" cy="60" r="7.5" stroke="currentColor" strokeOpacity="0.52" strokeWidth="1" />
          <circle cx="94" cy="60" r="2.6" fill="currentColor" fillOpacity="0.82" />
        </g>
      )}

      {stage === 'handoff' && (
        <g className="poly-morph-glyph__core">
          <circle cx="60" cy="60" r="24" stroke="currentColor" strokeOpacity="0.54" strokeWidth="1.1" />
          <circle cx="60" cy="60" r="18" stroke="currentColor" strokeOpacity="0.2" strokeWidth="0.75" />
          <circle cx="60" cy="60" r="10.5" stroke="currentColor" strokeOpacity="0.28" strokeWidth="0.75" />
          <circle cx="60" cy="60" r="4" fill="currentColor" fillOpacity="0.88" />
          {HANDOFF_STEMS.map((stem) => {
            const [x0, y0] = polar(60, 60, stem.angle, 24);
            const [x1, y1] = polar(60, 60, stem.angle, 24 + stem.len * 0.62);
            const [la, lb] = polar(x1, y1, stem.angle - stem.fork, stem.len * 0.42);
            const [ra, rb] = polar(x1, y1, stem.angle + stem.fork, stem.len * 0.42);
            return (
              <g key={stem.angle}>
                <line
                  x1={x0}
                  y1={y0}
                  x2={x1}
                  y2={y1}
                  stroke="currentColor"
                  strokeOpacity="0.48"
                  strokeWidth="0.95"
                  strokeLinecap="round"
                />
                <line
                  x1={x1}
                  y1={y1}
                  x2={la}
                  y2={lb}
                  stroke="currentColor"
                  strokeOpacity="0.32"
                  strokeWidth="0.75"
                  strokeLinecap="round"
                />
                <line
                  x1={x1}
                  y1={y1}
                  x2={ra}
                  y2={rb}
                  stroke="currentColor"
                  strokeOpacity="0.32"
                  strokeWidth="0.75"
                  strokeLinecap="round"
                />
                <circle cx={la} cy={lb} r="1.7" fill="currentColor" fillOpacity="0.7" />
                <circle cx={ra} cy={rb} r="1.7" fill="currentColor" fillOpacity="0.7" />
              </g>
            );
          })}
        </g>
      )}
    </svg>
  );
}

export default MorphogenesisGlyph;
