/**
 * One shared, always-moving field for every agent ink orb.
 *
 * Each mind's orb is the canonical lava-lamp engine (`companionOrbEngine.ts`):
 * its own ink simulation, seeded from its key, ray-marched by the same shader as
 * the chat header orb. Instead of one WebGL context per orb (browsers cap these
 * at roughly sixteen), a single offscreen context draws every visible orb in
 * turn and copies each frame into that orb's own 2D canvas. Fifty moving orbs
 * cost one GPU context.
 *
 * Budget: only orbs on screen move; the field pauses with the tab; small orbs
 * tick at a calm rate; reduced-motion holds every orb on a settled frame.
 */
import { InkSimulation, ORB_FS, ORB_VS, seedForResident } from './companionOrbEngine';

export interface OrbHandle {
  setWorking(working: boolean): void;
  dispose(): void;
}

interface Entry {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  ink: InkSimulation;
  px: number;
  visible: boolean;
  working: boolean;
  acc: number;
  /** Set once the canvas has been in the document, so a detached-then-attached canvas is never dropped early. */
  attached: boolean;
}

const WARM_SECONDS = 40;
const STEP = 1 / 120;
const SMALL_PX = 72; // device pixels; below this an orb ticks at the resting rate
const REST_INTERVAL = 50; // ms (~20 fps) for small resting orbs — the ink drifts slowly
const LIVE_INTERVAL = 33; // ms (~30 fps) for large or working orbs

class OrbField {
  readonly supported: boolean;
  private readonly host: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext | null = null;
  private loc: {
    uRes: WebGLUniformLocation | null;
    uB: WebGLUniformLocation | null;
    uS: WebGLUniformLocation | null;
    uSS: WebGLUniformLocation | null;
    uWhite: WebGLUniformLocation | null;
  } = { uRes: null, uB: null, uS: null, uSS: null, uWhite: null };
  private readonly entries = new Set<Entry>();
  private readonly byCanvas = new WeakMap<Element, Entry>();
  private readonly io: IntersectionObserver | null;
  private readonly reduce: MediaQueryList | null;
  private raf = 0;
  private last = 0;
  private lastSmall = 0;
  private lost = false;

