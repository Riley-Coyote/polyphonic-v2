/**
 * attention-daily-run — Scheduled & Steward-Triggered Daily Broadsheet Runner.
 *
 * Composes and publishes one daily edition of The Attention using owner-supplied
 * OpenRouter credentials ONLY (never Lovable / workspace AI credits).
 *
 * Authorization (strictly server-enforced):
 *   1. `Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY>` (constant-time) for
 *      server-side callers, or the managed scheduler credential checked by
 *      `authenticateCronRequest` for the daily 23:00 UTC schedule.
 *   2. Non-anonymous verified JWT of an authorized publisher/steward/admin
 *      (`isAuthorizedPublisher`), for one-click manual runs from The Desk.
 *
 * Optional POST JSON body:
 *   - `date`: YYYY-MM-DD (defaults to today in America/Chicago)
 *   - `featured_urls`: array of up to 4 public HTTPS story URLs (SSRF-guarded)
 *   - `retry_failed`: boolean (retry a failed run for the same date)
 *   - `force`: boolean (steward-only: re-compose & replace an existing edition for that date)
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { authenticateCronRequest } from "../_shared/cron-auth.ts";
import { trackCronJob } from "../_shared/cronHealth.ts";
import { isValidServiceRoleBearer } from "../_shared/secret-compare.ts";
import { resolveUserOpenRouterKeyOnly } from "../_shared/model-backend.ts";
import { isAuthorizedPublisher, isSafePublicHttpsUrl, type AttentionDbClient } from "../_shared/attention/desk.ts";
import { createOwnerKeyRingCaller, runDailyEdition, todayInChicagoIso } from "../_shared/attention/daily-runner.ts";
import type { VerifiedAttentionCaller } from "../_shared/attention/types.ts";

function parseCsvSet(raw: string | undefined, lowercase = false): Set<string> {
  if (!raw) return new Set();
  return new Set(
    raw
      .split(",")
      .map((s) => (lowercase ? s.trim().toLowerCase() : s.trim()))
      .filter(Boolean),
  );
}

/** Reply before the gateway's request limit; the press keeps writing in the background. */
const STEWARD_WAIT_MS = 110_000;

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

function keepRunning(promise: Promise<unknown>): void {
  if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(promise.catch(() => {}));
}

/**
 * Lists the owner's OpenRouter keys in the order the press tries them. A key the
 * provider refuses is skipped in favour of the next one.
 * Priority:
 *   1. `ATTENTION_OPENROUTER_API_KEY` (dedicated newsroom key)
 *   2. Triggering steward's own BYOK OpenRouter key (`caller.userId`)
 *   3. Designated steward BYOK key for scheduled cron runs:
 *      `ATTENTION_PUBLISHER_USER_IDS`, latest `attention_editions.published_by`,
 *      or admin steward in `user_roles`
 *   4. Platform `OPENROUTER_API_KEY` last
 */
async function resolveAttentionOpenRouterKeys(
  admin: SupabaseClient,
  caller: VerifiedAttentionCaller | null,
  publisherUserIds: Set<string>,
): Promise<string[]> {
  const keys: string[] = [];
  const dedicated = Deno.env.get("ATTENTION_OPENROUTER_API_KEY")?.trim();
  if (dedicated) keys.push(dedicated);

  const triedUserIds = new Set<string>();
  const tryCandidateIds = async (ids: readonly string[]): Promise<string | null> => {
    for (const rawId of ids) {
      const uid = rawId.trim();
      if (!uid || triedUserIds.has(uid)) continue;
      triedUserIds.add(uid);
      try {
        const stewardKey = await resolveUserOpenRouterKeyOnly(admin, uid);
        if (stewardKey && stewardKey.trim()) return stewardKey.trim();
      } catch {
        // Continue trying remaining designated stewards
      }
    }
    return null;
  };

  // Priority 2 & 3a: triggering steward's BYOK key, then configured publisher user IDs.
  const primaryUserIds: string[] = [];
  if (caller?.userId) primaryUserIds.push(caller.userId);
  for (const uid of publisherUserIds) primaryUserIds.push(uid);
  const primaryKey = await tryCandidateIds(primaryUserIds);
  if (primaryKey) keys.push(primaryKey);

  // Priority 3b: even if caller/publisherUserIds lacked a personal BYOK key, check
  // recent edition publishers and admin stewards BEFORE ever touching platform OPENROUTER_API_KEY.
  const fallbackStewardIds: string[] = [];
  try {
    const { data: recentPublisher } = await admin
      .from("attention_editions")
      .select("published_by")
      .not("published_by", "is", null)
      .order("edition_date", { ascending: false })
      .limit(3);
    for (const row of (recentPublisher ?? []) as Array<{ published_by?: unknown }>) {
      if (typeof row.published_by === "string" && row.published_by.trim()) {
        fallbackStewardIds.push(row.published_by.trim());
      }
    }
  } catch {
    // Non-fatal lookup
  }
  try {
    const { data: admins } = await admin
      .from("user_roles")
      .select("user_id")
      .eq("role", "admin")
      .limit(5);
    for (const row of (admins ?? []) as Array<{ user_id?: unknown }>) {
      if (typeof row.user_id === "string" && row.user_id.trim()) {
        fallbackStewardIds.push(row.user_id.trim());
      }
    }
  } catch {
    // Non-fatal lookup
  }

  const fallbackStewardKey = await tryCandidateIds(fallbackStewardIds);
  if (fallbackStewardKey) keys.push(fallbackStewardKey);

  const platformKey = Deno.env.get("OPENROUTER_API_KEY")?.trim();
  if (platformKey) keys.push(platformKey);
  return keys;
}

