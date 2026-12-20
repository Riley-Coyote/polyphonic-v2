/**
 * Read-Only `.ics` (iCalendar / RFC 5545) Calendar Feed Parser (Wave 2 — Team F).
 *
 * Security invariants:
 * 1. Every initial URL and every redirect target MUST pass `isSafePublicUrl()`
 *    SSRF validation (rejects `file://`, loopback, RFC1918 private IPs, AWS/GCP
 *    metadata `169.254.169.254`, IPv6 link-local/ULA, `.local`/`.internal`).
 * 2. Hard byte cap of `ICS_MAX_BYTES = 2 * 1024 * 1024` (2 MiB) enforced both
 *    on Content-Length and while streaming response chunks.
 * 3. Hard timeout of `ICS_TIMEOUT_MS = 10_000` (10 seconds).
 */

import { isSafePublicUrl } from "../direct-url-read.ts";

export const ICS_MAX_BYTES = 2 * 1024 * 1024; // 2 MiB
export const ICS_TIMEOUT_MS = 10_000; // 10 seconds
export const ICS_MAX_REDIRECTS = 4;
export const ICS_MAX_EVENTS = 100;

export interface IcsEvent {
  uid: string | null;
  summary: string;
  start: string;
  end: string | null;
  allDay: boolean;
  location: string | null;
  description: string | null;
  status: string | null;
  source: "ics";
  feedUrl?: string;
}

export type IcsFetchResult =
  | { ok: true; url: string; finalUrl: string; events: IcsEvent[]; bytesRead: number }
  | {
      ok: false;
      code: "invalid_url" | "ssrf_blocked" | "ics_too_large" | "timeout" | "fetch_failed";
      error: string;
    };

/**
 * Validates a calendar feed URL strictly through `isSafePublicUrl()`.
 * Rejects non-http(s) schemes (including `file://`, `ftp://`, `javascript:`),
 * metadata endpoints (`169.254.169.254`), and private/loopback networks.
 */
export function validateIcsFeedUrl(rawUrl: string): { ok: true; url: string } | { ok: false; error: string } {
  if (typeof rawUrl !== "string") {
    return { ok: false, error: "Calendar feed URL must be a string." };
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    return { ok: false, error: "Calendar feed URL is empty or too long." };
  }
  if (!isSafePublicUrl(trimmed)) {
    return {
      ok: false,
      error: "Calendar feed URL must be a public http(s) URL (private networks, localhost, metadata IPs, and non-http schemes are blocked).",
    };
  }
  return { ok: true, url: trimmed };
}

function unescapeIcsText(raw: string): string {
  return raw
    .replace(/\\n/gi, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\")
    .trim();
}

/**
 * Parses an RFC 5545 DTSTART/DTEND value into an ISO-8601 string and `allDay` flag.
 */
function parseIcsDateValue(
  value: string,
  params: string,
): { iso: string; allDay: boolean; epochMs: number } | null {
  const clean = value.trim();
  // All-day date: YYYYMMDD
  const dateOnly = clean.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (dateOnly || /VALUE=DATE\b/i.test(params)) {
    const m = clean.match(/^(\d{4})(\d{2})(\d{2})/);
    if (!m) return null;
    const isoDate = `${m[1]}-${m[2]}-${m[3]}`;
    const epochMs = Date.parse(`${isoDate}T00:00:00.000Z`);
    if (!Number.isFinite(epochMs)) return null;
    return { iso: isoDate, allDay: true, epochMs };
  }

  // DateTime: YYYYMMDDTHHMMSS[Z]
  const dt = clean.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/i);
  if (!dt) {
    const parsed = Date.parse(clean);
    if (!Number.isFinite(parsed)) return null;
    return { iso: new Date(parsed).toISOString(), allDay: false, epochMs: parsed };
  }

  const [, y, mo, d, h, mi, s, z] = dt;
  const isoCandidate = `${y}-${mo}-${d}T${h}:${mi}:${s}${z ? "Z" : "Z"}`;
  const epochMs = Date.parse(isoCandidate);
  if (!Number.isFinite(epochMs)) return null;

  // Preserve floating local timestamp string when Z is absent (still parseable)
  const iso = z ? new Date(epochMs).toISOString() : `${y}-${mo}-${d}T${h}:${mi}:${s}`;
  return { iso, allDay: false, epochMs };
}

