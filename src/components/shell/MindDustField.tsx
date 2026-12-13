import * as React from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuthStore } from '@/stores/authStore';
import { useLiveMindStore } from '@/stores/liveMindStore';
import { useMemoryStore } from '@/stores/memoryStore';
import type { DustAnchorRect, DustLiveSnapshot } from './mindDustEngine';
import { MindLensRenderer } from './mindLensEngine';

const COUNT_CACHE_TTL_MS = 5 * 60_000;
const memoryCountCache = new Map<string, { count: number; at: number }>();
const inflightCountRequests = new Map<string, Promise<number>>();

async function fetchLightweightMemoryCount(userId: string, agentId: string): Promise<number> {
  const key = `${userId}:${agentId}`;
  const cached = memoryCountCache.get(key);
  if (cached && Date.now() - cached.at < COUNT_CACHE_TTL_MS) {
    return cached.count;
  }
  const existing = inflightCountRequests.get(key);
  if (existing) return existing;

  const job = (async () => {
    try {
      const { count, error } = await supabase
        .from('engrams')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('agent_id', agentId)
        .neq('state', 'archived')
        .neq('content_integrity_status', 'rejected')
        .is('content_hidden_at', null);
      if (error || typeof count !== 'number') return cached?.count ?? 0;
      memoryCountCache.set(key, { count, at: Date.now() });
      return count;
    } catch {
      return cached?.count ?? 0;
    } finally {
      inflightCountRequests.delete(key);
    }
  })();

  inflightCountRequests.set(key, job);
  return job;
}

export interface MindDustHandle {
  captureAnchor: () => { rect: DustAnchorRect; snapshot: DustLiveSnapshot } | null;
}

export interface MindDustFieldProps {
  agentId: string;
  /** Circular diameter in CSS pixels. Defaults to 50. */
  size?: number;
  width?: number;
  height?: number;
  working?: boolean;
  hidden?: boolean;
  className?: string;
}

function useIsDarkTheme(): boolean {
  const [dark, setDark] = React.useState(() => {
    if (typeof document === 'undefined') return true;
    return document.documentElement.classList.contains('dark');
  });

  React.useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const read = () => setDark(document.documentElement.classList.contains('dark'));
    read();
    const obs = new MutationObserver(read);
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme'],
    });
    return () => obs.disconnect();
  }, []);

  return dark;
}

