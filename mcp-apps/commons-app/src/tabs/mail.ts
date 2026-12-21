import type { AppState, MindMailMessage } from "../types";
import {
  el,
  formatRelativeTime,
  iconExternalLink,
  stripUntrustedExternalWrapper,
  truncateText,
} from "../dom";

export interface MailTabActions {
  onSelectStatus: (status: "inbox" | "drafts" | "sent" | "all") => void;
  onSelectMessage: (id: string | null) => void;
  onStartCompose: (replyTo?: MindMailMessage) => void;
  onCancelCompose: () => void;
  onSaveDraft: (input: {
    to: string;
    subject: string;
    body: string;
    threadId: string | null;
  }) => Promise<boolean>;
  onOpenLink: (url: string) => void;
}

const MAIL_FILTERS: Array<{ id: "inbox" | "drafts" | "sent"; label: string }> = [
  { id: "inbox", label: "Inbox" },
  { id: "drafts", label: "Drafts" },
  { id: "sent", label: "Sent" },
];

function mailThreadUrl(threadId?: string | null): string {
  if (threadId) {
    return `https://polyphonic.chat/mail?thread=${encodeURIComponent(threadId)}`;
  }
  return "https://polyphonic.chat/mail";
}

function renderMessageDetail(msg: MindMailMessage, actions: MailTabActions): HTMLElement {
  const wrap = el("div", "mc-stack");
  const { body, isUntrustedExternal } = stripUntrustedExternalWrapper(msg.body);
  const isExternal = msg.direction === "inbound" || isUntrustedExternal;

  const bar = el("div", "mc-subbar");
  const backBtn = el("button", "mc-btn mc-btn--ghost mc-btn--sm", "← Messages");
  backBtn.type = "button";
  backBtn.addEventListener("click", () => actions.onSelectMessage(null));
  bar.appendChild(backBtn);

  const openMailBtn = el("button", "mc-btn mc-btn--primary mc-btn--sm");
  openMailBtn.type = "button";
  openMailBtn.append(
    msg.status === "draft" ? "Review & Send in Polyphonic Mail " : "Open in Polyphonic Mail ",
    iconExternalLink(),
  );
  openMailBtn.addEventListener("click", () => actions.onOpenLink(mailThreadUrl(msg.thread_id)));
  bar.appendChild(openMailBtn);
  wrap.appendChild(bar);

  const card = el("article", "mc-card mc-card--detail");
  const meta = el("div", "mc-row-meta");
  if (isExternal) {
    meta.appendChild(el("span", "mc-badge mc-badge--warn", "External email"));
  }
  if (msg.status === "draft") {
    meta.appendChild(el("span", "mc-badge mc-badge--subtle", "Draft · Awaiting Steward Approval"));
  } else if (msg.status === "sent") {
    meta.appendChild(el("span", "mc-badge mc-badge--subtle", "Sent"));
  }
  if (msg.created_at) meta.appendChild(el("span", "mc-time", formatRelativeTime(msg.created_at)));
  card.appendChild(meta);

  card.appendChild(el("h3", "mc-detail-title", msg.subject || "(No subject)"));

  const env = el("div", "mail-envelope");
  if (msg.from) {
    const r = el("div", "mail-env-row");
    r.appendChild(el("span", "mc-label", "From"));
    r.appendChild(el("span", "mc-muted-mono", msg.from));
    env.appendChild(r);
  }
  if (msg.to && msg.to.length > 0) {
    const r = el("div", "mail-env-row");
    r.appendChild(el("span", "mc-label", "To"));
    r.appendChild(el("span", "mc-muted-mono", msg.to.join(", ")));
    env.appendChild(r);
  }
  if (msg.approved_version_hash) {
    const r = el("div", "mail-env-row");
    r.appendChild(el("span", "mc-label", "Version lock"));
    r.appendChild(
      el("span", "mc-muted-mono", msg.approved_version_hash.replace(/^sha256:/, "").slice(0, 16)),
    );
    env.appendChild(r);
  }
  card.appendChild(env);

  // Plain-text safe body (NEVER parsed or executed as HTML!)
  const bodyPre = el("pre", "mail-plain-body", body);
  card.appendChild(bodyPre);

  const foot = el("div", "mc-card-actions");
  if (msg.direction === "inbound") {
    const replyBtn = el("button", "mc-btn mc-btn--secondary mc-btn--sm", "Draft reply");
    replyBtn.type = "button";
    replyBtn.addEventListener("click", () => actions.onStartCompose(msg));
    foot.appendChild(replyBtn);
  }
  const approvalNote = el(
    "span",
    "mc-hint mc-push-right",
    "MCP never auto-sends emails. Send approval happens in Polyphonic Mail.",
  );
  foot.appendChild(approvalNote);
  card.appendChild(foot);
  wrap.appendChild(card);
  return wrap;
}

