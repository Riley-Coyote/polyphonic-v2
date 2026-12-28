/**
 * Strict SVG sanitiser & scriptless data-URL encoder.
 *
 * Defense-in-depth:
 *  1. Strips executable & external-resource elements (<script>, <foreignObject>,
 *     <iframe>, <object>, <embed>, <applet>, <base>, <link>, <meta>, <style>,
 *     <animate>, <set>, <animateMotion>, <animateTransform>, <handler>, <listener>)
 *     plus DOCTYPE/ENTITY declarations, inline event handlers (on*), dangerous
 *     href/xlink:href/src/action URLs (anything other than local #fragment), and
 *     unsafe CSS url()/expression()/@import rules.
 *  2. `svgToSafeDataUrl()` encodes the sanitised SVG into a `data:image/svg+xml`
 *     URI for `<img src=...>`. Browsers strictly forbid JavaScript execution,
 *     DOM access, and external subresource loads inside `<img>` SVG documents.
 */

const FORBIDDEN_ELEMENTS = [
  'script',
  'foreignObject',
  'iframe',
  'object',
  'embed',
  'applet',
  'base',
  'link',
  'meta',
  'style',
  'animate',
  'set',
  'animateMotion',
  'animateTransform',
  'handler',
  'listener',
];

const FORBIDDEN_PAIRED_RE = new RegExp(
  `<(${FORBIDDEN_ELEMENTS.join('|')})\\b[^>]*>[\\s\\S]*?<\\/\\1\\s*>`,
  'gi',
);
const FORBIDDEN_SINGLE_RE = new RegExp(
  `<(${FORBIDDEN_ELEMENTS.join('|')})\\b[^>]*\\/?>`,
  'gi',
);

const SAFE_FRAGMENT_RE = /^#[A-Za-z0-9_-]+$/;

function stripControlAndSpace(value: string): string {
  let out = '';
  for (let i = 0; i < value.length; i += 1) {
    if (value.charCodeAt(i) > 0x20) out += value[i];
  }
  return out;
}

function sanitizeUrlAttr(attrName: string, quote: string, rawVal: string): string {
  const decoded = stripControlAndSpace(
    rawVal
      .replace(/&#x([0-9a-f]+);?/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/&#([0-9]+);?/g, (_, dec) => String.fromCharCode(parseInt(dec, 10))),
  ).trim();
  if (SAFE_FRAGMENT_RE.test(decoded)) {
    return `${attrName}=${quote}${decoded}${quote}`;
  }
  return `${attrName}=${quote}#${quote}`;
}

export function sanitizeSvg(source: string): string {
  if (!source) return '';
  let out = source;

  // Strip XML DOCTYPE / ENTITY declarations that could carry entity expansion or external DTDs.
  out = out.replace(/<!(?:DOCTYPE|ENTITY)\b[^>]*>/gi, '');

  // Strip forbidden active / embedded / animation-attribute-mutation tags (iterate to prevent nesting bypasses).
  let prev = '';
  for (let pass = 0; pass < 4 && out !== prev; pass += 1) {
    prev = out;
    out = out.replace(FORBIDDEN_PAIRED_RE, '');
    out = out.replace(FORBIDDEN_SINGLE_RE, '');
  }

  // Strip inline event handlers: on*="…", on*='…', on*=unquoted (including whitespace/slash separators).
  out = out.replace(/([\s/])on[a-z0-9:_-]+\s*=\s*"[^"]*"/gi, '');
  out = out.replace(/([\s/])on[a-z0-9:_-]+\s*=\s*'[^']*'/gi, '');
  out = out.replace(/([\s/])on[a-z0-9:_-]+\s*=\s*[^\s>]+/gi, '');

  // Neutralise href / xlink:href / src / action / formaction unless strictly a local #fragment.
  out = out.replace(
    /\b(xlink:href|href|src|action|formaction)\s*=\s*"([^"]*)"/gi,
    (_, attr, val) => sanitizeUrlAttr(attr, '"', val),
  );
  out = out.replace(
    /\b(xlink:href|href|src|action|formaction)\s*=\s*'([^']*)'/gi,
    (_, attr, val) => sanitizeUrlAttr(attr, "'", val),
  );
  out = out.replace(
    /\b(xlink:href|href|src|action|formaction)\s*=\s*([^\s>"']+)/gi,
    (_, attr, val) => sanitizeUrlAttr(attr, '"', val),
  );

  // Neutralise dangerous inline CSS directives inside style="..." attributes.
  out = out.replace(
    /\bstyle\s*=\s*(["'])([^"']*)\1/gi,
    (full, quote: string, val: string) => {
      if (/(?:expression\s*\(|javascript:|vbscript:|@import|url\s*\(\s*['"]?\s*(?!#))/i.test(val)) {
        return `style=${quote}${quote}`;
      }
      return full;
    },
  );

  return out;
}

/**
 * Converts untrusted SVG markup into an isolated `data:image/svg+xml` URL
 * suitable for `<img src={...} />`. Never injects SVG into the host DOM.
 */
export function svgToSafeDataUrl(source: string): string {
  const clean = sanitizeSvg(source).trim();
  if (!clean || !/<svg[\s>]/i.test(clean)) return '';
  const withXmlns = /<svg\b[^>]*\bxmlns\s*=/i.test(clean)
    ? clean
    : clean.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(withXmlns)}`;
}
