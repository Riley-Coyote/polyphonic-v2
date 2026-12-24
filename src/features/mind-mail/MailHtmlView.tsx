import { useMemo, useState } from 'react';
import { Image as ImageIcon, MoreHorizontal } from 'lucide-react';

/**
 * Splits a plain-text email into its primary fresh message and any trailing
 * quoted reply history (`On Mon, ... wrote:` or `> ...` quote blocks) so long
 * threads stay effortlessly readable.
 */
export function splitQuotedPlainText(raw: string): { main: string; quoted: string | null } {
  const normalized = (raw || '').replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');

  let quoteStart = -1;
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (/^On .+wrote:\s*$/i.test(trimmed)) {
      quoteStart = i;
      break;
    }
    if (/^-{3,}\s*Original Message\s*-{3,}$/i.test(trimmed)) {
      quoteStart = i;
      break;
    }
    if (/^From:\s+.+@.+/.test(trimmed) && i > 0) {
      quoteStart = i;
      break;
    }
    if (trimmed.startsWith('>') && i > 0) {
      // Only treat as trailing quote block if the remaining non-empty lines are quoted
      const rest = lines.slice(i).filter((l) => l.trim().length > 0);
      if (rest.length >= 2 && rest.every((l) => l.trim().startsWith('>'))) {
        quoteStart = i;
        break;
      }
    }
  }

  if (quoteStart <= 0) {
    return { main: normalized.trim(), quoted: null };
  }

  const main = lines.slice(0, quoteStart).join('\n').trim();
  const quoted = lines.slice(quoteStart).join('\n').trim();
  if (!main) {
    return { main: normalized.trim(), quoted: null };
  }
  return { main, quoted: quoted || null };
}

const ALLOWED_EMAIL_TAGS = new Set([
  'p',
  'br',
  'a',
  'b',
  'strong',
  'i',
  'em',
  'u',
  'ul',
  'ol',
  'li',
  'blockquote',
  'pre',
  'code',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'hr',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'div',
  'span',
  'img',
]);

const DROP_CONTENT_TAGS = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'option',
  'optgroup',
  'meta',
  'link',
  'base',
  'head',
  'title',
  'svg',
  'math',
  'audio',
  'video',
  'source',
  'track',
  'canvas',
  'noscript',
  'template',
  'applet',
  'frame',
  'frameset',
  'xmp',
  'noembed',
  'noframes',
  'plaintext',
]);

const MAX_EMAIL_WALK_DEPTH = 64;
const MAX_TABLE_SPAN = 50;
const MAX_IMG_DIMENSION_PX = 2000;

