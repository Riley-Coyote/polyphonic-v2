import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight } from 'lucide-react';
import {
  getSessionMindLayout,
  type MindState,
} from '@/components/memory/mind/mindFrame';
import { useNotebookData } from '@/components/memory/notebook/useNotebookData';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { useLiveMindStore } from '@/stores/liveMindStore';
import { useMemoryStore } from '@/stores/memoryStore';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import {
  MindDustRenderer,
  buildDustGeometry,
  type DustAnchorRect,
} from './mindDustEngine';
import './mind-expansion.css';

const LazyMindStage = lazy(() =>
  import('@/components/memory/mind/MindStage').then((m) => ({
    default: m.MindStage,
  })),
);

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function readLiveDockRect(agentId: string): DustAnchorRect | null {
  if (typeof document === 'undefined') return null;
  const el =
    document.querySelector<HTMLElement>(`[data-mind-dust="${agentId}"]`) ??
    document.querySelector<HTMLElement>('[data-testid="mind-dust-field"]');
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return null;
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

function ExpandedMindContent() {
  const navigate = useNavigate();
  const expanded = useLiveMindStore((s) => s.expandedMind)!;
  const setExpandedPhase = useLiveMindStore((s) => s.setExpandedPhase);
  const requestClose = useLiveMindStore((s) => s.requestCloseExpandedMind);
  const finishClose = useLiveMindStore((s) => s.finishCloseExpandedMind);

  const engrams = useMemoryStore((s) => s.engrams);
  const connections = useMemoryStore((s) => s.connections);
  const { bundle, loading } = useNotebookData({
    agentId: expanded.agentId,
    agentName: expanded.agentName,
    lightweight: true,
  });

  const portalRef = useRef<HTMLDivElement>(null);
  const dustCanvasRef = useRef<HTMLCanvasElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const apertureRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<MindDustRenderer | null>(null);

  const [mindDrawn, setMindDrawn] = useState(false);
  const [bloomSettled, setBloomSettled] = useState(false);
  const [dark, setDark] = useState(() =>
    typeof document !== 'undefined'
      ? document.documentElement.classList.contains('dark')
      : true,
  );

  const reducedMotion = usePrefersReducedMotion();

  useDialogFocus({
    active: expanded.phase !== 'closing',
    containerRef: portalRef,
    trapFocus: true,
    restoreFocus: true,
  });

  // Track theme live in case user toggles theme while expanded.
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const sync = () => setDark(document.documentElement.classList.contains('dark'));
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme'],
    });
    return () => obs.disconnect();
  }, []);

  const agentEngrams = useMemo(
    () => engrams.filter((e) => (e.agent_id || 'luca') === expanded.agentId),
    [engrams, expanded.agentId],
  );
  const agentConnections = useMemo(
    () => connections.filter((c) => (c.agent_id || 'luca') === expanded.agentId),
    [connections, expanded.agentId],
  );

  const dustGeometry = useMemo(() => {
    const cached = getSessionMindLayout(expanded.agentId);
    return buildDustGeometry(agentEngrams, agentConnections, cached, expanded.agentId);
  }, [agentEngrams, agentConnections, expanded.agentId]);

  // Mount fullscreen native Retina WebGL2 particle bloom renderer anchored at frame 0.
  useEffect(() => {
    const canvas = dustCanvasRef.current;
    if (!canvas) return undefined;
    const renderer = new MindDustRenderer(canvas, {
      dark,
      working: false,
      reducedMotion,
      initialYaw: expanded.snapshot.yaw,
      initialPitch: expanded.snapshot.pitch,
      fullscreen: true,
    });
    renderer.setGeometry(dustGeometry);
    renderer.seedActiveFires(expanded.snapshot.activeFires);
    renderer.setBloom(reducedMotion ? 1 : 0, 1, expanded.originRect);
    rendererRef.current = renderer;
    return () => {
      renderer.stop();
      rendererRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    rendererRef.current?.setTheme(dark);
  }, [dark]);

  // Critically damped Apple spring (`damping = 1.0`) driving `bloom: 0 <-> 1`
  // with full velocity-preserving mid-flight interruptibility.
  const springRef = useRef({
    p: reducedMotion ? 1 : 0,
    v: 0,
    dustAlpha: 1,
    closeDelay: 0,
  });
  const phaseRef = useRef(expanded.phase);
  phaseRef.current = expanded.phase;
  const originRectRef = useRef(expanded.originRect);
  originRectRef.current = expanded.originRect;
  const isEmptyMind = !loading && bundle.memories.memories.length === 0;
  const stageReady = expanded.phase !== 'closing' && (mindDrawn || isEmptyMind) && bloomSettled;
  const stageReadyRef = useRef(stageReady);
  stageReadyRef.current = stageReady;

  useEffect(() => {
    if (expanded.phase === 'closing' && mindDrawn) {
      // Brief 160ms handoff so MindStage fades smoothly into the glowing dust before retracting.
      springRef.current.closeDelay = 0.14;
    }
  }, [expanded.phase, mindDrawn]);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.04, Math.max(0.001, (now - last) / 1000));
      last = now;
      const st = springRef.current;
      const phase = phaseRef.current;

      if (reducedMotion) {
        if (phase === 'closing') {
          st.p = Math.max(0, st.p - dt / 0.22);
          if (backdropRef.current) backdropRef.current.style.opacity = String(st.p);
          rendererRef.current?.setBloom(1, st.p, originRectRef.current);
          if (st.p <= 0.001) {
            finishClose();
            return;
          }
        } else {
          st.p = 1;
          if (!bloomSettled) setBloomSettled(true);
          if (backdropRef.current) backdropRef.current.style.opacity = '1';
          const targetDustAlpha = stageReadyRef.current ? 0 : 1;
          st.dustAlpha += (targetDustAlpha - st.dustAlpha) * Math.min(1, dt * 6);
          rendererRef.current?.setBloom(1, st.dustAlpha, originRectRef.current);
        }
        raf = requestAnimationFrame(tick);
        return;
      }

      if (phase === 'closing' && st.closeDelay > 0) {
        st.closeDelay = Math.max(0, st.closeDelay - dt);
        st.dustAlpha = Math.min(1, st.dustAlpha + dt * 7.5);
        rendererRef.current?.setBloom(st.p, st.dustAlpha, originRectRef.current);
        raf = requestAnimationFrame(tick);
        return;
      }

      const target = phase === 'closing' ? 0 : 1;
      // Apple HIG asymmetric response: 0.48s authoritative bloom open, 0.34s crisp return
      const response = phase === 'closing' ? 0.34 : 0.48;
      const omega = (2 * Math.PI) / response;
      const force = omega * omega * (target - st.p) - 2 * omega * st.v;
      st.v += force * dt;
      st.p += st.v * dt;
      const clampedP = Math.max(0, Math.min(1, st.p));

      // Backdrop rises swiftly during opening bloom and dissolves cleanly on return.
      const bgAlpha =
        phase === 'closing'
          ? smoothstep(0.04, 0.78, clampedP)
          : smoothstep(0.0, 0.68, clampedP);
      if (backdropRef.current) {
        backdropRef.current.style.opacity = String(bgAlpha);
      }

      // Dilate the circular watch-crystal aperture ring smoothly from exact originRect past screen bounds
      if (apertureRef.current) {
        const rect = originRectRef.current;
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const maxDiag = Math.hypot(window.innerWidth, window.innerHeight);
        const startD = Math.max(36, Math.min(rect.width, rect.height));
        const scale = 1 + clampedP * ((maxDiag * 1.15) / startD);
        const ringAlpha = Math.max(0, 1 - smoothstep(0.18, 0.72, clampedP));
        apertureRef.current.style.width = `${startD}px`;
        apertureRef.current.style.height = `${startD}px`;
        apertureRef.current.style.transform = `translate3d(${cx - startD / 2}px, ${cy - startD / 2}px, 0) scale(${scale.toFixed(3)})`;
        apertureRef.current.style.opacity = ringAlpha.toFixed(3);
      }

      // Crossfade dust layer smoothly out once full dendritic MindStage is drawn.
      const targetDustAlpha = stageReadyRef.current ? 0 : 1;
      st.dustAlpha += (targetDustAlpha - st.dustAlpha) * Math.min(1, dt * 5.2);
      rendererRef.current?.setBloom(clampedP, st.dustAlpha, originRectRef.current);

      if (phase === 'opening' && clampedP >= 0.86 && !bloomSettled) {
        setBloomSettled(true);
        setExpandedPhase('open');
      }

      if (phase === 'closing' && clampedP <= 0.008 && Math.abs(st.v) < 0.08) {
        finishClose();
        return;
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [reducedMotion, bloomSettled, setExpandedPhase, finishClose]);

  const handleClose = useCallback(() => {
    const freshRect = readLiveDockRect(expanded.agentId);
    requestClose(freshRect);
  }, [expanded.agentId, requestClose]);

  // Escape closes back to chat (unless a search input or picked memory card inside MindStage handles it first).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      // If a memory plate is picked inside MindStage, let MindStage dismiss that first.
      if (document.querySelector('[data-testid="mnemos-mind-picked"]')) return;
      e.preventDefault();
      handleClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleClose]);

  const handleStateChange = useCallback((next: MindState) => {
    if (next.kind === 'drawn') setMindDrawn(true);
  }, []);

  const showChrome = expanded.phase !== 'closing' && (bloomSettled || mindDrawn);

  return (
    <div
      ref={portalRef}
      className="poly-mind-portal"
      data-testid="mind-expansion-portal"
      data-phase={expanded.phase}
      data-stage-ready={stageReady ? 'true' : 'false'}
      data-chrome={showChrome ? 'visible' : 'hidden'}
      role="dialog"
      aria-modal="true"
      aria-label={`${expanded.agentName}’s mind`}
      tabIndex={-1}
    >
      <div className="poly-mind-portal__backdrop" ref={backdropRef} aria-hidden="true" />
      <div className="poly-mind-portal__aperture" ref={apertureRef} aria-hidden="true" />

      <div className="poly-mind-portal__bar">
        <button
          type="button"
          className="poly-mind-portal__back"
          data-testid="mind-portal-back"
          onClick={handleClose}
        >
          <ArrowLeft size={14} strokeWidth={1.8} aria-hidden="true" />
          <span>Back to chat</span>
        </button>

        <div className="poly-mind-portal__bar-actions">
          <button
            type="button"
            className="poly-mind-portal__secondary"
            data-testid="mind-portal-open-mnemos"
            onClick={() => {
              useAgentScopeStore.getState().setActiveAgent(expanded.agentId);
              finishClose();
              navigate('/memory?room=mind');
            }}
          >
            <span>Open in Mnemos</span>
            <ArrowUpRight size={13} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <span className="poly-mind-portal__esc" aria-hidden="true">Esc</span>
        </div>
      </div>

      <div className="poly-mind-portal__stage-wrap">
        <Suspense fallback={null}>
          <LazyMindStage
            bundle={bundle}
            agentName={expanded.agentName}
            loading={loading}
            shown={expanded.phase !== 'closing'}
            onStateChange={handleStateChange}
            onOpenMemory={(memoryId) => {
              finishClose();
              navigate(`/memory?room=memories&id=${encodeURIComponent(memoryId)}`);
            }}
            onBackToMemories={() => {
              finishClose();
              navigate('/memory?room=memories');
            }}
          />
        </Suspense>
      </div>

      <canvas
        ref={dustCanvasRef}
        className="poly-mind-portal__dust-canvas"
        aria-hidden="true"
      />
    </div>
  );
}

export function MindExpansionPortal() {
  const expanded = useLiveMindStore((s) => s.expandedMind);
  if (!expanded || typeof document === 'undefined') return null;
  return createPortal(<ExpandedMindContent />, document.body);
}

export default MindExpansionPortal;