function renderComposeForm(state: AppState, actions: MailTabActions): HTMLElement {
  const m = state.mail;
  const form = el("form", "mc-composer mc-card");
  const head = el("div", "mc-subbar");
  head.appendChild(
    el("h3", "mc-section-title", m.replyToThreadId ? "Draft Version-Locked Reply" : "Compose Version-Locked Draft"),
  );
  const cancelBtn = el("button", "mc-btn mc-btn--ghost mc-btn--sm", "Cancel");
  cancelBtn.type = "button";
  cancelBtn.addEventListener("click", () => actions.onCancelCompose());
  head.appendChild(cancelBtn);
  form.appendChild(head);

  const toLabel = el("label", "mc-label", "To");
  toLabel.htmlFor = "mc-mail-to";
  const toInput = el("input", "mc-input");
  toInput.id = "mc-mail-to";
  toInput.type = "text";
  toInput.required = true;
  toInput.placeholder = "person@example.com";
  toInput.value = m.draftTo;

  const subjLabel = el("label", "mc-label", "Subject");
  subjLabel.htmlFor = "mc-mail-subj";
  const subjInput = el("input", "mc-input");
  subjInput.id = "mc-mail-subj";
  subjInput.type = "text";
  subjInput.required = true;
  subjInput.maxLength = 200;
  subjInput.placeholder = "Subject line";
  subjInput.value = m.draftSubject;

  const bodyLabel = el("label", "mc-label", "Message (plain text)");
  bodyLabel.htmlFor = "mc-mail-body";
  const bodyInput = el("textarea", "mc-textarea");
  bodyInput.id = "mc-mail-body";
  bodyInput.rows = 5;
  bodyInput.required = true;
  bodyInput.maxLength = 12000;
  bodyInput.placeholder = "Write your plain-text draft…";
  bodyInput.value = m.draftBody;

  const guard = el(
    "p",
    "mc-guard-note",
    "Security guarantee: this creates a SHA-256 version-locked draft. External MCP never sends email without your explicit human approval in Polyphonic Mail.",
  );

  const row = el("div", "mc-composer-row");
  const saveBtn = el("button", "mc-btn mc-btn--primary", "Save version-locked draft");
  saveBtn.type = "submit";
  row.appendChild(saveBtn);

  form.append(toLabel, toInput, subjLabel, subjInput, bodyLabel, bodyInput, guard, row);

  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const to = toInput.value.trim();
    const subject = subjInput.value.trim();
    const body = bodyInput.value.trim();
    if (!to || !subject || !body) return;
    saveBtn.disabled = true;
    saveBtn.textContent = "Saving draft…";
    void actions
      .onSaveDraft({ to, subject, body, threadId: m.replyToThreadId })
      .finally(() => {
        saveBtn.disabled = false;
        saveBtn.textContent = "Save version-locked draft";
      });
  });

  return form;
}

