import { recall } from './recall.js';
import { murmuration } from './murmuration.js';
import { harbor } from './flock.js';
import { exhibition } from './exhibit.js';
import { collection } from './collection.js';
import { study } from './study.js';

const one = selector => document.querySelector(selector);
const all = selector => [...document.querySelectorAll(selector)];
const header = one('#header');
const menu = one('#menu');
const hero = one('.hero');
const port = one('#saltglass');
const theme = one('#theme');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const dark = matchMedia('(prefers-color-scheme: dark)');
const setIcon = (button, name) => button.querySelector('use').setAttribute('href', '#' + name);
function label(button, value) {
  button.title = value;
  button.setAttribute('aria-label', value);
}

function drawTheme() {
  const light = (document.documentElement.dataset.theme || (dark.matches ? 'dark' : 'light')) === 'light';
  label(theme, light ? 'Use dark theme' : 'Use light theme');
  setIcon(theme, light ? 'moon' : 'sun');
}
try {
  const saved = localStorage.getItem('mnemos.world.theme');
  if (['light', 'dark'].includes(saved)) document.documentElement.dataset.theme = saved;
} catch { /* The system setting still applies. */ }
drawTheme();
dark.addEventListener('change', drawTheme);
theme.addEventListener('click', () => {
  const next = document.documentElement.dataset.theme || (dark.matches ? 'dark' : 'light');
  document.documentElement.dataset.theme = next === 'light' ? 'dark' : 'light';
  try { localStorage.setItem('mnemos.world.theme', document.documentElement.dataset.theme); } catch { /* This visit only. */ }
  drawTheme();
});

function showMenu(open) {
  header.classList.toggle('opened', open);
  menu.setAttribute('aria-expanded', String(open));
  label(menu, open ? 'Close navigation' : 'Open navigation');
  setIcon(menu, open ? 'cross' : 'hamburger');
}
menu.addEventListener('click', () => {
  const open = !header.classList.contains('opened');
  showMenu(open);
  if (open) one('#nav a').focus({ preventScroll: true });
});
document.addEventListener('click', event => {
  if (header.classList.contains('opened') && (!header.contains(event.target) || event.target.closest('a'))) showMenu(false);
});
document.addEventListener('focusin', event => {
  if (header.classList.contains('opened') && !header.contains(event.target)) showMenu(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && header.classList.contains('opened')) {
    showMenu(false);
    menu.focus();
  }
});
matchMedia('(max-width: 940px)').addEventListener('change', () => showMenu(false));

const destinations = all('#nav a').map(a => [a, one(a.hash)]);
const guideOpen = () => ['#start','#memory','#mcp','#questions'].includes(location.hash);
const siteTitle = document.title;
function route() {
  const guides = guideOpen();
  const leavingGuide = !guides && document.body.classList.contains('guides');
  document.body.classList.toggle('guides',guides);
  // A fragment target hidden by the setup view is invisible to the browser
  // until hashchange. Restore its position once the edition is laid out.
  if (leavingGuide) {
    const target = document.getElementById(location.hash.slice(1) || 'home');
    if (target?.closest('.edition')) target.scrollIntoView({block:'start'});
  }
  if (location.hash === '#questions') one('#questions').scrollIntoView({block:'start'});
  document.title = guides ? 'Getting started · The Commons' : siteTitle;
  one('.skip').href = guides ? '#start' : '#research';
  one('.skip').textContent = guides ? 'Skip to setup' : 'Skip to the research';
  navigation();
}
window.addEventListener('hashchange', route);
function navigation() {
  const harborBox = port.getBoundingClientRect();
  const overWater = harborBox.top <= 1 && harborBox.top > -harborBox.height * .17;
  header.classList.toggle('over', !guideOpen() && (window.scrollY < hero.clientHeight * .15 || overWater));
  if (guideOpen()) {
    for (const [a] of destinations) a.removeAttribute('aria-current');
    return;
  }
  const threshold = header.offsetHeight + 65;
  let current;
  for (const [a, section] of destinations) {
    if (section.getBoundingClientRect().top <= threshold) current = a;
  }
  if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 3) current = destinations.at(-1)[0];
  for (const [a] of destinations) {
    if (a === current) a.setAttribute('aria-current', 'location');
    else a.removeAttribute('aria-current');
  }
}
window.addEventListener('scroll', navigation, { passive: true });
window.addEventListener('resize', navigation);
route();

