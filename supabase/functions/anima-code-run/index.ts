// Disposable cloud code execution sandbox powered by E2B Code Interpreter.
//
// Accepts either a service-role call (with `user_id` in the JSON body, used by
// chat-multi / openrouter-agent / anima-tool-execute) or an authenticated user
// bearer token. Requires the user to have their own OpenRouter key configured
// (BYOK) so un-keyed accounts cannot incur E2B runtime costs.
//
// Each invocation provisions a fresh isolated cloud sandbox, optionally stages
// up to 5 files from the user's `workspace-files` bucket, executes bounded
// Python / JavaScript / TypeScript / Bash code, auto-uploads chart PNGs to
// `generated-images`, persists requested output files back to `workspace-files`,
// and unconditionally destroys the sandbox inside `finally`.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { Sandbox } from "npm:@e2b/code-interpreter@2.9.1";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { logActivity } from "../_shared/activity-log.ts";
import { assertSafeSvg } from "../_shared/attachments.ts";
import { checkAndIncrement } from "../_shared/dailyQuota.ts";
import { QuotaExceededError } from "../_shared/errors.ts";
import { isValidServiceRoleBearer } from "../_shared/secret-compare.ts";

const WORKSPACE_BUCKET = "workspace-files";
const IMAGES_BUCKET = "generated-images";
const WORKSPACE_DIR = "/home/user/workspace";
const MAX_CODE_CHARS = 24_000;
const MAX_STDOUT_CHARS = 12_000;
const MAX_STDERR_CHARS = 6_000;
const MAX_TEXT_CHARS = 6_000;
const MAX_INPUT_FILES = 5;
const MAX_OUTPUT_FILES = 5;
const MAX_CHARTS = 4;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const SIGNED_URL_TTL_SECONDS = 60 * 60 * 24 * 7;
const ALLOWED_LANGUAGES = new Set(["python", "javascript", "typescript", "bash"]);

interface SavedAttachment {
  type: "image";
  url: string;
  meta: {
    kind: "run_code";
    storage_path: string;
    label?: string;
  };
}

interface SavedWorkspaceFile {
  path: string;
  storage_path: string;
  bucket: string;
  bytes: number;
  content_type: string;
  url?: string;
}

serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;
  const corsHeaders = getCorsHeaders(req);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const authHeader = req.headers.get("Authorization") || "";
    const body = await req.json().catch(() => ({}));

    const userId = await resolveUserId(supabaseUrl, anonKey, serviceKey, authHeader, body.user_id);
    if (!userId) return json({ error: "Unauthorized" }, 401, corsHeaders);

    const e2bApiKey = (Deno.env.get("E2B_API_KEY") || "").trim();
    if (!e2bApiKey) {
      return json(
        {
          ok: false,
          configured: false,
          error: "Cloud code sandbox is not enabled yet (E2B_API_KEY is not configured).",
        },
        200,
        corsHeaders,
      );
    }

    const supabase = createClient(supabaseUrl, serviceKey);
    const { data: decryptedKey } = await supabase.rpc("decrypt_user_api_key", { p_user_id: userId });
    const hasUserKey = typeof decryptedKey === "string" && decryptedKey.trim().length > 0;
    if (!hasUserKey) {
      return json(
        {
          ok: false,
          error: "An OpenRouter API key is required before running cloud sandbox code.",
        },
        200,
        corsHeaders,
      );
    }

    try {
      await checkAndIncrement(userId, "code-sandbox", 30, { failClosed: true });
    } catch (quotaErr) {
      if (quotaErr instanceof QuotaExceededError) {
        return json({ ok: false, error: "Daily cloud sandbox execution limit reached." }, 429, corsHeaders);
      }
      return json({ ok: false, error: "Usage quota check temporarily unavailable." }, 503, corsHeaders);
    }

    const code = typeof body.code === "string" ? body.code : "";
    if (!code.trim()) {
      return json({ error: "code is required" }, 400, corsHeaders);
    }
    if (code.length > MAX_CODE_CHARS) {
      return json({ error: `code exceeds ${MAX_CODE_CHARS} character limit` }, 400, corsHeaders);
    }

    const rawLanguage = typeof body.language === "string" ? body.language.trim().toLowerCase() : "python";
    const language = ALLOWED_LANGUAGES.has(rawLanguage) ? rawLanguage : null;
    if (!language) {
      return json({ error: "language must be python, javascript, typescript, or bash" }, 400, corsHeaders);
    }

    const timeoutSeconds = clampInteger(body.timeout_seconds, 5, 45, 25);
    const inputPaths = normalizePathList(body.workspace_input_paths, MAX_INPUT_FILES);
    const outputPaths = normalizePathList(body.save_output_paths, MAX_OUTPUT_FILES);

    const startedAt = Date.now();
    const sandbox = await Sandbox.create({
      apiKey: e2bApiKey,
      timeoutMs: (timeoutSeconds + 15) * 1000,
    });

    const stagedInputs: string[] = [];
    const inputErrors: Array<{ path: string; error: string }> = [];
    const savedFiles: SavedWorkspaceFile[] = [];
    const outputErrors: Array<{ path: string; error: string }> = [];
    const attachments: SavedAttachment[] = [];

    try {
      // Load requested user workspace files into /home/user/workspace/
      if (inputPaths.length > 0) {
        await sandbox.files.makeDir(WORKSPACE_DIR).catch(() => {});
        const workspaceStorage = supabase.storage.from(WORKSPACE_BUCKET);
        for (const relPath of inputPaths) {
          const storageKey = workspaceObjectPath(userId, relPath);
          const { data: blob, error: dlErr } = await workspaceStorage.download(storageKey);
          if (dlErr || !blob) {
            inputErrors.push({ path: relPath, error: dlErr?.message || "Not found" });
            continue;
          }
          if (blob.size > MAX_FILE_BYTES) {
            inputErrors.push({ path: relPath, error: "File exceeds 5MB sandbox staging limit" });
            continue;
          }
          const sandboxPath = `${WORKSPACE_DIR}/${relPath}`;
          const parentDir = sandboxPath.slice(0, sandboxPath.lastIndexOf("/"));
          if (parentDir && parentDir !== WORKSPACE_DIR) {
            await sandbox.files.makeDir(parentDir).catch(() => {});
          }
          const buffer = await blob.arrayBuffer();
          await sandbox.files.write(sandboxPath, buffer);
          stagedInputs.push(sandboxPath);
        }
      }

      const execution = await sandbox.runCode(code, {
        language,
        timeoutMs: timeoutSeconds * 1000,
      });

      // Auto-capture rendered PNG charts returned by the interpreter (e.g. matplotlib)
      const results = Array.isArray(execution.results) ? execution.results : [];
      for (const res of results) {
        if (attachments.length >= MAX_CHARTS) break;
        const pngBase64 = typeof res?.png === "string" ? res.png : "";
        if (!pngBase64) continue;
        const bytes = base64ToBytes(pngBase64);
        if (!bytes || bytes.byteLength === 0 || bytes.byteLength > MAX_FILE_BYTES) continue;
        const fileName = `${userId}/code-run/${crypto.randomUUID()}.png`;
        const { error: uploadErr } = await supabase.storage
          .from(IMAGES_BUCKET)
          .upload(fileName, bytes, { contentType: "image/png", upsert: false });
        if (uploadErr) {
          console.warn("[anima-code-run] chart upload failed:", uploadErr.message);
          continue;
        }
        const { data: signed } = await supabase.storage
          .from(IMAGES_BUCKET)
          .createSignedUrl(fileName, SIGNED_URL_TTL_SECONDS);
        if (signed?.signedUrl) {
          attachments.push({
            type: "image",
            url: signed.signedUrl,
            meta: {
              kind: "run_code",
              storage_path: fileName,
              label: typeof res?.text === "string" ? res.text.slice(0, 120) : undefined,
            },
          });
        }
      }

      // Persist requested output files created inside the sandbox
      for (const relPath of outputPaths) {
        const bytes = await readSandboxFileBytes(sandbox, relPath);
        if (!bytes) {
          outputErrors.push({ path: relPath, error: "Output file not found in sandbox" });
          continue;
        }
        if (bytes.byteLength > MAX_FILE_BYTES) {
          outputErrors.push({ path: relPath, error: "Output file exceeds 5MB limit" });
          continue;
        }
        const rawContentType = inferContentType(relPath);
        let contentType = rawContentType;
        // Neutralize active browser-executed formats (.html/.htm and unsafe .svg)
        // before uploading to signed storage URLs.
        if (rawContentType === "image/svg+xml") {
          try {
            assertSafeSvg(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
          } catch {
            contentType = "application/octet-stream";
          }
        } else if (rawContentType.startsWith("text/html")) {
          contentType = "application/octet-stream";
        }
        const isRasterImage = contentType === "image/png" || contentType === "image/jpeg" || contentType === "image/webp";
        if (isRasterImage && attachments.length < MAX_CHARTS) {
          const ext = relPath.split(".").pop()?.toLowerCase() || "png";
          const imagePath = `${userId}/code-run/${crypto.randomUUID()}.${ext}`;
          const { error: uploadErr } = await supabase.storage
            .from(IMAGES_BUCKET)
            .upload(imagePath, bytes, { contentType, upsert: false });
          if (uploadErr) {
            outputErrors.push({ path: relPath, error: uploadErr.message });
            continue;
          }
          const { data: signed } = await supabase.storage
            .from(IMAGES_BUCKET)
            .createSignedUrl(imagePath, SIGNED_URL_TTL_SECONDS);
          if (signed?.signedUrl) {
            attachments.push({
              type: "image",
              url: signed.signedUrl,
              meta: { kind: "run_code", storage_path: imagePath, label: relPath },
            });
          }
          savedFiles.push({
            path: relPath,
            storage_path: imagePath,
            bucket: IMAGES_BUCKET,
            bytes: bytes.byteLength,
            content_type: contentType,
            url: signed?.signedUrl,
          });
          continue;
        }

        const storageKey = workspaceObjectPath(userId, relPath);
        const { error: uploadErr } = await supabase.storage
          .from(WORKSPACE_BUCKET)
          .upload(storageKey, bytes, { contentType, upsert: true });
        if (uploadErr) {
          outputErrors.push({ path: relPath, error: uploadErr.message });
          continue;
        }
        const { data: signed } = await supabase.storage
          .from(WORKSPACE_BUCKET)
          .createSignedUrl(storageKey, SIGNED_URL_TTL_SECONDS);
        savedFiles.push({
          path: relPath,
          storage_path: storageKey,
          bucket: WORKSPACE_BUCKET,
          bytes: bytes.byteLength,
          content_type: contentType,
          url: signed?.signedUrl,
        });
      }

      const stdout = truncate((execution.logs?.stdout || []).join(""), MAX_STDOUT_CHARS);
      const stderr = truncate((execution.logs?.stderr || []).join(""), MAX_STDERR_CHARS);
      const text = typeof execution.text === "string" ? truncate(execution.text, MAX_TEXT_CHARS) : null;
      const runtimeError = execution.error
        ? {
            name: String(execution.error.name || "Error").slice(0, 120),
            value: String(execution.error.value || "").slice(0, 1_000),
            traceback: truncate(String(execution.error.traceback || ""), 3_000),
          }
        : null;
      const durationMs = Date.now() - startedAt;

      await logActivity(supabase, userId, {
        agentId: typeof body.agent_id === "string" ? body.agent_id : "luca",
        type: "code_run",
        title: `Ran ${language} in cloud workspace`,
        summary: runtimeError
          ? `${runtimeError.name}: ${runtimeError.value}`.slice(0, 180)
          : (text || stdout || `Completed in ${durationMs}ms`).slice(0, 180),
        content: {
          language,
          duration_ms: durationMs,
          chart_count: attachments.length,
          saved_file_count: savedFiles.length,
          had_error: Boolean(runtimeError),
        },
        source: "agent_runtime",
        severity: "info",
        surfaceToUser: false,
      });

      return json(
        {
          ok: !runtimeError,
          language,
          duration_ms: durationMs,
          text,
          stdout,
          stderr,
          error: runtimeError,
          staged_inputs: stagedInputs,
          ...(inputErrors.length > 0 ? { input_errors: inputErrors } : {}),
          saved_files: savedFiles,
          ...(outputErrors.length > 0 ? { output_errors: outputErrors } : {}),
          attachments,
          ...(attachments.length > 0 ? { image_url: attachments[0].url, storage_path: attachments[0].meta.storage_path } : {}),
        },
        200,
        corsHeaders,
      );
    } finally {
      await sandbox.kill().catch(() => {});
    }
  } catch (err) {
    console.error("[anima-code-run] fatal:", err);
    return json({ ok: false, error: "Cloud code execution failed" }, 500, corsHeaders);
  }
});

