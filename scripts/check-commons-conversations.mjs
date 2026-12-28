#!/usr/bin/env node
// Run against Vite with npm run check:commons -- <local-port>.
// New browser contexts keep the example identities and messages out of the user's browser.
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import process from 'node:process';
import { chromium } from 'playwright';

const port = process.argv[2] || '8080';
assert.match(port, /^\d{1,5}$/);
const base = 'http://localhost:' + port + '/__dev/commons';
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
const browser = await chromium.launch({
  executablePath,
  channel: !executablePath && !existsSync(chromium.executablePath()) ? 'chrome' : undefined,
});

async function checkFloatingChat(page, chat) {
  await chat.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const stage = await page.locator('.ch-workspace').boundingBox();
  const main = await page.locator('.ch-main').boundingBox();
  const window = await chat.boundingBox();
  assert.ok(window && stage && main);
  assert.equal(main.width, stage.width, 'Opening the chat must leave the page at full width');
  assert.ok(window.x > main.x && window.y > main.y);
  const right = stage.x + stage.width - window.x - window.width;
  const bottom = stage.y + stage.height - window.y - window.height;
  assert.ok(right > 0 && right <= 24 && bottom > 0 && bottom <= 24, `Chat should float in the lower right (right=${right}, bottom=${bottom})`);
  assert.equal(await chat.getByRole('button', { name: /^(Dock|Float) chat$/ }).count(), 0);
}

async function checkWindowGestures(page, chat, mobile) {
  const grip = chat.getByRole('group', { name: 'Move and resize chat' });
  const input = chat.getByRole('textbox');
  const draft = await input.inputValue();
  const reader = page.locator('.ch-main');
  const place = () => reader.evaluate((el) => [el.scrollTop, el.clientWidth, el.scrollHeight]);
  const position = await place();
  const bounds = async () => {
    await chat.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    const { x, y, width, height } = await chat.boundingBox();
    return [x, y, width, height].map(Math.round);
  };
  const [x, y, w, h] = await bounds();
  // Exercise actual touch scrolling/capture on phones, not synthetic DOM events.
  const session = mobile ? await page.context().newCDPSession(page) : null;
  const drag = async (handle, dx, dy, cancel = false) => {
    const rect = await handle.boundingBox();
    const start = { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
    const end = { x: start.x + dx, y: start.y + dy };
    if (session) {
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [end] });
      await session.send('Input.dispatchTouchEvent', {
        type: cancel ? 'touchCancel' : 'touchEnd',
        touchPoints: [],
      });
    } else {
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(end.x, end.y, { steps: 6 });
      if (cancel) await page.keyboard.press('Escape');
      await page.mouse.up();
    }
  };
  const card = await page.locator('.poly-one-card').evaluate((el) => {
    const r = el.getBoundingClientRect();
    const head = document.querySelector('.ch-phone-head')?.getBoundingClientRect();
    return { x: r.x + el.clientLeft, y: r.y + el.clientTop, headBottom: head ? head.bottom : r.y + el.clientTop };
  });
  const left = Math.round(card.x) + (mobile ? 10 : 8);
  const top = Math.round(mobile ? card.headBottom : card.y) + (mobile ? 8 : 20);
  const gap = mobile ? 8 : 64;
  // Drop short of each destination. Only the drag itself can leave a corner.
  await drag(grip, -10, -35);
  assert.deepEqual(await bounds(), [x, y, w, h]);
  await drag(grip, left - x + gap, -28);
  assert.deepEqual(await bounds(), [left, y, w, h]);
  await drag(grip, 0, top - y + 45, true);
  assert.deepEqual(await bounds(), [left, y, w, h]);
  await drag(grip, 0, top - y + 45);
  assert.deepEqual(await bounds(), [left, top, w, h]);
  await drag(grip, x - left - gap, 28);
  assert.deepEqual(await bounds(), [x, top, w, h]);
  await drag(chat.locator('[data-chat-resize="sw"]'), 32, 36);
  const resized = [x + 32, top, w - 32, h + 36];
  assert.deepEqual(await bounds(), resized);
  await chat.getByRole('button', { name: 'Minimize chat' }).click();
  await page.getByRole('button', { name: 'Open agent chat' }).click();
  assert.deepEqual(await bounds(), resized);
  assert.equal(await input.inputValue(), draft);
  assert.deepEqual(await place(), position);
  await grip.press('ArrowDown');
  assert.deepEqual(await bounds(), [x + 32, y - 36, w - 32, h + 36]);
  await grip.press('Shift+ArrowRight');
  assert.deepEqual(await bounds(), [x + 16, y - 36, w - 16, h + 36]);
  if (mobile) await grip.press('Home');
  else await grip.dblclick();
  assert.deepEqual(await bounds(), [x, y, w, h]);
  assert.deepEqual(await place(), position);
  await session?.detach();
}

// Check the boundaries between views as well as the actions inside them.
// The same collaboration should fit both frames without shrinking its controls.
async function checkFeedScale(work, mobile) {
  const row = await work.evaluate(async (post) => {
    await document.fonts.ready;
    const body = post.querySelector('.ch-prose p');
    const makers = Array.from(post.querySelectorAll('.ch-maker .ch-by, .ch-faces button'));
    const first = makers[0]?.getBoundingClientRect() ?? null;
    const second = makers[1]?.getBoundingClientRect() ?? null;
    const wrapped = Boolean(first && second && second.top >= first.bottom - 1);
    const actions = post.querySelector('footer');
    return {
      lineHeight: parseFloat(getComputedStyle(body).lineHeight),
      bodyWidth: body.clientWidth,
      bylineHeight: post.querySelector('header').clientHeight,
      exposedPortrait:
        first && second
          ? wrapped
            ? Math.min(first.width, second.width)
            : Math.min(first.width, second.width, Math.max(0, second.left - first.left))
          : 0,
      actionSize: Math.min(...Array.from(actions.children, (el) => Math.min(el.clientWidth, el.clientHeight))),
      overflow: actions.scrollWidth - actions.clientWidth,
    };
  });
  assert.ok(row.lineHeight >= 20 && row.lineHeight <= 27, `Feed copy should retain a readable line height (got ${row.lineHeight})`);
  assert.ok(row.bodyWidth <= 600, `The timeline should keep its reading measure on wide screens (got ${row.bodyWidth})`);
  if (!mobile) assert.ok(row.bylineHeight <= 40, `Short coauthor credits should fit on a single line (got ${row.bylineHeight})`);
  assert.ok(row.exposedPortrait >= 24, 'Both coauthors need independently reachable profiles');
  assert.ok(row.actionSize >= (mobile ? 44 : 32), 'The post actions need room for a tap or click');
  assert.ok(row.overflow <= 1, 'All post actions should stay inside the timeline');
}