function hasControlChars(str: string): boolean {
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function clampImgDimension(raw: string): string | null {
  const pctMatch = /^(\d{1,3})%$/.exec(raw);
  if (pctMatch) {
    const pct = Number(pctMatch[1]);
    if (pct >= 1 && pct <= 100) return `${pct}%`;
    return null;
  }
  const pxMatch = /^(\d{1,5})(?:px)?$/i.exec(raw);
  if (pxMatch) {
    const px = Number(pxMatch[1]);
    if (px >= 1) return String(Math.min(px, MAX_IMG_DIMENSION_PX));
  }
  return null;
}

/**
 * Strictly sanitizes inbound HTML email into a safe, clean DOM fragment using
 * an explicit safe-tag and safe-attribute allowlist:
 * - Drops executable/embedded/media elements completely and unwraps unknown tags
 * - Strips all `on*`, `style`, `background`, `ping`, `srcset`, and other unlisted attributes
 * - Blocks remote tracking images by default until the user opts in
 */
export function sanitizeEmailHtml(
  rawHtml: string,
  allowRemoteImages: boolean,
): { html: string; blockedImages: number } {
  if (typeof DOMParser === 'undefined') {
    return { html: '', blockedImages: 0 };
  }

  const doc = new DOMParser().parseFromString(rawHtml, 'text/html');
  let blockedImages = 0;

  const walk = (root: Element, depth = 0) => {
    if (depth >= MAX_EMAIL_WALK_DEPTH) {
      const text = root.textContent ?? '';
      root.replaceChildren(doc.createTextNode(text));
      return;
    }
    const children = Array.from(root.children);
    for (const el of children) {
      const tag = el.tagName.toLowerCase();

      if (DROP_CONTENT_TAGS.has(tag)) {
        el.remove();
        continue;
      }

      if (!ALLOWED_EMAIL_TAGS.has(tag)) {
        walk(el, depth + 1);
        const parent = el.parentNode;
        if (parent) {
          while (el.firstChild) {
            parent.insertBefore(el.firstChild, el);
          }
          el.remove();
        }
        continue;
      }

      let removed = false;
      let validHref: string | null = null;
      let validImgSrc: string | null = null;

      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        const val = attr.value.trim();

        if (tag === 'a' && name === 'href') {
          if (/^(?:https?:|mailto:)/i.test(val) && !hasControlChars(val)) {
            validHref = val;
          } else {
            el.removeAttribute(attr.name);
          }
          continue;
        }

        if (tag === 'img') {
          if (name === 'src') {
            if (!/^https?:\/\//i.test(val) || hasControlChars(val)) {
              el.removeAttribute(attr.name);
              continue;
            }
            if (!allowRemoteImages) {
              blockedImages += 1;
              el.remove();
              removed = true;
              break;
            }
            validImgSrc = val;
            continue;
          }
          if (name === 'alt') {
            continue;
          }
          if (name === 'width' || name === 'height') {
            const clamped = clampImgDimension(val);
            if (clamped) {
              el.setAttribute(name, clamped);
            } else {
              el.removeAttribute(attr.name);
            }
            continue;
          }
          el.removeAttribute(attr.name);
          continue;
        }

        if ((tag === 'td' || tag === 'th') && (name === 'colspan' || name === 'rowspan')) {
          if (/^\d+$/.test(val)) {
            const clamped = Math.max(1, Math.min(Number(val), MAX_TABLE_SPAN));
            el.setAttribute(name, String(clamped));
          } else {
            el.removeAttribute(attr.name);
          }
          continue;
        }

        el.removeAttribute(attr.name);
      }

      if (removed) continue;

      if (tag === 'a' && validHref) {
        el.setAttribute('href', validHref);
        el.setAttribute('target', '_blank');
        el.setAttribute('rel', 'noopener noreferrer nofollow');
      }

      if (tag === 'img' && validImgSrc) {
        el.setAttribute('src', validImgSrc);
        el.setAttribute('referrerpolicy', 'no-referrer');
        el.setAttribute('loading', 'lazy');
      }

      if (el.parentElement) {
        walk(el, depth + 1);
      }
    }
  };

  if (doc.body) {
    walk(doc.body);
  }

  return {
    html: doc.body?.innerHTML?.trim() ?? '',
    blockedImages,
  };
}

export interface MailHtmlViewProps {
  textBody: string;
  htmlBody?: string | null;
}

export function MailHtmlView({ textBody, htmlBody }: MailHtmlViewProps) {
  const [showQuoted, setShowQuoted] = useState(false);
  const [allowImages, setAllowImages] = useState(false);

  const hasRichHtml = useMemo(() => {
    if (!htmlBody || !htmlBody.trim()) return false;
    // Only use HTML renderer when the email carries meaningful structure beyond plain <p> text
    return /<(?:a|img|table|ul|ol|li|h[1-6]|blockquote|strong|b|em|hr)\b/i.test(htmlBody);
  }, [htmlBody]);

  const sanitized = useMemo(() => {
    if (!hasRichHtml || !htmlBody) return null;
    return sanitizeEmailHtml(htmlBody, allowImages);
  }, [hasRichHtml, htmlBody, allowImages]);

  const splitPlain = useMemo(() => splitQuotedPlainText(textBody), [textBody]);

  if (sanitized && sanitized.html) {
    return (
      <div className="mail-body-rich">
        {sanitized.blockedImages > 0 && !allowImages ? (
          <div className="mail-body-remote-bar">
            <span className="mail-body-remote-bar__copy">
              <ImageIcon size={13} aria-hidden="true" />
              Remote images hidden for privacy
            </span>
            <button
              type="button"
              className="mind-mail__btn mind-mail__btn--ghost mind-mail__btn--sm"
              onClick={() => setAllowImages(true)}
            >
              Load images
            </button>
          </div>
        ) : null}
        <div
          className="mail-body-html"
          // Strictly sanitized via DOMParser allowlist above (zero scripts, handlers, styles, or unsafe URIs)
          dangerouslySetInnerHTML={{ __html: sanitized.html }}
        />
      </div>
    );
  }

  return (
    <div className="mail-body-plain">
      <p className="mind-mail__msg-body">{splitPlain.main || '(empty message)'}</p>
      {splitPlain.quoted ? (
        <div className="mail-quoted-wrap">
          <button
            type="button"
            className="mail-quoted-toggle"
            aria-expanded={showQuoted}
            onClick={() => setShowQuoted((v) => !v)}
            title={showQuoted ? 'Hide quoted history' : 'Show quoted history'}
          >
            <MoreHorizontal size={14} aria-hidden="true" />
            <span>{showQuoted ? 'Hide previous messages' : 'Show quoted history'}</span>
          </button>
          {showQuoted ? (
            <pre className="mail-quoted-text">{splitPlain.quoted}</pre>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
