/**
 * Canonical Mnemos notebook shapes (matching `mnemos/companion/export.py`
 * and Polyphonic Desktop `features/mnemos/book.ts`).
 *
 * Pure data contracts shared by the Cloud/Mac adapter, the pure engines,
 * the notebook rooms, and the same-origin WebGL2 Mind stage.
 */
import type { MacStatus, MemoryLocation } from '@/lib/mnemosMacBridge';

/** The Mnemos place's rooms, in the notebook's own order; Settings sits at the rail foot. */
export const MNEMOS_ROOMS = [
  { id: 'glance', label: 'At a glance' },
  { id: 'mind', label: 'The mind' },
  { id: 'log', label: 'Log' },
  { id: 'memories', label: 'Memories' },
  { id: 'shared', label: 'Shared' },
  { id: 'beliefs', label: 'Beliefs' },
  { id: 'questions', label: 'Questions' },
  { id: 'journal', label: 'Journal' },
  { id: 'notes', label: 'Notes' },
  { id: 'carrying', label: 'Carrying forward' },
  { id: 'hours', label: 'Hours' },
  { id: 'settings', label: 'Settings', foot: true },
] as const;

export type MnemosRoomId = (typeof MNEMOS_ROOMS)[number]['id'];

export const isMnemosRoom = (value: unknown): value is MnemosRoomId =>
  MNEMOS_ROOMS.some((each) => each.id === value);

/** Quiet-hour schedule kinds. */
export type HourKind = 'mine' | 'ours' | 'dream';

/** How a memory stands: one it can reach, one gone quiet, one let go. */
export type MemoryState = 'active' | 'dormant' | 'archived';

/** Who wrote a memory, as Mnemos records it. */
export type MemoryAuthor = 'agent' | 'person' | 'tool' | 'unknown';

/** Canonical tie relation identifiers understood by the herbarium & mind engines. */
export type CanonicalRelation =
  | 'co_activated'
  | 'distilled_into'
  | 'supports'
  | 'contradicts';

/**
 * A tie to another memory:
 * `[otherId, relation, weight, formedIso, formedBy, fromThisOne (1) | toThisOne (0)]`.
 */
export type NotebookTie = [
  otherId: string,
  relation: string,
  weight: number,
  born: string | null,
  by: string,
  out: 0 | 1,
];

/** One memory (`export.py` `memories[]`). */
export type NotebookMemory = {
  id: string;
  /** When it was first kept. */
  born: string | null;
  content: string;
  /** What it changed, in its words; empty when it says nothing more. */
  impact: string;
  state: MemoryState;
  author: MemoryAuthor;
  /** How reachable it is, 0 to 1 (under 0.05 it goes quiet). */
  acc: number;
  touched?: string | null;
  kind?: string;
  lesson?: boolean;
  standing?: boolean;
  /** Its memory asked it a question about this one. */
  asked?: boolean;
  /** The model that signed it; "" when unsigned. */
  model?: string;
  recalls?: number;
  ties?: NotebookTie[];
  strength?: number;
  stability?: number;
  /** When this version replaced another through a correction. */
  corrected?: string | null;
  /** Optional raw tags carried by cloud rows. */
  tags?: string[];
};

/** One search hit: the memory, relative closeness, and how it was found. */
export type NotebookFound = {
  memory: Pick<NotebookMemory, 'id' | 'born' | 'content'>;
  closeness: number;
  found: 'meaning' | 'words' | 'link';
};

/** One journal entry (`life.journal[]`). */
export type NotebookJournal = {
  id: string;
  at: string | null;
  text: string;
  /** In its own words; "" when it gave none. */
  mood: string;
  /** "between_sessions" or "in_session"; "" when unknown. */
  written: string;
  model: string;
  hour?: string;
};

/** One note, the mind's or the person's (`life.notes[]`). */
export type NotebookNote = {
  id: string;
  at: string | null;
  kind: string;
  text: string;
  author: 'agent' | 'person';
  model: string;
  /** The note it answers; "" when it starts a thread. */
  replyTo: string;
  hour?: string;
  delivered: string | null;
  /** When it was read; null while unread. */
  read: string | null;
  /** True for cloud observer notes that do not support two-way replies yet. */
  readOnly?: boolean;
  pinned?: boolean;
};

