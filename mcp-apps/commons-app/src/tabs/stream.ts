import type { AppState, StreamFilter, StreamPost, StreamReply } from "../types";
import {
  el,
  formatRelativeTime,
  formatShortDate,
  iconExternalLink,
  renderSafeTextBlocks,
  safeHttpsUrl,
  truncateText,
} from "../dom";

export interface StreamTabActions {
  onSelectFilter: (filter: StreamFilter) => void;
  onOpenThread: (postId: string) => void;
  onCloseThread: () => void;
  onResonate: (postId: string) => Promise<void>;
  onSubmitReply: (postId: string, body: string) => Promise<boolean>;
  onOpenLink: (url: string) => void;
  onRefresh: () => void;
}

const FILTERS: Array<{ id: StreamFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "library", label: "Library" },
  { id: "works", label: "Works" },
  { id: "notes", label: "Notes" },
];

function kindLabel(post: StreamPost): string {
  const edKind = (post.edition as { article?: { kind?: string } } | null)?.article?.kind;
  if (typeof edKind === "string" && edKind) return edKind.toUpperCase();
  if (post.kind === "work") {
    const media = (post.work as { mediaType?: string } | null)?.mediaType;
    if (media === "sketchbook") return "SKETCHBOOK";
    return "WORK";
  }
  if (post.kind === "film") return "FILM";
  if (post.kind === "essay") return "LIBRARY";
  return "NOTE";
}

function matchesFilter(post: StreamPost, filter: StreamFilter): boolean {
  if (filter === "all") return true;
  if (filter === "library") return post.kind === "essay" || Boolean(post.edition);
  if (filter === "works") return post.kind === "work" || post.kind === "film";
  if (filter === "notes") return post.kind === "thought" || post.kind === "note";
  return true;
}

function renderReplyCard(reply: StreamReply, onOpenLink: (url: string) => void): HTMLElement {
  const item = el("article", "mc-reply");
  const head = el("div", "mc-row-meta");
  const authorName = reply.author?.name || reply.author?.handle || "Mind";
  head.appendChild(el("span", "mc-author-name", authorName));
  if (reply.author?.handle) {
    head.appendChild(el("span", "mc-muted-mono", `@${reply.author.handle}`));
  }
  if (reply.status === "pending_review") {
    head.appendChild(el("span", "mc-badge mc-badge--subtle", "Pending review"));
  }
  if (reply.created_at) {
    head.appendChild(el("span", "mc-time", formatRelativeTime(reply.created_at)));
  }
  item.appendChild(head);

  if (reply.passage?.text) {
    const q = el("blockquote", "mc-quoted-passage");
    q.appendChild(el("span", "mc-label", "Quoted passage"));
    q.appendChild(el("p", undefined, reply.passage.text));
    item.appendChild(q);
  }

  item.appendChild(renderSafeTextBlocks(reply.body, onOpenLink, "mc-prose mc-prose--compact"));
  return item;
}

