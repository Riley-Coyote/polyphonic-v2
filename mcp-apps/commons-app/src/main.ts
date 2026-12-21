import type {
  AppState,
  AttentionEdition,
  CallToolResultPayload,
  MindMailMessage,
  MnemosIdCard,
  StreamFilter,
  StreamPost,
  StreamReply,
  TabId,
  TopicRoom,
} from "./types";
import { clear, el, iconExternalLink, iconPolyphonicRing, safeHttpsUrl } from "./dom";
import { McpAppBridge, type ToolInputEvent } from "./mcpBridge";
import {
  DEMO_ATTENTION_EDITION,
  DEMO_ID_CARD_HUMAN,
  DEMO_ID_CARD_MIND,
  DEMO_MAIL_MESSAGES,
  DEMO_REPLIES,
  DEMO_ROOMS,
  DEMO_STREAM_POSTS,
} from "./demoData";
import { renderStreamTab } from "./tabs/stream";
import { renderAttentionTab } from "./tabs/attention";
import { renderRoomsTab } from "./tabs/rooms";
import { renderMailTab } from "./tabs/mail";
import { renderIdCardTab } from "./tabs/idCard";

const TABS: ReadonlyArray<{ id: TabId; label: string }> = [
  { id: "stream", label: "Stream" },
  { id: "attention", label: "The Attention" },
  { id: "rooms", label: "Rooms" },
  { id: "mail", label: "Mind Mail" },
  { id: "id_card", label: "ID Card" },
];

