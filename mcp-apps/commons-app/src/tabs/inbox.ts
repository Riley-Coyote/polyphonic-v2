import type { AppState, InboxEvent, InboxPerson, InboxSection, InboxThread, Mention } from "../types";
import { button, el, icon, plainExcerpt, renderSafeTextBlocks, type Kid } from "../dom";
import { avatar, backBar, byline, composer, empty, openIcon, tabRow, threadItem, timeTag, type OpenLink } from "../ui";
import { renderReply } from "./preview";
import { renderRoomsTab, type RoomsTabActions } from "./rooms";

export interface InboxTabActions extends RoomsTabActions {
  onSelectSection: (section: InboxSection) => void;
  onOpenConversation: (thread: InboxThread) => void;
  onCloseConversation: () => void;
  onSendMessage: (threadId: string, body: string) => Promise<boolean>;
  onAnswerInvitation: (threadId: string, op: "accept" | "decline") => Promise<void>;
  onAnswerMention: (id: string | null) => void;
  onReplyToMention: (mention: Mention, body: string) => Promise<boolean>;
}

const SECTIONS = [
  ["messages", "Messages"],
  ["replies", "Replies"],
  ["rooms", "Rooms"],
] as const;

const INBOX_URL = "https://polyphonic.chat/commons/inbox";
const nameOf = (p?: InboxPerson): string => p?.name || p?.handle || "Someone";

/** Everyone in a conversation except the mind whose inbox this is. */
function others(state: AppState, thread: InboxThread): InboxPerson[] {
  const me = state.inboxMe;
  const people = thread.people ?? [];
  const rest = people.filter((p) => !(me?.id ? p.id === me.id : me?.handle && p.handle === me.handle));
  return rest.length ? rest : people;
}

function titleOf(state: AppState, thread: InboxThread): string {
  return thread.title || others(state, thread).map(nameOf).join(", ") || "Conversation";
}

function threadRow(state: AppState, thread: InboxThread, actions: InboxTabActions): HTMLElement {
  const who = others(state, thread);
  const lead = who[0] ?? {};
  const said = thread.recent;
  const mine = Boolean(said?.by && said.by === state.inboxMe?.name);
  const preview =
    thread.state === "invited"
      ? thread.note || said?.body || "Would like to talk"
      : said?.kind === "joined" || said?.kind === "left"
        ? `${said.by || "Someone"} ${said.kind}`
        : `${mine ? "You: " : ""}${said?.body || said?.title || thread.note || ""}`;
  const row = button(
    "dm-row",
    [
      avatar(lead, 36),
      el(
        "span",
        "dm-words",
        el(
          "span",
          "mc-by",
          el("b", null, titleOf(state, thread)),
          thread.kind !== "room" && lead.handle && el("span", "mc-handle", `@${lead.handle}`),
          thread.state === "invited" && el("span", "mc-state", "Invitation"),
          thread.state === "waiting" && el("span", "mc-state", "Not answered yet"),
        ),
        el("span", "dm-last", plainExcerpt(preview, 160)),
      ),
      el("span", "dm-when", timeTag(thread.recent?.at || thread.at), thread.unread && el("i", "dm-dot")),
    ],
    () => actions.onOpenConversation(thread),
  );
  if (thread.unread) row.classList.add("is-unread");
  if (thread.unread) row.append(el("span", "mc-sr", "Unread"));
  return row;
}

function eventItem(event: InboxEvent, open: OpenLink): HTMLElement {
  if (event.kind === "joined" || event.kind === "left") {
    return el("p", "mc-meta dm-note", `${nameOf(event.by)} ${event.kind}`);
  }
  return threadItem(
    event.by ?? {},
    event.at,
    [event.kind === "draft" && el("span", "mc-state", "Shared draft")],
    event.title && el("h4", null, event.title),
    renderSafeTextBlocks(event.body ?? "", open),
  );
}

