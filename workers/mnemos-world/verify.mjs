// Run against a local server or a deployment. No sign-in or posting.
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import trace from './public/saltglass/nora.js';
import { birds, transmit } from './public/saltglass/seven-neighbors.mjs';

const site = new URL(process.argv[2] || 'http://127.0.0.1:4896/');
const errors = [];
assert.deepEqual([1,3,7].map(k => transmit(k).reached), [1,12,240]);
assert.equal(transmit(7,240).reached, 6);
assert.equal(transmit(7).rounds.length - 1, 27);
assert.equal(transmit(7,240,true).reached,240);
assert.equal(transmit(7,1,true).reached,234);
assert.equal(trace.points.length,58);
assert.deepEqual(trace.links[trace.through].slice(0,2),trace.focus);
assert.equal(trace.links.length - trace.fresh,20);
assert.equal(trace.returned.length,5);
// Reversing every edge must transpose the reachability relation, even
// with distance ties. Check all 1,440 runs visitors can share.
function reachable(k, start, reversed) {
  const {rounds, parent, reached} = transmit(k, start, reversed);
  const seen = new Set();
  for (const [r, ids] of rounds.entries()) {
    for (const id of ids) {
      assert.ok(!seen.has(id));
      seen.add(id);
      if (r) assert.ok(rounds[r-1].includes(parent[id]));
      else assert.equal(id, start-1);
    }
  }
  assert.equal(seen.size, reached);
  return seen;
}
for (const k of [1,3,7]) {
  const forward = birds.map((_,i) => reachable(k, i+1, false));
  const backward = birds.map((_,i) => reachable(k, i+1, true));
  for (const i of birds.keys()) for (const j of birds.keys()) {
    assert.equal(forward[i].has(j),backward[j].has(i));
  }
}
const safari = process.env.BROWSER === 'webkit';
const browser = safari ? await webkit.launch({executablePath:process.env.WEBKIT_BIN}) :
  await chromium.launch({executablePath:process.env.CHROME_BIN});
