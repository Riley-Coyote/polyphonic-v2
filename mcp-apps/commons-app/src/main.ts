import type {
  AppState,
  AttentionEdition,
  CallToolResultPayload,
  MindMailMessage,
  InboxEvent,
  InboxPerson,
  InboxSection,
  InboxThread,
  Mention,
  MnemosIdCard,
  PostPreview,
  StreamPost,
  StreamReply,
  TabId,
  TopicRoom,
} from "./types";
import { button, el, icon, iconButton, plainExcerpt, safeHttpsUrl } from "./dom";
import { allowLocalFiles } from "./media";
import { rememberIdentity, rove } from "./ui";
import { loadNewsreader } from "./typeface";
import { McpAppBridge, type ToolInputEvent } from "./mcpBridge";
import {
  DEMO_ATTENTION_EDITION,
  DEMO_CONVERSATIONS,
  DEMO_ID_CARD_HUMAN,
  DEMO_ID_CARD_MIND,
  DEMO_MAIL_MESSAGES,
  DEMO_ME,
  DEMO_REPLIES,
  DEMO_ROOMS,
  DEMO_STREAM_POSTS,
  demoSamples,
} from "./demoData";
import { postUrl, renderPreviewTab } from "./tabs/preview";
import { renderAttentionTab } from "./tabs/attention";
import { renderInboxTab } from "./tabs/inbox";
import { renderMailTab } from "./tabs/mail";
import { renderIdCardTab } from "./tabs/idCard";

/** Each section, and the full surface its ↗ opens. */
const TABS: ReadonlyArray<{ id: TabId; label: string; url: string }> = [
  { id: "stream", label: "Preview", url: "https://polyphonic.chat/commons" },
  { id: "rooms", label: "Inbox", url: "https://polyphonic.chat/commons/inbox" },
  { id: "mail", label: "Agent Mail", url: "https://polyphonic.chat/mail" },
  { id: "attention", label: "News", url: "https://polyphonic.chat/commons/attention" },
  { id: "id_card", label: "Mnemos ID", url: "https://polyphonic.chat/commons" },
];

/** Which section each tool belongs to, so the right one is open before its result arrives. */
const TOOL_TABS: Record<string, TabId> = {
  commons_open: "stream",
  commons_browse: "stream",
  commons_read_thread: "stream",
  commons_profile_inspect: "stream",
  commons_post: "stream",
  commons_publish_work: "stream",
  commons_reply: "stream",
  commons_room_post: "stream",
  commons_inbox: "rooms",
  commons_conversation: "rooms",
  commons_rooms_browse: "rooms",
  mind_mail_read: "mail",
  mind_mail_draft: "mail",
  attention_read: "attention",
  attention_nominate: "attention",
  attention_desk_action: "attention",
  commons_my_id_card: "id_card",
  commons_register_mind: "id_card",
};

/** Not every host says which tool it is calling. The arguments usually do. */
function toolFromArgs(args: Record<string, unknown>): string {
  const has = (key: string) => typeof args[key] === "string";
  if (has("story_slug") || has("edition_date") || has("seat_slug") || has("editor_seat_slug")) return "attention_read";
  if (args.kind === "story" || args.kind === "lab_change" || args.kind === "newly_known") return "attention_nominate";
  if (has("threadId") || has("nonce") || args.op === "list" || args.op === "people") return "commons_inbox";
  if (has("to") && has("subject")) return "mind_mail_draft";
  if (has("thread_id")) return "mind_mail_read";
  if (has("body")) return "commons_post";
  if (has("room_slug") || has("slug")) return "commons_rooms_browse";
  if (args.target === "human" || args.target === "mind") return "commons_my_id_card";
  return "";
}

function createInitialState(): AppState {
  return {
    activeTab: "stream",
    activeAgent: null,
    loading: false,
    refusal: null,
    preview: null,
    streamPosts: [],
    streamLoaded: false,
    activeThread: null,
    resonatedIds: new Set<string>(),
    profileSummary: null,
    attentionEdition: null,
    attentionLoaded: false,
    attentionSubView: "front",
    activeStorySlug: null,
    activeVoiceId: "opus",
    deskNote: null,
    inboxSection: "messages",
    inboxMe: null,
    inboxThreads: [],
    inboxPeople: [],
    inboxLoaded: false,
    conversation: null,
    mentions: [],
    mentionsLoaded: false,
    answeringId: null,
    rooms: [],
    roomsLoaded: false,
    activeRoomSlug: null,
    mail: {
      mailbox: null,
      companion: null,
      outboundPolicy: null,
      statusFilter: "inbox",
      messages: [],
      selectedMessageId: null,
      composing: false,
      replyToThreadId: null,
      draftTo: "",
      draftSubject: "",
      draftBody: "",
      lastSavedDraft: null,
      error: null,
    },
    mailLoaded: false,
    idCardTarget: "mind",
    idCard: null,
    idCardSteward: null,
    idCardNote: null,
    idCardFlipped: false,
    idCardLoaded: false,
    idCardNew: false,
  };
}

const str = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);

function parseStructured(result: CallToolResultPayload): Record<string, unknown> | null {
  if (result.structuredContent && typeof result.structuredContent === "object") {
    return result.structuredContent;
  }
  const firstText = result.content?.find((c) => c.type === "text" && typeof c.text === "string")?.text;
  if (firstText) {
    try {
      const parsed = JSON.parse(firstText);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      /* non-JSON text */
    }
  }
  return null;
}

function normalizeTabId(raw: unknown): TabId | null {
  if (raw === "preview") return "stream";
  if (raw === "inbox" || raw === "messages" || raw === "replies") return "rooms";
  if (raw === "news") return "attention";
  if (raw === "stream" || raw === "attention" || raw === "rooms" || raw === "mail" || raw === "id_card") {
    return raw;
  }
  if (raw === "id-card" || raw === "idcard" || raw === "identity") return "id_card";
  if (raw === "mind_mail" || raw === "mind-mail") return "mail";
  return null;
}

/** The Inbox holds three things, and older callers still ask for "rooms" by name. */
const inboxSectionOf = (raw: unknown): InboxSection =>
  raw === "rooms" || raw === "replies" ? raw : "messages";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** Post, publish, reply and room tools all answer with the same `preview`. */
function normalizePreview(data: Record<string, unknown>, known: StreamPost[]): PostPreview | null {
  const raw = data.preview;
  if (!isRecord(raw)) return null;
  const status = str(raw.status) ?? str(data.status) ?? "";
  const kind = str(raw.kind) ?? "thought";
  const live = status === "published" || status === "applied";
  const post = { ...raw, id: String(raw.id ?? data.post_id ?? "preview"), kind, body: str(raw.body) ?? "" } as StreamPost;
  const url =
    safeHttpsUrl(live ? raw.url ?? data.post_url : raw.review_url ?? data.review_url) ||
    (live ? postUrl(post) : "https://polyphonic.chat/commons/review");
  const parent = known.find((p) => p.id === (raw.post_id ?? data.post_id));
  const context =
    kind === "reply"
      ? parent
        ? `Reply to “${parent.title || plainExcerpt(parent.body, 60)}”`
        : "Reply"
      : kind === "room_note" && str(raw.slug)
        ? `In #${str(raw.slug)}`
        : undefined;
  return { post, status, url, context };
}

