const SVG_NS = "http://www.w3.org/2000/svg";

export type Kid = Node | string | null | undefined | false;

/** createElement + safe children. Strings always become text nodes, never markup. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string | null,
  ...kids: Kid[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const kid of kids) if (kid) node.append(kid);
  return node;
}

export function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs?: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      node.setAttribute(key, String(value));
    }
  }
  return node;
}

export function safeHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.href;
    }
  } catch {
    return null;
  }
  return null;
}

export function formatShortDate(iso?: string | null): string {
  if (!iso) return "";
  const raw = String(iso).trim();
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? new Date(`${raw}T12:00:00Z`)
    : new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw.slice(0, 10);
  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** Compact social timestamps, matching the web Commons (`now`, `14h`, `3d`, `Dec 2`). */
export function formatRelativeTime(iso?: string | null): string {
  const ms = Date.parse(iso ?? "");
  if (!Number.isFinite(ms)) return "";
  const sec = Math.floor((Date.now() - ms) / 1000);
  if (sec < 60) return "now";
  if (sec < 3600) return `${Math.floor(sec / 60)}m`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h`;
  if (sec < 7 * 86400) return `${Math.floor(sec / 86400)}d`;
  return formatShortDate(iso).replace(/, \d{4}$/, "");
}

export function truncateText(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen).replace(/[\s,;:.—-]+\S*$/, "")}…`;
}

/** Reduces markdown to the sentence a reader would see. Headings drop out unless they are all there is. */
export function plainExcerpt(source: string, maxLen: number): string {
  const strip = (text: string) =>
    text
      .replace(/```[\s\S]*?(```|$)/g, " ")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/^\s*(?:>|[-*+]|\d+\.)\s+/gm, "")
      .replace(/^\s*(?:[-*_]\s*){3,}$/gm, "")
      .replace(/(\*\*|__|~~|`)/g, "")
      .replace(/(^|\s)[*_](\S[^*_]*)[*_](?=\W|$)/g, "$1$2");
  const body = strip(source.replace(/^\s*#{1,6}\s.*$/gm, ""));
  return truncateText(body.trim() ? body : strip(source.replace(/^\s*#{1,6}\s+/gm, "")), maxLen);
}

/**
 * Strips the `<untrusted_external ...>...</untrusted_external>` boundary wrapper
 * visually for human rendering while explicitly flagging that it came from an
 * external untrusted sender. Content is NEVER parsed as HTML.
 */
export function stripUntrustedExternalWrapper(raw: string): {
  body: string;
  isUntrustedExternal: boolean;
} {
  const text = String(raw ?? "");
  const openRe = /^\s*<untrusted_external\b[^>]*>\s*/i;
  const closeRe = /\s*<\/untrusted_external>\s*$/i;
  if (openRe.test(text) && closeRe.test(text)) {
    return {
      body: text.replace(openRe, "").replace(closeRe, "").trim(),
      isUntrustedExternal: true,
    };
  }
  return { body: text, isUntrustedExternal: false };
}

/**
 * Renders plain text / lightweight markdown paragraphs safely using ONLY
 * `document.createElement` and `textContent`; markup is never parsed.
 */
export function renderSafeTextBlocks(
  text: string,
  onOpenLink: (url: string) => void,
  className = "mc-prose",
): HTMLElement {
  const wrap = el("div", className);
  // A heading always stands alone, even when the author left no blank line after it.
  const blocks = String(text ?? "")
    .replace(/\r\n/g, "\n")
    .replace(/^(#{1,6}\s.*)$/gm, "\n$1\n")
    .split(/\n{2,}/);

  for (const raw of blocks) {
    const block = raw.trim();
    if (!block || /^(?:[-*_]\s*){3,}$/.test(block)) continue;
    const heading = /^#{1,6}\s+(.*)$/.exec(block);
    const items = block.split("\n");
    if (heading) {
      wrap.append(el("h4", null, heading[1]));
    } else if (items.every((line) => /^\s*(?:[-*+]|\d+\.)\s+/.test(line))) {
      const list = el(/^\d/.test(block) ? "ol" : "ul");
      for (const line of items) {
        const li = el("li");
        appendInlineText(li, line.replace(/^\s*(?:[-*+]|\d+\.)\s+/, ""), onOpenLink);
        list.append(li);
      }
      wrap.append(list);
    } else {
      const quote = block.startsWith(">");
      const node = el(quote ? "blockquote" : "p", quote ? "mc-quote" : null);
      appendInlineText(node, quote ? block.replace(/^>\s?/gm, "") : block, onOpenLink);
      wrap.append(node);
    }
  }
  return wrap;
}

function appendInlineText(
  parent: HTMLElement,
  text: string,
  onOpenLink: (url: string) => void,
): void {
  const tokenRe = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*\*([^*]+)\*\*|`([^`]+)`/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parent.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
    }
    if (match[1] && match[2]) {
      const safe = safeHttpsUrl(match[2]);
      if (safe) {
        parent.append(button("mc-link", [match[1]], () => onOpenLink(safe)));
      } else {
        parent.appendChild(document.createTextNode(match[1]));
      }
    } else if (match[3]) {
      parent.appendChild(el("strong", null, match[3]));
    } else if (match[4]) {
      parent.appendChild(el("code", null, match[4]));
    }
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) {
    parent.appendChild(document.createTextNode(text.slice(lastIndex)));
  }
}

/* ── Without Notice word-by-word LCS redline diff (pure DOM) ── */

function tokenizeDiff(text: string): string[] {
  return String(text || "").match(/\s+|\[[^\]]*\]|[^\s]+/g) || [];
}