function useReducedMotion(): boolean {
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

/**
 * Self-contained circular watch-crystal Mind Lens with live Synaptic Lightning,
 * rim refraction, distinct recall vs. memory-formation signatures, lived-in
 * afterglow, mind maturation density, and microscope-rack hover focus.
 */
export const MindDustField = React.forwardRef<MindDustHandle, MindDustFieldProps>(
  function MindDustField(
    { agentId, size, width, height, working = false, hidden = false, className },
    ref,
  ) {
    const diameter = size ?? width ?? height ?? 50;
    const canvasRef = React.useRef<HTMLCanvasElement>(null);
    const rendererRef = React.useRef<MindLensRenderer | null>(null);
    const dark = useIsDarkTheme();
    const reducedMotion = useReducedMotion();

    const user = useAuthStore((s) => s.user);
    const loadedKey = useMemoryStore((s) => s.loadedKey);
    const loadedCount = useMemoryStore((s) => {
      if (!user?.id || s.loadedKey !== `${user.id}:${agentId}`) return null;
      let n = 0;
      for (const e of s.engrams) {
        if (
          (e.agent_id || 'luca') === agentId &&
          e.state !== 'archived' &&
          e.content_integrity_status !== 'rejected'
        ) {
          n += 1;
        }
      }
      return n;
    });

    const latestBurst = useLiveMindStore((s) => s.latestBurst);
    const waveSeq = useLiveMindStore((s) => s.waveSeq);

    const [fetchedCount, setFetchedCount] = React.useState<number>(() => {
      if (!user?.id) return 0;
      return memoryCountCache.get(`${user.id}:${agentId}`)?.count ?? 0;
    });

    // Lightweight HEAD count query (0 bytes payload) — never triggers the full
    // multi-megabyte `memoryStore.loadAll()` dump on chat screens.
    React.useEffect(() => {
      if (!user?.id) return;
      const key = `${user.id}:${agentId}`;
      if (loadedKey === key && loadedCount !== null) {
        memoryCountCache.set(key, { count: loadedCount, at: Date.now() });
        setFetchedCount(loadedCount);
        return;
      }
      const cached = memoryCountCache.get(key);
      if (cached && Date.now() - cached.at < COUNT_CACHE_TTL_MS) {
        setFetchedCount(cached.count);
        return;
      }
      let cancelled = false;
      void fetchLightweightMemoryCount(user.id, agentId).then((count) => {
        if (!cancelled) setFetchedCount(count);
      });
      return () => {
        cancelled = true;
      };
    }, [user?.id, agentId, loadedKey, loadedCount]);

    const memoryCount = loadedCount ?? fetchedCount;

    React.useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return undefined;
      const renderer = new MindLensRenderer(canvas, {
        dark,
        working,
        reducedMotion,
        profile: { agentId, memoryCount },
      });
      rendererRef.current = renderer;
      return () => {
        renderer.stop();
        rendererRef.current = null;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    React.useEffect(() => {
      rendererRef.current?.setProfile({ agentId, memoryCount });
    }, [agentId, memoryCount]);

    React.useEffect(() => {
      rendererRef.current?.setTheme(dark);
    }, [dark]);

    React.useEffect(() => {
      rendererRef.current?.setWorking(working);
    }, [working]);

    React.useEffect(() => {
      rendererRef.current?.setReducedMotion(reducedMotion);
    }, [reducedMotion]);

    const lastTriggeredWaveRef = React.useRef<number>(waveSeq);

    // Fire distinct real electrical signatures on recall, replay, and newly formed memories.
    React.useEffect(() => {
      if (waveSeq === lastTriggeredWaveRef.current) return;
      if (!latestBurst || latestBurst.agentId !== agentId || !latestBurst.animate) return;
      const renderer = rendererRef.current;
      if (!renderer) return;
      lastTriggeredWaveRef.current = waveSeq;

      if (latestBurst.kind === 'kept') {
        renderer.triggerMemoryBorn(latestBurst.key, 0.98);
        return;
      }

      if (latestBurst.items.length > 0) {
        renderer.triggerRecall(latestBurst.items, latestBurst.kind === 'replay' ? 0.96 : 0.92);
      }
      if (latestBurst.writes.length > 0) {
        const timerId = window.setTimeout(() => {
          rendererRef.current?.triggerMemoryBorn(`${latestBurst.key}:write`, 0.94);
        }, 320);
        return () => window.clearTimeout(timerId);
      }
    }, [latestBurst, waveSeq, agentId]);

    React.useImperativeHandle(ref, () => ({
      captureAnchor: () => {
        const el = canvasRef.current;
        const renderer = rendererRef.current;
        if (!el || !renderer) return null;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return null;
        return {
          rect: { left: r.left, top: r.top, width: r.width, height: r.height },
          snapshot: renderer.getSnapshot(),
        };
      },
    }));

    return (
      <span
        className={`poly-mind-dust${working ? ' poly-mind-dust--working' : ''}${hidden ? ' poly-mind-dust--hidden' : ''}${className ? ` ${className}` : ''}`}
        style={{ width: diameter, height: diameter }}
        data-mind-dust={agentId}
        data-testid="mind-dust-field"
        aria-hidden="true"
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;
          const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
          rendererRef.current?.setPointerParallax(nx, ny, true);
        }}
        onPointerLeave={() => rendererRef.current?.setPointerParallax(0, 0, false)}
      >
        <canvas
          ref={canvasRef}
          className="poly-mind-dust__canvas"
          aria-hidden="true"
        />
      </span>
    );
  },
);

export default MindDustField;