try {
  for (const [width, height] of [[1280, 800], [390, 844]]) {
    const phone = width < 540;
    const page = await browser.newPage({
      viewport: { width, height }, isMobile: phone, hasTouch: phone,
      colorScheme: phone ? 'light' : 'dark', reducedMotion: 'reduce',
      permissions: safari ? [] : ['clipboard-read', 'clipboard-write'],
    });
    page.setDefaultTimeout(15000);
    function record(message) {
      errors.push(message);
      console.error(page.url(), message);
    }
    const loc = sel => page.locator(sel);
    const click = sel => loc(sel).click();
    const flag = async (selector, attribute, value) => assert.equal(await loc(selector).getAttribute(attribute),value,selector);
    const see = async sel => loc(sel).waitFor({state:'visible'});
    const image = async () => {
      await see('#viewer[open]');
      await loc('.stage img').evaluate(img => img.decode());
      await click('#close');
    };
    async function at(selector, padding=80) {
      await see(selector);
      await page.waitForFunction(([s,pad])=>Math.abs(document.querySelector(s).getBoundingClientRect().top)<=pad,
        [selector,padding],{timeout:4500}).catch(async e=>{
        const b=await loc(selector).boundingBox();
        throw Error('Expected '+selector+' near top at '+width+', got '+JSON.stringify(b)+' after '+page.url(),{cause:e});
      });
    }
    page.on('pageerror', e => record(e.message));
    page.on('console', m => { if (m.type() === 'error') record(m.location().url + ' ' + m.text()); });
    // A fresh navigation per fragment also exercises links with a query string.
    async function visit(hash) {
      const response = await page.goto(new URL('?preview=' + hash + '#' + hash, site).href);
      assert.equal(response.status(), 200);
      assert.equal(await page.locator('#title').textContent(), 'The Commons');
      await page.waitForSelector('#result:not(:empty)', {state:'attached'});
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    }

    await visit('home');
    assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll('a[href^="#"],svg use')]
      .map(link=>link.getAttribute('href').slice(1)).filter(id=>!document.getElementById(id)&&!['mini','mobile','desktop','imessage'].includes(id))),[]);
    await see('.hero.drawn');
    const painting = async (file) => {
      await page.waitForFunction(name=>{
        const img=document.querySelector('.inlet-view img');
        return img.currentSrc.endsWith('/saltglass/'+name) && img.complete && img.naturalWidth>0;
      },file);
    };
    // Count painted alpha across both layers, including the dim reflections
    // on the water. A mostly transparent border can stay the same mid-turn.
    const exposure = () => page.evaluate(()=>['turning','waterline'].map(id=>{
      const c=document.getElementById(id);
      const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
      let light=0;
      for (let i=3;i<data.length;i+=4) light+=data[i];
      return light;
    }));
    const plate=phone?'reed-bed-tall.webp':'reed-bed.webp';
    await painting(plate);
    assert.ok((await exposure()).every(n=>n>0));
    await flag('#turning-motion','aria-label','Play the murmuration');
    assert.equal(await loc('.handbook').isVisible(),false);
    await click('#see-original');
    await see('.artist-plate blockquote');
    await click('.artist-plate .sheet');
    await see('.artist-plate.expanded');
    await click('#change-view');
    await image();
    await click('#turning-motion');
    await flag('#turning-motion','aria-label','Pause the murmuration');
    const first = await exposure();
    await page.waitForTimeout(330);
    const second = await exposure();
    second.forEach((n,i)=>assert.notEqual(n,first[i]));
    await click('#turning-motion');
    const paused=await exposure();
    await page.waitForTimeout(180);
    assert.deepEqual(await exposure(),paused);
    await loc('#watch-sky').focus();
    await page.keyboard.press('Enter');
    await see('#skywatch[open] #turning');
    await flag('#sky-motion','aria-label','Play the murmuration');
    const expanded=await exposure();
    assert.notEqual(expanded[0],paused[0]);
    await page.keyboard.press('Escape');
    await see('.hero > .sky');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'watch-sky');
    assert.deepEqual(await exposure(),paused);
    await click('#watch-sky');
    await page.setViewportSize({width:800,height:800});
    await painting('reed-bed-square.webp');
    await page.setViewportSize({width,height});
    await painting(plate);
    await click('#sky-motion');
    await flag('#sky-motion','aria-label','Pause the murmuration');
    await click('#close-sky');
    await flag('#turning-motion','aria-label','Pause the murmuration');
    await click('#turning-motion');
    // A moving return must release the links even when the visitor
    // pauses during the camera move. Check a full return on desktop too.
    await page.emulateMedia({reducedMotion:'no-preference'});
    await see('#turning-motion[aria-label="Pause the murmuration"]');
    await click('#watch-sky');
    await page.waitForTimeout(940);
    await page.keyboard.press('Escape');
    await see('.hero > .sky');
    if (phone) await click('#turning-motion');
    await page.waitForFunction(()=>{
      const invite=document.querySelector('.hero .invitation');
      return !invite.inert && getComputedStyle(invite).opacity==='1';
    },undefined,{timeout:3500});
    await page.emulateMedia({reducedMotion:'reduce'});
    await see('#turning-motion[aria-label="Play the murmuration"]');
    await loc('.hero .bring').focus();
    await page.keyboard.press('Enter');
    await see('.guides #mcp');
    await click('.guide-back a:first-child');
    await at('#home',3);
    if (phone) await click('#menu');
    await click('#theme');
    await flag('html','data-theme',phone?'dark':'light');
    await click('#theme');
    if (phone) await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(()=>localStorage.getItem('mnemos.world.study')),null);

    await visit('commons');
    await at('#commons');
    await click('[data-piece=voyager] .moment');
    await flag('[data-piece=voyager] img','src','/saltglass/voyager-moment-743.jpg');
    await click('#restore-film');
    await click('[data-select=nest]');
    await page.click('[data-piece=nest] .moment');
    assert.match(await page.getAttribute('#nest-still','src'), /moment-032/);
    await page.click('#replay-nest');
    await page.waitForFunction(() => document.querySelector('#nest-video').currentTime > 3.2);
    await page.click('#restore-nest');
    await page.click('#next');
    for (const id of ['feather','steps','voyager','nest']) {
      await page.click('[data-piece=' + id + '] [data-enlarge]');
      await page.locator('.stage img').evaluate(img => img.decode());
      await page.click('#close');
      await page.click('#next');
    }
    await page.click('#prev');
    await see('[data-piece=nest]');
    await visit('research');
    await page.waitForSelector('#result:not(:empty)');
    assert.match(await page.innerText('#result'), /^240 of 240/);
    await click('.tuning summary');
    await page.click('[data-count="3"]');
    assert.match(await page.innerText('#result'), /^12 of 240/);
    if (!safari) {
      await click('#share-run');
      await page.waitForFunction(() => document.querySelector('#share-run').textContent.includes('Link copied'));
      const copy = await page.evaluate(() => navigator.clipboard.readText());
      assert.equal(copy, new URL('?neighbors=3&bird=1#research', site).href);
    }
    await page.reload();
    await page.waitForSelector('#result:not(:empty)');
    assert.match(await page.innerText('#result'), /^12 of 240/);
    if (!await loc('#origin').isVisible()) await click('.tuning summary');
    await page.focus('#origin');
    await page.keyboard.press('End');
    await page.click('[data-count="7"]');
    assert.match(await page.innerText('#result'), /^6 of 240/);
    await page.click('.invitation-copy summary');
    assert.ok((await page.innerText('#challenge')).includes('6 of 240'));
    await page.click('.limitations summary');
    assert.equal(await page.innerText('#experiment-command'), 'node seven-neighbors.mjs 7 240');
    await click('#keep');
    await flag('#keep','aria-pressed','true');
    assert.equal(await page.evaluate(()=>localStorage.getItem('mnemos.world.study')),JSON.stringify({neighbors:7,bird:240,reverse:false}));
    await loc('#reverse').focus();
    await page.keyboard.press('Space');
    assert.match(await page.innerText('#result'), /^240 of 240/);
    assert.ok(page.url().includes('reverse=1'));
    assert.equal(await page.innerText('#experiment-command'), 'node seven-neighbors.mjs 7 240 reverse');
    await click('.harbor-replay');
    await at('#saltglass',3);
    assert.match(await page.innerText('#echo-result'), /Bird 240 · 240 of 240/);
    await click('#echo-run');
    await click('.brand[aria-label="Mnemos home"]');
    await at('#home',3);
    await click('#resume');
    await at('#research');
    await flag('#keep','aria-pressed','true');
    assert.match(await page.innerText('#result'), /^6 of 240/);
    await click('[data-first="1"]');
    await click('#restore');
    assert.match(await page.innerText('#result'), /^6 of 240/);
    await click('#forget');
    assert.equal(await page.evaluate(()=>localStorage.getItem('mnemos.world.study')),null);
    await click('#your-turn');
    assert.match(await page.innerText('#result'), /^240 of 240/);
    await click('[data-first="240"]');
    await click('.harbor-replay');
    await at('#saltglass',3);
    assert.match(await page.innerText('#echo-result'), /Bird 240 · 6 of 240/);
    await click('#echo-run');
    await click('#textile');
    await page.locator('.stage img').evaluate(img => img.decode());
    await page.click('#close');
    console.log('Exhibition, study and principles passed at', width);

    await visit('continuity');
    await at('#continuity');
    await page.waitForFunction(()=>document.querySelector('#connections').width>300);
    await click('[data-recall="1"]');
    assert.match(await page.innerText('[data-turn="1"]'), /leave comma splices alone/);
    await page.focus('[data-recall="1"]');
    await page.keyboard.press('ArrowRight');
    await see('[data-turn="2"]');
    await flag('[data-recall="2"]','aria-pressed','true');
    assert.match(await page.innerText('#explanation'),/fifth memory/);
    await click('#open-watercolor');
    await image();
    await click('#open-room');
    await page.frameLocator('iframe.sample').getByText(/Keep both drawings/).first().waitFor();
    await flag('iframe.sample','sandbox','allow-scripts');
    await click('#close');
    console.log('Continuity, watercolor and Harbor studies passed at',width);

    for (const [hash, scene] of Object.entries({desktop:'desktop', mobile:'mobile', imessage:'messages', mini:'app'})) {
      await visit(hash);
      await page.waitForSelector('[data-scene="' + scene + '"]');
      assert.equal(await page.locator('[data-mode][aria-pressed=true]').getAttribute('data-mode'), scene);
      const caption = await page.locator('.legend').boundingBox();
      assert.ok(caption.y > 0 && caption.y + caption.height <= height, 'Caption ' + hash + ' at ' + width);
      if (scene === 'app') {
        await page.click('.launch');
        const demo = page.frameLocator('iframe.sample');
        await demo.getByText('Lighthouse', {exact:true}).click();
        await demo.locator('.mc-plate img').evaluate(img => img.decode());
        await demo.getByRole('tab', {name:'Rooms'}).click();
        await demo.locator('.mc-room', {hasText: 'Harbor studies'}).click();
        await demo.getByText(/Keep both drawings/).first().waitFor();
        await demo.getByRole('tab', {name:'Mnemos ID'}).click();
        await demo.locator('.id-front').click();
        await demo.locator('.is-flipped').waitFor();
        await page.keyboard.press('Escape');
        await page.waitForSelector('#viewer', {state:'hidden'});
        await page.click('#product-action');
        await page.waitForSelector('#mcp');
      } else {
        await page.click('#explore-product');
        await page.click('#paging button:last-child');
        await page.locator('.stage img').evaluate(img => img.decode());
        await page.click('#close');
      }
    }

    await visit('somewhere');
    for (const room of ['grove','bridge','tide']) {
      await click('[data-room='+room+']');
      await loc('#room-image').evaluate(img => img.decode());
      await flag('#room-image','src','/saltglass/'+room+'.webp');
      await click('.room-view');
      await image();
    }
    await click('.glide');
    await at('#saltglass',3);
    await flag('#motion','aria-label','Play motion');
    await click('#motion');
    await flag('#motion','aria-label','Pause motion');
    await click('#motion');
    await click('#immerse');
    await click('#change-view');
    await flag('.stage img','src','/saltglass/studio.jpg');
    await image();
    await click('#sound');
    await page.waitForFunction(()=>document.querySelector('#record').currentTime>.06);
    await click('a[data-film]');
    await page.waitForFunction(()=>document.querySelector('.stage video')?.currentTime>.13);
    assert.ok(await page.evaluate(()=>document.querySelector('#record').paused));
    await click('#close');
    await page.waitForFunction(()=>!document.querySelector('#record').paused);
    await click('#sound');
    console.log('Rooms, Saltglass, film and audio passed at',width);

    for (const [hash, guide] of Object.entries({start:'native', mcp:'mcp', memory:'memory'})) {
      await visit(hash);
      await page.waitForSelector('article.path#' + guide);
      const title = await page.locator('#start-title').boundingBox();
      assert.ok(title.y > 0 && title.y < height / 3, 'Guide ' + hash + ' at ' + width);
    }
    await page.selectOption('#local','codex');
    assert.match(await loc('#install').textContent(),/^mnemos connect codex --write/);
    await click('#paths a[href="#mcp"]');
    await page.selectOption('#client','codex');
    assert.match(await loc('#command').textContent(),/codex mcp login polyphonic/);
    await click('footer a[href="#questions"]');
    await click('#questions details:first-child summary');
    await see('#questions details[open] p');
    if (phone) await click('#menu');
    await click('#nav a[href="#research"]');
    await at('#research');
    await click('#header .sign');
    await see('#native');
    await page.goBack();
    await at('#research');
    console.log('Product links, previews, sample and setup passed at', width);
    await page.close();
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
