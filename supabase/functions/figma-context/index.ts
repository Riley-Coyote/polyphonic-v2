/**
 * figma-context (Wave 2 — Team G)
 *
 * Authenticated steward endpoint for Figma Visual Context:
 * - Parses Figma file/frame URLs (`file_key` + optional `node-id`).
 * - Reads frame hierarchy & comments using Wave 0 OAuth2 (`file_content:read`,
 *   `file_comments:read`, `library_content:read`) or PAT from `private.external_credentials`.
 * - Wraps ALL Figma file names, layer text, and comments in `<untrusted_external source="figma">`
 *   and records a 24-hour rolling taint in `public.untrusted_session_taints`.
 * - Exports selected node PNGs via `/v1/images/:file_key`, stores privately in
 *   `chat-attachments` + `chat_attachments`, and optionally calls Wave 0's
 *   `invokeSensoryIngest({ source_kind: 'figma', media_kind: 'image' })`.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import {
  ExternalVaultCipher,
  ExternalVaultError,
  resolveVaultKeyFromEnv,
} from "../_shared/external-vault/cipher.ts";
import {
  getExternalOAuthProvider,
  isProviderOAuthConfigured,
} from "../_shared/external-vault/oauth-engine.ts";
import {
  ExternalVaultStore,
  type ExternalVaultDatabase,
} from "../_shared/external-vault/store.ts";
import {
  detectFigmaAuthMode,
  exportFigmaNodePngs,
  FIGMA_SCOPES,
  inspectFigmaFileContext,
  normalizeFigmaNodeId,
  parseFigmaUrl,
  storeFigmaPngAndRemember,
  type FigmaStorageAdmin,
} from "../_shared/integrations/figma.ts";
import { resolveFreshVaultAccessToken } from "../_shared/integrations/taste-types.ts";
import type { TaintDbClient } from "../_shared/untrusted-input.ts";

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

    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) {
      return json(req, { error: "Sign in required" }, 401);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: authErr } = await userClient.auth.getUser();
    if (authErr || !userData.user || userData.user.is_anonymous === true) {
      return json(req, { error: "Sign in required" }, 401);
    }
    const userId = userData.user.id;

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const action = typeof body?.action === "string" ? body.action.trim() : "";

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    if (action === "parse_url") {
      const parsed = parseFigmaUrl(body?.url);
      if (!parsed) {
        return json(req, { error: "Enter a valid https://www.figma.com/... design or file URL." }, 400);
      }
      return json(req, { ok: true, parsed });
    }

    if (action === "status") {
      const { data: conn } = await admin
        .from("external_connections")
        .select("id, provider, label, account_handle, status, granted_scopes, updated_at")
        .eq("user_id", userId)
        .eq("provider", "figma")
        .neq("status", "disabled")
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      const figmaProvider = getExternalOAuthProvider("figma");
      return json(req, {
        ok: true,
        connection: conn ?? null,
        oauth_configured: figmaProvider ? isProviderOAuthConfigured(figmaProvider) : false,
        required_scopes: [...FIGMA_SCOPES],
      });
    }

    // Actions below require a connected Figma credential from Wave 0 vault
    const cipher = await ExternalVaultCipher.create(resolveVaultKeyFromEnv());
    const store = new ExternalVaultStore(admin as unknown as ExternalVaultDatabase, cipher);
    const conn = await store.findActiveByProvider(userId, "figma");
    if (!conn || conn.connection.status !== "connected") {
      return json(
        req,
        { error: "Connect Figma in Settings -> Connected apps first.", code: "figma_not_connected" },
        400,
      );
    }

    const secret = await store.credential<{ access_token?: string; token?: string; token_type?: string }>(conn);
    const authMode = detectFigmaAuthMode(secret);
    const accessToken = authMode === "pat"
      ? (secret.token || secret.access_token || "").trim()
      : (await resolveFreshVaultAccessToken({ store, record: conn })).accessToken;

    const parsedUrl = typeof body?.url === "string" && body.url.trim() ? parseFigmaUrl(body.url) : null;
    const fileKey = parsedUrl?.fileKey || (typeof body?.file_key === "string" ? body.file_key.trim() : "");
    const nodeId = parsedUrl?.nodeId || (typeof body?.node_id === "string" ? normalizeFigmaNodeId(body.node_id) : null);
    const agentId = typeof body?.agent_id === "string" && body.agent_id.trim()
      ? body.agent_id.trim().slice(0, 120)
      : "luca";

    if (!fileKey) {
      return json(req, { error: "Provide a valid Figma URL or file_key." }, 400);
    }

    if (action === "inspect_file") {
      const inspection = await inspectFigmaFileContext({
        db: admin as unknown as TaintDbClient,
        userId,
        agentId,
        sessionKey: typeof body?.thread_id === "string" && body.thread_id.trim()
          ? `thread:${body.thread_id.trim()}`
          : "global",
        accessToken,
        authMode,
        fileKey,
        nodeId,
        includeComments: body?.include_comments !== false,
      });
      return json(req, { ok: true, inspection });
    }

    if (action === "export_frames") {
      const rawNodeIds = Array.isArray(body?.node_ids)
        ? body.node_ids.filter((id): id is string => typeof id === "string")
        : nodeId
          ? [nodeId]
          : [];
      const cleanIds = rawNodeIds
        .map((id) => normalizeFigmaNodeId(id))
        .filter((id): id is string => Boolean(id))
        .slice(0, 4);
      if (cleanIds.length === 0) {
        return json(req, { error: "Provide at least one valid Figma node_id (e.g. 12:34)." }, 400);
      }

      const fileName = typeof body?.file_name === "string" && body.file_name.trim()
        ? body.file_name.trim().slice(0, 180)
        : `Figma ${fileKey}`;
      const pngs = await exportFigmaNodePngs({
        accessToken,
        authMode,
        fileKey,
        nodeIds: cleanIds,
        scale: typeof body?.scale === "number" ? body.scale : 2,
      });

      const sessionKey = typeof body?.thread_id === "string" && body.thread_id.trim()
        ? `thread:${body.thread_id.trim()}`
        : "global";
      const results = [];
      for (const png of pngs) {
        const stored = await storeFigmaPngAndRemember({
          admin: admin as unknown as FigmaStorageAdmin,
          userId,
          agentId,
          sessionKey,
          fileKey,
          fileName,
          canonicalUrl: parsedUrl?.canonicalUrl ?? null,
          exported: png,
          rememberVisually: body?.remember_visually !== false,
          supabaseUrl,
          serviceRoleKey,
        });
        results.push({
          node_id: png.nodeId,
          byte_size: png.byteSize,
          sha256: png.sha256,
          attachment_id: stored.attachmentId,
          storage_bucket: stored.storageBucket,
          storage_path: stored.storagePath,
          signed_url: stored.signedUrl,
          taint_recorded: stored.taintRecorded,
          sensory_ingest: stored.sensoryIngest,
        });
      }

      return json(req, { ok: true, file_key: fileKey, exported: results });
    }

    return json(req, { error: `Unknown action: ${action}` }, 400);
  } catch (err) {
    if (err instanceof ExternalVaultError) {
      return json(req, { error: err.message, code: err.code }, err.status);
    }
    console.error("[figma-context] unexpected error:", err);
    return json(req, { error: err instanceof Error ? err.message : "Internal server error" }, 500);
  }
});
