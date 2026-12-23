/**
 * MindLensEngine — High-DPI optical watch-crystal Mind Lens renderer with
 * live Synaptic Lightning, directional rim refraction, distinct recall vs.
 * memory-formation electrical language, lived-in afterglow, mind maturation,
 * and microscope-rack hover focus.
 *
 * Self-contained circular vessel (matte Obsidian in Dark mode, luminous Pale
 * Alabaster-Quartz in Light mode) — requires ZERO shaded backdrop haze over
 * scrolling conversation text. Clicking seamlessly dilates the aperture into
 * the full-page accurate Mnemos Mind (`MindExpansionPortal`).
 */

import type { DustLiveSnapshot } from './mindDustEngine';

export interface MindLensProfile {
  agentId: string;
  memoryCount: number;
  awakeCount?: number;
}

export interface MindLensOptions {
  dark: boolean;
  working?: boolean;
  reducedMotion?: boolean;
  profile: MindLensProfile;
}

export interface RecallSignalItem {
  id: string;
  activation?: number | null;
  tags?: string[];
}

interface LensGrain {
  x: number;
  y: number;
  z: number;
  seed: number;
  phase: number;
  radius: number;
  /** 0..1 visual brightness tier */
  tone: number;
  /** Instantaneous electric recall excitation (0..1) */
  fire: number;
  /** Instantaneous warm memory-formation crystallization glow (0..1) */
  goldFire: number;
  /** Lived-in conversational warmth afterglow decaying slowly over ~90s (0..1) */
  afterglow: number;
  neighbors: number[];
}

interface SynapticArc {
  pts: Array<{ x: number; y: number; z: number }>;
  targetIdx: number;
  startMs: number;
  durationMs: number;
  gain: number;
  fork: boolean;
  /** 'recall' = outward icy silver-sapphire lightning, 'birth' = inward warm gold convergence, 'chatter' = subtle thinking micro-spark */
  kind: 'recall' | 'birth' | 'chatter';
}

interface RimFlash {
  /** Angle in screen radians around the circular lens edge */
  angle: number;
  startMs: number;
  durationMs: number;
  gain: number;
  kind: 'recall' | 'birth';
}

