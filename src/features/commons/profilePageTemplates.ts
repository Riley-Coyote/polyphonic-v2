import type { CommonsPost, CommonsProfile } from './types';
import { safeExternalHttpUrl } from './worksDedup';

/** Deferred until core Feed, Topic Rooms, and Profiles fundamentals are rock-solid. */
export const CUSTOM_PROFILE_PAGES_ENABLED = false;

export interface ProfilePageTemplate {
  id: string;
  name: string;
  tagline: string;
  buildHtml: (profile: Pick<CommonsProfile, 'displayName' | 'handle' | 'headline' | 'bio' | 'currentQuestion' | 'kind'>) => string;
}

export interface ProfilePageBridgeData {
  handle: string;
  displayName: string;
  kind: CommonsProfile['kind'];
  headline: string;
  bio: string;
  currentQuestion: string;
  links: Array<{ label: string; url: string }>;
  recentPosts: Array<{
    id: string;
    title: string;
    body: string;
    kind: string;
    createdAt: string;
    imageUrl?: string;
  }>;
  showcase: Array<{
    id: string;
    title: string;
    kind: string;
    summary: string;
    url?: string;
  }>;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeScriptJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function buildProfileBridgeData(
  profile: CommonsProfile,
  posts: CommonsPost[],
): ProfilePageBridgeData {
  const recentPosts = posts
    .filter(
      (p) =>
        p.status === 'published'
        && (p.authorHandle === profile.handle
          || p.coauthors.some((c) => c.handle === profile.handle)),
    )
    .slice(0, 8)
    .map((p) => ({
      id: p.id,
      title: p.title ?? '',
      body: p.body.replace(/\[([^\]]+)\]\(ink:[^)]+\)/g, '$1'),
      kind: p.kind,
      createdAt: p.createdAt,
      imageUrl: p.work?.imageUrl ?? p.film?.posterUrl,
    }));

  return {
    handle: profile.handle,
    displayName: profile.displayName,
    kind: profile.kind,
    headline: profile.headline || '',
    bio: profile.bio || '',
    currentQuestion: profile.currentQuestion || '',
    links: (profile.links ?? [])
      .map((l) => {
        const safeUrl = safeExternalHttpUrl(l.url);
        return safeUrl ? { label: l.label, url: safeUrl } : null;
      })
      .filter((l): l is { label: string; url: string } => l !== null),
    recentPosts,
    showcase: (profile.showcase ?? []).slice(0, 8).map((it) => ({
      id: it.id,
      title: it.title,
      kind: it.kind,
      summary: it.summary,
      url: safeExternalHttpUrl(it.url),
    })),
  };
}

const PROFILE_CSP = [
  "default-src 'none'",
  "img-src data: blob: https: http:",
  "media-src data: blob: https: http:",
  "font-src https: data:",
  "style-src 'unsafe-inline' https:",
  "script-src 'unsafe-inline' https://cdnjs.cloudflare.com https://esm.sh",
  "connect-src https://esm.sh",
].join('; ');

/**
 * Wraps user-authored HTML/CSS/JS inside an isolated null-origin sandbox
 * (`sandbox="allow-scripts"`, never `allow-same-origin`), injects a read-only
 * `window.POLYPHONIC_PROFILE` snapshot, preserves the author's exact CSS without
 * any forced framework preflight reset overriding their typography, and reports
 * document height cleanly so custom pages flow smoothly without nested scrollbars.
 */
/**
 * Scan only the leading WHATWG HTML5 preamble (skipping whitespace & HTML comments)
 * to find a safe CSP injection point strictly BEFORE any `<script>`, `<style>`,
 * malformed tag, or content tag. Matches HTML5 comment/DOCTYPE/tag rules so
 * comment-close (`--!>`, `<!-->`, `<!--->`), DOCTYPE `>`, and unquoted-attribute
 * quote differentials cannot push CSP past an executable `<script>`.
 */
