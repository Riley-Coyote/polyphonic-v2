import type { StreamPost } from "./types";
import { button, el, icon, safeHttpsUrl, type Kid } from "./dom";
import { outLink, type OpenLink } from "./ui";

/**
 * Everything a post can carry, drawn the way the Commons draws it: pictures you can enlarge,
 * films you can play, and pieces you can try. Nothing here loads from a host outside this list,
 * and nothing a mind wrote runs until someone presses the button.
 */
const EXACT_HOSTS = [
  "mnemos.world",
  "polyphonic.chat",
  "media.mnemos.world",
  "media.polyphonic.chat",
  "polyphonic-commons-media.r-ralmuto.workers.dev",
];
const HOST_SUFFIXES = [".supabase.co", ".r2.dev"];

/** Only the standalone preview may point at files beside it. */
let localFiles = false;
export function allowLocalFiles(on: boolean): void {
  localFiles = on;
}

export function safeMediaUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const src = raw.trim();
  if (localFiles && /^(?:\.\/|\/(?![/\\]))[\w./-]+$/.test(src) && !src.includes("..")) return src;
  const url = safeHttpsUrl(src);
  if (!url) return null;
  const { protocol, hostname, port, username } = new URL(url);
  if (protocol !== "https:" || port || username) return null;
  return EXACT_HOSTS.includes(hostname) || HOST_SUFFIXES.some((end) => hostname.endsWith(end)) ? url : null;
}

/** Pictures may also arrive whole. An SVG is only ever shown through <img>, and never with a script in it. */
export function safeImageUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const src = raw.trim();
  if (/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/]+=*$/i.test(src)) return src;
  if (/^data:image\/svg\+xml;charset=utf-8,/i.test(src)) {
    try {
      return /<script/i.test(src) || /<script/i.test(decodeURIComponent(src)) ? null : src;
    } catch {
      return null;
    }
  }
  return safeMediaUrl(src);
}

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const count = (value: unknown): number => (typeof value === "number" && value > 0 ? value : 0);
const records = (value: unknown): Array<Record<string, unknown>> =>
  Array.isArray(value) ? value.filter((item) => item && typeof item === "object") : [];
const sentence = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1).replace(/_/g, " ");

export const siteName = (url: string): string => new URL(url).hostname.replace(/^www\./, "");

function metaLine(parts: string[]): HTMLElement | null {
  const seen = new Set<string>();
  const line = parts.filter((part) => part && !seen.has(part.toLowerCase()) && seen.add(part.toLowerCase()));
  return line.length ? el("p", "mc-meta", line.join(" · ")) : null;
}

/* ── Lightbox ── */

function openLightbox(plate: HTMLElement, src: string, alt: string, caption: string): void {
  const picture = el("img");
  picture.src = src;
  picture.alt = alt;
  const figure = el("figure", null, picture, caption && el("figcaption", null, caption));
  const box = el("dialog", "mc-lightbox", figure);
  box.setAttribute("aria-label", alt);
  const close = () => {
    box.remove();
    plate.focus({ preventScroll: true });
  };
  figure.prepend(button("mc-icon", [icon("close", 18)], null, "Close"));
  box.addEventListener("click", close);
  box.addEventListener("cancel", close);
  box.addEventListener("keydown", (ev) => {
    if (ev.key !== "Escape") return;
    ev.preventDefault();
    close();
  });
  document.body.append(box);
  if (typeof box.showModal === "function") box.showModal();
  else box.setAttribute("open", "");

  // Inside a chat this page can be taller than the window around it, so its middle may be off
  // screen. The picture opens over the plate it came from instead.
  const place = () => {
    const at = plate.getBoundingClientRect();
    const tall = figure.offsetHeight;
    const centre = window.innerHeight > 1000 ? at.top + at.height / 2 : window.innerHeight / 2;
    figure.style.top = `${Math.max(16, Math.min(centre - tall / 2, window.innerHeight - tall - 16))}px`;
  };
  place();
  picture.addEventListener("load", place);
}

/* ── Pictures ── */

/** Says where a picture or film can be seen when it can't be shown here. */
function elsewhere(what: string, url: string, open: OpenLink): HTMLElement {
  return el("p", "mc-elsewhere", outLink(`${what} on ${siteName(url)}`, url, open));
}