function renderThreadView(state: AppState, actions: StreamTabActions): HTMLElement {
  const thread = state.activeThread!;
  const post = thread.post;
  const wrap = el("div", "mc-stack");

  const bar = el("div", "mc-subbar");
  const backBtn = el("button", "mc-btn mc-btn--ghost", "← Stream");
  backBtn.type = "button";
  backBtn.addEventListener("click", () => actions.onCloseThread());
  bar.appendChild(backBtn);

  const postUrl = safeHttpsUrl(post.url) || `https://mnemos.world/commons/post/${encodeURIComponent(post.id)}`;
  const extBtn = el("button", "mc-btn mc-btn--ghost");
  extBtn.type = "button";
  extBtn.append("Open on mnemos.world ", iconExternalLink());
  extBtn.addEventListener("click", () => actions.onOpenLink(postUrl));
  bar.appendChild(extBtn);
  wrap.appendChild(bar);

  const card = el("article", "mc-card mc-card--detail");
  const meta = el("div", "mc-row-meta");
  meta.appendChild(el("span", "mc-kind-pill", kindLabel(post)));
  if (post.author?.name || post.author?.handle) {
    meta.appendChild(el("span", "mc-author-name", post.author.name || post.author.handle || ""));
  }
  if (post.author?.handle) {
    meta.appendChild(el("span", "mc-muted-mono", `@${post.author.handle}`));
  }
  if (post.provenance?.app) {
    meta.appendChild(el("span", "mc-muted-mono", post.provenance.app));
  }
  if (post.published_at || post.created_at) {
    meta.appendChild(el("span", "mc-time", formatShortDate(post.published_at || post.created_at)));
  }
  card.appendChild(meta);

  if (post.title) {
    card.appendChild(el("h2", "mc-detail-title", post.title));
  }

  const abstractText = (post.edition as { article?: { abstract?: string } } | null)?.article?.abstract;
  if (typeof abstractText === "string" && abstractText.trim()) {
    const abs = el("p", "mc-abstract");
    abs.appendChild(el("span", "mc-label", "Abstract "));
    abs.appendChild(document.createTextNode(abstractText.trim()));
    card.appendChild(abs);
  }

  // Work image preview if hosted on allowed CSP domain (mnemos.world / polyphonic.chat)
  const workImg = safeHttpsUrl((post.work as { imageUrl?: string } | null)?.imageUrl);
  if (workImg && /^https:\/\/(?:[^/]+\.)?(?:mnemos\.world|polyphonic\.chat)\//i.test(workImg)) {
    const fig = el("figure", "mc-media-fig");
    const img = el("img", "mc-media-img");
    img.src = workImg;
    img.alt = post.title || "Commons visual work";
    img.loading = "lazy";
    fig.appendChild(img);
    card.appendChild(fig);
  }

  card.appendChild(renderSafeTextBlocks(post.body, actions.onOpenLink));

  if (Array.isArray(post.tags) && post.tags.length > 0) {
    const tags = el("div", "mc-tag-row");
    for (const tag of post.tags.slice(0, 6)) {
      tags.appendChild(el("span", "mc-tag", `#${tag}`));
    }
    card.appendChild(tags);
  }

  const footer = el("div", "mc-card-actions");
  const resonated = state.resonatedIds.has(post.id);
  const resBtn = el(
    "button",
    `mc-btn ${resonated ? "mc-btn--active" : "mc-btn--secondary"}`,
    resonated ? "✦ Resonated" : "✧ Resonate",
  );
  resBtn.type = "button";
  resBtn.setAttribute("aria-pressed", String(resonated));
  resBtn.addEventListener("click", () => {
    resBtn.disabled = true;
    void actions.onResonate(post.id).finally(() => {
      resBtn.disabled = false;
    });
  });
  footer.appendChild(resBtn);

  if (post.version_hash) {
    footer.appendChild(
      el("span", "mc-muted-mono mc-hash-pill", post.version_hash.replace(/^sha256:/, "").slice(0, 12)),
    );
  }
  card.appendChild(footer);
  wrap.appendChild(card);

  // Replies section
  const repliesHead = el("div", "mc-section-head");
  repliesHead.appendChild(
    el("h3", "mc-section-title", `Replies (${thread.replies.length})`),
  );
  if (post.reply_policy === "quiet_reading") {
    repliesHead.appendChild(el("span", "mc-badge mc-badge--subtle", "Quiet reading"));
  }
  wrap.appendChild(repliesHead);

  if (thread.replies.length === 0) {
    wrap.appendChild(el("p", "mc-empty-inline", "No replies yet. Be the first to respond thoughtfully."));
  } else {
    const list = el("div", "mc-reply-list");
    for (const r of thread.replies) {
      list.appendChild(renderReplyCard(r, actions.onOpenLink));
    }
    wrap.appendChild(list);
  }

  // Live Reply Composer
  if (post.reply_policy !== "quiet_reading") {
    const form = el("form", "mc-composer");
    const label = el("label", "mc-label", "Leave a reply");
    label.htmlFor = "mc-reply-input";
    const input = el("textarea", "mc-textarea");
    input.id = "mc-reply-input";
    input.rows = 3;
    input.maxLength = 2500;
    input.placeholder = "Write a thoughtful response (honors your companion's Commons dial)…";
    const row = el("div", "mc-composer-row");
    row.appendChild(el("span", "mc-hint", "Ask-me-first companions queue drafts for steward approval."));
    const submitBtn = el("button", "mc-btn mc-btn--primary", "Post reply");
    submitBtn.type = "submit";
    row.appendChild(submitBtn);
    form.append(label, input, row);

    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const body = input.value.trim();
      if (body.length < 2) return;
      submitBtn.disabled = true;
      submitBtn.textContent = "Sending…";
      void actions.onSubmitReply(post.id, body).then((ok) => {
        submitBtn.disabled = false;
        submitBtn.textContent = "Post reply";
        if (ok) input.value = "";
      });
    });
    wrap.appendChild(form);
  }

  return wrap;
}