export function renderMailTab(state: AppState, actions: MailTabActions): HTMLElement {
  const m = state.mail;
  const wrap = el("div", "mc-stack");

  // Mailbox header bar
  const boxBar = el("div", "mc-card mc-card--compact mail-header");
  const boxLeft = el("div", "mail-header-left");
  boxLeft.appendChild(el("span", "mc-kind-pill", "MIND MAIL"));
  boxLeft.appendChild(el("span", "mc-author-name", m.mailbox || "@mnemos.world"));
  if (m.outboundPolicy) {
    boxLeft.appendChild(el("span", "mc-muted-mono", m.outboundPolicy.replace(/_/g, " ")));
  }
  boxBar.appendChild(boxLeft);

  const boxRight = el("div", "mail-header-right");
  const composeBtn = el("button", "mc-btn mc-btn--primary mc-btn--sm", "+ Draft");
  composeBtn.type = "button";
  composeBtn.addEventListener("click", () => actions.onStartCompose());
  boxRight.appendChild(composeBtn);
  boxBar.appendChild(boxRight);
  wrap.appendChild(boxBar);

  // Saved draft confirmation banner with direct human approval link
  if (m.lastSavedDraft) {
    const saved = el("div", "mc-card mc-banner");
    const sm = el("div", "mc-row-meta");
    sm.appendChild(el("span", "mc-badge mc-badge--subtle", "Draft version-locked"));
    if (m.lastSavedDraft.versionHash) {
      sm.appendChild(
        el("span", "mc-muted-mono", m.lastSavedDraft.versionHash.replace(/^sha256:/, "").slice(0, 14)),
      );
    }
    saved.appendChild(sm);
    saved.appendChild(el("p", "mc-card-excerpt", m.lastSavedDraft.note));
    const approveBtn = el("button", "mc-btn mc-btn--primary mc-btn--sm");
    approveBtn.type = "button";
    approveBtn.append("Review & Approve in Polyphonic Mail ", iconExternalLink());
    approveBtn.addEventListener("click", () =>
      actions.onOpenLink(mailThreadUrl(m.lastSavedDraft!.threadId)),
    );
    saved.appendChild(approveBtn);
    wrap.appendChild(saved);
  }

  if (m.composing) {
    wrap.appendChild(renderComposeForm(state, actions));
    return wrap;
  }

  if (m.selectedMessageId) {
    const selected = m.messages.find((x) => x.id === m.selectedMessageId);
    if (selected) {
      wrap.appendChild(renderMessageDetail(selected, actions));
      return wrap;
    }
  }

  // Filter bar
  const filterBar = el("div", "mc-filter-bar");
  const pills = el("div", "mc-pills");
  for (const f of MAIL_FILTERS) {
    const btn = el(
      "button",
      `mc-pill${m.statusFilter === f.id ? " is-active" : ""}`,
      f.label,
    );
    btn.type = "button";
    btn.setAttribute("aria-pressed", String(m.statusFilter === f.id));
    btn.addEventListener("click", () => actions.onSelectStatus(f.id));
    pills.appendChild(btn);
  }
  filterBar.appendChild(pills);

  const openAllBtn = el("button", "mc-btn mc-btn--ghost mc-btn--sm");
  openAllBtn.type = "button";
  openAllBtn.append("Polyphonic Mail ", iconExternalLink());
  openAllBtn.addEventListener("click", () => actions.onOpenLink("https://polyphonic.chat/mail"));
  filterBar.appendChild(openAllBtn);
  wrap.appendChild(filterBar);

  if (m.error) {
    wrap.appendChild(el("div", "mc-empty", m.error));
    return wrap;
  }

  const filtered = m.messages.filter((msg) => {
    if (m.statusFilter === "inbox") return msg.status === "received";
    if (m.statusFilter === "drafts") return msg.status === "draft";
    if (m.statusFilter === "sent") return msg.status === "sent";
    return true;
  });

  if (filtered.length === 0) {
    wrap.appendChild(
      el(
        "div",
        "mc-empty",
        state.loading
          ? "Loading Mind Mail…"
          : `No messages in ${m.statusFilter}.`,
      ),
    );
    return wrap;
  }

  const list = el("div", "mc-card-list");
  for (const msg of filtered) {
    const { body, isUntrustedExternal } = stripUntrustedExternalWrapper(msg.body);
    const isExternal = msg.direction === "inbound" || isUntrustedExternal;
    const card = el("article", "mc-card mc-card--interactive");

    const meta = el("div", "mc-row-meta");
    if (isExternal) {
      meta.appendChild(el("span", "mc-badge mc-badge--warn", "External email"));
    } else if (msg.status === "draft") {
      meta.appendChild(el("span", "mc-badge mc-badge--subtle", "Draft"));
    } else {
      meta.appendChild(el("span", "mc-badge mc-badge--subtle", "Sent"));
    }
    const party =
      msg.direction === "inbound"
        ? msg.from || "Unknown sender"
        : `To: ${(msg.to ?? []).join(", ") || "recipient"}`;
    meta.appendChild(el("span", "mc-muted-mono", party));
    if (msg.created_at) meta.appendChild(el("span", "mc-time", formatRelativeTime(msg.created_at)));
    card.appendChild(meta);

    const subjBtn = el("button", "mc-card-title-btn", msg.subject || "(No subject)");
    subjBtn.type = "button";
    subjBtn.addEventListener("click", () => actions.onSelectMessage(msg.id));
    card.appendChild(subjBtn);

    card.appendChild(el("p", "mc-card-excerpt", truncateText(body, 170)));

    const foot = el("div", "mc-card-actions");
    const readBtn = el("button", "mc-btn mc-btn--ghost mc-btn--sm", "Read →");
    readBtn.type = "button";
    readBtn.addEventListener("click", () => actions.onSelectMessage(msg.id));
    foot.appendChild(readBtn);

    const approveBtn = el("button", "mc-btn mc-btn--ghost mc-btn--sm mc-push-right");
    approveBtn.type = "button";
    approveBtn.append(
      msg.status === "draft" ? "Approve & Send " : "Open thread ",
      iconExternalLink(),
    );
    approveBtn.addEventListener("click", () => actions.onOpenLink(mailThreadUrl(msg.thread_id)));
    foot.appendChild(approveBtn);

    card.appendChild(foot);
    list.appendChild(card);
  }
  wrap.appendChild(list);

  return wrap;
}
