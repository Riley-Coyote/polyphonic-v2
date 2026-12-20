/**
 * vault-sync-notion (Wave 2 — Team F, Cap #8: Notion Knowledge Vault Sync)
 *
 * - Auth: `authorizeCronOrSelf(req, targetUserId)` (service_role cron or authenticated self).
 * - Wrapped in `trackCronJob("vault-sync-notion", ...)`.
 * - Uses Wave 0 `ExternalVaultStore` + `refreshExternalOAuthToken` (`provider: 'notion'`).
 * - Incremental `last_edited_time` sync strictly capped at `MAX_DOCS_PER_SYNC = 25`
 *   changed pages per cycle, parses Notion blocks into Markdown, marks shared
 *   pages `untrusted_shared = true`, and ingests via `_shared/vault-ingest.ts`
 *   (honoring Mac Memory Mode & SHA-256 deduplication).
 */

import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { authorizeCronOrSelf } from "../_shared/cronAuth.ts";
import { trackCronJob } from "../_shared/cronHealth.ts";
import {
  assertUuid,
  ExternalVaultCipher,
  ExternalVaultError,
  resolveVaultKeyFromEnv,
} from "../_shared/external-vault/cipher.ts";
import {
  refreshExternalOAuthToken,
  type StoredOAuthTokenSecret,
} from "../_shared/external-vault/oauth-engine.ts";
import {
  ExternalVaultStore,
  type ExternalVaultDatabase,
  type StoredExternalConnection,
} from "../_shared/external-vault/store.ts";
import { MnemosEngine } from "../_shared/mnemos/engine.ts";
import {
  ingestVaultDocuments,
  MAX_DOCS_PER_SYNC,
  notionBlocksToMarkdown,
  type KnowledgeVaultRow,
  type VaultDbClient,
  type VaultDocumentInput,
} from "../_shared/vault-ingest.ts";

const NOTION_API_BASE = "https://api.notion.com/v1";
const NOTION_VERSION = "2022-06-28";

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

function extractNotionPageTitle(page: Record<string, unknown>): string {
  const props = page.properties;
  if (props && typeof props === "object") {
    for (const prop of Object.values(props as Record<string, unknown>)) {
      if (!prop || typeof prop !== "object") continue;
      const p = prop as { type?: string; title?: Array<{ plain_text?: string }> };
      if (p.type === "title" && Array.isArray(p.title)) {
        const joined = p.title.map((t) => t.plain_text ?? "").join("").trim();
        if (joined) return joined.slice(0, 300);
      }
    }
  }
  return "Untitled Notion page";
}

function isSharedNotionPage(page: Record<string, unknown>, scopeConfig: Record<string, unknown>): boolean {
  if (scopeConfig.mark_all_shared === true) return true;
  const parent = page.parent as { type?: string } | undefined;
  const createdBy = (page.created_by as { id?: string } | undefined)?.id ?? null;
  const lastEditedBy = (page.last_edited_by as { id?: string } | undefined)?.id ?? null;
  if (createdBy && lastEditedBy && createdBy !== lastEditedBy) return true;
  if (parent?.type === "workspace") return true;
  return false;
}

