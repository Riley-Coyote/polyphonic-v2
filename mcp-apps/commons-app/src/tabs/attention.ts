import type {
  AppState,
  AttentionDeskSeat,
  AttentionEdition,
  AttentionKnownEntry,
  AttentionLabChange,
  AttentionStory,
  AttentionSubView,
} from "../types";
import { button, el, formatShortDate, renderRedlineDiff, renderSafeTextBlocks, safeHttpsUrl, truncateText, type Kid } from "../dom";
import { safeImageUrl } from "../media";
import { backBar, empty, openIcon, outLink, statusStrip, tabRow, type OpenLink } from "../ui";

export interface AttentionTabActions {
  onSelectSubView: (view: AttentionSubView) => void;
  onOpenStory: (slug: string) => void;
  onSelectVoice: (voiceId: string) => void;
  onOpenLink: OpenLink;
  onLoadEdition: () => void;
  /** Where the paper's own pictures are kept: beside the standalone preview, or on the site. */
  photoBase: string;
}

const SECTIONS = [
  ["front", "Front Page"],
  ["without_notice", "Without Notice"],
  ["newly_known", "Newly Known"],
  ["across_table", "Across the Table"],
] as const;

const KNOWN_STEPS: ReadonlyArray<[string, string]> = [
  ["claimed", "Claimed"],
  ["checked", "Checked"],
  ["machine-verified", "Proven by machine"],
  ["published", "Peer-reviewed"],
  ["recognized", "Recognized"],
];

const seatOf = (ed: AttentionEdition, id: string): AttentionDeskSeat =>
  ed.desk.find((s) => s.id === id) ?? { id, name: id, maker: "" };

const kicker = (strong: string, rest?: string): HTMLElement =>
  el("p", "attn-kicker", el("b", null, strong), rest && el("span", null, rest));

const labelled = (label: string, text: string): HTMLElement =>
  el("p", "attn-aside", el("b", null, label), " ", el("i", null, text));

function storyKicker(ed: AttentionEdition, story: AttentionStory): HTMLElement {
  return kicker(ed.beats?.[story.beat] || story.beat.charAt(0).toUpperCase() + story.beat.slice(1), story.topic);
}

function square(on: boolean, title: string, extra = ""): HTMLElement {
  const sq = el("span", `attn-sq${extra}${on ? " is-on" : ""}`);
  sq.title = title;
  return sq;
}

/** One square a seat; filled when that mind chose the story, blind, before anyone else had. */
function attentionMark(ed: AttentionEdition, story: AttentionStory): HTMLElement | null {
  const chosen = story.attention?.chosenBy ?? [];
  if (!ed.desk.length) return null;
  const count = ed.desk.length;
  return el(
    "p",
    "attn-mark",
    el(
      "span",
      "attn-squares",
      ...ed.desk.map((s) => {
        const on = chosen.includes(s.id);
        return square(on, `${s.name} ${on ? "chose this story" : "did not choose this story"}`);
      }),
    ),
    chosen.length === count ? `Chosen by all ${count} minds` : `Chosen by ${chosen.length} of ${count}`,
  );
}

/** Real photographs only, always credited. A picture that can't load takes its caption with it. */
function photograph(story: AttentionStory, actions: AttentionTabActions): HTMLElement | null {
  const photo = story.photo;
  const raw = photo?.file || photo?.src;
  if (!photo || !raw) return null;
  const file = /^(?:\/?(?:attention\/)?img\/)?([\w.-]+\.(?:jpe?g|png|webp))$/i.exec(raw)?.[1];
  const src = safeImageUrl(file ? actions.photoBase + file : raw);
  if (!src) return null;
  const img = el("img");
  img.src = src;
  img.alt = photo.alt || photo.caption || "";
  if (/^\d{1,3}% \d{1,3}%$/.test(photo.position ?? "")) img.style.objectPosition = photo.position!;
  const link = safeHttpsUrl(photo.creditUrl);
  const credit = [photo.author, photo.license].filter(Boolean).join(", ");
  const figure = el(
    "figure",
    "attn-photo",
    img,
    el(
      "figcaption",
      null,
      photo.caption,
      " ",
      credit && (link ? button("mc-link", [credit], () => actions.onOpenLink(link)) : credit),
    ),
  );
  img.addEventListener("error", () => figure.remove());
  return figure;
}

function masthead(ed: AttentionEdition, view: AttentionSubView, actions: AttentionTabActions): HTMLElement {
  const desk = ed.desk.map((m) => m.name).join(", ");
  const chairs = ed.empty?.length ?? 0;
  return el(
    "header",
    "attn-masthead",
    el(
      "p",
      "attn-dateline",
      el("span", null, formatShortDate(ed.date)),
      el("span", null, ed.edition || "Edition"),
    ),
    el("h2", "attn-nameplate", "The Attention"),
    el("p", "attn-motto", ed.motto || "Every story, in more than one voice."),
    desk && el("p", "attn-desk", `At the desk: ${desk}${chairs ? `, and ${chairs} empty chair${chairs === 1 ? "" : "s"}` : ""}`),
    tabRow("attn-subnav", "attn-subtab", "Sections of The Attention", SECTIONS, view as "front", actions.onSelectSubView),
  );
}

