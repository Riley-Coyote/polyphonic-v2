import * as React from 'react';
import {
  CompanionOrbRenderer,
  InkSimulation,
  seedForResident,
} from './companionOrbEngine';

export interface CompanionOrbProps {
  /** Resident identifier used to pick the calm droplet starting cycle (`luca` -> 7). */
  residentKey?: string;
  /** Diameter in CSS pixels. Defaults to 44. */
  size?: number;
  /** Gently quickens and steadies thermal ink circulation while a reply is streaming. */
  working?: boolean;
  /** Optional override to lock on a single ray-marched frame. */
  still?: boolean;
  className?: string;
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = React.useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  React.useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return reduced;
}

/** Deterministic static SVG shown only when WebGL 2 is unavailable. */
function FallbackOrbSvg({ seed, size }: { seed: number; size: number }) {
  const uid = React.useId().replace(/[^\w-]/g, '');
  const drops = React.useMemo(() => {
    const sim = new InkSimulation(seed);
    for (let i = 0; i < 40 * 30; i++) sim.step(1 / 30);
    return sim.drops.map((d) => ({
      cx: 50 + d.x * 38,
      cy: 50 - d.y * 38,
      r: d.r * 44,
    }));
  }, [seed]);

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      aria-hidden="true"
      className="poly-companion-orb__fallback"
    >
      <defs>
        <radialGradient id={`orb-bg-${uid}`} cx="44%" cy="32%" r="68%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="72%" stopColor="#eceef2" />
          <stop offset="100%" stopColor="#d4d8df" />
        </radialGradient>
        <clipPath id={`orb-clip-${uid}`}>
          <circle cx="50" cy="50" r="49" />
        </clipPath>
        <filter id={`orb-goo-${uid}`}>
          <feGaussianBlur in="SourceGraphic" stdDeviation="3.4" result="blur" />
          <feColorMatrix
            in="blur"
            values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -10"
          />
        </filter>
      </defs>
      <circle cx="50" cy="50" r="49" fill={`url(#orb-bg-${uid})`} />
      <g clipPath={`url(#orb-clip-${uid})`} filter={`url(#orb-goo-${uid})`} fill="#0a0b0e">
        {drops.map((d, idx) => (
          <circle key={idx} cx={d.cx} cy={d.cy} r={d.r} />
        ))}
      </g>
    </svg>
  );
}

/**
 * Polyphonic's backlit white water-and-ferrofluid-ink Orb rendered with the
 * canonical WebGL 2 lava-lamp shader and physics (`companionOrbEngine.ts`).
 */
export const CompanionOrb = React.memo(function CompanionOrb({
  residentKey = 'luca',
  size = 44,
  working = false,
  still = false,
  className,
}: CompanionOrbProps) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const rendererRef = React.useRef<CompanionOrbRenderer | null>(null);
  const reducedMotion = usePrefersReducedMotion();
  const [fallback, setFallback] = React.useState(false);
  const seed = React.useMemo(() => seedForResident(residentKey), [residentKey]);
  const freeze = still || reducedMotion;

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const renderer = new CompanionOrbRenderer(canvas, { seed, still: freeze });
    rendererRef.current = renderer;
    setFallback(!renderer.supported);
    return () => {
      renderer.stop();
      rendererRef.current = null;
    };
  }, [seed, freeze]);

  React.useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer || !renderer.supported) return;
    if (working) {
      renderer.ink.weather({ pace: 1.5, steady: 0.55, period: 3.6 }, 1.1);
    } else {
      renderer.ink.weather(null, 1.4);
    }
  }, [working]);

  return (
    <span
      className={`poly-companion-orb${working ? ' poly-companion-orb--working' : ''}${className ? ` ${className}` : ''}`}
      style={{ width: size, height: size }}
      data-companion-orb={residentKey}
      aria-hidden="true"
    >
      {fallback ? (
        <FallbackOrbSvg seed={seed} size={size} />
      ) : (
        <canvas
          ref={canvasRef}
          className="poly-companion-orb__canvas"
          width={size * 2}
          height={size * 2}
          aria-hidden="true"
        />
      )}
    </span>
  );
});

export interface CompanionOrbDockProps {
  residentKey?: string;
  name: string;
  working?: boolean;
  compact?: boolean;
  /** Suppress the caption underneath the orb when the bar directly above already shows the same name. */
  hideLabel?: boolean;
  onOpenRoom?: () => void;
}

/**
 * Centered floating companion mark pinned permanently at the top of an active
 * 1:1 conversation while messages glide softly underneath its fade veil.
 */
export const CompanionOrbDock = React.memo(function CompanionOrbDock({
  residentKey = 'luca',
  name,
  working = false,
  compact = false,
  hideLabel = false,
  onOpenRoom,
}: CompanionOrbDockProps) {
  const size = compact ? 38 : 42;
  const content = (
    <>
      <CompanionOrb residentKey={residentKey} size={size} working={working} />
      {hideLabel ? null : <span className="poly-companion-dock__name">{name}</span>}
    </>
  );

  return (
    <div
      className={`poly-companion-dock${compact ? ' poly-companion-dock--compact' : ''}${hideLabel ? ' poly-companion-dock--orb-only' : ''}`}
      data-testid="companion-header"
    >
      {onOpenRoom ? (
        <button
          type="button"
          className="poly-companion-dock__trigger"
          onClick={onOpenRoom}
          aria-label={`Open ${name}’s room`}
        >
          {content}
        </button>
      ) : (
        <div className="poly-companion-dock__trigger poly-companion-dock__trigger--static">
          {content}
        </div>
      )}
    </div>
  );
});

export default CompanionOrb;
