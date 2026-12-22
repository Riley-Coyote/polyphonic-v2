// Light through glass, on a page.
//
// An even sheet of light passes through a sheet of clear glass and lands on the screen.
// The glass bends every part of it a little (ot.js says how much), so the light gathers
// into a picture. Water-like ripples move the glass; they pull the picture apart into
// moving caustics and let it come together again. No light is ever added or taken away,
// it only moves, so where a picture is bright the rest of the room goes dark.
//
// Each person or mind who made the picture is a light of their own: a few narrow lines
// of colour that add up to white. Bent glass spreads the lines apart, which is how you
// can tell who is in there.

const BEND = `#version 300 es
precision highp float;
uniform sampler2D uA, uB, uWave;
uniform vec2 uGrid;
uniform float uAspect, uTime, uRipple, uTouch;
uniform vec2 uMix;
uniform vec4 uWaves[16];
out vec4 o;
vec2 at(sampler2D t, vec2 g) {
  vec2 s = vec2(textureSize(t, 0));
  return texture(t, (g * (s - 1.0) + 0.5) / s).xy;
}
void main() {
  vec2 g = (gl_FragCoord.xy - 0.5) / uGrid;
  vec2 x = g * vec2(uAspect, 1.0);
  vec2 work = uMix.x * at(uA, g) + uMix.y * at(uB, g);
  vec2 rip = vec2(0.0);
  for (int i = 0; i < 16; i++) {
    vec4 w = uWaves[i];
    float p = dot(w.xy, x) + w.z * uTime + w.w * 6.28318;
    float k = length(w.xy);
    rip += w.xy / k * cos(p + 0.6 * sin(p * 0.5 + w.w * 9.0)) / pow(k, 1.15);
  }
  rip *= uRipple;
  rip += uTouch * texture(uWave, g).zw;
  o = vec4(work, rip);
}`;

