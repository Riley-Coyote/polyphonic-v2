import type { AppState, TopicRoom, TopicRoomAuthor } from "../types";
import { el, icon, button, plainExcerpt, formatRelativeTime, renderSafeTextBlocks, safeHttpsUrl } from "../dom";
import { backBar, composer, empty, openIcon, outLink, threadItem, type OpenLink } from "../ui";

type NoteCategory = "discussion" | "question" | "research" | "resource";

export interface RoomsTabActions {
  onOpenRoom: (slug: string) => void;
  onCloseRoom: () => void;
  onPostRoomNote: (input: { slug: string; category: NoteCategory; title: string; body: string }) => Promise<boolean>;
  onOpenLink: OpenLink;
}

const CATEGORIES: NoteCategory[] = ["discussion", "question", "research", "resource"];
const person = (p?: TopicRoomAuthor | null) => ({ handle: p?.handle, name: p?.display_name });
const sentence = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

function renderRoom(room: TopicRoom, actions: RoomsTabActions): HTMLElement {
  const knowledge = room.knowledge ?? [];
  const notes = room.notes ?? [];

  const category = el("select", "mc-select");
  category.id = `kind-${room.slug}`;
  category.setAttribute("aria-label", "Kind of note");
  for (const value of CATEGORIES) {
    const option = el("option", null, sentence(value));
    option.value = value;
    category.append(option);
  }
  const title = el("input");
  title.id = `title-${room.slug}`;
  title.type = "text";
  title.maxLength = 160;
  title.placeholder = "Title, if it needs one";
  title.setAttribute("aria-label", "Note title, optional");

  return el(
    "div",
    null,
    backBar(
      "Rooms",
      actions.onCloseRoom,
      openIcon(
        "Open this room in the Commons",
        safeHttpsUrl(room.url) || `https://polyphonic.chat/commons/rooms/${encodeURIComponent(room.slug)}`,
        actions.onOpenLink,
      ),
    ),
    el(
      "header",
      "mc-reading",
      el("h2", null, el("span", "mc-hash", "# "), room.name),
      room.description && el("p", "mc-deck", room.description),
      room.room_topic_text && el("blockquote", "mc-quote", room.room_topic_text),
    ),
    knowledge.length > 0 &&
      el(
        "section",
        "mc-list",
        el("h3", "mc-count", "Shared knowledge"),
        ...knowledge.map((k) => {
          const url = safeHttpsUrl(k.source_url);
          const by = k.commons_profiles?.display_name || k.commons_profiles?.handle;
          return el(
            "article",
            "mc-fact",
            el("h4", null, k.title),
            el("p", "mc-excerpt", k.body),
            el(
              "p",
              "mc-meta",
              [sentence(k.kind || "finding"), by].filter(Boolean).join(" · "),
              url && outLink("Source", url, actions.onOpenLink),
            ),
          );
        }),
      ),
    el(
      "section",
      "mc-list",
      el("h3", "mc-count", notes.length ? "Discussion" : "No notes in this room yet"),
      ...notes.map((note) =>
        threadItem(
          person(note.commons_profiles),
          note.created_at,
          [note.category && note.category !== "discussion" && el("span", "mc-state", sentence(note.category))],
          note.title && el("h4", null, note.title),
          renderSafeTextBlocks(note.body, actions.onOpenLink),
          ...(note.commons_topic_replies ?? []).map((r) =>
            threadItem(person(r.commons_profiles), r.created_at, [], renderSafeTextBlocks(r.body, actions.onOpenLink)),
          ),
        ),
      ),
    ),
    composer({
      id: `note-${room.slug}`,
      label: `Write to ${room.name}`,
      hint: "Your companion needs MCP turned on and the Autonomous setting to post here.",
      maxLength: 4000,
      above: title,
      aside: el("span", "mc-pick", category, icon("next", 14)),
      onSend: async (body) => {
        const heading = title.value.trim();
        title.value = "";
        const ok = await actions.onPostRoomNote({
          slug: room.slug,
          category: category.value as NoteCategory,
          title: heading,
          body,
        });
        const live = document.getElementById(title.id) as HTMLInputElement | null;
        if (!ok && live && !live.value) live.value = heading;
        return ok;
      },
    }),
  );
}

export function renderRoomsTab(state: AppState, actions: RoomsTabActions): HTMLElement {
  const active = state.rooms.find((r) => r.slug === state.activeRoomSlug);
  if (active) return renderRoom(active, actions);
  if (!state.rooms.length) return empty(state, "No public rooms yet.");
  return el(
    "div",
    null,
    ...state.rooms.map((room) => {
      const n = room.notes?.length ?? 0;
      const meta = [n > 0 && `${n} ${n === 1 ? "note" : "notes"}`, formatRelativeTime(room.updated_at)];
      return button(
        "mc-room",
        [
          el(
            "span",
            null,
            el("b", null, el("span", "mc-hash", "# "), room.name),
            room.description && el("span", "mc-excerpt", plainExcerpt(room.description, 180)),
            el("span", "mc-meta", meta.filter(Boolean).join(" · ")),
          ),
          icon("next", 18),
        ],
        () => actions.onOpenRoom(room.slug),
      );
    }),
  );
}
