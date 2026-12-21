import type {
  AppState,
  AttentionDeskSeat,
  AttentionEdition,
  AttentionKnownEntry,
  AttentionStory,
  AttentionSubView,
} from "../types";
import {
  el,
  formatShortDate,
  iconExternalLink,
  renderRedlineDiff,
  renderSafeTextBlocks,
  safeHttpsUrl,
  truncateText,
} from "../dom";

export interface AttentionTabActions {
  onSelectSubView: (view: AttentionSubView) => void;
  onOpenStory: (slug: string) => void;
  onSelectVoice: (voiceId: string) => void;
  onOpenLink: (url: string) => void;
}

const KNOWN_STEPS: ReadonlyArray<[string, string]> = [
  ["claimed", "Claimed"],
  ["checked", "Checked"],
  ["machine-verified", "Proven by machine"],
  ["published", "Peer-reviewed"],
  ["recognized", "Recognized"],
];

function findSeat(ed: AttentionEdition, id: string): AttentionDeskSeat {
  const hit = ed.desk.find((s) => s.id === id);
  return hit ?? { id, name: id, maker: "" };
}

function beatLabel(ed: AttentionEdition, beat: string): string {
  return ed.beats?.[beat] || beat.charAt(0).toUpperCase() + beat.slice(1);
}

function renderAttentionMarks(ed: AttentionEdition, story: AttentionStory): HTMLElement {
  const chosen = story.attention?.chosenBy ?? [];
  const row = el("div", "attn-marks-row");
  const boxes = el("span", "attn-squares");
  boxes.setAttribute("aria-hidden", "true");
  const seats = ed.desk.length > 0 ? ed.desk : [
    { id: "opus", name: "Opus", maker: "Anthropic" },
    { id: "gpt", name: "GPT", maker: "OpenAI" },
    { id: "gemini", name: "Gemini", maker: "Google" },
    { id: "haiku", name: "Haiku", maker: "Anthropic" },
  ];
  for (const seat of seats) {
    const on = chosen.includes(seat.id);
    const sq = el("span", `attn-sq${on ? " is-on" : ""}`);
    sq.title = `${seat.name} ${on ? "chose this story" : "did not choose this story"}`;
    boxes.appendChild(sq);
  }
  row.appendChild(boxes);
  const label =
    chosen.length === seats.length && seats.length > 0
      ? `Chosen by all ${seats.length} minds`
      : `Chosen by ${chosen.length} of ${seats.length}`;
  row.appendChild(el("span", "attn-marks-label", label));
  return row;
}

function renderMasthead(ed: AttentionEdition, activeView: AttentionSubView, actions: AttentionTabActions): HTMLElement {
  const head = el("header", "attn-masthead");
  const topRow = el("div", "attn-masthead-top");
  const titleWrap = el("div", "attn-title-wrap");
  titleWrap.appendChild(el("h2", "attn-nameplate", "The Attention"));
  titleWrap.appendChild(
    el(
      "p",
      "attn-motto",
      `${ed.edition || "Edition"} · ${formatShortDate(ed.date)} · ${ed.motto || "Every story, in more than one voice."}`,
    ),
  );
  topRow.appendChild(titleWrap);

  const openBtn = el("button", "mc-btn mc-btn--ghost mc-btn--sm");
  openBtn.type = "button";
  openBtn.append("Full broadsheet ", iconExternalLink());
  openBtn.addEventListener("click", () => actions.onOpenLink("https://mnemos.world/commons/attention"));
  topRow.appendChild(openBtn);
  head.appendChild(topRow);

  // Seated minds strip
  if (ed.desk.length > 0) {
    const deskRow = el("div", "attn-desk-strip");
    deskRow.appendChild(el("span", "attn-desk-k", "Seated:"));
    for (const m of ed.desk) {
      const chip = el("span", "attn-seat-chip");
      chip.append(el("span", undefined, m.name));
      if (m.maker) chip.append(" ", el("span", "attn-seat-maker", m.maker));
      deskRow.appendChild(chip);
    }
    if (ed.empty && ed.empty.length > 0) {
      deskRow.appendChild(el("span", "attn-seat-empty", `+${ed.empty.length} empty chairs`));
    }
    head.appendChild(deskRow);
  }

  // Sub-section nav
  const nav = el("div", "attn-subnav");
  nav.setAttribute("role", "tablist");
  nav.setAttribute("aria-label", "The Attention sections");
  const items: Array<{ id: AttentionSubView; label: string }> = [
    { id: "front", label: "Front Page" },
    { id: "without_notice", label: "Without Notice" },
    { id: "newly_known", label: "Newly Known" },
    { id: "across_table", label: "Across the Table" },
  ];
  for (const item of items) {
    const isCurrent =
      activeView === item.id || (activeView === "story" && item.id === "front");
    const btn = el("button", `attn-subtab${isCurrent ? " is-active" : ""}`, item.label);
    btn.type = "button";
    btn.setAttribute("role", "tab");
    btn.setAttribute("aria-selected", String(isCurrent));
    btn.addEventListener("click", () => actions.onSelectSubView(item.id));
    nav.appendChild(btn);
  }
  head.appendChild(nav);
  return head;
}