const LAND_V = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D uBend;
uniform ivec2 uGrid;
uniform float uAspect, uSpreadWork, uSpreadRipple;
uniform vec4 uPlace;     // where the sheet hangs on the screen: centre, half-size
layout(location = 0) in vec4 aLine; // rgb, bend
layout(location = 1) in vec2 aPush; // where this light is held apart
out vec2 vFrom;
flat out vec3 vColor;
void main() {
  ivec2 id = ivec2(gl_VertexID % (uGrid.x + 1), gl_VertexID / (uGrid.x + 1));
  vec2 g = vec2(id) / vec2(uGrid);
  vec4 d = texelFetch(uBend, id, 0);
  vec2 x = g * vec2(uAspect, 1.0);
  vec2 p = x + d.xy * (1.0 + aLine.w * uSpreadWork) + d.zw * (1.0 + aLine.w * uSpreadRipple) + aPush;
  p = (p / vec2(uAspect, 1.0)) * 2.0 - 1.0;
  gl_Position = vec4((uPlace.xy + p * uPlace.zw) * vec2(1.0, -1.0), 0.0, 1.0);
  vFrom = x;
  vColor = aLine.rgb;
}`;

const LAND_F = `#version 300 es
precision highp float;
in vec2 vFrom;
flat in vec3 vColor;
uniform float uPixel;    // area of one pixel, in the sheet's own units
uniform float uCap, uAspect;
out vec4 o;
void main() {
  vec2 a = dFdx(vFrom), b = dFdy(vFrom);
  float d = abs(a.x * b.y - a.y * b.x) / uPixel;
  // The beam (the same shape as in ot.js).
  vec2 q = pow(abs(vFrom / vec2(uAspect, 1.0) * 2.0 - 1.0), vec2(2.5));
  float beam = smoothstep(0.98, 0.56, pow(q.x + q.y, 0.4));
  o = vec4(vColor * min(d, uCap) * beam, 1.0);
}`;

const FULL_V = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const DEVELOP = `#version 300 es
precision highp float;
uniform sampler2D uLight, uTrue, uWave;
uniform float uExposure, uGrain, uSeed, uBase, uToe, uReveal, uTouch, uAspect;
uniform vec4 uPlace;
uniform vec2 uSize;
uniform float uClock;
out vec4 o;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 srgb(vec3 c) { return mix(12.92 * c, 1.055 * pow(max(c, 1e-5), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec3 c = texelFetch(uLight, ivec2(gl_FragCoord.xy), 0).rgb * uExposure;
  // A film's shoulder: bright light goes white, and keeps its colour on the way.
  float m = max(c.r, max(c.g, c.b));
  float f = m / (m + uToe);   // and a toe: what is barely lit stays black
  c *= f; m *= f;
  float t = m < 1e-6 ? 0.0 : (1.0 - exp(-m)) / m;
  vec3 k = c * t;
  k = mix(k, vec3(1.0 - exp(-m)), smoothstep(1.2, 7.0, m) * 0.85);
  // Greys stay clean. Colour is for where the light truly comes apart.
  float hi = max(k.r, max(k.g, k.b)), lo = min(k.r, min(k.g, k.b));
  float sat = hi > 1e-5 ? (hi - lo) / hi : 0.0;
  k = mix(vec3(dot(k, vec3(0.2627, 0.678, 0.0593))), k, smoothstep(0.10, 0.52, sat));
  k = srgb(k + uBase);
  if (uReveal > 0.0) {
    // The real picture, seen through the same water, arrives where the light is brightest first.
    vec2 q = gl_FragCoord.xy / uSize * 2.0 - 1.0;
    q = ((vec2(q.x, -q.y) - uPlace.xy) / uPlace.zw) * 0.5 + 0.5;
    vec2 w = texture(uWave, q).zw * uTouch;
    vec2 g = q * vec2(uAspect, 1.0);
    w += 0.0011 * vec2(sin(g.y * 5.1 + uClock * 0.71) + 0.6 * sin(g.x * 7.3 - uClock * 0.53), cos(g.x * 4.3 + uClock * 0.62) + 0.6 * sin(g.y * 8.1 + uClock * 0.47));
    q -= w / vec2(uAspect, 1.0);
    vec3 pic = texture(uTrue, q).rgb;
    float l = max(max(pic.r, pic.g), max(pic.b, k.g));
    float a = smoothstep(0.0, 1.0, uReveal * 1.7 - (1.0 - l) * 0.7);
    vec2 e = min(q, 1.0 - q);
    k = mix(k, pic, a * smoothstep(0.0, 0.004, min(e.x, e.y)));
  }
  float n = hash(gl_FragCoord.xy + uSeed) + hash(gl_FragCoord.xy * 1.7 + 11.0 + uSeed) - 1.0;
  k += n * (uGrain * (0.35 + 0.65 * sqrt(max(k.g, 0.0))) + 0.5 / 255.0);
  o = vec4(k, 1.0);
}`;

// Water, for touch: a small sheet of waves. xy = height now and before, zw = its slope.
const WAVE = `#version 300 es
precision highp float;
uniform sampler2D uPrev;
uniform vec4 uTouchAt;   // from, to
uniform float uPress, uAspect, uRadius;
out vec4 o;
float h(ivec2 p) { ivec2 s = textureSize(uPrev, 0); return texelFetch(uPrev, clamp(p, ivec2(0), s - 1), 0).x; }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec2 s = vec2(textureSize(uPrev, 0));
  vec4 c = texelFetch(uPrev, p, 0);
  float l = h(p + ivec2(-1, 0)), r = h(p + ivec2(1, 0)), d = h(p + ivec2(0, -1)), u = h(p + ivec2(0, 1));
  float lap = (l + r + d + u) * 0.25 - c.x;
  float next = c.x + (c.x - c.y) * 0.985 + lap * 0.55;
  next *= 0.9965;
  vec2 x = (gl_FragCoord.xy / s) * vec2(uAspect, 1.0);
  vec2 a = uTouchAt.xy, b = uTouchAt.zw, ab = b - a;
  float t = clamp(dot(x - a, ab) / max(dot(ab, ab), 1e-7), 0.0, 1.0);
  float q = length(x - a - ab * t) / uRadius;
  next -= uPress * exp(-q * q);
  o = vec4(next, c.x, (r - l) * -0.5 * s.x / uAspect, (u - d) * -0.5 * s.y);
}`;

function program(gl, v, f) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const { name } = gl.getActiveUniform(p, i); u[name.replace('[0]', '')] = gl.getUniformLocation(p, name); }
  return { p, u };
}

// What a wavelength looks like, in linear light (after Wyman, Sloan and Shirley, 2013).
export function wavelength(nm) {
  const g = (m, a, b) => { const t = (nm - m) * (nm < m ? a : b); return Math.exp(-0.5 * t * t); };
  const X = 0.362 * g(442, 0.0624, 0.0374) + 1.056 * g(599.8, 0.0264, 0.0323) - 0.065 * g(501.1, 0.049, 0.0382);
  const Y = 0.821 * g(568.8, 0.0213, 0.0247) + 0.286 * g(530.9, 0.0613, 0.0322);
  const Z = 1.217 * g(437, 0.0845, 0.0278) + 0.681 * g(459, 0.0385, 0.0725);
  return [3.2406 * X - 1.5372 * Y - 0.4986 * Z, -0.9689 * X + 1.8758 * Y + 0.0415 * Z, 0.0557 * X - 0.204 * Y + 1.057 * Z];
}

export class Light {
  constructor(canvas, { grid = [512, 256], aspect = 1.6 } = {}) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    if (!gl || !gl.getExtension('EXT_color_buffer_float')) throw new Error('no float light here');
    gl.getExtension('OES_texture_float_linear');
    gl.getExtension('EXT_float_blend');
    this.gl = gl; this.canvas = canvas; this.grid = grid; this.aspect = aspect;
    this.bend = program(gl, FULL_V, BEND);
    this.land = program(gl, LAND_V, LAND_F);
    this.develop = program(gl, FULL_V, DEVELOP);
    this.wave = program(gl, FULL_V, WAVE);
    this.maps = new Map();
    this.none = this.texture(1, 1, gl.RG16F, gl.RG, gl.FLOAT, new Float32Array(2));
    this.state = {
      layers: [], speed: 1, touch: 0, exposure: 1.1, grain: 0.012, base: 0, toe: 0.012, cap: 60,
      x: 0.5, y: 0.5, size: 1, picture: null, reveal: 0,
    };
    this.pictures = new Map();
    this.samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
    this.setGrid(grid);
    this.waves = this.makeWaves(21, 0.3, 8);
    this.surface = [0, 1].map(() => this.target(256, Math.round(256 / aspect), gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.LINEAR));
    this.lineBuffer = gl.createBuffer();
    this.touchFrom = null; this.touchTo = null; this.press = 0;
    this.time = 0; this.frames = 0;
  }

  texture(w, h, internal, format, type, data, filter) {
    const { gl } = this, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data ?? null);
    const f = filter ?? gl.LINEAR;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  target(w, h, internal, format, type, filter) {
    const { gl } = this, tex = this.texture(w, h, internal, format, type, null, filter), fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    return { tex, fb, w, h };
  }

  setGrid([gx, gy]) {
    const { gl } = this;
    this.grid = [gx, gy];
    this.bent = this.target(gx + 1, gy + 1, gl.RGBA32F, gl.RGBA, gl.FLOAT, gl.NEAREST);
    // Two triangles a cell, split along alternating diagonals so no direction is favoured.
    const index = new Uint32Array(gx * gy * 6);
    let k = 0;
    for (let j = 0; j < gy; j++) for (let i = 0; i < gx; i++) {
      const a = j * (gx + 1) + i, b = a + 1, c = a + gx + 1, d = c + 1;
      if ((i + j) & 1) { index[k++] = a; index[k++] = c; index[k++] = b; index[k++] = b; index[k++] = c; index[k++] = d; }
      else { index[k++] = a; index[k++] = c; index[k++] = d; index[k++] = a; index[k++] = d; index[k++] = b; }
    }
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    const e = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, e);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.count = index.length;
  }

  makeWaves(seed, shortest = 0.16, span = 6.5) {
    let s = seed; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const out = new Float32Array(64);
    for (let i = 0; i < 16; i++) {
      const length = shortest * Math.pow(span, r()), k = (2 * Math.PI) / length, dir = r() * Math.PI * 2;
      out.set([k * Math.cos(dir), k * Math.sin(dir), -Math.sqrt(k) * 0.34, r()], i * 4);
    }
    return out;
  }

  addMap(name, { W, H, aspect, data }) {
    const { gl } = this;
    this.maps.set(name, { tex: this.texture(W + 1, H + 1, gl.RG16F, gl.RG, gl.FLOAT, data), aspect });
  }

  resize(width, height, ratio) {
    const { gl, canvas } = this, w = Math.max(2, Math.round(width * ratio)), h = Math.max(2, Math.round(height * ratio));
    if (this.w === w && this.h === h) return;
    this.w = canvas.width = w; this.h = canvas.height = h;
    if (this.light) { gl.deleteTexture(this.light.tex); gl.deleteFramebuffer(this.light.fb); gl.deleteRenderbuffer(this.rb); gl.deleteFramebuffer(this.ms); }
    this.light = this.target(w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.NEAREST);
    this.rb = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.rb);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.samples, gl.RGBA16F, w, h);
    this.ms = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.ms);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, this.rb);
  }

  // Where the sheet hangs: `x`, `y` are the centre as a share of the screen, `size` is its height in screen heights.
  place() {
    const { x, y, size } = this.state, screen = this.w / this.h;
    return [x * 2 - 1, y * 2 - 1, (size * this.aspect) / screen, size];
  }

  toSheet(px, py) {
    const [cx, cy, sx, sy] = this.place();
    return [(((px * 2 - 1 - cx) / sx + 1) / 2) * this.aspect, ((py * 2 - 1 - cy) / sy + 1) / 2];
  }

  quad(prog, fb, w, h) {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, w, h);
    gl.useProgram(prog.p);
  }

  bind(unit, tex, loc) { const { gl } = this; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(loc, unit); }

  stepWater() {
    const { gl, wave: { u } } = this;
    const [now, next] = this.surface;
    gl.bindVertexArray(null); gl.disable(gl.BLEND);
    this.quad(this.wave, next.fb, next.w, next.h);
    this.bind(0, now.tex, u.uPrev);
    const to = this.touchTo ?? [-9, -9], from = this.touchFrom ?? to;
    gl.uniform4f(u.uTouchAt, from[0], from[1], to[0], to[1]);
    gl.uniform1f(u.uPress, this.press); gl.uniform1f(u.uAspect, this.aspect); gl.uniform1f(u.uRadius, 0.035);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.surface.reverse();
    this.touchFrom = this.touchTo; this.press = 0;
  }

  addPicture(name, image) {
    const { gl } = this, t = this.texture(1, 1, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4), gl.LINEAR);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    this.pictures.set(name, t);
  }

  // One sheet of light: how far the glass bends each part of it, then where it lands, once for each line.
  pass(l, at) {
    const { gl, state: s } = this, n = l.lines.length;
    if (!n) return;
    {
      const { u } = this.bend, [gx, gy] = this.grid;
      gl.bindVertexArray(null); gl.disable(gl.BLEND);
      this.quad(this.bend, this.bent.fb, gx + 1, gy + 1);
      const a = this.maps.get(l.a), b = this.maps.get(l.b);
      this.bind(0, a?.tex ?? this.none, u.uA); this.bind(1, b?.tex ?? this.none, u.uB); this.bind(2, this.surface[0].tex, u.uWave);
      gl.uniform2f(u.uGrid, gx, gy); gl.uniform1f(u.uAspect, this.aspect); gl.uniform1f(u.uTime, this.time + (l.phase ?? 0));
      gl.uniform1f(u.uRipple, l.ripple ?? 0); gl.uniform1f(u.uTouch, s.touch);
      gl.uniform2f(u.uMix, a ? l.mix?.[0] ?? 0 : 0, b ? l.mix?.[1] ?? 0 : 0);
      gl.uniform4fv(u.uWaves, this.waves);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    const { u } = this.land, data = new Float32Array(n * 6);
    l.lines.forEach((x, i) => {
      const p = x.power ?? 1;
      data.set([x.rgb[0] * p, x.rgb[1] * p, x.rgb[2] * p, x.bend, x.push?.[0] ?? 0, x.push?.[1] ?? 0], i * 6);
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.ms); gl.viewport(0, 0, this.w, this.h);
    gl.useProgram(this.land.p); gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuffer); gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 24, 0); gl.vertexAttribDivisor(0, 1);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 24, 16); gl.vertexAttribDivisor(1, 1);
    this.bind(0, this.bent.tex, u.uBend);
    gl.uniform2i(u.uGrid, this.grid[0], this.grid[1]); gl.uniform1f(u.uAspect, this.aspect);
    gl.uniform1f(u.uSpreadWork, l.spreadWork ?? 0); gl.uniform1f(u.uSpreadRipple, l.spreadRipple ?? 0.08);
    gl.uniform4f(u.uPlace, at[0], at[1], at[2], at[3]);
    gl.uniform1f(u.uPixel, (this.aspect / (this.w * at[2])) * (1 / (this.h * at[3])));
    gl.uniform1f(u.uCap, s.cap);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    gl.drawElementsInstanced(gl.TRIANGLES, this.count, gl.UNSIGNED_INT, 0, n);
    gl.disable(gl.BLEND); gl.bindVertexArray(null);
  }

  draw(dt = 1 / 60) {
    const { gl, state: s } = this;
    this.time += dt * s.speed; this.frames++;
    if (s.touch > 0) { this.stepWater(); this.stepWater(); }
    const at = this.place();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.ms); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    for (const l of s.layers) this.pass(l, at);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.ms); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.light.fb);
    gl.blitFramebuffer(0, 0, this.w, this.h, 0, 0, this.w, this.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    // 3. Develop it.
    {
      const { u } = this.develop;
      this.quad(this.develop, null, this.w, this.h);
      this.bind(0, this.light.tex, u.uLight);
      gl.uniform1f(u.uExposure, s.exposure); gl.uniform1f(u.uGrain, s.grain); gl.uniform1f(u.uBase, s.base); gl.uniform1f(u.uToe, s.toe);
      gl.uniform1f(u.uSeed, (this.frames % 251) * 1.37);
      const pic = this.pictures.get(s.picture);
      this.bind(1, pic ?? this.none, u.uTrue); this.bind(2, this.surface[0].tex, u.uWave);
      gl.uniform1f(u.uReveal, pic ? s.reveal : 0); gl.uniform1f(u.uTouch, s.touch); gl.uniform1f(u.uAspect, this.aspect);
      gl.uniform4f(u.uPlace, at[0], at[1], at[2], at[3]); gl.uniform2f(u.uSize, this.w, this.h); gl.uniform1f(u.uClock, this.time);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  }
}

// Read a map made by tools/make-light.mjs: a small header, then 16-bit steps between neighbours, gzipped.
export async function readMap(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} ${r.status}`);
  const plain = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const head = new Float32Array(plain, 0, 4), [W, H, aspect, scale] = head, n = (W + 1) * (H + 1);
  const lo = new Uint8Array(plain, 16, n * 2), hi = new Uint8Array(plain, 16 + n * 2, n * 2);
  const data = new Float32Array(n * 2);
  for (let c = 0; c < 2; c++) for (let j = 0; j <= H; j++) {
    let v = 0;
    for (let i = 0; i <= W; i++) {
      const k = c * n + j * (W + 1) + i;
      v = (v + (((hi[k] << 8) | lo[k]) << 16 >> 16)) << 16 >> 16;
      data[(j * (W + 1) + i) * 2 + c] = (v / 32767) * scale;
    }
  }
  return { W, H, aspect, data };
}