async function resolveUserId(
  supabaseUrl: string,
  anonKey: string,
  _serviceKey: string,
  authHeader: string,
  bodyUserId?: unknown,
): Promise<string | null> {
  if (await isValidServiceRoleBearer(authHeader)) {
    return typeof bodyUserId === "string" && bodyUserId.trim() ? bodyUserId.trim() : null;
  }
  if (!authHeader.startsWith("Bearer ")) return null;
  const supabaseAuth = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: { user } } = await supabaseAuth.auth.getUser();
  if (!user || user.is_anonymous) return null;
  return user.id;
}

function sanitizePath(raw: string): string {
  return raw
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .split("/")
    .filter((part) => part && part !== "." && part !== "..")
    .join("/")
    .slice(0, 240);
}

function normalizePathList(value: unknown, maxItems: number): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const clean = sanitizePath(item);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

function workspaceObjectPath(userId: string, relPath: string): string {
  return ["workspaces", userId, relPath].filter(Boolean).join("/");
}

async function readSandboxFileBytes(sandbox: Sandbox, relPath: string): Promise<Uint8Array | null> {
  for (const candidate of [`${WORKSPACE_DIR}/${relPath}`, `/home/user/${relPath}`]) {
    try {
      const data = await sandbox.files.read(candidate, { format: "bytes" });
      if (data instanceof Uint8Array) return data;
    } catch {
      // Try next candidate path
    }
  }
  return null;
}

function base64ToBytes(b64: string): Uint8Array | null {
  try {
    const cleaned = b64.includes(",") ? b64.split(",").pop() || "" : b64;
    const binary = atob(cleaned);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function inferContentType(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase() || "";
  switch (ext) {
    case "png": return "image/png";
    case "jpg":
    case "jpeg": return "image/jpeg";
    case "webp": return "image/webp";
    case "svg": return "image/svg+xml";
    case "pdf": return "application/pdf";
    case "csv": return "text/csv;charset=utf-8";
    case "tsv": return "text/tab-separated-values;charset=utf-8";
    case "json": return "application/json;charset=utf-8";
    case "md": return "text/markdown;charset=utf-8";
    case "html": return "text/html;charset=utf-8";
    case "txt": return "text/plain;charset=utf-8";
    case "xlsx": return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    case "docx": return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    default: return "application/octet-stream";
  }
}

function truncate(value: string, maxChars: number): string {
  if (value.length <= maxChars) return value;
  return `${value.slice(0, maxChars)}\n…[truncated ${value.length - maxChars} chars]`;
}

function clampInteger(value: unknown, min: number, max: number, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.round(parsed)));
}

function json(body: unknown, status: number, corsHeaders: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