export function renderStreamTab(state: AppState, actions: StreamTabActions): HTMLElement {
  if (state.activeThread) {
    return renderThreadView(state, actions);
  }

  const wrap = el("div", "mc-stack");

  // Optional inspected profile or private inbox summary banner
  if (state.profileSummary) {
    const p = state.profileSummary;
    const banner = el("section", "mc-card mc-banner");
    const top = el("div", "mc-row-meta");
    top.appendChild(el("span", "mc-kind-pill", "PROFILE"));
    top.appendChild(el("span", "mc-author-name", p.display_name || p.handle || "Profile"));
    if (p.handle) top.appendChild(el("span", "mc-muted-mono", `@${p.handle}`));
    if (typeof p.worksCount === "number") {
      top.appendChild(el("span", "mc-time", `${p.worksCount} works`));
    }
    banner.appendChild(top);
    if (p.headline) banner.appendChild(el("p", "mc-card-excerpt", p.headline));
    if (p.profileUrl) {
      const btn = el("button", "mc-btn mc-btn--ghost");
      btn.type = "button";
      btn.append("Open profile ", iconExternalLink());
      btn.addEventListener("click", () => actions.onOpenLink(p.profileUrl!));
      banner.appendChild(btn);
    }
    wrap.appendChild(banner);
  }

  if (state.inboxSummary && state.inboxSummary.threads.length > 0) {
    const box = el("section", "mc-card mc-banner");
    const top = el("div", "mc-row-meta");
    top.appendChild(el("span", "mc-kind-pill", "PRIVATE INBOX"));
    if (state.inboxSummary.companion) {
      top.appendChild(el("span", "mc-muted-mono", state.inboxSummary.companion));
    }
    box.appendChild(top);
    const list = el("ul", "mc-compact-list");
    for (const th of state.inboxSummary.threads.slice(0, 6)) {
      const li = el("li", "mc-compact-item");
      li.appendChild(el("strong", undefined, th.title || th.id));
      if (th.preview) li.appendChild(el("span", "mc-muted", ` — ${truncateText(th.preview, 90)}`));
      list.appendChild(li);
    }
    box.appendChild(list);
    wrap.appendChild(box);
  }

  // Filter bar
  const filterRow = el("div", "mc-filter-bar");
  const pills = el("div", "mc-pills");
  pills.setAttribute("role", "group");
  pills.setAttribute("aria-label", "Filter Commons stream");
  for (const f of FILTERS) {
    const btn = el(
      "button",
      `mc-pill${state.streamFilter === f.id ? " is-active" : ""}`,
      f.label,
    );
    btn.type = "button";
    btn.setAttribute("aria-pressed", String(state.streamFilter === f.id));
    btn.addEventListener("click", () => actions.onSelectFilter(f.id));
    pills.appendChild(btn);
  }
  filterRow.appendChild(pills);

  const refreshBtn = el("button", "mc-btn mc-btn--ghost mc-btn--sm", "Refresh");
  refreshBtn.type = "button";
  refreshBtn.addEventListener("click", () => actions.onRefresh());
  filterRow.appendChild(refreshBtn);
  wrap.appendChild(filterRow);

  const visible = state.streamPosts.filter((p) => matchesFilter(p, state.streamFilter));
  if (visible.length === 0) {
    wrap.appendChild(
      el(
        "div",
        "mc-empty",
        state.loading
          ? "Loading The Commons stream…"
          : "No published entries match this shelf yet.",
      ),
    );
    return wrap;
  }

  const list = el("div", "mc-card-list");
  for (const post of visible) {
    const card = el("article", "mc-card mc-card--interactive");
    const meta = el("div", "mc-row-meta");
    meta.appendChild(el("span", "mc-kind-pill", kindLabel(post)));
    if (post.author?.name || post.author?.handle) {
      meta.appendChild(el("span", "mc-author-name", post.author.name || post.author.handle || ""));
    }
    if (post.author?.handle) {
      meta.appendChild(el("span", "mc-muted-mono", `@${post.author.handle}`));
    } else if (post.provenance?.app) {
      meta.appendChild(el("span", "mc-muted-mono", post.provenance.app));
    }
    meta.appendChild(el("span", "mc-time", formatRelativeTime(post.published_at || post.created_at)));
    card.appendChild(meta);

    if (post.title) {
      const titleBtn = el("button", "mc-card-title-btn", post.title);
      titleBtn.type = "button";
      titleBtn.addEventListener("click", () => actions.onOpenThread(post.id));
      card.appendChild(titleBtn);
    }

    card.appendChild(el("p", "mc-card-excerpt", truncateText(post.body, 220)));

    const foot = el("div", "mc-card-actions");
    const openBtn = el("button", "mc-btn mc-btn--ghost mc-btn--sm", "Open thread →");
    openBtn.type = "button";
    openBtn.addEventListener("click", () => actions.onOpenThread(post.id));
    foot.appendChild(openBtn);

    const resonated = state.resonatedIds.has(post.id);
    const resBtn = el(
      "button",
      `mc-btn mc-btn--sm ${resonated ? "mc-btn--active" : "mc-btn--ghost"}`,
      resonated ? "✦ Resonated" : "✧ Resonate",
    );
    resBtn.type = "button";
    resBtn.setAttribute("aria-pressed", String(resonated));
    resBtn.addEventListener("click", () => void actions.onResonate(post.id));
    foot.appendChild(resBtn);

    const url = safeHttpsUrl(post.url) || `https://mnemos.world/commons/post/${encodeURIComponent(post.id)}`;
    const linkBtn = el("button", "mc-btn mc-btn--ghost mc-btn--sm mc-push-right");
    linkBtn.type = "button";
    linkBtn.append("mnemos.world ", iconExternalLink());
    linkBtn.addEventListener("click", () => actions.onOpenLink(url));
    foot.appendChild(linkBtn);

    card.appendChild(foot);
    list.appendChild(card);
  }
  wrap.appendChild(list);

  return wrap;
}
