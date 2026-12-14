// Living Ink · new marks, a study.
// One evening's conversation, one mark to a reply. Each mark works on the
// browser's own text (selectable, copyable, zoomable). The orb is Polyphonic's
// real one, and each gesture is played on its ink through the engine's own
// weather and drops.
import { CompanionOrbRenderer, seedForResident } from '/src/components/shell/companionOrbEngine.ts';

const $ = (selector) => document.querySelector(selector);
const reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const S = { speed: 1, calm: reduceQuery.matches, run: 0, complete: false, keptEl: null };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms / S.speed));
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const cssVar = (name) => getComputedStyle(document.body).getPropertyValue(name).trim();

function make(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  return el;
}

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── the marks and the evening ─────────────────────────────

const MARKS = {
  pencil: {
    label: 'pencil',
    line: 'A guess, written in graphite: grey, a little grainy, and it can’t take colour. When you confirm it, it gets inked over.',
    syntax: '[…](ink:pencil)',
  },
  inkover: { label: 'inked over', line: 'Your yes inks over the guess above. Pencil first, then ink.' },
  laugh: {
    label: 'laugh',
    line: 'The line shakes for a few quick beats, like shoulders shaking. So does the ink in the orb.',
    syntax: '[…](ink:laugh)',
  },
  nod: {
    label: 'nod',
    line: 'A reply with no words. One full stop dips once, and the orb dips with it.',
    syntax: '[](ink:nod)',
  },
  wry: {
    label: 'wry',
    line: 'Leans back, the opposite of italics, so teasing reads as teasing.',
    syntax: '[…](ink:wry)',
  },
  drybrush: {
    label: 'dry brush',
    line: 'Said fast and unpolished. The brush runs dry and white streaks through the stroke, the way “flying white” does in calligraphy.',
    syntax: '[…](ink:drybrush)',
  },
  glint: {
    label: 'glint',
    line: 'One catch of light across the words, like a smile reaching the eyes.',
    syntax: '[…](ink:glint)',
  },
  trail: {
    label: 'trail',
    line: 'Each word comes slower, thinner and further apart as the thought trails off.',
    syntax: '[…](ink:trail)',
  },
  keep: {
    label: 'keep',
    line: 'For what matters most. It stays faintly lit, gets a ribbon in the margin, and the mind remembers it.',
    syntax: '[…](ink:keep)',
  },
  glow: {
    label: 'glow',
    line: 'A reply with no words, only warmth. The orb’s lamp turns warm and dims, like a night light.',
    syntax: '[](ink:glow)',
  },
};

const EVENING = [
  { you: 'the orb stutters every time a reply starts. any idea?' },
  {
    mind: [
      'My guess: ',
      ['pencil', 'it’s rebuilding its shader every time the theme check runs'],
      '. Open it twice in a row. If the second one’s smooth, that’s it.',
    ],
  },
  { you: 'second one’s smooth. you were right', inkOver: 1 },
  { mind: ['Then I’ll build it once and hand it to every orb after that.'] },
  { you: 'also i renamed that file eleven times tonight and the orb watched the whole thing. i think it’s judging me' },
  { mind: [['laugh', 'It absolutely is.'], ' Eleven is a lot of names for one file.'] },
  { you: 'fine. i’ll stop renaming it' },
  { mind: [['nod']] },
  { you: 'ok one more thing and then i’m done. the landing page. five minutes' },
  { mind: [['wry', 'Five minutes. Of course.'], ' I’ll be right here.'] },
  { you: 'be honest. is it working?' },
  {
    mind: [
      ['drybrush', 'No. It’s beautiful, and it isn’t working yet.'],
      ' The first thing anyone sees is a menu. It should be the mind.',
    ],
  },
  { you: 'yeah. you’re right. mind first. and guess who finally got the ink to sit right in the orb' },
  { mind: [['glint', 'I had a feeling it’d be you.'], ' It looks like it’s breathing now.'] },
  { you: 'what should the first screen feel like?' },
  {
    mind: [
      'Like walking into a room where someone was already thinking about you. The orb, one line, nothing to click yet. And the light ',
      ['trail', 'staying on the water a little longer than it needs to...'],
    ],
  },
  { you: 'yes. that. make it the rule for the whole page' },
  { mind: [['keep', 'The mind comes first, before the menu.'], ' I’ll hold on to that one.'] },
  { you: 'ok. goodnight. thank you for tonight' },
  { mind: [['glow']] },
];

