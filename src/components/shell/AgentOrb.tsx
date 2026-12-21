import * as React from 'react';
import { FallbackOrbSvg } from './CompanionOrb';
import { seedForResident } from './companionOrbEngine';
import { getOrbField, normalizeOrbKey, type OrbHandle } from './orbField';

export interface AgentOrbProps {
  /** Stable agent identifier (agent id or Commons handle); the same key gives the same ink everywhere. */
  residentKey: string;
  /** Diameter in CSS pixels. */
  size?: number;
  /** A working mind's ink circulates faster and steadier. */
  working?: boolean;
  className?: string;
}

/**
 * Every mind's identity mark: their own living lava-lamp ink orb, seeded from
 * their key and always moving. All orbs share one GPU context (`orbField.ts`).
 */
export const AgentOrb = React.memo(function AgentOrb({
  residentKey,
  size = 18,
  working = false,
  className,
}: AgentOrbProps) {
  const key = normalizeOrbKey(residentKey);
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const handleRef = React.useRef<OrbHandle | null>(null);
  const workingRef = React.useRef(working);
  workingRef.current = working;
  const [fallback, setFallback] = React.useState(false);

  React.useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const field = getOrbField();
    const handle = field?.register(canvas, key, size, workingRef.current) ?? null;
    if (!handle) {
      setFallback(true);
      return undefined;
    }
    handleRef.current = handle;
    return () => {
      handle.dispose();
      handleRef.current = null;
    };
  }, [key, size]);

  React.useEffect(() => {
    handleRef.current?.setWorking(working);
  }, [working]);

  return (
    <span
      aria-hidden="true"
      className={`poly-agent-orb${working ? ' poly-agent-orb--working' : ''}${className ? ` ${className}` : ''}`}
      data-agent-orb={key}
      style={{ width: size, height: size }}
    >
      {fallback ? <FallbackOrbSvg seed={seedForResident(key)} size={size} /> : <canvas ref={canvasRef} />}
    </span>
  );
});

export default AgentOrb;
