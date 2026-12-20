import type { SensoryMediaKind, SensorySourceKind } from "./contract.ts";

export interface SensoryMemoryRow {
  id: string;
  user_id: string;
  agent_id: string;
  modality: SensoryMediaKind;
  attachment_id: string | null;
  storage_bucket: string;
  storage_path: string;
  thumbnail_path: string | null;
  mime_type: string;
  byte_size: number | null;
  width: number | null;
  height: number | null;
  duration_seconds: number | null;
  sha256: string | null;
  perceptual_summary: string;
  transcript: string | null;
  sensory_tags: string[];
  emotional_tone: string | null;
  source_kind: SensorySourceKind;
  source_thread_id: string | null;
  source_message_id: string | null;
  source_ref: string | null;
  untrusted_origin: boolean;
  metadata: Record<string, unknown>;
  embedding_model?: string | null;
  strength: number;
  accessibility: number;
  last_accessed_at: string | null;
  created_at: string;
  updated_at?: string;
}

export interface RecalledSensoryMemory extends SensoryMemoryRow {
  activation: number;
  similarity: number | null;
  recall_source: "vector" | "engram_link" | "hybrid" | "lexical";
  linked_engram_ids: string[];
}

export interface SensoryImageUrlPart {
  type: "image_url";
  image_url: {
    url: string;
  };
}

export interface SensorySupabaseClient {
  // deno-lint-ignore no-explicit-any -- structural client compatible across supabase-js builds & unit mocks
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from: (table: string) => any;
  // deno-lint-ignore no-explicit-any -- structural RPC signature
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  rpc?: (fn: string, params?: Record<string, unknown>) => any;
  storage?: {
    // deno-lint-ignore no-explicit-any -- structural storage bucket handle
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    from: (bucket: string) => any;
  };
}

export function isVisualModality(modality: string): boolean {
  return modality === "image" || modality === "sketch";
}

export function isAudioModality(modality: string): boolean {
  return modality === "voice_note" || modality === "audio_clip";
}

export function defaultEngramLinkRelation(
  modality: SensoryMediaKind,
): "depicts" | "recorded_at" | "sketch_of" | "clip_from" {
  switch (modality) {
    case "sketch":
      return "sketch_of";
    case "voice_note":
    case "audio_clip":
      return "recorded_at";
    case "video_clip":
      return "clip_from";
    case "image":
    default:
      return "depicts";
  }
}
