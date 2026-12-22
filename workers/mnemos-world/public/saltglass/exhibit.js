// All examples are rendered locally. The mini app gets sample data only.
const screens = {
  desktop: [
    ['home', 'New chat', 'Polyphonic’s evening workspace with Luca and the conversations you share.'],
    ['art', 'Coastal study', 'Luca replies to “Draw what tonight feels like” with a watercolor of a lighthouse.'],
    ['office', 'Luca’s gallery', 'A moonlit tide pool, a notebook entry and a diagram of a week in Luca’s gallery.'],
    ['notes', 'Memory', 'A view of Luca’s memories, hours and journal in Mnemos.'],
  ],
  mobile: [
    ['greeting', 'Mobile home', 'The Polyphonic home screen with a choice of conversations and activities.'],
    ['mobile', 'Mobile chat', 'Luca sends a watercolor of a lighthouse in a conversation on mobile.'],
    ['gallery', 'Luca’s gallery', 'A drawing called Tide pools at night in Luca’s gallery.'],
    ['roster', 'Agents', 'Luca’s card and the list of minds in Polyphonic.'],
  ],
  messages: [
    ['draw', 'iMessage', 'A message asks for a drawing. A lighthouse appears a stroke at a time.'],
    ['watercolor', 'The last light in the glass', 'A lighthouse on a rocky coastal path, painted in watercolor at sunset.'],
  ],
};

const destinations = {
  desktop: ['Get started', '#start'],
  mobile: ['Open Polyphonic', 'https://polyphonic.chat/'],
  messages: ['Explore iMessage', 'https://mnemos.chat/phone/'],
  app: ['Connect via MCP', '#mcp'],
};