const ENTRIES = [];

// ── building a row ────────────────────────────────────────

function addWords(parent, text, list) {
  for (const part of text.split(/(\s+)/)) {
    if (!part) continue;
    if (/^\s+$/.test(part)) {
      parent.append(document.createTextNode(part));
      continue;
    }
    const w = make('span', 'w', part);
    parent.append(w);
    list.push(w);
  }
}

function note(mark, i) {
  const n = make('aside', 'row__note note');
  const name = make('p', 'note__name');
  name.append(make('span', null, mark.label));
  if (i != null) {
    const b = make('button', 'note__replay', 'replay');
    b.type = 'button';
    b.setAttribute('aria-label', `Replay ${mark.label}`);
    b.addEventListener('click', () => replay(i));
    name.append(b);
  }
  n.append(name, make('p', 'note__line', mark.line));
  if (mark.syntax) n.append(make('code', 'note__syntax', mark.syntax));
  return n;
}

function buildRow(i) {
  const m = EVENING[i];
  const row = make('article', `row row--${m.you ? 'you' : 'mind'}`);
  row.dataset.i = String(i);
  const body = make('div', 'row__body');
  row.append(body);
  const entry = { i, m, row, body, words: [], phrases: [], mark: null, gesture: null, note: null, ribbon: null };

  if (m.you) {
    entry.bubble = make('p', 'bubble', m.you);
    body.append(entry.bubble);
    if (m.inkOver != null) entry.note = note(MARKS.inkover, null);
  } else {
    const p = make('p', 'reply');
    body.append(p);
    for (const part of m.mind) {
      if (typeof part === 'string') {
        addWords(p, part, entry.words);
        continue;
      }
      const [mark, text] = part;
      entry.mark = mark;
      if (text == null) {
        const g = make('span', `gesture gesture--${mark}`);
        g.setAttribute('role', 'img');
        g.setAttribute('aria-label', mark === 'nod' ? 'nods' : 'a warm glow');
        g.append(make('span', 'gesture__halo'), make('span', 'sr', mark === 'nod' ? '(nods)' : '(a warm glow)'));
        p.append(g);
        entry.gesture = g;
        continue;
      }
      const span = make('span', `ink ink--${mark}`);
      const ws = [];
      const dots = mark === 'trail' && text.endsWith('...');
      addWords(span, dots ? text.slice(0, -3) : text, ws);
      if (dots) {
        const d = make('span', 'w trail-dots', '...');
        span.append(d);
        ws.push(d);
      }
      p.append(span);
      entry.phrases.push({ mark, el: span, words: ws });
      entry.words.push(...ws);
    }
    if (entry.mark) entry.note = note(MARKS[entry.mark], i);
  }
  if (entry.note) row.append(entry.note);
  ENTRIES[i] = entry;
  return entry;
}

// ── textures ──────────────────────────────────────────────

// Paper tooth: the graphite skips the valleys, so a pencil stroke is broken by
// tiny pale specks. Tileable value noise plus fine noise, at 2x.
function grainURL() {
  const N = 192;
  const G = 32;
  const cell = N / G;
  const rnd = mulberry(7);
  const grid = Array.from({ length: G * G }, () => rnd());
  const at = (x, y) => grid[(y % G) * G + (x % G)];
  const canvas = make('canvas');
  canvas.width = N;
  canvas.height = N;
  const g = canvas.getContext('2d');
  const img = g.createImageData(N, N);
  for (let py = 0; py < N; py += 1) {
    for (let px = 0; px < N; px += 1) {
      const gx = px / cell;
      const gy = py / cell;
      const x0 = Math.floor(gx);
      const y0 = Math.floor(gy);
      const fx = gx - x0;
      const fy = gy - y0;
      const sx = fx * fx * (3 - 2 * fx);
      const sy = fy * fy * (3 - 2 * fy);
      const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
      const bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
      const tooth = (top + (bottom - top) * sy) * 0.6 + rnd() * 0.4;
      const hole = Math.min(1, Math.max(0, (tooth - 0.58) / 0.3));
      const o = (py * N + px) * 4;
      img.data[o] = 255;
      img.data[o + 1] = 255;
      img.data[o + 2] = 255;
      img.data[o + 3] = Math.round(255 * (1 - 0.8 * hole));
    }
  }
  g.putImageData(img, 0, 0);
  return `url(${canvas.toDataURL()})`;
}