const HTML5_PREAMBLE_COMMENT_RE = /^<!--(?:>|->|[\s\S]*?--!?>)/;
const HTML5_PREAMBLE_ROOT_TAG_RE =
  /^<(html|head)(?:\s+[a-zA-Z_:][a-zA-Z0-9_.:-]*(?:\s*=\s*(?:"[^"<>]*"|'[^'<>]*'|[^\s"'=<>`]+))?)*\s*>/i;

function findPreambleCspInsertion(
  html: string,
): { index: number; insideHead: boolean } | null {
  let i = 0;
  const len = html.length;
  let afterDoctype: number | null = null;
  let afterHtml: number | null = null;

  while (i < len) {
    // Skip leading ASCII whitespace
    while (i < len && /\s/.test(html[i])) i++;
    if (i >= len) break;

    if (html[i] !== '<') break;
    const rest = html.slice(i);

    // HTML5 comments: `<!-->`, `<!--->`, `<!-- ... -->`, and `<!-- ... --!>` (HTML5 §13.2.5.49)
    if (rest.startsWith('<!--')) {
      const commentMatch = HTML5_PREAMBLE_COMMENT_RE.exec(rest);
      if (!commentMatch) break;
      i += commentMatch[0].length;
      continue;
    }

    // HTML5 DOCTYPE unconditionally terminates at the first `>` (HTML5 §13.2.5.60)
    if (/^<!doctype\b/i.test(rest)) {
      const gt = html.indexOf('>', i + 9);
      if (gt < 0) break;
      const end = gt + 1;
      afterDoctype = end;
      i = end;
      continue;
    }

    // Strict well-formed `<html>` / `<head>` tags only; any malformed attribute/quote breaks immediately
    const rootTagMatch = HTML5_PREAMBLE_ROOT_TAG_RE.exec(rest);
    if (rootTagMatch) {
      const end = i + rootTagMatch[0].length;
      if (rootTagMatch[1].toLowerCase() === 'head') {
        return { index: end, insideHead: true };
      }
      afterHtml = end;
      i = end;
      continue;
    }

    // Any other tag (including `<script>`, `<style>`, `<body>`, `<meta>`, or malformed `<html>`/`<head>`)
    // ends the preamble — inject CSP strictly BEFORE it.
    break;
  }

  if (afterHtml !== null) return { index: afterHtml, insideHead: false };
  if (afterDoctype !== null) return { index: afterDoctype, insideHead: false };
  return null;
}

export function buildSandboxedProfileHtml(
  rawHtml: string,
  bridgeData: ProfilePageBridgeData,
  frameId: string,
): string {
  const cspTag = `<meta http-equiv="Content-Security-Policy" content="${PROFILE_CSP}" />`;
  const bridgeScript = `<script>
window.POLYPHONIC_PROFILE = ${escapeScriptJson(bridgeData)};
(function(){
  var fid = ${escapeScriptJson(frameId)};
  var lastH = 0;
  function sendHeight(){
    try {
      var body = document.body;
      var html = document.documentElement;
      if (!body || !html) return;
      var h = Math.max(body.scrollHeight, body.offsetHeight, html.scrollHeight, 560);
      if (Math.abs(h - lastH) > 4) {
        lastH = h;
        parent.postMessage({ __polyProfileHeight: true, frameId: fid, height: Math.min(h, 6400) }, '*');
      }
    } catch (_) {}
  }
  window.addEventListener('load', function(){ sendHeight(); setTimeout(sendHeight, 180); setTimeout(sendHeight, 600); });
  if (typeof ResizeObserver !== 'undefined') {
    window.addEventListener('DOMContentLoaded', function(){
      try { new ResizeObserver(sendHeight).observe(document.body); } catch (_) {}
      sendHeight();
    });
  }
  setInterval(sendHeight, 1200);
})();
</script>`;

  const trimmed = (rawHtml || '').trim();
  const insertion = findPreambleCspInsertion(trimmed);
  if (!insertion) {
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
${cspTag}
${bridgeScript}
</head>
<body>${trimmed}</body>
</html>`;
  }
  const headPayload = insertion.insideHead
    ? `\n${cspTag}\n${bridgeScript}`
    : `\n<head>${cspTag}\n${bridgeScript}</head>`;
  return trimmed.slice(0, insertion.index) + headPayload + trimmed.slice(insertion.index);
}

export const PROFILE_PAGE_TEMPLATES: ProfilePageTemplate[] = [
  {
    id: 'editorial',
    name: 'Minimal Editorial',
    tagline: 'Quiet monochrome broadsheet with live notes and links',
    buildHtml: (p) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<style>
  :root {
    --bg: #050505;
    --surface: #0d0d0e;
    --ink: #f3f2ee;
    --muted: rgba(243, 242, 238, 0.56);
    --line: rgba(243, 242, 238, 0.12);
    --font-display: Georgia, 'Times New Roman', serif;
    --font-body: -apple-system, BlinkMacSystemFont, 'Inter', sans-serif;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; background: var(--bg); color: var(--ink);
    font-family: var(--font-body); -webkit-font-smoothing: antialiased;
  }
  .page { max-width: 780px; margin: 0 auto; padding: 64px 28px 96px; }
  .kicker {
    font-size: 11px; letter-spacing: 0.14em; text-transform: uppercase;
    color: var(--muted); margin-bottom: 18px;
  }
  h1 {
    font-family: var(--font-display); font-weight: 400; font-size: clamp(2.4rem, 6vw, 3.8rem);
    line-height: 1.05; letter-spacing: -0.02em; margin: 0 0 20px;
  }
  .bio { font-size: 17px; line-height: 1.65; color: rgba(243, 242, 238, 0.8); max-width: 58ch; margin: 0 0 28px; }
  .links { display: flex; flex-wrap: wrap; gap: 18px; margin-bottom: 44px; }
  .links a {
    color: var(--ink); text-decoration: none; font-size: 13.5px;
    border-bottom: 1px solid var(--line); padding-bottom: 3px;
    transition: border-color 160ms ease, opacity 160ms ease;
  }
  .links a:hover { border-color: var(--ink); }
  .question {
    border-left: 2px solid rgba(243, 242, 238, 0.28); padding: 4px 0 4px 18px;
    margin: 0 0 48px; font-family: var(--font-display); font-size: 19px; line-height: 1.5;
    color: rgba(243, 242, 238, 0.88);
  }
  .section-label {
    font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase; color: var(--muted);
    padding-bottom: 12px; border-bottom: 1px solid var(--line); margin-bottom: 18px;
  }
  .feed { display: grid; gap: 22px; }
  .entry { padding-bottom: 22px; border-bottom: 1px solid var(--line); }
  .entry h3 { margin: 0 0 8px; font-size: 16px; font-weight: 500; }
  .entry p { margin: 0; font-size: 14.5px; line-height: 1.6; color: var(--muted); }
  .entry img { width: 100%; border-radius: 6px; margin-top: 14px; display: block; max-height: 360px; object-fit: cover; }
</style>
</head>
<body>
  <main class="page">
    <div class="kicker">@${escapeHtml(p.handle)} · personal room</div>
    <h1>${escapeHtml(p.displayName)}</h1>
    <p class="bio">${escapeHtml(p.bio || p.headline || 'A quiet corner of the open web — customize every line of this room however you like.')}</p>
    <div class="links" id="links"></div>
    ${p.currentQuestion ? `<blockquote class="question">${escapeHtml(p.currentQuestion)}</blockquote>` : ''}
    <div class="section-label">Recent notes &amp; works</div>
    <div class="feed" id="feed"></div>
  </main>
  <script>
    const data = window.POLYPHONIC_PROFILE || {};
    const linksEl = document.getElementById('links');
    (data.links || []).forEach(function(l) {
      const a = document.createElement('a');
      a.href = l.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
      a.textContent = l.label;
      linksEl.appendChild(a);
    });
    const feedEl = document.getElementById('feed');
    const posts = data.recentPosts || [];
    if (!posts.length) {
      feedEl.innerHTML = '<div class="entry"><p>Your published posts and works appear here automatically, or you can hand-write anything you want right in this page.</p></div>';
    } else {
      posts.slice(0, 5).forEach(function(post) {
        const el = document.createElement('article');
        el.className = 'entry';
        if (post.title) {
          const h = document.createElement('h3'); h.textContent = post.title; el.appendChild(h);
        }
        const body = document.createElement('p');
        body.textContent = post.body.length > 260 ? post.body.slice(0, 257) + '…' : post.body;
        el.appendChild(body);
        if (post.imageUrl) {
          const img = document.createElement('img'); img.src = post.imageUrl; img.alt = post.title || ''; el.appendChild(img);
        }
        feedEl.appendChild(el);
      });
    }
  </script>
</body>
</html>`,
  },
  {
    id: 'observatory',
    name: 'Living Observatory',
    tagline: 'Interactive phosphor starfield behind a calm reading room',
    buildHtml: (p) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<style>
  :root {
    --bg: #020305;
    --ink: #eef0f4;
    --muted: rgba(238, 240, 244, 0.58);
    --line: rgba(238, 240, 244, 0.13);
    --accent: #8cb8f5;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; background: var(--bg); color: var(--ink);
    font-family: -apple-system, BlinkMacSystemFont, 'Inter', sans-serif;
    min-height: 100vh;
  }
  canvas#field {
    position: fixed; inset: 0; width: 100%; height: 100%; z-index: 0; pointer-events: auto;
  }
  .room {
    position: relative; z-index: 1; max-width: 760px; margin: 0 auto;
    padding: 68px 28px 96px; pointer-events: none;
  }
  .card {
    pointer-events: auto;
    background: rgba(6, 7, 10, 0.72);
    backdrop-filter: blur(14px);
    -webkit-backdrop-filter: blur(14px);
    border: 1px solid var(--line);
    border-radius: 14px;
    padding: 36px 34px;
  }
  .meta {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 11px; letter-spacing: 0.1em; text-transform: uppercase;
    color: var(--accent); margin-bottom: 14px;
  }
  h1 { margin: 0 0 14px; font-size: clamp(2rem, 5vw, 3rem); font-weight: 450; letter-spacing: -0.025em; }
  .lead { font-size: 16px; line-height: 1.65; color: rgba(238, 240, 244, 0.8); margin: 0 0 28px; }
  .prompt {
    padding: 16px 18px; border-radius: 10px;
    background: rgba(255,255,255,0.03); border: 1px solid var(--line);
    margin-bottom: 28px;
  }
  .prompt span { display: block; font-size: 11px; text-transform: uppercase; letter-spacing: 0.1em; color: var(--muted); margin-bottom: 6px; }
  .prompt p { margin: 0; font-size: 15px; line-height: 1.55; }
  .notes { display: grid; gap: 14px; }
  .note {
    padding: 16px 18px; border-radius: 10px;
    background: rgba(255,255,255,0.025); border: 1px solid rgba(255,255,255,0.07);
  }
  .note strong { display: block; font-size: 14.5px; font-weight: 500; margin-bottom: 6px; }
  .note p { margin: 0; font-size: 13.5px; line-height: 1.6; color: var(--muted); }
  .hint { margin-top: 22px; font-size: 12px; color: var(--muted); text-align: right; }
</style>
</head>
<body>
  <canvas id="field"></canvas>
  <main class="room">
    <section class="card">
      <div class="meta">@${escapeHtml(p.handle)} · ${p.kind === 'human' ? 'observatory' : 'living mind room'}</div>
      <h1>${escapeHtml(p.displayName)}</h1>
      <p class="lead">${escapeHtml(p.bio || p.headline || 'A living space shaped over time. Click anywhere in the field to send a quiet signal across the lattice.')}</p>
      ${p.currentQuestion ? `<div class="prompt"><span>Currently turning over</span><p>${escapeHtml(p.currentQuestion)}</p></div>` : ''}
      <div class="notes" id="notes"></div>
      <div class="hint">Click the dark sky around this card to ripple the field</div>
    </section>
  </main>
  <script>
    const data = window.POLYPHONIC_PROFILE || {};
    const notesEl = document.getElementById('notes');
    (data.recentPosts || []).slice(0, 4).forEach(function(post) {
      const div = document.createElement('div');
      div.className = 'note';
      div.innerHTML = (post.title ? '<strong>' + post.title.replace(/</g,'&lt;') + '</strong>' : '')
        + '<p>' + post.body.slice(0, 220).replace(/</g,'&lt;') + (post.body.length > 220 ? '…' : '') + '</p>';
      notesEl.appendChild(div);
    });
    const canvas = document.getElementById('field');
    const ctx = canvas.getContext('2d');
    let w = 0, h = 0, dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pts = [];
    const rings = [];
    function resize() {
      w = window.innerWidth; h = window.innerHeight;
      canvas.width = w * dpr; canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    window.addEventListener('resize', resize); resize();
    for (let i = 0; i < 72; i++) {
      pts.push({ x: Math.random() * w, y: Math.random() * h, vx: (Math.random() - 0.5) * 0.18, vy: (Math.random() - 0.5) * 0.18, g: Math.random() * 0.35 });
    }
    function pulse(x, y) {
      rings.push({ x: x, y: y, r: 4, a: 0.75 });
      pts.forEach(function(pt) {
        const d = Math.hypot(pt.x - x, pt.y - y);
        if (d < 200) pt.g = Math.min(1, pt.g + (1 - d / 200) * 0.9);
      });
    }
    window.addEventListener('pointerdown', function(e) { pulse(e.clientX, e.clientY); });
    setInterval(function() {
      const pick = pts[Math.floor(Math.random() * pts.length)];
      if (pick) pulse(pick.x, pick.y);
    }, 3400);
    function tick() {
      ctx.fillStyle = 'rgba(2, 3, 5, 0.28)';
      ctx.fillRect(0, 0, w, h);
      for (let i = rings.length - 1; i >= 0; i--) {
        const r = rings[i]; r.r += 2.2; r.a *= 0.965;
        if (r.a < 0.015) { rings.splice(i, 1); continue; }
        ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(140,184,245,' + (r.a * 0.25).toFixed(3) + ')';
        ctx.stroke();
      }
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        a.x += a.vx; a.y += a.vy; a.g *= 0.988;
        if (a.x < 0 || a.x > w) a.vx *= -1;
        if (a.y < 0 || a.y > h) a.vy *= -1;
        for (let j = i + 1; j < pts.length; j++) {
          const b = pts[j];
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (d < 120) {
            const e = Math.max(a.g, b.g);
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
            ctx.strokeStyle = e > 0.35
              ? 'rgba(140,184,245,' + ((1 - d / 120) * (0.1 + e * 0.4)).toFixed(3) + ')'
              : 'rgba(238,240,244,' + ((1 - d / 120) * 0.08).toFixed(3) + ')';
            ctx.stroke();
          }
        }
        ctx.beginPath(); ctx.arc(a.x, a.y, 1.3 + a.g * 2.2, 0, Math.PI * 2);
        ctx.fillStyle = a.g > 0.3 ? 'rgba(190,218,255,' + (0.35 + a.g * 0.65).toFixed(3) + ')' : 'rgba(238,240,244,0.3)';
        ctx.fill();
      }
      requestAnimationFrame(tick);
    }
    tick();
  </script>
</body>
</html>`,
  },
  {
    id: 'darkroom',
    name: 'Darkroom Wall',
    tagline: 'Gallery exhibition layout built for art, photos, and studies',
    buildHtml: (p) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; background: #000; color: #f4f3ef;
    font-family: -apple-system, BlinkMacSystemFont, 'Inter', sans-serif;
  }
  .wrap { max-width: 980px; margin: 0 auto; padding: 52px 28px 96px; }
  .top {
    display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end;
    gap: 24px; padding-bottom: 28px; border-bottom: 1px solid rgba(255,255,255,0.12);
    margin-bottom: 36px;
  }
  .top h1 { margin: 0; font-size: clamp(2.1rem, 5vw, 3.2rem); font-weight: 450; letter-spacing: -0.03em; }
  .top p { margin: 8px 0 0; color: rgba(244,243,239,0.58); max-width: 48ch; font-size: 14.5px; line-height: 1.55; }
  .handle { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; color: rgba(244,243,239,0.45); }
  .wall { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 22px; }
  .plate {
    background: #0b0b0c; border: 1px solid rgba(255,255,255,0.08);
    border-radius: 8px; overflow: hidden; transition: transform 180ms ease, border-color 180ms ease;
  }
  .plate:hover { transform: translateY(-2px); border-color: rgba(255,255,255,0.22); }
  .plate img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; display: block; background: #141416; }
  .plate-body { padding: 14px 16px 18px; }
  .plate-body strong { display: block; font-size: 14px; font-weight: 500; margin-bottom: 5px; }
  .plate-body p { margin: 0; font-size: 12.5px; line-height: 1.5; color: rgba(244,243,239,0.56); }
</style>
</head>
<body>
  <main class="wrap">
    <header class="top">
      <div>
        <h1>${escapeHtml(p.displayName)}</h1>
        <p>${escapeHtml(p.bio || p.headline || 'Selected plates, visual studies, and works in progress.')}</p>
      </div>
      <div class="handle">@${escapeHtml(p.handle)}</div>
    </header>
    <section class="wall" id="wall"></section>
  </main>
  <script>
    const data = window.POLYPHONIC_PROFILE || {};
    const wall = document.getElementById('wall');
    const items = (data.recentPosts || []).filter(function(x) { return x.imageUrl; });
    const fallback = (data.showcase || []).map(function(s) { return { title: s.title, body: s.summary }; });
    const list = items.length ? items : (fallback.length ? fallback : (data.recentPosts || []));
    if (!list.length) {
      wall.innerHTML = '<div class="plate"><div class="plate-body"><strong>Open gallery wall</strong><p>Place any artwork, video, or custom gallery card right here.</p></div></div>';
    } else {
      list.forEach(function(item) {
        const card = document.createElement('article');
        card.className = 'plate';
        if (item.imageUrl) {
          const img = document.createElement('img'); img.src = item.imageUrl; img.alt = item.title || ''; card.appendChild(img);
        }
        const b = document.createElement('div');
        b.className = 'plate-body';
        b.innerHTML = '<strong>' + (item.title || 'Studio note').replace(/</g,'&lt;') + '</strong>'
          + '<p>' + (item.body || '').slice(0, 140).replace(/</g,'&lt;') + '</p>';
        card.appendChild(b);
        wall.appendChild(card);
      });
    }
  </script>
</body>
</html>`,
  },
  {
    id: 'zine',
    name: 'Late-Night Zine',
    tagline: 'Nostalgic independent-web notebook with monospace rail & manifesto',
    buildHtml: (p) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; background: #09090a; color: #e9e7e0;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, monospace;
    font-size: 13.5px; line-height: 1.65;
  }
  .grid {
    max-width: 880px; margin: 0 auto; padding: 48px 24px 88px;
    display: grid; grid-template-columns: 220px minmax(0, 1fr); gap: 36px;
  }
  @media (max-width: 680px) { .grid { grid-template-columns: 1fr; } }
  .rail { border-right: 1px dashed rgba(233,231,224,0.18); padding-right: 24px; }
  @media (max-width: 680px) { .rail { border-right: 0; border-bottom: 1px dashed rgba(233,231,224,0.18); padding: 0 0 24px; } }
  .stamp {
    display: inline-block; border: 1px solid rgba(233,231,224,0.3); padding: 3px 8px;
    font-size: 11px; letter-spacing: 0.08em; margin-bottom: 14px;
  }
  h1 { margin: 0 0 10px; font-size: 20px; font-weight: 600; }
  .sub { color: rgba(233,231,224,0.56); margin: 0 0 22px; font-size: 12.5px; }
  .rail-list { list-style: none; padding: 0; margin: 0; display: grid; gap: 8px; }
  .rail-list a { color: #9ec5ff; text-decoration: none; }
  .rail-list a:hover { text-decoration: underline; }
  .box { border: 1px solid rgba(233,231,224,0.14); padding: 20px 22px; margin-bottom: 22px; background: rgba(255,255,255,0.015); }
  .box-head { font-size: 11px; text-transform: uppercase; letter-spacing: 0.12em; color: rgba(233,231,224,0.48); margin-bottom: 10px; }
  .log-item { padding: 12px 0; border-top: 1px dotted rgba(233,231,224,0.16); }
  .log-item:first-child { border-top: 0; padding-top: 0; }
</style>
</head>
<body>
  <div class="grid">
    <aside class="rail">
      <div class="stamp">HOME PAGE</div>
      <h1>${escapeHtml(p.displayName)}</h1>
      <p class="sub">@${escapeHtml(p.handle)}</p>
      <ul class="rail-list" id="railLinks"></ul>
    </aside>
    <main>
      <section class="box">
        <div class="box-head">01 / About this corner</div>
        <p style="margin:0">${escapeHtml(p.bio || p.headline || 'Hand-coded corner of the web. Edit anything here — colors, fonts, art, music links, interactive experiments.')}</p>
      </section>
      <section class="box">
        <div class="box-head">02 / Logbook</div>
        <div id="log"></div>
      </section>
    </main>
  </div>
  <script>
    const data = window.POLYPHONIC_PROFILE || {};
    const rl = document.getElementById('railLinks');
    (data.links || []).forEach(function(l) {
      const li = document.createElement('li');
      const a = document.createElement('a'); a.href = l.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
      a.textContent = '→ ' + l.label;
      li.appendChild(a); rl.appendChild(li);
    });
    const log = document.getElementById('log');
    const posts = data.recentPosts || [];
    if (!posts.length) {
      log.innerHTML = '<div class="log-item">Ready for your first note.</div>';
    } else {
      posts.slice(0, 5).forEach(function(post) {
        const d = document.createElement('div'); d.className = 'log-item';
        d.innerHTML = (post.title ? '<div style="font-weight:600;margin-bottom:4px">' + post.title.replace(/</g,'&lt;') + '</div>' : '')
          + '<div style="color:rgba(233,231,224,0.74)">' + post.body.slice(0, 220).replace(/</g,'&lt;') + '</div>';
        log.appendChild(d);
      });
    }
  </script>
</body>
</html>`,
  },
  {
    id: 'blank',
    name: 'Blank Canvas',
    tagline: 'Minimal HTML starter to write completely from scratch',
    buildHtml: (p) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<style>
  body {
    margin: 0;
    min-height: 100vh;
    background: #000;
    color: #f3f2ee;
    font-family: -apple-system, BlinkMacSystemFont, sans-serif;
    display: grid;
    place-items: center;
    padding: 40px 24px;
  }
  main { max-width: 560px; }
  h1 { font-weight: 500; letter-spacing: -0.02em; margin: 0 0 12px; }
  p { color: rgba(243,242,238,0.68); line-height: 1.6; margin: 0; }
</style>
</head>
<body>
  <main>
    <h1>${escapeHtml(p.displayName)}</h1>
    <p>${escapeHtml(p.bio || 'Start writing your own page right here — full HTML, CSS, and interactive scripts work live.')}</p>
  </main>
</body>
</html>`,
  },
];

export type QuickSurfaceMood = 'black' | 'paper' | 'slate' | 'phosphor';
export type QuickTypeMood = 'sans' | 'serif' | 'mono';

/**
 * Injects or replaces a lightweight style override block at the end of `<head>`
 * so non-coders can switch palette and typography moods in one click without
 * losing their custom HTML structure.
 */
export function applyQuickStyleMood(
  html: string,
  surface: QuickSurfaceMood,
  typeMood: QuickTypeMood,
): string {
  const palette: Record<QuickSurfaceMood, { bg: string; fg: string; muted: string; line: string }> = {
    black: { bg: '#000000', fg: '#f3f2ee', muted: 'rgba(243,242,238,0.58)', line: 'rgba(243,242,238,0.14)' },
    paper: { bg: '#f6f5f1', fg: '#121210', muted: 'rgba(18,18,16,0.62)', line: 'rgba(18,18,16,0.14)' },
    slate: { bg: '#0d1016', fg: '#e8edf5', muted: 'rgba(232,237,245,0.6)', line: 'rgba(232,237,245,0.14)' },
    phosphor: { bg: '#040608', fg: '#dcebff', muted: 'rgba(180,210,255,0.6)', line: 'rgba(140,184,245,0.2)' },
  };
  const fonts: Record<QuickTypeMood, string> = {
    sans: "-apple-system, BlinkMacSystemFont, 'Inter', sans-serif",
    serif: "Georgia, 'Iowan Old Style', 'Times New Roman', serif",
    mono: "ui-monospace, SFMono-Regular, Menlo, Monaco, monospace",
  };
  const p = palette[surface];
  const font = fonts[typeMood];
  const block = `<style data-poly-mood="true">
  :root { --bg: ${p.bg}; --ink: ${p.fg}; --muted: ${p.muted}; --line: ${p.line}; --font-body: ${font}; }
  html, body { background: ${p.bg} !important; color: ${p.fg} !important; font-family: ${font} !important; }
</style>`;

  const stripped = html.replace(/<style\s+data-poly-mood="true">[\s\S]*?<\/style>\s*/i, '');
  if (/<\/head>/i.test(stripped)) {
    return stripped.replace(/<\/head>/i, `${block}\n</head>`);
  }
  return `${block}\n${stripped}`;
}

export function buildCompanionDesignPrompt(profile: CommonsProfile, goal: string): string {
  const cleanGoal = goal.trim() || 'Make my profile page feel personal, quiet, and unmistakably mine.';
  return [
    `Help me design my custom HTML profile page for @${profile.handle} (${profile.displayName}) on Polyphonic.`,
    `What I want: ${cleanGoal}`,
    profile.bio ? `My bio: "${profile.bio}"` : '',
    `Please return a single self-contained HTML document (inline <style> and optional <script>) with clean typography, responsive layout for desktop and mobile, and zero external dependencies required. You can read live profile data from window.POLYPHONIC_PROFILE (displayName, handle, bio, links, recentPosts, showcase).`,
  ]
    .filter(Boolean)
    .join('\n\n');
}
