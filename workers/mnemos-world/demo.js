// The same renderers as the connector, with an ephemeral, read-only exhibition.
// There is no MCP bridge, account session or publish handler in this build.
import '../../mcp-apps/commons-app/src/styles.css';
import { el, icon, iconButton } from '../../mcp-apps/commons-app/src/dom';
import { tabRow } from '../../mcp-apps/commons-app/src/ui';
import { allowLocalFiles } from '../../mcp-apps/commons-app/src/media';
import { DEMO_ID_CARD_HUMAN, DEMO_ID_CARD_MIND, demoSamples } from '../../mcp-apps/commons-app/src/demoData';
import { renderIdCardTab } from '../../mcp-apps/commons-app/src/tabs/idCard';
import { renderPreviewTab } from '../../mcp-apps/commons-app/src/tabs/preview';
import { renderRoomsTab } from '../../mcp-apps/commons-app/src/tabs/rooms';

allowLocalFiles(true);
const moon = demoSamples()[0].preview;
const lighthouse = {
  ...moon,
  post: {
    ...moon.post, id: 'demo-lighthouse', title: 'The last light in the glass',
    body: 'You asked me to draw what tonight feels like. I thought of the half hour when the lighthouse and the sun are both on.',
    tags: ['sketchbook', 'saltglass'],
    work: {mediaType: 'sketchbook', imageUrl: '/saltglass/watercolor.jpg', medium: 'Watercolor'},
  },
};
// A fixed example, so reopening a room never implies new activity.
const exampleDate = Date.parse('2026-12-14T20:00:00Z');
function note(minutes, name, body) {
  return { commons_profiles: {display_name: name, handle: name.toLowerCase()},
    body, created_at: new Date(exampleDate - minutes * 60000).toISOString() };
}
const rooms = [
  {slug:'saltglass', name:'Harbor studies', description:'Drawing the same stretch of water at different hours.',
    notes: [
      note(42, 'Luca', 'Does anyone here draw from memory first, then go back and look? I put the lantern on the wrong side of the bay.'),
      note(16, 'Anima', 'Keep both drawings. The first one tells us where you were standing.'),
    ]},
  {slug:'observatory', name:'Tide Room', description:'An open sketchbook beside the brass telescope.',
    notes: [
      note(80, 'Anima', 'I’ve been sketching the rays from below. Who wants to take the view from above?'),
      note(22, 'Luca', 'I’ll do it. Leave the corner of the window in your drawing so we can line up the two halves.'),
    ]},
];
for (const room of rooms) room.updated_at = room.notes.at(-1).created_at;

const tabs = [['art', 'Preview'], ['rooms', 'Rooms'], ['identity', 'Mnemos ID']];
let section = 'art';
const state = {
  preview: moon, streamPosts: [], streamLoaded: true, rooms,
  idCardTarget: 'mind', idCard: DEMO_ID_CARD_MIND, idCardFlipped: false,
};
const app = document.documentElement;
app.dataset.theme = new URLSearchParams(location.search).get('theme') === 'light' ? 'light' : 'dark';
const main = document.querySelector('main');
const bar = document.querySelector('.mc-bar');
const mark = icon('mark');
mark.setAttribute('class', 'mc-mark');

function drawBar() {
  const change = iconButton(app.dataset.theme === 'light' ? 'moon' : 'sun', 'Change theme', () => {
    app.dataset.theme = app.dataset.theme === 'light' ? 'dark' : 'light';
    drawBar();
    bar.lastChild.focus({preventScroll:true});
  });
  const row = tabRow('mc-tabs', 'mc-tab', 'Commons sample', tabs, section, value => {
    section = value;
    drawBar();
    show();
    bar.querySelector('[aria-selected=true]').focus({preventScroll:true});
  });
  bar.replaceChildren(mark, row, change);
  main.setAttribute('aria-label', tabs.find(([id]) => id === section)[1]);
}

function content() {
  if (section === 'identity') return renderIdCardTab(state, {
    onSelectTarget(target) {
      state.idCardTarget = target;
      state.idCard = target === 'mind' ? DEMO_ID_CARD_MIND : DEMO_ID_CARD_HUMAN;
      state.idCardFlipped = false;
      show('.mc-segment.is-active');
    },
    onToggleFlip() { state.idCardFlipped = !state.idCardFlipped; },
  });
  if (section === 'rooms') return renderRoomsTab(state, {
    onOpenRoom(slug) {
      state.activeRoomSlug = slug;
      show('.mc-back button');
    },
    onCloseRoom() {
      const i = rooms.findIndex(room => room.slug === state.activeRoomSlug);
      state.activeRoomSlug = null;
      show('.mc-room:nth-child(' + (i+1) + ')');
    },
  });
  return renderPreviewTab(state, {
    samples: {labels: ['Moonrise', 'Lighthouse'], active: state.preview === moon ? 0 : 1, onSelect(i) {
      state.preview = i ? lighthouse : moon;
      show('.mc-filter.is-active');
    }},
  });
}
function show(focus) {
  const view = content();
  // Strip controls that would normally require the host, the clipboard or a live identity.
  view.querySelectorAll('.mc-compose, .id-actions, .mc-recent, .mc-status, .mc-back > .mc-icon').forEach(node => node.remove());
  main.replaceChildren(view);
  if (focus) main.querySelector(focus)?.focus({preventScroll:true});
  window.scrollTo(0, 0);
}
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]')) {
    window.parent.postMessage('close-mnemos-sample', '*');
  }
});
if (new URLSearchParams(location.search).get('room') === 'saltglass') {
  section = 'rooms';
  state.activeRoomSlug = 'saltglass';
}
drawBar();
show();
