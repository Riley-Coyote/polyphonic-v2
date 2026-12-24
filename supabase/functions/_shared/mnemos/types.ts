/**
 * Mnemos Memory System — Core Type Definitions
 *
 * Pure TypeScript types mirroring the database schema in
 * supabase/migrations/20260413000000_mnemos_schema.sql.
 * No runtime dependencies. No Supabase imports.
 */

// ---------------------------------------------------------------------------
// Enums & Literals
// ---------------------------------------------------------------------------

export type EngramType = "episodic" | "semantic" | "procedural" | "belief";

export type EngramState = "active" | "consolidating" | "dormant" | "archived";

export type ConnectionType =
  | "supports"
  | "contradicts"
  | "causes"
  | "extends"
  | "parallels"
  | "synthesizes"
  | "grounds"
  | "co_occurs";

export type ConfidenceTier =
  | "conviction"
  | "strong"
  | "moderate"
  | "tentative"
  | "uncertain";

// ---------------------------------------------------------------------------
// Database Row Types
// ---------------------------------------------------------------------------

/** A memory unit with dual-trace encoding (mirrors `engrams` table). */
export interface Engram {
  id: string;
  user_id: string;
  agent_id: string;
  content: string;
  engram_type: EngramType;
  // Dual-trace encoding
  strength: number;
  stability: number;
  accessibility: number;
  // Emotional context
  emotional_valence: number;
  emotional_arousal: number;
  surprise_score: number;
  // Metadata
  source_context: Record<string, unknown>;
  tags: string[];
  // Lifecycle
  state: EngramState;
  last_accessed_at: string;
  last_rehearsed_at?: string | null;
  access_count: number;
  reviewed_at?: string | null;
  reviewed_by?: string | null;
  review_decision?: string | null;
  review_note?: string | null;
  affect_source?: "model" | "heuristic" | "unknown";
  created_at: string;
  updated_at: string;
}

/** Typed edge between two engrams (mirrors `connections` table). */
export interface Connection {
  id: string;
  user_id: string;
  agent_id: string;
  source_id: string;
  target_id: string;
  connection_type: ConnectionType;
  formed_by?: "explicit" | "heuristic" | "classifier" | "manual" | "import" | "unknown";
  weight: number;
  created_at: string;
}

/** Derived conviction with confidence tiers (mirrors `beliefs` table). */
export interface Belief {
  id: string;
  user_id: string;
  agent_id: string;
  content: string;
  confidence: number;
  /** Generated column — computed from `confidence`. */
  confidence_tier: ConfidenceTier;
  supporting_engram_ids: string[];
  contradicting_engram_ids: string[];
  /** Append-only audit of confidence changes (challenge/consolidation/manual). */
  revision_history?: Record<string, unknown>[];
  created_at: string;
  updated_at: string;
}

/** 6-dimensional emotional snapshot (mirrors `emotional_state` table). */
export interface EmotionalState {
  id?: string;
  user_id?: string;
  agent_id?: string;
  valence: number;    // negative to positive (-1..1)
  arousal: number;    // calm to excited (-1..1)
  dominance: number;  // submissive to dominant (-1..1)
  certainty: number;  // uncertain to certain (0..1)
  social: number;     // isolated to connected (-1..1)
  temporal: number;   // past-focused to future-focused (-1..1)
  source_context?: Record<string, unknown>;
  recorded_at?: string;
}

/** Cold storage for decayed engrams (mirrors `engram_archive` table). */
export interface EngramArchive {
  id: string;
  user_id: string;
  agent_id: string;
  content: string;
  engram_type: EngramType;
  original_strength: number | null;
  original_stability: number | null;
  tags: string[];
  source_context: Record<string, unknown>;
  archived_at: string;
  original_created_at: string | null;
}

// ---------------------------------------------------------------------------
// Operation Inputs
// ---------------------------------------------------------------------------

/** Context provided when encoding a new memory. */
export interface EncodingContext {
  engram_type?: EngramType;
  emotional_valence?: number;
  emotional_arousal?: number;
  surprise_score?: number;
  tags?: string[];
  source_context?: Record<string, unknown>;
  /** IDs of existing engrams to connect to. */
  related_engram_ids?: string[];
  /**
   * OpenRouter API key for post-insert embedding generation. When omitted,
   * the engram is stored with a NULL embedding and the backfill cron will
   * pick it up later. Gated behind the memory-augmentation flag at the
   * call site.
   */
  api_key?: string;
}

/**
 * Explicit column projection for `engrams` reads that never need the heavy
 * `embedding` vector(1536) column (~18 KB JSON per row).
 */
export const ENGRAM_NO_EMBEDDING_COLUMNS =
  "id, user_id, agent_id, content, engram_type, strength, stability, accessibility, emotional_valence, emotional_arousal, surprise_score, source_context, tags, state, last_accessed_at, last_rehearsed_at, access_count, reviewed_at, reviewed_by, review_decision, review_note, affect_source, created_at, updated_at";

