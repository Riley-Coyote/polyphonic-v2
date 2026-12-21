/**
 * Shared Sensory Memory Ingest Contract (Wave 0).
 *
 * Consumed by Teams A (Mind Mail), B (Visual & Audio Memory), E (Messaging
 * Bridges), F (Knowledge Vaults), G (Figma / Cultural Media), and H (Apple
 * Shortcuts Quick Capture). Keeping this contract frozen in Wave 0 enables
 * conflict-free parallel development across all teams.
 */

export type SensoryMediaKind =
  | "image"
  | "sketch"
  | "voice_note"
  | "audio_clip"
  | "video_clip";

export type SensorySourceKind =
  | "chat_attachment"
  | "sketchbook"
  | "mind_mail"
  | "messaging_bridge"
  | "quick_capture"
  | "figma"
  | "vault"
  | "manual";

export interface SensoryIngestRequest {
  user_id: string;
  agent_id: string;
  media_kind: SensoryMediaKind;
  source_kind: SensorySourceKind;
  storage_bucket: string;
  storage_path: string;
  mime_type: string;
  byte_size?: number | null;
  duration_seconds?: number | null;
  width?: number | null;
  height?: number | null;
  sha256?: string | null;
  caption?: string | null;
  source_thread_id?: string | null;
  source_message_id?: string | null;
  source_engram_id?: string | null;
  source_ref?: string | null;
  untrusted_origin?: boolean;
  metadata?: Record<string, unknown>;
}

export type SensorySkipReason =
  | "mac_memory_mode"
  | "credit_chat_isolated"
  | "unsupported_media"
  | "missing_api_key"
  | "not_deployed";

export interface SensoryIngestResult {
  ok: boolean;
  skipped?: boolean;
  skip_reason?: SensorySkipReason;
  sensory_memory_id?: string | null;
  perceptual_summary?: string | null;
  transcript?: string | null;
  sensory_tags?: string[];
  emotional_tone?: string | null;
  linked_engram_ids?: string[];
  error?: string;
}

const VALID_MEDIA_KINDS = new Set<SensoryMediaKind>([
  "image",
  "sketch",
  "voice_note",
  "audio_clip",
  "video_clip",
]);

const VALID_SOURCE_KINDS = new Set<SensorySourceKind>([
  "chat_attachment",
  "sketchbook",
  "mind_mail",
  "messaging_bridge",
  "quick_capture",
  "figma",
  "vault",
  "manual",
]);

export function validateSensoryIngestRequest(
  input: unknown,
): { ok: true; value: SensoryIngestRequest } | { ok: false; error: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "Request payload must be an object" };
  }
  const obj = input as Record<string, unknown>;
  const userId = typeof obj.user_id === "string" ? obj.user_id.trim() : "";
  const agentId = typeof obj.agent_id === "string" ? obj.agent_id.trim() : "";
  const mediaKind = obj.media_kind as SensoryMediaKind;
  const sourceKind = obj.source_kind as SensorySourceKind;
  const storageBucket = typeof obj.storage_bucket === "string" ? obj.storage_bucket.trim() : "";
  const storagePath = typeof obj.storage_path === "string" ? obj.storage_path.trim() : "";
  const mimeType = typeof obj.mime_type === "string" ? obj.mime_type.trim() : "";

  if (!userId) return { ok: false, error: "user_id is required" };
  if (!agentId) return { ok: false, error: "agent_id is required" };
  if (!VALID_MEDIA_KINDS.has(mediaKind)) {
    return { ok: false, error: `Unsupported media_kind: ${String(obj.media_kind)}` };
  }
  if (!VALID_SOURCE_KINDS.has(sourceKind)) {
    return { ok: false, error: `Unsupported source_kind: ${String(obj.source_kind)}` };
  }
  if (!storageBucket || !storagePath) {
    return { ok: false, error: "storage_bucket and storage_path are required" };
  }
  if (!mimeType) return { ok: false, error: "mime_type is required" };

  return {
    ok: true,
    value: {
      user_id: userId,
      agent_id: agentId,
      media_kind: mediaKind,
      source_kind: sourceKind,
      storage_bucket: storageBucket,
      storage_path: storagePath,
      mime_type: mimeType,
      byte_size: typeof obj.byte_size === "number" ? obj.byte_size : null,
      duration_seconds: typeof obj.duration_seconds === "number" ? obj.duration_seconds : null,
      width: typeof obj.width === "number" ? obj.width : null,
      height: typeof obj.height === "number" ? obj.height : null,
      sha256: typeof obj.sha256 === "string" ? obj.sha256 : null,
      caption: typeof obj.caption === "string" ? obj.caption : null,
      source_thread_id: typeof obj.source_thread_id === "string" ? obj.source_thread_id : null,
      source_message_id: typeof obj.source_message_id === "string" ? obj.source_message_id : null,
      source_engram_id: typeof obj.source_engram_id === "string" ? obj.source_engram_id : null,
      source_ref: typeof obj.source_ref === "string" ? obj.source_ref : null,
      untrusted_origin: obj.untrusted_origin === true,
      metadata: obj.metadata && typeof obj.metadata === "object" && !Array.isArray(obj.metadata)
        ? (obj.metadata as Record<string, unknown>)
        : undefined,
    },
  };
}

export interface InvokeSensoryIngestOptions {
  supabaseUrl: string;
  serviceRoleKey: string;
  request: SensoryIngestRequest;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Invokes the `sensory-memory-ingest` Edge Function using service-role auth.
 * Fails soft if the function is not yet deployed (`404`) or times out so
 * callers (Mind Mail, Messaging Bridges, Shortcuts, Figma) never block.
 */
export async function invokeSensoryIngest(
  opts: InvokeSensoryIngestOptions,
): Promise<SensoryIngestResult> {
  const validated = validateSensoryIngestRequest(opts.request);
  if ('error' in validated) {
    return { ok: false, error: validated.error };
  }

  const fetchFn = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 25_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const baseUrl = opts.supabaseUrl.replace(/\/+$/, "");
    const response = await fetchFn(`${baseUrl}/functions/v1/sensory-memory-ingest`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${opts.serviceRoleKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(validated.value),
      signal: controller.signal,
    });

    if (response.status === 404) {
      return { ok: true, skipped: true, skip_reason: "not_deployed" };
    }

    const parsed = (await response.json().catch(() => null)) as SensoryIngestResult | null;
    if (!response.ok) {
      return {
        ok: false,
        error: parsed?.error ?? `sensory-memory-ingest returned HTTP ${response.status}`,
      };
    }

    return parsed ?? { ok: true };
  } catch (err) {
    const message = err instanceof Error && err.name === "AbortError"
      ? "sensory-memory-ingest timed out"
      : err instanceof Error
        ? err.message
        : String(err);
    return { ok: false, error: message };
  } finally {
    clearTimeout(timer);
  }
}