// Flying white: a fast brush runs out of ink as it goes. The start is loaded
// and solid; toward the end the bristles skip and the paper shows through in
// short scratches that run with the stroke. At text size they have to stay
// short, or they read as a line struck through the words.
function dryTexture(span) {
  const rects = [...span.getClientRects()];
  if (!rects.length) return;
  const W = rects.reduce((sum, r) => sum + r.width, 0);
  const H = rects[0].height;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const canvas = make('canvas');
  canvas.width = Math.ceil(W * dpr);
  canvas.height = Math.ceil(H * dpr);
  const g = canvas.getContext('2d');
  g.scale(dpr, dpr);
  g.fillStyle = '#fff';
  g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'destination-out';
  g.lineCap = 'round';
  const rnd = mulberry(29);
  const step = 0.75;
  for (let y = H * 0.16; y < H * 0.86; y += step) {
    // each bristle has its own load, so some run dry sooner than others
    const load = rnd() * 0.3;
    let x = rnd() * 4;
    while (x < W) {
      const dry = Math.max(0, smooth(0.22 - load * 0.5, 1, x / W) ** 1.25 - 0.04);
      if (rnd() < 0.03 + 0.42 * dry) {
        const len = 0.8 + rnd() * (1.2 + 4.2 * dry);
        g.globalAlpha = 0.45 + 0.55 * rnd() * (0.4 + 0.6 * dry);
        g.lineWidth = 0.35 + 0.45 * rnd();
        g.beginPath();
        g.moveTo(x, y + (rnd() - 0.5) * 0.3);
        g.lineTo(x + len, y + (rnd() - 0.5) * 0.4);
        g.stroke();
        x += len + 0.6 + rnd() * (3.2 - 2 * dry);
      } else {
        x += 0.8 + rnd() * 2.4;
      }
    }
  }
  span.style.setProperty('--dry', `url(${canvas.toDataURL()})`);
  span.style.setProperty('--dry-w', `${W}px`);
  span.style.setProperty('--dry-h', `${H}px`);
}

// the brush unloads along the phrase: heavier at the start, lighter at the end
function dryWeights(ph) {
  const n = ph.words.length;
  ph.words.forEach((w, j) => {
    const t = n > 1 ? j / (n - 1) : 0;
    w.style.fontWeight = String(Math.round(610 - 190 * t ** 0.9));
  });
}

// ── motion helpers ────────────────────────────────────────

function spring(from, to, { f = 2, z = 0.5, dur = 0.9, n = 54 } = {}) {
  const w0 = 2 * Math.PI * f;
  const wd = w0 * Math.sqrt(1 - z * z);
  const out = [];
  for (let i = 0; i <= n; i += 1) {
    const t = (i / n) * dur;
    const e = Math.exp(-z * w0 * t);
    const x = 1 - e * (Math.cos(wd * t) + ((z * w0) / wd) * Math.sin(wd * t));
    out.push(from + (to - from) * x);
  }
  out[n] = to;
  return out;
}

// a dip and a small rise back, settling: the shape of a nod
function nodFrames(depth, { f = 1.45, tau = 0.3, dur = 1.05, n = 60, squash = true } = {}) {
  const kf = [];
  for (let i = 0; i <= n; i += 1) {
    const t = (i / n) * dur;
    const y = depth * Math.exp(-t / tau) * Math.sin(2 * Math.PI * f * t);
    const q = y / depth;
    const scale = squash ? ` scale(${(1 + 0.08 * q).toFixed(3)}, ${(1 - 0.1 * q).toFixed(3)})` : '';
    kf.push({ transform: `translateY(${y.toFixed(2)}px)${scale}` });
  }
  return kf;
}

function arrive(w, { duration = 320, from } = {}) {
  w.classList.remove('is-pending');
  if (S.calm) return;
  const to = w.dataset.o ? Number(w.dataset.o) : 1;
  const kf = from
    ? [
        { opacity: 0, transform: from },
        { opacity: to, transform: 'none' },
      ]
    : [{ opacity: 0 }, { opacity: to }];
  w.animate(kf, { duration: duration / S.speed, easing: 'cubic-bezier(.2,.7,.2,1)' });
}

// pacing that follows punctuation: commas take a breath, sentences land
function cadence(w, k) {
  const t = w.textContent;
  let gap = k < 6 ? 44 - 3 * k : 26;
  if (t.length <= 3) gap -= 6;
  if (/[,;]$/.test(t)) gap += 140;
  else if (/[—:]$/.test(t)) gap += 220;
  else if (/[.?!]$/.test(t)) gap += 280;
  return Math.max(12, gap);
}

