/**
 * Microsoft Graph (Outlook Mail & Calendar) Adapter (Wave 2 — Team F, Cap #9).
 *
 * Security & privacy invariants:
 * - Read: `listOutlookMailSummaries()` & `listOutlookCalendarEvents()`.
 * - Write (Draft Executor ONLY):
 *   - `executeCreateOutlookDraft()` calls `POST /v1.0/me/messages`, which in
 *     Microsoft Graph creates a REAL Draft in the user's Outlook Drafts folder
 *     (NEVER calls `/sendMail`!).
 *   - `executeCreateOutlookEvent()` calls `POST /v1.0/me/events` strictly after
 *     steward approval + `version_hash` verification.
 */

import type { ExternalVaultDatabase } from "../external-vault/store.ts";
import type { NormalizedCalendarEvent } from "./google-calendar.ts";
import type { NormalizedInboxSummary } from "./gmail.ts";
import { fetchWithProviderAuth, resolveProviderAccessToken } from "./oauth-token.ts";

const GRAPH_API_BASE = "https://graph.microsoft.com/v1.0";

export type OutlookMailListResult =
  | { ok: true; messages: NormalizedInboxSummary[] }
  | {
      ok: false;
      code: "not_connected" | "vault_configuration_required" | "needs_reconnect" | "api_error";
      error: string;
    };

export type OutlookCalendarListResult =
  | { ok: true; events: NormalizedCalendarEvent[] }
  | {
      ok: false;
      code: "not_connected" | "vault_configuration_required" | "needs_reconnect" | "api_error";
      error: string;
    };