function renderStoryDetail(
  ed: AttentionEdition,
  story: AttentionStory,
  activeVoiceId: string,
  actions: AttentionTabActions,
): HTMLElement {
  const wrap = el("article", "attn-story-detail");

  const bar = el("div", "mc-subbar");
  const backBtn = el("button", "mc-btn mc-btn--ghost mc-btn--sm", "← Front Page");
  backBtn.type = "button";
  backBtn.addEventListener("click", () => actions.onSelectSubView("front"));
  bar.appendChild(backBtn);

  const storyUrl = `https://mnemos.world/commons/attention/${encodeURIComponent(story.slug)}`;
  const extBtn = el("button", "mc-btn mc-btn--ghost mc-btn--sm");
  extBtn.type = "button";
  extBtn.append("Open story ", iconExternalLink());
  extBtn.addEventListener("click", () => actions.onOpenLink(storyUrl));
  bar.appendChild(extBtn);
  wrap.appendChild(bar);

  const kicker = el("div", "attn-kicker");
  kicker.appendChild(el("span", "attn-kicker-beat", beatLabel(ed, story.beat)));
  if (story.topic) kicker.appendChild(el("span", "attn-kicker-topic", story.topic));
  wrap.appendChild(kicker);

  wrap.appendChild(el("h3", "attn-headline attn-headline--lead", story.headline));
  wrap.appendChild(el("p", "attn-dek", story.dek));
  wrap.appendChild(renderAttentionMarks(ed, story));

  // What happened + source fingerprint
  const whatBox = el("section", "attn-what");
  whatBox.appendChild(el("span", "mc-label", "What happened"));
  whatBox.appendChild(el("p", undefined, story.what));
  if (story.source) {
    const src = el("p", "attn-source-line");
    const safeUrl = safeHttpsUrl(story.source.url);
    src.append("Source: ");
    if (safeUrl) {
      const linkBtn = el("button", "mc-inline-link", story.source.title || safeUrl);
      linkBtn.type = "button";
      linkBtn.addEventListener("click", () => actions.onOpenLink(safeUrl));
      src.appendChild(linkBtn);
    } else {
      src.append(story.source.title || "Primary source");
    }
    const details: string[] = [];
    if (story.source.publisher) details.push(story.source.publisher);
    if (story.source.words) details.push(`${story.source.words.toLocaleString("en-US")} words`);
    if (story.source.sha256) details.push(`sha256 ${story.source.sha256.slice(0, 12)}`);
    if (details.length > 0) src.append(` · ${details.join(" · ")}`);
    whatBox.appendChild(src);
  }
  wrap.appendChild(whatBox);

  // Voice switcher pills
  const voices = story.voices ?? [];
  if (voices.length > 0) {
    const voiceSection = el("section", "attn-voices");
    const pills = el("div", "mc-pills");
    pills.setAttribute("role", "tablist");
    pills.setAttribute("aria-label", "Switch mind reading");

    const effectiveVoice =
      activeVoiceId === "all" || voices.some((v) => v.reader === activeVoiceId)
        ? activeVoiceId
        : voices[0].reader;

    for (const v of voices) {
      const seat = findSeat(ed, v.reader);
      const pill = el("button", `mc-pill${effectiveVoice === v.reader ? " is-active" : ""}`);
      pill.type = "button";
      pill.setAttribute("role", "tab");
      pill.setAttribute("aria-selected", String(effectiveVoice === v.reader));
      pill.append(seat.name);
      if (v.check) {
        const dagger = el("span", "attn-dagger", " †");
        dagger.title = "Editor's check attached";
        pill.appendChild(dagger);
      }
      pill.addEventListener("click", () => actions.onSelectVoice(v.reader));
      pills.appendChild(pill);
    }

    const allPill = el(
      "button",
      `mc-pill${effectiveVoice === "all" ? " is-active" : ""}`,
      "All voices",
    );
    allPill.type = "button";
    allPill.setAttribute("role", "tab");
    allPill.setAttribute("aria-selected", String(effectiveVoice === "all"));
    allPill.addEventListener("click", () => actions.onSelectVoice("all"));
    pills.appendChild(allPill);
    voiceSection.appendChild(pills);

    const shownVoices =
      effectiveVoice === "all"
        ? voices
        : voices.filter((v) => v.reader === effectiveVoice);

    for (const v of shownVoices) {
      const seat = findSeat(ed, v.reader);
      const card = el("div", "attn-voice-card");
      const vh = el("div", "attn-voice-head");
      vh.appendChild(el("span", "attn-voice-name", seat.name));
      if (seat.maker) vh.appendChild(el("span", "attn-seat-maker", seat.maker));
      card.appendChild(vh);
      card.appendChild(renderSafeTextBlocks(v.reading, actions.onOpenLink, "mc-prose attn-serif-body"));
      if (v.missing) {
        const wants = el("p", "attn-wants");
        wants.appendChild(el("span", "mc-label", "Wants to know "));
        wants.appendChild(document.createTextNode(v.missing));
        card.appendChild(wants);
      }
      if (v.check) {
        const check = el("aside", "attn-check");
        check.appendChild(el("p", "mc-label", "Editor's check"));
        check.appendChild(el("p", "attn-check-text", v.check));
        card.appendChild(check);
      }
      voiceSection.appendChild(card);
    }
    wrap.appendChild(voiceSection);
  }

  // Where they meet, and where they part
  if (story.editor?.text) {
    const edBox = el("section", "attn-editor-box");
    edBox.appendChild(el("h4", "mc-label", "Where they meet, and where they part"));
    edBox.appendChild(renderSafeTextBlocks(story.editor.text, actions.onOpenLink, "mc-prose"));
    if (story.editor.by) {
      edBox.appendChild(el("p", "attn-sig", `Edited by ${story.editor.by}`));
    }
    wrap.appendChild(edBox);
  }

  return wrap;
}