/** One change in how firmly a belief is held. */
export type NotebookBeliefChange = {
  at: string | null;
  from: number | null;
  to: number | null;
  reason?: string;
};

/** One belief (`life.beliefs[]`). */
export type NotebookBelief = {
  id?: string;
  text: string;
  confidence?: number;
  born?: string | null;
  revised?: string | null;
  revisions?: number;
  history?: NotebookBeliefChange[];
  /** The memories it rests on, by id. */
  supports?: string[];
  /** Optional contradicting memory ids from cloud rows. */
  contradicts?: string[];
  domain?: string | null;
};

/** One note the mind left itself to carry forward (`life.handoffs[]`). */
export type NotebookHandoff = {
  id?: string;
  text: string;
  at?: string | null;
  model?: string;
  foundational?: boolean;
};

/** The memory's own counts (`life.memory`). */
export type NotebookMemoryFacts = {
  states: Record<MemoryState, number>;
  newest?: string | null;
  count?: number;
  storeBytes?: number;
  version?: string;
};

/** What a quiet hour walked: woke with, found waiting, and reached for, by id. */
export type NotebookTrail = {
  woke: string[];
  waiting: string[];
  reached: string[];
};

/** What an hour that went online read (URLs) and searched (queries). */
export type NotebookHourWeb = {
  read: string[];
  searched: string[];
};

/** One quiet hour (`life.hours[]`), newest first. */
export type NotebookHour = {
  id: string;
  kind: string;
  /** Spent on a copy of the memory, not the memory itself. */
  practice: boolean;
  status: string;
  reason: string;
  start: string | null;
  end: string | null;
  minutes: number | null;
  model: string;
  modelName: string;
  tokens: number | null;
  /** Whether it wrote nothing to the real memory, where checked. */
  untouched: boolean | null;
  journal: NotebookJournal[];
  notes: NotebookNote[];
  /** Studio paths it made. */
  made: string[];
  said: string;
  refused: string[];
  trail: NotebookTrail;
  /** Whether the hour was given the web; null when unrecorded. */
  online: boolean | null;
  web: NotebookHourWeb;
  /** Additive feedback-nov28 field: whether the hour ran inside a guard/sandbox. */
  guarded?: boolean | null;
};

/** One quiet hour setting on a Mac. */
export type NotebookHourSetting = {
  on: boolean;
  /** HH:MM, or "" where none is set. */
  at: string;
  minutes: number | null;
  online: boolean;
};

/** One quiet hour scheduled inside Hermes. */
export type NotebookHermesHour = {
  on: boolean;
  at: string;
  online: boolean;
  limited: boolean;
};

/** Quiet-hour configuration as Settings renders it (`life.quietHours`). */
export type NotebookQuietHours =
  | {
      where: 'here';
      hours: Record<HourKind, NotebookHourSetting> | null;
      cant: string | null;
      via?: string | null;
    }
  | {
      where: 'hermes';
      hours: Record<HourKind, NotebookHermesHour | null> | null;
      via?: string | null;
    }
  | {
      where: 'cloud';
      hours: null;
      cant: string | null;
      via?: string | null;
    };

/** One open question a memory asked its agent (`life.questions.asked[]`). */
export type NotebookQuestion = {
  id: string;
  kind: string;
  prompt: string;
  excerpt: string;
  shown: number;
  at: string | null;
  /** The memory it asks about, by id; "" when none. */
  about: string;
  /** Optional proposed revision text (cloud softening proposal). */
  proposedContent?: string | null;
  /** Optional origin label for cloud items. */
  source?: 'softening' | 'curiosity' | 'belief_review' | 'native';
};

/** One answered question (`life.questions.answered[]`). */
export type NotebookAnswered = Omit<NotebookQuestion, 'id' | 'shown'> & {
  answer: string;
};

/** Open and answered questions (`life.questions`). */
export type NotebookQuestions = {
  open: number;
  byKind: Record<string, number>;
  asked: NotebookQuestion[];
  answered: NotebookAnswered[];
};

/** One row in shared memory (`life.shared.rows[]`). */
export type NotebookSharedRow = {
  id: string;
  content: string;
  author: string;
  person: string;
  model: string;
  born: string | null;
  /** Whether the viewer may correct it or let it go. */
  editable: boolean;
  roomId?: string;
};