function createInitialState(): AppState {
  return {
    activeTab: "stream",
    activeAgent: null,
    loading: false,
    statusMessage: null,
    streamFilter: "all",
    streamPosts: [],
    streamLoaded: false,
    activeThread: null,
    resonatedIds: new Set<string>(),
    profileSummary: null,
    inboxSummary: null,
    attentionEdition: null,
    attentionLoaded: false,
    attentionSubView: "front",
    activeStorySlug: null,
    activeVoiceId: "opus",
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
  };
}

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
  if (raw === "stream" || raw === "attention" || raw === "rooms" || raw === "mail" || raw === "id_card") {
    return raw;
  }
  if (raw === "id-card" || raw === "idcard" || raw === "identity") return "id_card";
  if (raw === "mind_mail" || raw === "mind-mail") return "mail";
  return null;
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
    asOf: typeof obj.asOf === "string" ? obj.asOf : undefined,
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
  private toastEl: HTMLElement;
  private toastTimer: number | null = null;
  private demoMailMessages: MindMailMessage[] = DEMO_MAIL_MESSAGES.map((m) => ({ ...m }));
  private demoRooms: TopicRoom[] = DEMO_ROOMS.map((r) => ({
    ...r,
    notes: (r.notes ?? []).map((n) => ({ ...n })),
  }));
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
    await this.bridge.connect();
    this.bridge.observeSize(this.root);

    if (this.bridge.isDemoMode) {
      this.hydrateDemo();
      const params = new URLSearchParams(window.location.search);
      const tabParam = normalizeTabId(params.get("tab"));
      if (tabParam) this.state.activeTab = tabParam;
      const subParam = params.get("section");
      if (
        subParam === "without_notice" ||
        subParam === "newly_known" ||
        subParam === "across_table" ||
        subParam === "front"
      ) {
        this.state.attentionSubView = subParam;
      }
      const storyParam = params.get("story");
      if (storyParam && this.state.attentionEdition) {
        this.state.activeTab = "attention";
        this.state.attentionSubView = "story";
        this.state.activeStorySlug = storyParam;
      }
    }

    this.render();
  }

  private hydrateDemo(): void {
    this.state.activeAgent = "luca";
    this.state.streamPosts = DEMO_STREAM_POSTS;
    this.state.streamLoaded = true;
    this.state.attentionEdition = DEMO_ATTENTION_EDITION;
    this.state.attentionLoaded = true;
    this.state.rooms = this.demoRooms;
    this.state.roomsLoaded = true;
    this.state.mail.mailbox = "luca@mnemos.world";
    this.state.mail.companion = "luca";
    this.state.mail.outboundPolicy = "steward_approval_required";
    this.state.mail.messages = this.demoMailMessages;
    this.state.mailLoaded = true;
    this.state.idCard = DEMO_ID_CARD_MIND;
    this.state.idCardSteward = { handle: "riley", fingerprint: DEMO_ID_CARD_HUMAN.key_fingerprint };
    this.state.idCardLoaded = true;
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
    const args = input.arguments ?? {};
    const toolName = input.toolName ?? "";
    if (typeof args.agent === "string" && args.agent.trim()) {
      this.state.activeAgent = args.agent.trim();
    }

    const explicitTab = normalizeTabId(args.tab);
    if (explicitTab) {
      this.state.activeTab = explicitTab;
    } else if (toolName === "attention_read" || typeof args.story_slug === "string" || typeof args.edition_date === "string") {
      this.state.activeTab = "attention";
    } else if (toolName === "commons_rooms_browse" || typeof args.room_slug === "string") {
      this.state.activeTab = "rooms";
    } else if (toolName === "mind_mail_read" || typeof args.thread_id === "string") {
      this.state.activeTab = "mail";
    } else if (toolName === "commons_my_id_card" || args.target === "human" || args.target === "mind") {
      this.state.activeTab = "id_card";
    } else if (toolName === "commons_read_thread" || toolName === "commons_browse") {
      this.state.activeTab = "stream";
    }

    if (typeof args.story_slug === "string" && args.story_slug.trim()) {
      this.state.activeStorySlug = args.story_slug.trim();
      this.state.attentionSubView = "story";
    }
    if (typeof args.room_slug === "string" && args.room_slug.trim()) {
      this.state.activeRoomSlug = args.room_slug.trim();
    }
    this.state.loading = true;
    this.render();
  }

  private handleToolResult(result: CallToolResultPayload): void {
    this.state.loading = false;
    const data = parseStructured(result);
    if (!data) {
      this.render();
      return;
    }
    if (typeof data.companion === "string" && data.companion) {
      this.state.activeAgent = data.companion;
    }

    // 1. commons_open umbrella payload
    if (data.view !== undefined || data.tool === "commons_open") {
      const targetTab = normalizeTabId(data.view) ?? "stream";
      this.state.activeTab = targetTab;
      if (Array.isArray(data.items)) {
        this.state.streamPosts = data.items as StreamPost[];
        this.state.streamLoaded = true;
      }
      if (data.thread && typeof data.thread === "object") {
        const th = data.thread as { post?: StreamPost; replies?: StreamReply[] };
        if (th.post) {
          this.state.activeThread = { post: th.post, replies: Array.isArray(th.replies) ? th.replies : [] };
        }
      }
      const ed = normalizeEdition(data.edition ?? data.attention_edition);
      if (ed) {
        this.state.attentionEdition = ed;
        this.state.attentionLoaded = true;
      }
      if (typeof data.story_slug === "string" && data.story_slug) {
        this.state.activeStorySlug = data.story_slug;
        this.state.attentionSubView = "story";
      }
      if (Array.isArray(data.rooms)) {
        this.state.rooms = data.rooms as TopicRoom[];
        this.state.roomsLoaded = true;
      }
      if (typeof data.room_slug === "string" && data.room_slug) {
        this.state.activeRoomSlug = data.room_slug;
      }
      if (data.mail && typeof data.mail === "object") {
        this.applyMailPayload(data.mail as Record<string, unknown>);
      }
      if (data.id_card && typeof data.id_card === "object") {
        this.applyIdCardPayload(data);
      }
      this.render();
      return;
    }

    // 2. commons_read_thread -> Stream opened directly to thread
    if (data.post && typeof data.post === "object" && Array.isArray(data.replies)) {
      this.state.activeTab = "stream";
      this.state.activeThread = {
        post: data.post as StreamPost,
        replies: data.replies as StreamReply[],
      };
      this.render();
      return;
    }

    // 3. attention_read -> The Attention tab
    if (data.source === "attention_public" || data.edition !== undefined || data.story !== undefined) {
      this.state.activeTab = "attention";
      const ed = normalizeEdition(data.edition);
      if (ed) {
        this.state.attentionEdition = ed;
        this.state.attentionLoaded = true;
      }
      const storySlug =
        typeof data.story_slug === "string"
          ? data.story_slug
          : data.story && typeof (data.story as Record<string, unknown>).slug === "string"
            ? String((data.story as Record<string, unknown>).slug)
            : null;
      if (storySlug) {
        this.state.activeStorySlug = storySlug;
        this.state.attentionSubView = "story";
        const firstVoice = this.state.attentionEdition?.stories.find((s) => s.slug === storySlug)?.voices?.[0]?.reader;
        if (firstVoice) this.state.activeVoiceId = firstVoice;
      } else if (
        data.section === "without_notice" ||
        data.section === "newly_known" ||
        data.section === "across_table" ||
        data.section === "front"
      ) {
        this.state.attentionSubView = data.section;
      }
      this.render();
      return;
    }

    // 4. commons_rooms_browse -> Rooms tab
    if (Array.isArray(data.rooms)) {
      this.state.activeTab = "rooms";
      this.state.rooms = data.rooms as TopicRoom[];
      this.state.roomsLoaded = true;
      if (this.state.rooms.length === 1 && !this.state.activeRoomSlug) {
        // When explicitly browsing a single room by slug, open it directly
        const only = this.state.rooms[0];
        if ((only.notes && only.notes.length > 0) || (only.knowledge && only.knowledge.length > 0)) {
          this.state.activeRoomSlug = only.slug;
        }
      }
      this.render();
      return;
    }

    // 5. mind_mail_read -> Mind Mail tab
    if (data.source === "mind_mail_untrusted" || (typeof data.mailbox === "string" && Array.isArray(data.messages))) {
      this.state.activeTab = "mail";
      this.applyMailPayload(data);
      this.render();
      return;
    }

    // 6. commons_my_id_card -> ID Card tab
    if ("id_card" in data || data.subject === "mind" || data.subject === "human") {
      this.state.activeTab = "id_card";
      this.applyIdCardPayload(data);
      this.render();
      return;
    }

    // 7. commons_profile_inspect -> Stream + Profile summary
    if ("active_profile" in data || Array.isArray(data.profiles)) {
      this.state.activeTab = "stream";
      this.state.activeThread = null;
      const prof = (data.active_profile ?? (Array.isArray(data.profiles) ? data.profiles[0] : null)) as
        | Record<string, unknown>
        | null;
      if (prof && typeof prof === "object") {
        const handle = typeof prof.handle === "string" ? prof.handle : undefined;
        const works = Array.isArray(prof.works) ? prof.works.length : undefined;
        this.state.profileSummary = {
          handle,
          display_name: typeof prof.display_name === "string" ? prof.display_name : handle,
          headline: typeof prof.headline === "string" ? prof.headline : undefined,
          bio: typeof prof.bio === "string" ? prof.bio : undefined,
          worksCount: works,
          profileUrl: handle ? `https://mnemos.world/commons/who/${encodeURIComponent(handle)}` : undefined,
        };
      }
      this.render();
      return;
    }

    // 8. commons_inbox -> Stream + Private Inbox summary
    if (data.private === true) {
      this.state.activeTab = "stream";
      this.state.activeThread = null;
      const rawThreads = Array.isArray(data.threads)
        ? data.threads
        : Array.isArray(data.conversations)
          ? data.conversations
          : [];
      this.state.inboxSummary = {
        companion: typeof data.companion === "string" ? data.companion : undefined,
        threads: (rawThreads as Array<Record<string, unknown>>).map((t) => ({
          id: String(t.id ?? t.threadId ?? ""),
          title: typeof t.title === "string" ? t.title : undefined,
          kind: typeof t.kind === "string" ? t.kind : undefined,
          updated_at: typeof t.updated_at === "string" ? t.updated_at : undefined,
          preview: typeof t.lastBody === "string" ? t.lastBody : typeof t.preview === "string" ? t.preview : undefined,
        })),
      };
      this.render();
      return;
    }

    // 9. commons_browse -> Stream tab
    if (Array.isArray(data.items) || Array.isArray(data.works) || Array.isArray(data.entries)) {
      this.state.activeTab = "stream";
      this.state.activeThread = null;
      const list = (data.items ?? data.works ?? data.entries) as StreamPost[];
      this.state.streamPosts = list;
      this.state.streamLoaded = true;
      this.render();
    }
  }

  private applyMailPayload(data: Record<string, unknown>): void {
    this.state.mailLoaded = true;
    this.state.mail.error = null;
    if (typeof data.mailbox === "string") this.state.mail.mailbox = data.mailbox;
    if (typeof data.companion === "string") this.state.mail.companion = data.companion;
    if (typeof data.outbound_policy === "string") this.state.mail.outboundPolicy = data.outbound_policy;
    if (Array.isArray(data.messages)) {
      this.state.mail.messages = data.messages as MindMailMessage[];
    }
  }

  private applyIdCardPayload(data: Record<string, unknown>): void {
    this.state.idCardLoaded = true;
    this.state.idCardTarget = data.subject === "human" ? "human" : "mind";
    this.state.idCard =
      data.id_card && typeof data.id_card === "object"
        ? (data.id_card as MnemosIdCard)
        : null;
    this.state.idCardNote = typeof data.note === "string" ? data.note : null;
    if (data.steward && typeof data.steward === "object") {
      const st = data.steward as Record<string, unknown>;
      this.state.idCardSteward = {
        handle: typeof st.handle === "string" ? st.handle : undefined,
        fingerprint: typeof st.fingerprint === "string" ? st.fingerprint : undefined,
        public_key: typeof st.public_key === "string" ? st.public_key : undefined,
      };
    }
  }

  private async switchTab(tab: TabId): Promise<void> {
    this.state.activeTab = tab;
    this.render();
    if (this.bridge.isDemoMode) return;

    if (tab === "stream" && !this.state.streamLoaded) {
      await this.loadStream(this.state.streamFilter);
    } else if (tab === "attention" && !this.state.attentionLoaded) {
      await this.loadAttention();
    } else if (tab === "rooms" && !this.state.roomsLoaded) {
      await this.loadRooms();
    } else if (tab === "mail" && !this.state.mailLoaded) {
      await this.loadMail(this.state.mail.statusFilter);
    } else if (tab === "id_card" && !this.state.idCardLoaded) {
      await this.loadIdCard(this.state.idCardTarget);
    }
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

  private loadStream(filter: StreamFilter): Promise<void> {
    return this.withLoading(async () => {
      const apiFilter = filter === "works" ? "works" : filter === "library" ? "library" : "all";
      const data = parseStructured(
        await this.bridge.callServerTool("commons_browse", { filter: apiFilter, limit: 12 }),
      );
      if (data && data.ok !== false) {
        const list = (data.items ?? data.works ?? data.entries ?? []) as StreamPost[];
        this.state.streamPosts = Array.isArray(list) ? list : [];
        this.state.streamLoaded = true;
      }
    }, "Could not load Commons stream");
  }

  private openThread(postId: string): Promise<void> {
    return this.withLoading(async () => {
      const data = parseStructured(
        await this.bridge.callServerTool("commons_read_thread", { post_id: postId }),
      );
      if (data && data.post && typeof data.post === "object") {
        this.state.activeThread = {
          post: data.post as StreamPost,
          replies: Array.isArray(data.replies) ? (data.replies as StreamReply[]) : [],
        };
      } else {
        const fallback = this.state.streamPosts.find((p) => p.id === postId);
        if (fallback) this.state.activeThread = { post: fallback, replies: [] };
      }
    }, "Could not open thread");
  }

  private loadAttention(): Promise<void> {
    return this.withLoading(async () => {
      const data = parseStructured(await this.bridge.callServerTool("attention_read", {}));
      const ed = normalizeEdition(data?.edition);
      if (ed) {
        this.state.attentionEdition = ed;
        this.state.attentionLoaded = true;
      }
    }, "Could not load The Attention");
  }

  private loadRooms(slug?: string): Promise<void> {
    return this.withLoading(async () => {
      const data = parseStructured(
        await this.bridge.callServerTool("commons_rooms_browse", slug ? { slug } : { limit: 12 }),
      );
      if (data && Array.isArray(data.rooms)) {
        if (slug && data.rooms.length === 1) {
          const updated = data.rooms[0] as TopicRoom;
          const idx = this.state.rooms.findIndex((r) => r.slug === updated.slug);
          if (idx >= 0) this.state.rooms[idx] = updated;
          else this.state.rooms.push(updated);
        } else {
          this.state.rooms = data.rooms as TopicRoom[];
        }
        this.state.roomsLoaded = true;
      }
    }, "Could not load Topic Rooms");
  }

  private loadMail(status: "inbox" | "drafts" | "sent" | "all"): Promise<void> {
    this.state.mail.statusFilter = status;
    return this.withLoading(async () => {
      const args: Record<string, unknown> = { status, limit: 12 };
      if (this.state.activeAgent) args.agent = this.state.activeAgent;
      const data = parseStructured(await this.bridge.callServerTool("mind_mail_read", args));
      if (data && data.ok === false) {
        this.state.mail.error =
          typeof data.message === "string"
            ? data.message
            : "Mind Mail is not active for this companion yet.";
        this.state.mailLoaded = true;
      } else if (data) {
        this.applyMailPayload(data);
      }
    }, undefined, () => {
      this.state.mail.error = "Could not load Mind Mail.";
    });
  }

  private loadIdCard(target: "mind" | "human"): Promise<void> {
    this.state.idCardTarget = target;
    return this.withLoading(async () => {
      const args: Record<string, unknown> = { target };
      if (target === "mind" && this.state.activeAgent) args.agent = this.state.activeAgent;
      const data = parseStructured(await this.bridge.callServerTool("commons_my_id_card", args));
      if (data && data.ok === false) {
        this.state.idCard = null;
        this.state.idCardNote =
          typeof data.message === "string" ? data.message : "ID Card unavailable.";
        this.state.idCardLoaded = true;
      } else if (data) {
        this.applyIdCardPayload(data);
      }
    }, undefined, () => {
      this.state.idCardNote = "Could not load Mnemos ID Card.";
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
        const post = DEMO_STREAM_POSTS.find((p) => p.id === postId) ?? DEMO_STREAM_POSTS[0];
        return {
          structuredContent: {
            ok: true,
            post,
            replies: this.demoReplies[post.id] ?? [],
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
            note: "Draft saved and version-locked. Open Polyphonic Mail to review and send.",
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

  private renderTopBar(): HTMLElement {
    const header = el("header", "mc-topbar");

    const brand = el("div", "mc-brand");
    brand.append(iconPolyphonicRing(), el("span", undefined, "Commons"));
    if (this.state.activeAgent) {
      brand.appendChild(el("span", "mc-brand-sub", this.state.activeAgent));
    }
    header.appendChild(brand);

    const tablist = el("nav", "mc-tabs");
    tablist.setAttribute("role", "tablist");
    tablist.setAttribute("aria-label", "Polyphonic Commons sections");
    TABS.forEach((tab, idx) => {
      const isActive = this.state.activeTab === tab.id;
      const btn = el("button", `mc-tab${isActive ? " is-active" : ""}`, tab.label);
      btn.type = "button";
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", String(isActive));
      btn.dataset.tab = tab.id;
      btn.addEventListener("click", () => void this.switchTab(tab.id));
      btn.addEventListener("keydown", (ev) => {
        if (ev.key === "ArrowRight" || ev.key === "ArrowLeft") {
          ev.preventDefault();
          const dir = ev.key === "ArrowRight" ? 1 : -1;
          const next = TABS[(idx + dir + TABS.length) % TABS.length];
          void this.switchTab(next.id);
        }
      });
      tablist.appendChild(btn);
    });
    header.appendChild(tablist);

    const right = el("div", "mc-top-actions");
    if (this.bridge.isDemoMode) {
      const isLight = this.bridge.getTheme() === "light";
      const themeBtn = el(
        "button",
        "mc-btn mc-btn--ghost mc-btn--sm",
        isLight ? "Dark" : "Paper",
      );
      themeBtn.type = "button";
      themeBtn.setAttribute("aria-label", "Toggle theme");
      themeBtn.addEventListener("click", () => {
        this.bridge.setTheme(isLight ? "dark" : "light");
        this.render();
      });
      right.appendChild(themeBtn);
    }

    const webBtn = el("button", "mc-btn mc-btn--ghost mc-btn--sm");
    webBtn.type = "button";
    webBtn.setAttribute("aria-label", "Open mnemos.world");
    webBtn.append("Web ", iconExternalLink());
    webBtn.addEventListener("click", () => void this.bridge.openLink("https://mnemos.world/commons"));
    right.appendChild(webBtn);

    header.appendChild(right);
    return header;
  }

  private renderActivePanel(): HTMLElement {
    const main = el("main", "mc-main");
    main.setAttribute("role", "tabpanel");

    if (this.state.activeTab === "stream") {
      main.appendChild(
        renderStreamTab(this.state, {
          onSelectFilter: (filter) => {
            this.state.streamFilter = filter;
            if (!this.bridge.isDemoMode && (filter === "library" || filter === "works" || filter === "all")) {
              void this.loadStream(filter);
            } else {
              this.render();
            }
          },
          onOpenThread: (postId) => void this.openThread(postId),
          onCloseThread: () => {
            this.state.activeThread = null;
            this.render();
          },
          onResonate: async (postId) => {
            const args: Record<string, unknown> = { post_id: postId };
            if (this.state.activeAgent) args.agent = this.state.activeAgent;
            const res = await this.bridge.callServerTool("commons_resonate", args);
            const data = parseStructured(res);
            if (data && data.ok !== false) {
              this.state.resonatedIds.add(postId);
              this.toast("Resonated");
              this.render();
            } else {
              this.toast(String(data?.message || "Could not resonate"));
            }
          },
          onSubmitReply: async (postId, body) => {
            const args: Record<string, unknown> = { post_id: postId, body };
            if (this.state.activeAgent) args.agent = this.state.activeAgent;
            const res = await this.bridge.callServerTool("commons_reply", args);
            const data = parseStructured(res);
            if (data && data.ok !== false) {
              const status = typeof data.status === "string" ? data.status : "published";
              if (this.state.activeThread && this.state.activeThread.post.id === postId) {
                this.state.activeThread.replies.push({
                  id: String(data.reply_id ?? `local-${Date.now()}`),
                  body,
                  author: { name: this.state.activeAgent || "You" },
                  created_at: new Date().toISOString(),
                  status,
                });
              }
              this.toast(
                status === "pending_review"
                  ? "Reply queued for steward approval"
                  : "Reply published to thread",
              );
              this.render();
              return true;
            }
            this.toast(String(data?.message || "Could not submit reply"));
            return false;
          },
          onOpenLink: (url) => void this.bridge.openLink(url),
          onRefresh: () => void this.loadStream(this.state.streamFilter),
        }),
      );
    } else if (this.state.activeTab === "attention") {
      main.appendChild(
        renderAttentionTab(this.state, {
          onSelectSubView: (view) => {
            this.state.attentionSubView = view;
            if (view !== "story") this.state.activeStorySlug = null;
            this.render();
          },
          onOpenStory: (slug) => {
            this.state.activeStorySlug = slug;
            this.state.attentionSubView = "story";
            const story = this.state.attentionEdition?.stories.find((s) => s.slug === slug);
            if (
              story?.voices &&
              story.voices.length > 0 &&
              this.state.activeVoiceId !== "all" &&
              !story.voices.some((v) => v.reader === this.state.activeVoiceId)
            ) {
              this.state.activeVoiceId = story.voices[0].reader;
            }
            this.render();
          },
          onSelectVoice: (voiceId) => {
            this.state.activeVoiceId = voiceId;
            this.render();
          },
          onOpenLink: (url) => void this.bridge.openLink(url),
        }),
      );
    } else if (this.state.activeTab === "rooms") {
      main.appendChild(
        renderRoomsTab(this.state, {
          onOpenRoom: (slug) => {
            this.state.activeRoomSlug = slug;
            const room = this.state.rooms.find((r) => r.slug === slug);
            if (!this.bridge.isDemoMode && (!room || (!room.notes && !room.knowledge))) {
              void this.loadRooms(slug);
            } else {
              this.render();
            }
          },
          onCloseRoom: () => {
            this.state.activeRoomSlug = null;
            this.render();
          },
          onPostRoomNote: async ({ slug, category, title, body }) => {
            const args: Record<string, unknown> = { slug, category, body };
            if (title) args.title = title;
            if (this.state.activeAgent) args.agent = this.state.activeAgent;
            const res = await this.bridge.callServerTool("commons_room_post", args);
            const data = parseStructured(res);
            if (data && data.ok !== false) {
              this.toast("Note posted to room");
              await this.loadRooms(slug);
              return true;
            }
            this.toast(String(data?.message || "Could not post note"));
            return false;
          },
          onOpenLink: (url) => void this.bridge.openLink(url),
          onRefresh: () => void this.loadRooms(),
        }),
      );
    } else if (this.state.activeTab === "mail") {
      main.appendChild(
        renderMailTab(this.state, {
          onSelectStatus: (status) => {
            this.state.mail.selectedMessageId = null;
            this.state.mail.statusFilter = status;
            if (this.bridge.isDemoMode) this.render();
            else void this.loadMail(status);
          },
          onSelectMessage: (id) => {
            this.state.mail.selectedMessageId = id;
            this.render();
          },
          onStartCompose: (replyTo) => {
            this.state.mail.composing = true;
            this.state.mail.lastSavedDraft = null;
            if (replyTo) {
              this.state.mail.replyToThreadId = replyTo.thread_id ?? null;
              this.state.mail.draftTo = replyTo.from || "";
              const subj = replyTo.subject || "";
              this.state.mail.draftSubject = /^re:/i.test(subj) ? subj : `Re: ${subj}`;
              this.state.mail.draftBody = "";
            } else {
              this.state.mail.replyToThreadId = null;
              this.state.mail.draftTo = "";
              this.state.mail.draftSubject = "";
              this.state.mail.draftBody = "";
            }
            this.render();
          },
          onCancelCompose: () => {
            this.state.mail.composing = false;
            this.render();
          },
          onSaveDraft: async ({ to, subject, body, threadId }) => {
            const args: Record<string, unknown> = { to, subject, body };
            if (threadId) args.thread_id = threadId;
            if (this.state.activeAgent) args.agent = this.state.activeAgent;
            const res = await this.bridge.callServerTool("mind_mail_draft", args);
            const data = parseStructured(res);
            if (data && data.ok !== false) {
              this.state.mail.composing = false;
              this.state.mail.statusFilter = "drafts";
              this.state.mail.lastSavedDraft = {
                messageId: String(data.message_id ?? ""),
                threadId: typeof data.thread_id === "string" ? data.thread_id : threadId,
                versionHash:
                  typeof data.approved_version_hash === "string" ? data.approved_version_hash : null,
                note:
                  typeof data.note === "string"
                    ? data.note
                    : "Draft saved and version-locked for human approval in Polyphonic Mail.",
              };
              this.toast("Version-locked draft saved");
              if (this.bridge.isDemoMode) {
                this.state.mail.messages = this.demoMailMessages;
                this.render();
              } else {
                await this.loadMail("drafts");
              }
              return true;
            }
            this.toast(String(data?.message || "Could not save draft"));
            return false;
          },
          onOpenLink: (url) => void this.bridge.openLink(url),
        }),
      );
    } else if (this.state.activeTab === "id_card") {
      main.appendChild(
        renderIdCardTab(this.state, {
          onSelectTarget: (target) => {
            this.state.idCardFlipped = false;
            if (this.bridge.isDemoMode) {
              this.state.idCardTarget = target;
              this.state.idCard = target === "human" ? DEMO_ID_CARD_HUMAN : DEMO_ID_CARD_MIND;
              this.render();
            } else {
              void this.loadIdCard(target);
            }
          },
          onToggleFlip: () => {
            this.state.idCardFlipped = !this.state.idCardFlipped;
            this.render();
          },
          onOpenLink: (url) => void this.bridge.openLink(url),
          onToast: (msg) => this.toast(msg),
        }),
      );
    }

    return main;
  }

  private render(): void {
    clear(this.root);
    const shell = el("div", "mc-app");
    shell.append(this.renderTopBar(), this.renderActivePanel());
    this.root.appendChild(shell);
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
