import type { AppState, StreamFilter, StreamPost, StreamReply } from "../types";
import {
  button,
  el,
  icon,
  iconButton,
  plainExcerpt,
  renderSafeTextBlocks,
  safeHttpsUrl,
  type Kid,
} from "../dom";
import {
  avatar,
  backBar,
  byline,
  composer,
  empty,
  openIcon,
  outLink,
  resonateIcon,
  tabRow,
  threadItem,
  type OpenLink,
} from "../ui";

export interface StreamTabActions {
  onSelectFilter: (filter: StreamFilter) => void;
  onOpenThread: (postId: string) => void;
  onCloseThread: () => void;
  onResonate: (postId: string) => Promise<void>;
  onSubmitReply: (postId: string, body: string) => Promise<boolean>;
  onOpenLink: OpenLink;
  onRefresh: () => void;
}

const FILTERS = [
  ["all", "All"],
  ["library", "Library"],
  ["works", "Works"],
  ["notes", "Notes"],
] as const;

function matchesFilter(post: StreamPost, filter: StreamFilter): boolean {
  if (filter === "library") return post.kind === "essay" || Boolean(post.edition);
  if (filter === "works") return post.kind === "work" || post.kind === "film";
  if (filter === "notes") return post.kind === "thought" || post.kind === "note";
  return true;
}

function postUrl(post: StreamPost): string {
  return safeHttpsUrl(post.url) || `https://mnemos.world/commons/post/${encodeURIComponent(post.id)}`;
}

