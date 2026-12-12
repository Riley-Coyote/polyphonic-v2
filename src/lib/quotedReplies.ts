export interface QuotedReplyRef {
  id: string;
  author: string;
  excerpt: string;
}

const LOCAL_GROUP_REPLIES_KEY = 'polyphonic:groupReplyLinks:v1';
const MAX_LOCAL_REPLY_LINKS = 120;

interface StoredReplyEntry extends QuotedReplyRef {
  savedAt: number;
}

/**
 * Turn raw message prose into a calm single-line quote preview without
 * markdown punctuation or code fence noise.
 */
export function makeReplyExcerpt(
  content: string | null | undefined,
  options?: { attachmentCount?: number; deleted?: boolean; maxLength?: number },
): string {
  if (options?.deleted) return 'Message deleted';
  const maxLength = options?.maxLength ?? 112;
  const cleaned = (content ?? '')
    .replace(/```[\s\S]*?```/g, ' [code] ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/[*_~>#]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    const count = options?.attachmentCount ?? 0;
    if (count > 1) return `${count} attachments`;
    if (count === 1) return 'Attachment';
    return 'Message';
  }
  if (cleaned.length <= maxLength) return cleaned;
  return `${cleaned.slice(0, maxLength - 1).trimEnd()}…`;
}

export function readReplyMetadata(
  metadata: Record<string, unknown> | null | undefined,
  fallbackId?: string | null,
): QuotedReplyRef | null {
  if (!metadata || typeof metadata !== 'object') return null;
  const candidate =
    (metadata.reply_to && typeof metadata.reply_to === 'object' ? metadata.reply_to : null)
    ?? (metadata.reply_preview && typeof metadata.reply_preview === 'object' ? metadata.reply_preview : null);
  if (!candidate) return null;
  const rec = candidate as Record<string, unknown>;
  const id = (typeof rec.id === 'string' && rec.id.trim()) || (typeof fallbackId === 'string' && fallbackId.trim()) || '';
  const author = typeof rec.author === 'string' && rec.author.trim() ? rec.author.trim() : 'Message';
  const excerpt = typeof rec.excerpt === 'string' && rec.excerpt.trim() ? rec.excerpt.trim() : 'Message';
  if (!id) return null;
  return { id, author, excerpt };
}

function readLocalReplyMap(): Record<string, StoredReplyEntry> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LOCAL_GROUP_REPLIES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, StoredReplyEntry>) : {};
  } catch {
    return {};
  }
}

function writeLocalReplyMap(map: Record<string, StoredReplyEntry>): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Object.entries(map);
    if (entries.length > MAX_LOCAL_REPLY_LINKS) {
      entries.sort((a, b) => (b[1]?.savedAt ?? 0) - (a[1]?.savedAt ?? 0));
      const trimmed: Record<string, StoredReplyEntry> = {};
      for (const [k, v] of entries.slice(0, MAX_LOCAL_REPLY_LINKS)) {
        trimmed[k] = v;
      }
      window.localStorage.setItem(LOCAL_GROUP_REPLIES_KEY, JSON.stringify(trimmed));
      return;
    }
    window.localStorage.setItem(LOCAL_GROUP_REPLIES_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota or private browsing errors.
  }
}

export function rememberLocalReplyLink(messageId: string, ref: QuotedReplyRef): void {
  if (!messageId || !ref.id) return;
  const map = readLocalReplyMap();
  map[messageId] = { ...ref, savedAt: Date.now() };
  writeLocalReplyMap(map);
}

export function readLocalReplyLink(messageId: string): QuotedReplyRef | null {
  if (!messageId) return null;
  const entry = readLocalReplyMap()[messageId];
  if (!entry || !entry.id) return null;
  return { id: entry.id, author: entry.author, excerpt: entry.excerpt };
}

export function clearLocalReplyLink(messageId: string): void {
  if (!messageId) return;
  const map = readLocalReplyMap();
  if (!(messageId in map)) return;
  delete map[messageId];
  writeLocalReplyMap(map);
}

const activeHighlightTimers = new WeakMap<HTMLElement, number>();

/**
 * Scroll smoothly to a message inside a scrollable transcript container and
 * flash a gentle monochrome highlight so the eye finds the target effortlessly.
 */
export function scrollToAndHighlightMessage(
  container: HTMLElement | null,
  messageId: string,
): boolean {
  if (!container || !messageId) return false;
  const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
    ? CSS.escape(messageId)
    : messageId.replace(/["\\]/g, '\\$&');
  const target =
    container.querySelector<HTMLElement>(`[data-message-id="${escaped}"]`)
    ?? container.querySelector<HTMLElement>(`[data-group-msg-id="${escaped}"]`);
  if (!target) return false;

  const reducedMotion = typeof window !== 'undefined'
    && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

  if (typeof target.scrollIntoView === 'function') {
    target.scrollIntoView({
      behavior: reducedMotion ? 'instant' : 'smooth',
      block: 'center',
      inline: 'nearest',
    });
  }

  const prevTimer = activeHighlightTimers.get(target);
  if (prevTimer !== undefined) {
    window.clearTimeout(prevTimer);
  }
  target.removeAttribute('data-jump-highlight');
  // Force restart of highlight pulse if clicked twice in a row.
  void target.offsetWidth;
  target.setAttribute('data-jump-highlight', 'true');
  const timer = window.setTimeout(() => {
    target.removeAttribute('data-jump-highlight');
    activeHighlightTimers.delete(target);
  }, 1800);
  activeHighlightTimers.set(target, timer);
  return true;
}

export function buildReplyPromptPrefix(reply: QuotedReplyRef | null | undefined): string {
  if (!reply) return '';
  return `[Replying to ${reply.author}: "${reply.excerpt}"]\n\n`;
}