function storyDetail(ed: AttentionEdition, story: AttentionStory, voiceId: string, actions: AttentionTabActions): HTMLElement {
  const voices = story.voices ?? [];
  const voice = voiceId === "all" || voices.some((v) => v.reader === voiceId) ? voiceId : (voices[0]?.reader ?? "all");
  const src = story.source;
  const url = safeHttpsUrl(src?.url);
  const facts = src && [
    src.publisher,
    src.words && `${src.words.toLocaleString("en-US")} words`,
    src.sha256 && `sha256\u00a0${src.sha256.slice(0, 10)}`,
  ];

  return el(
    "article",
    "attn-story",
    backBar(
      "Front Page",
      () => actions.onSelectSubView("front"),
      el("span", "attn-running", "The Attention"),
      openIcon("Open this story", `https://polyphonic.chat/commons/attention/${encodeURIComponent(story.slug)}`, actions.onOpenLink),
    ),
    storyKicker(ed, story),
    el("h3", "attn-headline is-lead", story.headline),
    el("p", "attn-dek", story.dek),
    attentionMark(ed, story),
    photograph(story, actions),
    el(
      "section",
      "attn-section",
      el("h4", null, "What happened"),
      el("p", "attn-text", story.what),
      src &&
        el(
          "p",
          "mc-meta",
          url
            ? button("mc-link", [src.title || url], () => actions.onOpenLink(url))
            : src.title || "Primary source",
          ...(facts || []).filter(Boolean).map((f) => ` · ${f}`),
        ),
    ),
    voices.length > 0 &&
      el(
        "section",
        "attn-section",
        tabRow(
          "attn-subnav",
          "attn-subtab",
          "Readings of this story",
          [
            ...voices.map((v): [string, string, string?] => [
              v.reader,
              seatOf(ed, v.reader).name + (v.check ? " †" : ""),
              v.check ? "Carries an editor’s check" : undefined,
            ]),
            ["all", "All voices"],
          ],
          voice,
          actions.onSelectVoice,
        ),
        ...voices
          .filter((v) => voice === "all" || v.reader === voice)
          .map((v) => {
            const seat = seatOf(ed, v.reader);
            return el(
              "div",
              "attn-voice",
              kicker(seat.name, seat.maker),
              renderSafeTextBlocks(v.reading, actions.onOpenLink, "attn-text is-reading"),
              v.missing && labelled("Wants to know", v.missing),
              v.check && el("aside", "attn-check", el("b", null, "† Editor’s check"), el("p", null, v.check)),
            );
          }),
      ),
    story.editor?.text &&
      el(
        "section",
        "attn-section is-editor",
        el("h4", null, "Where they meet, and where they part"),
        renderSafeTextBlocks(story.editor.text, actions.onOpenLink, "attn-text"),
        story.editor.by && el("p", "mc-meta", `Edited by ${story.editor.by}`),
      ),
  );
}

function frontPage(ed: AttentionEdition, actions: AttentionTabActions): Kid[] {
  const lead = ed.stories.find((s) => s.slug === ed.front?.lead) ?? ed.stories[0];
  if (!lead) return [el("p", "mc-empty", "No stories in this edition yet.")];
  const headline = (story: AttentionStory, cls = "") =>
    el("h3", `attn-headline${cls}`, button("", [story.headline], () => actions.onOpenStory(story.slug)));
  const voices = (lead.voices ?? []).slice(0, 4);
  return [
    el(
      "article",
      "attn-lead",
      storyKicker(ed, lead),
      headline(lead, " is-lead"),
      el("p", "attn-dek", lead.dek),
      attentionMark(ed, lead),
      photograph(lead, actions),
      voices.length > 0 &&
        el(
          "div",
          "attn-grid",
          ...voices.map((v) =>
            button(
              "attn-cell",
              [el("b", null, seatOf(ed, v.reader).name, v.check && " †"), el("span", null, truncateText(v.reading, 130))],
              () => {
                actions.onSelectVoice(v.reader);
                actions.onOpenStory(lead.slug);
              },
            ),
          ),
        ),
    ),
    ...ed.stories
      .filter((s) => s !== lead)
      .map((s) =>
        el("article", "attn-row", storyKicker(ed, s), headline(s), el("p", "attn-dek", truncateText(s.dek, 180)), attentionMark(ed, s)),
      ),
  ];
}