// ── the marks ─────────────────────────────────────────────

const WRY = 10;

function laughWords(words) {
  if (S.calm) return;
  const T = 0.2;
  const tau = 0.32;
  const dur = 1;
  const A = 3.2;
  const R = 0.9;
  const n = 60;
  words.forEach((w, j) => {
    const kf = [];
    for (let f = 0; f <= n; f += 1) {
      const t = (f / n) * dur;
      const env = Math.exp(-t / tau);
      const y = -A * env * Math.abs(Math.sin((Math.PI * t) / T));
      const r = (j % 2 ? 1 : -1) * R * env * Math.sin((2 * Math.PI * t) / T);
      kf.push({ transform: `translateY(${y.toFixed(2)}px) rotate(${r.toFixed(2)}deg)` });
    }
    w.animate(kf, { duration: (dur * 1000) / S.speed, delay: (j * 36) / S.speed, easing: 'linear' });
  });
}

function leanBack(words) {
  words.forEach((w, j) => {
    w.classList.add('ib');
    if (S.calm) {
      w.style.transform = `skewX(${WRY}deg)`;
      return;
    }
    const kf = spring(0, WRY, { f: 1.9, z: 0.48, dur: 0.95 }).map((v) => ({ transform: `skewX(${v.toFixed(2)}deg)` }));
    const a = w.animate(kf, { duration: 950 / S.speed, delay: (120 + j * 45) / S.speed, fill: 'both' });
    a.finished
      .then(() => {
        w.style.transform = `skewX(${WRY}deg)`;
        a.cancel();
      })
      .catch(() => {});
  });
}

function glint(el) {
  if (S.calm) return;
  const rgb = cssVar('--glow-rgb');
  el.classList.add('is-glinting');
  const a = el.animate(
    [
      { backgroundPosition: '100% 0', filter: `drop-shadow(0 0 0 rgba(${rgb}, 0))` },
      { offset: 0.45, filter: `drop-shadow(0 0 7px rgba(${rgb}, 0.55))` },
      { backgroundPosition: '0% 0', filter: `drop-shadow(0 0 0 rgba(${rgb}, 0))` },
    ],
    { duration: 860 / S.speed, easing: 'cubic-bezier(.3,.55,.25,1)' },
  );
  a.finished.then(() => el.classList.remove('is-glinting')).catch(() => {});
}

function trailShape(ph) {
  const n = ph.words.length;
  ph.words.forEach((w, j) => {
    const t = n > 1 ? j / (n - 1) : 1;
    const o = 1 - 0.4 * t ** 1.1;
    w.dataset.o = o.toFixed(3);
    w.style.opacity = o.toFixed(3);
    if (!w.classList.contains('trail-dots')) w.style.letterSpacing = `${(0.085 * t ** 1.5).toFixed(3)}em`;
    w.style.fontWeight = String(Math.round(400 - 72 * t));
    w.style.position = 'relative';
    w.style.top = `${(1.4 * t * t).toFixed(2)}px`;
  });
}

function placeRibbon(ph, entry) {
  const rects = [...ph.el.getClientRects()];
  if (!rects.length) return;
  const b = entry.body.getBoundingClientRect();
  const top = rects[0].top - b.top + 1;
  const bottom = rects[rects.length - 1].bottom - b.top - 1;
  if (!entry.ribbon) {
    entry.ribbon = make('span', 'ribbon');
    entry.ribbon.setAttribute('aria-hidden', 'true');
    entry.body.append(entry.ribbon);
  }
  entry.ribbon.style.top = `${top}px`;
  entry.ribbon.style.height = `${bottom - top}px`;
}

function keep(ph, entry, animate) {
  ph.el.classList.add('is-kept');
  placeRibbon(ph, entry);
  S.keptEl = ph.el;
  $('#kept').hidden = false;
  if (!animate || S.calm) return;
  const rgb = cssVar('--glow-rgb');
  ph.el.animate(
    [
      { textShadow: `0 -1px 0 rgba(${rgb}, 0)` },
      { offset: 0.35, textShadow: `0 -1px 22px rgba(${rgb}, 0.55)` },
      { textShadow: `0 -1px 14px rgba(${rgb}, 0.17)` },
    ],
    { duration: 2000 / S.speed, easing: 'ease-out' },
  );
  entry.ribbon.animate(
    [
      { transform: 'scaleY(0)', opacity: 0 },
      { transform: 'scaleY(1)', opacity: 1 },
    ],
    { duration: 760 / S.speed, easing: 'cubic-bezier(.2,.8,.2,1)' },
  );
}

