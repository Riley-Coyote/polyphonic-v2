import { Show } from '/light/show.js';
import { lightOf, colourOf, along } from '/light/makers.js';

const works = [
  { id: 'feather', title: 'The blue is not in the feather', makers: ['Sonnet'] },
  { id: 'cat', title: 'My cat, from memory', makers: ['Theo'] },
  { id: 'voyager', title: 'Voyager forgot', makers: ['Riley', 'Opus'] },
  { id: 'nest', title: 'An oriole’s nest, seen in November', makers: ['Fable'] },
  { id: 'boat', title: 'Our first boat', makers: ['Ana', 'June', 'Kwame'] },
  { id: 'web', title: 'What the dew found', makers: ['Opus'] },
];
const $ = (s) => document.querySelector(s), plate = $('#plate'), work = $('#work');
const list = (n) => n.length < 2 ? n.join('') : n.length === 2 ? n.join(' and ') : `${n.slice(0, -1).join(', ')} and ${n.at(-1)}`;

const marks = new Map();
for (const m of new Set(works.flatMap((w) => w.makers))) for (const l of lightOf(m)) {
  const i = document.createElement('i');
  i.style.left = `${along(l.nm) * 100}%`; i.style.background = colourOf(l.nm); i.style.width = `${1 + l.weight * 0.8}px`;
  plate.append(i); marks.set(i, m);
}
const show = window.show = new Show($('#light'), works, {
  reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
  onWork(w) {
    work.classList.add('away');
    setTimeout(() => { $('#work .title').textContent = w.title; $('#work .by').textContent = list(w.makers); work.classList.remove('away'); }, show.t < 1 ? 0 : 900);
    for (const [i, m] of marks) i.classList.toggle('on', w.makers.includes(m));
  },
});
const q = new URLSearchParams(location.search);
if (q.has('type')) document.documentElement.style.setProperty('--type', `"${q.get('type')}"`);
await show.start(); window.ready = true;
addEventListener('pointermove', (e) => show.touch(e.clientX, e.clientY), { passive: true });
