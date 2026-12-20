/**
 * sensory-memory-manage (Wave 1 — Team B)
 *
 * Authenticated user JWT surface for browsing, signing short-lived media URLs,
 * deleting, and directly recording voice-note sensory memories.
 *
 * Actions:
 * - `list`: lists owner's sensory memories with optional `agent_id`, `modality`
 *   (or `modalities`), `engram_id`, `search`, `limit`, `offset`, plus linked engram summaries.
 * - `sign_url`: strictly verifies owner before minting a short-lived signed URL
 *   via `_shared/attachment-url-ttl.ts`.
 * - `delete`: strictly deletes an owner's sensory memory row.
 * - `record_voice_note_memory`: triggers sensory memory ingest for an owner-uploaded
 *   ready audio `chat_attachments` record (honoring Mac Memory Mode).
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { isMacMemoryMode, type MemoryLocationClient } from "../_shared/memory-location.ts";
import { ingestSensoryMemory } from "../_shared/sensory-memory/encoding.ts";
import { mintOwnedSensorySignedUrl } from "../_shared/sensory-memory/recall.ts";
import type { SensorySupabaseClient } from "../_shared/sensory-memory/types.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VALID_MODALITIES = new Set(["image", "sketch", "voice_note", "audio_clip", "video_clip"]);

function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...getCorsHeaders(req),
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

function isValidUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value.trim());
}

Deno.serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;

  try {
    if (req.method !== "POST") {
      return json(req, { ok: false, error: "Method not allowed" }, 405);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return json(req, { ok: false, error: "Server configuration incomplete" }, 500);
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) {
      return json(req, { ok: false, error: "Sign in required" }, 401);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: authErr } = await userClient.auth.getUser();
    if (authErr || !userData.user || userData.user.is_anonymous === true) {
      return json(req, { ok: false, error: "Sign in required" }, 401);
    }
    const userId = userData.user.id;

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const action = typeof body?.action === "string" ? body.action.trim() : "";

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    if (action === "list") {
      const macMode = await isMacMemoryMode(admin as unknown as MemoryLocationClient, userId);
      const agentId = typeof body?.agent_id === "string" && body.agent_id.trim()
        ? body.agent_id.trim().slice(0, 128)
        : null;
      const rawModality = typeof body?.modality === "string" ? body.modality.trim() : "";
      const rawModalities = Array.isArray(body?.modalities)
        ? body.modalities.filter((m): m is string => typeof m === "string" && VALID_MODALITIES.has(m.trim())).map((m) => m.trim())
        : [];
      const modalityFilter = rawModalities.length > 0
        ? rawModalities
        : rawModality && VALID_MODALITIES.has(rawModality)
          ? [rawModality]
          : [];
      const engramId = isValidUuid(body?.engram_id) ? body.engram_id.trim() : null;
      const search = typeof body?.search === "string" ? body.search.trim().toLowerCase().slice(0, 160) : "";
      const rawLimit = typeof body?.limit === "number" && Number.isFinite(body.limit) ? body.limit : 48;
      const limit = Math.max(1, Math.min(100, Math.round(rawLimit)));
      const rawOffset = typeof body?.offset === "number" && Number.isFinite(body.offset) ? body.offset : 0;
      const offset = Math.max(0, Math.round(rawOffset));

      let linkedSensoryIds: string[] | null = null;
      if (engramId) {
        const { data: links, error: linkErr } = await admin
          .from("engram_sensory_links")
          .select("sensory_memory_id")
          .eq("engram_id", engramId);
        if (linkErr) {
          return json(req, { ok: false, error: "Could not load linked sensory memories" }, 503);
        }
        linkedSensoryIds = (links ?? [])
          .map((row: { sensory_memory_id?: string }) => row.sensory_memory_id)
          .filter((id): id is string => typeof id === "string");
        if (linkedSensoryIds.length === 0) {
          return json(req, { ok: true, items: [], total: 0, mac_memory_mode: macMode });
        }
      }

      let query = admin
        .from("sensory_memories")
        .select(
          "id,user_id,agent_id,modality,attachment_id,thumbnail_path,mime_type,byte_size,width,height,duration_seconds,sha256,perceptual_summary,transcript,sensory_tags,emotional_tone,source_kind,source_thread_id,source_message_id,source_ref,untrusted_origin,metadata,strength,accessibility,last_accessed_at,created_at,updated_at",
          search ? undefined : { count: "exact" },
        )
        .eq("user_id", userId)
        .order("created_at", { ascending: false });

      if (agentId) query = query.eq("agent_id", agentId);
      if (modalityFilter.length === 1) query = query.eq("modality", modalityFilter[0]);
      else if (modalityFilter.length > 1) query = query.in("modality", modalityFilter);
      if (linkedSensoryIds) query = query.in("id", linkedSensoryIds);

      const { data: rows, count: exactCount, error: listErr } = search
        ? await query.range(0, 249)
        : await query.range(offset, offset + limit - 1);
      if (listErr) {
        return json(req, { ok: false, error: "Could not load sensory memories" }, 503);
      }

      let filtered = (rows ?? []) as Array<Record<string, unknown>>;
      let total = typeof exactCount === "number" ? exactCount : filtered.length;
      if (search) {
        const matched = filtered.filter((row) => {
          const summary = String(row.perceptual_summary || "").toLowerCase();
          const transcript = String(row.transcript || "").toLowerCase();
          const tone = String(row.emotional_tone || "").toLowerCase();
          const tags = Array.isArray(row.sensory_tags)
            ? (row.sensory_tags as string[]).join(" ").toLowerCase()
            : "";
          return summary.includes(search) || transcript.includes(search) || tone.includes(search) || tags.includes(search);
        });
        total = matched.length;
        filtered = matched.slice(offset, offset + limit);
      }

      const itemIds = filtered
        .map((row) => row.id)
        .filter((id): id is string => typeof id === "string");

      const linkedBySensory = new Map<
        string,
        Array<{ engram_id: string; relation: string; content: string; engram_type: string; created_at: string }>
      >();

      if (itemIds.length > 0) {
        const { data: links } = await admin
          .from("engram_sensory_links")
          .select("engram_id, sensory_memory_id, relation")
          .in("sensory_memory_id", itemIds);
        const linkList = (links ?? []) as Array<{ engram_id: string; sensory_memory_id: string; relation: string }>;
        const engramIds = [...new Set(linkList.map((l) => l.engram_id).filter(Boolean))];
        if (engramIds.length > 0) {
          const { data: engramRows } = await admin
            .from("engrams")
            .select("id, content, engram_type, created_at")
            .eq("user_id", userId)
            .in("id", engramIds);
          const engramById = new Map<string, { id: string; content: string; engram_type: string; created_at: string }>(
            ((engramRows ?? []) as Array<{ id: string; content: string; engram_type: string; created_at: string }>)
              .map((e) => [e.id, e]),
          );
          for (const link of linkList) {
            const engram = engramById.get(link.engram_id);
            if (!engram) continue;
            const list = linkedBySensory.get(link.sensory_memory_id) || [];
            list.push({
              engram_id: engram.id,
              relation: link.relation,
              content: engram.content,
              engram_type: engram.engram_type,
              created_at: engram.created_at,
            });
            linkedBySensory.set(link.sensory_memory_id, list);
          }
        }
      }

      const items = filtered.map((row) => {
        // Never expose raw storage bucket/path details to clients; clients request
        // short-lived signed URLs via `sign_url`.
        const {
          storage_bucket: _sb,
          storage_path: _sp,
          thumbnail_path: thumbPath,
          ...publicRow
        } = row;
        return {
          ...publicRow,
          has_thumbnail: typeof thumbPath === "string" && thumbPath.trim().length > 0,
          linked_engrams: linkedBySensory.get(String(row.id)) ?? [],
        };
      });

      return json(req, {
        ok: true,
        items,
        total,
        mac_memory_mode: macMode,
      });
    }

    if (action === "sign_url") {
      if (!isValidUuid(body?.sensory_memory_id)) {
        return json(req, { ok: false, error: "Valid sensory_memory_id is required" }, 400);
      }
      const variant = body?.variant === "thumbnail" ? "thumbnail" : "original";
      const signed = await mintOwnedSensorySignedUrl(admin as unknown as SensorySupabaseClient, {
        userId,
        sensoryMemoryId: body.sensory_memory_id.trim(),
        variant,
      });
      if (!signed.ok) {
        return json(req, { ok: false, error: signed.error }, signed.status);
      }
      return json(req, signed);
    }

    if (action === "delete") {
      if (!isValidUuid(body?.sensory_memory_id)) {
        return json(req, { ok: false, error: "Valid sensory_memory_id is required" }, 400);
      }
      const targetId = body.sensory_memory_id.trim();
      const { data: deleted, error: delErr } = await admin
        .from("sensory_memories")
        .delete()
        .eq("id", targetId)
        .eq("user_id", userId)
        .select("id")
        .maybeSingle();

      if (delErr) {
        return json(req, { ok: false, error: "Could not delete sensory memory" }, 503);
      }
      if (!deleted) {
        return json(req, { ok: false, error: "Sensory memory not found" }, 404);
      }
      return json(req, { ok: true, deleted_id: deleted.id });
    }

    if (action === "record_voice_note_memory") {
      if (!isValidUuid(body?.attachment_id)) {
        return json(req, { ok: false, error: "Valid attachment_id is required" }, 400);
      }
      const agentId = typeof body?.agent_id === "string" && body.agent_id.trim()
        ? body.agent_id.trim().slice(0, 128)
        : "luca";
      const attachmentId = body.attachment_id.trim();

      const { data: attachment, error: attErr } = await admin
        .from("chat_attachments")
        .select("*")
        .eq("id", attachmentId)
        .eq("user_id", userId)
        .maybeSingle();

      if (attErr) {
        return json(req, { ok: false, error: "Could not inspect audio attachment" }, 503);
      }
      if (!attachment) {
        return json(req, { ok: false, error: "Audio attachment not found" }, 404);
      }
      if (attachment.status !== "ready") {
        return json(req, { ok: false, error: "Audio attachment is not ready yet" }, 409);
      }
      if (attachment.kind !== "audio") {
        return json(req, { ok: false, error: "Attachment is not an audio recording" }, 400);
      }

      const durationSeconds = typeof body?.duration_seconds === "number" && Number.isFinite(body.duration_seconds)
        ? Math.max(0, Math.min(3600, body.duration_seconds))
        : typeof attachment.duration_seconds === "number"
          ? Number(attachment.duration_seconds)
          : null;
      const requestedThreadId = isValidUuid(body?.thread_id) ? body.thread_id.trim() : null;
      const attachmentThreadId = typeof attachment.thread_id === "string" ? attachment.thread_id : null;
      const threadId = requestedThreadId ?? attachmentThreadId;

      // Verify ownership of any user-supplied thread_id so callers cannot attach foreign threads.
      if (requestedThreadId && requestedThreadId !== attachmentThreadId) {
        const { data: ownedThread, error: threadErr } = await admin
          .from("threads")
          .select("id")
          .eq("id", requestedThreadId)
          .eq("user_id", userId)
          .maybeSingle();
        if (threadErr) {
          return json(req, { ok: false, error: "Could not verify thread access" }, 503);
        }
        if (!ownedThread) {
          return json(req, { ok: false, error: "Not authorized to reference this thread" }, 403);
        }
      }

      const sourceMessageId = typeof attachment.message_id === "string"
        ? attachment.message_id
        : null;

      const result = await ingestSensoryMemory(admin as unknown as SensorySupabaseClient, {
        user_id: userId,
        agent_id: agentId,
        media_kind: "voice_note",
        source_kind: threadId ? "chat_attachment" : "manual",
        storage_bucket: String(attachment.bucket),
        storage_path: String(attachment.storage_path),
        mime_type: String(attachment.verified_mime_type || attachment.declared_mime_type || "audio/webm"),
        byte_size: Number(attachment.size_bytes || 0) || null,
        duration_seconds: durationSeconds,
        sha256: typeof attachment.sha256 === "string" ? attachment.sha256 : null,
        caption: typeof body?.caption === "string" ? body.caption.slice(0, 500) : null,
        source_thread_id: threadId,
        source_message_id: sourceMessageId,
        source_ref: "voice_note_recorder",
        untrusted_origin: false,
        metadata: {
          attachment_id: attachment.id,
          original_name: attachment.original_name,
        },
      });

      return json(req, result, result.ok ? 200 : 400);
    }

    return json(req, { ok: false, error: `Unknown action: ${action}` }, 400);
  } catch (err) {
    console.error("[sensory-memory-manage] unexpected error:", err);
    return json(req, { ok: false, error: "Internal server error" }, 500);
  }
});