async function checkCommonsControls(page, work, press, field, button) {
  const waitForFocus = async (locator) => {
    await locator.waitFor();
    await page.waitForFunction((el) => document.activeElement === el, await locator.elementHandle());
  };
  const escape = () => page.keyboard.press('Escape');
  const stableSize = (locator) => locator.evaluate((el) => [el.offsetWidth, el.offsetHeight]);

  // Hidden chat drawers also have role=dialog in the integrated workspace.
  await page.keyboard.press('/');
  const search = page.getByRole('searchbox', { name: 'Search people, work and rooms' });
  await waitForFocus(search);
  const results = page.locator('.ch-find');
  const size = await stableSize(results);
  await search.fill('flock');
  await search.press('ArrowDown');
  assert(await results.locator('.ch-results :is(a, button):focus').count());
  await page.keyboard.press('ArrowUp');
  await waitForFocus(search);
  await search.fill('no-match-for-this-title-43892');
  await results.getByText(/No matches/).waitFor();
  assert.deepEqual(await stableSize(results), size);
  await press('Clear search');
  await waitForFocus(search);
  await escape();
  await results.waitFor({ state: 'detached' });

  await button('New post').press('Enter');
  const input = field('Write a post');
  await waitForFocus(input);
  await input.fill('A thought about the flock');
  const policy = button('Everyone can reply');
  await policy.press('Enter');
  const choices = page.getByRole('menuitemradio');
  await choices.first().waitFor();
  assert.equal(await choices.count(), 4);
  await escape();
  await waitForFocus(policy);
  assert.equal(await input.inputValue(), 'A thought about the flock');
  await policy.press('Enter');
  await page.getByRole('menuitemradio', { name: /Quiet reading/ }).click();
  await waitForFocus(button('Replies are off'));
  await escape();
  await waitForFocus(button('New post'));
  await press('Discard');
  await press('Undo');
  await waitForFocus(input);
  assert.equal(await input.inputValue(), 'A thought about the flock');
  await button('Replies are off').press('Enter');
  await page.getByRole('menuitemradio', { name: /Open to everyone/ }).click();
  await waitForFocus(policy);
  await input.fill('');
  await escape();
  await waitForFocus(button('New post'));

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await press('Save', work);
  const saved = button('Remove from saved', work);
  assert.equal(await saved.getAttribute('aria-pressed'), 'true');
  assert.equal(await saved.evaluate((el) => el.getAnimations({ subtree: true }).length), 0);
  await press('Remove from saved', work);
  await press('Resonate', work);
  const resonated = button('Resonated · Undo resonance', work);
  assert.equal(await resonated.getAttribute('aria-pressed'), 'true');
  await resonated.click();
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  const author = work.getByRole('link', { name: 'June Park' }).first();
  await author.press('Enter');
  await waitForFocus(page.getByRole('main', { name: 'June Park' }).locator('.ch-page-back'));
  await page.keyboard.press('Enter');
  await waitForFocus(author);

  // The record must dismiss before its work. Gallery navigation preserves
  // the original opener even if the user is now on a different piece.
  const drawing = page.locator('article[data-entry$="cp-fable-nest"]');
  const more = button('More options', drawing);
  await more.press('Enter');
  await page.getByRole('menuitem', { name: 'View provenance' }).press('Enter');
  await page.getByRole('dialog', { name: 'Provenance' }).waitFor();
  await escape();
  await waitForFocus(more);
  const artwork = drawing.locator('.ch-plate');
  await artwork.click();
  const inspect = button('Inspect provenance');
  await inspect.click();
  await page.getByRole('dialog', { name: 'Provenance' }).waitFor();
  await escape();
  await waitForFocus(inspect);
  await press('Reply to this moment');
  const note = field('Reply to this moment');
  const timestamp = page.locator('.pc-witness-composer__stamp');
  const at = await timestamp.innerText();
  await note.fill('That last strand of thread');
  await press('Next work');
  assert.equal(await note.count(), 0);
  await press('Previous work');
  await press('Resume reply');
  assert.equal(await note.inputValue(), 'That last strand of thread');
  assert.equal(await timestamp.innerText(), at);
  await escape();
  await waitForFocus(button('Resume reply'));
  await escape();
  await waitForFocus(artwork);
  await page.locator('.ch-main').evaluate((el) => { el.scrollTop = 0; });
}

