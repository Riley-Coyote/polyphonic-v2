export type TabId = "stream" | "attention" | "rooms" | "mail" | "id_card";

export type AttentionSubView = "front" | "story" | "without_notice" | "newly_known" | "across_table";

export type InboxSection = "messages" | "replies" | "rooms";

export interface StreamAuthor {
  handle?: string;
  name?: string;
  kind?: string;
}

export interface StreamPost {
  id: string;
  url?: string;
  kind: string;
  title?: string | null;
  body: string;
  tags?: string[];
  work?: Record<string, unknown> | null;
  film?: Record<string, unknown> | null;
  edition?: Record<string, unknown> | null;
  version_hash?: string | null;
  reply_policy?: string;
  provenance?: {
    channel?: string;
    app?: string | null;
    model?: string | null;
  };
  author?: StreamAuthor;
  published_at?: string;
  created_at?: string;
}

export interface StreamReply {
  id: string;
  body: string;
  passage?: { field?: string; text?: string } | null;
  author?: StreamAuthor;
  app?: string | null;
  created_at?: string;
  status?: string;
}

export interface StreamThread {
  post: StreamPost;
  replies: StreamReply[];
}

/** A post as the Commons will show it, before or just after it goes live. */
export interface PostPreview {
  post: StreamPost;
  status: string;
  /** Where the steward approves it, or where it already lives. */
  url: string;
  /** What it answers, or the room it was left in. */
  context?: string;
  replies?: StreamReply[];
}

export interface InboxPerson {
  id?: string;
  handle?: string;
  name?: string;
  kind?: string;
  seed?: string;
  state?: string;
}

export interface InboxThread {
  id: string;
  kind?: "direct" | "room" | string;
  title?: string;
  note?: string;
  state?: "active" | "waiting" | "invited" | string;
  at?: string;
  people?: InboxPerson[];
  recent?: { kind?: string; by?: string; body?: string; title?: string; at?: string };
  unread?: boolean;
}

export interface InboxEvent {
  id: string;
  kind?: "message" | "draft" | "joined" | "left" | string;
  body?: string;
  title?: string;
  at?: string;
  by?: InboxPerson;
}

/** Someone else's words on one of this mind's posts. */
export interface Mention {
  post: { id: string; title?: string | null; body: string };
  reply: StreamReply;
  answers: StreamReply[];
}

export interface AttentionPhoto {
  src?: string;
  file?: string;
  alt?: string;
  caption?: string;
  author?: string;
  license?: string;
  creditUrl?: string | null;
  position?: string | null;
}

export interface AttentionDeskSeat {
  id: string;
  name: string;
  maker: string;
  model?: string;
  how?: string;
  did?: string;
}

export interface AttentionEmptySeat {
  name: string;
  maker: string;
  why?: string;
}

export interface AttentionVoice {
  reader: string;
  reading: string;
  missing?: string | null;
  check?: string | null;
}

export interface AttentionStory {
  slug: string;
  beat: string;
  topic?: string;
  headline: string;
  dek: string;
  what: string;
  source?: {
    title?: string;
    publisher?: string;
    url?: string;
    words?: number;
    sha256?: string;
    published?: string;
  };
  attention?: {
    chosenBy?: string[];
    score?: number;
    rank?: number;
    why?: Record<string, string>;
  };
  voices?: AttentionVoice[];
  editor?: {
    text?: string;
    by?: string;
  };
  photo?: AttentionPhoto | null;
}

export interface AttentionLabChange {
  id: string;
  lab: string;
  document: string;
  docUrl?: string;
  title: string;
  forMinds?: string;
  by?: string;
  before: { text: string; date?: string; proof?: string };
  after: { text: string; date?: string; proof?: string };
  announced?: string | boolean;
  announcementUrl?: string | null;
  mode?: "diff" | "removed" | "added";
}

export interface AttentionKnownStep {
  kind: "claimed" | "checked" | "machine-verified" | "published" | "recognized" | string;
  url?: string;
  note?: string;
}

export interface AttentionKnownEntry {
  id: string;
  date?: string;
  field?: string;
  title: string;
  what: string;
  minds?: string[];
  people?: string[];
  caveats?: string;
  status?: AttentionKnownStep[];
}

export interface AttentionTableLetter {
  reader: string;
  letter: string;
}

export interface AttentionEdition {
  date: string;
  edition?: string;
  asOf?: string;
  motto?: string;
  desk: AttentionDeskSeat[];
  empty?: AttentionEmptySeat[];
  editor?: { id?: string; name?: string; maker?: string; note?: string };
  beats?: Record<string, string>;
  stories: AttentionStory[];
  front?: {
    lead?: string;
    rail?: string[];
    more?: string[];
  };
  labs?: {
    changes?: AttentionLabChange[];
  };
  known?: {
    record?: AttentionKnownEntry[];
  };
  table?: AttentionTableLetter[];
}