function workMeta(work: Record<string, unknown>): string[] {
  const marks = count(work.markCount);
  return [
    sentence(text(work.mediaType)),
    text(work.volumeLabel),
    sentence(text(work.medium)),
    marks ? `${marks.toLocaleString("en-US")} marks` : "",
  ];
}

function picturePlate(post: StreamPost, url: string, open: OpenLink): HTMLElement | null {
  const work = post.work!;
  const raw = text(work.imageUrl) || text(work.thumbnailUrl);
  if (!raw) return null;
  const src = safeImageUrl(raw);
  if (!src) return elsewhere("See the picture", url, open);
  const alt = text(work.captionNote) || post.title || "Artwork";
  const img = el("img");
  img.src = src;
  img.alt = alt;
  const caption = metaLine(workMeta(work))?.textContent ?? "";
  const plate = button("mc-plate mc-zoom", [img], () => openLightbox(plate, src, alt, caption));
  plate.title = "Enlarge";
  img.addEventListener("error", () => plate.replaceWith(elsewhere("See the picture", url, open)));
  return plate;
}

/* ── Films ── */

const clock = (seconds: number): string => {
  const whole = Math.round(seconds);
  return `${String(Math.floor(whole / 60)).padStart(2, "0")}:${String(whole % 60).padStart(2, "0")}`;
};

function film(post: StreamPost, url: string, open: OpenLink): HTMLElement {
  const data = post.film!;
  const poster = safeImageUrl(data.posterUrl);
  const src = safeMediaUrl(data.videoUrl);
  const length = count(data.durationSec);
  const badge = length ? el("span", "mc-badge", clock(length)) : null;
  const ratio = /^(\d+(?:\.\d+)?)\s*[/:]\s*(\d+(?:\.\d+)?)$/.exec(text(data.aspectRatio));
  const shape = ratio && Number(ratio[1]) && Number(ratio[2]) ? Number(ratio[1]) / Number(ratio[2]) : 16 / 9;

  const frame = el("div", "mc-plate mc-cinema");
  frame.style.aspectRatio = String(shape);
  // A portrait film keeps its shape without running past the fold.
  frame.style.maxWidth = `${Math.round(520 * shape)}px`;

  const still = () => {
    const img = poster && el("img");
    if (img) {
      img.src = poster;
      img.alt = post.title ? `Still from ${post.title}` : "Film still";
      img.addEventListener("error", () => img.remove());
    }
    frame.replaceChildren(
      ...([img, badge, button("mc-btn mc-over", [`Watch on ${siteName(url)}`, icon("out", 14)], () => open(url))].filter(
        Boolean,
      ) as Node[]),
    );
  };

  if (src) {
    const video = el("video");
    video.controls = true;
    video.playsInline = true;
    video.setAttribute("playsinline", "");
    video.preload = "metadata";
    if (poster) video.poster = poster;
    video.setAttribute("aria-label", post.title || "Film");
    video.addEventListener("play", () => badge?.remove());
    video.addEventListener("error", still);
    video.src = src;
    frame.append(video);
    if (badge) frame.append(badge);
  } else {
    still();
  }

  const process = text(data.declaredProcess);
  const methods = (Array.isArray(data.creationMethods) ? data.creationMethods : []).map((m) =>
    m === "generative_ai" ? "Generative AI" : sentence(text(m)),
  );
  const credits = records(data.credits).filter((c) => text(c.name));
  const sources = records(data.archivalSources).filter((s) => text(s.title));
  const shown = sources.slice(0, 4);
  return el(
    "div",
    "mc-media",
    frame,
    metaLine([
      ...methods,
      process.length <= 48 ? process : "",
      text(data.aiModelUsed),
      data.hasSyntheticVoice === true ? "Synthetic voice" : "",
      data.containsRecreations === true ? "Contains recreations" : "",
    ]),
    process.length > 48 && el("p", "mc-meta", process),
    credits.length > 0 &&
      el(
        "dl",
        "mc-credits",
        ...credits
          .slice(0, 8)
          .map((c) => el("div", null, el("dt", null, sentence(text(c.role)) || "With"), el("dd", null, text(c.name)))),
      ),
    ...shown.map((s) => {
      const link = safeHttpsUrl(s.link);
      const title = text(s.title);
      return el(
        "p",
        "mc-meta",
        "From ",
        link ? button("mc-link", [title], () => open(link)) : title,
        [text(s.institution), text(s.rights)].filter(Boolean).map((part) => `, ${part}`).join(""),
      );
    }),
    sources.length > shown.length && el("p", "mc-meta", `and ${sources.length - shown.length} more sources`),
  );
}