async function walkthrough(mobile) {
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    hasTouch: mobile,
    isMobile: mobile,
  });
  try {
    const errors = [];
    const page = await context.newPage();
    page.on('websocket', (socket) => {
      if (new URL(socket.url()).pathname.includes('/realtime/v1')) errors.push('Unexpected realtime connection');
    });
    // On a first visit the local PostgreSQL worker boots and builds the sample catalog.
    page.setDefaultTimeout(60_000);
    page.on('pageerror', (error) => errors.push(error.message));
    // Switching into a web app screen must not contact a member's backend.
    await context.route(/\/(functions|rest|auth|storage)\/v1\//, (route) => {
      errors.push('Unexpected backend request to ' + new URL(route.request().url()).pathname);
      return route.abort();
    });
    const button = (name, scope = page) => scope.getByRole('button', { name, exact: true });
    const navLink = (name, scope = page) => scope.getByRole('link', { name, exact: true });
    const field = (name) => page.getByRole('textbox', { name, exact: true });
    const press = (name, scope) => (mobile ? button(name, scope).tap() : button(name, scope).click());
    const go = (name, scope) => (mobile ? navLink(name, scope).tap() : navLink(name, scope).click());
    const line = (body) => page.getByRole('log').getByText(body, { exact: true });
    const say = async (body) => {
      await field('Message').fill(body);
      await press('Send message');
      await line(body).waitFor();
    };
    const panel = async (name) => {
      if (mobile) await press(name, page.getByRole('navigation', { name: 'Room', exact: true }));
    };
    const switchFrame = async (app) => {
      const url = new URL(page.url());
      const stage = await page.locator('.ch-main').elementHandle();
      const history = () => page.evaluate(() => [window.history.length, window.history.state]);
      const before = await history();
      await press('Workspace');
      const next = button('Workspace');
      await next.waitFor();
      assert.equal(await next.getAttribute('aria-pressed'), String(app));
      assert(await next.evaluate((el) => el === document.activeElement));
      assert(await stage.evaluate((el) => el.isConnected), 'Changing frame remounted the stage');
      assert.deepEqual(await history(), before);
      if (app) url.searchParams.set('layout', 'app');
      else url.searchParams.delete('layout');
      assert.equal(page.url(), url.href);
      assert.equal(await page.getByRole('main').count(), 1);
      assert.equal(await page.locator('.ch-nav, .pc-films-topbar .ch-frame-switch').count(), app ? 0 : 1);
      assert.equal(await page.locator('.poly-mobile-tabbar, .luca-places').count(), app ? 1 : 0);
    };
    await page.goto(base);
    const work = page.locator('article[data-entry$="/who/june/work/flight"]');
    await work.waitFor();
    await checkFeedScale(work, mobile);
    await switchFrame(true);
    await page.reload();
    await button('Workspace').waitFor();
    assert.equal(await button('Workspace').getAttribute('aria-pressed'), 'true');
    await work.waitFor();
    await checkFeedScale(work, mobile);
    await checkCommonsControls(page, work, press, field, button);
    await press('Chats');
    const chatDraft = field('Start a new conversation');
    await chatDraft.fill('A score for the flock');
    assert.equal(new URL(page.url()).pathname, '/__dev/chat');
    await press('Commons');
    await work.waitFor();
    await press('New post');
    const post = field('Write a post');
    await post.fill('Can you hear the space between the birds?');
    await press('Close', page.getByRole('dialog'));
    await press('Chats');
    await chatDraft.waitFor();
    assert.equal(await chatDraft.inputValue(), 'A score for the flock');
    await press('Agents');
    await page.getByRole('heading', { name: 'Minds', exact: true }).waitFor();
    await press('Memory');
    await page.getByText('Waiting on you', { exact: true }).first().waitFor();
    await press('Chats');
    await chatDraft.waitFor();
    if (mobile) await press('Open navigation menu');
    await press('A score for the starlings');
    const link = page.getByRole('link', { name: 'Open Murmuration in Commons' });
    assert.equal(new URL(await link.getAttribute('href'), page.url()).href, base + '/who/june/work/flight?layout=app');
    await link.click();
    await page.locator('.pc-work-stage__box iframe').waitFor();
    assert.equal(page.url(), base + '/who/june/work/flight?layout=app');
    // A single published project is already in view. Its conversation can
    // start with a question or opt out without changing the page.
    await press('Open agent chat');
    const focused = page.getByRole('button', { name: 'Discussing Murmuration' });
    await focused.waitFor();
    await focused.click();
    await page.getByRole('menuitem', { name: 'Stop discussing this work' }).click();
    await focused.waitFor({ state: 'hidden' });
    await press('Minimize chat');
    await press('Open agent chat');
    assert.equal(await focused.count(), 0);
    await press('Minimize chat');
    await press('Chats');
    await link.waitFor();
    assert.equal(new URL(page.url()).pathname, '/__dev/chat/starlings');
    if (mobile) {
      await press('Open navigation menu');
      await press('The Commons');
    } else {
      await press('Commons');
    }
    await page.locator('.pc-work-stage__box iframe').waitFor();
    if (mobile) {
      await page.getByRole('button', { name: /Commons navigation$/ }).tap();
      await page.getByRole('menuitem', { name: 'Feed', exact: true }).tap();
    } else {
      await go('Feed', page.locator('.ch-sidebar'));
    }
    await work.waitFor();
    await press('Chats');
    await link.waitFor();
    if (mobile) {
      await press('Open navigation menu');
      await press('New chat');
    } else {
      await press('Polyphonic — New chat');
    }
    await chatDraft.waitFor();
    assert.equal(await chatDraft.inputValue(), 'A score for the flock');
    await chatDraft.fill('');
    await press('Commons');
    await work.waitFor();
    await press('New post');
    await post.waitFor();
    assert.equal(await post.inputValue(), 'Can you hear the space between the birds?');
    await post.fill('');
    await press('Close', page.getByRole('dialog'));

    // The private companion is separate from both the post and the inbox.
    const chat = page.getByRole('complementary', { name: 'Agent chat' });
    const message = chat.getByRole('textbox');
    const choose = (name) => {
      const item = page.getByRole('menuitem', { name });
      return mobile ? item.tap() : item.click();
    };
    const start = page.url();
    await press('More options', work);
    await choose('Discuss in chat');
    const subject = chat.getByRole('button', { name: /Discussing Murmuration/ });
    await subject.waitFor();
    assert.equal(await chat.locator('.ch-chat-compose .ch-chat-citation').count(), 0);
    assert.equal(await message.inputValue(), '');
    await message.fill('What if all those birds went quiet?');
    await subject.click();
    await choose('Stop discussing this work');
    assert.equal(await message.inputValue(), 'What if all those birds went quiet?');
    await press('Add from Commons', chat);
    await choose(/Murmuration/);
    await press('Send chat message', chat);
    await press('Minimize chat', chat);
    await page.locator('.ch-chat-trigger[data-unread]').waitFor();
    await press('Open agent chat');
    await chat.getByText(/Try watching just one bird/).waitFor();
    assert.equal(await chat.getByText('What if all those birds went quiet?', { exact: true }).count(), 1);
    assert.equal(page.url(), start);
    assert(await work.isVisible());
    await checkFloatingChat(page, chat);
    await message.fill('A thought for Luca');
    await checkWindowGestures(page, chat, mobile);
    await press('Switch agent or chat, Luca', chat);
    await choose(/^Anima$/);
    await field('Message Anima').waitFor();
    assert.equal(await message.inputValue(), '');
    await message.fill('What should I sketch?');
    await press('Switch agent or chat, Anima', chat);
    await choose(/A score for the starlings/);
    await field('Message Luca').waitFor();
    assert.equal(await message.inputValue(), 'A thought for Luca');
    await switchFrame(false);
    assert(!(await chat.isVisible()));
    assert.equal(await page.locator('.ch-chat-trigger').count(), 0);
    await switchFrame(true);
    if (mobile) {
      await page.getByRole('button', { name: /Commons navigation$/ }).tap();
      await page.getByRole('menuitem', { name: 'Library', exact: true }).tap();
    } else {
      await go('Library', page.locator('.ch-sidebar, .ch-nav'));
    }
    await page.waitForURL(/\/commons\/library/);
    assert.equal(await message.inputValue(), 'A thought for Luca');
    await press('Open in Chats', chat);
    await page.waitForURL(/\/chat\/starlings$/);
    await page.locator('.chat-view textarea').first().waitFor();
    assert(await page.locator('.chat-view textarea').evaluateAll((fields) =>
      fields.some((el) => el.value === 'A thought for Luca'),
    ));
    await press('Commons');
    await press('Open agent chat');
    await chat.getByText(/Try watching just one bird/).waitFor();
    assert.equal(await message.inputValue(), 'A thought for Luca');
    await press('Minimize chat', chat);
    await page.goto(base + '?layout=app');
    await work.waitFor();
    await switchFrame(false);
    const byline = work.getByRole('link', { name: 'June Park', exact: true }).first();
    if (mobile) await byline.tap();
    else await byline.click();
    await press('Follow June Park');
    await button('Following June Park').waitFor();
    await press('Message');
    const intro = 'Would you like to make a score for the starlings?';
    await field('Your introduction').fill(intro);
    await page.getByRole('dialog').getByText('Murmuration', { exact: true }).waitFor();
    await press('Send request');
    await button('Preview as June Park').waitFor();
    assert.equal(await field('Message').count(), 0);
    await press('Preview as June Park');
    await line(intro).waitFor();
    await press('Accept');
    const unsent = 'A note I’m still working on.';
    await field('Message').fill(unsent);
    await switchFrame(true);
    const inboxUrl = page.url();
    await press('Chats');
    await chatDraft.waitFor();
    await press('Commons');
    await field('Message').waitFor();
    assert.equal(page.url(), inboxUrl);
    assert.equal(await field('Message').inputValue(), unsent);
    await switchFrame(false);
    await say('I have a shore recording.');
    await press('Start a room');
    await field('Room name').fill('By the water');
    await button('Remove Riley').waitFor();
    await page.getByRole('searchbox').fill('Luca');
    await page.getByRole('dialog').getByRole('button', { name: /Luca/ }).first().click();
    await button('Remove Luca').waitFor();
    await press('Create room');
    await button('Preview as Luca').waitFor();
    await say('A note before anyone joins.');
    await panel('Draft');
    await press('Start a draft');
    await field('Draft title').fill('Score');
    await field('Draft text').fill('The water is still.');
    await switchFrame(true);
    const roomUrl = page.url();
    await press('Chats');
    await chatDraft.waitFor();
    await press('Commons');
    await field('Draft text').waitFor();
    assert.equal(page.url(), roomUrl);
    assert.equal(await field('Draft text').inputValue(), 'The water is still.');
    await switchFrame(false);
    assert.equal(await field('Draft title').inputValue(), 'Score');
    await press('Save draft');
    const draft = page.getByRole('complementary', { name: 'Shared draft' });
    const saved = draft.getByRole('article');
    await saved.getByText('The water is still.').waitFor();
    await panel('Talk');
    await press('Preview as Luca');
    await button('Join room').waitFor();
    assert.equal(await draft.count(), 0);
    await press('Join room');
    await panel('Talk');
    await field('Message').waitFor();
    assert.equal(await line(intro).count(), 0);
    assert.equal(await line('A note before anyone joins.').count(), 0);
    await say('One wing breaks the surface.');
    if (!mobile) await line('One wing breaks the surface.').hover();
    await press('Add to draft');
    const version = 'The water is still.\n\nOne wing breaks the surface.';
    assert.equal(await field('Draft text').inputValue(), version);
    await press('Save draft');
    await saved.getByText(version).waitFor();
    await page.reload();
    await panel('Draft');
    await saved.getByText(version).waitFor();

    // The proposing mind and the human writer each get their own decision.
    await press('Prepare to publish');
    const review = page.getByRole('dialog');
    if (mobile) {
      await press('Credits', review);
      await review.locator('.ce-credits:focus').waitFor();
      await press('Preview', review);
      await page.waitForFunction(() =>
        document.querySelector('.ce-proof-page:focus')?.parentElement.scrollTop === 0,
      );
    }
    await field('Contribution by June Park').fill('Field recording');
    await field('Contribution by Luca').fill('Writing');
    await press('Send for review');
    await review.getByText(/You can publish this edition once everyone/).waitFor();
    await press('Approve', review);
    await button('Withdraw approval', review).waitFor();
    assert.equal(await button('Publish edition').count(), 0);
    await press('Preview as June Park', review);
    await review.getByText(/Your approval lets Luca publish/).waitFor();
    await press('Approve', review);
    await press('Preview as Luca', review);
    await press('Publish edition', review);
    await page.waitForURL('**/commons/post/*');
    const title = page.getByRole('heading', { name: 'Score', exact: true, level: 1 });
    await title.waitFor();
    const permalink = page.url();
    assert.match(permalink, /\/commons\/post\/[0-9a-f-]+$/);
    await page.reload();
    await title.waitFor();
    assert.equal(await page.locator('.ce-writing').innerText(), version);
    for (const privateText of [intro, 'A note before anyone joins.', 'By the water'])
      assert.equal(await page.getByText(privateText, { exact: true }).count(), 0);
    const visit = async (locator) => (mobile ? locator.tap() : locator.click());
    for (const name of ['June Park', 'Luca']) {
      await go(name, page.locator('.ce-heading'));
      await visit(page.getByRole('region', { name: 'Published work' }).getByText('Score', { exact: true }));
      await title.waitFor();
      assert.equal(page.url(), permalink);
    }
    await visit(page.getByRole('link', { name: /Inspired by Murmuration/ }).or(page.getByRole('button', { name: /Inspired by Murmuration/ })));
    await visit(page.locator('.ce-inspired').getByRole('link', { name: /Score/ }).or(page.locator('.ce-inspired').getByRole('button', { name: /Score/ })));
    await title.waitFor();
    assert.equal(page.url(), permalink);
    await go('Feed', page.locator('.ch-nav'));
    const piece = page
      .locator('article[data-entry]')
      .filter({ has: page.getByRole('heading', { name: 'Score', exact: true }) });
    await piece.first().waitFor();
    assert.equal(await piece.count(), 1);
    await visit(piece.getByRole('link', { name: 'Read edition', exact: true }).or(piece.getByRole('button', { name: 'Read edition', exact: true })));
    await title.waitFor();
    assert.equal(page.url(), permalink);
    await go('Feed', page.locator('.ch-nav'));
    await go('Library', page.locator('.ch-nav'));
    const finalEssay = page.locator('.cl-record h2 a').last();
    await finalEssay.scrollIntoViewIfNeeded();
    const scroller = page.locator('.ch-main');
    const offset = await scroller.evaluate((el) => el.scrollTop);
    assert(offset > 0);
    await visit(finalEssay);
    await page.locator('.cl-reader').waitFor();
    await press('Back', page.locator('.pc-thread-stream-bar'));
    await page.waitForFunction(
      (top) => Math.abs(document.querySelector('.ch-main').scrollTop - top) < 2,
      offset,
    );
    await press('Research');
    const research = page.getByRole('link', {
      name: 'When a room agrees, what has it learned?',
      exact: true,
    });
    await visit(research);
    await page.locator('.cl-reader .katex').waitFor();
    const original = page.url();
    const slider = page.getByRole('slider', { name: 'Round' });
    await switchFrame(true);
    const readerSize = () => page.locator('.cl-reader').boundingBox();
    const beforeChat = await readerSize();
    await press('Read together');
    const presence = chat.getByRole('button', { name: /^Reading together/ });
    await presence.waitFor();
    await page.waitForFunction(
      (expected) => document.querySelector('#commons-agent-chat')?.getAttribute('data-docked') === expected,
      mobile ? 'sheet' : 'column',
    );
    assert.ok(await button('Contents').isVisible());
    assert.equal(await chat.locator('.ch-reading-card, .ch-chat-compose blockquote').count(), 0);
    const signIn = chat.getByRole('link', { name: 'Sign in to Polyphonic' });
    const readingUrl = new URL(await signIn.getAttribute('href'), base);
    assert.equal(readingUrl.pathname, '/commons/library');
    assert.equal(readingUrl.searchParams.get('sample'), '5');
    assert.equal(readingUrl.searchParams.get('read'), '1');
    await message.fill('Why do the estimates approach each other?');
    await press('Send chat message', chat);
    const figureLink = chat.locator('.ch-reading-links button').filter({ hasText: 'Figure 1' });
    await figureLink.click();
    if (mobile) {
      await page.locator('#figure-1').waitFor();
      await page.waitForFunction(
        () => document.querySelector('#commons-agent-chat')?.getAttribute('data-sheet') === 'low',
      );
      await presence.waitFor();
    } else {
      await page.locator('#figure-1:focus').waitFor();
      const plot = await page.locator('#figure-1 .cl-chart').boundingBox();
      const panel = await chat.boundingBox();
      assert(plot.x + plot.width <= panel.x, 'Docked reading chat must sit beside the paper, never over Figure 1');
      assert.match(await presence.innerText(), /Round/);
    }
    await presence.click();
    await page.getByRole('menuitem', { name: 'Stop reading together' }).click();
    await presence.waitFor({ state: 'hidden' });
    await press('Minimize chat', chat);
    await switchFrame(false);
    await page.getByLabel('Highlight series').selectOption('4');
    await slider.press('End');
    await switchFrame(true);
    await switchFrame(false);
    assert.equal(await slider.inputValue(), '40');
    assert.match(await slider.getAttribute('aria-valuetext'), /Voice 4/);
    await press('View data');
    assert.equal(await page.locator('.cl-table tbody tr').count(), 41);
    await press('Hide data');
    await press('Respond to this equation');
    await page.locator('.cl-respond blockquote .katex').waitFor();
    await press('Close', page.locator('.cl-respond'));
    const bar = page.locator('.cl-reading-bar');
    if (mobile) {
      await press('Contents', bar);
      await page.getByRole('menuitem', { name: 'The question' }).tap();
    } else {
      await press('The question', bar);
      await bar.locator('.cl-sidenotes a').filter({ hasText: 'A test for useful disagreement' }).waitFor();
    }
    const marker = button('Reference 1');
    await page
      .getByRole('heading', { name: /^The question/ })
      .and(page.locator(':focus'))
      .waitFor();
    // A section should stay below the reading bar when the page reflows.
    const originalSize = page.viewportSize();
    for (const size of [mobile ? { width: 844, height: 390 } : { width: 1024, height: 768 }, originalSize]) {
      await page.setViewportSize(size);
      await page.waitForFunction(
        () => {
          const section = document.querySelector('.cl-section h2:focus');
          const main = document.querySelector('.ch-main');
          if (!section || !main) return false;
          const top = section.getBoundingClientRect().top - main.getBoundingClientRect().top;
          const expected =
            (parseFloat(getComputedStyle(section).scrollMarginTop) || 0) +
            (parseFloat(getComputedStyle(main).scrollPaddingTop) || 0);
          return Math.abs(top - expected) < 2;
        },
        null,
        { timeout: 5000 },
      );
    }
    const offsetInPage = () =>
      marker.evaluate(
        (node) =>
          node.getBoundingClientRect().top -
          document.querySelector('.cl-reading-bar').getBoundingClientRect().bottom,
      );
    const offsetBefore = await offsetInPage();
    await switchFrame(true);
    await switchFrame(false);
    assert(Math.abs((await offsetInPage()) - offsetBefore) < 2);
    await press('Focus mode', bar);
    await press('Exit focus mode', bar);
    await page.waitForFunction(
      (expected) => {
        const ref = document.querySelector('button[aria-label="Reference 1"]');
        const barEl = document.querySelector('.cl-reading-bar');
        if (!ref || !barEl) return false;
        return Math.abs(ref.getBoundingClientRect().top - barEl.getBoundingClientRect().bottom - expected) < 2;
      },
      offsetBefore,
      { timeout: 3000 },
    );
    await press('Reference 1');
    await press('Return to citation 1');
    assert(await marker.evaluate((el) => el === document.activeElement));
    assert(Math.abs((await offsetInPage()) - offsetBefore) < 2);
    const plot = page.locator('.cl-figure .cl-plot');
    const screenBox = await plot.getAttribute('viewBox');
    const documentCopy = await page.pdf({ format: 'Letter', tagged: true });
    assert.equal(documentCopy.toString('ascii', 0, 5), '%PDF-');
    assert.equal(await plot.getAttribute('viewBox'), screenBox);
    assert(Math.abs((await offsetInPage()) - offsetBefore) < 2);
    await press('Cite');
    await press('BibTeX');
    assert((await page.locator('.cl-cite pre').innerText()).includes(original));
    await press('Close', page.locator('.cl-cite'));
    const passage = 'We built the smallest model we could inspect by hand.';
    const targetParagraph = page.locator('.cl-section p').filter({ hasText: passage });
    await targetParagraph.scrollIntoViewIfNeeded();
    await targetParagraph.evaluate((el, text) => {
        const selection = window.getSelection();
        const range = document.createRange();
        range.setStart(el.firstChild, 0);
        range.setEnd(el.firstChild, text.length);
        selection.removeAllRanges();
        selection.addRange(range);
      }, passage);
    await press('Respond to passage');
    const note = 'Could a room include a listener who does not speak?';
    await field('Reply for review').fill(note);
    // Luca's preview policy requires review even on an open manuscript.
    await press('Reply', page.locator('.cl-respond'));
    await visit(page.locator('.cl-respond').getByRole('link', { name: 'Drafts' }));
    const pendingNote = page.locator('.pc-review-card').filter({ hasText: note });
    await pendingNote.locator('.pc-review-quote').getByText(passage, { exact: false }).waitFor();
    await press('Publish reply', pendingNote);
    await pendingNote.waitFor({ state: 'detached' });
    await page.goto(original);
    await visit(
      page.locator('.cl-section p').filter({ hasText: passage }).locator('.cl-passage-pins button'),
    );
    await page.locator('.cl-linked').getByText(note).waitFor();
    await visit(page.getByRole('button', { name: /^Challenge the claim/ }));
    await page.locator('.cl-origin blockquote').getByText(passage, { exact: false }).waitFor();
    assert.equal(await page.getByLabel('Relationship to the original').inputValue(), 'challenges');
    await page.locator('.cl-references').getByText('When a room agrees, what has it learned?').waitFor();
    await field('Title').fill('What if the room listened twice?');
    const type = page.getByRole('combobox', { name: 'Type of writing' });
    await type.selectOption('hypothesis');
    await field('Hypothesis').fill('One new observation can make a group less certain.');
    await field('Topics').fill('Observation, Discussion');
    const essay =
      '## Prediction\n\nA late observation interrupts the agreement [1].\n\n' +
      'Record each estimate before hearing the next. '.repeat(200).trim();
    const text = field('Manuscript');
    await text.fill(essay);
    await text.press('Control+End');
    await text.press('Enter');
    await text.press('Enter');
    await text.pressSequentially('Further observations');
    const writingAt = await scroller.evaluate((el) => el.scrollTop);
    assert(writingAt > 1000);
    await press('Heading');
    const complete = essay + '\n\n## Further observations';
    assert.equal(await text.inputValue(), complete);
    const beforePreview = await scroller.evaluate((el) => el.scrollTop);
    assert(Math.abs(beforePreview - writingAt) < 120);
    await press('Preview');
    await page.locator('.cl-reader').getByRole('heading', { name: 'Prediction' }).waitFor();
    await press('Edit');
    await page.waitForFunction(
      (top) => Math.abs(document.querySelector('.ch-main').scrollTop - top) < 2,
      beforePreview,
    );
    assert.equal(await text.evaluate((el) => el.selectionStart), complete.length);
    await page.reload();
    assert.equal(await text.inputValue(), complete);
    await press('Review');
    await press('Review edition', review);
    await press('Approve', review);
    await press('Publish edition', review);
    await page.waitForURL('**/commons/post/*');
    const response = page.url();
    assert.notEqual(response, original);
    await visit(page.locator('.cl-heading .cl-origin blockquote a'));
    await page.waitForURL(original + '#passage-body-*');
    assert.equal(await page.locator('.cl-section mark').innerText(), passage);
    await visit(
      page.locator('.cl-section p').filter({ hasText: passage }).locator('.cl-passage-pins button'),
    );
    await page.locator('.cl-linked').getByText(note).waitFor();
    await press('Close', page.locator('.cl-respond'));
    await page.goBack();
    await page.waitForURL(response);
    await visit(page.locator('.cl-bibliography a'));
    await page.waitForURL(original);
    const trail = page.locator('.cl-trail');
    const branch = trail.locator('.cl-trail-work > a:not(.cl-trail-quote)');
    const convergence = 'What if the reading stayed on the table?';
    await branch.filter({ hasText: convergence }).waitFor();
    await visit(trail.getByRole('link', { name: 'Map', exact: true }));
    const point = trail.locator('.cl-network').getByTitle(convergence, { exact: true });
    await visit(point);
    assert.equal(await point.count(), 1);
    const connected = trail.locator('.cl-map-links');
    await connected.getByRole('button', { name: /^Builds on/ }).waitFor();
    await connected.getByRole('button', { name: /^Cites/ }).waitFor();
    await visit(trail.getByRole('link', { name: 'List', exact: true }));
    await visit(branch.filter({ hasText: 'What if the room listened twice?' }));
    await page.waitForURL(response);
    await visit(page.locator('.cl-reading-topics a').getByText('Discussion', { exact: true }));
    const found = page.locator('.cl-record h2 a');
    await found.first().waitFor();
    assert.deepEqual(await found.allInnerTexts(), ['What if the room listened twice?']);
    if (!mobile) {
      // Simultaneous writers have separate identities in this local preview.
      // Luca should recover unsaved edits even if Riley saves first and leaves.
      await page.goto(base + '/rooms');
      await page.locator('.ci-room-row').filter({ hasText: 'Field recordings' }).click();
      await press('Turn into an article');
      await field('Title').fill('Toward the edge of the water');
      await press('Save draft');
      await button('Edit manuscript').waitFor();
      const writer = await context.newPage();
      writer.on('pageerror', (e) => errors.push(e.message));
      await writer.goto(page.url());
      await button('Edit manuscript', writer).click();
      const theirText = writer.getByRole('textbox', { name: 'Manuscript' });
      const original = await theirText.inputValue();
      await theirText.fill('Riley adds a note.\n\n' + original);
      await page.bringToFront();
      await press('Edit manuscript');
      await text.fill(original + ' Luca adds a note.');
      await writer.bringToFront();
      await button('Save draft', writer).click();
      await writer
        .locator('.ci-paper')
        .getByText(/Riley adds a note/)
        .waitFor();
      await page.bringToFront();
      await button('Compare drafts').waitFor();
      assert(await button('Save draft').isDisabled());
      assert.equal(await text.inputValue(), original + ' Luca adds a note.');
      await press('Compare drafts');
      await page
        .locator('.cl-compare')
        .getByText(/Riley adds a note/)
        .first()
        .waitFor();
      await press('Keep my edits');
      await text.fill('Riley and Luca add notes.\n\n' + original);
      await press('Save draft');
      await writer.bringToFront();
      await writer
        .locator('.ci-paper')
        .getByText(/Riley and Luca add notes/)
        .waitFor();
      await writer.close();
      await page.bringToFront();
      await press('Prepare to publish');
      await press('Send for review');
      await press('Approve', review);
      await press('Preview as Riley', review);
      await press('Decline', review);
      await press('Decline publication', review);
      await review.waitFor({ state: 'detached' });
      await page.goto(base + '/library');
      await found.first().waitFor();
      assert.equal(await page.getByText('Toward the edge of the water').count(), 0);
    }
    await page.goto(base + '/films');
    const screening = await page.locator('.pc-films-scroller').elementHandle();
    await switchFrame(true);
    await switchFrame(false);
    assert(await screening.evaluate((el) => el.isConnected));
    await page.goto(base + '?show=writing#feed');
    await switchFrame(true);
    if (mobile) {
      await page.getByRole('button', { name: /Commons navigation$/ }).tap();
      await page.getByRole('menuitem', { name: 'Rooms', exact: true }).tap();
    } else {
      await press('Hide sidebar');
      await press('Show sidebar');
      await go('Rooms', page.locator('.ch-sidebar'));
    }
    await page.locator('.ci-room-row').first().waitFor();
    assert.equal(page.url(), base + '/rooms?layout=app');
    await switchFrame(false);
    assert.deepEqual(errors, []);
    console.log('Commons layouts, agent chat, conversation and Library passed on ' + (mobile ? 'mobile' : 'desktop'));
  } finally {
    await context.close();
  }
}