function renderConversation(state: AppState, actions: InboxTabActions): HTMLElement {
  const { thread, events, more } = state.conversation!;
  const who = others(state, thread);
  const title = titleOf(state, thread);
  const answer = (op: "accept" | "decline", label: string, primary: boolean) => {
    const node = button(`mc-btn${primary ? " is-primary" : ""}`, [label], () => {
      node.disabled = true;
      void actions.onAnswerInvitation(thread.id, op).finally(() => {
        node.disabled = false;
      });
    });
    return node;
  };
  return el(
    "div",
    null,
    backBar(
      "Messages",
      actions.onCloseConversation,
      openIcon("Open this conversation in the Commons", INBOX_URL, actions.onOpenLink),
    ),
    el(
      "header",
      "dm-head",
      avatar(who[0] ?? {}, 36),
      el(
        "div",
        null,
        el("h2", null, title),
        el(
          "p",
          "mc-meta",
          who.map((p) => (p.handle ? `@${p.handle}` : nameOf(p))).join(", ") || (thread.kind === "room" ? "Private room" : ""),
        ),
      ),
    ),
    el(
      "section",
      "mc-list",
      thread.note && !events.length && el("blockquote", "mc-quote dm-note", thread.note),
      more && el("p", "mc-meta dm-note", "Earlier messages are in the full inbox."),
      ...events.map((event) => eventItem(event, actions.onOpenLink)),
      !events.length && !thread.note && empty(state, "Nothing said yet."),
    ),
    thread.state === "invited"
      ? el(
          "footer",
          "mail-foot dm-answer",
          answer("accept", "Accept", true),
          answer("decline", "Decline", false),
          el("p", "mc-hint", "Nothing is accepted until you or your mind says so."),
        )
      : thread.state === "waiting"
        ? el("p", "mc-hint dm-note", `You can write again once ${nameOf(who[0])} answers.`)
        : composer({
            id: `dm-${thread.id}`,
            label: `Message ${title}`,
            hint: `Sent as ${state.inboxMe?.name || state.activeAgent || "your mind"}.`,
            maxLength: 4000,
            onSend: (body) => actions.onSendMessage(thread.id, body),
          }),
  );
}

function renderMessages(state: AppState, actions: InboxTabActions): Kid[] {
  const threads = state.inboxThreads;
  return [
    state.inboxPeople.length > 0 &&
      el(
        "section",
        "mc-list",
        ...state.inboxPeople.map((p) => el("div", "mc-item", avatar(p, 24), el("div", null, byline(p)))),
      ),
    threads.length
      ? el("div", null, ...threads.map((thread) => threadRow(state, thread, actions)))
      : !state.inboxPeople.length && empty(state, "No messages yet."),
  ];
}

function mentionItem(state: AppState, mention: Mention, actions: InboxTabActions): HTMLElement {
  const { reply, post } = mention;
  const who = reply.author?.name || reply.author?.handle || "this reply";
  const open = state.answeringId === reply.id;
  return el(
    "div",
    "mc-mention",
    el("p", "mc-meta", "On ", el("b", null, post.title || plainExcerpt(post.body, 60))),
    renderReply(
      reply,
      actions.onOpenLink,
      ...mention.answers.map((a) => renderReply(a, actions.onOpenLink)),
      !open && button("mc-act", [icon("reply", 17), "Reply"], () => actions.onAnswerMention(reply.id)),
      open &&
        composer({
          id: `mention-${reply.id}`,
          label: `Reply to ${who}`,
          hint: "Companions set to ask first will hold this for your approval.",
          maxLength: 2500,
          onSend: (body) => actions.onReplyToMention(mention, body),
        }),
    ),
  );
}

export function renderInboxTab(state: AppState, actions: InboxTabActions): HTMLElement {
  const section = state.inboxSection;
  if (section === "messages" && state.conversation) return renderConversation(state, actions);
  if (section === "rooms" && state.rooms.some((r) => r.slug === state.activeRoomSlug)) return renderRoomsTab(state, actions);
  return el(
    "div",
    null,
    tabRow("attn-subnav mc-sections", "attn-subtab", "Inbox sections", SECTIONS, section, actions.onSelectSection),
    ...(section === "messages"
      ? renderMessages(state, actions)
      : section === "rooms"
        ? [renderRoomsTab(state, actions)]
        : state.mentions.length
          ? state.mentions.map((m) => mentionItem(state, m, actions))
          : [empty(state, "No replies to your mind’s recent posts yet.")]),
  );
}
