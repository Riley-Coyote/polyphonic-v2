import { useMemo } from 'react';

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

interface AgentFaceProps {
  id: string;
  name?: string;
  size?: number;
  /**
   * Visual role:
   * - `rail`: 18px circular disc in sidebar rails (solid obsidian ink drop for Luca)
   * - `tile`: soft squircle header tile
   * - `hero`: large blinking obsidian eyes drop for the empty chat stage
   * - `inline`: weightless bare glyph with zero circle border beside message author names
   */
  variant?: 'rail' | 'tile' | 'hero' | 'inline';
  /** Accent tint key from agent_configs.avatar_color (used very subtly). */
  tint?: string;
}

/**
 * Quiet, deterministic monochrome-first agent identity mark matching Polyphonic
 * Desktop's 18px rail dendrite discs and Luca's soft circular ink drop.
 */
export function AgentFace({ id, name, size = 18, variant = 'rail' }: AgentFaceProps) {
  const isLuca = id.toLowerCase() === 'luca';
  const branches = useMemo(() => {
    const seed = hashSeed(id || name || 'mind');
    const count = 6 + (seed % 3);
    const items: Array<{ x2: number; y2: number; mx: number; my: number; r: number }> = [];
    for (let i = 0; i < count; i += 1) {
      const s = hashSeed(`${id}:${i}`);
      const angle = (i / count) * Math.PI * 2 + ((s % 100) / 100 - 0.5) * 0.42;
      const len = 4.6 + ((s >> 8) % 100) / 100 * 2.8;
      const x2 = 12 + Math.cos(angle) * len;
      const y2 = 12 + Math.sin(angle) * len;
      const midAngle = angle + (((s >> 16) % 2 === 0 ? 1 : -1) * 0.25);
      const mx = 12 + Math.cos(midAngle) * (len * 0.52);
      const my = 12 + Math.sin(midAngle) * (len * 0.52);
      items.push({ x2, y2, mx, my, r: 0.75 + ((s >> 20) % 10) * 0.06 });
    }
    return items;
  }, [id, name]);

  if (variant === 'hero') {
    return (
      <div
        className="poly-eyes-drop"
        style={{ width: size, height: size }}
        aria-hidden="true"
      >
        <span className="poly-eyes-drop__eye" />
        <span className="poly-eyes-drop__eye" />
      </div>
    );
  }

  if (variant === 'inline') {
    return (
      <span
        aria-hidden="true"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: size,
          height: size,
          flex: 'none',
          color: 'hsl(var(--mn-ink))',
          opacity: isLuca ? 0.82 : 0.58,
        }}
      >
        {isLuca ? (
          <svg viewBox="0 0 24 24" width={size} height={size} fill="none" style={{ opacity: 1 }}>
            <circle cx="12" cy="12" r="9.4" fill="hsl(var(--mn-ink))" opacity="0.86" />
            <rect x="7.1" y="9.8" width="2.7" height="4.8" rx="1.35" fill="hsl(var(--mn-surface))" />
            <rect x="14.2" y="9.8" width="2.7" height="4.8" rx="1.35" fill="hsl(var(--mn-surface))" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" width={size} height={size} fill="none">
            <circle cx="12" cy="12" r="1.5" fill="currentColor" opacity="0.92" />
            {branches.map((b, idx) => (
              <g key={idx}>
                <path
                  d={`M12 12 Q${b.mx.toFixed(1)} ${b.my.toFixed(1)} ${b.x2.toFixed(1)} ${b.y2.toFixed(1)}`}
                  stroke="currentColor"
                  strokeWidth="1.25"
                  strokeLinecap="round"
                  opacity="0.78"
                />
                <circle cx={b.x2} cy={b.y2} r={b.r + 0.1} fill="currentColor" opacity="0.92" />
              </g>
            ))}
          </svg>
        )}
      </span>
    );
  }

  const radius = variant === 'tile' ? Math.round(size * 0.28) : 999;

  return (
    <span
      aria-hidden="true"
      className={isLuca ? 'poly-agent-face--luca' : undefined}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: size,
        height: size,
        borderRadius: radius,
        flex: 'none',
        background: isLuca ? '#0c0d11' : 'hsl(var(--mn-ink) / 0.06)',
        border: isLuca ? 'none' : '0.5px solid hsl(var(--mn-ink) / 0.14)',
        boxShadow: isLuca ? 'inset 0 0.75px 0 rgb(255 255 255 / 0.2), 0 0 0 0.5px hsl(var(--mn-ink) / 0.16)' : undefined,
        color: isLuca ? '#f5f3ee' : 'hsl(var(--mn-ink))',
      }}
    >
      {isLuca ? (
        <svg viewBox="0 0 24 24" width={size * 0.78} height={size * 0.78} fill="currentColor">
          <rect x="6.7" y="9.8" width="2.8" height="4.8" rx="1.4" />
          <rect x="14.5" y="9.8" width="2.8" height="4.8" rx="1.4" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" width={size * 0.84} height={size * 0.84} fill="none">
          <circle cx="12" cy="12" r="1.45" fill="currentColor" opacity="0.92" />
          {branches.map((b, idx) => (
            <g key={idx}>
              <path
                d={`M12 12 Q${b.mx.toFixed(1)} ${b.my.toFixed(1)} ${b.x2.toFixed(1)} ${b.y2.toFixed(1)}`}
                stroke="currentColor"
                strokeWidth="1.05"
                strokeLinecap="round"
                opacity="0.72"
              />
              <circle cx={b.x2} cy={b.y2} r={b.r} fill="currentColor" opacity="0.88" />
            </g>
          ))}
        </svg>
      )}
    </span>
  );
}