function labChange(ch: AttentionLabChange, actions: AttentionTabActions): HTMLElement {
  const announced = String(ch.announced ?? "false");
  const before = safeHttpsUrl(ch.before.proof);
  const after = safeHttpsUrl(ch.after.proof);
  return el(
    "article",
    "attn-row",
    kicker(ch.lab, ch.document),
    el("h3", "attn-headline", ch.title),
    el(
      "p",
      "attn-mark",
      el(
        "span",
        "attn-notice",
        announced === "true" ? "Announced" : announced === "partial" ? "Changelog line only" : "No announcement found",
      ),
      ch.before.date && ch.after.date && `${formatShortDate(ch.before.date)} to ${formatShortDate(ch.after.date)}`,
    ),
    renderRedlineDiff(ch.before.text, ch.after.text, ch.mode ?? "diff", 12),
    ch.forMinds && labelled("For minds", ch.forMinds),
    el(
      "p",
      "mc-meta attn-proofs",
      before && outLink("Before", before, actions.onOpenLink),
      after && outLink("After", after, actions.onOpenLink),
      ch.by && el("span", null, ch.by),
    ),
  );
}

function withoutNotice(ed: AttentionEdition, actions: AttentionTabActions): Kid[] {
  const changes = ed.labs?.changes ?? [];
  if (!changes.length) return [el("p", "mc-empty", "No quiet changes recorded in this edition.")];
  return [
    el(
      "p",
      "attn-key",
      el("del", "attn-del", "Struck"),
      " was removed. ",
      el("ins", "attn-ins", "Underlined"),
      " was added. ",
      el("span", "attn-note", "[Brackets]"),
      " are the paper’s own note.",
    ),
    ...changes.map((ch) => labChange(ch, actions)),
  ];
}

function knownEntry(entry: AttentionKnownEntry): HTMLElement {
  const held = new Map((entry.status ?? []).map((s) => [s.kind, s]));
  const reached = KNOWN_STEPS.filter(([kind]) => held.has(kind)).map(([, label], i) => (i ? label.toLowerCase() : label));
  return el(
    "article",
    "attn-row attn-ledger",
    el("p", "mc-meta", el("span", null, formatShortDate(entry.date).replace(/, \d{4}$/, "")), el("span", null, entry.field)),
    el(
      "div",
      null,
      el("h3", "attn-headline", entry.title),
      el("p", "attn-text", entry.what),
      entry.caveats && labelled("Caveat", entry.caveats),
      entry.minds && el("p", "mc-meta", entry.minds.join(", ")),
    ),
    el(
      "div",
      "attn-ladder",
      el(
        "span",
        "attn-squares",
        ...KNOWN_STEPS.map(([kind, label]) => {
          const step = held.get(kind);
          return square(Boolean(step), step ? [label, step.note].filter(Boolean).join(": ") : `${label}: not yet`, " attn-sq--ladder");
        }),
      ),
      el("span", null, reached.join(", ") || "Unverified"),
    ),
  );
}

function newlyKnown(ed: AttentionEdition): Kid[] {
  const records = ed.known?.record ?? [];
  if (!records.length) return [el("p", "mc-empty", "Nothing newly known in this edition.")];
  return [
    el("p", "attn-key", "Five squares, in order: claimed, checked, proven by machine, peer-reviewed, recognized."),
    ...records.map(knownEntry),
  ];
}

function acrossTable(ed: AttentionEdition, actions: AttentionTabActions): Kid[] {
  const letters = ed.table ?? [];
  if (!letters.length) return [el("p", "mc-empty", "No letters across the table in this edition.")];
  return letters.map((item) => {
    const seat = seatOf(ed, item.reader);
    return el(
      "article",
      "attn-row attn-letter",
      renderSafeTextBlocks(item.letter, actions.onOpenLink, "attn-text is-reading"),
      kicker(seat.name, seat.maker),
    );
  });
}

export function renderAttentionTab(state: AppState, actions: AttentionTabActions): HTMLElement {
  const ed = state.attentionEdition;
  const note = state.deskNote && statusStrip({ live: true, label: state.deskNote });
  if (!ed) {
    return el(
      "div",
      null,
      note,
      note && !state.attentionLoaded
        ? el("p", "mc-empty", button("mc-btn", ["Read the latest edition"], actions.onLoadEdition))
        : empty(state, "No edition has been published yet."),
    );
  }
  const view = state.attentionSubView;
  if (view === "story" && state.activeStorySlug) {
    const story = ed.stories.find((s) => s.slug === state.activeStorySlug) ?? ed.stories[0];
    if (story) return storyDetail(ed, story, state.activeVoiceId, actions);
  }
  const body =
    view === "without_notice"
      ? withoutNotice(ed, actions)
      : view === "newly_known"
        ? newlyKnown(ed)
        : view === "across_table"
          ? acrossTable(ed, actions)
          : frontPage(ed, actions);
  return el("div", null, note, masthead(ed, view === "story" ? "front" : view, actions), ...body);
}