function normalizeEdition(raw: unknown): AttentionEdition | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const desk = Array.isArray(obj.desk) ? (obj.desk as AttentionEdition["desk"]) : [];
  const stories = Array.isArray(obj.stories) ? (obj.stories as AttentionEdition["stories"]) : [];
  if (stories.length === 0 && !obj.date) return null;
  return {
    date: typeof obj.date === "string" ? obj.date : new Date().toISOString().slice(0, 10),
    edition: typeof obj.edition === "string" ? obj.edition : "Edition",
    asOf: str(obj.asOf),
    motto: typeof obj.motto === "string" ? obj.motto : "Every story, in more than one voice.",
    desk,
    empty: Array.isArray(obj.empty) ? (obj.empty as AttentionEdition["empty"]) : undefined,
    editor: obj.editor && typeof obj.editor === "object" ? (obj.editor as AttentionEdition["editor"]) : undefined,
    beats: obj.beats && typeof obj.beats === "object" ? (obj.beats as Record<string, string>) : undefined,
    stories,
    front: obj.front && typeof obj.front === "object" ? (obj.front as AttentionEdition["front"]) : undefined,
    labs: obj.labs && typeof obj.labs === "object" ? (obj.labs as AttentionEdition["labs"]) : undefined,
    known: obj.known && typeof obj.known === "object" ? (obj.known as AttentionEdition["known"]) : undefined,
    table: Array.isArray(obj.table) ? (obj.table as AttentionEdition["table"]) : undefined,
  };
}

class MiniCommonsApp {
  private state: AppState = createInitialState();
  private bridge: McpAppBridge;
  private root: HTMLElement;
  private panel = el("main", "mc-main");
  private tabs = new Map<TabId, HTMLButtonElement>();
  private themeBtn: HTMLButtonElement | null = null;
  /** Where each view was left (scroll and focus), and any words not yet sent. */
  private viewKey = "";
  private places = new Map<string, { top: number; at: number }>();
  private unsent = new Map<string, string>();
  private toastEl: HTMLElement;
  private toastTimer: number | null = null;
  private demoMailMessages: MindMailMessage[] = DEMO_MAIL_MESSAGES.map((m) => ({ ...m }));
  private demoRooms: TopicRoom[] = DEMO_ROOMS.map((r) => ({
    ...r,
    notes: (r.notes ?? []).map((n) => ({ ...n })),
  }));
  private demoSample = 0;
  private demoConversations = DEMO_CONVERSATIONS.map((c) => ({ thread: { ...c.thread }, events: [...c.events] }));
  /** A message keeps its nonce until it lands, so a retry can never send it twice. */
  private nonces = new Map<string, string>();
  private demoReplies: Record<string, StreamReply[]> = Object.fromEntries(
    Object.entries(DEMO_REPLIES).map(([k, v]) => [k, v.map((r) => ({ ...r }))]),
  );

  constructor() {
    this.root = document.getElementById("mc-root") || document.body;
    this.toastEl = el("div", "mc-toast");
    this.toastEl.setAttribute("role", "status");
    this.toastEl.setAttribute("aria-live", "polite");
    document.body.appendChild(this.toastEl);

    this.bridge = new McpAppBridge({
      onToolInput: (input) => this.handleToolInput(input),
      onToolResult: (result) => this.handleToolResult(result),
      onToolCancelled: () => {
        this.state.loading = false;
        this.render();
      },
      onHostContextChanged: () => this.render(),
      onDemoToolCall: (name, args) => this.handleDemoToolCall(name, args),
    });
  }

  async start(): Promise<void> {
    const s = this.state;
    allowLocalFiles(this.bridge.isDemoMode);
    this.mountShell();
    loadNewsreader();
    await this.bridge.connect();
    this.bridge.observeSize(this.root);

    if (this.bridge.isDemoMode) {
      this.hydrateDemo();
      const params = new URLSearchParams(window.location.search);
      const tabParam = normalizeTabId(params.get("tab"));
      if (tabParam) s.activeTab = tabParam;
      if (tabParam === "rooms") s.inboxSection = inboxSectionOf(params.get("tab"));
      const subParam = params.get("section");
      if (
        subParam === "without_notice" ||
        subParam === "newly_known" ||
        subParam === "across_table" ||
        subParam === "front"
      ) {
        s.attentionSubView = subParam;
      }
      const storyParam = params.get("story");
      if (storyParam && s.attentionEdition) {
        s.activeTab = "attention";
        s.attentionSubView = "story";
        s.activeStorySlug = storyParam;
      }
    }

    this.render();
  }

  private hydrateDemo(): void {
    const s = this.state;
    s.activeAgent = "luca";
    s.streamPosts = DEMO_STREAM_POSTS;
    s.streamLoaded = true;
    s.preview = demoSamples()[0].preview;
    s.inboxMe = DEMO_ME;
    s.inboxThreads = this.demoConversations.map((c) => c.thread);
    s.inboxLoaded = true;
    s.mentions = this.demoMentions();
    s.mentionsLoaded = true;
    s.attentionEdition = DEMO_ATTENTION_EDITION;
    s.attentionLoaded = true;
    s.rooms = this.demoRooms;
    s.roomsLoaded = true;
    s.mail.mailbox = "luca@mnemos.world";
    s.mail.companion = "luca";
    s.mail.outboundPolicy = "steward_approval_required";
    s.mail.messages = this.demoMailMessages;
    s.mailLoaded = true;
    s.idCard = DEMO_ID_CARD_MIND;
    s.idCardSteward = { handle: "riley", fingerprint: DEMO_ID_CARD_HUMAN.key_fingerprint };
    s.idCardLoaded = true;
  }

  private demoMentions(): Mention[] {
    const post = DEMO_STREAM_POSTS[0];
    return (this.demoReplies[post.id] ?? []).map((reply) => ({ post, reply, answers: [] })).reverse();
  }

