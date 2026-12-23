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

interface OrbFieldHostInternals {
  host?: unknown;
  lost?: unknown;
}

function getSharedHostCanvas(field: unknown): HTMLCanvasElement | null {
  if (!field || typeof field !== 'object') return null;
  const candidate = (field as OrbFieldHostInternals).host;
  return candidate instanceof HTMLCanvasElement ? candidate : null;
}

function isSharedHostLost(field: unknown): boolean {
  if (!field || typeof field !== 'object') return false;
  return (field as OrbFieldHostInternals).lost === true;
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
  const seed = React.useMemo(() => seedForResident(key), [key]);
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const handleRef = React.useRef<OrbHandle | null>(null);
  const workingRef = React.useRef(working);
  workingRef.current = working;
  const [unsupported, setUnsupported] = React.useState(false);
  const [contextLost, setContextLost] = React.useState(false);
  const [restoreSeq, setRestoreSeq] = React.useState(0);

  React.useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || unsupported) return undefined;

    const field = getOrbField();
    if (!field || !field.supported) {
      setUnsupported(true);
      return undefined;
    }

    const host = getSharedHostCanvas(field);
    const initiallyLost = isSharedHostLost(field);
    setContextLost(initiallyLost);

    let handle: OrbHandle | null = null;
    try {
      handle = field.register(canvas, key, size, workingRef.current);
    } catch {
      handle = null;
    }
    if (!handle) {
      setUnsupported(true);
      return undefined;
    }
    handleRef.current = handle;

    const handleContextLost = (ev: Event) => {
      ev.preventDefault();
      setContextLost(true);
    };

    const handleHostRestored = () => {
      if (isSharedHostLost(field)) {
        setContextLost(true);
        return;
      }
      setContextLost(false);
    };

    const handleCanvasRestored = () => {
      setContextLost(false);
      setRestoreSeq((n) => n + 1);
    };

    canvas.addEventListener('webglcontextlost', handleContextLost);
    canvas.addEventListener('webglcontextrestored', handleCanvasRestored);
    canvas.addEventListener('contextlost', handleContextLost);
    canvas.addEventListener('contextrestored', handleCanvasRestored);
    if (host && host !== canvas) {
      host.addEventListener('webglcontextlost', handleContextLost);
      host.addEventListener('webglcontextrestored', handleHostRestored);
    }

    return () => {
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleCanvasRestored);
      canvas.removeEventListener('contextlost', handleContextLost);
      canvas.removeEventListener('contextrestored', handleCanvasRestored);
      if (host && host !== canvas) {
        host.removeEventListener('webglcontextlost', handleContextLost);
        host.removeEventListener('webglcontextrestored', handleHostRestored);
      }
      handle.dispose();
      handleRef.current = null;
    };
  }, [key, size, unsupported, restoreSeq]);

  React.useEffect(() => {
    handleRef.current?.setWorking(working);
  }, [working]);

  const showFallback = unsupported || contextLost;

  return (
    <span
      aria-hidden="true"
      className={`poly-agent-orb${working ? ' poly-agent-orb--working' : ''}${className ? ` ${className}` : ''}`}
      data-agent-orb={key}
      style={{ width: size, height: size }}
    >
      {showFallback ? <FallbackOrbSvg seed={seed} size={size} /> : null}
      {unsupported ? null : (
        <canvas
          ref={canvasRef}
          style={contextLost ? { display: 'none' } : undefined}
        />
      )}
    </span>
  );
});

export default AgentOrb;