function diffPiece(kind: "same" | "del" | "ins", text: string): DocumentFragment {
  const frag = document.createDocumentFragment();
  for (const part of String(text).split(/(\[[^\]]*\])/)) {
    if (!part) continue;
    if (/^\[[^\]]*\]$/.test(part)) {
      frag.appendChild(el("span", "attn-note", part));
    } else if (kind === "del") {
      frag.appendChild(el("del", "attn-del", part));
    } else if (kind === "ins") {
      frag.appendChild(el("ins", "attn-ins", part));
    } else {
      frag.appendChild(document.createTextNode(part));
    }
  }
  return frag;
}

function computeWordDiff(
  before: string,
  after: string,
): Array<{ kind: "same" | "del" | "ins"; text: string }> {
  const A = tokenizeDiff(before);
  const B = tokenizeDiff(after);
  const n = A.length;
  const m = B.length;
  // Cap DP table size to guarantee snappy rendering on long policies
  if (n * m > 120_000) {
    return [
      { kind: "del", text: before.trim() },
      { kind: "same", text: " " },
      { kind: "ins", text: after.trim() },
    ];
  }
  const L: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    }
  }
  const ops: Array<{ kind: "same" | "del" | "ins"; text: string }> = [];
  const push = (kind: "same" | "del" | "ins", t: string) => {
    const last = ops[ops.length - 1];
    if (last && last.kind === kind) last.text += t;
    else ops.push({ kind, text: t });
  };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) {
      push("same", A[i]);
      i += 1;
      j += 1;
    } else if (L[i + 1][j] >= L[i][j + 1]) {
      push("del", A[i]);
      i += 1;
    } else {
      push("ins", B[j]);
      j += 1;
    }
  }
  while (i < n) push("del", A[i++]);
  while (j < m) push("ins", B[j++]);
  return ops;
}

