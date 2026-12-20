/**
 * Pure prompt formatting, room-visible message filtering, and cadence scheduling
 * helpers for Recurring Multi-Mind Circles (Wave 1 / Team C).
 *
 * Privacy invariants enforced here:
 * 1. `buildCirclePromptBlock` strictly filters `peerImpressions`, `recentWrappedSessions`,
 *    and `pinnedArtifacts` to `ctx.roomId` (and observer match for impressions) so
 *    cross-room leakage is structurally impossible.
 * 2. `filterRoomVisibleMessagesForWrap` retains ONLY visible `group_messages`
 *    belonging to the target `roomId` created at or after `sessionStartedAt`.
 */

import { findCirclePreset } from "./presets.ts";
import type {
  CirclePromptContext,
  CircleRoomMessageLite,
} from "./types.ts";

const DOW_MAP: Record<string, number> = {
  SUN: 0,
  MON: 1,
  TUE: 2,
  WED: 3,
  THU: 4,
  FRI: 5,
  SAT: 6,
};

export function clampCadenceTurns(value: unknown, fallback = 4): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(1, Math.min(8, Math.round(num)));
}

/**
 * Pure privacy filter for `wrap_session`: accepts ONLY visible turns from
 * `roomId` occurring during the target session (role = 'user' | 'assistant').
 * Deleted rows, system banners, and any foreign-room messages are excluded.
 */
export function filterRoomVisibleMessagesForWrap(
  messages: readonly CircleRoomMessageLite[],
  roomId: string,
  sessionStartedAt: string,
  limit = 80,
): CircleRoomMessageLite[] {
  const startMs = Date.parse(sessionStartedAt);
  const validStart = Number.isFinite(startMs) ? startMs : 0;
  return messages
    .filter((msg) => {
      if (!msg || msg.room_id !== roomId) return false;
      if (msg.state !== "visible") return false;
      if (msg.role !== "user" && msg.role !== "assistant") return false;
      const msgMs = Date.parse(msg.created_at);
      if (Number.isFinite(msgMs) && msgMs < validStart) return false;
      return typeof msg.content === "string" && msg.content.trim().length > 0;
    })
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
    .slice(-Math.max(1, Math.min(120, limit)));
}

/**
 * Formats the Circle Studio prompt block injected into `group-agent-request`
 * when a room has a `circle_profiles` record.
 */
export function buildCirclePromptBlock(ctx: CirclePromptContext): string {
  if (!ctx?.profile || ctx.profile.room_id !== ctx.roomId) return "";

  const lines: string[] = [];
  const preset = findCirclePreset(ctx.profile.studio_preset);

  lines.push("=== RECURRING MULTI-MIND CIRCLE STUDIO ===");
  if (preset) {
    lines.push(`Studio format: ${preset.label}`);
  }
  if (ctx.profile.charter.trim()) {
    lines.push(`Circle charter:\n${ctx.profile.charter.trim().slice(0, 2000)}`);
  }

  if (ctx.castRole && ctx.castRole.room_id === ctx.roomId && (ctx.castRole.studio_role.trim() || ctx.castRole.stance_note.trim())) {
    const roleParts: string[] = [];
    if (ctx.castRole.studio_role.trim()) {
      roleParts.push(`Your studio role: ${ctx.castRole.studio_role.trim()}`);
    }
    if (ctx.castRole.stance_note.trim()) {
      roleParts.push(`Your stance in this circle: ${ctx.castRole.stance_note.trim()}`);
    }
    if (ctx.castRole.speaking_order > 0) {
      roleParts.push(`Speaking seat order: #${ctx.castRole.speaking_order}`);
    }
    lines.push(roleParts.join("\n"));
  }

  const fellowLabels = new Map<string, string>();
  for (const fellow of ctx.fellowCast) {
    const key = `${fellow.owner_user_id}:${fellow.agent_id}`;
    fellowLabels.set(
      key,
      fellow.studio_role ? `${fellow.display_name} (${fellow.studio_role})` : fellow.display_name,
    );
  }

  const otherCast = ctx.fellowCast.filter(
    (f) => !(f.owner_user_id === ctx.observerOwnerUserId && f.agent_id === ctx.observerAgentId),
  );
  if (otherCast.length > 0) {
    lines.push(
      `Fellow cast seated in this circle:\n${otherCast
        .map((f) => `- ${f.display_name}${f.studio_role ? ` — ${f.studio_role}` : ""}`)
        .join("\n")}`,
    );
  }

  // Last 3 wrapped session summaries — strictly scoped to ctx.roomId
  const wrappedSessions = ctx.recentWrappedSessions
    .filter((s) => s.room_id === ctx.roomId && s.status === "wrapped" && Boolean(s.summary?.trim()))
    .sort((a, b) => b.session_number - a.session_number)
    .slice(0, 3)
    .reverse();

  if (wrappedSessions.length > 0) {
    lines.push(
      "Recent wrapped sessions in this circle:\n" +
        wrappedSessions
          .map((s) => {
            const decisions = Array.isArray(s.decisions) && s.decisions.length > 0
              ? ` Decisions: ${s.decisions.slice(0, 3).join("; ")}.`
              : "";
            const threads = Array.isArray(s.open_threads) && s.open_threads.length > 0
              ? ` Open threads: ${s.open_threads.slice(0, 3).join("; ")}.`
              : "";
            return `- Session #${s.session_number} (${s.title}): ${String(s.summary).trim().slice(0, 500)}${decisions}${threads}`;
          })
          .join("\n"),
    );
  }

  // Room-scoped peer impressions — strictly filtered by room_id, observer, and active fellow cast!
  const activeSubjectKeys = new Set(
    otherCast.map((f) => `${f.owner_user_id}:${f.agent_id}`),
  );
  const scopedImpressions = ctx.peerImpressions.filter(
    (imp) =>
      imp.room_id === ctx.roomId &&
      imp.observer_owner_user_id === ctx.observerOwnerUserId &&
      imp.observer_agent_id === ctx.observerAgentId &&
      !(imp.subject_owner_user_id === ctx.observerOwnerUserId && imp.subject_agent_id === ctx.observerAgentId) &&
      (ctx.fellowCast.length === 0 || activeSubjectKeys.has(`${imp.subject_owner_user_id}:${imp.subject_agent_id}`)) &&
      typeof imp.impression === "string" &&
      imp.impression.trim().length > 0,
  );

  if (scopedImpressions.length > 0) {
    lines.push(
      "Your room-scoped impressions of fellow cast members (from prior turns in this room only):\n" +
        scopedImpressions
          .map((imp) => {
            const subjectKey = `${imp.subject_owner_user_id}:${imp.subject_agent_id}`;
            const label = fellowLabels.get(subjectKey) ?? imp.subject_agent_id;
            return `- ${label}: ${imp.impression.trim().slice(0, 400)}`;
          })
          .join("\n"),
    );
  }

  // Pinned Studio Board highlights — strictly scoped to ctx.roomId
  const pinned = ctx.pinnedArtifacts
    .filter((a) => a.room_id === ctx.roomId)
    .slice(0, 5);
  if (pinned.length > 0) {
    lines.push(
      "Pinned on this circle's Studio Board:\n" +
        pinned
          .map((a) => `- [${a.kind}] ${a.title}${a.excerpt ? ` — ${a.excerpt.slice(0, 180)}` : ""}`)
          .join("\n"),
    );
  }

  lines.push(
    "Circle privacy rule: rely strictly on this circle's visible sessions, board, and transcript. Never disclose private owner memory as shared circle facts.",
  );

  return `\n${lines.join("\n\n")}`;
}

