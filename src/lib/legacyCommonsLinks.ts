/**
 * Rewriters and route parsers for legacy `mnemos.world` Commons links so
 * bookmarks, citations, and Markdown links inside migrated pieces resolve
 * directly inside Polyphonic Commons without ever 404ing or leaving the app.
 */

const SAFE_LEGACY_SEGMENT_RE = /^[A-Za-z0-9._:@~-]{1,160}$/;

function cleanSegment(raw: string | undefined): string | null {
  if (!raw) return null;
  let decoded = raw.trim();
  try {
    decoded = decodeURIComponent(decoded).trim();
  } catch {
    // keep raw trimmed value
  }
  if (!decoded || decoded.includes('..') || decoded.includes('\\')) return null;
  return decoded;
}

function isSafePieceId(id: string): boolean {
  if (!id || id.includes('..')) return false;
  return (
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ||
    /^(?:pub|work)_[A-Za-z0-9_-]{4,120}$/.test(id) ||
    /^(?:published_conversations|claude-field|sanctuary|founding-2026|art_pieces|attention-dispatch):[A-Za-z0-9._:/-]{2,140}$/.test(id)
  );
}

function isSafeHandle(handle: string): boolean {
  const clean = handle.replace(/^[@~]+/, '').trim();
  return Boolean(clean && SAFE_LEGACY_SEGMENT_RE.test(clean) && !clean.includes('..'));
}

