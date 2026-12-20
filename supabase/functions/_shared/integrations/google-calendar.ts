/**
 * Google Calendar Provider Adapter (Wave 2 — Team F, Cap #9).
 *
 * - Read: `listGoogleCalendarEvents()` pulls primary calendar events using Wave 0
 *   `external_connections` + `private.external_credentials`.
 * - Write (Draft Executor ONLY): `executeCreateGoogleCalendarEvent()` is invoked
 *   exclusively by `ext-draft-action` after steward approval & `version_hash` check.
 */

import type { ExternalVaultDatabase } from "../external-vault/store.ts";
import { fetchWithProviderAuth, resolveProviderAccessToken } from "./oauth-token.ts";

const GOOGLE_CALENDAR_API = "https://www.googleapis.com/calendar/v3";

export interface NormalizedCalendarEvent {
  id: string;
  summary: string;
  start: string;
  end: string | null;
  allDay: boolean;
  location: string | null;
  description: string | null;
  organizer: string | null;
  attendees: string[];
  htmlLink: string | null;
  source: "google_calendar" | "microsoft_calendar" | "ics" | "apple_calendar";
}

export type GoogleCalendarListResult =
  | { ok: true; events: NormalizedCalendarEvent[] }
  | {
      ok: false;
      code: "not_connected" | "vault_configuration_required" | "needs_reconnect" | "api_error";
      error: string;
    };

