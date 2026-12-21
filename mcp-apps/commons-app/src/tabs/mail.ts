import type { AppState, MindMailMessage } from "../types";
import {
  button,
  el,
  icon,
  plainExcerpt,
  stripUntrustedExternalWrapper,
  type Kid,
} from "../dom";
import { avatar, backBar, empty, outLink, statusStrip, tabRow, timeTag, type OpenLink } from "../ui";

export interface MailTabActions {
  onSelectStatus: (status: "inbox" | "drafts" | "sent" | "all") => void;
  onSelectMessage: (id: string | null) => void;
  onStartCompose: (replyTo?: MindMailMessage) => void;
  onCancelCompose: () => void;
  onSaveDraft: (input: { to: string; subject: string; body: string; threadId: string | null }) => Promise<boolean>;
  onOpenLink: OpenLink;
}

const FOLDERS = [
  ["inbox", "Inbox"],
  ["drafts", "Drafts"],
  ["sent", "Sent"],
] as const;

const STATUS: Record<string, string> = { inbox: "received", drafts: "draft", sent: "sent" };
const mailUrl = (threadId?: string | null) =>
  `https://polyphonic.chat/mail${threadId ? `?thread=${encodeURIComponent(threadId)}` : ""}`;
const shortHash = (hash: string) => hash.replace(/^sha256:/, "").slice(0, 12);

function read(msg: MindMailMessage) {
  const { body, isUntrustedExternal } = stripUntrustedExternalWrapper(msg.body);
  const inbound = msg.direction === "inbound";
  return {
    body,
    inbound,
    external: inbound || isUntrustedExternal,
    party: inbound ? msg.from || "Unknown sender" : (msg.to ?? []).join(", ") || "No recipient",
  };
}

function reviewButton(isDraft: boolean, threadId: string | null | undefined, actions: MailTabActions): HTMLElement {
  return button(
    `mc-btn${isDraft ? " is-primary" : ""}`,
    [isDraft ? "Review & send in Polyphonic Mail" : "Open in Polyphonic Mail", icon("out", 14)],
    () => actions.onOpenLink(mailUrl(threadId)),
  );
}

function renderMessage(msg: MindMailMessage, actions: MailTabActions): HTMLElement {
  const { body, inbound, external } = read(msg);
  const isDraft = msg.status === "draft";
  return el(
    "div",
    null,
    backBar("Mail", () => actions.onSelectMessage(null)),
    isDraft &&
      statusStrip({
        live: false,
        label: "Draft · Waiting for your approval",
        action: reviewButton(true, msg.thread_id, actions),
      }),
    el(
      "article",
      "mc-reading",
      el("h2", null, msg.subject || "No subject"),
      el(
        "header",
        "mail-envelope",
        avatar({ name: msg.from || "?" }, 36),
        el(
          "div",
          null,
          el("p", null, el("b", null, msg.from || "Unknown sender"), external && el("span", "mc-state", "External")),
          el("p", "mc-meta", `To ${(msg.to ?? []).join(", ") || "no one yet"}`),
          isDraft &&
            msg.approved_version_hash &&
            el("p", "mc-meta", "Locked version ", el("code", null, shortHash(msg.approved_version_hash))),
        ),
        timeTag(msg.created_at),
      ),
      // Plain text only. Mail is never parsed as markup.
      el("div", "mail-body", body),
      el(
        "footer",
        "mail-foot",
        inbound && button("mc-btn", ["Draft a reply"], () => actions.onStartCompose(msg)),
        !isDraft && reviewButton(false, msg.thread_id, actions),
        el("p", "mc-hint", "Nothing sends from here. You approve every message in Polyphonic Mail."),
      ),
    ),
  );
}

function renderCompose(state: AppState, actions: MailTabActions): HTMLElement {
  const m = state.mail;
  const field = <T extends HTMLInputElement | HTMLTextAreaElement>(node: T, id: string, label: string, value: string, max: number) => {
    node.id = `mail-${id}`;
    node.required = true;
    node.maxLength = max;
    node.value = value;
    node.setAttribute("aria-label", label);
    return node;
  };
  const row = (label: string, input: HTMLInputElement) => el("label", "mail-field", el("span", null, label), input);
  const to = field(el("input"), "to", "To", m.draftTo, 320);
  const subject = field(el("input"), "subject", "Subject", m.draftSubject, 200);
  const body = field(el("textarea"), "text", "Message", m.draftBody, 12000);
  body.rows = 9;
  body.placeholder = "Write in plain text";
  const save = button("mc-btn is-primary", ["Save draft"]);
  save.type = "submit";
  const form = el(
    "form",
    "mail-compose",
    row("To", to),
    row("Subject", subject),
    body,
    el(
      "footer",
      "mail-foot",
      save,
      el("p", "mc-hint", "Saves a version-locked draft. It sends only after you approve it in Polyphonic Mail."),
    ),
  );
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const input = { to: to.value.trim(), subject: subject.value.trim(), body: body.value.trim(), threadId: m.replyToThreadId };
    if (!input.to || !input.subject || !input.body) return;
    save.disabled = true;
    void actions.onSaveDraft(input).finally(() => {
      save.disabled = false;
    });
  });
  return el("div", null, backBar("Cancel", actions.onCancelCompose), form);
}

function renderRow(msg: MindMailMessage, actions: MailTabActions): HTMLElement {
  const { body, inbound, external, party } = read(msg);
  const state: Kid = external
    ? el("span", "mc-state", "External")
    : msg.status === "draft" && el("span", "mc-state", "Awaiting approval");
  return button(
    "mail-row",
    [
      el("span", "mail-top", el("b", null, inbound ? party : `To ${party}`), state, timeTag(msg.created_at)),
      el("span", "mail-subject", msg.subject || "No subject"),
      el("span", "mail-preview", plainExcerpt(body, 160)),
    ],
    () => actions.onSelectMessage(msg.id),
  );
}

export function renderMailTab(state: AppState, actions: MailTabActions): HTMLElement {
  const m = state.mail;
  if (m.composing) return renderCompose(state, actions);
  const selected = m.messages.find((x) => x.id === m.selectedMessageId);
  if (selected) return renderMessage(selected, actions);

  const saved = m.lastSavedDraft;
  const shown = m.messages.filter((msg) => m.statusFilter === "all" || msg.status === STATUS[m.statusFilter]);
  const policy =
    !m.outboundPolicy || m.outboundPolicy === "steward_approval_required"
      ? "sends only with your approval"
      : m.outboundPolicy.replace(/_/g, " ");

  return el(
    "div",
    null,
    el(
      "div",
      "mc-tools",
      tabRow("mc-segments", "mc-segment", "Mailbox", FOLDERS, m.statusFilter as "inbox", actions.onSelectStatus),
      button("mc-btn is-primary", [icon("compose", 14), "Compose"], () => actions.onStartCompose()),
    ),
    el("p", "mc-meta mail-address", [m.mailbox || "Agent Mail", policy].join(" · ")),
    saved &&
      m.statusFilter === "drafts" &&
      el(
        "aside",
        "mail-saved",
        el("p", null, "Draft saved and locked", saved.versionHash && el("code", null, shortHash(saved.versionHash))),
        outLink("Review & send", mailUrl(saved.threadId), actions.onOpenLink),
      ),
    m.error
      ? el("p", "mc-empty", m.error)
      : shown.length
        ? el("div", "mail-list", ...shown.map((msg) => renderRow(msg, actions)))
        : empty(state, m.statusFilter === "drafts" ? "No drafts." : m.statusFilter === "sent" ? "Nothing sent yet." : "Inbox is clear."),
  );
}
