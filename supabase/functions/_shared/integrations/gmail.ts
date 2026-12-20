/**
 * Gmail Provider Adapter (Wave 2 — Team F, Cap #9).
 *
 * Security & privacy invariants:
 * - Read: `listGmailInboxSummaries()` returns concise inbox summaries only.
 * - Write (Draft Executor ONLY): `executeCreateGmailDraft()` calls
 *   `POST /gmail/v1/users/me/drafts` to create a REAL Gmail Draft in the user's
 *   Gmail Drafts folder. It NEVER calls `/messages/send` — emails are NEVER
 *   silently sent on the user's behalf!
 */

import { base64UrlEncode } from "../external-vault/cipher.ts";
import type { ExternalVaultDatabase } from "../external-vault/store.ts";
import { fetchWithProviderAuth, resolveProviderAccessToken } from "./oauth-token.ts";

const GMAIL_API_BASE = "https://gmail.googleapis.com/gmail/v1/users/me";

export interface NormalizedInboxSummary {
  id: string;
  threadId: string | null;
  from: string;
  subject: string;
  date: string | null;
  snippet: string;
  unread: boolean;
  source: "gmail" | "outlook";
}

export type GmailListResult =
  | { ok: true; messages: NormalizedInboxSummary[] }
  | {
      ok: false;
      code: "not_connected" | "vault_configuration_required" | "needs_reconnect" | "api_error";
      error: string;
    };