async function verifyJwtCaller(
  req: Request,
  supabaseUrl: string,
  anonKey: string,
): Promise<VerifiedAttentionCaller | null> {
  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: authErr } = await authClient.auth.getUser(token);
  if (authErr || !userData?.user?.id) {
    return null;
  }

  return {
    userId: userData.user.id,
    email: userData.user.email ?? null,
    emailConfirmed: Boolean(userData.user.email_confirmed_at),
    isAnonymous: Boolean(userData.user.is_anonymous),
  };
}

serve(async (req: Request) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;

  const corsHeaders = getCorsHeaders(req);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    });

  if (req.method !== "POST") {
    return json({ ok: false, error: "Method not allowed" }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    if (!supabaseUrl || !serviceKey || !anonKey) {
      return json({ ok: false, error: "Server configuration missing" }, 500);
    }

    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const authHeader = req.headers.get("Authorization") ?? "";
    // Constant-time service-role verification via shared timingSafeEqualStrings-backed helper
    // or the managed scheduler's credential. Both are trusted server callers.
    const isServiceRole =
      (await isValidServiceRoleBearer(authHeader)) || authenticateCronRequest(req) === null;
    const publisherUserIds = parseCsvSet(Deno.env.get("ATTENTION_PUBLISHER_USER_IDS"), false);

    let caller: VerifiedAttentionCaller | null = null;
    if (!isServiceRole) {
      caller = await verifyJwtCaller(req, supabaseUrl, anonKey);
      if (!caller) {
        return json({ ok: false, error: "Sign in required" }, 401);
      }
      if (caller.isAnonymous) {
        return json({ ok: false, error: "Steward authorization required" }, 403);
      }
      const authorized = await isAuthorizedPublisher(
        admin as unknown as AttentionDbClient,
        caller,
        null,
        {
          publisherUserIds,
          publisherEmails: parseCsvSet(Deno.env.get("ATTENTION_PUBLISHER_EMAILS"), true),
        },
      );
      if (!authorized) {
        return json({ ok: false, error: "Steward or admin permission required" }, 403);
      }
    }

    const contentLength = Number(req.headers.get("content-length") ?? "0");
    if (Number.isFinite(contentLength) && contentLength > 32_768) {
      return json({ ok: false, error: "Request body too large" }, 413);
    }
    const rawText = await req.text().catch(() => "");
    if (new TextEncoder().encode(rawText).byteLength > 32_768) {
      return json({ ok: false, error: "Request body too large" }, 413);
    }
    const rawBody = rawText.trim() ? (() => {
      try {
        return JSON.parse(rawText);
      } catch {
        return {};
      }
    })() : {};
    const body = (rawBody && typeof rawBody === "object" && !Array.isArray(rawBody)
      ? rawBody
      : {}) as Record<string, unknown>;

    const rawDate = typeof body.date === "string" ? body.date.trim() : "";
    const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : todayInChicagoIso();

    const rawFeatured = Array.isArray(body.featured_urls)
      ? body.featured_urls
      : typeof body.featured_url === "string" && body.featured_url.trim()
        ? [body.featured_url.trim()]
        : [];
    const featuredUrls: string[] = [];
    for (const item of rawFeatured) {
      if (typeof item !== "string" || !item.trim()) continue;
      if (!isSafePublicHttpsUrl(item.trim())) {
        return json({ ok: false, error: "Featured story links must be valid public HTTPS addresses" }, 400);
      }
      featuredUrls.push(item.trim());
    }

    // Prefer steward BYOK / ATTENTION_OPENROUTER_API_KEY BEFORE platform OPENROUTER_API_KEY.
    const apiKeys = await resolveAttentionOpenRouterKeys(admin, caller, publisherUserIds);
    if (apiKeys.length === 0) {
      return json(
        {
          ok: false,
          error: "No owner OpenRouter key is configured. Add ATTENTION_OPENROUTER_API_KEY (or save your OpenRouter key in settings) to run The Attention daily desk.",
        },
        503,
      );
    }

    const retryFailed = body.retry_failed === true || (!isServiceRole && body.retry_failed !== false);
    const force = !isServiceRole && body.force === true;

    const executeRun = () =>
      runDailyEdition({
        admin: admin as unknown as AttentionDbClient,
        apiKey: apiKeys[0],
        date,
        publishedBy: caller?.userId ?? null,
        retryFailed,
        force,
        featuredUrls,
        deps: { callModelFn: createOwnerKeyRingCaller(apiKeys) },
      });

    // Writing an edition takes minutes, longer than one request may stay open.
    if (isServiceRole) {
      keepRunning(
        trackCronJob("attention-daily-edition", executeRun).catch((err) => {
          console.error("[attention-daily-run] failed:", err instanceof Error ? err.message : String(err));
        }),
      );
      return json({ ok: true, status: "started", date }, 202);
    }

    const run = executeRun();
    keepRunning(run);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stillWriting = new Promise<{ ok: true; status: "in_progress"; date: string }>((resolve) => {
      timer = setTimeout(() => resolve({ ok: true, status: "in_progress", date }), STEWARD_WAIT_MS);
    });
    const result = await Promise.race([run, stillWriting]).finally(() => clearTimeout(timer));

    return json(result, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Daily edition run failed";
    console.error("[attention-daily-run] failed:", message);
    return json({ ok: false, error: "Daily edition run failed" }, 500);
  }
});