/** Options for retrieval queries. */
export interface RetrievalOptions {
  /** Maximum number of results to return. */
  limit?: number;
  /** Minimum activation threshold (0..1). */
  min_activation?: number;
  /** Filter by engram type. */
  engram_types?: EngramType[];
  /** Filter by state. */
  states?: EngramState[];
  /** Filter by tags (any match). */
  tags?: string[];
  /** Whether to include connected engrams via spreading activation. */
  spread_activation?: boolean;
  /** Depth of spreading activation traversal. */
  spread_depth?: number;
  /**
   * OpenRouter API key for vector-based seed retrieval. When provided AND
   * the memory-augmentation flag is on, retrieval seeds via RRF-fused
   * trigram + vector similarity. When omitted, falls back to trigram-only
   * seed (existing behavior). Either way, spreading activation continues
   * unchanged from the seeds.
   */
  api_key?: string;
  /**
   * Optional shared embedding function so callers running multiple vector
   * retrievals for the same query (e.g. Mnemos + Sensory Memory) invoke the
   * OpenRouter embeddings endpoint at most once.
   */
  embed_fn?: (
    apiKey: string,
    text: string,
  ) => Promise<{ vector: number[]; model: string } | null>;
}

/** Options for the decay process. */
export interface DecayOptions {
  /** Agent whose substrate should decay. */
  agentId?: string;
  /** Only decay engrams older than this many hours since last access. */
  min_hours_since_access?: number;
  /** If true, archive engrams that fall below the archive threshold. */
  archive_below_threshold?: boolean;
  /** Multiplier on elapsed hours, derived from the user's decay-rate slider (default 1.0). */
  rate_multiplier?: number;
}

// ---------------------------------------------------------------------------
// Operation Results
// ---------------------------------------------------------------------------

/** Result of encoding a new memory. */
export interface EncodingResult {
  engram: Engram | null;
  connections_created: Connection[];
  beliefs_updated: Belief[];
  /** True when the salience gate suppressed the encoding. */
  skipped?: boolean;
  /** Reason for skipping (debug/inspection). */
  skip_reason?: string;
  /** Computed salience score for observability. */
  salience?: number;
}

/** A single engram with its computed activation score from retrieval. */
export interface ActivationResult {
  engram: Engram;
  /** Computed activation score (0..1), combining strength, recency, and relevance. */
  activation: number;
  /** How the engram was reached (direct match or via spreading activation). */
  path: "direct" | "spread";
  /** Connection chain if reached via spreading activation. */
  spread_chain?: Array<{ connection_id: string; connection_type: ConnectionType }>;
}

/** Result of a decay cycle. */
export interface DecayResult {
  engrams_decayed: number;
  engrams_archived: number;
  total_processed: number;
}

export interface ConsolidationEngramInsight {
  id: string;
  content: string;
  engram_type: EngramType;
  tags: string[];
}

export interface ConsolidationConnectionInsight {
  source_id: string;
  target_id: string;
  connection_type: ConnectionType;
  weight: number;
  source_content: string;
  target_content: string;
  shared_tags: string[];
}

export interface ConsolidationBeliefInsight {
  id: string;
  content: string;
  confidence: number;
  domain?: string | null;
  source?: string | null;
  active?: boolean | null;
  action?: string | null;
  reason?: string | null;
}

export interface BeliefSynthesisReport {
  enabled: boolean;
  reason: string | null;
  model?: string | null;
  auto_activate?: boolean | null;
  candidate_count: number;
  tag_group_count: number;
  groups_considered: number;
  eligible_clusters: number;
  llm_attempts: number;
  beliefs_created: number;
  beliefs_updated: number;
  beliefs_merged: number;
  skipped: Record<string, number>;
  failures: Array<{ tag: string; reason: string }>;
}

export interface ConsolidationInsights {
  promoted_engrams: ConsolidationEngramInsight[];
  longstanding_connections: ConsolidationConnectionInsight[];
  surfaced_beliefs: ConsolidationBeliefInsight[];
}

/** Result of a consolidation (dream) cycle. */
export interface ConsolidationResult {
  /** Engrams considered by this cycle. */
  candidates_found?: number;
  /** Pairs inspected for new connections. */
  pairs_analyzed?: number;
  /** Engrams that were strengthened by consolidation. */
  strengthened: number;
  /** Existing connections strengthened by consolidation. */
  connections_strengthened?: number;
  /** New connections discovered between engrams. */
  new_connections: number;
  /** Beliefs that were created or updated. */
  beliefs_updated: number;
  /** Engrams promoted from episodic to semantic. */
  promotions: number;
  /** Durable memory_candidates surfaced from the engram substrate this run. */
  memory_candidates_created?: number;
  /** Belief synthesis/formation diagnostics for observability. */
  belief_synthesis?: BeliefSynthesisReport;
  /** Compact grounded artifacts surfaced by this cycle. */
  insights?: ConsolidationInsights;
  /** Duration of the consolidation cycle in milliseconds. */
  duration_ms: number;
}