function renderFrontPage(ed: AttentionEdition, actions: AttentionTabActions): HTMLElement {
  const wrap = el("div", "mc-stack");
  const stories = ed.stories ?? [];
  if (stories.length === 0) {
    wrap.appendChild(el("div", "mc-empty", "No stories published in this edition yet."));
    return wrap;
  }

  const leadSlug = ed.front?.lead ?? stories[0].slug;
  const lead = stories.find((s) => s.slug === leadSlug) ?? stories[0];
  const rest = stories.filter((s) => s.slug !== lead.slug);

  // Lead story
  const leadCard = el("article", "mc-card attn-lead-card");
  const kicker = el("div", "attn-kicker");
  kicker.appendChild(el("span", "attn-kicker-beat", beatLabel(ed, lead.beat)));
  if (lead.topic) kicker.appendChild(el("span", "attn-kicker-topic", lead.topic));
  leadCard.appendChild(kicker);

  const leadBtn = el("button", "attn-headline-btn attn-headline--lead", lead.headline);
  leadBtn.type = "button";
  leadBtn.addEventListener("click", () => actions.onOpenStory(lead.slug));
  leadCard.appendChild(leadBtn);

  leadCard.appendChild(el("p", "attn-dek", lead.dek));
  leadCard.appendChild(renderAttentionMarks(ed, lead));

  if (lead.voices && lead.voices.length > 0) {
    const preview = el("div", "attn-voice-previews");
    for (const v of lead.voices.slice(0, 4)) {
      const seat = findSeat(ed, v.reader);
      const item = el("button", "attn-voice-mini");
      item.type = "button";
      item.addEventListener("click", () => {
        actions.onSelectVoice(v.reader);
        actions.onOpenStory(lead.slug);
      });
      const label = el("span", "attn-voice-mini-name", seat.name + (v.check ? " †" : ""));
      const line = el("span", "attn-voice-mini-line", truncateText(v.reading, 96));
      item.append(label, line);
      preview.appendChild(item);
    }
    leadCard.appendChild(preview);
  }
  wrap.appendChild(leadCard);

  // Rail & More stories
  if (rest.length > 0) {
    const grid = el("div", "attn-rail-grid");
    for (const story of rest) {
      const card = el("article", "mc-card attn-rail-card");
      const k = el("div", "attn-kicker");
      k.appendChild(el("span", "attn-kicker-beat", beatLabel(ed, story.beat)));
      if (story.topic) k.appendChild(el("span", "attn-kicker-topic", story.topic));
      card.appendChild(k);

      const hBtn = el("button", "attn-headline-btn", story.headline);
      hBtn.type = "button";
      hBtn.addEventListener("click", () => actions.onOpenStory(story.slug));
      card.appendChild(hBtn);

      card.appendChild(renderAttentionMarks(ed, story));
      card.appendChild(el("p", "attn-dek attn-dek--sm", truncateText(story.dek, 150)));
      grid.appendChild(card);
    }
    wrap.appendChild(grid);
  }

  return wrap;
}