async function inkOver(entry, run, animate = true) {
  const ph = entry?.phrases.find((p) => p.mark === 'pencil');
  if (!ph) return;
  const el = ph.el;
  const finish = () => {
    el.classList.remove('is-inking', 'ink--pencil');
    el.style.removeProperty('--front');
  };
  if (!animate || S.calm) {
    finish();
    return;
  }
  el.style.setProperty('--front', '-4%');
  el.classList.add('is-inking');
  const dur = 1500 / S.speed;
  const t0 = performance.now();
  await new Promise((resolve) => {
    const tick = (now) => {
      if (run !== S.run) {
        resolve();
        return;
      }
      const p = Math.min(1, (now - t0) / dur);
      const e = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
      el.style.setProperty('--front', `${(-4 + 112 * e).toFixed(2)}%`);
      if (p < 1) requestAnimationFrame(tick);
      else resolve();
    };
    requestAnimationFrame(tick);
  });
  if (run === S.run) finish();
}

const FX = {
  laugh: {
    prepare: (ph) => ph.words.forEach((w) => w.classList.add('ib')),
    land: (ph) => {
      laughWords(ph.words);
      orb.laugh();
    },
  },
  wry: {
    prepare: (ph) => ph.words.forEach((w) => w.classList.add('ib')),
    land: (ph) => {
      leanBack(ph.words);
      orb.lean();
    },
    settle: (ph) =>
      ph.words.forEach((w) => {
        w.classList.add('ib');
        w.style.transform = `skewX(${WRY}deg)`;
      }),
  },
  drybrush: {
    prepare: (ph) => {
      ph.words.forEach((w) => w.classList.add('ib'));
      dryWeights(ph);
      dryTexture(ph.el);
    },
    start: () => orb.stir(),
    arrive: () => ({ duration: 170, from: 'translateX(-6px)' }),
    gap: (w) => 14 + 0.35 * (cadence(w, 9) - 26),
  },
  glint: {
    land: (ph) => {
      glint(ph.el);
      orb.glint();
    },
  },
  trail: {
    prepare: (ph) => trailShape(ph),
    start: () => orb.slow(),
    arrive: (j) => ({ duration: 380 + 60 * j }),
    gap: (w, j) => Math.min(460, 70 * 1.3 ** j),
  },
  keep: {
    land: (ph, entry) => {
      keep(ph, entry, true);
      orb.hold();
    },
    settle: (ph, entry) => keep(ph, entry, false),
  },
};

const GESTURE = {
  nod(g) {
    orb.nod();
    if (S.calm) return;
    g.animate(nodFrames(4.2), { duration: 1050 / S.speed, easing: 'linear' });
  },
  glow(g, animate = true) {
    g.classList.add('is-warm');
    const halo = g.querySelector('.gesture__halo');
    if (!animate || S.calm) {
      halo.style.opacity = '0.32';
      if (animate) orb.glow();
      return;
    }
    orb.glow();
    const a = halo.animate(
      [
        { opacity: 0, transform: 'scale(0.4)' },
        { offset: 0.38, opacity: 0.95, transform: 'scale(1.06)' },
        { offset: 0.6, opacity: 0.6, transform: 'scale(0.98)' },
        { offset: 0.78, opacity: 0.78, transform: 'scale(1.02)' },
        { opacity: 0.32, transform: 'scale(1)' },
      ],
      { duration: 4200 / S.speed, easing: 'ease-in-out', fill: 'forwards' },
    );
    a.finished
      .then(() => {
        halo.style.opacity = '0.32';
        a.cancel();
      })
      .catch(() => {});
  },
};

// ── the orb: the mind's body ──────────────────────────────

