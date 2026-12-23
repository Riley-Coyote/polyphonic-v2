/**
 * circle-cadence-tick (Wave 1 / Team C)
 *
 * Scheduled cron runner for Recurring Multi-Mind Circles.
 *
 * - Auth: `authorizeCronOrSelf(req, targetUserId)` (service_role cron or self).
 * - Wrapped in `trackCronJob("circle-cadence-tick", ...)`.
 * - Claims due circles via `public.claim_due_circle_cadences(p_limit)` using
 *   `FOR UPDATE SKIP LOCKED` + lease TTL.
 * - BYOK-gated on the room owner's connected OpenRouter key.
 * - Opens due scheduled sessions with the next agenda prompt (carrying forward
 *   open threads from the prior wrapped session), bounded strictly by
 *   `max_cadence_turns`, and notifies active room members via `notifyRoomMembers()`.
 */

import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { resolveOwnerInferenceBackend } from "../_shared/credit-runtime.ts";
import { authorizeCronOrSelf } from "../_shared/cronAuth.ts";
import { trackCronJob } from "../_shared/cronHealth.ts";
import { assertUuid, ExternalVaultError } from "../_shared/external-vault/cipher.ts";
import { adminClient, insertSystemMessage, notifyRoomMembers } from "../_shared/group-rooms.ts";
import {
  DEFAULT_CIRCLE_WRAP_MODEL,
  openScheduledCircleSession,
  type ScheduledCircleTickResult,
} from "../_shared/circles/engine.ts";
import type { CircleDbClient, CircleProfileRow } from "../_shared/circles/types.ts";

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
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !serviceRoleKey) {
      return json(req, { error: "Server configuration incomplete" }, 500);
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    let targetUserId: string | null = null;
    if (typeof body.user_id === "string" && body.user_id.trim()) {
      try {
        targetUserId = assertUuid(body.user_id.trim());
      } catch (err) {
        if (err instanceof ExternalVaultError) {
          return json(req, { error: "Invalid user_id UUID" }, 400);
        }
        throw err;
      }
    }

    const auth = await authorizeCronOrSelf(req, targetUserId);
    if (!auth.ok) {
      return json(req, { error: auth.error }, auth.status);
    }

    const rawLimit = typeof body.limit === "number" && Number.isFinite(body.limit) ? body.limit : 6;
    const limit = Math.max(1, Math.min(12, Math.round(rawLimit)));

    return await trackCronJob("circle-cadence-tick", async () => {
      const admin = adminClient();
      const db = admin as unknown as CircleDbClient;

      let claimed: CircleProfileRow[] = [];
      if (auth.mode === "service" && !targetUserId) {
        const { data, error } = await admin.rpc("claim_due_circle_cadences", { p_limit: limit });
        if (error) {
          throw new Error(`claim_due_circle_cadences failed: ${error.message}`);
        }
        claimed = Array.isArray(data) ? (data as CircleProfileRow[]) : [];
      } else {
        const scopedUserId = auth.userId ?? targetUserId;
        if (!scopedUserId) {
          return json(req, { ok: true, claimed: 0, results: [] });
        }
        const nowIso = new Date().toISOString();
        const { data: ownedRooms } = await admin
          .from("group_rooms")
          .select("id")
          .eq("owner_user_id", scopedUserId)
          .eq("state", "active");
        const roomIds = (ownedRooms ?? []).map((r: { id: string }) => r.id);
        if (roomIds.length > 0) {
          const { data: dueProfiles } = await admin
            .from("circle_profiles")
            .select("*")
            .in("room_id", roomIds)
            .eq("cadence_enabled", true)
            .lte("next_session_at", nowIso)
            .limit(Math.min(limit, 3));
          const leaseIso = new Date(Date.now() + 15 * 60_000).toISOString();
          for (const candidate of (dueProfiles ?? []) as CircleProfileRow[]) {
            const { data: leased } = await admin
              .from("circle_profiles")
              .update({ lease_until: leaseIso, updated_at: nowIso })
              .eq("room_id", candidate.room_id)
              .eq("cadence_enabled", true)
              .or(`lease_until.is.null,lease_until.lte.${nowIso}`)
              .select("*")
              .maybeSingle();
            if (leased) claimed.push(leased as CircleProfileRow);
          }
        }
      }

      const results: ScheduledCircleTickResult[] = [];
      for (const profile of claimed) {
        try {
          const outcome = await openScheduledCircleSession(profile, {
            db,
            hasOwnerInferenceAccess: async (ownerUserId) => {
              const backend = await resolveOwnerInferenceBackend(admin, {
                ownerUserId,
                modelId: DEFAULT_CIRCLE_WRAP_MODEL,
                req,
                participantLabel: "This circle",
                isOwnerSelf: true,
              });
              return backend.ok ? { ok: true } : { ok: false, reason: backend.reason };
            },
            insertSystemMessage: (roomId, content, metadata) =>
              insertSystemMessage(admin, roomId, content, metadata),
            notifyRoom: (roomId, ownerUserId, entry) =>
              notifyRoomMembers(admin, roomId, ownerUserId, {
                ...entry,
                includeActor: true,
              }),
          });
          results.push(outcome);
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err);
          console.error(`[circle-cadence-tick] room ${profile.room_id} failed:`, errMsg);
          await admin
            .from("circle_profiles")
            .update({ lease_until: null, updated_at: new Date().toISOString() })
            .eq("room_id", profile.room_id);
          results.push({
            roomId: profile.room_id,
            opened: false,
            reason: errMsg,
          });
        }
      }

      return json(req, { ok: true, claimed: claimed.length, results });
    });
  } catch (err) {
    console.error("[circle-cadence-tick] fatal error:", err);
    return json(req, { error: "Internal server error" }, 500);
  }
});