export async function listOutlookMailSummaries(opts: {
  db: ExternalVaultDatabase;
  userId: string;
  unreadOnly?: boolean;
  maxResults?: number;
  connectionId?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<OutlookMailListResult> {
  const token = await resolveProviderAccessToken({
    db: opts.db,
    userId: opts.userId,
    provider: "microsoft_graph",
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

  const maxResults = Math.max(1, Math.min(15, Math.round(opts.maxResults ?? 10)));
  const url = new URL(`${GRAPH_API_BASE}/me/mailFolders/inbox/messages`);
  url.searchParams.set("$top", String(maxResults));
  url.searchParams.set(
    "$select",
    "id,conversationId,subject,from,receivedDateTime,bodyPreview,isRead",
  );
  url.searchParams.set("$orderby", "receivedDateTime desc");
  if (opts.unreadOnly !== false) {
    url.searchParams.set("$filter", "isRead eq false");
  }

  const fetched = await fetchWithProviderAuth({
    token,
    url: url.toString(),
    init: { method: "GET", headers: { Accept: "application/json" } },
    fetchImpl: opts.fetchImpl,
  });
  if ('error' in fetched) {
    return { ok: false, code: "api_error", error: `Outlook mail request failed: ${fetched.error}` };
  }
  const { response } = fetched;

  if (response.status === 401 || response.status === 403) {
    return {
      ok: false,
      code: "needs_reconnect",
      error: "Microsoft Outlook access expired or revoked; please reconnect.",
    };
  }
  if (!response.ok) {
    return { ok: false, code: "api_error", error: `Outlook mail returned HTTP ${response.status}.` };
  }

  const data = (await response.json().catch(() => null)) as {
    value?: Array<Record<string, unknown>>;
  } | null;
  const rows = Array.isArray(data?.value) ? data.value : [];

  const messages: NormalizedInboxSummary[] = rows.map((row) => {
    const fromObj = row.from as { emailAddress?: { name?: string; address?: string } } | undefined;
    const fromLabel = fromObj?.emailAddress?.name && fromObj?.emailAddress?.address
      ? `${fromObj.emailAddress.name} <${fromObj.emailAddress.address}>`
      : fromObj?.emailAddress?.address || fromObj?.emailAddress?.name || "Unknown sender";

    return {
      id: String(row.id ?? ""),
      threadId: typeof row.conversationId === "string" ? row.conversationId : null,
      from: fromLabel.slice(0, 200),
      subject: typeof row.subject === "string" && row.subject.trim()
        ? row.subject.trim().slice(0, 240)
        : "(no subject)",
      date: typeof row.receivedDateTime === "string" ? row.receivedDateTime : null,
      snippet: typeof row.bodyPreview === "string" ? row.bodyPreview.slice(0, 400) : "",
      unread: row.isRead !== true,
      source: "outlook",
    };
  });

  return { ok: true, messages };
}

export async function listOutlookCalendarEvents(opts: {
  db: ExternalVaultDatabase;
  userId: string;
  timeMin: string;
  timeMax: string;
  maxResults?: number;
  connectionId?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<OutlookCalendarListResult> {
  const token = await resolveProviderAccessToken({
    db: opts.db,
    userId: opts.userId,
    provider: "microsoft_graph",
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
  const url = new URL(`${GRAPH_API_BASE}/me/calendarView`);
  url.searchParams.set("startDateTime", opts.timeMin);
  url.searchParams.set("endDateTime", opts.timeMax);
  url.searchParams.set("$top", String(maxResults));
  url.searchParams.set("$orderby", "start/dateTime asc");
  url.searchParams.set(
    "$select",
    "id,subject,start,end,isAllDay,location,bodyPreview,organizer,attendees,webLink,isCancelled",
  );

  const fetched = await fetchWithProviderAuth({
    token,
    url: url.toString(),
    init: {
      method: "GET",
      headers: {
        Accept: "application/json",
        Prefer: 'outlook.timezone="UTC"',
      },
    },
    fetchImpl: opts.fetchImpl,
  });
  if ('error' in fetched) {
    return { ok: false, code: "api_error", error: `Outlook Calendar request failed: ${fetched.error}` };
  }
  const { response } = fetched;

  if (response.status === 401 || response.status === 403) {
    return {
      ok: false,
      code: "needs_reconnect",
      error: "Microsoft Calendar access expired or revoked; please reconnect.",
    };
  }
  if (!response.ok) {
    return { ok: false, code: "api_error", error: `Outlook Calendar returned HTTP ${response.status}.` };
  }

  const data = (await response.json().catch(() => null)) as {
    value?: Array<Record<string, unknown>>;
  } | null;
  const rows = Array.isArray(data?.value) ? data.value : [];

  const events: NormalizedCalendarEvent[] = rows
    .filter((row) => row.isCancelled !== true)
    .map((row) => {
      const startObj = row.start as { dateTime?: string; timeZone?: string } | undefined;
      const endObj = row.end as { dateTime?: string; timeZone?: string } | undefined;
      const normalizeGraphDate = (dt?: string, tz?: string): string => {
        if (!dt) return "";
        const clean = dt.trim();
        if (!clean) return "";
        if (/[zZ]$|[+-]\d{2}:\d{2}$/.test(clean) || /^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
        return !tz || tz.toUpperCase() === "UTC" ? `${clean}Z` : clean;
      };
      const locObj = row.location as { displayName?: string } | undefined;
      const orgObj = row.organizer as { emailAddress?: { name?: string; address?: string } } | undefined;
      const attendees = Array.isArray(row.attendees)
        ? (row.attendees as Array<{ emailAddress?: { address?: string } }>)
            .map((a) => a.emailAddress?.address)
            .filter((e): e is string => typeof e === "string" && e.length > 0)
            .slice(0, 20)
        : [];

      return {
        id: String(row.id ?? ""),
        summary: typeof row.subject === "string" && row.subject.trim()
          ? row.subject.trim().slice(0, 300)
          : "(Untitled event)",
        start: normalizeGraphDate(startObj?.dateTime, startObj?.timeZone),
        end: normalizeGraphDate(endObj?.dateTime, endObj?.timeZone) || null,
        allDay: row.isAllDay === true,
        location: typeof locObj?.displayName === "string" && locObj.displayName.trim()
          ? locObj.displayName.trim().slice(0, 300)
          : null,
        description: typeof row.bodyPreview === "string" ? row.bodyPreview.slice(0, 600) : null,
        organizer: orgObj?.emailAddress?.name || orgObj?.emailAddress?.address || null,
        attendees,
        htmlLink: typeof row.webLink === "string" ? row.webLink : null,
        source: "microsoft_calendar" as const,
      };
    })
    .filter((e) => Boolean(e.start));

  return { ok: true, events };
}

function parseRecipientAddresses(raw: unknown): Array<{ emailAddress: { address: string } }> {
  const list = Array.isArray(raw)
    ? raw.filter((v): v is string => typeof v === "string")
    : typeof raw === "string"
      ? raw.split(",").map((s) => s.trim())
      : [];
  return list
    .map((addr) => addr.replace(/[\r\n]+/g, "").trim())
    .filter((addr) => addr.includes("@"))
    .slice(0, 20)
    .map((address) => ({ emailAddress: { address } }));
}

/**
 * Draft Executor ONLY: creates a REAL Outlook Draft via `POST /v1.0/me/messages`.
 * Never sends mail directly (`/sendMail` is never invoked).
 */
export async function executeCreateOutlookDraft(opts: {
  db: ExternalVaultDatabase;
  userId: string;
  connectionId?: string | null;
  payload: Record<string, unknown>;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; result: Record<string, unknown> } | { ok: false; error: string }> {
  const toRecipients = parseRecipientAddresses(opts.payload.to);
  const subject = typeof opts.payload.subject === "string" ? opts.payload.subject.trim() : "";
  const body = typeof opts.payload.body === "string" ? opts.payload.body.trim() : "";

  if (toRecipients.length === 0 || !subject || !body) {
    return { ok: false, error: "Outlook draft requires valid to recipient(s), subject, and body." };
  }

  const token = await resolveProviderAccessToken({
    db: opts.db,
    userId: opts.userId,
    provider: "microsoft_graph",
    connectionId: opts.connectionId,
    fetchImpl: opts.fetchImpl,
  });
  if (token.status !== "ok") {
    return { ok: false, error: token.message };
  }

  const ccRecipients = parseRecipientAddresses(opts.payload.cc);
  const fetched = await fetchWithProviderAuth({
    token,
    url: `${GRAPH_API_BASE}/me/messages`,
    init: {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        subject: subject.slice(0, 240),
        body: {
          contentType: "Text",
          content: body.slice(0, 20_000),
        },
        toRecipients,
        ...(ccRecipients.length > 0 ? { ccRecipients } : {}),
      }),
    },
    fetchImpl: opts.fetchImpl,
  });
  if ('error' in fetched) {
    return { ok: false, error: `Outlook create draft request failed: ${fetched.error}` };
  }
  const { response } = fetched;

  if (!response.ok) {
    return { ok: false, error: `Outlook create draft failed (HTTP ${response.status}).` };
  }

  const created = (await response.json().catch(() => ({}))) as {
    id?: string;
    webLink?: string;
    isDraft?: boolean;
  };
  return {
    ok: true,
    result: {
      provider: "microsoft_outlook",
      saved_as_draft_only: true,
      outlook_draft_id: created.id ?? null,
      web_link: created.webLink ?? null,
      is_draft: created.isDraft ?? true,
    },
  };
}

/**
 * Draft Executor ONLY: creates a Microsoft Outlook Calendar event after steward approval.
 */
export async function executeCreateOutlookEvent(opts: {
  db: ExternalVaultDatabase;
  userId: string;
  connectionId?: string | null;
  payload: Record<string, unknown>;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; result: Record<string, unknown> } | { ok: false; error: string }> {
  const subject = typeof opts.payload.summary === "string"
    ? opts.payload.summary.trim()
    : typeof opts.payload.title === "string"
      ? opts.payload.title.trim()
      : "";
  const start = typeof opts.payload.start === "string" ? opts.payload.start.trim() : "";
  const end = typeof opts.payload.end === "string" ? opts.payload.end.trim() : "";

  if (!subject || !start || !end) {
    return { ok: false, error: "Outlook Calendar event requires summary, start, and end." };
  }

  const token = await resolveProviderAccessToken({
    db: opts.db,
    userId: opts.userId,
    provider: "microsoft_graph",
    connectionId: opts.connectionId,
    fetchImpl: opts.fetchImpl,
  });
  if (token.status !== "ok") {
    return { ok: false, error: token.message };
  }

  const timeZone = typeof opts.payload.timezone === "string" && opts.payload.timezone.trim()
    ? opts.payload.timezone.trim()
    : "UTC";
  const attendees = parseRecipientAddresses(opts.payload.attendees).map((entry) => ({
    ...entry,
    type: "required",
  }));

  const fetched = await fetchWithProviderAuth({
    token,
    url: `${GRAPH_API_BASE}/me/events`,
    init: {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        subject: subject.slice(0, 240),
        start: { dateTime: start, timeZone },
        end: { dateTime: end, timeZone },
        ...(typeof opts.payload.location === "string" && opts.payload.location.trim()
          ? { location: { displayName: opts.payload.location.trim().slice(0, 300) } }
          : {}),
        ...(typeof opts.payload.description === "string" && opts.payload.description.trim()
          ? {
              body: {
                contentType: "Text",
                content: opts.payload.description.trim().slice(0, 4000),
              },
            }
          : {}),
        ...(attendees.length > 0 ? { attendees } : {}),
      }),
    },
    fetchImpl: opts.fetchImpl,
  });
  if ('error' in fetched) {
    return { ok: false, error: `Outlook Calendar create event failed: ${fetched.error}` };
  }
  const { response } = fetched;

  if (!response.ok) {
    return { ok: false, error: `Outlook Calendar create event failed (HTTP ${response.status}).` };
  }

  const created = (await response.json().catch(() => ({}))) as {
    id?: string;
    webLink?: string;
    subject?: string;
  };
  return {
    ok: true,
    result: {
      provider: "microsoft_calendar",
      event_id: created.id ?? null,
      web_link: created.webLink ?? null,
      subject: created.subject ?? subject,
    },
  };
}