  constructor() {
    this.host = document.createElement('canvas');
    this.host.width = 256;
    this.host.height = 256;
    this.reduce = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    this.io =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(
            (items) => {
              for (const it of items) {
                const e = this.byCanvas.get(it.target);
                if (e) e.visible = it.isIntersecting;
              }
              this.wake();
            },
            { rootMargin: '64px' },
          );

    let gl: WebGL2RenderingContext | null = null;
    try {
      gl = this.host.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false });
    } catch {
      gl = null;
    }
    const program = gl ? this.compile(gl) : null;
    if (!gl || !program) {
      this.supported = false;
      return;
    }
    this.gl = gl;
    this.supported = true;
    this.host.addEventListener('webglcontextlost', (ev) => {
      ev.preventDefault();
      this.lost = true;
    });
    this.host.addEventListener('webglcontextrestored', () => {
      if (this.gl && this.compile(this.gl)) {
        this.lost = false;
        for (const e of this.entries) this.draw(e);
        this.wake();
      }
    });
    document.addEventListener('visibilitychange', () => this.wake());
    this.reduce?.addEventListener?.('change', () => {
      for (const e of this.entries) this.draw(e);
      this.wake();
    });
  }

  private compile(gl: WebGL2RenderingContext): WebGLProgram | null {
    const make = (type: number, src: string) => {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    };
    const vs = make(gl.VERTEX_SHADER, ORB_VS);
    const fs = make(gl.FRAGMENT_SHADER, ORB_FS);
    const program = vs && fs ? gl.createProgram() : null;
    if (!vs || !fs || !program) return null;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    gl.useProgram(program);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const p = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(p);
    gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
    this.loc = {
      uRes: gl.getUniformLocation(program, 'uRes'),
      uB: gl.getUniformLocation(program, 'uB'),
      uS: gl.getUniformLocation(program, 'uS'),
      uSS: gl.getUniformLocation(program, 'uSS'),
      uWhite: gl.getUniformLocation(program, 'uWhite'),
    };
    return program;
  }

  register(canvas: HTMLCanvasElement, residentKey: string, size: number, working: boolean): OrbHandle | null {
    if (!this.supported) return null;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    const px = Math.max(8, Math.min(this.host.width, Math.round(size * dpr)));
    canvas.width = px;
    canvas.height = px;
    const ink = new InkSimulation(seedForResident(residentKey));
    for (let i = 0; i < WARM_SECONDS / STEP; i++) ink.step(STEP);
    const entry: Entry = { canvas, ctx, ink, px, visible: true, working: false, acc: 0, attached: canvas.isConnected };
    this.setWorking(entry, working);
    this.entries.add(entry);
    this.byCanvas.set(canvas, entry);
    this.io?.observe(canvas);
    this.draw(entry);
    this.wake();
    return {
      setWorking: (next) => {
        this.setWorking(entry, next);
        this.wake();
      },
      dispose: () => {
        this.entries.delete(entry);
        this.byCanvas.delete(canvas);
        this.io?.unobserve(canvas);
      },
    };
  }

  private setWorking(entry: Entry, working: boolean) {
    if (entry.working === working) return;
    entry.working = working;
    entry.ink.weather(working ? { pace: 1.5, steady: 0.55, period: 3.6 } : null, working ? 1.1 : 1.4);
  }

  private draw(e: Entry) {
    const gl = this.gl;
    if (!gl || this.lost) return;
    const { px } = e;
    gl.viewport(0, 0, px, px);
    gl.uniform2f(this.loc.uRes, px, px);
    gl.uniform4fv(this.loc.uB, e.ink.blobs());
    gl.uniform3fv(this.loc.uS, e.ink.stretch());
    // Small orbs already draw at device resolution; supersample only when there are few pixels per orb.
    gl.uniform1i(this.loc.uSS, px < 48 ? 2 : 1);
    gl.uniform1f(this.loc.uWhite, 1 - 0.45 * e.ink.dusk);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    e.ctx.clearRect(0, 0, px, px);
    e.ctx.drawImage(this.host, 0, this.host.height - px, px, px, 0, 0, px, px);
  }

  private wake() {
    if (this.raf || this.lost || document.hidden || this.reduce?.matches || !this.entries.size) return;
    this.last = performance.now();
    this.lastSmall = this.last;
    this.raf = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    this.raf = 0;
    if (this.lost || document.hidden || this.reduce?.matches || !this.entries.size) return;
    if (now - this.last >= LIVE_INTERVAL) {
      const dt = Math.min(0.1, (now - this.last) / 1000);
      const dtSmall = Math.min(0.15, (now - this.lastSmall) / 1000);
      const smallDue = now - this.lastSmall >= REST_INTERVAL;
      this.last = now;
      if (smallDue) this.lastSmall = now;
      for (const e of this.entries) {
        if (!e.canvas.isConnected) {
          if (e.attached) {
            this.entries.delete(e);
            this.io?.unobserve(e.canvas);
          }
          continue;
        }
        e.attached = true;
        if (!e.visible) continue;
        const fast = e.working || e.px >= SMALL_PX;
        if (!fast && !smallDue) continue;
        e.acc += fast ? dt : dtSmall;
        while (e.acc >= STEP) {
          e.ink.step(STEP);
          e.acc -= STEP;
        }
        this.draw(e);
      }
    }
    if (this.entries.size) this.raf = requestAnimationFrame(this.tick);
  };
}

let field: OrbField | null | undefined;

export function getOrbField(): OrbField | null {
  if (field !== undefined) return field;
  if (typeof window === 'undefined' || typeof document === 'undefined') return (field = null);
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '')) return (field = null);
  try {
    const f = new OrbField();
    field = f.supported ? f : null;
  } catch {
    field = null;
  }
  return field;
}

export function normalizeOrbKey(residentKey: string): string {
  return (residentKey || 'luca').trim().toLowerCase().replace(/^@+/, '') || 'luca';
}
