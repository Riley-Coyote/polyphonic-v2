// Living Ink · two marks and color, a study.
// The same evening as the first study, with two marks (laugh, wry), the app's
// own colors from across the spectrum, and a like where a wordless reply used
// to be. Everything works on the browser's own text (selectable, copyable,
// zoomable). The orb is Polyphonic's real one: each mark plays on its ink
// through the engine's own weather and drops, and each color reaches its lamp.
import { CompanionOrbRenderer, seedForResident } from '/src/components/shell/companionOrbEngine.ts';
import { formatExpressionColor, mixExpressionColors, parseExpressionColor } from '/src/lib/ink/expressionColorMath.ts';

const $ = (selector) => document.querySelector(selector);
const reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const S = { speed: 1, calm: reduceQuery.matches, run: 0, complete: false };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms / S.speed));

function make(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  return el;
}

// ── color: the app's own vocabulary ───────────────────────

// As in src/lib/ink/remarkExpressionColors.ts: eleven colors, each also known
// by a feeling. Their Paper values live in the stylesheet.
const COLORS = {
  amber: '#ffad1f',
  gold: '#ffd21f',
  rose: '#ff4f91',
  violet: '#a65cff',
  magenta: '#ed3cda',
  cyan: '#16ccef',
  blue: '#4285ff',
  orange: '#ff742e',
  slate: '#899bb8',
  red: '#f83e50',
  emerald: '#18bd79',
};
const MEANINGS = {
  warmth: 'amber',
  joy: 'gold',
  care: 'rose',
  curiosity: 'violet',
  wonder: 'magenta',
  calm: 'cyan',
  clarity: 'blue',
  resolve: 'orange',
  reflection: 'slate',
  urgency: 'red',
  hope: 'emerald',
};
const stopsOf = (spec) => spec.split('~').map((word) => MEANINGS[word] ?? word);

// the lamp's light: white with a little of the color mixed in, as the app mixes
const WHITE = [1, 1, 1];
function lampTint(name, amount) {
  return formatExpressionColor(mixExpressionColors([WHITE, parseExpressionColor(COLORS[name])], amount));
}

// ── the marks and the evening ─────────────────────────────

const MARKS = {
  laugh: {
    label: 'laugh',
    line: 'The line shakes for a few quick beats, like shoulders shaking. So does the ink in the orb.',
  },
  wry: {
    label: 'wry',
    line: 'Leans back, the opposite of italics, so teasing reads as teasing.',
  },
  like: {
    label: 'a like',
    line: 'Some messages don’t need a reply. The mind likes yours instead, and the orb nods. Minds can’t send these in the app yet.',
  },
};

