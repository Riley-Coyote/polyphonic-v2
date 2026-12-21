const SVG_NS = "http://www.w3.org/2000/svg";

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string | null,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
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

export function clear(node: Element): void {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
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

export function formatRelativeTime(iso?: string | null): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const diffSec = Math.floor((Date.now() - ms) / 1000);
  if (diffSec < 60) return "just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 7 * 86400) return `${Math.floor(diffSec / 86400)}d ago`;
  return formatShortDate(iso);
}

export function truncateText(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen).replace(/\s+\S*$/, "")}…`;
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
 * `document.createElement` and `textContent` — ZERO `innerHTML`.
 */
export function renderSafeTextBlocks(
  text: string,
  onOpenLink: (url: string) => void,
  className = "mc-prose",
): HTMLElement {
  const wrap = el("div", className);
  const blocks = String(text ?? "")
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  for (const block of blocks) {
    if (block.startsWith("## ")) {
      wrap.appendChild(el("h4", "mc-prose-h", block.slice(3).trim()));
      continue;
    }
    if (block.startsWith("> ")) {
      const q = el("blockquote", "mc-prose-quote");
      appendInlineText(q, block.replace(/^>\s?/gm, ""), onOpenLink);
      wrap.appendChild(q);
      continue;
    }
    const p = el("p", "mc-prose-p");
    appendInlineText(p, block, onOpenLink);
    wrap.appendChild(p);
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
        const btn = el("button", "mc-inline-link", match[1]);
        btn.type = "button";
        btn.addEventListener("click", () => onOpenLink(safe));
        parent.appendChild(btn);
      } else {
        parent.appendChild(document.createTextNode(match[1]));
      }
    } else if (match[3]) {
      parent.appendChild(el("strong", undefined, match[3]));
    } else if (match[4]) {
      parent.appendChild(el("code", "mc-inline-code", match[4]));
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

export function iconExternalLink(): SVGElement {
  const svg = svgEl("svg", {
    viewBox: "0 0 16 16",
    width: 12,
    height: 12,
    fill: "none",
    stroke: "currentColor",
    "stroke-width": 1.6,
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
  });
  svg.appendChild(svgEl("path", { d: "M6 3.5H3.5v9h9V10" }));
  svg.appendChild(svgEl("path", { d: "M8.5 3.5h4v4" }));
  svg.appendChild(svgEl("path", { d: "M7 9l5.5-5.5" }));
  return svg;
}

export function iconPolyphonicRing(): SVGElement {
  const svg = svgEl("svg", {
    viewBox: "0 0 24 24",
    width: 18,
    height: 18,
    fill: "none",
    stroke: "currentColor",
    "stroke-width": 1.65,
    "aria-hidden": "true",
  });
  svg.appendChild(svgEl("circle", { cx: 12, cy: 12, r: 8.2 }));
  svg.appendChild(svgEl("circle", { cx: 12, cy: 12, r: 3.1 }));
  return svg;
}