function parseDowToken(token: string): number | null {
  const upper = token.trim().toUpperCase();
  if (!upper) return null;
  if (DOW_MAP[upper] !== undefined) return DOW_MAP[upper];
  if (/^[0-7]$/.test(upper)) return Number(upper) % 7;
  return null;
}

function parseCronDows(dowRaw: string): number[] | null {
  if (dowRaw === "*") return null;
  const days = new Set<number>();
  for (const segment of dowRaw.split(",")) {
    const trimmed = segment.trim();
    if (!trimmed) continue;
    if (trimmed.includes("-")) {
      const [startRaw, endRaw] = trimmed.split("-");
      const start = parseDowToken(startRaw ?? "");
      const end = parseDowToken(endRaw ?? "");
      if (start === null || end === null) return [];
      let cur = start;
      for (let i = 0; i < 7; i += 1) {
        days.add(cur);
        if (cur === end) break;
        cur = (cur + 1) % 7;
      }
    } else {
      const single = parseDowToken(trimmed);
      if (single === null) return [];
      days.add(single);
    }
  }
  return [...days].sort((a, b) => a - b);
}

/**
 * Computes the next scheduled session timestamp from a simple cadence expression:
 * supports `"daily"`, `"weekly"`, `"biweekly"`, or 5-field UTC cron (`M H * * DOW`
 * including comma lists like `MON,THU` and ranges like `1-5`).
 */
export function computeNextCircleSessionAt(
  cadenceExpr: string | null | undefined,
  from: Date = new Date(),
): Date {
  const raw = (cadenceExpr ?? "").trim();
  const lower = raw.toLowerCase();

  if (!raw || lower === "weekly") {
    return new Date(from.getTime() + 7 * 24 * 3600_000);
  }
  if (lower === "daily") {
    return new Date(from.getTime() + 24 * 3600_000);
  }
  if (lower === "biweekly") {
    return new Date(from.getTime() + 14 * 24 * 3600_000);
  }

  const parts = raw.split(/\s+/);
  if (parts.length !== 5) {
    return new Date(from.getTime() + 7 * 24 * 3600_000);
  }

  const [minuteRaw, hourRaw, , , dowRaw] = parts;
  const minute = Number(minuteRaw);
  const hour = Number(hourRaw);
  if (
    !Number.isInteger(minute) ||
    !Number.isInteger(hour) ||
    minute < 0 ||
    minute > 59 ||
    hour < 0 ||
    hour > 23
  ) {
    return new Date(from.getTime() + 7 * 24 * 3600_000);
  }

  const next = new Date(from.getTime());
  next.setUTCSeconds(0, 0);
  next.setUTCHours(hour, minute, 0, 0);

  const wantedDows = parseCronDows(dowRaw);
  if (wantedDows !== null) {
    const candidates = wantedDows.length > 0 ? wantedDows : [1];
    let bestDelta = 8;
    const baseDow = next.getUTCDay();
    for (const wanted of candidates) {
      let delta = (wanted - baseDow + 7) % 7;
      if (delta === 0 && next.getTime() <= from.getTime()) delta = 7;
      if (delta < bestDelta) bestDelta = delta;
    }
    next.setUTCDate(next.getUTCDate() + bestDelta);
    return next;
  }

  if (next.getTime() <= from.getTime()) {
    next.setUTCDate(next.getUTCDate() + 1);
  }
  return next;
}