/**
 * Pure RFC 5545 VEVENT parser. Unfolds continuation lines, extracts
 * start/end/summary/location/description/uid, skips CANCELLED events, and
 * optionally filters to a `[windowStart, windowEnd]` range.
 */
export function parseIcsEvents(
  icsText: string,
  opts: {
    windowStart?: Date;
    windowEnd?: Date;
    maxEvents?: number;
    feedUrl?: string;
  } = {},
): IcsEvent[] {
  if (typeof icsText !== "string" || !icsText.includes("BEGIN:VEVENT")) {
    return [];
  }

  // Unfold RFC 5545 continuation lines (CRLF or LF followed by single space/tab).
  const unfolded = icsText
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\n[ \t]/g, "");

  const lines = unfolded.split("\n");
  const maxEvents = Math.max(1, Math.min(ICS_MAX_EVENTS, opts.maxEvents ?? ICS_MAX_EVENTS));
  const winStartMs = opts.windowStart ? opts.windowStart.getTime() : null;
  const winEndMs = opts.windowEnd ? opts.windowEnd.getTime() : null;

  const collected: Array<{ event: IcsEvent; sortMs: number }> = [];
  let inEvent = false;
  let current: {
    uid: string | null;
    summary: string | null;
    start: { iso: string; allDay: boolean; epochMs: number } | null;
    end: { iso: string; allDay: boolean; epochMs: number } | null;
    location: string | null;
    description: string | null;
    status: string | null;
  } | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line === "BEGIN:VEVENT") {
      inEvent = true;
      current = {
        uid: null,
        summary: null,
        start: null,
        end: null,
        location: null,
        description: null,
        status: null,
      };
      continue;
    }

    if (line === "END:VEVENT") {
      if (inEvent && current && current.start) {
        const statusUpper = (current.status ?? "").toUpperCase();
        if (statusUpper !== "CANCELLED") {
          const eventStartMs = current.start.epochMs;
          const eventEndMs = current.end?.epochMs ?? eventStartMs;
          const withinWindow =
            (winStartMs === null || eventEndMs >= winStartMs) &&
            (winEndMs === null || eventStartMs <= winEndMs);

          if (withinWindow) {
            collected.push({
              sortMs: eventStartMs,
              event: {
                uid: current.uid,
                summary: current.summary || "(Untitled event)",
                start: current.start.iso,
                end: current.end?.iso ?? null,
                allDay: current.start.allDay,
                location: current.location,
                description: current.description ? current.description.slice(0, 600) : null,
                status: current.status,
                source: "ics",
                ...(opts.feedUrl ? { feedUrl: opts.feedUrl } : {}),
              },
            });
          }
        }
      }
      inEvent = false;
      current = null;
      continue;
    }

    if (!inEvent || !current) continue;

    const colonIdx = line.indexOf(":");
    if (colonIdx <= 0) continue;
    const rawKey = line.slice(0, colonIdx);
    const rawVal = line.slice(colonIdx + 1);
    const semiIdx = rawKey.indexOf(";");
    const propName = (semiIdx >= 0 ? rawKey.slice(0, semiIdx) : rawKey).toUpperCase();
    const propParams = semiIdx >= 0 ? rawKey.slice(semiIdx + 1) : "";

    switch (propName) {
      case "UID":
        current.uid = rawVal.trim().slice(0, 240) || null;
        break;
      case "SUMMARY":
        current.summary = unescapeIcsText(rawVal).slice(0, 300);
        break;
      case "LOCATION":
        current.location = unescapeIcsText(rawVal).slice(0, 300) || null;
        break;
      case "DESCRIPTION":
        current.description = unescapeIcsText(rawVal).slice(0, 1000) || null;
        break;
      case "STATUS":
        current.status = rawVal.trim().toUpperCase().slice(0, 40) || null;
        break;
      case "DTSTART":
        current.start = parseIcsDateValue(rawVal, propParams);
        break;
      case "DTEND":
        current.end = parseIcsDateValue(rawVal, propParams);
        break;
      default:
        break;
    }
  }

  return collected
    .sort((a, b) => a.sortMs - b.sortMs)
    .slice(0, maxEvents)
    .map((entry) => entry.event);
}