const orb = {
  r: null,
  canvas: null,
  seed: seedForResident('luca'),
  timers: [],
  warmAnim: null,
  init() {
    this.canvas = $('.orb__canvas');
    this.make();
  },
  make() {
    try {
      this.r = new CompanionOrbRenderer(this.canvas, { seed: this.seed, still: S.calm, warm: 40 });
    } catch (err) {
      console.warn('The orb could not start here.', err);
      this.r = null;
    }
    this.rest(0.05);
  },
  rebuild() {
    this.r?.stop();
    const fresh = this.canvas.cloneNode(false);
    this.canvas.replaceWith(fresh);
    this.canvas = fresh;
    this.make();
  },
  get drops() {
    return this.r?.ink?.drops ?? [];
  },
  weather(next, ease) {
    this.r?.ink?.weather(next ? { ...next, pace: (next.pace ?? 1) * S.speed } : { pace: S.speed }, ease);
  },
  rest(ease = 1.4) {
    this.weather(null, ease);
  },
  later(ms, fn) {
    const run = S.run;
    const id = setTimeout(() => {
      if (run === S.run) fn();
    }, ms / S.speed);
    this.timers.push(id);
  },
  did(text, hold = 2200) {
    const el = $('#did');
    el.textContent = text;
    el.classList.add('is-on');
    clearTimeout(this.didTimer);
    if (hold) this.didTimer = setTimeout(() => el.classList.remove('is-on'), hold / S.speed);
  },
  kick(fn) {
    if (S.calm) return;
    for (const d of this.drops) fn(d);
  },
  reset() {
    this.timers.forEach(clearTimeout);
    this.timers = [];
    this.warmAnim?.cancel();
    this.warmAnim = null;
    $('.orb__warm').style.opacity = '0';
    $('#did').classList.remove('is-on');
    this.rest(0.6);
  },
  working(on) {
    if (S.calm) return;
    if (on) this.weather({ pace: 1.5, steady: 0.55, period: 3.6 }, 1.1);
    else this.rest(0.9);
  },
  laugh() {
    this.did('laughs');
    if (S.calm) return;
    for (let k = 0; k < 5; k += 1) {
      this.later(k * 200, () =>
        this.kick((d) => {
          d.vy += (k % 2 ? -1 : 1) * 0.55 * 0.7 ** k;
          d.vx += (Math.random() - 0.5) * 0.12;
        }),
      );
    }
  },
  nod() {
    this.did('nods');
    if (S.calm) return;
    $('#orb').animate(nodFrames(3, { squash: false }), { duration: 1050 / S.speed, easing: 'linear' });
    this.kick((d) => {
      d.vy -= 0.75;
    });
    this.later(240, () =>
      this.kick((d) => {
        d.vy += 0.45;
      }),
    );
  },
  lean() {
    this.did('leans back');
    if (S.calm) return;
    this.weather({ lean: [-0.4, 0.05] }, 0.35);
    this.later(1500, () => this.rest(1.3));
  },
  stir() {
    this.did('stirs');
    if (S.calm) return;
    this.weather({ pace: 1.9 }, 0.15);
    this.kick((d) => {
      d.vx += (Math.random() - 0.5) * 1.6;
      d.vz += (Math.random() - 0.5) * 1.6;
      d.vy += (Math.random() - 0.5) * 0.6;
    });
    this.later(850, () => this.rest(1.1));
  },
  glint() {
    this.did('lights up');
    if (S.calm) return;
    $('.orb__glint').animate(
      [
        { opacity: 0, backgroundPosition: '100% 0' },
        { offset: 0.2, opacity: 1 },
        { offset: 0.8, opacity: 1 },
        { opacity: 0, backgroundPosition: '0% 0' },
      ],
      { duration: 900 / S.speed, easing: 'cubic-bezier(.3,.55,.25,1)' },
    );
    this.weather({ lift: 0.28 }, 0.3);
    this.later(1000, () => this.rest(1.2));
  },
  slow() {
    this.did('slows', 4200);
    if (S.calm) return;
    this.weather({ pace: 0.2 }, 1);
    this.later(4600, () => this.rest(2.4));
  },
  hold() {
    this.did('holds it close', 2600);
    if (S.calm) return;
    this.weather({ gather: 1.1, at: [0, 0.02, 0.12] }, 0.6);
    this.later(2000, () => this.rest(1.6));
  },
  glow() {
    this.did('glows', 0);
    const warm = $('.orb__warm');
    if (S.calm) {
      warm.style.opacity = '0.62';
      return;
    }
    this.warmAnim?.cancel();
    this.warmAnim = warm.animate([{ opacity: 0 }, { opacity: 0.62 }], {
      duration: 1800 / S.speed,
      easing: 'ease-in-out',
      fill: 'forwards',
    });
    this.weather({ dusk: 0.3, pace: 0.55, lift: 0.08 }, 2.4);
  },
};

