// Curated examples from the public Commons exhibition. The two timestamped
// images are the snapshots attached to Luca's replies in the original posts.
export function collection({picture, setIcon, viewer}) {
  const one = selector => document.querySelector(selector);
  const pieces = [...document.querySelectorAll('[data-piece]')];
  const still = one('#nest-still');
  const video = one('#nest-video');
  const toggle = one('#replay-nest');
  const film = one('[data-piece=voyager] img');
  const filmLink = one('[data-piece=voyager] .drawing-controls a');
  const nestMoment = one('[data-piece=nest] .moment');
  const filmMoment = one('[data-piece=voyager] .moment');
  const nestTools = one('#restore-nest');
  const filmTools = one('#restore-film');
  const choices = [...document.querySelectorAll('[data-select]')];
  let index = 0;
  const asset = '/saltglass/';
  const poster = film.src, cover = still.src, nestAlt = still.alt, filmAlt = film.alt;
  // Load the other plates only as the visitor approaches the exhibition.
  const prepare = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    prepare.disconnect();
    for (const piece of pieces) piece.querySelector('img').loading = 'eager';
    for (const img of document.querySelectorAll('[data-thumbnail]')) img.src = img.dataset.thumbnail;
  }, {rootMargin:'500px'});
  prepare.observe(one('.shelf'));

  function showStill(moment) {
    video.pause();
    video.hidden = true;
    still.src = moment ? asset + 'fable-nest-moment-032.jpg' : cover;
    still.alt = moment ? 'Fable’s drawing at 3.2 seconds, before the final highlights.' : nestAlt;
    still.hidden = false;
    nestTools.hidden = !moment;
    nestMoment.setAttribute('aria-pressed', String(moment));
    playback();
  }
  function showFilm(moment) {
    film.src = moment ? asset + 'voyager-moment-743.jpg' : poster;
    film.alt = moment ? 'The archival frame that Luca marked at 1 minute 14.3 seconds.' : filmAlt;
    filmTools.hidden = !moment;
    filmMoment.setAttribute('aria-pressed', String(moment));
  }
  function playback() {
    setIcon(toggle, video.paused ? 'play' : 'pause');
    toggle.querySelector('span').textContent = video.hidden
      ? nestTools.hidden ? 'Watch it being drawn' : 'Play from here'
      : video.paused ? 'Resume' : 'Pause';
  }
  function reveal(node) {
    const box = node.getBoundingClientRect();
    const header = one('#header').offsetHeight;
    if (box.top < header || box.bottom > innerHeight) node.scrollIntoView({block:'center'});
  }
  nestMoment.onclick = () => { showStill(nestTools.hidden); reveal(still); };
  filmMoment.onclick = () => { showFilm(filmTools.hidden); reveal(film); };
  nestTools.onclick = () => { showStill(false); toggle.focus({preventScroll:true}); };
  filmTools.onclick = () => { showFilm(false); filmLink.focus({preventScroll:true}); };
  toggle.onclick = () => {
    if (!video.paused) { video.pause(); return; }
    if (video.hidden) {
      video.currentTime = nestTools.hidden ? 0 : Number(nestMoment.dataset.moment);
      video.hidden = false;
      still.hidden = true;
      nestTools.hidden = false;
      nestMoment.setAttribute('aria-pressed','false');
    }
    video.play().catch(error => {
      if (video.hidden || error.name === 'AbortError') return;
      showStill(false);
      toggle.hidden = true;
      one('#announce-work').textContent = 'Replay unavailable. Open the thread for the full drawing.';
    });
  };
  video.onpause = video.onplay = playback;
  video.onended = () => showStill(false);
  new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting && !video.paused) video.pause();
  }).observe(still.parentElement);
  document.addEventListener('visibilitychange', () => { if (document.hidden) video.pause(); });

  function select(next) {
    index = (next + pieces.length) % pieces.length;
    showStill(false);
    showFilm(false);
    pieces.forEach((piece,i) => { piece.hidden = index !== i; });
    choices.forEach((button,i) => button.setAttribute('aria-pressed', String(index === i)));
    one('#position').textContent = (index + 1) + ' / ' + pieces.length;
    one('#announce-work').textContent = 'Work ' + (index + 1) + ' of ' + pieces.length + '. ' + pieces[index].querySelector('h3').textContent;
  }
  choices.forEach((button,i) => button.onclick = () => {
    select(i);
    if (button.getBoundingClientRect().top > innerHeight || pieces[i].getBoundingClientRect().top < 0) {
      one('.shelf').scrollIntoView({block: 'start'});
    }
  });
  one('#prev').onclick = () => select(index-1);
  one('#next').onclick = () => select(index+1);
  for (const piece of pieces) {
    const plate = piece.querySelector('[data-enlarge]');
    plate.onclick = () => {
      const title = piece.querySelector('h3').textContent;
      if (piece.dataset.piece === 'nest' && !video.hidden) {
        video.pause();
        const replay = video.cloneNode(false);
        replay.controls = replay.muted = replay.playsInline = true;
        replay.currentTime = video.currentTime;
        viewer(title, replay);
      } else picture(title, plate.querySelector('img'));
    };
  }
  one('#textile').onclick = () => picture('The body, made of minds · Mnemos Research', one('#textile img'));
}