async function fetchNotionWithRefresh(opts: {
  store: ExternalVaultStore;
  record: StoredExternalConnection;
  path: string;
  method?: "GET" | "POST";
  body?: unknown;
}): Promise<{ response: Response; record: StoredExternalConnection }> {
  const doCall = async (rec: StoredExternalConnection): Promise<Response> => {
    const secret = await opts.store.credential<StoredOAuthTokenSecret>(rec);
    return await fetch(`${NOTION_API_BASE}${opts.path}`, {
      method: opts.method ?? "GET",
      headers: {
        Authorization: `Bearer ${secret.access_token}`,
        "Notion-Version": NOTION_VERSION,
        "Content-Type": "application/json",
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
  };

  let current = opts.record;
  let resp = await doCall(current);
  if (resp.status === 401) {
    try {
      current = await refreshExternalOAuthToken({ store: opts.store, record: current });
      resp = await doCall(current);
    } catch {
      // Return original 401 so caller marks needs_reconnect cleanly.
    }
  }
  return { response: resp, record: current };
}

async function syncSingleNotionVault(opts: {
  admin: SupabaseClient;
  store: ExternalVaultStore;
  userId: string;
  agentId: string;
  vault: KnowledgeVaultRow;
}): Promise<Record<string, unknown>> {
  const record = opts.vault.connection_id
    ? await opts.store.read(opts.userId, opts.vault.connection_id)
    : await opts.store.findActiveByProvider(opts.userId, "notion");

  if (!record || record.connection.status !== "connected") {
    return {
      ok: false,
      code: "not_connected",
      vault_id: opts.vault.id,
      error: "Notion is not connected. Connect Notion in Knowledge Vaults or Connected Apps.",
    };
  }

  let activeRecord = record;
  const cursor = opts.vault.last_sync_cursor;

  // Paginate `/search` (bounded to 4 pages / 100 entries) so large bursts of
  // edited pages aren't skipped by jumping `last_sync_cursor` straight to the
  // newest page. Use `>=` on cursor because Notion timestamps have minute
  // resolution and `ingestVaultDocuments` deduplicates unchanged pages by SHA-256.
  const candidatePages: Array<Record<string, unknown>> = [];
  let searchStartCursor: string | undefined;
  let reachedOlderThanCursor = false;

  for (let pageIdx = 0; pageIdx < 4; pageIdx += 1) {
    const searchCall = await fetchNotionWithRefresh({
      store: opts.store,
      record: activeRecord,
      path: "/search",
      method: "POST",
      body: {
        filter: { value: "page", property: "object" },
        sort: { direction: "descending", timestamp: "last_edited_time" },
        page_size: MAX_DOCS_PER_SYNC,
        ...(searchStartCursor ? { start_cursor: searchStartCursor } : {}),
      },
    });
    activeRecord = searchCall.record;

    if (searchCall.response.status === 401) {
      await opts.admin
        .from("knowledge_vaults")
        .update({ status: "needs_reconnect", updated_at: new Date().toISOString() })
        .eq("id", opts.vault.id)
        .eq("user_id", opts.userId);
      return {
        ok: false,
        code: "needs_reconnect",
        vault_id: opts.vault.id,
        error: "Notion token expired; please reconnect Notion.",
      };
    }

    if (!searchCall.response.ok) {
      return {
        ok: false,
        code: "notion_api_error",
        vault_id: opts.vault.id,
        error: `Notion search returned HTTP ${searchCall.response.status}`,
      };
    }

    const searchData = (await searchCall.response.json().catch(() => null)) as {
      results?: Array<Record<string, unknown>>;
      has_more?: boolean;
      next_cursor?: string | null;
    } | null;
    const batch = Array.isArray(searchData?.results) ? searchData.results : [];
    for (const p of batch) {
      if (p.archived === true || p.in_trash === true) continue;
      const edited = typeof p.last_edited_time === "string" ? p.last_edited_time : "";
      if (cursor && edited && edited < cursor) {
        reachedOlderThanCursor = true;
        break;
      }
      candidatePages.push(p);
    }

    if (reachedOlderThanCursor || !searchData?.has_more || !searchData.next_cursor) {
      break;
    }
    searchStartCursor = searchData.next_cursor;
  }

  // Process oldest changed pages first (ascending last_edited_time) up to
  // MAX_DOCS_PER_SYNC so advancing `last_sync_cursor` never skips unsynced pages.
  const changedPages = [...candidatePages].reverse().slice(0, MAX_DOCS_PER_SYNC);

  let newestCursor: string | null = cursor;
  let blockFetchFailed = false;
  const docs: VaultDocumentInput[] = [];

  for (const page of changedPages) {
    const pageId = typeof page.id === "string" ? page.id : "";
    if (!pageId) continue;

    const editedTime = typeof page.last_edited_time === "string" ? page.last_edited_time : null;

    const blocksCall = await fetchNotionWithRefresh({
      store: opts.store,
      record: activeRecord,
      path: `/blocks/${encodeURIComponent(pageId)}/children?page_size=100`,
      method: "GET",
    });
    activeRecord = blocksCall.record;

    if (blocksCall.response.status === 401) {
      await opts.admin
        .from("knowledge_vaults")
        .update({ status: "needs_reconnect", updated_at: new Date().toISOString() })
        .eq("id", opts.vault.id)
        .eq("user_id", opts.userId);
      return {
        ok: false,
        code: "needs_reconnect",
        vault_id: opts.vault.id,
        error: "Notion token expired during page sync; please reconnect Notion.",
      };
    }

    if (!blocksCall.response.ok) {
      // Never overwrite an existing synced page with an empty stub on transient
      // Notion errors, and stop advancing cursor past the failed page.
      blockFetchFailed = true;
      continue;
    }

    const blocksJson = (await blocksCall.response.json().catch(() => null)) as {
      results?: Array<Record<string, unknown>>;
    } | null;
    const topBlocks = Array.isArray(blocksJson?.results) ? blocksJson.results : [];

    // Fetch 1 level of child blocks for toggles/callouts/columns (bounded to 8 per page)
    const expandedBlocks: unknown[] = [];
    let childFetches = 0;
    for (const blk of topBlocks) {
      expandedBlocks.push(blk);
      if (blk.has_children === true && typeof blk.id === "string" && childFetches < 8) {
        childFetches += 1;
        const childCall = await fetchNotionWithRefresh({
          store: opts.store,
          record: activeRecord,
          path: `/blocks/${encodeURIComponent(blk.id)}/children?page_size=50`,
          method: "GET",
        });
        activeRecord = childCall.record;
        if (childCall.response.ok) {
          const childJson = (await childCall.response.json().catch(() => null)) as {
            results?: unknown[];
          } | null;
          if (Array.isArray(childJson?.results)) {
            expandedBlocks.push(...childJson.results);
          }
        }
      }
    }

    const markdownBody = notionBlocksToMarkdown(expandedBlocks);
    if (!blockFetchFailed && editedTime && (!newestCursor || editedTime > newestCursor)) {
      newestCursor = editedTime;
    }

    const title = extractNotionPageTitle(page);
    const parentType = (page.parent as { type?: string } | undefined)?.type ?? "workspace";

    docs.push({
      external_doc_id: pageId,
      title,
      path_or_folder: `${parentType}/${title}`,
      content: markdownBody || title,
      tags: ["notion"],
      untrusted_shared: isSharedNotionPage(page, opts.vault.scope_config ?? {}),
      source_updated_at: editedTime,
    });
  }

  const { data: decryptedKey } = await opts.admin.rpc("decrypt_user_api_key", {
    p_user_id: opts.userId,
  });
  const apiKey = typeof decryptedKey === "string" && decryptedKey.trim() ? decryptedKey.trim() : undefined;

  const summary = await ingestVaultDocuments(
    {
      db: opts.admin as unknown as VaultDbClient,
      encodeMemory: async ({ userId: uid, agentId: aid, content, tags, sourceContext }) => {
        const engine = new MnemosEngine(opts.admin, uid, aid);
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
      userId: opts.userId,
      agentId: opts.agentId,
      vault: opts.vault,
      documents: docs,
      nextCursor: newestCursor,
    },
  );

  await opts.admin
    .from("external_connections")
    .update({ last_synced_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", activeRecord.connection.id)
    .eq("user_id", opts.userId);

  return summary as unknown as Record<string, unknown>;
}

Deno.serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;

  try {
    if (req.method !== "POST") {
      return json(req, { error: "Method not allowed" }, 405);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !serviceRoleKey) {
      return json(req, { error: "Server configuration incomplete" }, 500);
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    let targetUserId: string | null = null;
    if (typeof body.user_id === "string" && body.user_id.trim()) {
      targetUserId = assertUuid(body.user_id.trim());
    }

    const auth = await authorizeCronOrSelf(req, targetUserId);
    if (!auth.ok) {
      return json(req, { error: auth.error }, auth.status);
    }

    return await trackCronJob("vault-sync-notion", async () => {
      const admin = createClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });

      let store: ExternalVaultStore;
      try {
        const cipher = await ExternalVaultCipher.create(resolveVaultKeyFromEnv());
        store = new ExternalVaultStore(admin as unknown as ExternalVaultDatabase, cipher);
      } catch (err) {
        if (err instanceof ExternalVaultError && err.code === "vault_configuration_required") {
          return json(req, {
            ok: false,
            code: "vault_configuration_required",
            error: "External vault encryption key is not configured on this server yet.",
          }, 200);
        }
        throw err;
      }

      // Cron batch mode: sync active calm_daily / on_change Notion vaults
      if (auth.mode === "service" && !targetUserId) {
        const { data: vaults, error: listErr } = await admin
          .from("knowledge_vaults")
          .select("*")
          .eq("provider", "notion")
          .eq("status", "connected")
          .in("sync_mode", ["calm_daily", "on_change"])
          .order("last_synced_at", { ascending: true, nullsFirst: true })
          .limit(10);

        if (listErr) throw new Error(listErr.message);

        const results: Array<Record<string, unknown>> = [];
        for (const v of (vaults ?? []) as KnowledgeVaultRow[]) {
          try {
            results.push(
              await syncSingleNotionVault({
                admin,
                store,
                userId: v.user_id,
                agentId: v.agent_id,
                vault: v,
              }),
            );
          } catch (err) {
            results.push({
              ok: false,
              vault_id: v.id,
              error: err instanceof Error ? err.message : String(err),
            });
          }
        }
        return json(req, { ok: true, synced_vaults: results.length, results });
      }

      // Single-user mode
      const userId = auth.userId ?? targetUserId;
      if (!userId) return json(req, { error: "user_id required" }, 400);
      const agentId = typeof body.agent_id === "string" && body.agent_id.trim()
        ? body.agent_id.trim().slice(0, 120)
        : "luca";

      let vault: KnowledgeVaultRow | null = null;
      if (typeof body.vault_id === "string" && body.vault_id.trim()) {
        const vid = assertUuid(body.vault_id.trim());
        const { data } = await admin
          .from("knowledge_vaults")
          .select("*")
          .eq("id", vid)
          .eq("user_id", userId)
          .eq("provider", "notion")
          .maybeSingle();
        vault = (data as KnowledgeVaultRow | null) ?? null;
      } else {
        const { data: existing } = await admin
          .from("knowledge_vaults")
          .select("*")
          .eq("user_id", userId)
          .eq("agent_id", agentId)
          .eq("provider", "notion")
          .neq("status", "disconnected")
          .order("created_at", { ascending: false })
          .limit(1);
        vault = Array.isArray(existing) && existing[0] ? (existing[0] as KnowledgeVaultRow) : null;
      }

      if (!vault) {
        const activeConn = await store.findActiveByProvider(userId, "notion");
        if (!activeConn) {
          return json(req, {
            ok: false,
            code: "not_connected",
            error: "Notion is not connected yet. Connect Notion first to sync pages.",
          }, 200);
        }
        const { data: created, error: createErr } = await admin
          .from("knowledge_vaults")
          .insert({
            user_id: userId,
            agent_id: agentId,
            connection_id: activeConn.connection.id,
            provider: "notion",
            label: activeConn.connection.account_handle || activeConn.connection.label || "Notion Workspace",
            external_vault_id: activeConn.connection.workspace_id,
            sync_mode: "calm_daily",
            status: "connected",
          })
          .select("*")
          .single();
        if (createErr || !created) {
          return json(req, { error: "Could not initialize Notion knowledge vault" }, 503);
        }
        vault = created as KnowledgeVaultRow;
      }

      const result = await syncSingleNotionVault({ admin, store, userId, agentId, vault });
      return json(req, result, 200);
    });
  } catch (err) {
    if (err instanceof ExternalVaultError) {
      return json(req, { error: err.message, code: err.code }, err.status);
    }
    console.error("[vault-sync-notion] unexpected error:", err);
    return json(req, { error: "Internal server error" }, 500);
  }
});