function stripHeaderCrlf(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function encodeRfc2047Subject(value: string): string {
  const clean = stripHeaderCrlf(value);
  // Pure printable ASCII needs no RFC 2047 encoding.
  if (/^[\x20-\x7e]*$/.test(clean)) return clean;
  const bytes = new TextEncoder().encode(clean);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `=?UTF-8?B?${btoa(binary)}?=`;
}

export function encodeGmailRawMime(opts: {
  to: string;
  subject: string;
  body: string;
  cc?: string | null;
  inReplyTo?: string | null;
}): string {
  const headers: string[] = [
    `To: ${stripHeaderCrlf(opts.to)}`,
    ...(opts.cc && opts.cc.trim() ? [`Cc: ${stripHeaderCrlf(opts.cc)}`] : []),
    `Subject: ${encodeRfc2047Subject(opts.subject)}`,
    ...(opts.inReplyTo && opts.inReplyTo.trim()
      ? [`In-Reply-To: ${stripHeaderCrlf(opts.inReplyTo)}`]
      : []),
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
  ];
  const rawMime = `${headers.join("\r\n")}\r\n\r\n${opts.body.replace(/\r?\n/g, "\r\n")}`;
  return base64UrlEncode(new TextEncoder().encode(rawMime));
}

export async function listGmailInboxSummaries(opts: {
  db: ExternalVaultDatabase;
  userId: string;
  query?: string;
  maxResults?: number;
  connectionId?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<GmailListResult> {
  const token = await resolveProviderAccessToken({
    db: opts.db,
    userId: opts.userId,
    provider: "gmail",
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
  const q = (opts.query ?? "in:inbox is:unread").trim() || "in:inbox";
  const listUrl = new URL(`${GMAIL_API_BASE}/messages`);
  listUrl.searchParams.set("q", q);
  listUrl.searchParams.set("maxResults", String(maxResults));

  const listFetched = await fetchWithProviderAuth({
    token,
    url: listUrl.toString(),
    init: { method: "GET", headers: { Accept: "application/json" } },
    fetchImpl: opts.fetchImpl,
  });
  if ('error' in listFetched) {
    return { ok: false, code: "api_error", error: `Gmail request failed: ${listFetched.error}` };
  }
  const { response: listResp } = listFetched;

  if (listResp.status === 401 || listResp.status === 403) {
    return {
      ok: false,
      code: "needs_reconnect",
      error: "Gmail access expired or revoked; please reconnect.",
    };
  }
  if (!listResp.ok) {
    return { ok: false, code: "api_error", error: `Gmail list failed (HTTP ${listResp.status}).` };
  }

  const listJson = (await listResp.json().catch(() => null)) as {
    messages?: Array<{ id?: string; threadId?: string }>;
  } | null;
  const refs = (Array.isArray(listJson?.messages) ? listJson.messages : []).slice(0, maxResults);
  if (refs.length === 0) {
    return { ok: true, messages: [] };
  }

  const summaries: NormalizedInboxSummary[] = [];
  for (const ref of refs) {
    if (!ref.id) continue;
    const msgUrl = new URL(`${GMAIL_API_BASE}/messages/${encodeURIComponent(ref.id)}`);
    msgUrl.searchParams.set("format", "metadata");
    msgUrl.searchParams.append("metadataHeaders", "From");
    msgUrl.searchParams.append("metadataHeaders", "Subject");
    msgUrl.searchParams.append("metadataHeaders", "Date");

    const msgFetched = await fetchWithProviderAuth({
      token,
      url: msgUrl.toString(),
      init: { method: "GET", headers: { Accept: "application/json" } },
      fetchImpl: opts.fetchImpl,
    });
    if (!msgFetched.ok || !msgFetched.response.ok) continue;
    const { response: msgResp } = msgFetched;

    const msgJson = (await msgResp.json().catch(() => null)) as {
      id?: string;
      threadId?: string;
      snippet?: string;
      labelIds?: string[];
      payload?: { headers?: Array<{ name?: string; value?: string }> };
    } | null;
    if (!msgJson?.id) continue;

    const headers = Array.isArray(msgJson.payload?.headers) ? msgJson.payload.headers : [];
    const headerVal = (name: string): string => {
      const hit = headers.find((h) => h.name?.toLowerCase() === name.toLowerCase());
      return typeof hit?.value === "string" ? hit.value.trim() : "";
    };

    summaries.push({
      id: msgJson.id,
      threadId: msgJson.threadId ?? ref.threadId ?? null,
      from: headerVal("From").slice(0, 200) || "Unknown sender",
      subject: headerVal("Subject").slice(0, 240) || "(no subject)",
      date: headerVal("Date") || null,
      snippet: (msgJson.snippet ?? "").slice(0, 400),
      unread: Array.isArray(msgJson.labelIds) ? msgJson.labelIds.includes("UNREAD") : true,
      source: "gmail",
    });
  }

  return { ok: true, messages: summaries };
}

/**
 * Draft Executor ONLY: creates a REAL Gmail Draft in the user's Gmail Drafts
 * folder via `POST /gmail/v1/users/me/drafts`. Never sends email directly.
 */
export async function executeCreateGmailDraft(opts: {
  db: ExternalVaultDatabase;
  userId: string;
  connectionId?: string | null;
  payload: Record<string, unknown>;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; result: Record<string, unknown> } | { ok: false; error: string }> {
  const to = typeof opts.payload.to === "string"
    ? opts.payload.to.trim()
    : Array.isArray(opts.payload.to)
      ? opts.payload.to.filter((s): s is string => typeof s === "string").join(", ").trim()
      : "";
  const subject = typeof opts.payload.subject === "string" ? opts.payload.subject.trim() : "";
  const body = typeof opts.payload.body === "string" ? opts.payload.body.trim() : "";

  if (!to || !subject || !body) {
    return { ok: false, error: "Gmail draft requires to, subject, and body." };
  }

  const token = await resolveProviderAccessToken({
    db: opts.db,
    userId: opts.userId,
    provider: "gmail",
    connectionId: opts.connectionId,
    fetchImpl: opts.fetchImpl,
  });
  if (token.status !== "ok") {
    return { ok: false, error: token.message };
  }

  const raw = encodeGmailRawMime({
    to,
    subject,
    body,
    cc: typeof opts.payload.cc === "string" ? opts.payload.cc : null,
    inReplyTo: typeof opts.payload.in_reply_to === "string" ? opts.payload.in_reply_to : null,
  });

  const threadId = typeof opts.payload.thread_id === "string" && opts.payload.thread_id.trim()
    ? opts.payload.thread_id.trim()
    : undefined;

  const fetched = await fetchWithProviderAuth({
    token,
    url: `${GMAIL_API_BASE}/drafts`,
    init: {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        message: {
          raw,
          ...(threadId ? { threadId } : {}),
        },
      }),
    },
    fetchImpl: opts.fetchImpl,
  });
  if ('error' in fetched) {
    return { ok: false, error: `Gmail create draft request failed: ${fetched.error}` };
  }
  const { response } = fetched;

  if (!response.ok) {
    return {
      ok: false,
      error: `Gmail create draft failed (HTTP ${response.status}).`,
    };
  }

  const created = (await response.json().catch(() => ({}))) as {
    id?: string;
    message?: { id?: string; threadId?: string };
  };
  return {
    ok: true,
    result: {
      provider: "gmail",
      saved_as_draft_only: true,
      gmail_draft_id: created.id ?? null,
      message_id: created.message?.id ?? null,
      thread_id: created.message?.threadId ?? threadId ?? null,
    },
  };
}