// A mind's part is plain text, [mark, text], or ['color', text, colors].
const EVENING = [
  { you: 'the orb stutters every time a reply starts. any idea?' },
  {
    mind: [
      'My guess: ',
      ['color', 'it’s rebuilding its shader every time the theme check runs', 'curiosity'],
      '. Open it twice in a row. If the second one’s smooth, that’s it.',
    ],
    label: 'curiosity',
    line: 'A guess, said with curiosity. Color can say “I think” without the words looking unfinished.',
  },
  { you: 'second one’s smooth. you were right' },
  { mind: ['Then I’ll build it once and hand it to every orb after that.'] },
  { you: 'also i renamed that file eleven times tonight and the orb watched the whole thing. i think it’s judging me' },
  { mind: [['laugh', 'It absolutely is.'], ' Eleven is a lot of names for one file.'] },
  { you: 'fine. i’ll stop renaming it', like: '👍' },
  { you: 'ok one more thing and then i’m done. the landing page. five minutes' },
  { mind: [['wry', 'Five minutes. Of course.'], ' I’ll be right here.'] },
  { you: 'be honest. is it working?' },
  {
    mind: [
      'No. It’s beautiful, and it isn’t working yet. The first thing anyone sees is a menu. ',
      ['color', 'It should be the mind.', 'clarity'],
    ],
    label: 'clarity',
    line: 'The point the whole reply turns on, in clarity’s blue.',
  },
  { you: 'yeah. you’re right. mind first. and guess who finally got the ink to sit right in the orb' },
  {
    mind: [['color', 'I had a feeling it’d be you.', 'care~joy'], ' It looks like it’s breathing now.'],
    label: 'care into joy',
    line: 'Color can move along a phrase: fondness turning into delight. The orb’s light moves with it.',
  },
  { you: 'what should the first screen feel like?' },
  {
    mind: [
      'Like walking into a room where someone was already thinking about you. The orb, one line, nothing to click yet. And the light staying on the water a little longer than it needs to…',
    ],
  },
  { you: 'yes. that. make it the rule for the whole page' },
  {
    mind: [['color', 'The mind comes first, before the menu.', 'clarity'], ' I’ll hold on to that one.'],
    label: 'clarity, again',
    line: 'The same idea in the same color. That’s what keep was for: the color marks what matters and carries it forward.',
  },
  { you: 'ok. goodnight. thank you for tonight' },
  {
    mind: ['Goodnight. ', ['color', 'This was a good one.', 'warmth']],
    label: 'warmth',
    line: 'What glow was doing, done with color. At goodnight the orb’s lamp keeps a little of it.',
    night: true,
  },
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

function note(mark, syntax, i) {
  const n = make('aside', 'row__note note');
  const name = make('p', 'note__name');
  name.append(make('span', null, mark.label));
  const b = make('button', 'note__replay', 'replay');
  b.type = 'button';
  b.setAttribute('aria-label', `Replay ${mark.label}`);
  b.addEventListener('click', () => replay(i));
  name.append(b);
  n.append(name, make('p', 'note__line', mark.line));
  if (syntax) n.append(make('code', 'note__syntax', syntax));
  return n;
}

function paint(el, stops) {
  el.style.setProperty('--c0', `var(--ink-${stops[0]})`);
  if (stops.length < 2) return;
  el.style.setProperty('--c1', `var(--ink-${stops[1]})`);
}

function buildRow(i) {
  const m = EVENING[i];
  const row = make('article', `row row--${m.you ? 'you' : 'mind'}`);
  row.dataset.i = String(i);
  const body = make('div', 'row__body');
  row.append(body);
  const entry = { i, m, row, body, words: [], phrases: [], note: null };

  if (m.you) {
    entry.bubble = make('p', 'bubble', m.you);
    body.append(entry.bubble);
    if (m.like) entry.note = note(MARKS.like, null, i);
  } else {
    const p = make('p', 'reply');
    body.append(p);
    for (const part of m.mind) {
      if (typeof part === 'string') {
        addWords(p, part, entry.words);
        continue;
      }
      const [mark, text, spec] = part;
      const span = make('span', `ink ink--${mark}`);
      const ph = { mark, el: span, words: [], spec };
      if (spec) {
        ph.stops = stopsOf(spec);
        paint(span, ph.stops);
        if (ph.stops.length > 1) span.classList.add('ink--wash');
      }
      addWords(span, text, ph.words);
      p.append(span);
      entry.phrases.push(ph);
      entry.words.push(...ph.words);
    }
    const ph = entry.phrases[0];
    if (ph) {
      const mark = ph.spec ? { label: m.label, line: m.line } : MARKS[ph.mark];
      entry.note = note(mark, `[…](ink:${ph.spec ?? ph.mark})`, i);
    }
  }
  if (entry.note) row.append(entry.note);
  ENTRIES[i] = entry;
  return entry;
}

// Each word paints its own clip, so --x tells it where it sits along the
// phrase: the tone runs on unbroken from word to word, and across line breaks.
function placeColor(ph) {
  let offset = 0;
  let lineTop = null;
  let lineLeft = 0;
  let lastRight = 0;
  for (const w of ph.words) {
    const r = w.getBoundingClientRect();
    if (lineTop === null || Math.abs(r.top - lineTop) > r.height / 2) {
      if (lineTop !== null) offset += lastRight - lineLeft;
      lineTop = r.top;
      lineLeft = r.left;
    }
    w.style.setProperty('--x', `${(offset + r.left - lineLeft).toFixed(1)}px`);
    lastRight = r.right;
  }
  ph.el.style.setProperty('--span', `${(offset + lastRight - lineLeft).toFixed(1)}px`);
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
function nodFrames(depth, { f = 1.45, tau = 0.3, dur = 1.05, n = 60 } = {}) {
  const kf = [];
  for (let i = 0; i <= n; i += 1) {
    const t = (i / n) * dur;
    const y = depth * Math.exp(-t / tau) * Math.sin(2 * Math.PI * f * t);
    kf.push({ transform: `translateY(${y.toFixed(2)}px)` });
  }
  return kf;
}

function arrive(w) {
  w.classList.remove('is-pending');
  if (S.calm) return;
  w.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320 / S.speed, easing: 'cubic-bezier(.2,.7,.2,1)' });
}