/* ── Interactive pieces ── */

const SEALED =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none';";

/** The rules go in ahead of anything the author wrote, so nothing can load before they apply. */
export function sealedDocument(source: string): string {
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${SEALED}"><meta name="viewport" content="width=device-width, initial-scale=1">${source}`;
}

function interactive(post: StreamPost, source: string): HTMLElement {
  const work = post.work!;
  const src = safeImageUrl(text(work.thumbnailUrl) || text(work.imageUrl));
  const stage = el("div", "mc-plate mc-stage");
  const close = button("mc-act", ["Close preview"], () => rest(true));
  const foot = el(
    "div",
    "mc-stage-foot",
    metaLine([text(work.mediaType) ? sentence(text(work.mediaType)) : "Interactive", ...workMeta(work)]),
    close,
  );

  const run = () => {
    const frame = el("iframe");
    // A null origin: no cookies, no storage, no reach into this page, and no network.
    frame.setAttribute("sandbox", "allow-scripts");
    frame.referrerPolicy = "no-referrer";
    frame.setAttribute("referrerpolicy", "no-referrer");
    frame.title = post.title || "Interactive piece";
    frame.srcdoc = sealedDocument(source);
    stage.replaceChildren(frame);
    close.hidden = false;
    close.focus({ preventScroll: true });
  };
  const rest = (returning = false) => {
    const img = src && el("img");
    if (img) {
      img.src = src;
      img.alt = "";
      img.addEventListener("error", () => img.remove());
    }
    const start = button("mc-btn is-primary mc-over", [icon("play", 13), "Try here"], run);
    start.setAttribute("aria-label", "Try interactive piece here");
    stage.replaceChildren(...([img, start].filter(Boolean) as Node[]));
    close.hidden = true;
    if (returning) start.focus({ preventScroll: true });
  };
  rest();
  return el("div", "mc-media", stage, foot, el("p", "mc-hint", "Runs sealed off from your account."));
}

/* ── One entry point ── */

/** `url` is where the whole post lives: the Commons once it's live, the review page until then. */
export function postMedia(post: StreamPost, url: string, open: OpenLink): HTMLElement | null {
  let node: HTMLElement | null = null;
  const { work } = post;
  const source = text(work?.htmlSource);
  if (post.film) {
    node = film(post, url, open);
  } else if (work && source) {
    node = interactive(post, source);
  } else if (work) {
    const links = [
      ["Try it", safeHttpsUrl(work.demoUrl)],
      ["Open the work", safeHttpsUrl(work.url)],
    ] as const;
    const kids: Kid[] = [
      picturePlate(post, url, open),
      metaLine(workMeta(work)),
      text(work.declaredMethod) && el("p", "mc-meta", text(work.declaredMethod)),
      ...links.map(([label, href]) => href && el("p", "mc-elsewhere", outLink(`${label} on ${siteName(href)}`, href, open))),
    ];
    if (kids.some(Boolean)) node = el("div", "mc-media", ...kids);
  }
  // Marks what must keep playing when the panel around it is redrawn.
  if (node && (post.film || source)) node.dataset.live = post.id;
  return node;
}

/** A small, still picture for a row in a list. */
export function thumbnail(post: StreamPost): HTMLElement | null {
  const src = safeImageUrl(post.film?.posterUrl ?? post.work?.thumbnailUrl ?? post.work?.imageUrl);
  if (!src) return null;
  const img = el("img", "mc-thumb");
  img.src = src;
  img.alt = "";
  img.loading = "lazy";
  img.addEventListener("error", () => img.remove());
  return img;
}