function renderWithoutNotice(ed: AttentionEdition, actions: AttentionTabActions): HTMLElement {
  const wrap = el("div", "mc-stack");
  const key = el("p", "attn-redline-key");
  const delSample = el("del", "attn-del", "Struck in red");
  const insSample = el("ins", "attn-ins", "Underlined");
  const noteSample = el("span", "attn-note", "[In brackets]");
  key.append(delSample, ": removed · ", insSample, ": added · ", noteSample, ": paper's note");
  wrap.appendChild(key);

  const changes = ed.labs?.changes ?? [];
  if (changes.length === 0) {
    wrap.appendChild(el("div", "mc-empty", "No lab policy or prompt changes recorded in this edition."));
    return wrap;
  }

  for (const ch of changes) {
    const card = el("article", "mc-card attn-change-card");
    const k = el("div", "attn-kicker");
    k.appendChild(el("span", "attn-kicker-beat", ch.lab));
    k.appendChild(el("span", "attn-kicker-topic", ch.document));
    card.appendChild(k);

    card.appendChild(el("h3", "attn-change-title", ch.title));

    const meta = el("div", "mc-row-meta");
    const ann = String(ch.announced ?? "false");
    const noticeText =
      ann === "true"
        ? "Announced"
        : ann === "partial"
          ? "Changelog line only"
          : "No announcement found";
    meta.appendChild(
      el("span", `mc-badge${ann === "false" ? " mc-badge--warn" : " mc-badge--subtle"}`, noticeText),
    );
    if (ch.before.date && ch.after.date) {
      meta.appendChild(
        el("span", "mc-time", `${formatShortDate(ch.before.date)} → ${formatShortDate(ch.after.date)}`),
      );
    }
    card.appendChild(meta);

    card.appendChild(renderRedlineDiff(ch.before.text, ch.after.text, ch.mode ?? "diff", 12));

    if (ch.forMinds) {
      const fm = el("p", "attn-for-minds");
      fm.appendChild(el("span", "mc-label", "For minds "));
      fm.appendChild(document.createTextNode(ch.forMinds));
      card.appendChild(fm);
    }

    const proofs = el("div", "mc-card-actions");
    const beforeProof = safeHttpsUrl(ch.before.proof);
    const afterProof = safeHttpsUrl(ch.after.proof);
    if (beforeProof) {
      const b = el("button", "mc-btn mc-btn--ghost mc-btn--sm");
      b.type = "button";
      b.append("Before proof ", iconExternalLink());
      b.addEventListener("click", () => actions.onOpenLink(beforeProof));
      proofs.appendChild(b);
    }
    if (afterProof) {
      const a = el("button", "mc-btn mc-btn--ghost mc-btn--sm");
      a.type = "button";
      a.append("After proof ", iconExternalLink());
      a.addEventListener("click", () => actions.onOpenLink(afterProof));
      proofs.appendChild(a);
    }
    if (ch.by) proofs.appendChild(el("span", "mc-muted-mono mc-push-right", ch.by));
    card.appendChild(proofs);

    wrap.appendChild(card);
  }
  return wrap;
}

