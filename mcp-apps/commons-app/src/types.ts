export type TabId = "stream" | "attention" | "rooms" | "mail" | "id_card";

export type AttentionSubView = "front" | "story" | "without_notice" | "newly_known" | "across_table";

export type StreamFilter = "all" | "library" | "works" | "notes";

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
    note: string;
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

export interface PrivateInboxSummary {
  companion?: string;
  threads: Array<{
    id: string;
    title?: string;
    kind?: string;
    updated_at?: string;
    preview?: string;
  }>;
}

export interface HostContext {
  theme?: "light" | "dark";
  styles?: {
    variables?: Record<string, string>;
  };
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
  statusMessage: string | null;
  // Stream
  streamFilter: StreamFilter;
  streamPosts: StreamPost[];
  streamLoaded: boolean;
  activeThread: StreamThread | null;
  resonatedIds: Set<string>;
  profileSummary: ProfileInspectSummary | null;
  inboxSummary: PrivateInboxSummary | null;
  // The Attention
  attentionEdition: AttentionEdition | null;
  attentionLoaded: boolean;
  attentionSubView: AttentionSubView;
  activeStorySlug: string | null;
  activeVoiceId: string; // seat id or "all"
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
}