function hashStr(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createGlowSprite(
  innerColor: string,
  midColor: string,
  outerColor: string,
  size = 24,
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const half = size / 2;
  const g = ctx.createRadialGradient(half, half, 0, half, half, half);
  g.addColorStop(0, innerColor);
  g.addColorStop(0.45, midColor);
  g.addColorStop(1, outerColor);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return c;
}

const DARK_GRAIN_FILLS: string[] = Array.from({ length: 16 }, (_, idx) => {
  const mixW = idx / 15;
  const rr = Math.round(138 + (252 - 138) * mixW);
  const gg = Math.round(158 + (254 - 158) * mixW);
  const bb = Math.round(202 + (255 - 202) * mixW);
  return `rgb(${rr},${gg},${bb})`;
});

const GOLD_GRAIN_FILLS: string[] = Array.from({ length: 8 }, (_, idx) => {
  const w = idx / 7;
  const rr = Math.round(235 + 20 * w);
  const gg = Math.round(215 + 32 * w);
  const bb = Math.round(168 + 62 * w);
  return `rgb(${rr},${gg},${bb})`;
});

const LIGHT_GRAIN_FILLS: string[] = Array.from({ length: 12 }, (_, idx) => {
  const warm = idx / 11;
  const rr = Math.round(40 - 24 * warm);
  const gg = Math.round(48 + 38 * warm);
  const bb = Math.round(74 + 148 * warm);
  return `rgb(${rr},${gg},${bb})`;
});

/**
 * Pure maturation curve: a brand-new companion starts airy and delicate (~100
 * grains), deepening smoothly into a rich luminous chamber (~340 desktop /
 * ~220 mobile grains) as their mind matures into hundreds and thousands of
 * memories.
 */
export function computeLensGrainCount(memoryCount: number): number {
  const safe = Math.max(0, Number.isFinite(memoryCount) ? memoryCount : 0);
  const narrow = typeof window !== 'undefined' && window.innerWidth <= 768;
  const minCount = narrow ? 90 : 110;
  const maxSpan = narrow ? 130 : 230;
  if (safe <= 0) return minCount;
  // Logarithmic maturation curve: 10 -> ~150, 100 -> ~215, 500 -> ~275, 3000+ -> ~340
  const t = Math.min(1, Math.log10(1 + safe) / Math.log10(3500));
  return Math.round(minCount + t * maxSpan);
}

function buildLensChamber(agentId: string, memoryCount: number): LensGrain[] {
  const count = computeLensGrainCount(memoryCount);
  const seed = hashStr(`polyphonic:mind-lens:v1:${agentId || 'luca'}`);
  const rnd = mulberry32(seed);
  // Subtle companion-specific structural signature (number of braided currents & pitch tilt)
  const strands = 2 + (seed % 3); // 2, 3, or 4 delicate orbital currents
  const freqA = 2 + (seed % 2);
  const freqB = 2 + ((seed >>> 3) % 2);

  const grains: LensGrain[] = [];
  for (let i = 0; i < count; i++) {
    const theta = rnd() * Math.PI * 2;
    const phi = Math.acos(2 * rnd() - 1);
    const strand = i % strands;
    const isFilament = rnd() < 0.74;
    let x: number;
    let y: number;
    let z: number;

    if (isFilament) {
      const u = rnd() * Math.PI * 2;
      const bandOffset = ((strand / strands) - 0.5) * Math.PI * 0.9;
      const spread = 0.065 + Math.pow(rnd(), 1.55) * 0.27;
      const rMaj = 0.44 + 0.16 * Math.cos(freqA * u + bandOffset);
      x = Math.cos(u) * rMaj + Math.sin(phi) * Math.cos(theta) * spread;
      y = Math.sin(u) * (0.4 + 0.14 * Math.sin(freqB * u - bandOffset)) + Math.cos(phi) * spread;
      z = Math.sin(freqA * u + bandOffset) * 0.38 + Math.sin(phi) * Math.sin(theta) * spread;
    } else {
      const r = 0.2 + Math.pow(rnd(), 0.72) * 0.62;
      x = Math.sin(phi) * Math.cos(theta) * r;
      y = Math.cos(phi) * r;
      z = Math.sin(phi) * Math.sin(theta) * r;
    }

    const len = Math.hypot(x, y, z);
    if (len > 0.84) {
      const s = 0.84 / len;
      x *= s;
      y *= s;
      z *= s;
    }

    const sizeRoll = rnd();
    const radius =
      sizeRoll < 0.75
        ? 0.54 + rnd() * 0.3
        : sizeRoll < 0.95
          ? 0.86 + rnd() * 0.34
          : 1.2 + rnd() * 0.3;

    grains.push({
      x,
      y,
      z,
      seed: rnd() * 68,
      phase: rnd() * Math.PI * 2,
      radius,
      tone: rnd(),
      fire: 0,
      goldFire: 0,
      afterglow: 0,
      neighbors: [],
    });
  }

  // Connect nearby grains into an authentic 3D synaptic lattice
  for (let i = 0; i < count; i++) {
    const g = grains[i];
    const cands: Array<{ j: number; d: number }> = [];
    for (let j = 0; j < count; j++) {
      if (i === j) continue;
      const o = grains[j];
      const d = Math.hypot(g.x - o.x, g.y - o.y, g.z - o.z);
      if (d < 0.34) cands.push({ j, d });
    }
    cands.sort((a, b) => a.d - b.d);
    g.neighbors = cands.slice(0, 5).map((c) => c.j);
  }

  return grains;
}

function buildJaggedSubPoints(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  jitter: number,
  seed: number,
): Array<{ x: number; y: number; z: number }> {
  const pts: Array<{ x: number; y: number; z: number }> = [{ x: ax, y: ay, z: az }];
  const segs = 5;
  for (let k = 1; k < segs; k++) {
    const t = k / segs;
    const env = Math.sin(t * Math.PI);
    const jx = Math.sin(seed * 13.7 + k * 7.3) * jitter * env;
    const jy = Math.cos(seed * 9.1 + k * 11.9) * jitter * env;
    const jz = Math.sin(seed * 5.3 + k * 15.1) * jitter * env;
    pts.push({
      x: ax + (bx - ax) * t + jx,
      y: ay + (by - ay) * t + jy,
      z: az + (bz - az) * t + jz,
    });
  }
  pts.push({ x: bx, y: by, z: bz });
  return pts;
}

export class MindLensRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private grains: LensGrain[];
  private arcs: SynapticArc[] = [];
  private rimFlashes: RimFlash[] = [];
  private activeIds: Array<{ id: string; level: number; at: number }> = [];

  private profileKey: string;
  private dark: boolean;
  private working: boolean;
  private reducedMotion: boolean;

  private yaw: number;
  private pitch: number;
  private targetYawOffset = 0;
  private targetPitchOffset = 0;
  private yawOffset = 0;
  private pitchOffset = 0;
  private targetHover = 0;
  private hover = 0;

  private rafId = 0;
  private lastMs = 0;
  private lastPaintMs = 0;
  private startMs = performance.now();
  private nextAmbientMs = performance.now() + 2600;
  private nextThinkMs = performance.now() + 450;
  private stopped = false;
  private visible = true;
  private cachedCss = 50;
  private cachedDpr = 2;
  private ro: ResizeObserver | null = null;
  private io: IntersectionObserver | null = null;
  private bgCache: HTMLCanvasElement | null = null;
  private bgCacheKey = '';
  private overlayCache: HTMLCanvasElement | null = null;
  private overlayCacheKey = '';
  private glowBlueDark: HTMLCanvasElement | null = null;
  private glowGoldDark: HTMLCanvasElement | null = null;
  private glowBlueLight: HTMLCanvasElement | null = null;
  private glowGoldLight: HTMLCanvasElement | null = null;
  private readonly onVisibility: () => void;

  constructor(canvas: HTMLCanvasElement, options: MindLensOptions) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dark = options.dark;
    this.working = Boolean(options.working);
    this.reducedMotion = Boolean(options.reducedMotion);

    this.onVisibility = () => {
      if (this.stopped) return;
      if (this.isHidden()) {
        this.stopRaf();
      } else {
        this.wake();
      }
    };

    const agentSeed = hashStr(options.profile.agentId || 'luca');
    this.yaw = 0.35 + ((agentSeed % 100) / 100) * 0.6;
    this.pitch = 0.2 + (((agentSeed >>> 8) % 100) / 100) * 0.14;

    this.profileKey = `${options.profile.agentId}:${computeLensGrainCount(options.profile.memoryCount)}`;
    this.grains = buildLensChamber(options.profile.agentId, options.profile.memoryCount);

    this.glowBlueDark = createGlowSprite(
      'rgba(195, 224, 255, 0.92)',
      'rgba(110, 168, 255, 0.44)',
      'rgba(70, 120, 255, 0)',
    );
    this.glowGoldDark = createGlowSprite(
      'rgba(255, 240, 200, 0.94)',
      'rgba(255, 198, 112, 0.48)',
      'rgba(255, 180, 90, 0)',
    );
    this.glowBlueLight = createGlowSprite(
      'rgba(22, 84, 218, 0.85)',
      'rgba(22, 84, 218, 0.32)',
      'rgba(22, 84, 218, 0)',
    );
    this.glowGoldLight = createGlowSprite(
      'rgba(198, 126, 24, 0.85)',
      'rgba(198, 126, 24, 0.32)',
      'rgba(198, 126, 24, 0)',
    );

    this.syncDimensions();
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => {
        if (this.stopped) return;
        this.syncDimensions();
        if (this.reducedMotion) this.drawFrame(performance.now());
      });
      this.ro.observe(canvas);
    }
    if (typeof IntersectionObserver !== 'undefined') {
      this.io = new IntersectionObserver(
        (entries) => {
          if (this.stopped) return;
          const nextVis = entries[0]?.isIntersecting ?? true;
          this.visible = nextVis;
          if (nextVis) {
            this.wake();
          } else {
            this.stopRaf();
          }
        },
        { rootMargin: '80px' },
      );
      this.io.observe(canvas);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibility);
    }

    this.lastMs = performance.now();
    this.drawFrame(this.lastMs);
    this.wake();
  }

  private isHidden(): boolean {
    return typeof document !== 'undefined' && document.hidden;
  }

  private shouldRun(): boolean {
    return !this.stopped && this.visible && !this.isHidden() && !this.reducedMotion;
  }

  private stopRaf(): void {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  private wake(): void {
    if (!this.shouldRun()) {
      this.stopRaf();
      return;
    }
    if (this.rafId) return;
    this.lastMs = performance.now();
    this.lastPaintMs = 0;
    this.rafId = requestAnimationFrame(this.loop);
  }

  setProfile(profile: MindLensProfile): void {
    const nextCount = computeLensGrainCount(profile.memoryCount);
    const key = `${profile.agentId}:${nextCount}`;
    if (key === this.profileKey) return;
    this.profileKey = key;
    this.grains = buildLensChamber(profile.agentId, profile.memoryCount);
    this.arcs = [];
    this.rimFlashes = [];
    if (this.reducedMotion) {
      this.drawFrame(performance.now());
    } else {
      this.wake();
    }
  }

  setTheme(dark: boolean): void {
    if (this.dark === dark) return;
    this.dark = dark;
    if (this.reducedMotion) {
      this.drawFrame(performance.now());
    } else {
      this.wake();
    }
  }

  setWorking(working: boolean): void {
    const was = this.working;
    this.working = working;
    if (!was && working) {
      this.nextThinkMs = performance.now() + 140;
    }
    if (!this.reducedMotion) this.wake();
  }

  setReducedMotion(reduced: boolean): void {
    const next = Boolean(reduced);
    if (this.reducedMotion === next) return;
    this.reducedMotion = next;
    if (next) {
      this.stopRaf();
      this.arcs = [];
      this.rimFlashes = [];
      this.targetYawOffset = 0;
      this.targetPitchOffset = 0;
      this.yawOffset = 0;
      this.pitchOffset = 0;
      this.targetHover = 0;
      this.hover = 0;
      for (let i = 0; i < this.grains.length; i++) {
        this.grains[i].fire = 0;
        this.grains[i].goldFire = 0;
      }
      this.drawFrame(performance.now());
    } else {
      this.wake();
    }
  }

  setPointerParallax(nx: number, ny: number, hovering: boolean): void {
    if (this.reducedMotion) return;
    this.targetYawOffset = nx * 0.34;
    this.targetPitchOffset = ny * 0.24;
    this.targetHover = hovering ? 1 : 0;
    this.wake();
  }

  /**
   * Fires outward branching synaptic lightning proportional to real recalled
   * memories, activation intensity, and distinct clusters, plus rim refraction
   * and lived-in conversational afterglow.
   */
  triggerRecall(items: readonly RecallSignalItem[], intensity = 0.94): void {
    if (this.grains.length === 0) return;
    const now = performance.now();
    const count = items.length;
    const branches = Math.max(1, Math.min(4, count >= 7 ? 4 : count >= 4 ? 3 : count >= 2 ? 2 : 1));

    // Track real recalled IDs briefly so clicking to expand passes live fire state to the bloom portal
    for (let i = 0; i < Math.min(items.length, 16); i++) {
      const it = items[i];
      const lvl =
        typeof it.activation === 'number' && Number.isFinite(it.activation)
          ? Math.max(0.45, Math.min(1, it.activation))
          : intensity;
      this.activeIds.push({ id: it.id, level: lvl, at: now });
    }
    if (this.activeIds.length > 24) {
      this.activeIds = this.activeIds.slice(-24);
    }

    // Under prefers-reduced-motion: avoid flashing lightning arcs and keep 0 rAF;
    // gently brighten the recalled grains on a single static frame.
    if (this.reducedMotion) {
      for (let b = 0; b < branches; b++) {
        const seedItem = items[b % Math.max(1, items.length)];
        const startHash = seedItem ? hashStr(seedItem.id) : hashStr(`recall:${now}:${b}`);
        const idx = startHash % this.grains.length;
        this.grains[idx].afterglow = Math.max(this.grains[idx].afterglow, 0.72 * intensity);
      }
      if (!this.stopped && !this.isHidden() && this.visible) {
        this.drawFrame(now);
      }
      return;
    }

    const effYaw = this.yaw + this.yawOffset;
    const effPitch = this.pitch + this.pitchOffset;

    for (let b = 0; b < branches; b++) {
      const seedItem = items[b % Math.max(1, items.length)];
      const startHash = seedItem ? hashStr(seedItem.id) : hashStr(`recall:${now}:${b}`);
      let cur = startHash % this.grains.length;
      const visited = new Set<number>([cur]);
      const hops = 4 + (startHash % 3);
      const startBase = now + b * 90;
      const branchGain = Math.min(
        1,
        intensity *
          (seedItem?.activation != null && Number.isFinite(seedItem.activation)
            ? 0.72 + seedItem.activation * 0.32
            : 0.92),
      );

      this.grains[cur].fire = Math.max(this.grains[cur].fire, branchGain);
      this.grains[cur].afterglow = Math.max(this.grains[cur].afterglow, 0.72 * branchGain);

      let rimEndpoint = this.grains[cur];

      for (let h = 0; h < hops; h++) {
        const nbrs = this.grains[cur].neighbors.filter((n) => !visited.has(n));
        if (nbrs.length === 0) break;
        const pick = nbrs[(startHash + h * 7 + b * 3) % Math.min(3, nbrs.length)];
        visited.add(pick);
        const g1 = this.grains[cur];
        const g2 = this.grains[pick];
        const t0 = startBase + h * 70;

        this.arcs.push({
          pts: buildJaggedSubPoints(
            g1.x,
            g1.y,
            g1.z,
            g2.x,
            g2.y,
            g2.z,
            0.05,
            cur + pick * 0.37 + now * 0.01,
          ),
          targetIdx: pick,
          startMs: t0,
          durationMs: 820 + ((startHash + h * 31) % 340),
          gain: branchGain * (1 - h * 0.1),
          fork: false,
          kind: 'recall',
        });

        // Organic secondary side fork
        if (h >= 1 && nbrs.length > 1) {
          const side = nbrs.find((n) => n !== pick);
          if (side !== undefined) {
            visited.add(side);
            const gs = this.grains[side];
            this.arcs.push({
              pts: buildJaggedSubPoints(
                g1.x,
                g1.y,
                g1.z,
                gs.x,
                gs.y,
                gs.z,
                0.044,
                side * 1.9 + now * 0.01,
              ),
              targetIdx: side,
              startMs: t0 + 46,
              durationMs: 640,
              gain: branchGain * 0.68,
              fork: true,
              kind: 'recall',
            });
          }
        }
        cur = pick;
        rimEndpoint = g2;
      }

      // Live directional refraction flash along the nearest sector of the watch-crystal rim
      const projEnd = this.projectPoint(
        rimEndpoint.x,
        rimEndpoint.y,
        rimEndpoint.z,
        Math.cos(effYaw),
        Math.sin(effYaw),
        Math.cos(effPitch),
        Math.sin(effPitch),
        0,
        1,
      );
      this.rimFlashes.push({
        angle: Math.atan2(projEnd.sy, projEnd.sx),
        startMs: startBase + 130,
        durationMs: 920,
        gain: branchGain * 0.88,
        kind: 'recall',
      });
    }

    if (this.arcs.length > 96) this.arcs = this.arcs.slice(-96);
    if (this.rimFlashes.length > 16) this.rimFlashes = this.rimFlashes.slice(-16);
    this.wake();
  }

  /**
   * Fires the distinct Memory Formation electrical signature: energy draws
   * gently INWARD from surrounding neighbors into a single pinpoint that
   * crystallizes with a warm ivory-gold micro-spark before cooling into
   * permanent starlight.
   */
  triggerMemoryBorn(seedKey = '', intensity = 0.96): void {
    if (this.grains.length === 0) return;
    const now = performance.now();
    const h = hashStr(seedKey || `birth:${now}`);
    const centerIdx = h % this.grains.length;
    const center = this.grains[centerIdx];

    if (this.reducedMotion) {
      center.afterglow = Math.max(center.afterglow, 0.85);
      if (!this.stopped && !this.isHidden() && this.visible) {
        this.drawFrame(now);
      }
      return;
    }

    const nbrs = center.neighbors.slice(0, 4);

    for (let i = 0; i < nbrs.length; i++) {
      const nIdx = nbrs[i];
      const gn = this.grains[nIdx];
      this.arcs.push({
        pts: buildJaggedSubPoints(
          gn.x,
          gn.y,
          gn.z,
          center.x,
          center.y,
          center.z,
          0.032,
          nIdx * 2.3 + now * 0.01,
        ),
        targetIdx: centerIdx,
        startMs: now + i * 55,
        durationMs: 980,
        gain: intensity * 0.85,
        fork: true,
        kind: 'birth',
      });
    }

    center.goldFire = Math.max(center.goldFire, intensity);
    center.afterglow = Math.max(center.afterglow, 0.92);

    const effYaw = this.yaw + this.yawOffset;
    const effPitch = this.pitch + this.pitchOffset;
    const proj = this.projectPoint(
      center.x,
      center.y,
      center.z,
      Math.cos(effYaw),
      Math.sin(effYaw),
      Math.cos(effPitch),
      Math.sin(effPitch),
      0,
      1,
    );
    this.rimFlashes.push({
      angle: Math.atan2(proj.sy, proj.sx),
      startMs: now + 110,
      durationMs: 1180,
      gain: intensity * 0.9,
      kind: 'birth',
    });
    if (this.arcs.length > 96) this.arcs = this.arcs.slice(-96);
    if (this.rimFlashes.length > 16) this.rimFlashes = this.rimFlashes.slice(-16);
    this.wake();
  }

  /** Quiet low-voltage micro-chatter used while thinking or as subtle resting breath. */
  private triggerMicroChatter(now: number, gain: number): void {
    if (this.grains.length < 4) return;
    const idx = Math.floor(Math.random() * this.grains.length);
    const g1 = this.grains[idx];
    if (g1.neighbors.length === 0) return;
    const nextIdx = g1.neighbors[Math.floor(Math.random() * g1.neighbors.length)];
    const g2 = this.grains[nextIdx];
    g1.fire = Math.max(g1.fire, gain * 0.65);
    this.arcs.push({
      pts: buildJaggedSubPoints(
        g1.x,
        g1.y,
        g1.z,
        g2.x,
        g2.y,
        g2.z,
        0.034,
        idx + nextIdx * 0.7 + now * 0.01,
      ),
      targetIdx: nextIdx,
      startMs: now,
      durationMs: 520,
      gain,
      fork: true,
      kind: 'chatter',
    });
    if (this.arcs.length > 96) this.arcs = this.arcs.slice(-96);
  }

  getSnapshot(): DustLiveSnapshot {
    const now = performance.now();
    this.activeIds = this.activeIds.filter((a) => now - a.at < 12000);
    return {
      yaw: this.yaw + this.yawOffset,
      pitch: this.pitch + this.pitchOffset,
      activeFires: this.activeIds.map((a) => ({
        id: a.id,
        level: a.level * Math.max(0.25, 1 - (now - a.at) / 12000),
      })),
    };
  }

  stop(): void {
    this.stopped = true;
    this.stopRaf();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibility);
    }
    this.ro?.disconnect();
    this.ro = null;
    this.io?.disconnect();
    this.io = null;
    this.bgCache = null;
    this.overlayCache = null;
  }

  private projectPoint(
    x: number,
    y: number,
    z: number,
    cy: number,
    sy: number,
    cp: number,
    sp: number,
    half: number,
    scale: number,
  ): { sx: number; sy: number; z: number; persp: number } {
    const x1 = x * cy + z * sy;
    const z1 = -x * sy + z * cy;
    const y2 = y * cp - z1 * sp;
    const z2 = y * sp + z1 * cp;
    const cam = 3.1;
    const persp = cam / Math.max(0.9, cam - z2);
    return {
      sx: half + x1 * persp * scale,
      sy: half - y2 * persp * scale,
      z: z2,
      persp,
    };
  }

  private syncDimensions(): void {
    const narrow = typeof window !== 'undefined' && window.innerWidth <= 768;
    const rawDpr = (typeof window !== 'undefined' ? window.devicePixelRatio : 2) || 1;
    this.cachedDpr = narrow ? Math.min(2, Math.max(1.5, rawDpr)) : Math.min(2.5, Math.max(2, rawDpr));
    this.cachedCss = Math.max(36, this.canvas.clientWidth || 50);
    const backing = Math.round(this.cachedCss * this.cachedDpr);
    if (this.canvas.width !== backing || this.canvas.height !== backing) {
      this.canvas.width = backing;
      this.canvas.height = backing;
    }
  }

  private ensureStaticLayers(css: number, dpr: number, dark: boolean): void {
    const backing = Math.round(css * dpr);
    const half = css / 2;
    const R = half - 1.0;
    const key = `${backing}:${dark ? 'd' : 'l'}`;

    if (this.bgCacheKey !== key && typeof document !== 'undefined') {
      const c = this.bgCache ?? document.createElement('canvas');
      c.width = backing;
      c.height = backing;
      const g = c.getContext('2d');
      if (g) {
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, css, css);
        g.beginPath();
        g.arc(half, half, R, 0, Math.PI * 2);
        g.clip();
        if (dark) {
          const bg = g.createRadialGradient(half * 0.86, half * 0.72, R * 0.08, half, half, R);
          bg.addColorStop(0, '#10131a');
          bg.addColorStop(0.56, '#07080b');
          bg.addColorStop(1, '#020304');
          g.fillStyle = bg;
        } else {
          const bg = g.createRadialGradient(half * 0.82, half * 0.68, R * 0.08, half, half, R);
          bg.addColorStop(0, '#ffffff');
          bg.addColorStop(0.62, '#f2f4f8');
          bg.addColorStop(1, '#e5e9f2');
          g.fillStyle = bg;
        }
        g.fillRect(0, 0, css, css);
        this.bgCache = c;
        this.bgCacheKey = key;
      }
    }

    if (this.overlayCacheKey !== key && typeof document !== 'undefined') {
      const c = this.overlayCache ?? document.createElement('canvas');
      c.width = backing;
      c.height = backing;
      const g = c.getContext('2d');
      if (g) {
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, css, css);
        // Watch-crystal depth meniscus + whisper-fine top glass sheen
        g.save();
        g.beginPath();
        g.arc(half, half, R, 0, Math.PI * 2);
        g.clip();
        const sheen = g.createRadialGradient(
          half * 0.72,
          half * 0.42,
          R * 0.05,
          half * 0.78,
          half * 0.56,
          R * 0.92,
        );
        if (dark) {
          sheen.addColorStop(0, 'rgba(255, 255, 255, 0.095)');
          sheen.addColorStop(0.35, 'rgba(255, 255, 255, 0.02)');
          sheen.addColorStop(1, 'rgba(0, 0, 0, 0.34)');
        } else {
          sheen.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
          sheen.addColorStop(0.4, 'rgba(255, 255, 255, 0.06)');
          sheen.addColorStop(1, 'rgba(18, 28, 48, 0.07)');
        }
        g.fillStyle = sheen;
        g.fillRect(0, 0, css, css);
        g.restore();

        // Precision watchmaker specular rim stroke
        g.beginPath();
        g.arc(half, half, R, 0, Math.PI * 2);
        const rimGrad = g.createLinearGradient(0, half - R, 0, half + R);
        if (dark) {
          rimGrad.addColorStop(0, 'rgba(255, 255, 255, 0.24)');
          rimGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.08)');
          rimGrad.addColorStop(1, 'rgba(255, 255, 255, 0.045)');
        } else {
          rimGrad.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
          rimGrad.addColorStop(0.45, 'rgba(20, 26, 40, 0.15)');
          rimGrad.addColorStop(1, 'rgba(20, 26, 40, 0.22)');
        }
        g.lineWidth = 0.9;
        g.strokeStyle = rimGrad;
        g.stroke();

        this.overlayCache = c;
        this.overlayCacheKey = key;
      }
    }
  }

  private loop = (now = performance.now()): void => {
    this.rafId = 0;
    if (!this.shouldRun()) return;

    // Full 60fps when firing, thinking, or hovered; calm 24fps at quiet rest so
    // scrolling, taps, and transitions keep full CPU/GPU headroom.
    const active =
      this.working
      || this.hover > 0.02
      || this.targetHover > 0.02
      || this.arcs.length > 0
      || this.rimFlashes.length > 0;
    const minInterval = active ? 16 : 40;
    if (now - this.lastPaintMs >= minInterval) {
      this.lastPaintMs = now;
      this.drawFrame(now);
    }

    if (this.shouldRun()) {
      this.rafId = requestAnimationFrame(this.loop);
    }
  };

  private drawFrame(now = performance.now()): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const dt = Math.min(0.06, Math.max(0.001, (now - this.lastMs) / 1000));
    this.lastMs = now;
    const elapsedSec = (now - this.startMs) / 1000;

    if (!this.reducedMotion) {
      this.yaw += dt * (this.working ? 0.3 : 0.12);
    }

    const follow = 1 - Math.exp(-7.5 * dt);
    this.yawOffset += (this.targetYawOffset - this.yawOffset) * follow;
    this.pitchOffset += (this.targetPitchOffset - this.pitchOffset) * follow;
    this.hover += (this.targetHover - this.hover) * follow;

    // Thinking micro-chatter vs calm solitary resting synapse
    if (!this.reducedMotion) {
      if (this.working && now >= this.nextThinkMs) {
        this.triggerMicroChatter(now, 0.56);
        this.nextThinkMs = now + 260 + Math.random() * 280;
      } else if (!this.working && now >= this.nextAmbientMs) {
        this.triggerMicroChatter(now, 0.42);
        this.nextAmbientMs = now + 5400 + Math.random() * 3800;
      }
    }

    // Decay instantaneous electric fire (~0.35s), gold crystallization (~1.1s), and lived-in afterglow (~90s)
    const decayFire = Math.exp(-dt * 3.1);
    const decayGold = Math.exp(-dt * 1.15);
    const decayAfterglow = Math.exp(-dt / 85);
    for (let i = 0; i < this.grains.length; i++) {
      const g = this.grains[i];
      if (g.fire > 0) {
        g.fire *= decayFire;
        if (g.fire < 0.004) g.fire = 0;
      }
      if (g.goldFire > 0) {
        g.goldFire *= decayGold;
        if (g.goldFire < 0.004) g.goldFire = 0;
      }
      if (g.afterglow > 0) {
        g.afterglow *= decayAfterglow;
        if (g.afterglow < 0.004) g.afterglow = 0;
      }
    }

    // Propagate arc hits & prune expired arcs
    for (let i = this.arcs.length - 1; i >= 0; i--) {
      const arc = this.arcs[i];
      const age = now - arc.startMs;
      if (age > arc.durationMs) {
        this.arcs.splice(i, 1);
        continue;
      }
      if (age >= 50 && age < 190) {
        const tgt = this.grains[arc.targetIdx];
        if (tgt) {
          if (arc.kind === 'birth') {
            tgt.goldFire = Math.max(tgt.goldFire, arc.gain);
            tgt.afterglow = Math.max(tgt.afterglow, 0.85);
          } else {
            tgt.fire = Math.max(tgt.fire, arc.gain);
            if (arc.kind === 'recall') {
              tgt.afterglow = Math.max(tgt.afterglow, 0.52 * arc.gain);
            }
          }
        }
      }
    }

    // Prune expired rim refraction flashes
    for (let i = this.rimFlashes.length - 1; i >= 0; i--) {
      if (now - this.rimFlashes[i].startMs > this.rimFlashes[i].durationMs) {
        this.rimFlashes.splice(i, 1);
      }
    }

    const css = this.cachedCss;
    const dpr = this.cachedDpr;
    const dark = this.dark;
    const half = css / 2;
    const R = half - 1.0;

    this.ensureStaticLayers(css, dpr, dark);

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, css, css);

    // 1. Cached crisp circular optical glass chamber (0 gradient allocations)
    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, R, 0, Math.PI * 2);
    ctx.clip();

    if (this.bgCache) {
      ctx.drawImage(this.bgCache, 0, 0, css, css);
    }

    const effYaw = this.yaw + this.yawOffset;
    const effPitch = this.pitch + this.pitchOffset;
    const cy = Math.cos(effYaw);
    const sy = Math.sin(effYaw);
    const cp = Math.cos(effPitch);
    const sp = Math.sin(effPitch);
    const scale = R * 0.86;
    const driftAmp = this.reducedMotion ? 0 : this.working ? 0.022 : 0.012;
    const speedMul = this.working ? 1.5 : 1.0;
    const t = elapsedSec * 0.55 * speedMul;

    // 2. Microscope-rack hover: softly reveal delicate dormant lattice filaments on hover
    if (this.hover > 0.04) {
      ctx.save();
      ctx.lineWidth = 0.45;
      ctx.strokeStyle = dark
        ? `rgba(170, 198, 255, ${(0.095 * this.hover).toFixed(3)})`
        : `rgba(28, 52, 110, ${(0.085 * this.hover).toFixed(3)})`;
      ctx.beginPath();
      const step = Math.max(2, Math.floor(this.grains.length / 75));
      for (let i = 0; i < this.grains.length; i += step) {
        const g1 = this.grains[i];
        const j = g1.neighbors[0];
        if (j === undefined) continue;
        const g2 = this.grains[j];
        const p1 = this.projectPoint(g1.x, g1.y, g1.z, cy, sy, cp, sp, half, scale);
        const p2 = this.projectPoint(g2.x, g2.y, g2.z, cy, sy, cp, sp, half, scale);
        ctx.moveTo(p1.sx, p1.sy);
        ctx.lineTo(p2.sx, p2.sy);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 3. Synaptic Lightning arcs (recall outward silver-sapphire, birth inward warm gold, thinking micro-chatter)
    if (this.arcs.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = dark ? 'lighter' : 'source-over';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const arc of this.arcs) {
        const age = now - arc.startMs;
        if (age < 0 || age > arc.durationMs) continue;
        const prog = age / arc.durationMs;
        const strike = Math.min(1, age / (arc.kind === 'birth' ? 140 : 72));
        const tail = Math.pow(1 - prog, arc.kind === 'birth' ? 1.2 : 1.45);
        const flicker =
          arc.kind === 'birth' ? 1 : 0.82 + 0.18 * Math.sin(age * 0.065 + arc.targetIdx);
        const alpha = strike * tail * flicker * arc.gain;
        if (alpha < 0.018) continue;

        const projPts = arc.pts.map((pt) =>
          this.projectPoint(pt.x, pt.y, pt.z, cy, sy, cp, sp, half, scale),
        );
        const drawCount = Math.max(2, Math.ceil(strike * projPts.length));

        ctx.beginPath();
        ctx.moveTo(projPts[0].sx, projPts[0].sy);
        for (let k = 1; k < drawCount; k++) ctx.lineTo(projPts[k].sx, projPts[k].sy);
        ctx.lineWidth = (arc.fork ? 1.35 : 1.85) * (css / 52);
        if (arc.kind === 'birth') {
          ctx.strokeStyle = dark
            ? `rgba(255, 214, 138, ${(alpha * 0.34).toFixed(3)})`
            : `rgba(196, 128, 28, ${(alpha * 0.28).toFixed(3)})`;
        } else {
          ctx.strokeStyle = dark
            ? `rgba(116, 178, 255, ${(alpha * 0.36).toFixed(3)})`
            : `rgba(28, 92, 224, ${(alpha * 0.24).toFixed(3)})`;
        }
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(projPts[0].sx, projPts[0].sy);
        for (let k = 1; k < drawCount; k++) ctx.lineTo(projPts[k].sx, projPts[k].sy);
        ctx.lineWidth = (arc.fork ? 0.5 : 0.66) * (css / 52);
        if (arc.kind === 'birth') {
          ctx.strokeStyle = dark
            ? `rgba(255, 245, 218, ${Math.min(1, alpha * 0.95).toFixed(3)})`
            : `rgba(178, 106, 14, ${Math.min(0.95, alpha * 0.92).toFixed(3)})`;
        } else {
          ctx.strokeStyle = dark
            ? `rgba(248, 252, 255, ${Math.min(1, alpha * 0.96).toFixed(3)})`
            : `rgba(16, 68, 206, ${Math.min(0.95, alpha * 0.92).toFixed(3)})`;
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    // 4. All 3D suspended crystalline sand grains (zero per-grain gradient or string allocations)
    ctx.save();
    ctx.globalCompositeOperation = dark ? 'lighter' : 'source-over';
    const dofSharpness = 0.78 + this.hover * 0.35;
    const sizeScale = css / 52;
    const blueSprite = dark ? this.glowBlueDark : this.glowBlueLight;
    const goldSprite = dark ? this.glowGoldDark : this.glowGoldLight;

    for (let i = 0; i < this.grains.length; i++) {
      const g = this.grains[i];
      const px = g.x + Math.sin(g.y * 3.1 + t + g.phase) * driftAmp;
      const py = g.y + Math.cos(g.x * 2.8 - t * 0.85 + g.phase) * driftAmp;
      const pz = g.z + Math.sin(g.x * 2.4 + g.y * 2.1 + t * 0.7) * driftAmp;

      const x1 = px * cy + pz * sy;
      const z1 = -px * sy + pz * cy;
      const y2 = py * cp - z1 * sp;
      const z2 = py * sp + z1 * cp;
      const persp = 3.1 / Math.max(0.9, 3.1 - z2);
      const sx = half + x1 * persp * scale;
      const sy2 = half - y2 * persp * scale;

      const depth = Math.max(0, Math.min(1, (z2 + 0.9) / 1.8));
      const dof = Math.max(0.22, 1 - Math.abs(z2 - 0.12) * dofSharpness);
      const sinGlint = this.reducedMotion
        ? 0
        : Math.sin(g.seed + effYaw * 4.2 + elapsedSec * (0.62 * speedMul));
      let glint = 0;
      if (sinGlint > 0.72) {
        const s2 = sinGlint * sinGlint;
        const s4 = s2 * s2;
        const s8 = s4 * s4;
        glint = (s8 * s4 * s2) * (0.45 + 0.55 * dof) * (1 + this.hover * 0.38);
      }

      const peakFire = g.fire > g.goldFire ? g.fire : g.goldFire;
      const baseR = 0.52 * sizeScale * g.radius * (0.78 + 0.34 * persp);
      const r = baseR + peakFire * (0.9 * sizeScale) + glint * (0.34 * sizeScale) + g.afterglow * (0.16 * sizeScale);
      const restA =
        (0.18 + 0.52 * depth) * (0.58 + 0.42 * dof) * (1 + this.hover * 0.18) + g.afterglow * 0.24;
      const alpha = Math.min(1, restA + glint * 0.65 + peakFire * 0.96);

      if (dark) {
        if ((peakFire > 0.12 || glint > 0.36 || g.afterglow > 0.25) && blueSprite && goldSprite) {
          const haloR = r * 3.15;
          const isGold = g.goldFire > g.fire;
          ctx.globalAlpha = isGold
            ? Math.min(0.8, g.goldFire * 0.64)
            : Math.min(0.76, g.fire * 0.54 + glint * 0.24 + g.afterglow * 0.14);
          ctx.drawImage(isGold ? goldSprite : blueSprite, sx - haloR, sy2 - haloR, haloR * 2, haloR * 2);
        }

        ctx.globalAlpha = alpha;
        if (g.goldFire > g.fire) {
          ctx.fillStyle = GOLD_GRAIN_FILLS[Math.min(7, Math.round(Math.min(1, g.goldFire) * 7))];
        } else {
          const mixW = Math.min(1, g.fire * 0.95 + glint * 0.86 + depth * 0.32 + g.afterglow * 0.25);
          ctx.fillStyle = DARK_GRAIN_FILLS[Math.min(15, Math.round(mixW * 15))];
        }
      } else {
        if (peakFire > 0.14 && blueSprite && goldSprite) {
          const haloR = r * 2.9;
          const isGold = g.goldFire > g.fire;
          ctx.globalAlpha = isGold ? Math.min(0.46, g.goldFire * 0.4) : Math.min(0.42, g.fire * 0.36);
          ctx.drawImage(isGold ? goldSprite : blueSprite, sx - haloR, sy2 - haloR, haloR * 2, haloR * 2);
        }

        ctx.globalAlpha = Math.min(0.95, alpha * 0.9);
        if (g.goldFire > g.fire) {
          ctx.fillStyle = 'rgb(176,102,16)';
        } else {
          const warm = Math.min(1, g.fire + g.afterglow * 0.35);
          ctx.fillStyle = LIGHT_GRAIN_FILLS[Math.min(11, Math.round(warm * 11))];
        }
      }

      if (r <= 1.15) {
        const d = r * 1.85;
        ctx.fillRect(sx - r * 0.92, sy2 - r * 0.92, d, d);
      } else {
        ctx.beginPath();
        ctx.arc(sx, sy2, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
    ctx.restore(); // end circular clip

    // 5 & 6. Cached watch-crystal sheen + specular rim stroke (0 gradient allocations)
    if (this.overlayCache) {
      ctx.drawImage(this.overlayCache, 0, 0, css, css);
    }

    // 7. Live Rim Refraction: curved glass edge catches directional flashes when lightning strikes nearby
    if (this.rimFlashes.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = dark ? 'lighter' : 'source-over';
      ctx.lineCap = 'round';
      for (const fl of this.rimFlashes) {
        const age = now - fl.startMs;
        if (age < 0 || age > fl.durationMs) continue;
        const prog = age / fl.durationMs;
        const env = Math.sin(Math.min(1, age / 110) * (Math.PI / 2)) * Math.pow(1 - prog, 1.55);
        const alpha = env * fl.gain;
        if (alpha < 0.02) continue;

        const span = 0.48;
        ctx.beginPath();
        ctx.arc(half, half, R, fl.angle - span, fl.angle + span);
        ctx.lineWidth = 1.65;
        if (fl.kind === 'birth') {
          ctx.strokeStyle = dark
            ? `rgba(255, 224, 158, ${(alpha * 0.65).toFixed(3)})`
            : `rgba(196, 126, 26, ${(alpha * 0.55).toFixed(3)})`;
        } else {
          ctx.strokeStyle = dark
            ? `rgba(182, 218, 255, ${(alpha * 0.72).toFixed(3)})`
            : `rgba(24, 92, 226, ${(alpha * 0.52).toFixed(3)})`;
        }
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(half, half, R, fl.angle - span * 0.42, fl.angle + span * 0.42);
        ctx.lineWidth = 0.9;
        if (fl.kind === 'birth') {
          ctx.strokeStyle = dark
            ? `rgba(255, 248, 232, ${(alpha * 0.9).toFixed(3)})`
            : `rgba(218, 148, 42, ${(alpha * 0.72).toFixed(3)})`;
        } else {
          ctx.strokeStyle = dark
            ? `rgba(245, 250, 255, ${(alpha * 0.92).toFixed(3)})`
            : `rgba(56, 128, 255, ${(alpha * 0.68).toFixed(3)})`;
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.restore();
  }
}
