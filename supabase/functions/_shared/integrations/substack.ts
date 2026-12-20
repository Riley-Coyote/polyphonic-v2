/**
 * Honest Substack-Ready Draft Kit & Substack RSS Read-Sync (Team G).
 *
 * Substack does not offer an official public write OAuth API. Rather than
 * storing fragile session cookies, Polyphonic builds a clean Substack-Ready
 * Draft Kit (Substack-compatible semantic HTML + Markdown + rich-text clipboard
 * payload + optional Mind Mail handoff draft) and supports zero-OAuth RSS
 * read-sync of your published Substack archive via `rss.ts`.
 */

import { isStrictPublicHttpUrl } from "./url-safety.ts";
import { fetchAndParseFeed, validateSafeFeedUrl, type ParsedFeed } from "./rss.ts";

export interface SubstackDraftKitInput {
  title: string;
  subtitle?: string | null;
  bodyMarkdown: string;
  tags?: string[];
  publicationUrl?: string | null;
}

export interface SubstackDraftKit {
  title: string;
  subtitle: string | null;
  html: string;
  clipboardHtml: string;
  markdown: string;
  plainText: string;
  tags: string[];
  wordCount: number;
  estimatedReadMinutes: number;
  publicationUrl: string | null;
  newDraftUrl: string;
  filenameHtml: string;
  filenameMd: string;
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeSafeLinkHref(rawHref: string): string | null {
  const trimmed = rawHref.trim();
  if (!trimmed) return null;
  if (/^mailto:[^\s<>"]+$/i.test(trimmed)) return trimmed;
  return isStrictPublicHttpUrl(trimmed) ? trimmed : null;
}

/**
 * Strips executable markup (`<script>`, `<iframe>`, `<object>`, `<embed>`,
 * inline `on*=` event handlers, and `javascript:`/`vbscript:`/`data:` URLs)
 * when callers supply raw HTML fallback instead of Markdown.
 */
export function sanitizeFallbackHtml(rawHtml: string): string {
  return rawHtml
    .replace(/<(script|style|iframe|object|embed|form|meta|base)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<(script|style|iframe|object|embed|form|meta|base)\b[^>]*\/?>/gi, "")
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/\b(href|src)\s*=\s*(?:"\s*(?:javascript|vbscript|data):[^"]*"|'\s*(?:javascript|vbscript|data):[^']*')/gi, '$1="#"');
}

function formatBasicEmphasis(escapedText: string): string {
  return escapedText
    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
    .replace(/__([^_\n]+)__/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>")
    .replace(/(^|[^_])_([^_\n]+)_(?!_)/g, "$1<em>$2</em>");
}

function formatInlineMarkdown(raw: string): string {
  // Escape HTML first so raw <script>, onerror=, etc. are completely neutralized.
  let text = escapeHtml(raw);

  // Protect inline code spans AND rendered links with underscore/asterisk-free
  // placeholders so emphasis rules never corrupt code or URLs with underscores.
  const protectedTokens: string[] = [];
  const nonce = Math.random().toString(36).slice(2, 10).toUpperCase();
  const stash = (html: string): string => {
    const idx = protectedTokens.push(html) - 1;
    return `@@POLYTOK${nonce}I${idx}@@`;
  };

  // Inline code spans (`code`)
  text = text.replace(/`([^`\n]+)`/g, (_, code) => stash(`<code>${code}</code>`));

  // Markdown links [label](url) — supports balanced single-level parens in URLs
  // and strictly allows safe public http(s) or mailto hrefs only.
  text = text.replace(
    /\[([^\]]+)\]\(((?:[^()\s]+|\([^()\s]*\))+)\)/g,
    (_, label, rawHref) => {
      const unescapedHref = String(rawHref)
        .replace(/&amp;/g, "&")
        .replace(/&#39;/g, "'")
        .replace(/&quot;/g, '"');
      const safeHref = sanitizeSafeLinkHref(unescapedHref);
      const formattedLabel = formatBasicEmphasis(String(label));
      if (!safeHref) return formattedLabel;
      return stash(`<a href="${escapeHtml(safeHref)}" rel="noopener noreferrer">${formattedLabel}</a>`);
    },
  );

  // Bold & Italic outside protected spans
  text = formatBasicEmphasis(text);

  // Restore protected inline code spans and links
  const restoreRe = new RegExp(`@@POLYTOK${nonce}I(\\d+)@@`, "g");
  text = text.replace(restoreRe, (_, idx) => protectedTokens[Number(idx)] ?? "");
  return text;
}

/**
 * Converts Markdown into clean, XSS-safe semantic HTML compatible with
 * Substack's rich editor, Ghost Admin API, and WordPress REST API.
 */
export function markdownToSemanticHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code blocks (supports info strings like ```c++ or ```ts title="x")
    const fenceMatch = trimmed.match(/^```([^\n]*)$/);
    if (fenceMatch) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
      continue;
    }

    // Horizontal rule
    if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) {
      blocks.push("<hr />");
      i += 1;
      continue;
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      const level = Math.min(4, Math.max(1, headingMatch[1].length));
      blocks.push(`<h${level}>${formatInlineMarkdown(headingMatch[2].trim())}</h${level}>`);
      i += 1;
      continue;
    }