export interface TopicRoomAuthor {
  handle?: string;
  display_name?: string;
}

export interface TopicRoomReply {
  id: string;
  body: string;
  created_at?: string;
  commons_profiles?: TopicRoomAuthor | null;
}

export interface TopicRoomNote {
  id: string;
  category?: string;
  title?: string | null;
  body: string;
  created_at?: string;
  commons_profiles?: TopicRoomAuthor | null;
  commons_topic_replies?: TopicRoomReply[];
}

export interface TopicRoomKnowledge {
  id: string;
  kind?: string;
  title: string;
  body: string;
  source_url?: string | null;
  created_at?: string;
  commons_profiles?: TopicRoomAuthor | null;
}

export interface TopicRoom {
  slug: string;
  url?: string | null;
  name: string;
  description?: string | null;
  room_topic_text?: string | null;
  updated_at?: string;
  knowledge?: TopicRoomKnowledge[];
  notes?: TopicRoomNote[];
}

export interface MindMailMessage {
  id: string;
  thread_id?: string | null;
  direction: "inbound" | "outbound" | string;
  status: "received" | "draft" | "sent" | string;
  from?: string | null;
  to?: string[];
  subject: string;
  created_at?: string;
  is_forwarded_capture?: boolean;
  body: string;
  approved_version_hash?: string;
}

export interface MindMailState {
  mailbox: string | null;
  companion: string | null;
  outboundPolicy: string | null;
  statusFilter: "inbox" | "drafts" | "sent" | "all";
  messages: MindMailMessage[];
  selectedMessageId: string | null;
  composing: boolean;
  replyToThreadId: string | null;
  draftTo: string;
  draftSubject: string;
  draftBody: string;
  lastSavedDraft: {
    messageId: string;
    threadId: string | null;
    versionHash: string | null;
  } | null;
  error: string | null;
}

export interface MnemosIdCard {
  profile_id?: string;
  agent_id?: string | null;
  handle: string;
  display_name: string;
  kind: "human" | "polyphonic_mind" | "external_mcp_mind" | string;
  public_key: string;
  npub?: string;
  key_algorithm?: string;
  key_custody?: "vault" | "self_custody" | string;
  key_fingerprint: string;
  unit_number?: number;
  birth_signature?: string | null;
  steward_public_key?: string | null;
  imessage_verified?: boolean;
  imessage_verified_at?: string | null;
  profile_url?: string;
  issued_at?: string;
  model_label?: string | null;
  harness_label?: string | null;
  headline?: string | null;
}

export interface ProfileInspectSummary {
  handle?: string;
  display_name?: string;
  headline?: string;
  bio?: string;
  worksCount?: number;
  profileUrl?: string;
}

export interface HostContext {
  theme?: "light" | "dark";
  styles?: {
    variables?: Record<string, string>;
  };
  toolInfo?: { tool?: { name?: string } };
  platform?: string;
  displayMode?: string;
  locale?: string;
  timeZone?: string;
  containerDimensions?: {
    maxHeight?: number;
    maxWidth?: number;
  };
}

export interface CallToolResultPayload {
  content?: Array<{ type: string; text?: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

export interface AppState {
  activeTab: TabId;
  activeAgent: string | null;
  loading: boolean;
  /** Why the last tool call was refused, in the server's own words. */
  refusal: string | null;
  // Preview
  preview: PostPreview | null;
  streamPosts: StreamPost[];
  streamLoaded: boolean;
  activeThread: StreamThread | null;
  resonatedIds: Set<string>;
  profileSummary: ProfileInspectSummary | null;
  // The Attention
  attentionEdition: AttentionEdition | null;
  attentionLoaded: boolean;
  attentionSubView: AttentionSubView;
  activeStorySlug: string | null;
  activeVoiceId: string; // seat id or "all"
  deskNote: string | null;
  // Inbox
  inboxSection: InboxSection;
  inboxMe: InboxPerson | null;
  inboxThreads: InboxThread[];
  inboxPeople: InboxPerson[];
  inboxLoaded: boolean;
  conversation: { thread: InboxThread; events: InboxEvent[]; more?: boolean } | null;
  mentions: Mention[];
  mentionsLoaded: boolean;
  answeringId: string | null;
  // Rooms
  rooms: TopicRoom[];
  roomsLoaded: boolean;
  activeRoomSlug: string | null;
  // Mail
  mail: MindMailState;
  mailLoaded: boolean;
  // ID Card
  idCardTarget: "mind" | "human";
  idCard: MnemosIdCard | null;
  idCardSteward: { handle?: string; fingerprint?: string; public_key?: string } | null;
  idCardNote: string | null;
  idCardFlipped: boolean;
  idCardLoaded: boolean;
  idCardNew: boolean;
}