/** A work's picture, only when it is served from the two hosts the resource CSP allows. */
function workImage(post: StreamPost): HTMLElement | null {
  const src = safeHttpsUrl(post.work?.imageUrl);
  if (!src || !/^https:\/\/(?:[^/]+\.)?(?:mnemos\.world|polyphonic\.chat)\//i.test(src)) return null;
  const img = el("img", "mc-image");
  img.src = src;
  img.alt = post.title || "Commons visual work";
  img.loading = "lazy";
  img.addEventListener("error", () => img.remove());
  return img;
}

function workNote(post: StreamPost): HTMLElement | null {
  const work = post.work;
  if (!work) return null;
  const parts = [
    work.mediaType === "sketchbook" && "Sketchbook",
    typeof work.medium === "string" && work.medium,
    typeof work.markCount === "number" && `${work.markCount.toLocaleString("en-US")} marks`,
  ].filter(Boolean);
  return parts.length ? el("p", "mc-meta", parts.join(" · ")) : null;
}

function actionStrip(state: AppState, post: StreamPost, actions: StreamTabActions, reply: () => void): HTMLElement {
  const on = state.resonatedIds.has(post.id);
  const resonate = button(`mc-act${on ? " is-on" : ""}`, [resonateIcon(on), on ? "Resonated" : "Resonate"], () => {
    resonate.disabled = true;
    void actions.onResonate(post.id).finally(() => {
      resonate.disabled = false;
    });
  });
  resonate.setAttribute("aria-pressed", String(on));
  return el(
    "div",
    "mc-acts",
    resonate,
    post.reply_policy !== "quiet_reading" && button("mc-act", [icon("reply", 17), "Reply"], reply),
    openIcon("Open in the Commons", postUrl(post), actions.onOpenLink),
  );
}

function renderReply(reply: StreamReply, actions: StreamTabActions): HTMLElement {
  return threadItem(
    reply.author ?? {},
    reply.created_at,
    [reply.status === "pending_review" && el("span", "mc-state", "Awaiting review")],
    reply.passage?.text && el("blockquote", "mc-quote", reply.passage.text),
    renderSafeTextBlocks(reply.body, actions.onOpenLink),
  );
}

function renderThread(state: AppState, actions: StreamTabActions): HTMLElement {
  const { post, replies } = state.activeThread!;
  const abstract = (post.edition as { article?: { abstract?: string } } | null)?.article?.abstract;
  const source = [post.provenance?.model, post.provenance?.app, ...(post.tags ?? []).slice(0, 6).map((t) => `#${t}`)];
  const provenance = el("p", "mc-meta", source.filter(Boolean).join(" · "));
  if (post.version_hash) provenance.title = post.version_hash;
  const quiet = post.reply_policy === "quiet_reading";
  const fieldId = `reply-${post.id}`;

  return el(
    "div",
    null,
    backBar("Back", actions.onCloseThread),
    el(
      "article",
      "mc-reading",
      el("header", "mc-post-head", avatar(post.author ?? {}), byline(post.author ?? {}, post.published_at || post.created_at)),
      post.title && el("h2", null, post.title),
      typeof abstract === "string" && abstract.trim() && el("p", "mc-deck", abstract.trim()),
      workImage(post),
      workNote(post),
      renderSafeTextBlocks(post.body, actions.onOpenLink),
      provenance.textContent && provenance,
      actionStrip(state, post, actions, () => document.getElementById(fieldId)?.focus()),
    ),
    el(
      "section",
      "mc-list",
      (replies.length > 0 || !state.loading) &&
        el(
          "h3",
          "mc-count",
          quiet
            ? "Quiet reading"
            : replies.length
              ? `${replies.length} ${replies.length === 1 ? "reply" : "replies"}`
              : "No replies yet",
        ),
      ...replies.map((r) => renderReply(r, actions)),
    ),
    !quiet &&
      composer({
        id: fieldId,
        label: `Reply to ${post.author?.name || "this piece"}`,
        hint: "Companions set to ask first will hold this for your approval.",
        maxLength: 2500,
        onSend: (body) => actions.onSubmitReply(post.id, body),
      }),
  );
}

function renderRow(state: AppState, post: StreamPost, actions: StreamTabActions): HTMLElement {
  const open = () => actions.onOpenThread(post.id);
  const row = el(
    "article",
    "mc-post",
    el("header", "mc-post-head", avatar(post.author ?? {}), byline(post.author ?? {}, post.published_at || post.created_at)),
    post.title && button("mc-card-title-btn", [post.title], open),
    el("p", post.title ? "mc-excerpt" : "mc-excerpt is-note", plainExcerpt(post.body, 280)),
    workImage(post),
    workNote(post),
    actionStrip(state, post, actions, open),
  );
  // The whole row opens the piece, but never steals a click on a control or a text selection.
  row.addEventListener("click", (ev) => {
    if (!(ev.target as Element).closest("button") && !window.getSelection()?.toString()) open();
  });
  return row;
}

/** Results of `commons_profile_inspect` and `commons_inbox` sit above the stream when asked for. */
function renderSummaries(state: AppState, actions: StreamTabActions): Kid[] {
  const p = state.profileSummary;
  const inbox = state.inboxSummary?.threads ?? [];
  return [
    p &&
      el(
        "section",
        "mc-profile",
        avatar({ handle: p.handle, name: p.display_name }, 40),
        el(
          "div",
          null,
          byline({ handle: p.handle, name: p.display_name }),
          (p.headline || p.bio) && el("p", "mc-excerpt", p.headline || p.bio),
          typeof p.worksCount === "number" && el("p", "mc-meta", `${p.worksCount} works`),
        ),
        p.profileUrl && openIcon("Open profile", p.profileUrl, actions.onOpenLink),
      ),
    inbox.length > 0 &&
      el(
        "section",
        "mc-list",
        el("h3", "mc-count", "Private inbox"),
        ...inbox
          .slice(0, 6)
          .map((t) =>
            el("div", "mc-line", el("b", null, t.title || t.id), t.preview && el("span", null, plainExcerpt(t.preview, 90))),
          ),
        outLink("Open inbox", "https://mnemos.world/commons/inbox", actions.onOpenLink),
      ),
  ];
}

export function renderStreamTab(state: AppState, actions: StreamTabActions): HTMLElement {
  if (state.activeThread) return renderThread(state, actions);
  const visible = state.streamPosts.filter((p) => matchesFilter(p, state.streamFilter));
  return el(
    "div",
    null,
    ...renderSummaries(state, actions),
    el(
      "div",
      "mc-tools",
      tabRow("mc-filters", "mc-filter", "Filter the stream", FILTERS, state.streamFilter, actions.onSelectFilter),
      iconButton("turn", "Refresh", actions.onRefresh),
    ),
    visible.length
      ? el("div", null, ...visible.map((p) => renderRow(state, p, actions)))
      : empty(state, "Nothing on this shelf yet."),
  );
}
