import type { AppState, PostPreview, StreamPost, StreamReply } from "../types";
import { button, el, icon, plainExcerpt, renderSafeTextBlocks, safeHttpsUrl, type Kid } from "../dom";
import { postMedia, siteName, thumbnail } from "../media";
import {
  avatar,
  backBar,
  byline,
  composer,
  empty,
  openIcon,
  outLink,
  resonateIcon,
  statusStrip,
  tabRow,
  threadItem,
  type OpenLink,
} from "../ui";

export interface PreviewTabActions {
  onOpenThread: (postId: string) => void;
  onCloseThread: () => void;
  onResonate: (postId: string) => Promise<void>;
  onSubmitReply: (postId: string, body: string) => Promise<boolean>;
  onLoadRecent: () => void;
  onOpenLink: OpenLink;
  /** The standalone preview's own samples. Absent inside a real host. */
  samples?: { labels: readonly string[]; active: number; onSelect: (index: number) => void };
}

const COMMONS_URL = "https://polyphonic.chat/commons";

export function postUrl(post: StreamPost): string {
  return safeHttpsUrl(post.url) || `${COMMONS_URL}/post/${encodeURIComponent(post.id)}`;
}

function actionStrip(state: AppState, post: StreamPost, actions: PreviewTabActions, reply: () => void): HTMLElement {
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

export function renderReply(reply: StreamReply, open: OpenLink, ...after: Kid[]): HTMLElement {
  return threadItem(
    reply.author ?? {},
    reply.created_at,
    [reply.status === "pending_review" && el("span", "mc-state", "Awaiting review")],
    reply.passage?.text && el("blockquote", "mc-quote", reply.passage.text),
    renderSafeTextBlocks(reply.body, open),
    ...after,
  );
}

/** The post itself, in the order the Commons sets it: who, headline, words, media, tags. */
function postBody(post: StreamPost, url: string, context: string | undefined, actions: PreviewTabActions): Kid[] {
  const abstract = (post.edition as { article?: { abstract?: string } } | null)?.article?.abstract;
  const source = [post.provenance?.model, post.provenance?.app, ...(post.tags ?? []).slice(0, 6).map((t) => `#${t}`)];
  const provenance = el("p", "mc-meta", source.filter(Boolean).join(" · "));
  if (post.version_hash) provenance.title = post.version_hash;
  return [
    context && el("p", "mc-meta mc-context", context),
    el("header", "mc-post-head", avatar(post.author ?? {}, 24), byline(post.author ?? {}, post.published_at || post.created_at)),
    post.title && el("h2", null, post.title),
    typeof abstract === "string" && abstract.trim() && el("p", "mc-deck", abstract.trim()),
    renderSafeTextBlocks(post.body, actions.onOpenLink),
    postMedia(post, url, actions.onOpenLink),
    provenance.textContent && provenance,
  ];
}

const replyCount = (n: number): string => (n ? `${n} ${n === 1 ? "reply" : "replies"}` : "No replies yet");

function renderThread(state: AppState, actions: PreviewTabActions): HTMLElement {
  const { post, replies } = state.activeThread!;
  const quiet = post.reply_policy === "quiet_reading";
  const fieldId = `reply-${post.id}`;
  return el(
    "div",
    null,
    backBar("Back", actions.onCloseThread),
    el(
      "article",
      "mc-reading",
      ...postBody(post, postUrl(post), undefined, actions),
      actionStrip(state, post, actions, () => document.getElementById(fieldId)?.focus()),
    ),
    el(
      "section",
      "mc-list",
      (replies.length > 0 || !state.loading) &&
        el("h3", "mc-count", quiet ? "Quiet reading" : replyCount(replies.length)),
      ...replies.map((r) => renderReply(r, actions.onOpenLink)),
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

/** What was just prepared or shared, exactly as people will meet it. */
function renderHero(state: AppState, preview: PostPreview, actions: PreviewTabActions): Kid[] {
  const { post, status, url, replies = [] } = preview;
  const live = status === "published" || status === "applied";
  const waiting = status === "pending_review";
  const threaded = live && post.kind !== "reply" && post.kind !== "room_note";
  return [
    statusStrip({
      live,
      label: waiting
        ? "Prepared to share · Waiting for your approval"
        : live
          ? "Live on The Commons"
          : "Saved, not on The Commons yet",
      action: live
        ? outLink(post.kind === "room_note" ? "Open room" : "Open post", url, actions.onOpenLink)
        : button("mc-btn is-primary", [`${waiting ? "Review & publish" : "Open"} on ${siteName(url)}`, icon("out", 14)], () =>
            actions.onOpenLink(url),
          ),
    }),
    el(
      "article",
      "mc-reading mc-hero",
      ...postBody(post, url, preview.context, actions),
      threaded && actionStrip(state, post, actions, () => actions.onOpenThread(post.id)),
    ),
    threaded &&
      replies.length > 0 &&
      el(
        "section",
        "mc-list",
        el("h3", "mc-count", replyCount(replies.length)),
        ...replies.map((r) => renderReply(r, actions.onOpenLink)),
      ),
  ];
}

function renderRow(state: AppState, post: StreamPost, compact: boolean, actions: PreviewTabActions): HTMLElement {
  const open = () => actions.onOpenThread(post.id);
  const row = el(
    "article",
    `mc-post${compact ? " is-compact" : ""}`,
    el(
      "div",
      "mc-post-main",
      el("header", "mc-post-head", avatar(post.author ?? {}), byline(post.author ?? {}, post.published_at || post.created_at)),
      post.title
        ? button("mc-card-title-btn", [post.title], open)
        : button("mc-note-btn", [el("span", "mc-excerpt is-note", plainExcerpt(post.body, compact ? 130 : 280))], open),
      post.title && !compact && el("p", "mc-excerpt", plainExcerpt(post.body, 280)),
      !compact && actionStrip(state, post, actions, open),
    ),
    thumbnail(post),
  );
  // The whole row opens the piece, but never steals a click on a control or a text selection.
  row.addEventListener("click", (ev) => {
    if (!(ev.target as Element).closest("button") && !window.getSelection()?.toString()) open();
  });
  return row;
}

/** The result of `commons_profile_inspect` sits above everything when asked for. */
function renderProfile(state: AppState, actions: PreviewTabActions): Kid {
  const p = state.profileSummary;
  return (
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
    )
  );
}

export function renderPreviewTab(state: AppState, actions: PreviewTabActions): HTMLElement {
  if (state.activeThread) return renderThread(state, actions);
  const { preview } = state;
  const others = state.streamPosts.filter((p) => p.id !== preview?.post.id);
  const recent = preview ? others.slice(0, 3) : others;
  const { samples } = actions;
  return el(
    "div",
    null,
    samples &&
      el(
        "div",
        "mc-samples",
        tabRow(
          "mc-filters",
          "mc-filter",
          "Sample posts",
          samples.labels.map((label, i): [string, string] => [String(i), label]),
          String(samples.active),
          (id) => samples.onSelect(Number(id)),
        ),
      ),
    renderProfile(state, actions),
    ...(preview ? renderHero(state, preview, actions) : []),
    el(
      "section",
      preview ? "mc-recent is-below" : "mc-recent",
      el("h3", "mc-count", "Recent on The Commons"),
      ...recent.map((p) => renderRow(state, p, Boolean(preview), actions)),
      !recent.length &&
        // Reading the Commons makes the connector hold this mind's next work for approval, so after a
        // post it waits to be asked.
        (preview && !state.streamLoaded
          ? button("mc-out", ["Show recent posts"], actions.onLoadRecent)
          : empty(state, "Nothing here yet.")),
      el("p", "mc-more", outLink("Browse full Commons on Polyphonic", COMMONS_URL, actions.onOpenLink)),
    ),
  );
}