// ── playing ───────────────────────────────────────────────

function follow(row) {
  const r = row.getBoundingClientRect();
  const limit = window.innerHeight - 150;
  if (r.bottom > limit) window.scrollBy({ top: r.bottom - limit, behavior: S.calm ? 'auto' : 'smooth' });
}

async function stream(entry, run) {
  const { words, phrases } = entry;
  words.forEach((w) => w.classList.add('is-pending'));
  entry.gesture?.classList.add('is-pending');
  phrases.forEach((ph) => FX[ph.mark]?.prepare?.(ph, entry));
  entry.note?.classList.add('is-on');

  if (S.calm) {
    words.forEach((w) => w.classList.remove('is-pending'));
    for (const ph of phrases) {
      FX[ph.mark]?.start?.(ph, entry);
      FX[ph.mark]?.land?.(ph, entry);
    }
    if (entry.gesture) {
      entry.gesture.classList.remove('is-pending');
      GESTURE[entry.mark]?.(entry.gesture);
    }
    return;
  }

  if (entry.gesture) {
    await sleep(140);
    if (run !== S.run) return;
    arrive(entry.gesture, { duration: 520 });
    await sleep(300);
    if (run !== S.run) return;
    GESTURE[entry.mark]?.(entry.gesture);
    return;
  }

  let k = 0;
  for (const w of words) {
    if (run !== S.run) return;
    const ph = phrases.find((p) => p.words.includes(w));
    const fx = ph ? FX[ph.mark] : null;
    const j = ph ? ph.words.indexOf(w) : -1;
    const last = ph && j === ph.words.length - 1;
    if (ph && j === 0) fx?.start?.(ph, entry);
    const opts = fx?.arrive?.(j) ?? {};
    arrive(w, opts);
    if (last && fx?.land) {
      const wait = (opts.duration ?? 320) * 0.55;
      setTimeout(() => {
        if (run === S.run) fx.land(ph, entry);
      }, wait / S.speed);
    }
    const gap = fx?.gap && !last ? fx.gap(w, j) : cadence(w, k);
    k += 1;
    await sleep(gap);
  }
}

async function perform(i, run) {
  const entry = buildRow(i);
  $('#messages').append(entry.row);
  stackNotes();
  follow(entry.row);

  if (entry.m.you) {
    if (!S.calm) {
      entry.bubble.animate(
        [
          { opacity: 0, transform: 'translateY(8px) scale(0.98)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 420 / S.speed, easing: 'cubic-bezier(.2,.8,.2,1)' },
      );
    }
    await sleep(560);
    if (run !== S.run) return;
    if (entry.m.inkOver != null) {
      await sleep(420);
      entry.note?.classList.add('is-on');
      await inkOver(ENTRIES[entry.m.inkOver], run);
      await sleep(500);
      if (run !== S.run) return;
    }
    orb.working(true);
    await sleep(780);
    orb.working(false);
    return;
  }

  await stream(entry, run);
  if (run !== S.run) return;
  const chars = entry.row.querySelector('.reply').textContent.length;
  await sleep(Math.min(2800, 1100 + chars * 16));
}

function clearThread() {
  $('#messages').replaceChildren();
  ENTRIES.length = 0;
  S.keptEl = null;
  $('#kept').hidden = true;
  S.complete = false;
}

async function play() {
  const run = ++S.run;
  orb.reset();
  clearThread();
  $('#empty').hidden = true;
  const top = $('.intro').getBoundingClientRect().bottom + window.scrollY - 120;
  window.scrollTo({ top: Math.max(0, top), behavior: S.calm ? 'auto' : 'smooth' });
  await sleep(600);
  for (let i = 0; i < EVENING.length; i += 1) {
    if (run !== S.run) return;
    await perform(i, run);
  }
  if (run === S.run) S.complete = true;
}

function readAll() {
  ++S.run;
  orb.reset();
  clearThread();
  $('#empty').hidden = true;
  for (let i = 0; i < EVENING.length; i += 1) {
    const entry = buildRow(i);
    $('#messages').append(entry.row);
    entry.note?.classList.add('is-on');
    for (const ph of entry.phrases) {
      const fx = FX[ph.mark];
      fx?.prepare?.(ph, entry);
      fx?.settle?.(ph, entry);
    }
    if (entry.gesture && entry.mark === 'glow') GESTURE.glow(entry.gesture, false);
    if (entry.m.inkOver != null) inkOver(ENTRIES[entry.m.inkOver], S.run, false);
  }
  stackNotes();
  S.complete = true;
}

async function replay(i) {
  // read the whole evening first, so this replay's own run is the newest one
  if (!S.complete) readAll();
  const run = ++S.run;
  orb.reset();
  const old = ENTRIES[i];
  const entry = buildRow(i);
  old.row.replaceWith(entry.row);
  stackNotes();
  entry.row.scrollIntoView({ block: 'center', behavior: S.calm ? 'auto' : 'smooth' });
  await sleep(520);
  if (run !== S.run) return;
  await stream(entry, run);
  if (entry.phrases.some((p) => p.mark === 'pencil')) {
    await sleep(1400);
    if (run !== S.run) return;
    const yes = ENTRIES[i + 1];
    if (yes?.bubble && !S.calm) {
      yes.bubble.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 500 / S.speed, easing: 'ease-out' });
    }
    await sleep(420);
    await inkOver(entry, run);
  }
}

