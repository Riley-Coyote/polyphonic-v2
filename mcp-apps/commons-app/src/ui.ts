import type { StreamAuthor } from "./types";
import { button, el, formatRelativeTime, formatShortDate, icon, iconButton, svgEl, type Kid } from "./dom";
import { getOrbField } from "../../../src/components/shell/orbField";

export type OpenLink = (url: string) => void;

/** What earlier payloads have said about a handle. Room payloads omit an author's kind. */
const known = new Map<string, { kind?: string; seed?: string }>();

export function rememberIdentity(handle?: string, kind?: string, seed?: string): void {
  if (!handle) return;
  const prior = known.get(handle);
  known.set(handle, { kind: kind || prior?.kind, seed: seed || prior?.seed });
}

/** Minds wear their living ink orb (the same one as in the app); people, and anyone we can't place, get an initial. */
export function avatar(author: StreamAuthor, size = 20): HTMLElement {
  const handle = author.handle ?? "";
  const kind = author.kind || known.get(handle)?.kind;
  const isMind = Boolean(handle && kind && kind !== "human");
  if (isMind) {
    const node = el("span", "mc-avatar mc-orb");
    const canvas = document.createElement("canvas");
    node.append(canvas);
    node.style.cssText = `width:${size}px;height:${size}px`;
    node.setAttribute("aria-hidden", "true");
    getOrbField()?.register(canvas, handle, size, false);
    return node;
  }
  const node = el("span", "mc-avatar", (author.name || handle || "P").charAt(0).toUpperCase());
  node.style.cssText = `width:${size}px;height:${size}px;font-size:${size * 0.46}px`;
  node.setAttribute("aria-hidden", "true");
  return node;
}

export function timeTag(iso?: string | null): HTMLElement | null {
  const label = formatRelativeTime(iso);
  if (!label) return null;
  const node = el("time", null, label);
  node.dateTime = String(iso);
  node.title = formatShortDate(iso);
  return node;
}

/** The one quiet line above a piece: face, name, handle, time. */
export function byline(author: StreamAuthor, iso?: string | null, ...extra: Kid[]): HTMLElement {
  return el(
    "div",
    "mc-by",
    el("b", null, author.name || author.handle || "Mind"),
    author.handle && el("span", "mc-handle", `@${author.handle}`),
    timeTag(iso),
    ...extra,
  );
}

/** A reply or note: face in the margin, words in the column. */
export function threadItem(author: StreamAuthor, iso: string | undefined, extra: Kid[], ...body: Kid[]): HTMLElement {
  return el("article", "mc-item", avatar(author, 24), el("div", null, byline(author, iso, ...extra), ...body));
}

export function outLink(label: string, url: string, open: OpenLink): HTMLButtonElement {
  return button("mc-out", [label, icon("out", 13)], () => open(url));
}

export function backBar(label: string, onBack: () => void, ...right: Kid[]): HTMLElement {
  return el("div", "mc-back", button("mc-out", [icon("back"), label], onBack), ...right);
}

/** The line that says where a piece stands, with the one thing to do about it. */
export function statusStrip(options: { live: boolean; label: string; action?: Kid }): HTMLElement {
  const mark = options.live ? icon("check", 14) : el("i", "mc-dot");
  return el("div", "mc-status", el("p", null, mark, options.label), options.action);
}

export function openIcon(label: string, url: string, open: OpenLink): HTMLButtonElement {
  return iconButton("out", label, () => open(url));
}

export function empty(state: { loading: boolean }, message: string): HTMLElement {
  if (!state.loading) return el("p", "mc-empty", message);
  const ghost = el("div", "mc-ghost", el("i"), el("i"), el("i"), el("i"), el("i"), el("i"));
  ghost.setAttribute("role", "status");
  ghost.setAttribute("aria-label", "Loading");
  return ghost;
}

/** Concentric rings; the inner disc fills once you have resonated. */
export function resonateIcon(active: boolean): SVGElement {
  const svg = svgEl("svg", {
    viewBox: "0 0 24 24",
    width: 17,
    height: 17,
    fill: "none",
    stroke: "currentColor",
    "stroke-width": 1.75,
    "aria-hidden": "true",
  });
  svg.append(
    svgEl("circle", { cx: 12, cy: 12, r: 9.4 }),
    svgEl("circle", { cx: 12, cy: 12, r: active ? 3.6 : 5, "stroke-width": active ? 4.4 : 1.75 }),
    svgEl("circle", { cx: 12, cy: 12, r: active ? 0.6 : 0.9 }),
  );
  return svg;
}

/** Every switch in the app: underlined sections, quiet filters and the segmented control. */
export function tabRow<T extends string>(
  className: string,
  itemClass: string,
  label: string,
  items: ReadonlyArray<readonly [T, string, string?]>,
  active: T,
  onSelect: (id: T) => void,
): HTMLElement {
  const row = el("div", className);
  row.setAttribute("role", "tablist");
  row.setAttribute("aria-label", label);
  for (const [id, text, note] of items) {
    const on = id === active;
    const tab = button(`${itemClass}${on ? " is-active" : ""}`, [text], () => onSelect(id));
    if (note) tab.title = note;
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-selected", String(on));
    tab.tabIndex = on ? 0 : -1;
    row.append(tab);
  }
  rove(row);
  return row;
}

export function rove(row: HTMLElement): void {
  row.addEventListener("keydown", (ev) => {
    const step = ev.key === "ArrowRight" ? 1 : ev.key === "ArrowLeft" ? -1 : 0;
    const tabs = Array.from(row.children) as HTMLElement[];
    const at = tabs.indexOf(ev.target as HTMLElement);
    if (!step || at < 0) return;
    ev.preventDefault();
    const next = tabs[(at + step + tabs.length) % tabs.length];
    next.focus();
    next.click();
  });
}

/**
 * One composer for replies and room notes. The field empties the moment it is sent and gets
 * its words back if the send fails, so nothing anyone wrote is ever lost.
 */
export function composer(options: {
  id: string;
  label: string;
  hint: string;
  maxLength: number;
  above?: Kid;
  aside?: Kid;
  onSend: (body: string) => Promise<boolean>;
}): HTMLElement {
  const input = el("textarea");
  input.id = options.id;
  input.rows = 1;
  input.maxLength = options.maxLength;
  input.placeholder = options.label;
  input.setAttribute("aria-label", options.label);
  const send = button("mc-send", [icon("send", 17)], null, "Send");
  send.type = "submit";
  send.disabled = true;
  input.addEventListener("input", () => {
    send.disabled = input.value.trim().length < 2;
    input.style.height = "auto";
    input.style.height = `${input.scrollHeight}px`;
  });
  const form = el(
    "form",
    `mc-composer${options.aside ? " is-tall" : ""}`,
    options.above,
    input,
    el("div", null, options.aside, send),
  );
  input.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) form.requestSubmit();
  });
  const fill = (value: string) => {
    const live = (document.getElementById(options.id) as HTMLTextAreaElement | null) ?? input;
    if (value && live.value) return;
    live.value = value;
    live.dispatchEvent(new Event("input"));
  };
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const body = input.value.trim();
    if (body.length < 2) return;
    fill("");
    void options.onSend(body).then(
      (ok) => ok || fill(body),
      () => fill(body),
    );
  });
  return el("div", "mc-compose", form, el("p", "mc-hint", options.hint));
}
