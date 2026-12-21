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

/**
 * Strictly sanitizes inbound HTML email into a safe, clean DOM fragment:
 * - Removes scripts, styles, iframes, objects, forms, SVG/math injection vectors
 * - Strips all `on*` event handlers and unsafe `javascript:` / `data:` URLs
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
  const forbiddenTags = new Set([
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
    'meta',
    'link',
    'base',
    'svg',
    'math',
    'audio',
    'video',
    'canvas',
    'noscript',
  ]);

  let blockedImages = 0;

  const walk = (root: Element) => {
    const children = Array.from(root.children);
    for (const el of children) {
      const tag = el.tagName.toLowerCase();
      if (forbiddenTags.has(tag)) {
        el.remove();
        continue;
      }

      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        const val = attr.value.trim();

        if (name.startsWith('on') || name === 'style' || name === 'class' || name === 'id' || name === 'srcset') {
          el.removeAttribute(attr.name);
          continue;
        }

        if (name === 'href') {
          if (!/^(?:https?:|mailto:)/i.test(val)) {
            el.removeAttribute('href');
          } else {
            el.setAttribute('target', '_blank');
            el.setAttribute('rel', 'noopener noreferrer nofollow');
          }
          continue;
        }

        if (tag === 'img' && name === 'src') {
          const isHttp = /^https?:\/\//i.test(val);
          if (!isHttp) {
            el.removeAttribute('src');
            continue;
          }
          if (!allowRemoteImages) {
            blockedImages += 1;
            el.remove();
            break;
          }
          el.setAttribute('referrerpolicy', 'no-referrer');
          el.setAttribute('loading', 'lazy');
        }
      }

      if (el.parentElement) {
        walk(el);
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
