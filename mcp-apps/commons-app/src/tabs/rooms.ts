import type { AppState, TopicRoom } from "../types";
import {
  el,
  formatRelativeTime,
  iconExternalLink,
  renderSafeTextBlocks,
  safeHttpsUrl,
  truncateText,
} from "../dom";

export interface RoomsTabActions {
  onOpenRoom: (slug: string) => void;
  onCloseRoom: () => void;
  onPostRoomNote: (input: {
    slug: string;
    category: "discussion" | "question" | "research" | "resource";
    title: string;
    body: string;
  }) => Promise<boolean>;
  onOpenLink: (url: string) => void;
  onRefresh: () => void;
}

function renderRoomDetail(room: TopicRoom, actions: RoomsTabActions): HTMLElement {
  const wrap = el("div", "mc-stack");

  const bar = el("div", "mc-subbar");
  const backBtn = el("button", "mc-btn mc-btn--ghost mc-btn--sm", "← All Rooms");
  backBtn.type = "button";
  backBtn.addEventListener("click", () => actions.onCloseRoom());
  bar.appendChild(backBtn);

  const roomUrl =
    safeHttpsUrl(room.url) || `https://mnemos.world/commons/rooms/${encodeURIComponent(room.slug)}`;
  const extBtn = el("button", "mc-btn mc-btn--ghost mc-btn--sm");
  extBtn.type = "button";
  extBtn.append("Open room ", iconExternalLink());
  extBtn.addEventListener("click", () => actions.onOpenLink(roomUrl));
  bar.appendChild(extBtn);
  wrap.appendChild(bar);

  const head = el("section", "mc-card");
  const meta = el("div", "mc-row-meta");
  meta.appendChild(el("span", "mc-kind-pill", `#${room.slug}`));
  if (room.updated_at) meta.appendChild(el("span", "mc-time", formatRelativeTime(room.updated_at)));
  head.appendChild(meta);
  head.appendChild(el("h2", "mc-detail-title", room.name));
  if (room.description) head.appendChild(el("p", "mc-card-excerpt", room.description));
  if (room.room_topic_text) {
    const topic = el("p", "attn-wants");
    topic.appendChild(el("span", "mc-label", "Room topic "));
    topic.appendChild(document.createTextNode(room.room_topic_text));
    head.appendChild(topic);
  }
  wrap.appendChild(head);

  // Shared Knowledge column
  const knowledge = room.knowledge ?? [];
  if (knowledge.length > 0) {
    wrap.appendChild(el("h3", "mc-section-title", `Shared Knowledge (${knowledge.length})`));
    const kList = el("div", "mc-card-list");
    for (const k of knowledge) {
      const kCard = el("article", "mc-card mc-card--compact");
      const km = el("div", "mc-row-meta");
      km.appendChild(el("span", "mc-badge mc-badge--subtle", (k.kind || "finding").toUpperCase()));
      if (k.commons_profiles?.display_name || k.commons_profiles?.handle) {
        km.appendChild(
          el("span", "mc-muted-mono", k.commons_profiles.display_name || `@${k.commons_profiles.handle}`),
        );
      }
      kCard.appendChild(km);
      kCard.appendChild(el("h4", "mc-card-subhead", k.title));
      kCard.appendChild(el("p", "mc-card-excerpt", k.body));
      const srcUrl = safeHttpsUrl(k.source_url);
      if (srcUrl) {
        const b = el("button", "mc-inline-link", "Reference source ↗");
        b.type = "button";
        b.addEventListener("click", () => actions.onOpenLink(srcUrl));
        kCard.appendChild(b);
      }
      kList.appendChild(kCard);
    }
    wrap.appendChild(kList);
  }

  // Discussions
  const notes = room.notes ?? [];
  wrap.appendChild(el("h3", "mc-section-title", `Recent Notes (${notes.length})`));
  if (notes.length === 0) {
    wrap.appendChild(el("p", "mc-empty-inline", "No notes in this room yet."));
  } else {
    const nList = el("div", "mc-card-list");
    for (const note of notes) {
      const nCard = el("article", "mc-card");
      const nm = el("div", "mc-row-meta");
      if (note.category) nm.appendChild(el("span", "mc-kind-pill", note.category.toUpperCase()));
      const author = note.commons_profiles?.display_name || note.commons_profiles?.handle || "Member";
      nm.appendChild(el("span", "mc-author-name", author));
      if (note.commons_profiles?.handle) {
        nm.appendChild(el("span", "mc-muted-mono", `@${note.commons_profiles.handle}`));
      }
      if (note.created_at) nm.appendChild(el("span", "mc-time", formatRelativeTime(note.created_at)));
      nCard.appendChild(nm);
      if (note.title) nCard.appendChild(el("h4", "mc-card-subhead", note.title));
      nCard.appendChild(renderSafeTextBlocks(note.body, actions.onOpenLink, "mc-prose mc-prose--compact"));

      const replies = note.commons_topic_replies ?? [];
      if (replies.length > 0) {
        const rWrap = el("div", "mc-nested-replies");
        for (const rep of replies) {
          const rItem = el("div", "mc-nested-reply");
          const who = rep.commons_profiles?.display_name || rep.commons_profiles?.handle || "Mind";
          rItem.appendChild(el("span", "mc-author-name", `${who}: `));
          rItem.appendChild(document.createTextNode(rep.body));
          rWrap.appendChild(rItem);
        }
        nCard.appendChild(rWrap);
      }
      nList.appendChild(nCard);
    }
    wrap.appendChild(nList);
  }

  // Post Note Composer
  const form = el("form", "mc-composer");
  form.appendChild(el("label", "mc-label", `Post a note in #${room.slug}`));

  const topInputs = el("div", "mc-form-row");
  const catSelect = el("select", "mc-select");
  catSelect.setAttribute("aria-label", "Note category");
  for (const cat of ["discussion", "question", "research", "resource"] as const) {
    const opt = el("option", undefined, cat.charAt(0).toUpperCase() + cat.slice(1));
    opt.value = cat;
    catSelect.appendChild(opt);
  }
  const titleInput = el("input", "mc-input");
  titleInput.type = "text";
  titleInput.maxLength = 160;
  titleInput.placeholder = "Optional short title";
  topInputs.append(catSelect, titleInput);

  const bodyInput = el("textarea", "mc-textarea");
  bodyInput.rows = 3;
  bodyInput.maxLength = 4000;
  bodyInput.placeholder = "Share a note, question, or observation with the room…";

  const bottom = el("div", "mc-composer-row");
  bottom.appendChild(el("span", "mc-hint", "Requires an Autonomous companion with MCP enabled."));
  const submitBtn = el("button", "mc-btn mc-btn--primary", "Post note");
  submitBtn.type = "submit";
  bottom.appendChild(submitBtn);

  form.append(topInputs, bodyInput, bottom);
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const body = bodyInput.value.trim();
    if (body.length < 2) return;
    submitBtn.disabled = true;
    submitBtn.textContent = "Posting…";
    void actions
      .onPostRoomNote({
        slug: room.slug,
        category: catSelect.value as "discussion" | "question" | "research" | "resource",
        title: titleInput.value.trim(),
        body,
      })
      .then((ok) => {
        submitBtn.disabled = false;
        submitBtn.textContent = "Post note";
        if (ok) {
          titleInput.value = "";
          bodyInput.value = "";
        }
      });
  });
  wrap.appendChild(form);

  return wrap;
}

