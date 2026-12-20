/**
 * rhythm-manage (Wave 2 — Team F, Cap #9: Daily Rhythm & Follow-Through)
 *
 * Authenticated steward API (user JWT):
 * - `get_preferences`: returns `rhythm_preferences`, connected rhythm providers,
 *   OAuth configuration readiness, and paired Mac bridge devices.
 * - `save_preferences`: validates hours, IANA timezone, and every `.ics` URL
 *   via `isSafePublicUrl()` SSRF guard before upserting `rhythm_preferences`.
 * - `list_pending_drafts`: lists user's Daily Rhythm drafts (`external_drafts`).
 * - `run_brief_now`: runs an immediate Morning/Evening Rhythm brief for the user.
 * - `sync_apple_bridge`: enqueues `apple_calendar_sync` or `apple_reminders_sync`
 *   on a paired Mac OpenClaw device.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { assertUuid, ExternalVaultError } from "../_shared/external-vault/cipher.ts";
import {
  getExternalOAuthProvider,
  isProviderOAuthConfigured,
} from "../_shared/external-vault/oauth-engine.ts";
import { validateIcsFeedUrl } from "../_shared/integrations/ics.ts";
import {
  DEFAULT_RHYTHM_MODEL,
  getLocalHourInTimezone,
  isValidIanaTimezone,
  runRhythmBriefForUser,
  type RhythmBriefDeps,
  type RhythmPreferencesRow,
} from "../_shared/integrations/rhythm-brief.ts";
import { dispatchProactiveEngagement } from "../_shared/proactive-engagement.ts";
import { enqueueOpenClawBridgeJob, type VaultDbClient } from "../_shared/vault-ingest.ts";

const RHYTHM_OAUTH_PROVIDERS = [
  "google_calendar",
  "gmail",
  "microsoft_graph",
  "linear",
  "todoist",
] as const;

const RHYTHM_DRAFT_PROVIDERS = [
  "google_calendar",
  "gmail",
  "microsoft_outlook",
  "microsoft_calendar",
  "linear",
  "todoist",
  "apple_calendar",
  "apple_reminders",
] as const;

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

function defaultPreferences(userId: string, agentId: string): RhythmPreferencesRow {
  return {
    user_id: userId,
    agent_id: agentId,
    morning_enabled: false,
    morning_hour: 8,
    evening_enabled: false,
    evening_hour: 18,
    timezone: "UTC",
    ics_feed_urls: [],
    include_calendar: true,
    include_mail: true,
    include_tasks: true,
  };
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
    const agentId = sanitizeAgentId(body?.agent_id);

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    if (action === "get_preferences") {
      const [{ data: prefRow }, { data: connections }, { data: devices }] = await Promise.all([
        admin
          .from("rhythm_preferences")
          .select("*")
          .eq("user_id", userId)
          .eq("agent_id", agentId)
          .maybeSingle(),
        admin
          .from("external_connections")
          .select(
            "id,provider,label,account_handle,workspace_id,status,granted_scopes,expires_at,last_synced_at,last_error,updated_at",
          )
          .eq("user_id", userId)
          .in("provider", [...RHYTHM_OAUTH_PROVIDERS])
          .neq("status", "disabled")
          .order("created_at", { ascending: true }),
        admin
          .from("openclaw_devices")
          .select("id, name, status, last_seen_at")
          .eq("user_id", userId)
          .neq("status", "revoked")
          .order("last_seen_at", { ascending: false, nullsFirst: false }),
      ]);

      const oauthConfigured = Object.fromEntries(
        RHYTHM_OAUTH_PROVIDERS.map((id) => {
          const cfg = getExternalOAuthProvider(id);
          return [id, cfg ? isProviderOAuthConfigured(cfg) : false];
        }),
      );

      return json(req, {
        ok: true,
        preferences: (prefRow as RhythmPreferencesRow | null) ?? defaultPreferences(userId, agentId),
        connections: connections ?? [],
        oauth_configured: oauthConfigured,
        paired_mac_devices: devices ?? [],
      });
    }

    if (action === "save_preferences") {
      const morningEnabled = Boolean(body?.morning_enabled);
      const eveningEnabled = Boolean(body?.evening_enabled);
      const rawMorningHour = typeof body?.morning_hour === "number" ? body.morning_hour : 8;
      const rawEveningHour = typeof body?.evening_hour === "number" ? body.evening_hour : 18;

      if (!Number.isInteger(rawMorningHour) || rawMorningHour < 0 || rawMorningHour > 23) {
        return json(req, { error: "morning_hour must be an integer between 0 and 23." }, 400);
      }
      if (!Number.isInteger(rawEveningHour) || rawEveningHour < 0 || rawEveningHour > 23) {
        return json(req, { error: "evening_hour must be an integer between 0 and 23." }, 400);
      }

      const timezone = typeof body?.timezone === "string" && body.timezone.trim()
        ? body.timezone.trim()
        : "UTC";
      if (!isValidIanaTimezone(timezone)) {
        return json(req, { error: `Invalid IANA timezone: ${timezone}` }, 400);
      }

      // Strictly validate EVERY .ics URL through isSafePublicUrl() SSRF guard!
      const rawUrls = Array.isArray(body?.ics_feed_urls) ? body.ics_feed_urls : [];
      if (rawUrls.length > 8) {
        return json(req, { error: "At most 8 .ics calendar feed URLs are allowed." }, 400);
      }
      const validatedUrls: string[] = [];
      for (const entry of rawUrls) {
        if (typeof entry !== "string" || !entry.trim()) continue;
        const check = validateIcsFeedUrl(entry);
        if (!check.ok) {
          return json(req, { error: check.error, invalid_url: entry }, 400);
        }
        if (!validatedUrls.includes(check.url)) {
          validatedUrls.push(check.url);
        }
      }

      const row = {
        user_id: userId,
        agent_id: agentId,
        morning_enabled: morningEnabled,
        morning_hour: rawMorningHour,
        evening_enabled: eveningEnabled,
        evening_hour: rawEveningHour,
        timezone,
        ics_feed_urls: validatedUrls,
        include_calendar: body?.include_calendar !== false,
        include_mail: body?.include_mail !== false,
        include_tasks: body?.include_tasks !== false,
        updated_at: new Date().toISOString(),
      };

      const { data: saved, error: saveErr } = await admin
        .from("rhythm_preferences")
        .upsert(row, { onConflict: "user_id,agent_id" })
        .select("*")
        .single();

      if (saveErr || !saved) {
        return json(req, { error: "Could not save rhythm preferences" }, 503);
      }

      return json(req, { ok: true, preferences: saved });
    }

    if (action === "list_pending_drafts") {
      const rawLimit = typeof body?.limit === "number" && Number.isFinite(body.limit) ? body.limit : 30;
      const limit = Math.max(1, Math.min(80, Math.round(rawLimit)));

      let query = admin
        .from("external_drafts")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false });

      if (body?.include_all_providers !== true) {
        query = query.in("provider", [...RHYTHM_DRAFT_PROVIDERS]);
      }
      const requestedStatus = typeof body?.status === "string" ? body.status.trim().toLowerCase() : "pending";
      if (requestedStatus && requestedStatus !== "all") {
        query = query.eq("status", requestedStatus);
      }
      if (body?.filter_agent === true) {
        query = query.eq("agent_id", agentId);
      }

      const { data, error } = await query.limit(limit);
      if (error) return json(req, { error: "Could not load drafts" }, 503);
      return json(req, { ok: true, drafts: data ?? [] });
    }

    if (action === "run_brief_now") {
      const { data: prefRow } = await admin
        .from("rhythm_preferences")
        .select("*")
        .eq("user_id", userId)
        .eq("agent_id", agentId)
        .maybeSingle();

      const preferences = (prefRow as RhythmPreferencesRow | null) ?? defaultPreferences(userId, agentId);
      const now = new Date();
      const localHour = getLocalHourInTimezone(now, preferences.timezone || "UTC");
      const period: "morning" | "evening" =
        body?.period === "morning" || body?.period === "evening"
          ? body.period
          : localHour < 14
            ? "morning"
            : "evening";

      const deps: RhythmBriefDeps = {
        db: admin as unknown as RhythmBriefDeps["db"],
        resolveApiKey: async (uid: string) => {
          const { data, error } = await admin.rpc("decrypt_user_api_key", { p_user_id: uid });
          if (error || typeof data !== "string") return null;
          return data.trim() || null;
        },
        resolveAgentMeta: async (uid: string, aid: string) => {
          const { data } = await admin
            .from("agent_configs")
            .select("name, model")
            .eq("user_id", uid)
            .eq("id", aid)
            .maybeSingle();
          const row = data as { name?: string | null; model?: string | null } | null;
          return {
            name: (row?.name && row.name.trim()) || (aid === "luca" ? "Luca" : aid),
            model: (row?.model && row.model.trim()) || DEFAULT_RHYTHM_MODEL,
          };
        },
        dispatchNotification: async (payload) =>
          await dispatchProactiveEngagement(admin, supabaseUrl, serviceRoleKey, payload),
        now,
      };

      const outcome = await runRhythmBriefForUser(deps, {
        userId,
        agentId,
        period,
        preferences,
        // User explicitly clicked "Run brief now" — bypass background quiet-hours/hourly caps.
        bypassPacing: true,
      });

      return json(req, outcome, 200);
    }

    if (action === "sync_apple_bridge") {
      const kind = body?.kind === "apple_reminders_sync"
        ? "apple_reminders_sync"
        : body?.kind === "apple_calendar_sync"
          ? "apple_calendar_sync"
          : null;
      if (!kind) {
        return json(
          req,
          { error: "kind must be 'apple_calendar_sync' or 'apple_reminders_sync'." },
          400,
        );
      }

      const deviceId = typeof body?.device_id === "string" && body.device_id.trim()
        ? assertUuid(body.device_id.trim())
        : null;
      const rawDays = typeof body?.window_days === "number" && Number.isFinite(body.window_days)
        ? body.window_days
        : 7;
      const windowDays = Math.max(1, Math.min(30, Math.round(rawDays)));

      const enqueued = await enqueueOpenClawBridgeJob(admin as unknown as VaultDbClient, {
        userId,
        deviceId,
        agentId,
        kind,
        payload: {
          operation: "sync_read",
          window_days: windowDays,
        },
      });

      return json(req, enqueued, enqueued.ok || enqueued.code === "no_paired_mac_device" ? 200 : 400);
    }

    return json(req, { error: `Unknown action: ${action}` }, 400);
  } catch (err) {
    if (err instanceof ExternalVaultError) {
      return json(req, { error: err.message, code: err.code }, err.status);
    }
    console.error("[rhythm-manage] unexpected error:", err);
    return json(req, { error: "Internal server error" }, 500);
  }
});