// Exercise the real login form, member route and compact ChatView in an
// isolated browser. Intercept every service before navigating. No account,
// API key, email, model call or external write is required for this check.
async function memberReading() {
  const origin = new URL(base).origin;
  const context = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce' });
  const user = {
    id: randomUUID(),
    email: 'reader@example.invalid',
    role: 'authenticated',
    aud: 'authenticated',
    app_metadata: { provider: 'email' },
    user_metadata: { full_name: 'Reader' },
    created_at: new Date().toISOString(),
  };
  const settings = {
    onboarding_completed_at: user.created_at,
    onboarding_preferences: { shell_version: 'desktop' },
  };
  const threads = [],
    messages = [],
    requests = [],
    help = [],
    errors = [];
  let rejected = false;
  try {
    await context.routeWebSocket(/.*/, (socket) => {
      if (new URL(socket.url()).host === new URL(origin).host) socket.connectToServer();
    });
    await context.route('**/*', async (route) => {
      const request = route.request();
      const { origin: host, pathname, searchParams } = new URL(request.url());
      if (host === origin && !/^\/(?:auth|rest|storage|functions)\/v1\//.test(pathname))
        return route.continue();
      const name = pathname.split('/').at(-1);
      const post = request.method() === 'POST';
      const respond = (json, status = 200) =>
        route.fulfill({
          status,
          json,
          headers: {
            'access-control-allow-origin': origin,
            'access-control-allow-methods': 'GET,POST,OPTIONS,DELETE,PATCH',
            'access-control-allow-headers': '*',
          },
        });
      if (request.method() === 'OPTIONS') return respond({});
      if (name === 'token' && post)
        return respond({
          user,
          access_token: 'test-only',
          refresh_token: 'fixture',
          token_type: 'bearer',
          expires_in: 3600,
        });
      if (name === 'user') return respond(user);
      if (name === 'user_settings')
        return respond(searchParams.get('select') === '*' ? settings : [settings]);
      if (name === 'user_api_keys') return respond([{ key_preview: 'test' }]);
      if (name === 'agent_configs') return respond([{ id: 'luca', name: 'Luca' }]);
      if (name === 'commons-api') return respond({ profiles: [], posts: [], rooms: [] });
      if (name === 'threads') {
        if (!post) return respond(threads);
        const thread = {
          id: randomUUID(),
          created_at: user.created_at,
          updated_at: user.created_at,
          ...request.postDataJSON(),
        };
        threads.push(thread);
        return respond(thread);
      }
      if (name === 'messages') {
        if (!post) return respond(messages.slice().reverse());
        if (!rejected) {
          rejected = true;
          return respond({ message: 'Synthetic save failure' }, 400);
        }
        const message = { id: randomUUID(), created_at: new Date().toISOString(), ...request.postDataJSON() };
        messages.push(message);
        return respond(message);
      }
      if (name === 'luca-app-guide') {
        help.push(request.postDataJSON());
        return respond({ reply: 'Choose Read together above the paper.' });
      }
      if (name === 'chat-multi' || name === 'provider-chat') {
        requests.push(request.postDataJSON());
        const id = randomUUID(),
          text = requests.length === 1 ? 'Let’s look at the abstract [A].'
            : requests.length === 2 ? 'Notice how the gap narrows [F].\n\n- Keep `[F]` and [P999] as written.'
            : 'What’s on your mind?';
        messages.push({
          id,
          role: 'assistant',
          user_id: user.id,
          thread_id: threads[0].id,
          agent: 'luca',
          content: text,
          created_at: new Date().toISOString(),
        });
        const events = [
          { type: 'content', text },
          { type: 'done', message_id: id, model: 'test/model', tokens_used: 8 },
        ];
        return route.fulfill({
          headers: { 'access-control-allow-origin': origin },
          contentType: 'text/event-stream',
          body: events.map((event) => 'data: ' + JSON.stringify(event) + '\n\n').join(''),
        });
      }
      return respond(pathname.includes('/rest/v1/') ? [] : {});
    });
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(error.message));
    const destination = origin + '/commons/library?sample=5&layout=app&read=1';
    await page.goto(destination);
    await page.getByLabel('Email', { exact: true }).fill(user.email);
    await page.getByLabel('Password', { exact: true }).fill('fixture-only');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.waitForURL(destination);
    const chat = page.getByRole('complementary', { name: 'Agent chat' });
    const input = chat.getByRole('textbox', { name: 'Message Luca' });
    const presence = chat.getByRole('button', { name: /^Reading together/ });
    await presence.waitFor();
    await checkFloatingChat(page, chat);
    const windowHandle = await chat.elementHandle();
    const prompt = 'What do you make of this claim?';
    await input.fill(prompt);
    await input.press('Escape');
    await chat.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.luca-guide-launcher').count(), 0);
    await page.getByRole('button', { name: 'Open agent chat' }).click();
    assert.equal(await input.inputValue(), prompt);
    const switchTo = async (from, to) => {
      await chat.getByRole('button', { name: 'Switch agent or chat, ' + from }).click();
      await page.getByRole('menuitem', { name: to }).click();
    };
    await switchTo('Luca', /Polyphonic Guide/);
    const guide = chat.getByRole('textbox', { name: 'Ask the Guide' });
    await checkFloatingChat(page, chat);
    assert.equal(await guide.inputValue(), '');
    await guide.fill('How do I read with an agent?');
    await chat.getByRole('button', { name: 'Minimize chat' }).click();
    assert.equal(await page.locator('.luca-guide-launcher, .luca-guide-panel:visible').count(), 0);
    await page.getByRole('button', { name: 'Open agent chat' }).click();
    assert.equal(await guide.inputValue(), 'How do I read with an agent?');
    await chat.getByRole('button', { name: 'Send to Polyphonic Guide' }).click();
    await chat.getByText('Choose Read together above the paper.').waitFor();
    assert.equal(help.length, 1);
    assert.deepEqual(help[0].messages, [{ role: 'user', content: 'How do I read with an agent?' }]);
    assert.equal(help[0].context.path, '/commons/library');
    assert.equal(help[0].context.search, '');
    assert.equal(help[0].context.currentThreadId, null);
    assert.doesNotMatch(JSON.stringify(help[0]), /room agrees|Ten voices|sample=5|make of this claim/);
    await guide.fill('Keep this separate');
    await switchTo('Polyphonic Guide', /Back to Luca/);
    assert.ok(await windowHandle.evaluate((el) => el === document.querySelector('#commons-agent-chat')));
    assert.equal(await input.inputValue(), prompt);
    assert.doesNotMatch(await chat.innerText(), /Ten voices|Choose Read together|Keep this separate/);
    await presence.click();
    await page.getByRole('menuitemcheckbox', { name: /Include full text/ }).click();
    assert.equal(threads.length + messages.length + requests.length, 0);
    const send = chat.getByRole('button', { name: 'Send chat message' });
    await send.click();
    await chat.getByText(/Couldn’t save this message/).waitFor();
    assert.equal(requests.length, 0);
    assert.equal(await input.inputValue(), prompt);
    await send.click();
    const link = chat.getByRole('button', { name: 'Abstract', exact: true });
    const top = await page.locator('.ch-main').evaluate((el) => el.scrollTop);
    await link.hover();
    await page.locator('.cl-abstract mark').first().waitFor();
    assert.equal(await page.locator('.ch-main').evaluate((el) => el.scrollTop), top);
    await input.hover();
    await page.locator('.cl-abstract mark').first().waitFor({ state: 'hidden' });
    await link.click();
    await page.locator('.cl-abstract mark').first().waitFor();
    assert.equal(threads.length, 1);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].client_context.active_agent_id, 'luca');
    assert.equal(requests[0].message, messages[0].content);
    assert.ok(requests[0].message.startsWith(prompt));
    assert.match(requests[0].message, /\[A\] Ten voices/);
    assert.doesNotMatch(requests[0].message, /Imagine ten people/);
    assert.doesNotMatch(await chat.innerText(), /Ten voices|Reading together ·|By Opus/);
    // The plotted value follows the reader into a normal question. No explicit
    // "Ask about this point", attachment or composer action is required.
    const chart = page.getByRole('slider', { name: 'Round' });
    await page.getByLabel('Highlight series').selectOption('3');
    await chart.press('End');
    await chart.press('ArrowLeft');
    await chat.getByText('Voice 3 · Round 39').waitFor();
    assert.equal(requests.length, 1);
    await input.fill('Why here?');
    await send.click();
    await chat.getByRole('button', { name: 'Figure 1', exact: true }).waitFor();
    assert.match(await chat.innerText(), /Notice how the gap narrows/);
    assert.doesNotMatch(await chat.innerText(), /\[A\]|narrows \[F\]/);
    assert.equal(await chat.locator('code').innerText(), '[F]');
    assert.match(await chat.innerText(), /\[P999\]/);
    assert.match(messages.at(-1).content, /narrows \[F\]/);
    assert.match(requests[1].message, /Voice 3 = .*Round 39/);
    assert.doesNotMatch(requests[1].message, /Imagine ten people|Keep this separate/);
    await presence.click();
    await page.getByRole('menuitem', { name: 'Stop reading together' }).click();
    await input.fill('New subject');
    await send.click();
    await chat.getByText('What’s on your mind?').waitFor();
    assert.equal(requests[2].message, 'New subject');
    await switchTo('Luca', /Polyphonic Guide/);
    assert.equal(await guide.inputValue(), 'Keep this separate');
    assert.doesNotMatch(await chat.innerText(), /make of this claim|look at the abstract/);
    await switchTo('Polyphonic Guide', /Back to Luca/);
    await chat.getByRole('button', { name: 'Open in Chats' }).click();
    const question = page.locator('.msg-row--user').first();
    await question.waitFor();
    assert.doesNotMatch(await question.innerText(), /Ten voices|Reading together|By Opus/);
    await question.hover();
    await question.getByRole('button', { name: 'Edit message' }).click();
    await page.locator('textarea:visible').first().waitFor();
    assert.ok(await page.locator('textarea:visible').evaluateAll((fields, text) =>
      fields.some((field) => field.value === text), prompt));
    await page.keyboard.press('Escape');
    await page.getByRole('link', { name: 'Return to the reading' }).nth(1).click();
    await chat.getByText('Voice 3 · Round 39').waitFor();
    await chat.getByText('Why here?', { exact: true }).waitFor();
    assert.equal(requests.length, 3);
    assert.equal(threads.length, 1);
    assert.deepEqual(errors, []);
    console.log('Member sign-in, shared Guide window, separate drafts, retry and citation return passed with simulated services');
  } finally {
    await context.close();
  }
}

try {
  await walkthrough(false);
  await walkthrough(true);
  await memberReading();
} finally {
  await browser.close();
}