export async function listGoogleCalendarEvents(opts: {
  db: ExternalVaultDatabase;
  userId: string;
  timeMin: string;
  timeMax: string;
  maxResults?: number;
  connectionId?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<GoogleCalendarListResult> {
  const token = await resolveProviderAccessToken({
    db: opts.db,
    userId: opts.userId,
    provider: "google_calendar",
    connectionId: opts.connectionId,
    fetchImpl: opts.fetchImpl,
  });

  if (token.status !== "ok") {
    return {
      ok: false,
      code: token.status === "error" ? "api_error" : token.status,
      error: token.message,
    };
  }

  const maxResults = Math.max(1, Math.min(50, Math.round(opts.maxResults ?? 20)));
  const url = new URL(`${GOOGLE_CALENDAR_API}/calendars/primary/events`);
  url.searchParams.set("singleEvents", "true");
  url.searchParams.set("orderBy", "startTime");
  url.searchParams.set("timeMin", opts.timeMin);
  url.searchParams.set("timeMax", opts.timeMax);
  url.searchParams.set("maxResults", String(maxResults));

  const fetched = await fetchWithProviderAuth({
    token,
    url: url.toString(),
    init: { method: "GET", headers: { Accept: "application/json" } },
    fetchImpl: opts.fetchImpl,
  });
  if ('error' in fetched) {
    return { ok: false, code: "api_error", error: `Google Calendar request failed: ${fetched.error}` };
  }
  const { response } = fetched;

  if (response.status === 401 || response.status === 403) {
    return {
      ok: false,
      code: "needs_reconnect",
      error: "Google Calendar access expired or revoked; please reconnect.",
    };
  }

  if (!response.ok) {
    return {
      ok: false,
      code: "api_error",
      error: `Google Calendar returned HTTP ${response.status}.`,
    };
  }

  const data = (await response.json().catch(() => null)) as {
    items?: Array<Record<string, unknown>>;
  } | null;

  const items = Array.isArray(data?.items) ? data.items : [];
  const events: NormalizedCalendarEvent[] = items
    .filter((item) => item.status !== "cancelled")
    .map((item) => {
      const startObj = (item.start && typeof item.start === "object"
        ? (item.start as { dateTime?: string; date?: string })
        : {});
      const endObj = (item.end && typeof item.end === "object"
        ? (item.end as { dateTime?: string; date?: string })
        : {});
      const allDay = Boolean(startObj.date && !startObj.dateTime);
      const organizerObj = item.organizer as { email?: string; displayName?: string } | undefined;
      const attendees = Array.isArray(item.attendees)
        ? (item.attendees as Array<{ email?: string }>)
            .map((a) => a.email)
            .filter((e): e is string => typeof e === "string" && e.length > 0)
            .slice(0, 20)
        : [];

      return {
        id: String(item.id ?? ""),
        summary: typeof item.summary === "string" && item.summary.trim()
          ? item.summary.trim().slice(0, 300)
          : "(Untitled event)",
        start: startObj.dateTime ?? startObj.date ?? "",
        end: endObj.dateTime ?? endObj.date ?? null,
        allDay,
        location: typeof item.location === "string" ? item.location.slice(0, 300) : null,
        description: typeof item.description === "string" ? item.description.slice(0, 600) : null,
        organizer: organizerObj?.displayName || organizerObj?.email || null,
        attendees,
        htmlLink: typeof item.htmlLink === "string" ? item.htmlLink : null,
        source: "google_calendar" as const,
      };
    })
    .filter((e) => Boolean(e.start));

  return { ok: true, events };
}

function buildGoogleDateSpec(raw: string, timeZone?: string): Record<string, string> {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return { date: trimmed };
  }
  return {
    dateTime: trimmed,
    ...(timeZone ? { timeZone } : {}),
  };
}

/**
 * Draft Executor ONLY: creates a Google Calendar event after steward approval.
 */
export async function executeCreateGoogleCalendarEvent(opts: {
  db: ExternalVaultDatabase;
  userId: string;
  connectionId?: string | null;
  payload: Record<string, unknown>;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; result: Record<string, unknown> } | { ok: false; error: string }> {
  const summary = typeof opts.payload.summary === "string"
    ? opts.payload.summary.trim()
    : typeof opts.payload.title === "string"
      ? opts.payload.title.trim()
      : "";
  const start = typeof opts.payload.start === "string" ? opts.payload.start.trim() : "";
  const end = typeof opts.payload.end === "string" ? opts.payload.end.trim() : "";

  if (!summary || !start || !end) {
    return { ok: false, error: "Google Calendar event requires summary, start, and end." };
  }

  const token = await resolveProviderAccessToken({
    db: opts.db,
    userId: opts.userId,
    provider: "google_calendar",
    connectionId: opts.connectionId,
    fetchImpl: opts.fetchImpl,
  });

  if (token.status !== "ok") {
    return { ok: false, error: token.message };
  }

  const timeZone = typeof opts.payload.timezone === "string" && opts.payload.timezone.trim()
    ? opts.payload.timezone.trim()
    : undefined;
  const attendees = Array.isArray(opts.payload.attendees)
    ? opts.payload.attendees
        .filter((e): e is string => typeof e === "string" && e.includes("@"))
        .slice(0, 20)
        .map((email) => ({ email: email.trim() }))
    : undefined;

  const eventBody: Record<string, unknown> = {
    summary: summary.slice(0, 240),
    start: buildGoogleDateSpec(start, timeZone),
    end: buildGoogleDateSpec(end, timeZone),
    ...(typeof opts.payload.location === "string" && opts.payload.location.trim()
      ? { location: opts.payload.location.trim().slice(0, 300) }
      : {}),
    ...(typeof opts.payload.description === "string" && opts.payload.description.trim()
      ? { description: opts.payload.description.trim().slice(0, 4000) }
      : {}),
    ...(attendees && attendees.length > 0 ? { attendees } : {}),
  };

  const fetched = await fetchWithProviderAuth({
    token,
    url: `${GOOGLE_CALENDAR_API}/calendars/primary/events`,
    init: {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(eventBody),
    },
    fetchImpl: opts.fetchImpl,
  });
  if ('error' in fetched) {
    return { ok: false, error: `Google Calendar request failed: ${fetched.error}` };
  }
  const { response } = fetched;

  if (!response.ok) {
    return {
      ok: false,
      error: `Google Calendar create event failed (HTTP ${response.status}).`,
    };
  }

  const created = (await response.json().catch(() => ({}))) as {
    id?: string;
    htmlLink?: string;
    summary?: string;
  };
  return {
    ok: true,
    result: {
      provider: "google_calendar",
      event_id: created.id ?? null,
      html_link: created.htmlLink ?? null,
      summary: created.summary ?? summary,
    },
  };
}