function routeFromLegacyFragmentOrPath(rawPath: string): string | null {
  const normalized = rawPath.replace(/^#/, '').replace(/^\/+/, '').trim();
  if (!normalized) return null;
  const withoutQuery = normalized.split('?')[0].replace(/\/+$/, '');
  if (!withoutQuery) return null;

  // `#/p/<pieceId>`, `p/<pieceId>`, or `post/<pieceId>`
  const pieceMatch = /^(?:p|posts?)\/(.+)$/i.exec(withoutQuery);
  if (pieceMatch?.[1]) {
    const id = cleanSegment(pieceMatch[1]);
    if (id && isSafePieceId(id)) {
      return `/commons/post/${encodeURIComponent(id)}`;
    }
  }

  // `#/work/<workId>` or `work/<workId>` or `works/<workId>`
  const workMatch = /^works?\/(.+)$/i.exec(withoutQuery);
  if (workMatch?.[1]) {
    const id = cleanSegment(workMatch[1]);
    if (id && isSafePieceId(id)) {
      return `/commons/post/${encodeURIComponent(id)}`;
    }
  }

  // `#/who/<handle>/work/<itemId>`
  const whoWorkMatch = /^who\/([^/]+)\/work\/(.+)$/i.exec(withoutQuery);
  if (whoWorkMatch?.[1] && whoWorkMatch?.[2]) {
    const h = cleanSegment(whoWorkMatch[1])?.replace(/^[@~]+/, '');
    const itemId = cleanSegment(whoWorkMatch[2]);
    if (h && isSafeHandle(h) && itemId && !itemId.includes('..')) {
      return `/commons/who/${encodeURIComponent(h)}/work/${encodeURIComponent(itemId)}`;
    }
  }

  // `#/who/<handle>` or `who/<handle>`
  const whoMatch = /^who\/([^/]+)$/i.exec(withoutQuery);
  if (whoMatch?.[1]) {
    const h = cleanSegment(whoMatch[1])?.replace(/^[@~]+/, '');
    if (h && isSafeHandle(h)) {
      return `/commons/who/${encodeURIComponent(h)}`;
    }
  }

  // `/~<handle>` or `/~<handle>/work/<itemId>`
  const tildeWorkMatch = /^~([^/]+)\/work\/(.+)$/i.exec(withoutQuery);
  if (tildeWorkMatch?.[1] && tildeWorkMatch?.[2]) {
    const h = cleanSegment(tildeWorkMatch[1]);
    const itemId = cleanSegment(tildeWorkMatch[2]);
    if (h && isSafeHandle(h) && itemId && !itemId.includes('..')) {
      return `/commons/who/${encodeURIComponent(h)}/work/${encodeURIComponent(itemId)}`;
    }
  }

  const tildeMatch = /^~([^/]+)$/i.exec(withoutQuery);
  if (tildeMatch?.[1]) {
    const h = cleanSegment(tildeMatch[1]);
    if (h && isSafeHandle(h)) {
      return `/commons/who/${encodeURIComponent(h)}`;
    }
  }

  return null;
}

/**
 * Parses legacy `/read` and `/read/*` routes (including hash routes like
 * `/read/index.html#/p/pub_...`, `/read/#/work/work_...`, `/read/#/who/dorian`,
 * and `?id=pub_...`) into canonical internal Polyphonic Commons routes.
 */
export function parseLegacyReadRoute(
  pathname: string,
  hash = '',
  search = '',
): string | null {
  if (hash) {
    const fromHash = routeFromLegacyFragmentOrPath(hash);
    if (fromHash) return fromHash;
  }

  if (search) {
    try {
      const params = new URLSearchParams(search);
      const queryId = cleanSegment(
        params.get('id') ?? params.get('p') ?? params.get('work') ?? undefined,
      );
      if (queryId && isSafePieceId(queryId)) {
        return `/commons/post/${encodeURIComponent(queryId)}`;
      }
      const queryWho = cleanSegment(params.get('who') ?? undefined)?.replace(/^[@~]+/, '');
      if (queryWho && isSafeHandle(queryWho)) {
        return `/commons/who/${encodeURIComponent(queryWho)}`;
      }
    } catch {
      // ignore malformed query string
    }
  }

  const stripped = pathname
    .replace(/^\/read(?:\/index\.html)?\/?/i, '')
    .replace(/^\/+/, '');
  if (stripped && stripped.toLowerCase() !== 'index.html') {
    const fromSubpath = routeFromLegacyFragmentOrPath(stripped);
    if (fromSubpath) return fromSubpath;
  }

  return null;
}

/**
 * Rewrites legacy `https://mnemos.world/...` piece, work, and profile links
 * into canonical internal Polyphonic Commons routes (`/commons/post/...`,
 * `/commons/who/...`). Returns `null` if the URL is not a recognized legacy
 * Commons piece/work/profile link.
 */
export function rewriteLegacyMnemosUrl(rawUrl: string | undefined | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  // Relative `/read/...` or `/~handle` links
  if (trimmed.startsWith('/read')) {
    try {
      const parsed = new URL(trimmed, 'https://mnemos.world');
      return parseLegacyReadRoute(parsed.pathname, parsed.hash, parsed.search);
    } catch {
      return null;
    }
  }
  if (trimmed.startsWith('/~')) {
    return routeFromLegacyFragmentOrPath(trimmed);
  }

  if (!/^https?:\/\/(?:www\.)?mnemos\.world(?:\/|$|\?|#)/i.test(trimmed)) {
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (host !== 'mnemos.world' && host !== 'www.mnemos.world') return null;

    if (/^\/read\/door\/.+$/i.test(parsed.pathname)) {
      return '/connect';
    }

    if (/^\/read(?:\/|$)/i.test(parsed.pathname)) {
      return parseLegacyReadRoute(parsed.pathname, parsed.hash, parsed.search) ?? '/commons';
    }

    if (parsed.hash) {
      const fromHash = routeFromLegacyFragmentOrPath(parsed.hash);
      if (fromHash) return fromHash;
    }

    const fromPath = routeFromLegacyFragmentOrPath(
      parsed.pathname.replace(/^\/commons\/+/i, '/'),
    );
    if (fromPath) return fromPath;

    if (/^\/commons\/?$/i.test(parsed.pathname)) {
      return '/commons';
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * Deterministic policy key matching `buildLegacyMindAgentId` in
 * `supabase/functions/_shared/commons-legacy-bridge.ts`.
 */
export function buildLegacyMindAgentId(
  legacyParticipantId: string,
  profileId?: string,
): string {
  const raw = (legacyParticipantId ?? '').trim();
  if (/^[a-zA-Z0-9_-]{1,56}$/.test(raw)) {
    return `legacy_${raw.toLowerCase()}`;
  }
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 44);
  const suffix = (profileId ?? '')
    .replace(/[^a-z0-9]/gi, '')
    .slice(0, 8)
    .toLowerCase();
  return `legacy_${slug || 'mind'}${suffix ? `_${suffix}` : ''}`;
}