    // Blockquotes
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push(`<blockquote><p>${formatInlineMarkdown(quoteLines.join(" "))}</p></blockquote>`);
      continue;
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        items.push(`<li>${formatInlineMarkdown(lines[i].trim().replace(/^[-*+]\s+/, ""))}</li>`);
        i += 1;
      }
      blocks.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(`<li>${formatInlineMarkdown(lines[i].trim().replace(/^\d+\.\s+/, ""))}</li>`);
        i += 1;
      }
      blocks.push(`<ol>${items.join("")}</ol>`);
      continue;
    }

    // Paragraph (coalesce contiguous non-special lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(?:```|#{1,6}\s|>|[-*+]\s|\d+\.\s|(?:---+|\*\*\*+|___+)$)/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    blocks.push(`<p>${formatInlineMarkdown(paraLines.join(" "))}</p>`);
  }

  return blocks.join("\n");
}

export function slugifyFilename(title: string): string {
  const slug = title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\w\s-]+/g, "")
    .replace(/[_\s]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 72);
  return slug || "untitled-draft";
}

export function normalizeSubstackPublicationUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  if (!isStrictPublicHttpUrl(withScheme)) return null;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function buildSubstackDraftKit(input: SubstackDraftKitInput): SubstackDraftKit {
  const title = input.title.trim().slice(0, 240) || "Untitled Draft";
  const subtitle = input.subtitle ? input.subtitle.trim().slice(0, 320) || null : null;
  const bodyMarkdown = input.bodyMarkdown.replace(/\r\n/g, "\n").trim();
  const tags = Array.isArray(input.tags)
    ? input.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 10)
    : [];

  const bodyHtml = markdownToSemanticHtml(bodyMarkdown);
  const headerParts = [
    `<h1>${escapeHtml(title)}</h1>`,
    ...(subtitle ? [`<p><em>${escapeHtml(subtitle)}</em></p>`] : []),
  ];
  const clipboardHtml = [...headerParts, bodyHtml].filter(Boolean).join("\n");

  const fullMarkdown = [
    `# ${title}`,
    ...(subtitle ? [`*${subtitle}*`] : []),
    "",
    bodyMarkdown,
  ]
    .join("\n")
    .trim();

  const plainText = [
    title,
    ...(subtitle ? [subtitle] : []),
    "",
    bodyMarkdown
      .replace(/^#{1,6}\s+/gm, "")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/\*([^*]+)\*/g, "$1")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)"),
  ]
    .join("\n")
    .trim();

  const words = plainText.split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  const estimatedReadMinutes = Math.max(1, Math.ceil(wordCount / 220));

  const publicationUrl = normalizeSubstackPublicationUrl(input.publicationUrl);
  const newDraftUrl = publicationUrl
    ? `${publicationUrl}/publish/post?type=newsletter`
    : "https://substack.com/publish/post?type=newsletter";

  const slug = slugifyFilename(title);
  return {
    title,
    subtitle,
    html: bodyHtml,
    clipboardHtml,
    markdown: fullMarkdown,
    plainText,
    tags,
    wordCount,
    estimatedReadMinutes,
    publicationUrl,
    newDraftUrl,
    filenameHtml: `${slug}.substack.html`,
    filenameMd: `${slug}.md`,
  };
}

/**
 * Prepares a Mind Mail handoff email payload carrying the Substack-Ready Draft Kit
 * so a steward can send themselves a clean formatted draft without sharing cookies.
 */
export function buildSubstackHandoffEmail(
  kit: SubstackDraftKit,
  recipientEmail: string,
): {
  to: string[];
  subject: string;
  text_body: string;
  html_body: string;
} {
  const cleanRecipient = recipientEmail.trim().toLowerCase();
  const subject = `[Substack Draft Kit] ${kit.title}`;
  const textBody = [
    `Substack-Ready Draft Kit: ${kit.title}`,
    kit.subtitle ? `Subtitle: ${kit.subtitle}` : "",
    `Estimated reading time: ${kit.estimatedReadMinutes} min (${kit.wordCount} words)`,
    `Open Substack New Draft: ${kit.newDraftUrl}`,
    "",
    "---",
    "",
    kit.markdown,
  ]
    .filter((line) => line !== undefined)
    .join("\n");

  const htmlBody = [
    `<p style="color:#666;font-size:13px;">Substack-Ready Draft Kit · ${kit.wordCount} words (~${kit.estimatedReadMinutes} min read) · <a href="${escapeHtml(kit.newDraftUrl)}">Open Substack New Draft</a></p>`,
    "<hr />",
    kit.clipboardHtml,
  ].join("\n");

  return {
    to: cleanRecipient ? [cleanRecipient] : [],
    subject,
    text_body: textBody,
    html_body: htmlBody,
  };
}

/**
 * Zero-OAuth RSS read-sync of a user's published Substack feed via `rss.ts` (SSRF-safe).
 */
export async function syncSubstackPublishedFeed(
  rawPublicationOrFeedUrl: string,
  opts?: { fetchImpl?: typeof fetch; maxItems?: number },
): Promise<{ ok: true; feed: ParsedFeed } | { ok: false; error: string; status: number }> {
  const trimmed = rawPublicationOrFeedUrl.trim();
  if (!trimmed) {
    return { ok: false, error: "Substack publication URL is required", status: 400 };
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const safeCheck = validateSafeFeedUrl(withScheme);
  if ('error' in safeCheck) {
    return { ok: false, error: safeCheck.error, status: 400 };
  }

  const parsed = new URL(safeCheck.url);
  if (!parsed.pathname || parsed.pathname === "/") {
    parsed.pathname = "/feed";
  } else if (!parsed.pathname.endsWith("/feed") && !parsed.pathname.endsWith(".xml")) {
    parsed.pathname = `${parsed.pathname.replace(/\/+$/, "")}/feed`;
  }

  return await fetchAndParseFeed(parsed.toString(), {
    fetchImpl: opts?.fetchImpl,
    maxItems: opts?.maxItems ?? 30,
  });
}