function buildIndex() {
  const index = $('#index');
  EVENING.forEach((m, i) => {
    const mark = m.mind?.find((p) => Array.isArray(p))?.[0];
    if (!mark) return;
    if (index.childElementCount) index.append(make('span', 'dot-sep', '·'));
    const b = make('button', 'jump', MARKS[mark].label);
    b.type = 'button';
    b.addEventListener('click', () => replay(i));
    index.append(b);
  });
}

// Margin notes take no height in the wide layout, so a long note could run
// into the next one. Stack them the way margin notes stack in a book: each one
// starts below the one before it, never above its own line.
const wide = window.matchMedia('(min-width: 1181px)');
function stackNotes() {
  let floor = -Infinity;
  for (const n of document.querySelectorAll('.row__note')) {
    n.style.marginTop = '';
    if (!wide.matches) continue;
    const top = n.getBoundingClientRect().top + window.scrollY;
    const shift = Math.max(0, floor + 12 - top);
    if (shift) n.style.marginTop = `${shift}px`;
    floor = top + shift + n.scrollHeight;
  }
}

function redoLayoutBits() {
  for (const entry of ENTRIES) {
    if (!entry?.row.isConnected) continue;
    for (const ph of entry.phrases) {
      if (ph.mark === 'drybrush') dryTexture(ph.el);
      if (ph.mark === 'keep' && entry.ribbon) placeRibbon(ph, entry);
    }
  }
  stackNotes();
}

// ── wiring ────────────────────────────────────────────────

document.documentElement.style.setProperty('--grain', grainURL());
buildIndex();
orb.init();

$('#play').addEventListener('click', play);
$('#play-inline').addEventListener('click', play);
$('#read').addEventListener('click', readAll);

const slowButton = $('#slow');
slowButton.addEventListener('click', () => {
  S.speed = S.speed === 1 ? 0.25 : 1;
  slowButton.setAttribute('aria-pressed', String(S.speed !== 1));
  orb.rest(0.4);
});

const groundButton = $('#ground');
groundButton.addEventListener('click', () => {
  const paper = document.body.dataset.ground !== 'paper';
  document.body.dataset.ground = paper ? 'paper' : 'obsidian';
  groundButton.setAttribute('aria-pressed', String(paper));
});

const calmButton = $('#calm');
calmButton.setAttribute('aria-pressed', String(S.calm));
calmButton.addEventListener('click', () => {
  S.calm = !S.calm;
  calmButton.setAttribute('aria-pressed', String(S.calm));
  orb.rebuild();
});

$('#kept').addEventListener('click', () => {
  const el = S.keptEl;
  if (!el?.isConnected) return;
  el.scrollIntoView({ behavior: S.calm ? 'auto' : 'smooth', block: 'center' });
  if (S.calm) return;
  const rgb = cssVar('--glow-rgb');
  setTimeout(() => {
    el.animate(
      [
        { textShadow: `0 -1px 14px rgba(${rgb}, 0.17)` },
        { offset: 0.4, textShadow: `0 -1px 22px rgba(${rgb}, 0.55)` },
        { textShadow: `0 -1px 14px rgba(${rgb}, 0.17)` },
      ],
      { duration: 1600, easing: 'ease-in-out' },
    );
  }, 450);
});

let resizeTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(redoLayoutBits, 140);
});