function isRedirectStatus(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

async function readBoundedText(
  response: Response,
  maxBytes: number,
): Promise<{ ok: true; text: string; bytesRead: number } | { ok: false; code: "ics_too_large" }> {
  const declaredLength = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    await response.body?.cancel().catch(() => {});
    return { ok: false, code: "ics_too_large" };
  }

  const reader = response.body?.getReader();
  if (!reader) {
    const text = await response.text();
    const bytes = new TextEncoder().encode(text).byteLength;
    if (bytes > maxBytes) return { ok: false, code: "ics_too_large" };
    return { ok: true, text, bytesRead: bytes };
  }

  const decoder = new TextDecoder();
  let bytesRead = 0;
  let text = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    bytesRead += value.byteLength;
    if (bytesRead > maxBytes) {
      await reader.cancel().catch(() => {});
      return { ok: false, code: "ics_too_large" };
    }
    text += decoder.decode(value, { stream: true });
  }
  text += decoder.decode();
  return { ok: true, text, bytesRead };
}

/**
 * Fetches and parses an external `.ics` feed with strict SSRF protection on
 * initial URL & every redirect hop, 2 MiB max payload, and 10s timeout.
 */
export async function fetchAndParseIcsFeed(
  rawUrl: string,
  opts: {
    windowStart?: Date;
    windowEnd?: Date;
    maxEvents?: number;
    maxBytes?: number;
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
  } = {},
): Promise<IcsFetchResult> {
  const validation = validateIcsFeedUrl(rawUrl);
  if (!validation.ok) {
    return { ok: false, code: "ssrf_blocked", error: validation.error };
  }

  const fetchFn = opts.fetchImpl ?? fetch;
  const maxBytes = Math.min(ICS_MAX_BYTES, Math.max(1024, opts.maxBytes ?? ICS_MAX_BYTES));
  const timeoutMs = Math.min(ICS_TIMEOUT_MS, Math.max(500, opts.timeoutMs ?? ICS_TIMEOUT_MS));

  let currentUrl = validation.url;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let response: Response | null = null;
    for (let hop = 0; hop <= ICS_MAX_REDIRECTS; hop += 1) {
      if (!isSafePublicUrl(currentUrl)) {
        return {
          ok: false,
          code: "ssrf_blocked",
          error: "Redirect target failed SSRF public URL check.",
        };
      }

      response = await fetchFn(currentUrl, {
        method: "GET",
        redirect: "manual",
        headers: {
          Accept: "text/calendar, text/plain;q=0.9, */*;q=0.1",
          "User-Agent": "Polyphonic-Rhythm/1.0 (+https://polyphonic.chat)",
        },
        signal: controller.signal,
      });

      if (!isRedirectStatus(response.status)) break;

      const location = response.headers.get("location");
      await response.body?.cancel().catch(() => {});
      if (!location) break;

      try {
        currentUrl = new URL(location, currentUrl).toString();
      } catch {
        return { ok: false, code: "invalid_url", error: "Malformed redirect location." };
      }

      if (hop === ICS_MAX_REDIRECTS) {
        return { ok: false, code: "fetch_failed", error: "Too many calendar feed redirects." };
      }
    }

    if (!response) {
      return { ok: false, code: "fetch_failed", error: "No response received from calendar feed." };
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return {
        ok: false,
        code: "fetch_failed",
        error: `Calendar feed returned HTTP ${response.status}.`,
      };
    }

    const bodyResult = await readBoundedText(response, maxBytes);
    if (!bodyResult.ok) {
      return {
        ok: false,
        code: "ics_too_large",
        error: "Calendar feed exceeds the 2 MiB safety limit.",
      };
    }

    const events = parseIcsEvents(bodyResult.text, {
      windowStart: opts.windowStart,
      windowEnd: opts.windowEnd,
      maxEvents: opts.maxEvents,
      feedUrl: validation.url,
    });

    return {
      ok: true,
      url: validation.url,
      finalUrl: currentUrl,
      events,
      bytesRead: bodyResult.bytesRead,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      return { ok: false, code: "timeout", error: "Calendar feed request timed out (10s limit)." };
    }
    return {
      ok: false,
      code: "fetch_failed",
      error: err instanceof Error ? err.message : "Could not fetch calendar feed.",
    };
  } finally {
    clearTimeout(timer);
  }
}
