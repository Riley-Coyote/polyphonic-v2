/**
 * attention-daily-run — Scheduled & Steward-Triggered Daily Broadsheet Runner.
 *
 * Composes and publishes one daily edition of The Attention using owner-supplied
 * OpenRouter credentials ONLY (never Lovable / workspace AI credits).
 *
 * Authorization (strictly server-enforced):
 *   1. `Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY>` (constant-time) for
 *      pg_cron (`public.invoke_edge_function('attention-daily-run', '{}'::jsonb)`).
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
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { resolveUserOpenRouterKeyOnly } from "../_shared/model-backend.ts";
import { isAuthorizedPublisher, isSafePublicHttpsUrl, type AttentionDbClient } from "../_shared/attention/desk.ts";
import { runDailyEdition, todayInChicagoIso } from "../_shared/attention/daily-runner.ts";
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

function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i += 1) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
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
    const isServiceRole = Boolean(authHeader) && timingSafeEqual(authHeader, `Bearer ${serviceKey}`);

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
          publisherUserIds: parseCsvSet(Deno.env.get("ATTENTION_PUBLISHER_USER_IDS"), false),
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

    // Strictly use owner-supplied OpenRouter credentials — NEVER workspace AI credits.
    let apiKey =
      Deno.env.get("ATTENTION_OPENROUTER_API_KEY")?.trim() ||
      Deno.env.get("OPENROUTER_API_KEY")?.trim() ||
      "";
    if (!apiKey && caller?.userId) {
      apiKey = (await resolveUserOpenRouterKeyOnly(admin, caller.userId)) ?? "";
    }
    if (!apiKey) {
      return json(
        {
          ok: false,
          error: "No owner OpenRouter key is configured. Add OPENROUTER_API_KEY (or save your OpenRouter key in settings) to run The Attention daily desk.",
        },
        503,
      );
    }

    const retryFailed = body.retry_failed === true || (!isServiceRole && body.retry_failed !== false);
    const force = !isServiceRole && body.force === true;

    const result = await runDailyEdition({
      admin: admin as unknown as AttentionDbClient,
      apiKey,
      date,
      publishedBy: caller?.userId ?? null,
      retryFailed,
      force,
      featuredUrls,
    });

    return json(result, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Daily edition run failed";
    console.error("[attention-daily-run] failed:", message);
    return json({ ok: false, error: message }, 500);
  }
});