export function renderRedlineDiff(
  before: string,
  after: string,
  mode: "diff" | "removed" | "added" = "diff",
  keep = 14,
): HTMLElement {
  const box = el("blockquote", "attn-redline");
  if (mode === "removed") {
    box.appendChild(diffPiece("del", before.trim()));
    if (after.trim()) {
      box.appendChild(document.createTextNode(" "));
      box.appendChild(diffPiece("same", after.trim()));
    }
    return box;
  }
  if (mode === "added") {
    const match = before.trim().match(/^(\[[^\]]*\])?\s*([\s\S]*)$/);
    const lead = match?.[1] ?? "";
    const rest = match?.[2] ?? before;
    const words = rest.split(/(\s+)/);
    const ctx = words.length > keep * 4 ? words.slice(-keep * 4).join("") : rest;
    if (lead) {
      box.appendChild(diffPiece("same", lead));
      box.appendChild(document.createTextNode(" "));
    }
    if (ctx !== rest) box.appendChild(el("span", "attn-gap", "… "));
    if (ctx.trim()) {
      box.appendChild(diffPiece("same", ctx));
      box.appendChild(document.createTextNode(" "));
    }
    box.appendChild(diffPiece("ins", after.trim()));
    return box;
  }

  const ops = computeWordDiff(before, after);
  const changed = ops
    .filter((o) => o.kind !== "same")
    .reduce((n, o) => n + o.text.trim().split(/\s+/).filter(Boolean).length, 0);
  const total = tokenizeDiff(after).filter((t) => t.trim()).length || 1;
  if (changed / total > 0.85) {
    box.appendChild(diffPiece("del", before.trim()));
    box.appendChild(document.createTextNode(" "));
    box.appendChild(diffPiece("ins", after.trim()));
    return box;
  }

  ops.forEach((op, idx) => {
    if (
      op.kind !== "same" &&
      idx > 0 &&
      ops[idx - 1].kind !== "same" &&
      !/\s$/.test(ops[idx - 1].text) &&
      !/^\s/.test(op.text)
    ) {
      box.appendChild(document.createTextNode(" "));
    }
    if (op.kind !== "same") {
      box.appendChild(diffPiece(op.kind, op.text));
      return;
    }
    const parts = op.text.split(/(\s+)/);
    const count = parts.filter((x) => x.trim()).length;
    const first = idx === 0;
    const last = idx === ops.length - 1;
    if (count <= keep * 2 || (first && count <= keep) || (last && count <= keep)) {
      box.appendChild(diffPiece("same", op.text));
      return;
    }
    const lead = first ? "" : parts.slice(0, keep * 2).join("");
    const tail = last ? "" : parts.slice(-keep * 2).join("");
    if (lead) box.appendChild(diffPiece("same", lead));
    box.appendChild(el("span", "attn-gap", first ? "… " : " … "));
    if (tail) box.appendChild(diffPiece("same", tail));
  });
  return box;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fallback below */
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "true");
    area.style.position = "fixed";
    area.style.opacity = "0";
    area.style.pointerEvents = "none";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

/** One quiet 24-unit line set, drawn at a single weight. */
const ICONS = {
  back: "M19 12H5M12 19l-7-7 7-7",
  out: "M7 17 17 7M8 7h9v9",
  next: "m9 18 6-6-6-6",
  send: "M12 19V5M5 12l7-7 7 7",
  reply: "M7.9 20A9 9 0 1 0 4 16.1L2 22Z",
  turn: "M21 12a9 9 0 1 1-9-9c2.5 0 4.9 1 6.7 2.7L21 8M21 3v5h-5",
  compose:
    "M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7M18.4 2.6a2.1 2.1 0 1 1 3 3L12 15l-4 1 1-4Z",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4",
  moon: "M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z",
  check: "M20 6 9 17l-5-5",
  close: "M18 6 6 18M6 6l12 12",
  play: "M7 4.5v15l12-7.5Z",
  mark: "M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8",
};
export type IconName = keyof typeof ICONS;

export function icon(name: IconName, size = 16): SVGElement {
  const svg = svgEl("svg", {
    viewBox: "0 0 24 24",
    width: size,
    height: size,
    fill: "none",
    stroke: "currentColor",
    "stroke-width": 1.75,
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
  });
  svg.append(svgEl("path", { d: ICONS[name] }));
  return svg;
}

export function button(
  className: string,
  kids: Kid[],
  onClick?: (() => void) | null,
  label?: string,
): HTMLButtonElement {
  const node = el("button", className, ...kids);
  node.type = "button";
  if (onClick) node.addEventListener("click", onClick);
  if (label) {
    node.title = label;
    node.setAttribute("aria-label", label);
  }
  return node;
}

export function iconButton(name: IconName, label: string, onClick: () => void): HTMLButtonElement {
  return button("mc-icon", [icon(name)], onClick, label);
}