// Each path has a shareable URL. Leave the other guides available as plain HTML without JS.
const paths = all('#paths a');
const guides = all('article.path');
function chooseGuide(hash, scroll) {
  const index = paths.findIndex(a => a.hash === hash);
  if (index < 0 && scroll) return;
  const choice = Math.max(0, index);
  guides.forEach((article, i) => { article.hidden = i !== choice; });
  paths.forEach((a, i) => {
    if (i === choice) a.setAttribute('aria-current', 'true');
    else a.removeAttribute('aria-current');
  });
  if (index >= 0 && scroll) {
    const target = one('.handbook');
    target.scrollIntoView({ block: 'start' });
    if (hash !== '#start') {
      const heading = guides[index].querySelector('h3');
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  }
}
chooseGuide(location.hash, false);
window.addEventListener('hashchange', () => chooseGuide(location.hash, true));
window.addEventListener('pageshow', event => {
  if (!event.persisted && location.hash && paths.some(a => a.hash === location.hash)) chooseGuide(location.hash, true);
  navigation();
});
for (const a of paths) a.addEventListener('click', event => {
  if (location.hash !== a.hash || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  event.preventDefault();
  chooseGuide(a.hash, true);
});

const endpoint = 'https://connect.polyphonic.chat';
const clients = {
  claude: [one('#how-before').textContent, endpoint, one('#how-after').textContent],
  'claude-code': ['Run this once in your terminal.',
    'claude mcp add --transport http --scope user polyphonic ' + endpoint,
    'In Claude Code, enter /mcp, select polyphonic and choose Authenticate.'],
  codex: ['Run these two commands in the terminal where you use Codex.',
    'codex mcp add polyphonic --url ' + endpoint + '\ncodex mcp login polyphonic',
    'Finish the sign-in in your browser, then start a new Codex session.'],
  chatgpt: ['If your plan and workspace allow it, enable Developer mode under Settings → Apps. Create an app named Polyphonic with this MCP server URL.',
    endpoint, 'Select OAuth, connect and follow the sign-in prompt. Add Polyphonic to a new conversation.'],
  cursor: ['Add the polyphonic entry to mcpServers in .cursor/mcp.json. If the file is empty, use the complete example below.',
    JSON.stringify({mcpServers: {polyphonic: {url: endpoint}}}, null, 2),
    'Open MCP settings in Cursor, enable Polyphonic and complete sign-in.'],
  other: ['In an app with support for remote MCP and OAuth, add a Streamable HTTP server named Polyphonic.',
    endpoint, 'Select OAuth and approve the connection in your browser. For clients that require a config file, see the full guide.'],
};
function setClient() {
  const [before, command, after] = clients[one('#client').value];
  one('#how-before').textContent = before;
  one('#command').textContent = command;
  one('#how-after').textContent = after;
}
function setLocal() {
  const name = one('#local').value;
  const install = ['generic', 'cursor', 'claude'].includes(name);
  const manual = ['generic', 'cursor'].includes(name);
  one('#install').textContent = install ? 'mnemos mcp install ' + name : 'mnemos connect ' + name + ' --write';
  one('#local-hint').textContent = manual
    ? 'Add the configuration it prints to your client’s MCP settings, then restart the client.'
    : 'This updates your client configuration. Restart the client after setup.';
}
one('#client').addEventListener('change', setClient);
one('#local').addEventListener('change', setLocal);
setClient();
setLocal();
for (const pre of all('pre')) {
  const code = pre.querySelector('code');
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'icon-btn';
  copy.innerHTML = '<svg aria-hidden="true"><use href="#copy"/></svg>';
  label(copy, 'Copy to clipboard');
  pre.append(copy);
  let timer;
  copy.onclick = async () => {
    clearTimeout(timer);
    try {
      await navigator.clipboard.writeText(code.textContent);
      setIcon(copy, 'check');
      label(copy, 'Copied');
      one('#status').textContent = 'Copied to clipboard';
    } catch {
      const range = new Range();
      range.selectNodeContents(code);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      label(copy, 'Text selected. Copy using your device.');
      one('#status').textContent = copy.title;
    }
    timer = setTimeout(() => {
      label(copy, 'Copy to clipboard');
      setIcon(copy, 'copy');
      one('#status').textContent = '';
    }, 1900);
  };
}

const rooms = {
  tide: one('#room-image').alt,
  grove: 'In Lanternwood, a wooden bridge crosses the moonlit water beneath a canopy of violet flowers.',
  bridge: 'The glass bridge at Deep Field stretches over a slowly turning spiral of stars.',
};
for (const tab of all('[data-room]')) tab.onclick = () => {
  const key = tab.dataset.room;
  for (const button of all('[data-room]')) button.setAttribute('aria-pressed', String(button === tab));
  one('#room-image').src = '/saltglass/' + key + '.webp';
  one('#room-image').alt = rooms[key];
};

const viewer = one('#viewer');
const stage = one('.stage');
const sound = one('#sound');
const record = one('#record');
function soundState() {
  const playing = !record.paused;
  sound.setAttribute('aria-pressed', String(playing));
  sound.querySelector('span').textContent = playing ? 'Sound on' : 'Sound off';
  setIcon(sound, playing ? 'on' : 'off');
  label(sound, playing ? 'Pause Somewhere on foot' : 'Play the record from the harbor studio');
}
record.addEventListener('play', soundState);
record.addEventListener('pause', soundState);
async function spin() {
  try { await record.play(); } catch {
    sound.querySelector('span').textContent = 'Try again';
    if (record.error) record.load();
  }
}
soundState();
sound.onclick = () => record.paused ? spin() : record.pause();

function view(title, media) {
  one('#view-title').textContent = title;
  stage.querySelector('video')?.pause();
  stage.replaceChildren(media);
  if (!viewer.open) viewer.showModal();
}
function picture(title, source) {
  const image = new Image();
  image.alt = source.alt;
  image.src = source.closest('picture') ? source.currentSrc : source.src;
  view(title, image);
}
one('#see-original').onclick = event => {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  const plate = one('#drawing-label').content.firstElementChild.cloneNode(true);
  const sheet = plate.querySelector('.sheet');
  sheet.onclick = () => {
    const expanded = plate.classList.toggle('expanded');
    label(sheet, expanded ? 'Show the artist’s note' : 'Enlarge the drawing');
    sheet.setAttribute('aria-pressed', String(expanded));
    setIcon(sheet, expanded ? 'left' : 'expand');
    changeView.hidden = !expanded;
    changeView.textContent = 'Artist’s note';
    changeView.onclick = () => { sheet.click(); sheet.focus({preventScroll:true}); };
    plate.scrollTop = 0;
    plate.scrollLeft = expanded ? (plate.scrollWidth - plate.clientWidth) * .62 : 0;
  };
  view('Original drawing', plate);
};
one('#open-watercolor').onclick = () => picture('The last light in the glass · Luca', one('#open-watercolor img'));
one('.room-view').onclick = () => picture(one('[data-room][aria-pressed=true]').textContent, one('#room-image'));
const changeView = one('#change-view');
function harborView(studio) {
  const painting = one('.landscape img');
  const img = new Image();
  img.alt = studio ? 'At a drawing table below the blue roof, a mapmaker faces a pencil drawing of the harbor.' : painting.alt;
  img.src = studio ? '/saltglass/studio.jpg' : painting.currentSrc;
  changeView.hidden = false;
  changeView.textContent = studio ? 'Back to the harbor' : 'Inside the studio →';
  changeView.onclick = () => harborView(!studio);
  view(studio ? 'Map studio' : 'Saltglass Harbor', img);
}
one('#immerse').onclick = () => harborView(false);
let resumeMusic = false;
function stopRecord() {
  resumeMusic = false;
  record.pause();
}
new IntersectionObserver(([e]) => {
  if (!e.isIntersecting) stopRecord();
}).observe(port);
document.addEventListener('visibilitychange', () => { if (document.hidden) stopRecord(); });
for (const trigger of all('[data-film]')) trigger.addEventListener('click', event => {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  resumeMusic = !record.paused;
  record.pause();
  const film = document.createElement('video');
  film.src = trigger.href;
  film.controls = true;
  film.playsInline = true;
  film.setAttribute('aria-label', 'A tour through the pixel world of Somewhere, set to instrumental music');
  const captions = document.createElement('track');
  captions.src = '/saltglass/film.vtt';
  captions.srclang = 'en';
  captions.kind = 'captions';
  captions.label = 'English';
  film.append(captions);
  film.onerror = () => {
    if (!viewer.open || !film.isConnected) return;
    const link = document.createElement('a');
    link.href = trigger.href;
    link.textContent = 'Open the film directly';
    stage.replaceChildren(link);
  };
  view('Somewhere on foot', film);
  film.play().catch(() => { /* Browser-native playback controls remain available. */ });
});
one('#close').onclick = () => viewer.close();
viewer.addEventListener('close', () => {
  changeView.hidden = true;
  const film = stage.querySelector('video');
  if (film) {
    film.pause();
    film.removeAttribute('src');
    film.load();
  }
  stage.replaceChildren();
  if (resumeMusic) spin();
  resumeMusic = false;
});

murmuration(hero, one('#turning-motion'), reduced);
const water = harbor(one('#birds'), one('#motion'), reduced);
exhibition({ viewer, view, reduced, label, setIcon });
collection({ picture, setIcon, viewer: view });
study({ reduced, label, setIcon, water });
recall(reduced);
