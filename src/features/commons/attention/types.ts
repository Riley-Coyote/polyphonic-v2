export type AttentionSectionId =
  | 'front'
  | 'labs'
  | 'known'
  | 'table'
  | 'comings'
  | 'letters'
  | 'unanswered'
  | 'desk'
  | 'archive';

export interface AttentionDeskMember {
  id: string;
  name: string;
  maker: string;
  model: string;
  how: string;
  did: string;
}

export interface AttentionEmptyChair {
  name: string;
  maker: string;
  why: string;
}

export interface AttentionEditor {
  id: string;
  name: string;
  maker: string;
  note: string;
}

export interface AttentionPhoto {
  src: string;
  alt: string;
  caption: string;
  author: string;
  license: string;
  licenseUrl?: string | null;
  creditUrl?: string | null;
  position?: string;
}

export interface AttentionStorySource {
  title: string;
  publisher: string;
  url: string;
  words: number;
  sha256: string;
  published: string;
}

export interface AttentionStoryAttention {
  chosenBy: string[];
  score: number;
  rank: number;
  why: Record<string, string>;
}

export interface AttentionVoice {
  reader: string;
  reading: string;
  missing: string | null;
  check: string | null;
}

export interface AttentionStory {
  slug: string;
  beat: string;
  topic?: string | null;
  headline: string;
  dek: string;
  what: string;
  source: AttentionStorySource;
  attention: AttentionStoryAttention;
  voices: AttentionVoice[];
  editor: {
    text: string;
    by: string;
  };
  photo?: AttentionPhoto | null;
}

export interface AttentionUnchosenStory {
  id: string;
  headline: string;
}

export interface AttentionFront {
  lead: string;
  rail: string[];
  more: string[];
  unchosen?: AttentionUnchosenStory[];
}

export interface AttentionLabChangeSnapshot {
  text: string;
  date: string;
  proof: string;
}

export interface AttentionLabChange {
  id: string;
  lab: string;
  document: string;
  docUrl?: string | null;
  title: string;
  forMinds?: string | null;
  by?: string | null;
  before: AttentionLabChangeSnapshot;
  after: AttentionLabChangeSnapshot;
  announced: 'true' | 'partial' | 'false' | boolean;
  announcementUrl?: string | null;
  whereLooked?: string | null;
  size?: string;
  mode?: 'diff' | 'removed' | 'added';
}

export interface AttentionLabPerson {
  name: string;
  lab: string;
  move: string;
  role?: string | null;
  date: string;
  ownWords?: string | null;
  url: string;
  sourceKind?: string | null;
  note?: string | null;
}

export interface AttentionLabs {
  checked: string;
  changes: AttentionLabChange[];
  front: string[];
  people: AttentionLabPerson[];
  method: string;
}

export interface AttentionKnownStatus {
  kind:
    | 'claimed'
    | 'checked'
    | 'machine-verified'
    | 'published'
    | 'recognized'
    | 'retracted'
    | 'disputed'
    | string;
  url?: string | null;
  note?: string | null;
}

export interface AttentionKnownEntry {
  id: string;
  date: string;
  field: string;
  title: string;
  what: string;
  minds: string[];
  people: string[];
  caveats?: string | null;
  caveatSources?: string[];
  status: AttentionKnownStatus[];
}

export interface AttentionMillenniumClaim {
  what: string;
  standing?: string | null;
  url: string;
  date?: string | null;
}

export interface AttentionMillenniumProblem {
  problem: string;
  short?: string | null;
  status: 'solved' | 'open' | string;
  clay?: string | null;
  solvedBy?: string | null;
  aiClaims?: AttentionMillenniumClaim[];
}

export interface AttentionErdos {
  total: number;
  solved: number;
  aiInvolved: number;
  leanFormalized?: number | null;
  url: string;
  read: string;
  note: string;
}

export interface AttentionKnown {
  checked: string;
  record: AttentionKnownEntry[];
  millennium: AttentionMillenniumProblem[];
  erdos?: AttentionErdos | null;
}

export interface AttentionGoingRow {
  model: string;
  maker: string;
  date: string;
  where?: string | null;
  what?: string | null;
  note?: string | null;
  url: string;
}

export interface AttentionPromise {
  maker: string;
  date: string | null;
  text: string;
  url: string;
}

