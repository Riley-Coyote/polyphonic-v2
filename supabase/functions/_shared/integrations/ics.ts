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
import { assertSafePublicUrl } from "../url-guard.ts";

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
 * Hardened public URL check wrapping Wave 0 `isSafePublicUrl()`.
 * Also blocks embedded URL credentials and trailing-dot hostname bypasses
 * (e.g. `http://localhost./`, `http://169.254.169.254./`, `http://metadata.google.internal./`).
 */
function isSafeIcsUrl(rawUrl: string): boolean {
  if (!isSafePublicUrl(rawUrl)) return false;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.username || parsed.password) return false;
  const host = parsed.hostname.toLowerCase();
  const strippedHost = host.replace(/\.+$/, "");
  if (!strippedHost) return false;
  if (strippedHost !== host) {
    const normalized = new URL(parsed.toString());
    normalized.hostname = strippedHost;
    if (!isSafePublicUrl(normalized.toString())) return false;
  }
  return true;
}

/**
 * Validates a calendar feed URL strictly through `isSafePublicUrl()`.
 * Rejects non-http(s) schemes (including `file://`, `ftp://`, `javascript:`),
 * metadata endpoints (`169.254.169.254`), trailing-dot SSRF bypasses,
 * embedded credentials, and private/loopback networks.
 */
export function validateIcsFeedUrl(rawUrl: string): { ok: true; url: string } | { ok: false; error: string } {
  if (typeof rawUrl !== "string") {
    return { ok: false, error: "Calendar feed URL must be a string." };
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    return { ok: false, error: "Calendar feed URL is empty or too long." };
  }
  if (!isSafeIcsUrl(trimmed)) {
    return {
      ok: false,
      error: "Calendar feed URL must be a public http(s) URL (private networks, localhost, metadata IPs, credentials, and non-http schemes are blocked).",
    };
  }
  return { ok: true, url: trimmed };
}

function unescapeIcsText(raw: string): string {
  return raw
    .replace(/\\([nN,;\\])/g, (_match, ch: string) => {
      if (ch === "n" || ch === "N") return "\n";
      return ch;
    })
    .trim();
}

function extractTzidParam(params: string): string | null {
  if (!params) return null;
  const match = params.match(/(?:^|;)TZID=([^;]+)/i);
  if (!match) return null;
  const tz = match[1].replace(/^["']|["']$/g, "").trim();
  return tz || null;
}

/**
 * Converts a local wall-clock date/time in a valid IANA timezone to UTC epoch ms
 * (using `Intl.DateTimeFormat` two-pass offset adjustment so DST transitions resolve cleanly).
 */
function zonedWallClockToUtcMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  timeZone: string,
): number | null {
  try {
    const fmt = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    const wallUtc = Date.UTC(year, month - 1, day, hour, minute, second);
    const offsetAt = (ms: number): number => {
      const parts = fmt.formatToParts(new Date(ms));
      const num = (t: string) => Number.parseInt(parts.find((p) => p.type === t)?.value ?? "0", 10);
      const asUtc = Date.UTC(
        num("year"),
        num("month") - 1,
        num("day"),
        num("hour") % 24,
        num("minute"),
        num("second"),
      );
      return asUtc - ms;
    };
    const firstPass = wallUtc - offsetAt(wallUtc);
    return wallUtc - offsetAt(firstPass);
  } catch {
    return null;
  }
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
  if (z) {
    const epochMs = Date.parse(`${y}-${mo}-${d}T${h}:${mi}:${s}Z`);
    if (!Number.isFinite(epochMs)) return null;
    return { iso: new Date(epochMs).toISOString(), allDay: false, epochMs };
  }

  const tzid = extractTzidParam(params);
  if (tzid) {
    const resolved = zonedWallClockToUtcMs(
      Number(y),
      Number(mo),
      Number(d),
      Number(h),
      Number(mi),
      Number(s),
      tzid,
    );
    if (resolved !== null && Number.isFinite(resolved)) {
      return { iso: new Date(resolved).toISOString(), allDay: false, epochMs: resolved };
    }
  }

  const fallbackEpoch = Date.parse(`${y}-${mo}-${d}T${h}:${mi}:${s}Z`);
  if (!Number.isFinite(fallbackEpoch)) return null;
  // Preserve floating local timestamp string when neither Z nor a valid IANA TZID is present
  return { iso: `${y}-${mo}-${d}T${h}:${mi}:${s}`, allDay: false, epochMs: fallbackEpoch };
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
  let nestedSubcomponentDepth = 0;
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
    const upperLine = line.toUpperCase();

    if (upperLine === "BEGIN:VEVENT") {
      inEvent = true;
      nestedSubcomponentDepth = 0;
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

    if (upperLine === "END:VEVENT") {
      if (inEvent && current && current.start) {
        const statusUpper = (current.status ?? "").toUpperCase();
        if (statusUpper !== "CANCELLED") {
          const eventStartMs = current.start.epochMs;
          // RFC 5545 §3.6.1: an all-day VEVENT without DTEND lasts 1 full day.
          const eventEndMs = current.end?.epochMs
            ?? (current.start.allDay ? eventStartMs + 86_400_000 : eventStartMs);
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
      nestedSubcomponentDepth = 0;
      current = null;
      continue;
    }

    if (!inEvent || !current) continue;

    // Ignore nested subcomponents such as BEGIN:VALARM ... END:VALARM so alarm
    // SUMMARY/DESCRIPTION properties never overwrite the parent VEVENT's fields.
    if (upperLine.startsWith("BEGIN:")) {
      nestedSubcomponentDepth += 1;
      continue;
    }
    if (upperLine.startsWith("END:")) {
      nestedSubcomponentDepth = Math.max(0, nestedSubcomponentDepth - 1);
      continue;
    }
    if (nestedSubcomponentDepth > 0) continue;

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
  if ('error' in validation) {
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
      if (!isSafeIcsUrl(currentUrl)) {
        return {
          ok: false,
          code: "ssrf_blocked",
          error: "Redirect target failed SSRF public URL check.",
        };
      }
      try {
        await assertSafePublicUrl(currentUrl, { skipDns: Boolean(opts.fetchImpl) });
      } catch (dnsErr) {
        return {
          ok: false,
          code: "ssrf_blocked",
          error: dnsErr instanceof Error ? dnsErr.message : "Calendar feed resolves to a blocked IP address.",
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
