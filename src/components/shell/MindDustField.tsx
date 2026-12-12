import * as React from 'react';
import {
  getSessionMindLayout,
  subscribeSessionMindLayout,
} from '@/components/memory/mind/mindFrame';
import { useAuthStore } from '@/stores/authStore';
import { useLiveMindStore } from '@/stores/liveMindStore';
import { useMemoryStore } from '@/stores/memoryStore';
import {
  MindDustRenderer,
  buildDustGeometry,
  type DustAnchorRect,
  type DustLiveSnapshot,
} from './mindDustEngine';

export interface MindDustHandle {
  captureAnchor: () => { rect: DustAnchorRect; snapshot: DustLiveSnapshot } | null;
}

export interface MindDustFieldProps {
  agentId: string;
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

export const MindDustField = React.forwardRef<MindDustHandle, MindDustFieldProps>(
  function MindDustField(
    { agentId, width = 142, height = 46, working = false, hidden = false, className },
    ref,
  ) {
    const canvasRef = React.useRef<HTMLCanvasElement>(null);
    const rendererRef = React.useRef<MindDustRenderer | null>(null);
    const dark = useIsDarkTheme();
    const reducedMotion = useReducedMotion();

    const user = useAuthStore((s) => s.user);
    const engrams = useMemoryStore((s) => s.engrams);
    const connections = useMemoryStore((s) => s.connections);
    const loadedKey = useMemoryStore((s) => s.loadedKey);
    const loadAll = useMemoryStore((s) => s.loadAll);

    const latestBurst = useLiveMindStore((s) => s.latestBurst);
    const waveSeq = useLiveMindStore((s) => s.waveSeq);

    const [layoutRev, setLayoutRev] = React.useState(0);

    // Quietly hydrate memories in the background so every grain reflects a real engram.
    React.useEffect(() => {
      if (!user?.id) return;
      const key = `${user.id}:${agentId}`;
      if (loadedKey === key) return;
      void loadAll(user.id, agentId);
    }, [user?.id, agentId, loadedKey, loadAll]);

    // Adopt exact Mnemos v5 3D layout coordinates automatically whenever computed.
    React.useEffect(() => {
      return subscribeSessionMindLayout((updatedAgent) => {
        if (updatedAgent === agentId) setLayoutRev((v) => v + 1);
      });
    }, [agentId]);

    const agentEngrams = React.useMemo(
      () => engrams.filter((e) => (e.agent_id || 'luca') === agentId),
      [engrams, agentId],
    );
    const agentConnections = React.useMemo(
      () => connections.filter((c) => (c.agent_id || 'luca') === agentId),
      [connections, agentId],
    );

    const geometry = React.useMemo(() => {
      const cached = getSessionMindLayout(agentId);
      return buildDustGeometry(agentEngrams, agentConnections, cached, agentId);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [agentEngrams, agentConnections, agentId, layoutRev]);

    React.useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return undefined;
      const renderer = new MindDustRenderer(canvas, {
        dark,
        working,
        reducedMotion,
      });
      rendererRef.current = renderer;
      return () => {
        renderer.stop();
        rendererRef.current = null;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    React.useEffect(() => {
      rendererRef.current?.setGeometry(geometry);
    }, [geometry]);

    React.useEffect(() => {
      rendererRef.current?.setTheme(dark);
    }, [dark]);

    React.useEffect(() => {
      rendererRef.current?.setWorking(working);
    }, [working]);

    React.useEffect(() => {
      rendererRef.current?.setReducedMotion(reducedMotion);
    }, [reducedMotion]);

    // Ignite real recalled grains whenever a live burst arrives for this agent.
    React.useEffect(() => {
      if (!latestBurst || latestBurst.agentId !== agentId || latestBurst.items.length === 0) {
        return;
      }
      rendererRef.current?.fireIds(
        latestBurst.items.map((it) => it.id),
        1,
      );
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
        style={{ width, height }}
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