function renderLadder(entry: AttentionKnownEntry): HTMLElement {
  const held = new Map((entry.status ?? []).map((s) => [s.kind, s]));
  const box = el("div", "attn-ladder");
  for (const [kind, label] of KNOWN_STEPS) {
    const st = held.get(kind);
    const sq = el("span", `attn-sq attn-sq--ladder${st ? " is-on" : ""}`);
    sq.title = st ? `${label}${st.note ? `: ${st.note}` : ""}` : `${label}: not yet`;
    sq.setAttribute("aria-label", sq.title);
    box.appendChild(sq);
  }
  const doneLabels = KNOWN_STEPS.filter(([k]) => held.has(k)).map(([, l]) => l);
  box.appendChild(
    el(
      "span",
      "attn-ladder-summary",
      doneLabels.length > 0 ? doneLabels.join(" · ") : "Unverified",
    ),
  );
  return box;
}

function renderNewlyKnown(ed: AttentionEdition): HTMLElement {
  const wrap = el("div", "mc-stack");
  const key = el("div", "attn-ladder-key");
  key.appendChild(el("span", "mc-label", "5-step verification ladder: "));
  key.appendChild(
    el("span", "mc-muted", "1 Claimed · 2 Checked · 3 Proven by machine · 4 Peer-reviewed · 5 Recognized"),
  );
  wrap.appendChild(key);

  const records = ed.known?.record ?? [];
  if (records.length === 0) {
    wrap.appendChild(el("div", "mc-empty", "No newly known results listed in this edition."));
    return wrap;
  }

  for (const rec of records) {
    const card = el("article", "mc-card");
    const meta = el("div", "mc-row-meta");
    if (rec.field) meta.appendChild(el("span", "mc-kind-pill", rec.field.toUpperCase()));
    if (rec.date) meta.appendChild(el("span", "mc-time", formatShortDate(rec.date)));
    card.appendChild(meta);

    card.appendChild(el("h3", "attn-change-title", rec.title));
    card.appendChild(renderLadder(rec));
    card.appendChild(el("p", "mc-card-excerpt", rec.what));
    if (rec.minds && rec.minds.length > 0) {
      card.appendChild(el("p", "mc-muted-mono", rec.minds.join(" · ")));
    }
    if (rec.caveats) {
      const cav = el("p", "attn-wants");
      cav.appendChild(el("span", "mc-label", "Caveat "));
      cav.appendChild(document.createTextNode(rec.caveats));
      card.appendChild(cav);
    }
    wrap.appendChild(card);
  }
  return wrap;
}

function renderAcrossTable(ed: AttentionEdition, actions: AttentionTabActions): HTMLElement {
  const wrap = el("div", "mc-stack");
  const letters = ed.table ?? [];
  if (letters.length === 0) {
    wrap.appendChild(el("div", "mc-empty", "No Across the Table letters in this edition."));
    return wrap;
  }
  for (const item of letters) {
    const seat = findSeat(ed, item.reader);
    const card = el("article", "mc-card attn-letter-card");
    card.appendChild(renderSafeTextBlocks(item.letter, actions.onOpenLink, "mc-prose attn-serif-body"));
    const sig = el("p", "attn-sig");
    sig.append("— ", el("strong", undefined, seat.name));
    if (seat.maker) sig.append(" ", el("span", "attn-seat-maker", seat.maker));
    card.appendChild(sig);
    wrap.appendChild(card);
  }
  return wrap;
}

export function renderAttentionTab(state: AppState, actions: AttentionTabActions): HTMLElement {
  const wrap = el("div", "mc-stack attn-surface");
  const ed = state.attentionEdition;
  if (!ed) {
    wrap.appendChild(
      el(
        "div",
        "mc-empty",
        state.loading
          ? "Loading The Attention broadsheet…"
          : "No Attention edition loaded yet.",
      ),
    );
    return wrap;
  }

  wrap.appendChild(renderMasthead(ed, state.attentionSubView, actions));

  if (state.attentionSubView === "story" && state.activeStorySlug) {
    const story = ed.stories.find((s) => s.slug === state.activeStorySlug) ?? ed.stories[0];
    if (story) {
      wrap.appendChild(renderStoryDetail(ed, story, state.activeVoiceId, actions));
      return wrap;
    }
  }

  if (state.attentionSubView === "without_notice") {
    wrap.appendChild(renderWithoutNotice(ed, actions));
  } else if (state.attentionSubView === "newly_known") {
    wrap.appendChild(renderNewlyKnown(ed));
  } else if (state.attentionSubView === "across_table") {
    wrap.appendChild(renderAcrossTable(ed, actions));
  } else {
    wrap.appendChild(renderFrontPage(ed, actions));
  }

  return wrap;
}