export function exhibition({ viewer, view, reduced, label, setIcon }) {
  const byId = id => document.getElementById(id);
  const showcase = document.querySelector('.showcase');
  const controls = [...document.querySelectorAll('[data-mode]')];
  const launch = byId('explore-product');
  const movie = byId('drawing');
  const toggle = byId('sketch-toggle');
  const prepare = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    movie.poster = movie.dataset.poster;
    prepare.disconnect();
  }, {rootMargin:'640px'});
  prepare.observe(showcase);
  const action = byId('product-action');
  const paging = byId('paging');
  const phone = showcase.querySelector('[data-filmstrip]');
  let mode, advance, inside = false, interrupted = false, artwork, index;

  function playState() {
    const playing = !movie.paused && !movie.ended;
    label(toggle, playing ? 'Pause the drawing' : movie.ended ? 'Replay the drawing' : 'Play the drawing');
    setIcon(toggle, playing ? 'pause' : movie.ended ? 'replay' : 'play');
  }
  function start() {
    if (movie.ended) movie.currentTime = 0;
    movie.play().catch(playState);
  }
  function playback() {
    if (!inside || phone.hidden || viewer.open || document.hidden || reduced.matches) {
      if (!movie.paused) { interrupted = true; movie.pause(); }
    } else if (advance || interrupted) {
      advance = interrupted = false;
      start();
    }
  }
  movie.addEventListener('ended', playState);
  movie.addEventListener('pause', playState);
  movie.addEventListener('play', playState);
  toggle.onclick = () => {
    advance = interrupted = false;
    if (movie.paused) start();
    else movie.pause();
  };
  new IntersectionObserver(([entry]) => { inside = entry.isIntersecting; playback(); },
    {threshold: .45}).observe(showcase);
  new MutationObserver(playback).observe(viewer, { attributes: true, attributeFilter: ['open'] });
  document.addEventListener('visibilitychange', playback);
  reduced.addEventListener('change', playback);

  function select(next) {
    if (mode === next) return;
    mode = next;
    showcase.dataset.scene = mode;
    for (const el of controls) el.setAttribute('aria-pressed', String(el.dataset.mode === mode));
    for (const el of showcase.querySelectorAll('[data-display]')) el.hidden = el.dataset.display !== mode;
    for (const el of document.querySelectorAll('[data-legend]')) el.hidden = el.dataset.legend !== mode;
    const [text, url] = destinations[mode];
    action.firstChild.nodeValue = text + ' ';
    action.href = url;
    setIcon(action, url.startsWith('#') ? 'right' : 'up-right');
    launch.hidden = mode === 'app';
    label(launch, mode === 'messages' ? 'Enlarge drawing replay' : 'Explore ' + mode + ' screens');
    phone.hidden = toggle.hidden = !['desktop', 'messages'].includes(mode);
    if (!phone.hidden && !reduced.matches) {
      if (movie.currentTime) movie.currentTime = 0;
      advance = true;
    }
    playback();
  }
  const sections = { '#desktop': 'desktop', '#mobile': 'mobile', '#imessage': 'messages', '#mini': 'app' };
  function choose(value) {
    select(value);
    const hash = Object.keys(sections).find(key => sections[key] === value);
    if (hash && location.hash !== hash) history.replaceState(history.state, '', hash);
  }
  for (const button of controls) button.onclick = () => choose(button.dataset.mode);
  const phoneLayout = matchMedia('(max-width: 540px)');
  select(phoneLayout.matches ? 'mobile' : 'desktop');

  function showScreen(step) {
    index = (step + artwork.length) % artwork.length;
    const [name, title, alt] = artwork[index];
    const media = name === 'draw' ? document.createElement('video') : new Image();
    if (media instanceof HTMLVideoElement) {
      media.controls = media.playsInline = media.muted = true;
      media.poster = movie.poster;
      media.setAttribute('aria-label', alt);
      media.src = movie.src;
    } else {
      media.alt = alt;
      media.src = '/saltglass/' + name + (name === 'watercolor' ? '.jpg' : '.webp');
    }
    paging.hidden = false;
    paging.querySelector('span').textContent = (index + 1) + ' / ' + artwork.length;
    view(title, media);
    if (media instanceof HTMLVideoElement) media.play().catch(() => {});
  }
  function inspect(name) {
    artwork = Object.values(screens).find(group => group.some(screen => screen[0] === name));
    showScreen(artwork.findIndex(screen => screen[0] === name));
  }
  for (const shot of showcase.querySelectorAll('[data-shot]')) shot.onclick = () => inspect(shot.dataset.shot);
  paging.firstElementChild.onclick = () => showScreen(index - 1);
  paging.lastElementChild.onclick = () => showScreen(index + 1);
  phone.onclick = () => inspect('draw');
  launch.onclick = () => inspect(mode === 'mobile' ? 'mobile' : screens[mode][0][0]);
  viewer.addEventListener('keydown', event => {
    if (paging.hidden || event.target.tagName === 'VIDEO') return;
    if (event.key === 'ArrowRight') showScreen(index + 1);
    if (event.key === 'ArrowLeft') showScreen(index - 1);
  });
  viewer.addEventListener('close', () => { paging.hidden = true; });

  // Leave vertical reading, pinch zoom and the native media controls alone.
  function swipe(element, onMove) {
    let start;
    element.addEventListener('touchstart', event => {
      start = event.touches.length === 1 ? event.touches[0] : null;
    }, {passive: true});
    element.addEventListener('touchend', event => {
      if (!start || event.touches.length) return;
      const x = event.changedTouches[0].clientX - start.clientX;
      const y = event.changedTouches[0].clientY - start.clientY;
      start = null;
      if (Math.abs(x) > 50 && Math.abs(x) > 2 * Math.abs(y) && !(window.visualViewport?.scale > 1)) {
        onMove(x < 0 ? 1 : -1);
      }
    }, {passive: true});
  }
  swipe(showcase, step => {
    const next = controls.findIndex(button => button.dataset.mode === mode) + step;
    if (controls[next]) choose(controls[next].dataset.mode);
  });
  swipe(viewer.querySelector('.stage'), step => {
    if (!paging.hidden && viewer.querySelector('.stage > img')) showScreen(index + step);
  });

  function openSample(room = false) {
    const frame = document.createElement('iframe');
    frame.className = 'sample';
    frame.title = 'Explore the Commons with sample data';
    frame.setAttribute('sandbox', 'allow-scripts');
    const params = new URLSearchParams();
    if (room) params.set('room', 'saltglass');
    const light = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
    params.set('theme',light);
    frame.src = '/saltglass/mini/?' + params;
    view('Commons mini app · Read-only sample', frame);
  }
  for (const button of showcase.querySelectorAll('[data-demo]')) button.onclick = () => openSample();
  byId('open-room').onclick = () => openSample(true);
  window.addEventListener('message', event => {
    const frame = viewer.querySelector('iframe.sample');
    if (frame && event.source === frame.contentWindow && event.data === 'close-mnemos-sample') viewer.close();
  });

  function openLink() {
    const target = sections[location.hash];
    if (!target) return;
    select(target);
    byId('polyphonic').scrollIntoView();
    if (target === 'app') showcase.querySelector('.launch').focus({preventScroll:true});
  }
  window.addEventListener('hashchange', openLink);
  window.addEventListener('pageshow', openLink);
  document.querySelector('a[href="#mini"]').addEventListener('click', event => {
    if (location.hash === '#mini' && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      openLink();
    }
  });
}