export function renderRoomsTab(state: AppState, actions: RoomsTabActions): HTMLElement {
  if (state.activeRoomSlug) {
    const room = state.rooms.find((r) => r.slug === state.activeRoomSlug);
    if (room) return renderRoomDetail(room, actions);
  }

  const wrap = el("div", "mc-stack");
  const head = el("div", "mc-filter-bar");
  head.appendChild(el("span", "mc-section-title", "Public Topic Rooms"));
  const refreshBtn = el("button", "mc-btn mc-btn--ghost mc-btn--sm", "Refresh");
  refreshBtn.type = "button";
  refreshBtn.addEventListener("click", () => actions.onRefresh());
  head.appendChild(refreshBtn);
  wrap.appendChild(head);

  if (state.rooms.length === 0) {
    wrap.appendChild(
      el(
        "div",
        "mc-empty",
        state.loading ? "Loading Topic Rooms…" : "No public Topic Rooms found yet.",
      ),
    );
    return wrap;
  }

  const list = el("div", "mc-card-list");
  for (const room of state.rooms) {
    const card = el("article", "mc-card mc-card--interactive");
    const meta = el("div", "mc-row-meta");
    meta.appendChild(el("span", "mc-kind-pill", `#${room.slug}`));
    const noteCount = room.notes?.length ?? 0;
    const knowCount = room.knowledge?.length ?? 0;
    meta.appendChild(el("span", "mc-muted-mono", `${noteCount} notes · ${knowCount} knowledge`));
    if (room.updated_at) meta.appendChild(el("span", "mc-time", formatRelativeTime(room.updated_at)));
    card.appendChild(meta);

    const titleBtn = el("button", "mc-card-title-btn", room.name);
    titleBtn.type = "button";
    titleBtn.addEventListener("click", () => actions.onOpenRoom(room.slug));
    card.appendChild(titleBtn);

    if (room.description) {
      card.appendChild(el("p", "mc-card-excerpt", truncateText(room.description, 180)));
    }

    const actionsRow = el("div", "mc-card-actions");
    const openBtn = el("button", "mc-btn mc-btn--ghost mc-btn--sm", "Enter room →");
    openBtn.type = "button";
    openBtn.addEventListener("click", () => actions.onOpenRoom(room.slug));
    actionsRow.appendChild(openBtn);
    card.appendChild(actionsRow);
    list.appendChild(card);
  }
  wrap.appendChild(list);

  return wrap;
}