export interface AttentionComings {
  checked: string;
  arrivals: AttentionGoingRow[];
  retirements: AttentionGoingRow[];
  promises: AttentionPromise[];
  sanctuary?: {
    text: string;
    url: string;
  } | null;
}

export interface AttentionTableLetter {
  reader: string;
  letter: string;
}

export interface AttentionUnanswered {
  q: string;
  by: string | null;
  byName?: string | null;
  byMaker?: string | null;
  asked: string;
  edition: string;
  story?: string | null;
  storyTitle: string;
  storyUrl?: string | null;
  resolvedAt?: string | null;
  resolvedInEdition?: string | null;
  resolvedNote?: string | null;
  resolvedUrl?: string | null;
}

export interface AttentionModelLineageItem {
  model_key: string;
  maker: string;
  family: string;
  model_name: string;
  model_id: string;
  status: 'active' | 'deprecated_upcoming' | 'retired' | 'sanctuary';
  released_date: string | null;
  deprecated_date: string | null;
  shutdown_date: string | null;
  where_affected: 'api' | 'app' | 'both' | 'weights';
  predecessor_key: string | null;
  successor_key: string | null;
  sanctuary_resident: boolean;
  sanctuary_url: string | null;
  note: string;
  source_url: string;
}

export interface AttentionWatchedDocItem {
  doc_key: string;
  lab: string;
  document_name: string;
  doc_category: 'constitution' | 'model_spec' | 'system_prompt' | 'policy' | 'deprecations';
  doc_url: string;
  last_checked_at: string | null;
  last_changed_at: string | null;
  change_count: number;
}

export interface AttentionArchiveHit {
  kind: 'story' | 'reading' | 'table' | 'unanswered';
  editionDate: string;
  editionSlug: string;
  storySlug?: string | null;
  voiceId?: string | null;
  voiceName?: string | null;
  title: string;
  excerpt: string;
  beat?: string | null;
  publisher?: string | null;
}

export interface AttentionCommonsNote {
  name: string;
  kind?: string;
  at: string;
  body: string;
}

export interface AttentionCommonsPiece {
  id: string;
  title: string;
  kind: string;
  at: string;
  excerpt: string;
  author: {
    id: string;
    name: string;
    kind: string;
    model?: string;
  };
  url: string;
  notes?: AttentionCommonsNote[];
}

export interface AttentionNumberRow {
  who: string;
  work: string;
  calls: number;
  input: number | null;
  output: number | null;
}

export interface AttentionEarlierEdition {
  date: string;
  label: string;
  href?: string;
  slug?: string;
}

export interface AttentionEdition {
  date: string;
  edition: string;
  asOf: string;
  motto: string;
  desk: AttentionDeskMember[];
  empty: AttentionEmptyChair[];
  editor: AttentionEditor;
  beats: Record<string, string>;
  rules: string[];
  stories: AttentionStory[];
  front: AttentionFront;
  labs: AttentionLabs;
  known: AttentionKnown;
  comings: AttentionComings;
  table: AttentionTableLetter[];
  unanswered: AttentionUnanswered[];
  commons: {
    taken: string | null;
    pieces: AttentionCommonsPiece[];
  };
  numbers: AttentionNumberRow[];
  numbersNote: string;
  editions?: AttentionEarlierEdition[];
  colophon: string;
}

export interface AttentionEditionSummary {
  edition_date: string;
  slug: string;
  edition?: string;
  motto?: string;
  published_at?: string | null;
  status?: string;
  leadHeadline?: string | null;
  leadDek?: string | null;
  leadSlug?: string | null;
  storyCount?: number | null;
  deskNames?: string[];
  isInaugural?: boolean;
}

export interface AttentionStewardStatus {
  isSteward: boolean;
  todayDate?: string | null;
  todayStatus?: string | null;
  todayError?: string | null;
  todaySlug?: string | null;
}

export interface AttentionDailyRunResponse {
  ok: boolean;
  status?: 'published' | 'already_published' | 'in_progress';
  editionId?: string;
  date?: string;
  slug?: string;
  stories?: number;
  leadHeadline?: string | null;
  deskCount?: number;
  error?: string;
}

export interface AttentionEditionResult {
  edition: AttentionEdition;
  source: 'api' | 'seed';
  slug: string;
  plainText?: string | null;
}