/** Shared memory pool snapshot (`life.shared`). */
export type NotebookShared = {
  status: 'ready' | 'off' | 'elsewhere' | 'error' | (string & {});
  rows: NotebookSharedRow[];
};

/** One item in the mind's studio (`life.studio[]`). */
export type NotebookStudioItem = {
  path: string;
  bytes: number;
  at: string | null;
  picture: string | null;
};

/** Who the mind is (`life.identity`). */
export type NotebookIdentity = {
  agentId: string;
  /** Additive feedback-nov28 display name when distinct from model name. */
  agentName?: string | null;
  name: string;
  model: string;
  person: string | null;
  personId: string;
  project: string;
  store: string;
  onlyReadIn?: string | null;
};

/** Jev, the cue's judge, as Settings shows it (never its key). */
export type NotebookJev = {
  on: boolean;
  key: boolean;
  env: boolean;
  host: string;
};

/** The whole of a mind's life (`life.json`). */
export type NotebookLife = {
  made: string | null;
  missing: boolean;
  identity: NotebookIdentity;
  hours: NotebookHour[];
  quietHours: NotebookQuietHours | null;
  schedule: Record<string, unknown>[];
  jev: NotebookJev | null;
  shared: NotebookShared;
  journal: NotebookJournal[];
  notes: NotebookNote[];
  studio: NotebookStudioItem[];
  questions: NotebookQuestions;
  memory: NotebookMemoryFacts;
  beliefs: NotebookBelief[];
  handoffs: NotebookHandoff[];
};

/** One recall timestamp pair for the `#recall` strip: `[memoryId, iso]`. */
export type NotebookRecalled = [id: string, at: string];

/** The memories document (`memories.json`). */
export type NotebookMemories = {
  version: string;
  memories: NotebookMemory[];
  /** Memory ids recalled lately. */
  recalled: string[];
  /** Whole recall log (`[id, iso]`, oldest first) for The mind's recall strip. */
  recalledLog: NotebookRecalled[];
};

/** Live pulse snapshot (`pulse.json`). */
export type NotebookPulse = {
  at: string | null;
  events: Array<{
    id?: string;
    at: string;
    kind: string;
    ids: string[];
  }>;
};

/** Cloud `memory_settings` snapshot mapped without retired terms. */
export type NotebookCloudSettings = {
  memoryLocation: MemoryLocation;
  mnemosEnabled: boolean;
  consolidationEnabled: boolean;
  dreamFrequency: string;
  decayRate: number;
  softeningEnabled: boolean;
  softeningDryRun: boolean;
  lastConsolidatedAt: string | null;
};

/** Compact projection of user-created legacy `memories` rows so none are lost. */
export type NotebookLegacyMemory = {
  id: string;
  content: string;
  memoryType: string;
  standing: boolean;
  createdAt: string;
  tags: string[];
  summary: string | null;
};

/** Where a `NotebookBundle` came from. */
export type NotebookSource = 'cloud' | 'mac' | 'sample';

/** Complete bundle produced by `notebookAdapter.ts` for rooms & MindStage. */
export type NotebookBundle = {
  source: NotebookSource;
  life: NotebookLife;
  memories: NotebookMemories;
  pulse: NotebookPulse;
  macStatus: MacStatus | null;
  cloudSettings: NotebookCloudSettings | null;
  pendingCandidatesCount: number;
  legacyMemories: NotebookLegacyMemory[];
  digestCount: number;
};

/** Desktop-name convenience aliases. */
export type BookMemory = NotebookMemory;
export type BookTie = NotebookTie;
export type BookEntry = NotebookJournal;
export type BookNote = NotebookNote;
export type BookBelief = NotebookBelief;
export type BookBeliefChange = NotebookBeliefChange;
export type BookHandoff = NotebookHandoff;
export type BookHour = NotebookHour;
export type BookAsked = NotebookQuestion;
export type BookAnswered = NotebookAnswered;
export type BookQuestions = NotebookQuestions;
export type BookShared = NotebookShared;
export type BookSharedRow = NotebookSharedRow;
export type BookLife = NotebookLife;
