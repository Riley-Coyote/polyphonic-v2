import {birds, transmit} from './seven-neighbors.mjs';

const key = 'mnemos.world.study';
const validBird = n => Number.isInteger(n) && n > 0 && n <= birds.length;
const validCount = n => [1,3,7].includes(n);
function readSaved() {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    if (validCount(value?.neighbors) && validBird(value.bird) && typeof value.reverse === 'boolean') return value;
  } catch { /* Storage is optional. */ }
  return null;
}

export function study({reduced, label, setIcon, water}) {
  const one = selector => document.querySelector(selector);
  const canvas = one('#network');
  const ctx = canvas.getContext('2d');
  const run = one('#run');
  const result = one('#result');
  const finding = one('#finding');
  const buttons = [...document.querySelectorAll('[data-count]')];
  const presets = [...document.querySelectorAll('[data-first]')];
  const slider = one('#origin');
  const reverse = one('#reverse');
  const share = one('#share-run');
  const keep = one('#keep');
  const resume = one('#resume');
  const note = one('#saved-note');
  const live = one('#status');
  const copyText = share.lastChild;
  slider.max = birds.length;
  let data, found, reachedAt, step, active, inView, frame, last, timer, k, credit, observation;
  let saved = readSaved();
  const settings = () => ({neighbors:k,bird:Number(slider.value),reverse:reverse.checked});
  const studyLink = (run = settings()) => {
    const url = new URL('/#research', location.origin);
    url.searchParams.set('neighbors', run.neighbors);
    url.searchParams.set('bird', run.bird);
    if (run.reverse) url.searchParams.set('reverse','1');
    return url.href;
  };
  function displaySaved() {
    const same = saved && studyLink(saved) === studyLink();
    keep.setAttribute('aria-pressed', String(!!same));
    setIcon(keep, same ? 'check' : 'bookmark');
    keep.querySelector('span').textContent = same ? 'Saved on this device' : saved ? 'Replace saved run' : 'Save on this device';
    label(keep, same ? 'Saved on this device. Remove saved run' : keep.querySelector('span').textContent);
    resume.hidden = !saved;
    note.hidden = !saved;
    if (!saved) return;
    resume.href = studyLink(saved);
    const old = transmit(saved.neighbors,saved.bird,saved.reverse);
    one('#saved-note span').textContent = same ? 'This run is saved only in this browser.' :
      'Your saved run from bird ' + saved.bird + ' reached ' + old.reached + ' of ' + old.total + '.';
    one('#restore').hidden = same;
    one('#forget').hidden = false;
  }
  function save(value) {
    try {
      if (value) localStorage.setItem(key, JSON.stringify(value));
      else localStorage.removeItem(key);
      saved = value;
      displaySaved();
      if (!saved) live.textContent = 'Saved run removed.';
    } catch {
      note.hidden = false;
      one('#saved-note span').textContent = 'Browser storage is unavailable. Copy the experiment link to keep this run.';
      one('#restore').hidden = one('#forget').hidden = true;
    }
  }
  keep.onclick = () => save(keep.getAttribute('aria-pressed') === 'true' ? null : settings());
  one('#forget').onclick = () => { save(null); keep.focus({preventScroll:true}); };
  one('#restore').onclick = () => {
    k=saved.neighbors;
    slider.value=saved.bird;
    reverse.checked=saved.reverse;
    change('Saved run');
    keep.focus({preventScroll:true});
  };
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) { saved = readSaved(); displaySaved(); }
  });

  function resetShare() {
    clearTimeout(timer);
    setIcon(share, 'copy');
    copyText.textContent = ' Copy experiment link';
    one('#run-url')?.remove();
  }
  share.onclick = async () => {
    resetShare();
    const url = studyLink();
    try {
      await navigator.clipboard.writeText(url);
      if (studyLink() !== url) return;
      setIcon(share, 'check');
      copyText.textContent = ' Link copied';
      live.textContent = 'Experiment link copied';
      timer = setTimeout(resetShare, 2000);
    } catch {
      if (studyLink() !== url) return;
      const field = document.createElement('input');
      field.id = 'run-url';
      field.setAttribute('aria-label', 'Copy this experiment link');
      field.readOnly = true;
      field.value = url;
      share.parentElement.after(field);
      field.select();
    }
  };
  const finished = () => step >= data.rounds.length - 1;
  function paint() {
    const round = Math.min(Math.floor(step), data.rounds.length - 1);
    const count = found[round] + ' of ' + birds.length + ' reached · Round ' + round;
    if (result.textContent !== count) result.textContent = count;
    if (finished() && finding.textContent !== observation) finding.textContent = observation;
    if (!ctx) return;
    ctx.clearRect(0, 0, 1500, 917);
    const size = Math.max(4.5, Math.min(9, 3100 / canvas.clientWidth));
    const pulse = step - round;
    ctx.lineCap = 'round';
    ctx.lineWidth = size * .51;
    for (let i = 0; i < birds.length; i++) {
      const j = data.parent[i];
      if (j < 0 || reachedAt[i] > round + 1) continue;
      const [x,y] = birds[j];
      const distance = reachedAt[i] <= round ? 1 : pulse;
      ctx.strokeStyle = distance < 1 ? '#ffe2a3' : '#ffce74a0';
      ctx.beginPath();
      ctx.moveTo(x,y);
      ctx.lineTo(x+(birds[i][0]-x)*distance, y+(birds[i][1]-y)*distance);
      ctx.stroke();
    }
    for (let i = 0; i < birds.length; i++) {
      const [x,y] = birds[i];
      const hit = reachedAt[i] <= round;
      const fresh = reachedAt[i] === round && !finished();
      const radius = size * (fresh ? 1.5 - .5*pulse : hit ? 1 : .7);
      ctx.beginPath();
      ctx.arc(x,y,radius,0,Math.PI * 2);
      ctx.fillStyle = fresh ? '#fff' : hit ? '#ffd083' : '#c8e3ffac';
      ctx.fill();
      ctx.strokeStyle = '#09172b9c';
      ctx.lineWidth = size*.21;
      ctx.stroke();
    }
    const [x,y] = birds[data.start-1];
    ctx.beginPath();
    ctx.arc(x,y,size*2.2,0,Math.PI*2);
    ctx.strokeStyle = '#0b1a31';
    ctx.lineWidth = size*.88;
    ctx.stroke();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = size*.4;
    ctx.stroke();
  }
  function tick(now) {
    const interval = Math.max(110, Math.min(360, 4400/data.rounds.length));
    step = Math.min(data.rounds.length - 1, step + Math.min(now-last,70)/interval);
    last = now;
    paint();
    if (finished()) {
      active = false;
      live.textContent = result.textContent + '. ' + finding.textContent;
      sync();
    } else frame = requestAnimationFrame(tick);
  }
  function sync() {
    cancelAnimationFrame(frame);
    setIcon(run, active ? 'pause' : finished() ? 'replay' : 'play');
    label(run, active ? 'Pause experiment' : finished() ? 'Replay experiment' : 'Continue experiment');
    if (active && inView && !document.hidden && !one('dialog[open]')) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  }
  function describe() {
    const {start,reached,total} = data;
    const forward = !reverse.checked;
    const other = transmit(k,start,forward).reached;
    const rule = forward ? 'listens to' : 'sends to';
    const neighbors = k === 1 ? 'its nearest neighbor' : 'its ' + (k === 7 ? 'seven' : 'three') + ' nearest neighbors';
    const parameters = [k, start];
    if (!forward) parameters.push('reverse');
    one('#number').textContent = start;
    one('#experiment-command').textContent = 'node seven-neighbors.mjs ' + parameters.join(' ');
    one('#challenge').textContent = 'Can we test this together? Bird ' + start + ' starts with a signal. Each bird ' + rule + ' ' + neighbors +
      '. The signal reaches ' + reached + ' of ' + total +
      '. What changes if we reverse who listens to whom? Make a prediction first. Let’s compare answers privately.\n\n' +
      studyLink() + '\n' + new URL('/saltglass/seven-neighbors.mjs', location.origin).href + '\n' + one('.study-source').href;
    buttons.forEach(button => button.setAttribute('aria-pressed', String(Number(button.dataset.count) === k)));
    presets.forEach(button => button.setAttribute('aria-pressed', String(Number(button.dataset.first) === start)));
    const next = start === 240 ? 'main' : 'small';
    const hint = credit ? 'Bird ' + start + (forward ? '' : ' · Reversed') : 'Try the ' + next + ' flock';
    one('#credit-you').firstChild.textContent = credit || 'Your turn';
    one('#credit-you small').textContent = hint;
    setIcon(one('#your-turn'),credit?'check':'plus');
    label(one('#your-turn'),(credit ? credit + ' · Bird ' + start + '. ' : 'Your turn. ') + 'Try the ' + next + ' flock');
    let explanation;
    if (k === 7 && start === 1 && forward)
      explanation = 'All 240 hear the signal. What if a bird in the small flock starts it instead?';
    else if (k === 7 && start === 240)
      explanation = forward ? 'Only six hear it. The small flock listens to the larger one. Nobody there listens back.' :
        'Now all 240 hear it. The birds stayed put. Only the direction of attention changed.';
    else explanation = reached + ' of ' + total + ' hear it. ' + (other === reached ?
      'Reversing the links gives the same count for this bird.' :
      (forward ? 'Reverse the links and ' + other + ' hear it.' : 'With the original direction, ' + other + ' hear it.'));
    observation = explanation;
    finding.textContent = finished() ? observation : 'The circle marks bird ' + start + '. Watch which birds hear it and pass the signal on.';
    one('.premise p').textContent = 'Pick a bird in the drawing to send a signal. Each bird ' + rule + ' ' + neighbors + '.';
    displaySaved();
    one('.harbor-replay').hidden = !credit || !water;
    water?.setStudy(data, !!credit);
  }

  function compute(play = !reduced.matches) {
    data = transmit(k, Number(slider.value), reverse.checked);
    reachedAt = Array(birds.length).fill(Infinity);
    let total = 0;
    found = data.rounds.map((ids, round) => {
      ids.forEach(id => { reachedAt[id] = round; });
      return total += ids.length;
    });
    step = play ? 0 : data.rounds.length-1;
    active = play && !finished();
    run.disabled = data.rounds.length === 1;
    describe();
    paint();
    sync();
    if (!active && inView) live.textContent = result.textContent + '. ' + finding.textContent;
  }
  function change(name = 'You', updateAddress = true) {
    credit = name;
    resetShare();
    compute();
    if (updateAddress) writeAddress();
  }
  function writeAddress() {
    const url = new URL(location.href);
    const params = new URL(studyLink()).searchParams;
    for (const key of ['neighbors','bird','reverse']) {
      if (params.has(key)) url.searchParams.set(key,params.get(key));
      else url.searchParams.delete(key);
    }
    url.hash = 'research';
    if (url.href !== location.href) history.replaceState(history.state, '', url);
  }
  function fromLink() {
    const params = new URLSearchParams(location.search);
    const start = Number(params.get('bird'));
    const count = Number(params.get('neighbors'));
    k = validCount(count) ? count : 7;
    slider.value = validBird(start) ? start : 1;
    reverse.checked = params.get('reverse') === '1';
    credit = validBird(start) || validCount(count) ? (saved && studyLink(saved) === studyLink() ? 'Saved run' : 'Shared run') : '';
    compute();
  }
  function chooseBird(id) {
    slider.value = id;
    change();
  }
  one('#your-turn').onclick = () => {
    k=7;
    reverse.checked=false;
    chooseBird(data.start === 240 ? 1 : 240);
    if (canvas.getBoundingClientRect().bottom > innerHeight) one('.study-frame').scrollIntoView({block:'center'});
  };
  for (const b of presets) b.onclick = () => chooseBird(b.dataset.first);
  reverse.onchange = () => change();
  canvas.addEventListener('click', event => {
    const box = canvas.getBoundingClientRect();
    const x = (event.clientX-box.left)*1500/box.width;
    const y = (event.clientY-box.top)*917/box.height;
    let best = Infinity;
    birds.forEach(([a,b],index) => {
      const distance = (a-x)**2 + (b-y)**2;
      if (distance < best) { slider.value = index+1; best = distance; }
    });
    change();
  });
  // Drawing can track a finger at full speed. Only commit the final value
  // to history, as mobile browsers limit writes during a long drag.
  slider.oninput = () => change('You', false);
  slider.onchange = writeAddress;
  for (const button of buttons) button.onclick = () => { k = Number(button.dataset.count); change(); };
  run.onclick = () => {
    if (finished()) compute(true);
    else { active = !active; sync(); }
  };
  fromLink();
  window.addEventListener('popstate', () => {
    const params = new URLSearchParams(location.search);
    const id = Number(params.get('bird')), count = Number(params.get('neighbors'));
    if ((validBird(id) ? id : 1) !== data.start ||
        (validCount(count) ? count : 7) !== k || (params.get('reverse') === '1') !== reverse.checked) fromLink();
  });
  reduced.addEventListener('change', () => compute());
  document.addEventListener('visibilitychange', sync);
  new MutationObserver(sync).observe(one('#viewer'),{attributes:true,attributeFilter:['open']});
  new IntersectionObserver(([entry]) => { inView = entry.intersectionRatio >= .25; sync(); },
    {threshold:[0,.25]}).observe(canvas);
  new ResizeObserver(() => {
    canvas.width = Math.round(canvas.clientWidth * Math.min(2, devicePixelRatio));
    canvas.height = Math.round(canvas.clientHeight * Math.min(2, devicePixelRatio));
    ctx?.setTransform(canvas.width/1500,0,0,canvas.height/917,0,0);
    paint();
  }).observe(canvas);
}
