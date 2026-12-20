/**
 * vault-ingest (Wave 2 — Team F, Cap #8: Notes & Knowledge Vaults)
 *
 * Authenticated via Supabase user JWT OR OpenClaw Mac companion device token
 * (`x-device-id` + `x-device-token`).
 *
 * Actions:
 * - `list_vaults`: lists user's knowledge vaults + paired Mac bridge count.
 * - `list_documents`: lists synced documents for a vault.
 * - `ingest_obsidian`: ingests Markdown files/folders (SHA-256 dedup, 25/cycle cap).
 * - `ingest_apple_notes`: ingests Apple Notes from Mac bridge or Shortcuts
 *   (explicitly skipping locked / password-protected notes).
 * - `disconnect_vault`: disconnects a vault, optionally running clean
 *   forget-on-disconnect (`forget_memories: true`).
 * - `trigger_bridge_sync`: enqueues `vault_sync` or `apple_notes_sync` on a
 *   paired Mac OpenClaw device.
 */

import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { assertUuid, ExternalVaultError, safeLabel } from "../_shared/external-vault/cipher.ts";
import { MnemosEngine } from "../_shared/mnemos/engine.ts";
import { authenticateDeviceToken } from "../_shared/openclaw/auth.ts";
import {
  enqueueOpenClawBridgeJob,
  forgetVaultMemories,
  ingestVaultDocuments,
  MAX_DOCS_PER_SYNC,
  type KnowledgeVaultRow,
  type VaultDbClient,
  type VaultDocumentInput,
  type VaultProvider,
} from "../_shared/vault-ingest.ts";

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

function sanitizeAgentId(raw: unknown): string {
  const cleaned = typeof raw === "string" ? raw.trim().slice(0, 120) : "";
  return cleaned || "luca";
}

async function resolveCaller(
  req: Request,
  supabaseUrl: string,
  anonKey: string,
): Promise<{ userId: string; authMode: "user" | "device"; deviceId?: string } | null> {
  const authHeader = req.headers.get("Authorization") ?? "";
  if (authHeader.startsWith("Bearer ")) {
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await userClient.auth.getUser();
    if (!error && data?.user && data.user.is_anonymous !== true) {
      return { userId: data.user.id, authMode: "user" };
    }
  }

  const deviceId = (req.headers.get("x-device-id") ?? "").trim();
  const deviceToken = (req.headers.get("x-device-token") ?? "").trim();
  if (deviceId && deviceToken) {
    const verified = await authenticateDeviceToken(deviceId, deviceToken);
    if (verified) {
      return {
        userId: verified.user_id,
        authMode: "device",
        deviceId: verified.device_id,
      };
    }
  }

  return null;
}

async function ensureOrLoadVault(
  admin: SupabaseClient,
  opts: {
    userId: string;
    agentId: string;
    provider: VaultProvider;
    vaultId?: string | null;
    label?: string | null;
    externalVaultId?: string | null;
  },
): Promise<KnowledgeVaultRow> {
  if (opts.vaultId) {
    const vid = assertUuid(opts.vaultId);
    const { data, error } = await admin
      .from("knowledge_vaults")
      .select("*")
      .eq("id", vid)
      .eq("user_id", opts.userId)
      .maybeSingle();
    if (error) throw new ExternalVaultError("vault_unavailable", 503, "Could not load vault");
    if (!data) throw new ExternalVaultError("vault_not_found", 404, "Knowledge vault not found");
    const row = data as KnowledgeVaultRow;
    if (row.provider !== opts.provider) {
      throw new ExternalVaultError("vault_conflict", 409, "Vault provider mismatch");
    }
    return row;
  }

  const defaultLabel =
    opts.provider === "obsidian"
      ? "Obsidian Vault"
      : opts.provider === "apple_notes"
        ? "Apple Notes"
        : "Notion Workspace";
  const label = safeLabel(opts.label, defaultLabel);

  // Reuse an active vault for the same (user, agent, provider, external_vault_id/label) when present.
  let existingQuery = admin
    .from("knowledge_vaults")
    .select("*")
    .eq("user_id", opts.userId)
    .eq("agent_id", opts.agentId)
    .eq("provider", opts.provider)
    .neq("status", "disconnected");

  if (opts.externalVaultId) {
    existingQuery = existingQuery.eq("external_vault_id", opts.externalVaultId);
  } else if (opts.label && opts.label.trim()) {
    existingQuery = existingQuery.eq("label", label);
  }

  const { data: existing } = await existingQuery
    .order("created_at", { ascending: false })
    .limit(1);

  if (Array.isArray(existing) && existing[0]) {
    return existing[0] as KnowledgeVaultRow;
  }

  const { data: created, error: createErr } = await admin
    .from("knowledge_vaults")
    .insert({
      user_id: opts.userId,
      agent_id: opts.agentId,
      provider: opts.provider,
      label,
      external_vault_id: opts.externalVaultId ?? null,
      sync_mode: "manual",
      status: "connected",
    })
    .select("*")
    .single();

  if (createErr || !created) {
    throw new ExternalVaultError("vault_unavailable", 503, "Could not create knowledge vault");
  }
  return created as KnowledgeVaultRow;
}