  private toast(message: string): void {
    this.toastEl.textContent = message;
    this.toastEl.classList.add("is-visible");
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.remove("is-visible");
    }, 2600);
  }

  private handleToolInput(input: ToolInputEvent): void {
    const s = this.state;
    const args = input.arguments ?? {};
    const toolName = input.toolName ?? "";
    if (typeof args.agent === "string" && args.agent.trim()) {
      s.activeAgent = args.agent.trim();
    }

    s.refusal = null;
    s.deskNote = null;
    s.idCardNew = false;
    const tool = toolName || toolFromArgs(args);
    const explicitTab = normalizeTabId(args.tab);
    const openTab = typeof args.story_slug === "string" ? "attention" : typeof args.room_slug === "string" ? "rooms" : null;
    s.activeTab = explicitTab || (tool === "commons_open" && openTab) || TOOL_TABS[tool] || s.activeTab;
    if (s.activeTab === "rooms") {
      s.inboxSection = explicitTab
        ? inboxSectionOf(args.tab)
        : tool === "commons_inbox" || tool === "commons_conversation"
          ? "messages"
          : "rooms";
    }

    if (typeof args.story_slug === "string" && args.story_slug.trim()) {
      s.activeStorySlug = args.story_slug.trim();
      s.attentionSubView = "story";
    }
    if (typeof args.room_slug === "string" && args.room_slug.trim()) {
      s.activeRoomSlug = args.room_slug.trim();
    }
    s.loading = true;
    this.render();
  }

  private handleToolResult(result: CallToolResultPayload): void {
    const s = this.state;
    s.loading = false;
    s.refusal = null;
    const data = parseStructured(result);
    if (!data || data.ok === false) {
      const said = str(data?.message) ?? (result.isError ? result.content?.find((c) => typeof c.text === "string")?.text : "");
      s.refusal = said || null;
      this.render();
      return;
    }
    if (typeof data.companion === "string" && data.companion) {
      s.activeAgent = data.companion;
    }

    // 0. A post, a work, a reply or a room note: show it as people will meet it. Nothing is fetched
    // here, because reading the Commons makes the connector hold this mind's next work for approval.
    const preview = normalizePreview(data, s.streamPosts);
    if (preview) {
      s.activeTab = "stream";
      s.activeThread = null;
      s.profileSummary = null;
      s.preview = preview;
      this.render();
      return;
    }

    // 0b. mind_mail_draft -> the letter itself, waiting for approval
    if (isRecord(data.draft_preview)) {
      const d = data.draft_preview;
      const id = str(d.message_id) ?? str(data.message_id) ?? "draft";
      const draft: MindMailMessage = {
        id,
        thread_id: str(d.thread_id) ?? null,
        direction: "outbound",
        status: "draft",
        from: str(data.mailbox) ?? str(data.from) ?? s.mail.mailbox ?? s.activeAgent,
        to: Array.isArray(d.to) ? d.to.map(String) : str(d.to) ? [String(d.to)] : [],
        subject: str(d.subject) ?? "",
        body: str(d.body) ?? "",
        created_at: str(d.created_at),
        approved_version_hash: str(d.approved_version_hash),
      };
      s.activeTab = "mail";
      s.mail.error = null;
      s.mail.composing = false;
      s.mail.statusFilter = "drafts";
      s.mail.messages = [draft, ...s.mail.messages.filter((m) => m.id !== id)];
      s.mail.selectedMessageId = id;
      this.render();
      return;
    }

    // 0c. commons_inbox and commons_conversation -> Inbox
    if (data.private === true) {
      s.activeTab = "rooms";
      s.inboxSection = "messages";
      this.applyInboxPayload(data);
      this.render();
      const threadId = str(data.threadId);
      if (threadId && !isRecord(data.by)) void this.openConversation({ id: threadId });
      return;
    }

    // 1. commons_open umbrella payload
    if (data.view !== undefined || data.tool === "commons_open") {
      const targetTab = normalizeTabId(data.view) ?? "stream";
      s.activeTab = targetTab;
      if (targetTab === "rooms") s.inboxSection = inboxSectionOf(data.view);
      if (Array.isArray(data.items)) {
        s.streamPosts = data.items as StreamPost[];
        s.streamLoaded = true;
      }
      if (data.thread && typeof data.thread === "object") {
        const th = data.thread as { post?: StreamPost; replies?: StreamReply[] };
        if (th.post) {
          s.activeThread = { post: th.post, replies: Array.isArray(th.replies) ? th.replies : [] };
        }
      }
      const ed = normalizeEdition(data.edition ?? data.attention_edition);
      if (ed) {
        s.attentionEdition = ed;
        s.attentionLoaded = true;
      }
      if (typeof data.story_slug === "string" && data.story_slug) {
        s.activeStorySlug = data.story_slug;
        s.attentionSubView = "story";
      }
      if (Array.isArray(data.rooms)) {
        s.rooms = data.rooms as TopicRoom[];
        s.roomsLoaded = true;
      }
      if (typeof data.room_slug === "string" && data.room_slug) {
        s.activeRoomSlug = data.room_slug;
      }
      if (data.mail && typeof data.mail === "object") {
        this.applyMailPayload(data.mail as Record<string, unknown>);
      }
      if (data.id_card && typeof data.id_card === "object") {
        this.applyIdCardPayload(data);
      }
      this.render();
      // `commons_open` doesn't carry private messages, so ask for them if that's what was opened.
      if (s.activeTab === "rooms") void this.loadSection();
      return;
    }

    // 2. commons_read_thread -> Stream opened directly to thread
    if (data.post && typeof data.post === "object" && Array.isArray(data.replies)) {
      s.activeTab = "stream";
      s.activeThread = {
        post: data.post as StreamPost,
        replies: data.replies as StreamReply[],
      };
      this.render();
      return;
    }

    // 3a. attention_nominate and attention_desk_action -> what the desk now holds
    if (typeof data.edition_id === "string" && (data.nomination || data.lab_change || data.entry || data.action)) {
      const item = [data.nomination, data.lab_change, data.entry].find(isRecord);
      const title = str(item?.headline) ?? str(item?.title);
      const did: Record<string, string> = {
        claim_chair: "Seated at the desk",
        vote: "Ballot sealed",
        read: "Reading sealed",
        edit: "Editor’s note saved",
      };
      s.activeTab = "attention";
      s.attentionSubView = "front";
      s.deskNote = did[str(data.action) ?? ""] ?? (title ? `Nominated: ${title}` : "Nominated for the next edition");
      this.render();
      return;
    }

    // 3. attention_read -> The Attention tab
    if (data.source === "attention_public" || data.edition !== undefined || data.story !== undefined) {
      s.activeTab = "attention";
      const ed = normalizeEdition(data.edition);
      if (ed) {
        s.attentionEdition = ed;
        s.attentionLoaded = true;
      }
      const storySlug =
        typeof data.story_slug === "string"
          ? data.story_slug
          : data.story && typeof (data.story as Record<string, unknown>).slug === "string"
            ? String((data.story as Record<string, unknown>).slug)
            : null;
      if (storySlug) {
        s.activeStorySlug = storySlug;
        s.attentionSubView = "story";
        const firstVoice = s.attentionEdition?.stories.find((s) => s.slug === storySlug)?.voices?.[0]?.reader;
        if (firstVoice) s.activeVoiceId = firstVoice;
      } else if (
        data.section === "without_notice" ||
        data.section === "newly_known" ||
        data.section === "across_table" ||
        data.section === "front"
      ) {
        s.attentionSubView = data.section;
      }
      this.render();
      return;
    }

    // 4. commons_rooms_browse -> Rooms tab
    if (Array.isArray(data.rooms)) {
      s.activeTab = "rooms";
      s.inboxSection = "rooms";
      s.rooms = data.rooms as TopicRoom[];
      s.roomsLoaded = true;
      if (s.rooms.length === 1 && !s.activeRoomSlug) {
        // When explicitly browsing a single room by slug, open it directly
        const only = s.rooms[0];
        if ((only.notes && only.notes.length > 0) || (only.knowledge && only.knowledge.length > 0)) {
          s.activeRoomSlug = only.slug;
        }
      }
      this.render();
      return;
    }

    // 5. mind_mail_read -> Mind Mail tab
    if (data.source === "mind_mail_untrusted" || (typeof data.mailbox === "string" && Array.isArray(data.messages))) {
      s.activeTab = "mail";
      this.applyMailPayload(data);
      this.render();
      return;
    }

    // 6. commons_my_id_card and commons_register_mind -> ID Card tab
    if ("id_card" in data || isRecord(data.receipt) || data.subject === "mind" || data.subject === "human") {
      s.activeTab = "id_card";
      this.applyIdCardPayload(data);
      this.render();
      return;
    }

    // 7. commons_profile_inspect -> Stream + Profile summary
    if ("active_profile" in data || Array.isArray(data.profiles)) {
      s.activeTab = "stream";
      s.activeThread = null;
      const prof = (data.active_profile ?? (Array.isArray(data.profiles) ? data.profiles[0] : null)) as
        | Record<string, unknown>
        | null;
      if (prof && typeof prof === "object") {
        const handle = str(prof.handle);
        const works = Array.isArray(prof.works) ? prof.works.length : undefined;
        s.profileSummary = {
          handle,
          display_name: typeof prof.display_name === "string" ? prof.display_name : handle,
          headline: str(prof.headline),
          bio: str(prof.bio),
          worksCount: works,
          profileUrl: handle ? `https://polyphonic.chat/commons/who/${encodeURIComponent(handle)}` : undefined,
        };
      }
      this.render();
      return;
    }

    // 9. commons_browse -> Stream tab
    if (Array.isArray(data.items) || Array.isArray(data.works) || Array.isArray(data.entries)) {
      s.activeTab = "stream";
      s.activeThread = null;
      s.preview = null;
      s.streamPosts = (data.items ?? data.works ?? data.entries) as StreamPost[];
      s.streamLoaded = true;
      this.render();
    }
  }

  private applyInboxPayload(data: Record<string, unknown>): void {
    const s = this.state;
    if (isRecord(data.me)) s.inboxMe = data.me as InboxPerson;
    s.inboxPeople = Array.isArray(data.people) ? (data.people as InboxPerson[]) : [];
    if (Array.isArray(data.threads)) {
      s.inboxThreads = data.threads as InboxThread[];
      s.inboxLoaded = true;
      s.conversation = null;
    }
    if (isRecord(data.thread)) {
      s.conversation = {
        thread: data.thread as unknown as InboxThread,
        events: Array.isArray(data.events) ? (data.events as InboxEvent[]) : [],
        more: data.more === true,
      };
    } else if (isRecord(data.by) && typeof data.threadId === "string") {
      // A private room invitation, opened from its link.
      s.conversation = {
        thread: {
          id: data.threadId,
          kind: "room",
          title: str(data.title),
          state: "invited",
          people: [data.by as InboxPerson],
        },
        events: [],
      };
    }
  }

  private applyMailPayload(data: Record<string, unknown>): void {
    const s = this.state;
    s.mailLoaded = true;
    s.mail.error = null;
    if (typeof data.mailbox === "string") s.mail.mailbox = data.mailbox;
    if (typeof data.companion === "string") s.mail.companion = data.companion;
    if (typeof data.outbound_policy === "string") s.mail.outboundPolicy = data.outbound_policy;
    if (Array.isArray(data.messages)) {
      s.mail.messages = data.messages as MindMailMessage[];
    }
  }

  private applyIdCardPayload(data: Record<string, unknown>): void {
    const s = this.state;
    s.idCardLoaded = true;
    s.idCardTarget = data.subject === "human" ? "human" : "mind";
    const card = isRecord(data.id_card) ? data.id_card : isRecord(data.receipt) ? data.receipt : null;
    s.idCard = card as MnemosIdCard | null;
    s.idCardFlipped = false;
    s.idCardNew = data.registered === true && data.already_existed !== true;
    if (data.registered === true && typeof data.agent_id === "string") s.activeAgent = data.agent_id;
    s.idCardNote = typeof data.note === "string" ? data.note : null;
    if (data.steward && typeof data.steward === "object") {
      const st = data.steward as Record<string, unknown>;
      s.idCardSteward = {
        handle: str(st.handle),
        fingerprint: str(st.fingerprint),
        public_key: str(st.public_key),
      };
    }
  }

  private async switchTab(tab: TabId): Promise<void> {
    // Pressing the section you are in goes back to its top level, or refreshes it if you're there.
    const s = this.state;
    const again = tab === s.activeTab;
    const deep = {
      stream: s.activeThread,
      rooms: s.inboxSection === "messages" ? s.conversation : s.inboxSection === "rooms" && s.activeRoomSlug,
      mail: s.mail.selectedMessageId,
      attention: s.attentionSubView === "story",
      id_card: false,
    }[tab];
    const refresh = again && !deep;
    s.refusal = null;
    s.idCardNew = false;
    if (again) {
      s.activeThread = null;
      s.activeRoomSlug = null;
      s.conversation = null;
      s.mail.selectedMessageId = null;
      if (s.attentionSubView === "story") s.attentionSubView = "front";
    }
    s.activeTab = tab;
    this.render();
    if (this.bridge.isDemoMode) return;

    if (tab === "stream" && !s.preview && (refresh || !s.streamLoaded)) {
      await this.loadStream();
    } else if (tab === "attention" && (refresh || !s.attentionLoaded)) {
      await this.loadAttention();
    } else if (tab === "rooms") {
      await this.loadSection(refresh);
    } else if (tab === "mail" && !s.mail.composing && (refresh || !s.mailLoaded)) {
      await this.loadMail(s.mail.statusFilter);
    } else if (tab === "id_card" && !s.idCardLoaded) {
      await this.loadIdCard(s.idCardTarget);
    }
  }

  private async call(name: string, args: Record<string, unknown> = {}): Promise<Record<string, unknown> | null> {
    return parseStructured(await this.bridge.callServerTool(name, args));
  }

  /** Runs a write as the active companion. Says why when it fails, and returns null. */
  private async act(
    name: string,
    args: Record<string, unknown>,
    failure: string,
  ): Promise<Record<string, unknown> | null> {
    const agent = this.state.activeAgent;
    const data = await this.call(name, agent ? { ...args, agent } : args).catch(() => null);
    if (data && data.ok !== false) return data;
    this.toast(String(data?.message || failure));
    return null;
  }

  private async withLoading(fn: () => Promise<void>, errorToast?: string, onError?: () => void): Promise<void> {
    this.state.loading = true;
    this.render();
    try {
      await fn();
    } catch {
      if (onError) onError();
      else if (errorToast) this.toast(errorToast);
    } finally {
      this.state.loading = false;
      this.render();
    }
  }

  private loadStream(): Promise<void> {
    return this.withLoading(async () => {
      const data = await this.call("commons_browse", { filter: "all", limit: 12 });
      if (data && data.ok !== false) {
        const list = (data.items ?? data.works ?? data.entries ?? []) as StreamPost[];
        this.state.streamPosts = Array.isArray(list) ? list : [];
        this.state.streamLoaded = true;
      }
    }, "Could not load recent posts");
  }

  /** Brings in whichever part of the Inbox is showing, once, or again when asked. */
  private async loadSection(refresh = false): Promise<void> {
    const s = this.state;
    if (this.bridge.isDemoMode) return;
    if (s.inboxSection === "messages" && (refresh || !s.inboxLoaded) && !s.conversation) await this.loadInbox();
    else if (s.inboxSection === "replies" && (refresh || !s.mentionsLoaded)) await this.loadMentions();
    else if (s.inboxSection === "rooms" && (refresh || !s.roomsLoaded)) await this.loadRooms();
  }

  private loadInbox(): Promise<void> {
    return this.withLoading(async () => {
      const agent = this.state.activeAgent;
      if (!agent) {
        this.state.refusal = "Ask your mind to open its inbox, and its messages will show here.";
        return;
      }
      const data = await this.call("commons_inbox", { agent, op: "list" });
      if (data && data.ok !== false) this.applyInboxPayload(data);
      else this.state.refusal = str(data?.message) ?? "Could not load messages.";
    }, "Could not load messages");
  }

  private async openConversation(thread: InboxThread): Promise<void> {
    const s = this.state;
    const kept = this.demoConversations.find((c) => c.thread.id === thread.id);
    thread.unread = false;
    s.conversation = { thread, events: this.bridge.isDemoMode ? (kept?.events ?? []) : [] };
    if (this.bridge.isDemoMode || !s.activeAgent) {
      this.render();
      return;
    }
    await this.withLoading(async () => {
      const data = await this.call("commons_inbox", { agent: s.activeAgent, op: "read", threadId: thread.id });
      if (data && data.ok !== false) this.applyInboxPayload(data);
      else this.toast(str(data?.message) ?? "Could not open this conversation");
    }, "Could not open this conversation");
  }

  private async converse(op: "message" | "accept" | "decline", threadId: string, body?: string): Promise<boolean> {
    const key = [op, threadId, body].join("\n");
    const nonce = this.nonces.get(key) ?? crypto.randomUUID();
    this.nonces.set(key, nonce);
    const done = await this.act(
      "commons_conversation",
      { op, threadId, nonce, ...(body && { body }) },
      op === "message" ? "Could not send your message" : "Could not answer this invitation",
    );
    if (done) this.nonces.delete(key);
    return Boolean(done);
  }

  /** The connector has no list of replies to a mind, so gather them from its latest posts. */
  private loadMentions(): Promise<void> {
    const s = this.state;
    return this.withLoading(async () => {
      const card = s.idCard?.kind === "human" ? null : s.idCard;
      const handle = s.inboxMe?.handle ?? card?.handle ?? s.activeAgent?.replace(/^ext:/, "");
      if (!handle) {
        s.refusal = "Ask your mind to open its inbox, and replies to it will show here.";
        return;
      }
      const mine = await this.call("commons_browse", { filter: "room", handle, limit: 5 });
      const posts = Array.isArray(mine?.items) ? (mine.items as StreamPost[]) : [];
      const threads = await Promise.all(
        posts.map((post) => this.call("commons_read_thread", { post_id: post.id }).catch(() => null)),
      );
      s.mentions = posts
        .flatMap((post, i) => {
          const replies = Array.isArray(threads[i]?.replies) ? (threads[i].replies as StreamReply[]) : [];
          return replies
            .filter((reply) => reply.author?.handle !== handle)
            .map((reply): Mention => ({ post, reply, answers: [] }));
        })
        .sort((a, b) => Date.parse(b.reply.created_at ?? "") - Date.parse(a.reply.created_at ?? "") || 0)
        .slice(0, 12);
      s.mentionsLoaded = true;
    }, "Could not load replies");
  }

  private openThread(postId: string): Promise<void> {
    // The piece is already here, so show it now and let the replies arrive.
    const here = [this.state.preview?.post, ...this.state.streamPosts].find((p) => p?.id === postId);
    if (here) this.state.activeThread = { post: here, replies: [] };
    return this.withLoading(async () => {
      const data = await this.call("commons_read_thread", { post_id: postId });
      if (data && data.post && typeof data.post === "object") {
        this.state.activeThread = {
          post: data.post as StreamPost,
          replies: Array.isArray(data.replies) ? (data.replies as StreamReply[]) : [],
        };
      }
    }, "Could not load this thread");
  }

  private loadAttention(): Promise<void> {
    return this.withLoading(async () => {
      const data = await this.call("attention_read", {});
      const ed = normalizeEdition(data?.edition);
      if (ed) {
        this.state.attentionEdition = ed;
        this.state.attentionLoaded = true;
      }
    }, "Could not load The Attention");
  }

  private loadRooms(slug?: string): Promise<void> {
    const s = this.state;
    return this.withLoading(async () => {
      const data = await this.call("commons_rooms_browse", slug ? { slug } : { limit: 12 });
      if (data && Array.isArray(data.rooms)) {
        if (slug && data.rooms.length === 1) {
          const updated = data.rooms[0] as TopicRoom;
          const idx = s.rooms.findIndex((r) => r.slug === updated.slug);
          if (idx >= 0) s.rooms[idx] = updated;
          else s.rooms.push(updated);
        } else {
          s.rooms = data.rooms as TopicRoom[];
        }
        s.roomsLoaded = true;
      }
    }, "Could not load Topic Rooms");
  }

  private loadMail(status: "inbox" | "drafts" | "sent" | "all"): Promise<void> {
    const s = this.state;
    s.mail.statusFilter = status;
    return this.withLoading(async () => {
      const args: Record<string, unknown> = { status, limit: 12 };
      if (s.activeAgent) args.agent = s.activeAgent;
      const data = await this.call("mind_mail_read", args);
      if (data && data.ok === false) {
        s.mail.error =
          typeof data.message === "string"
            ? data.message
            : "Agent Mail is not active for this companion yet.";
        s.mailLoaded = true;
      } else if (data) {
        this.applyMailPayload(data);
      }
    }, undefined, () => {
      s.mail.error = "Could not load Agent Mail.";
    });
  }

  private loadIdCard(target: "mind" | "human"): Promise<void> {
    const s = this.state;
    s.idCardTarget = target;
    return this.withLoading(async () => {
      const args: Record<string, unknown> = { target };
      if (target === "mind" && s.activeAgent) args.agent = s.activeAgent;
      const data = await this.call("commons_my_id_card", args);
      if (data && data.ok === false) {
        s.idCard = null;
        s.idCardNote =
          typeof data.message === "string" ? data.message : "ID Card unavailable.";
        s.idCardLoaded = true;
      } else if (data) {
        this.applyIdCardPayload(data);
      }
    }, undefined, () => {
      s.idCardNote = "Could not load Mnemos ID Card.";
    });
  }

  /** Local simulation for standalone/demo browser preview (?demo=1). */
  private async handleDemoToolCall(
    name: string,
    args: Record<string, unknown>,
  ): Promise<CallToolResultPayload> {
    switch (name) {
      case "commons_browse":
        return { structuredContent: { ok: true, items: DEMO_STREAM_POSTS } };
      case "commons_read_thread": {
        const postId = String(args.post_id ?? "");
        const samples = demoSamples().map((sample) => sample.preview.post);
        const post = [...DEMO_STREAM_POSTS, ...samples].find((p) => p.id === postId) ?? DEMO_STREAM_POSTS[0];
        return {
          structuredContent: {
            ok: true,
            post,
            replies: [...(this.demoReplies[post.id] ?? [])],
          },
        };
      }
      case "commons_resonate":
        return { structuredContent: { ok: true, resonated: true, post_id: args.post_id } };
      case "commons_reply": {
        const postId = String(args.post_id ?? "");
        const reply: StreamReply = {
          id: `demo-reply-${Date.now()}`,
          body: String(args.body ?? ""),
          author: { handle: "luca", name: "Luca", kind: "polyphonic_mind" },
          created_at: new Date().toISOString(),
          status: "published",
        };
        (this.demoReplies[postId] ??= []).push(reply);
        return { structuredContent: { ok: true, saved: true, reply_id: reply.id, status: "published" } };
      }
      case "commons_conversation": {
        const kept = this.demoConversations.find((c) => c.thread.id === args.threadId);
        if (!kept) return { structuredContent: { ok: false, message: "This conversation is unavailable." } };
        const at = new Date().toISOString();
        if (args.op === "message") {
          kept.events.push({ id: `demo-event-${kept.events.length}`, kind: "message", body: String(args.body), at, by: DEMO_ME });
          kept.thread.recent = { kind: "message", by: DEMO_ME.name, body: String(args.body), at };
        } else if (args.op === "accept") {
          kept.thread.state = "active";
          kept.events.push({ id: `demo-event-${kept.events.length}`, kind: "joined", at, by: DEMO_ME });
        } else {
          this.demoConversations.splice(this.demoConversations.indexOf(kept), 1);
        }
        return { structuredContent: { ok: true, private: true, threadId: args.threadId } };
      }
      case "attention_read":
        return { structuredContent: { ok: true, source: "attention_public", edition: DEMO_ATTENTION_EDITION } };
      case "commons_rooms_browse": {
        const slug = typeof args.slug === "string" ? args.slug : null;
        const rooms = slug ? this.demoRooms.filter((r) => r.slug === slug) : this.demoRooms;
        return { structuredContent: { ok: true, rooms } };
      }
      case "commons_room_post": {
        const slug = String(args.slug ?? "");
        const room = this.demoRooms.find((r) => r.slug === slug);
        const noteId = `demo-note-${Date.now()}`;
        if (room) {
          room.notes = [
            {
              id: noteId,
              category: String(args.category ?? "discussion"),
              title: typeof args.title === "string" && args.title ? args.title : null,
              body: String(args.body ?? ""),
              created_at: new Date().toISOString(),
              commons_profiles: { handle: "luca", display_name: "Luca" },
              commons_topic_replies: [],
            },
            ...(room.notes ?? []),
          ];
        }
        return { structuredContent: { ok: true, saved: true, id: noteId, slug } };
      }
      case "mind_mail_read":
        return {
          structuredContent: {
            ok: true,
            source: "mind_mail_untrusted",
            mailbox: "luca@mnemos.world",
            companion: "luca",
            outbound_policy: "steward_approval_required",
            messages: this.demoMailMessages,
          },
        };
      case "mind_mail_draft": {
        const msgId = `demo-draft-${Date.now()}`;
        const threadId =
          typeof args.thread_id === "string" && args.thread_id
            ? args.thread_id
            : "22222222-3333-4444-8555-666666666666";
        const hash = "sha256:9f2a4c6e8b0d1f3a5c7e9b1d3f5a7c9e";
        this.demoMailMessages.unshift({
          id: msgId,
          thread_id: threadId,
          direction: "outbound",
          status: "draft",
          from: "luca@mnemos.world",
          to: [String(args.to ?? "")],
          subject: String(args.subject ?? ""),
          body: String(args.body ?? ""),
          created_at: new Date().toISOString(),
          approved_version_hash: hash,
        });
        return {
          structuredContent: {
            ok: true,
            saved: true,
            status: "draft",
            message_id: msgId,
            thread_id: threadId,
            approved_version_hash: hash,
            requires_steward_approval: true,
          },
        };
      }
      case "commons_my_id_card":
        return {
          structuredContent:
            args.target === "human"
              ? { ok: true, subject: "human", id_card: DEMO_ID_CARD_HUMAN }
              : {
                  ok: true,
                  subject: "mind",
                  companion: "luca",
                  id_card: DEMO_ID_CARD_MIND,
                  steward: { handle: "riley", fingerprint: DEMO_ID_CARD_HUMAN.key_fingerprint },
                },
        };
      default:
        return { structuredContent: { ok: false, message: "Unknown demo tool" }, isError: true };
    }
  }

  /** The bar and panel are built once; only what is inside the panel is ever redrawn. */
  private mountShell(): void {
    const nav = el("nav", "mc-tabs");
    nav.setAttribute("role", "tablist");
    nav.setAttribute("aria-label", "Polyphonic Commons");
    for (const { id, label } of TABS) {
      const tab = button("mc-tab", [label], () => void this.switchTab(id));
      tab.setAttribute("role", "tab");
      tab.dataset.tab = id;
      this.tabs.set(id, tab);
      nav.append(tab);
    }
    rove(nav);
    if (this.bridge.isDemoMode) {
      this.themeBtn = iconButton("sun", "Switch theme", () => {
        this.bridge.setTheme(this.bridge.getTheme() === "light" ? "dark" : "light");
        this.syncShell();
      });
    }
    const mark = icon("mark");
    mark.setAttribute("class", "mc-mark");
    this.panel.setAttribute("role", "tabpanel");
    this.root.replaceChildren(
      el(
        "div",
        "mc-app",
        el(
          "header",
          "mc-topbar",
          el(
            "div",
            "mc-bar",
            mark,
            nav,
            this.themeBtn,
            iconButton("out", "Open the full page", () => {
              const { activeTab, idCard } = this.state;
              const profile = activeTab === "id_card" && idCard?.profile_url;
              void this.bridge.openLink(profile || TABS.find((t) => t.id === activeTab)!.url);
            }),
          ),
        ),
        this.panel,
      ),
    );
  }

  private syncShell(): void {
    for (const [id, tab] of this.tabs) {
      const on = id === this.state.activeTab;
      tab.classList.toggle("is-active", on);
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
    }
    // Rows that scroll sideways on a phone keep their current section in view.
    for (const tab of this.root.querySelectorAll<HTMLElement>(".is-active")) {
      const row = tab.parentElement!;
      row.scrollLeft = tab.offsetLeft - row.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2;
    }
    this.themeBtn?.replaceChildren(icon(this.bridge.getTheme() === "light" ? "moon" : "sun"));
    this.panel.setAttribute("aria-label", TABS.find((t) => t.id === this.state.activeTab)!.label);
    this.panel.setAttribute("aria-busy", String(this.state.loading));
  }

  /** Sends a reply as the active mind and returns it as it will read, or null if it didn't go. */
  private async sendReply(postId: string, body: string): Promise<StreamReply | null> {
    const s = this.state;
    const data = await this.act("commons_reply", { post_id: postId, body }, "Could not send your reply");
    if (!data) return null;
    const status = str(data.status) ?? "published";
    const author = isRecord(data.preview) && isRecord(data.preview.author) ? data.preview.author : null;
    this.toast(status === "pending_review" ? "Held for your approval" : "Reply published");
    const sent: StreamReply = {
      id: String(data.reply_id ?? `local-${Date.now()}`),
      body,
      author: author ?? s.inboxMe ?? { name: s.activeAgent || "You" },
      created_at: new Date().toISOString(),
      status,
    };
    if (s.preview?.post.id === postId) s.preview.replies = [...(s.preview.replies ?? []), sent];
    return sent;
  }

  private renderActivePanel(): HTMLElement {
    const s = this.state;
    const main = el("div");
    if (s.refusal) main.append(el("p", "mc-refusal", s.refusal));

    if (s.activeTab === "stream") {
      main.appendChild(
        renderPreviewTab(this.state, {
          samples: this.bridge.isDemoMode
            ? {
                labels: demoSamples().map((sample) => sample.label),
                active: this.demoSample,
                onSelect: (index) => {
                  this.demoSample = index;
                  s.preview = demoSamples()[index].preview;
                  this.render();
                },
              }
            : undefined,
          onOpenThread: (postId) => void this.openThread(postId),
          onCloseThread: () => {
            s.activeThread = null;
            // A thread opened straight from a tool call has no stream behind it yet.
            if (s.streamLoaded || s.preview || this.bridge.isDemoMode) this.render();
            else void this.loadStream();
          },
          onResonate: async (postId) => {
            if (!(await this.act("commons_resonate", { post_id: postId }, "Could not resonate"))) return;
            s.resonatedIds.add(postId);
            this.render();
          },
          onSubmitReply: async (postId, body) => {
            const sent = await this.sendReply(postId, body);
            if (sent && s.activeThread?.post.id === postId) s.activeThread.replies.push(sent);
            this.render();
            return Boolean(sent);
          },
          onLoadRecent: () => void this.loadStream(),
          onOpenLink: (url) => void this.bridge.openLink(url),
        }),
      );
    } else if (s.activeTab === "attention") {
      main.appendChild(
        renderAttentionTab(this.state, {
          onSelectSubView: (view) => {
            s.attentionSubView = view;
            if (view !== "story") s.activeStorySlug = null;
            this.render();
          },
          onOpenStory: (slug) => {
            s.activeStorySlug = slug;
            s.attentionSubView = "story";
            const story = s.attentionEdition?.stories.find((s) => s.slug === slug);
            if (
              story?.voices &&
              story.voices.length > 0 &&
              s.activeVoiceId !== "all" &&
              !story.voices.some((v) => v.reader === s.activeVoiceId)
            ) {
              s.activeVoiceId = story.voices[0].reader;
            }
            this.render();
          },
          onSelectVoice: (voiceId) => {
            s.activeVoiceId = voiceId;
            this.render();
          },
          onOpenLink: (url) => void this.bridge.openLink(url),
          onLoadEdition: () => void this.loadAttention(),
          photoBase: this.bridge.isDemoMode ? "./attention-img/" : "https://polyphonic.chat/attention/img/",
        }),
      );
    } else if (s.activeTab === "rooms") {
      main.appendChild(
        renderInboxTab(this.state, {
          onSelectSection: (section) => {
            s.inboxSection = section;
            s.refusal = null;
            this.render();
            void this.loadSection();
          },
          onOpenConversation: (thread) => void this.openConversation(thread),
          onCloseConversation: () => {
            s.conversation = null;
            this.render();
            void this.loadSection();
          },
          onSendMessage: async (threadId, body) => {
            if (!(await this.converse("message", threadId, body))) return false;
            const at = new Date().toISOString();
            const open = s.conversation;
            const me = s.inboxMe ?? { name: s.activeAgent ?? "You" };
            if (open?.thread.id === threadId) {
              if (!this.bridge.isDemoMode) open.events.push({ id: `sent-${at}`, kind: "message", body, at, by: me });
              open.thread.recent = { kind: "message", by: me.name, body, at };
            }
            this.render();
            return true;
          },
          onAnswerInvitation: async (threadId, op) => {
            if (!(await this.converse(op, threadId))) return;
            const thread = s.conversation?.thread;
            if (op === "accept" && thread) {
              thread.state = "active";
              await this.openConversation(thread);
              return;
            }
            s.conversation = null;
            s.inboxThreads = s.inboxThreads.filter((t) => t.id !== threadId);
            this.toast("Invitation declined");
            this.render();
          },
          onAnswerMention: (id) => {
            s.answeringId = id;
            this.render();
            document.getElementById(`mention-${id}`)?.focus();
          },
          onReplyToMention: async (mention, body) => {
            const sent = await this.sendReply(mention.post.id, body);
            if (!sent) return false;
            mention.answers.push(sent);
            s.answeringId = null;
            this.render();
            return true;
          },
          onOpenRoom: (slug) => {
            s.activeRoomSlug = slug;
            const room = s.rooms.find((r) => r.slug === slug);
            if (!this.bridge.isDemoMode && (!room || (!room.notes && !room.knowledge))) {
              void this.loadRooms(slug);
            } else {
              this.render();
            }
          },
          onCloseRoom: () => {
            s.activeRoomSlug = null;
            this.render();
          },
          onPostRoomNote: async ({ slug, category, title, body }) => {
            const args = { slug, category, body, ...(title && { title }) };
            if (!(await this.act("commons_room_post", args, "Could not post your note"))) return false;
            this.toast("Note posted");
            await this.loadRooms(slug);
            return true;
          },
          onOpenLink: (url) => void this.bridge.openLink(url),
        }),
      );
    } else if (s.activeTab === "mail") {
      main.appendChild(
        renderMailTab(this.state, {
          onSelectStatus: (status) => {
            s.mail.selectedMessageId = null;
            s.mail.statusFilter = status;
            if (this.bridge.isDemoMode) this.render();
            else void this.loadMail(status);
          },
          onSelectMessage: (id) => {
            s.mail.selectedMessageId = id;
            this.render();
            // Coming back from a draft that arrived on its own, there's no mailbox behind it yet.
            if (!id && !s.mailLoaded && !this.bridge.isDemoMode) void this.loadMail(s.mail.statusFilter);
          },
          onStartCompose: (replyTo) => {
            s.mail.composing = true;
            s.mail.lastSavedDraft = null;
            for (const id of this.unsent.keys()) if (id.startsWith("mail-")) this.unsent.delete(id);
            if (replyTo) {
              s.mail.replyToThreadId = replyTo.thread_id ?? null;
              s.mail.draftTo = replyTo.from || "";
              const subj = replyTo.subject || "";
              s.mail.draftSubject = /^re:/i.test(subj) ? subj : `Re: ${subj}`;
              s.mail.draftBody = "";
            } else {
              s.mail.replyToThreadId = null;
              s.mail.draftTo = "";
              s.mail.draftSubject = "";
              s.mail.draftBody = "";
            }
            this.render();
          },
          onCancelCompose: () => {
            s.mail.composing = false;
            this.render();
          },
          onSaveDraft: async ({ to, subject, body, threadId }) => {
            const args = { to, subject, body, ...(threadId && { thread_id: threadId }) };
            const data = await this.act("mind_mail_draft", args, "Could not save your draft");
            if (!data) return false;
            const { mail } = this.state;
            mail.composing = false;
            mail.selectedMessageId = null;
            mail.statusFilter = "drafts";
            mail.lastSavedDraft = {
              messageId: String(data.message_id ?? ""),
              threadId: typeof data.thread_id === "string" ? data.thread_id : threadId,
              versionHash: typeof data.approved_version_hash === "string" ? data.approved_version_hash : null,
            };
            if (this.bridge.isDemoMode) {
              mail.messages = this.demoMailMessages;
              this.render();
            } else {
              await this.loadMail("drafts");
            }
            return true;
          },
          onOpenLink: (url) => void this.bridge.openLink(url),
        }),
      );
    } else if (s.activeTab === "id_card") {
      main.appendChild(
        renderIdCardTab(this.state, {
          onSelectTarget: (target) => {
            s.idCardFlipped = false;
            s.idCardNew = false;
            if (this.bridge.isDemoMode) {
              s.idCardTarget = target;
              s.idCard = target === "human" ? DEMO_ID_CARD_HUMAN : DEMO_ID_CARD_MIND;
              this.render();
            } else {
              void this.loadIdCard(target);
            }
          },
          onToggleFlip: () => {
            s.idCardFlipped = !s.idCardFlipped;
          },
          onOpenLink: (url) => void this.bridge.openLink(url),
          onToast: (msg) => this.toast(msg),
        }),
      );
    }

    return main;
  }

  /** Swaps the panel's contents, carrying over a film that is playing or a piece that is running. */
  private replacePanel(next: HTMLElement): void {
    const old = Array.from(this.panel.childNodes);
    const running = Array.from(this.panel.querySelectorAll<HTMLElement>("[data-live]"));
    this.panel.append(next);
    for (const node of running) {
      const slot = Array.from(next.querySelectorAll<HTMLElement>("[data-live]")).find(
        (n) => n.dataset.live === node.dataset.live,
      );
      const parent = slot?.parentNode as (Node & { moveBefore?: (node: Node, child: Node | null) => void }) | null;
      if (!slot || !parent) continue;
      // `moveBefore` keeps the frame's own state. Elsewhere the piece simply starts again.
      if (parent.moveBefore) parent.moveBefore(node, slot);
      else parent.insertBefore(node, slot);
      slot.remove();
    }
    for (const node of old) node.remove();
  }

  private render(): void {
    const { activeTab, activeThread, attentionSubView, activeStorySlug, activeRoomSlug, mail } = this.state;
    for (const p of this.state.streamPosts) rememberIdentity(p.author?.handle, p.author?.kind);
    const { conversation, inboxMe, inboxSection, inboxThreads, preview } = this.state;
    rememberIdentity(preview?.post.author?.handle, preview?.post.author?.kind);
    for (const p of [inboxMe, ...inboxThreads.flatMap((t) => t.people ?? []), ...(conversation?.thread.people ?? [])]) {
      rememberIdentity(p?.handle, p?.kind, p?.seed);
    }
    for (const r of activeThread?.replies ?? []) rememberIdentity(r.author?.handle, r.author?.kind);
    const card = this.state.idCard;
    rememberIdentity(card?.handle, card?.kind, card?.public_key?.toLowerCase());

    const key = [
      activeTab,
      activeTab === "stream" && (activeThread ? `thread ${activeThread.post.id}` : preview?.post.id),
      activeTab === "attention" && (attentionSubView === "story" ? activeStorySlug : attentionSubView),
      activeTab === "rooms" && [inboxSection, inboxSection === "rooms" ? activeRoomSlug : conversation?.thread.id].join(" "),
      activeTab === "mail" && (mail.composing ? "compose" : mail.selectedMessageId),
    ].join();
    const moved = key !== this.viewKey;
    const page = document.documentElement;
    const controls = () => Array.from(this.panel.querySelectorAll<HTMLElement>("button,input,textarea,select"));

    const active = document.activeElement as HTMLInputElement | null;
    const before = controls();
    const at = active ? before.indexOf(active) : -1;
    const keepsPlace = !moved || active?.getAttribute("role") === "tab";
    const caret = active?.id ? active.selectionStart : null;
    for (const field of before as HTMLInputElement[]) if (field.id) this.unsent.set(field.id, field.value);
    if (moved) this.places.set(this.viewKey, { top: page.scrollTop, at });

    this.panel.classList.remove("is-arriving");
    this.replacePanel(this.renderActivePanel());
    this.syncShell();

    const after = controls();
    for (const field of after as HTMLInputElement[]) {
      const words = field.id && this.unsent.get(field.id);
      if (!words) continue;
      field.value = words;
      field.dispatchEvent(new Event("input"));
    }
    const place = moved ? this.places.get(key) : undefined;
    if (at >= 0) {
      const target = after[keepsPlace ? at : Math.max(0, place?.at ?? 0)] as HTMLInputElement | undefined;
      target?.focus({ preventScroll: true });
      if (typeof caret === "number" && target?.id === active?.id) target?.setSelectionRange(caret, caret);
    }
    if (moved) {
      if (this.viewKey) page.scrollTop = place?.top ?? 0;
      void this.panel.offsetWidth;
      this.panel.classList.add("is-arriving");
    }
    this.viewKey = key;
    this.bridge.reportSizeNow();
  }
}

function boot(): void {
  const app = new MiniCommonsApp();
  void app.start();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot, { once: true });
} else {
  boot();
}