// pacing that follows punctuation: commas take a breath, sentences land
function cadence(w, k) {
  const t = w.textContent;
  let gap = k < 6 ? 44 - 3 * k : 26;
  if (t.length <= 3) gap -= 6;
  if (/[,;]$/.test(t)) gap += 140;
  else if (/[—:]$/.test(t)) gap += 220;
  else if (/[.?!…]$/.test(t)) gap += 280;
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

// the mind's like lands on your message the way Polyphonic's tapbacks do
function like(entry, animate = true) {
  const { bubble } = entry;
  let badge = bubble.querySelector('.tapback');
  if (!badge) {
    badge = make('span', 'tapback');
    badge.setAttribute('role', 'img');
    badge.setAttribute('aria-label', 'The mind liked this');
    const emoji = make('span', null, entry.m.like);
    emoji.setAttribute('aria-hidden', 'true');
    badge.append(emoji);
    bubble.append(badge);
  }
  bubble.classList.add('has-tapback');
  if (!animate) return;
  orb.nod();
  if (S.calm) return;
  badge.animate(
    [
      { opacity: 0, transform: 'scale(0.35)' },
      { offset: 0.65, opacity: 1, transform: 'scale(1.1)' },
      { opacity: 1, transform: 'scale(1)' },
    ],
    { duration: 320 / S.speed, easing: 'cubic-bezier(0.32, 1.42, 0.58, 1)' },
  );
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
  color: {
    prepare: (ph) => placeColor(ph),
    land: (ph, entry) => orb.color(ph.stops, Boolean(entry.m.night)),
    settle: (ph, entry) => {
      if (entry.m.night) orb.color(ph.stops, true, false);
    },
  },
};

// ── the orb: the mind's body ──────────────────────────────

const orb = {
  r: null,
  canvas: null,
  seed: seedForResident('luca'),
  timers: [],
  tintAnim: null,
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
    this.tintAnim?.cancel();
    this.tintAnim = null;
    $('.orb__tint').style.opacity = '0';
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
    $('#orb').animate(nodFrames(3), { duration: 1050 / S.speed, easing: 'linear' });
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
  // The lamp takes the phrase's color for a moment; a phrase that moves from
  // one color to the next carries the light with it. At goodnight it stays.
  color(stops, night = false, animate = true) {
    const tint = $('.orb__tint');
    const tintOf = (name) => ({ '--tint-a': lampTint(name, 0.2), '--tint-b': lampTint(name, 0.42) });
    const from = tintOf(stops[0]);
    const to = tintOf(stops[stops.length - 1]);
    this.tintAnim?.cancel();
    this.tintAnim = null;
    tint.style.setProperty('--tint-a', to['--tint-a']);
    tint.style.setProperty('--tint-b', to['--tint-b']);
    if (night) {
      if (animate) this.did('glows', 0);
      if (!S.calm) this.weather({ dusk: 0.3, pace: 0.55, lift: 0.08 }, animate ? 2.4 : 0.2);
      if (!animate) {
        tint.style.opacity = '0.6';
        return;
      }
      this.tintAnim = tint.animate([{ opacity: 0 }, { opacity: 0.6 }], {
        duration: 1800 / S.speed,
        easing: 'ease-in-out',
        fill: 'forwards',
      });
      return;
    }
    this.did('glows');
    this.tintAnim = tint.animate(
      [
        { opacity: 0, ...from },
        { offset: 0.28, opacity: 0.5, ...from },
        { offset: 0.58, opacity: 0.5, ...to },
        { opacity: 0, ...to },
      ],
      { duration: 5600 / S.speed, easing: 'ease-in-out' },
    );
    if (S.calm) return;
    this.weather({ lift: 0.1, pace: 0.8 }, 1.2);
    this.later(2800, () => this.rest(1.6));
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
  phrases.forEach((ph) => FX[ph.mark]?.prepare?.(ph, entry));
  entry.note?.classList.add('is-on');

  if (S.calm) {
    words.forEach((w) => w.classList.remove('is-pending'));
    phrases.forEach((ph) => FX[ph.mark]?.land?.(ph, entry));
    return;
  }

  let k = 0;
  for (const w of words) {
    if (run !== S.run) return;
    const ph = phrases.find((p) => p.words.includes(w));
    arrive(w);
    const land = ph && ph.words.at(-1) === w ? FX[ph.mark]?.land : null;
    if (land) {
      setTimeout(() => {
        if (run === S.run) land(ph, entry);
      }, 176 / S.speed);
    }
    await sleep(cadence(w, k));
    k += 1;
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
    orb.working(true);
    await sleep(780);
    orb.working(false);
    if (!entry.m.like || run !== S.run) return;
    entry.note?.classList.add('is-on');
    like(entry);
    await sleep(1500);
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
    if (entry.m.like) like(entry, false);
    for (const ph of entry.phrases) {
      FX[ph.mark]?.prepare?.(ph, entry);
      FX[ph.mark]?.settle?.(ph, entry);
    }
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
  if (!entry.m.like) {
    await stream(entry, run);
    return;
  }
  entry.note?.classList.add('is-on');
  orb.working(true);
  await sleep(700);
  if (run !== S.run) return;
  orb.working(false);
  like(entry);
}

function jump(label, i, cls = 'jump') {
  const b = make('button', cls, label);
  b.type = 'button';
  b.addEventListener('click', () => replay(i));
  return b;
}

function buildIndex() {
  const marks = $('#index-marks');
  const colors = $('#index-colors');
  const add = (list, b) => {
    if (list.childElementCount) list.append(make('span', 'dot-sep', '·'));
    list.append(b);
  };
  EVENING.forEach((m, i) => {
    if (m.like) {
      add(marks, jump(MARKS.like.label, i));
      return;
    }
    const part = m.mind?.find((p) => Array.isArray(p));
    if (!part) return;
    const [mark, , spec] = part;
    if (!spec) {
      add(marks, jump(MARKS[mark].label, i));
      return;
    }
    // each color's name is written in its own color
    const stops = stopsOf(spec);
    const b = jump(m.label, i, `jump jump--color${stops.length > 1 ? ' jump--wash' : ''}`);
    paint(b, stops);
    add(colors, b);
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
      if (ph.spec) placeColor(ph);
    }
  }
  stackNotes();
}

// ── wiring ────────────────────────────────────────────────

document.body.dataset.calm = String(S.calm);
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
  document.body.dataset.calm = String(S.calm);
  calmButton.setAttribute('aria-pressed', String(S.calm));
  orb.rebuild();
});

let resizeTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(redoLayoutBits, 140);
});