Deno.serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;

  try {
    if (req.method !== "POST") {
      return json(req, { error: "Method not allowed" }, 405);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return json(req, { error: "Server configuration incomplete" }, 500);
    }

    const caller = await resolveCaller(req, supabaseUrl, anonKey);
    if (!caller) {
      return json(req, { error: "Unauthorized" }, 401);
    }
    const { userId } = caller;

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const action = typeof body?.action === "string" ? body.action.trim() : "";

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const db = admin as unknown as VaultDbClient;

    if (action === "list_vaults") {
      let query = admin
        .from("knowledge_vaults")
        .select("*")
        .eq("user_id", userId)
        .order("updated_at", { ascending: false });

      if (typeof body?.agent_id === "string" && body.agent_id.trim()) {
        query = query.eq("agent_id", sanitizeAgentId(body.agent_id));
      }

      const [{ data: vaults, error: vaultsErr }, { data: devices }] = await Promise.all([
        query,
        admin
          .from("openclaw_devices")
          .select("id, name, status, last_seen_at")
          .eq("user_id", userId)
          .neq("status", "revoked")
          .order("last_seen_at", { ascending: false, nullsFirst: false }),
      ]);

      if (vaultsErr) {
        return json(req, { error: "Could not load knowledge vaults" }, 503);
      }

      return json(req, {
        ok: true,
        vaults: vaults ?? [],
        paired_mac_devices: devices ?? [],
        max_docs_per_sync: MAX_DOCS_PER_SYNC,
      });
    }

    if (action === "list_documents") {
      const rawVaultId = typeof body?.vault_id === "string" ? body.vault_id.trim() : "";
      if (!rawVaultId) return json(req, { error: "vault_id is required" }, 400);
      const vaultId = assertUuid(rawVaultId);

      const rawLimit = typeof body?.limit === "number" && Number.isFinite(body.limit) ? body.limit : 50;
      const limit = Math.max(1, Math.min(100, Math.round(rawLimit)));

      const { data: docs, error: docsErr } = await admin
        .from("vault_documents")
        .select("id, vault_id, external_doc_id, title, path_or_folder, content_sha256, excerpt, tags, wikilinks, untrusted_shared, source_updated_at, synced_at, engram_ids")
        .eq("vault_id", vaultId)
        .eq("user_id", userId)
        .is("deleted_at", null)
        .order("synced_at", { ascending: false })
        .limit(limit);

      if (docsErr) return json(req, { error: "Could not load vault documents" }, 503);
      return json(req, { ok: true, documents: docs ?? [] });
    }

    if (action === "disconnect_vault") {
      const rawVaultId = typeof body?.vault_id === "string" ? body.vault_id.trim() : "";
      if (!rawVaultId) return json(req, { error: "vault_id is required" }, 400);
      const vaultId = assertUuid(rawVaultId);

      const { data: existingVault, error: findErr } = await admin
        .from("knowledge_vaults")
        .select("id, user_id")
        .eq("id", vaultId)
        .eq("user_id", userId)
        .maybeSingle();
      if (findErr) return json(req, { error: "Could not load vault" }, 503);
      if (!existingVault) return json(req, { error: "Knowledge vault not found" }, 404);

      if (body?.forget_memories === true) {
        const result = await forgetVaultMemories(db, userId, vaultId);
        return json(req, result);
      }

      await admin
        .from("knowledge_vaults")
        .update({ status: "disconnected", updated_at: new Date().toISOString() })
        .eq("id", vaultId)
        .eq("user_id", userId);

      return json(req, {
        ok: true,
        vault_id: vaultId,
        forgotten_engrams: 0,
        cleared_documents: 0,
        status: "disconnected",
      });
    }

    if (action === "trigger_bridge_sync") {
      const provider = body?.provider === "apple_notes" ? "apple_notes" : "obsidian";
      const agentId = sanitizeAgentId(body?.agent_id);
      const deviceId = typeof body?.device_id === "string" && body.device_id.trim()
        ? assertUuid(body.device_id.trim())
        : null;
      const vaultId = typeof body?.vault_id === "string" && body.vault_id.trim()
        ? assertUuid(body.vault_id.trim())
        : null;

      const vault = await ensureOrLoadVault(admin, {
        userId,
        agentId,
        provider,
        vaultId,
        label: typeof body?.label === "string" ? body.label : null,
      });

      const jobKind = provider === "apple_notes" ? "apple_notes_sync" : "vault_sync";
      const enqueued = await enqueueOpenClawBridgeJob(db, {
        userId,
        deviceId,
        agentId,
        kind: jobKind,
        payload: {
          vault_id: vault.id,
          provider,
          vault_path: typeof body?.vault_path === "string" ? body.vault_path.slice(0, 500) : null,
          max_docs: MAX_DOCS_PER_SYNC,
          skip_locked_notes: provider === "apple_notes",
        },
      });

      if (!enqueued.ok) {
        return json(req, enqueued, enqueued.code === "no_paired_mac_device" ? 200 : 400);
      }

      await admin
        .from("knowledge_vaults")
        .update({ status: "syncing", updated_at: new Date().toISOString() })
        .eq("id", vault.id)
        .eq("user_id", userId);

      return json(req, {
        ok: true,
        vault_id: vault.id,
        job_id: enqueued.job_id,
        device_id: enqueued.device_id,
        kind: enqueued.kind,
      });
    }

    if (action === "ingest_obsidian" || action === "ingest_apple_notes") {
      const provider: VaultProvider = action === "ingest_obsidian" ? "obsidian" : "apple_notes";
      const agentId = sanitizeAgentId(body?.agent_id);
      const vaultId = typeof body?.vault_id === "string" && body.vault_id.trim()
        ? body.vault_id.trim()
        : null;

      const rawItems = action === "ingest_obsidian" ? body?.files : body?.notes;
      if (!Array.isArray(rawItems) || rawItems.length === 0) {
        return json(
          req,
          { error: action === "ingest_obsidian" ? "files array is required" : "notes array is required" },
          400,
        );
      }
      if (rawItems.length > 200) {
        return json(req, { error: "Send at most 200 files per request (25 changed docs ingested per cycle)" }, 400);
      }

      const vault = await ensureOrLoadVault(admin, {
        userId,
        agentId,
        provider,
        vaultId,
        label: typeof body?.label === "string" ? body.label : null,
        externalVaultId: typeof body?.external_vault_id === "string"
          ? body.external_vault_id.slice(0, 240)
          : null,
      });

      const docs: VaultDocumentInput[] = rawItems.map((item, idx) => {
        const rec = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
        if (provider === "obsidian") {
          const relPath = typeof rec.path === "string" ? rec.path.trim() : `note-${idx + 1}.md`;
          return {
            external_doc_id: typeof rec.external_doc_id === "string" && rec.external_doc_id.trim()
              ? rec.external_doc_id.trim()
              : relPath,
            title: typeof rec.title === "string" ? rec.title : null,
            path_or_folder: relPath,
            content: typeof rec.content === "string" ? rec.content : "",
            tags: Array.isArray(rec.tags)
              ? rec.tags.filter((t): t is string => typeof t === "string")
              : undefined,
            untrusted_shared: rec.untrusted_shared === true,
            source_updated_at: typeof rec.updated_at === "string" ? rec.updated_at : null,
          };
        }

        // Apple Notes payload
        const noteId = typeof rec.id === "string" && rec.id.trim()
          ? rec.id.trim()
          : typeof rec.external_doc_id === "string" && rec.external_doc_id.trim()
            ? rec.external_doc_id.trim()
            : `apple-note-${idx + 1}`;
        return {
          external_doc_id: noteId,
          title: typeof rec.title === "string" ? rec.title : null,
          path_or_folder: typeof rec.folder === "string" ? rec.folder : null,
          content: typeof rec.content === "string" ? rec.content : "",
          tags: Array.isArray(rec.tags)
            ? rec.tags.filter((t): t is string => typeof t === "string")
            : undefined,
          untrusted_shared: rec.is_shared === true || rec.untrusted_shared === true,
          source_updated_at: typeof rec.updated_at === "string" ? rec.updated_at : null,
          is_locked: rec.is_locked === true,
          is_password_protected: rec.is_password_protected === true,
        };
      });

      // Best-effort user OpenRouter key for optional embedding generation on engrams
      const { data: decryptedKey } = await admin.rpc("decrypt_user_api_key", { p_user_id: userId });
      const apiKey = typeof decryptedKey === "string" && decryptedKey.trim() ? decryptedKey.trim() : undefined;

      const summary = await ingestVaultDocuments(
        {
          db,
          encodeMemory: async ({ userId: uid, agentId: aid, content, tags, sourceContext }) => {
            const engine = new MnemosEngine(admin, uid, aid);
            const encoded = await engine.encode(content, {
              engram_type: "semantic",
              tags,
              source_context: sourceContext,
              api_key: apiKey,
            });
            return encoded.engram?.id ?? null;
          },
        },
        {
          userId,
          agentId: vault.agent_id,
          vault,
          documents: docs,
          nextCursor: typeof body?.sync_cursor === "string" ? body.sync_cursor.slice(0, 200) : undefined,
        },
      );

      return json(req, summary, 200);
    }

    return json(req, { error: `Unknown action: ${action}` }, 400);
  } catch (err) {
    if (err instanceof ExternalVaultError) {
      return json(req, { error: err.message, code: err.code }, err.status);
    }
    console.error("[vault-ingest] unexpected error:", err);
    return json(req, { error: "Internal server error" }, 500);
  }
});
