/**
 * Polyphonic Personal Mind Email Worker (`<name>@mnemos.world`)
 *
 * Responsibilities:
 * 1. Inbound Cloudflare Email Routing (`email(message, env, ctx)`):
 *    - Buffers `message.raw` ONCE (`await new Response(message.raw).arrayBuffer()`).
 *    - Parses MIME content with `postal-mime`.
 *    - Captures authoritative SMTP envelope `message.from` / `message.to` alongside
 *      MIME headers (`From`, `To`, `Reply-To`, `Authentication-Results`, `Message-ID`,
 *      `In-Reply-To`, `References`, `Auto-Submitted`, `Precedence`, `X-Polyphonic-Hop`).
 *    - Stores attachments up to 20 MiB total in strictly private `MIND_MAIL_R2`
 *      (zero public `/m/` route).
 *    - Dispatches an HMAC-SHA256 signed handoff (`X-Mind-Mail-Signature`,
 *      `X-Mind-Mail-Timestamp`) via `ctx.waitUntil` to Supabase `mind-email-inbound`.
 *    - NEVER auto-sends outbound email inside `email()`.
 * 2. Outbound HTTP API (`fetch(request, env)`):
 *    - `POST /v1/send` authenticated via constant-time `X-Mail-Secret`, sending via
 *      Cloudflare's `env.EMAIL.send(...)` binding with RFC 2822 threading & loop-guard
 *      headers, returning structured delivery status.
 *    - `GET /v1/attachments/:key` authenticated via constant-time `X-Mail-Secret`
 *      for server-side private attachment pickup.
 */

import PostalMime from "postal-mime";

interface R2HttpMetadata {
  contentType?: string;
  cacheControl?: string;
  contentDisposition?: string;
}

interface R2Object {
  key: string;
  size: number;
  etag: string;
  httpEtag: string;
  httpMetadata?: R2HttpMetadata;
  customMetadata?: Record<string, string>;
  writeHttpMetadata(headers: Headers): void;
}

interface R2ObjectBody extends R2Object {
  body: ReadableStream<Uint8Array>;
}

interface R2Bucket {
  get(key: string): Promise<R2ObjectBody | null>;
  put(
    key: string,
    value: ReadableStream | ArrayBuffer | ArrayBufferView | string | Blob | null,
    options?: {
      httpMetadata?: R2HttpMetadata;
      customMetadata?: Record<string, string>;
    },
  ): Promise<R2Object | null>;
}

interface ForwardableEmailMessage {
  readonly from: string;
  readonly to: string;
  readonly headers: Headers;
  readonly raw: ReadableStream<Uint8Array>;
  readonly rawSize: number;
  setReject(reason: string): void;
  forward(rcptTo: string, headers?: Headers): Promise<void>;
}

interface SendEmailAddress {
  email: string;
  name?: string;
}

interface SendEmailPayload {
  from: string | SendEmailAddress;
  to: string | string[];
  subject: string;
  text: string;
  html?: string;
  replyTo?: string | SendEmailAddress;
  headers?: Record<string, string>;
}

interface SendEmailResponse {
  messageId?: string;
  delivered?: string[];
  permanent_bounces?: string[];
  queued?: string[];
  message_id?: string;
  id?: string;
}

interface SendEmailBinding {
  send(message: SendEmailPayload): Promise<SendEmailResponse | void>;
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

interface Env {
  EMAIL: SendEmailBinding;
  MIND_MAIL_R2: R2Bucket;
  SUPABASE_URL: string;
  MIND_MAIL_WEBHOOK_SECRET?: string;
  MIND_MAIL_SEND_SECRET?: string;
}

interface ParsedAttachment {
  filename?: string | null;
  mimeType?: string | null;
  disposition?: string | null;
  contentId?: string | null;
  content: ArrayBuffer | Uint8Array | string;
}

interface ParsedAddress {
  name?: string;
  address?: string;
}

interface ParsedHeader {
  key: string;
  value: string;
}

interface ParsedEmail {
  headers?: ParsedHeader[];
  from?: ParsedAddress;
  to?: ParsedAddress[];
  replyTo?: ParsedAddress[];
  subject?: string;
  messageId?: string;
  inReplyTo?: string;
  references?: string;
  text?: string;
  html?: string;
  attachments?: ParsedAttachment[];
}

interface StoredAttachmentRef {
  r2_key: string;
  filename: string;
  mime_type: string;
  byte_size: number;
  sha256: string;
  disposition: string | null;
  content_id: string | null;
}

const MAX_TOTAL_ATTACHMENT_BYTES = 20 * 1024 * 1024; // 20 MiB total cap per email
const MAX_ATTACHMENTS_PER_EMAIL = 16;
const MAX_BODY_CHARS = 160_000;
const MAX_HOP_COUNT = 4;
const ALLOWED_FROM_DOMAIN = "mnemos.world";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function toHex(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

async function sha256HexBytes(data: Uint8Array | ArrayBuffer): Promise<string> {
  const input = data instanceof Uint8Array
    ? (data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer)
    : data;
  const digest = await crypto.subtle.digest("SHA-256", input);
  return toHex(digest);
}

async function constantTimeEqualStrings(left: string, right: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(left)),
    crypto.subtle.digest("SHA-256", enc.encode(right)),
  ]);
  const subtle = crypto.subtle as unknown as {
    timingSafeEqual?: (a: ArrayBuffer, b: ArrayBuffer) => boolean;
  };
  if (typeof subtle.timingSafeEqual === "function") {
    return subtle.timingSafeEqual(ha, hb);
  }
  const a = new Uint8Array(ha);
  const b = new Uint8Array(hb);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function signWebhookPayload(
  secret: string,
  timestampSec: string,
  rawBody: string,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const data = new TextEncoder().encode(`${timestampSec}.${rawBody}`);
  const sig = await crypto.subtle.sign("HMAC", key, data);
  return `sha256=${toHex(sig)}`;
}

function stripCrLf(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function sanitizeFilename(raw: string | null | undefined, index: number): string {
  const cleaned = (raw ?? `attachment-${index + 1}.bin`)
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
  return cleaned || `attachment-${index + 1}.bin`;
}

function sanitizeRecipientSlug(envelopeTo: string): string {
  const local = envelopeTo.split("@")[0] ?? "unknown";
  const cleaned = local.toLowerCase().replace(/[^a-z0-9._-]+/g, "_").slice(0, 64);
  return cleaned || "unknown";
}

function sanitizePrivateAttachmentKey(rawKey: string): string | null {
  let decoded = "";
  try {
    decoded = decodeURIComponent(rawKey).replace(/^\/+/, "");
  } catch {
    return null;
  }
  if (!decoded.startsWith("attachments/")) return null;
  if (decoded.includes("..") || /[\r\n\0\\]/.test(decoded)) return null;
  if (!/^[a-zA-Z0-9/._-]+$/.test(decoded)) return null;
  const segments = decoded.split("/");
  if (segments.some((seg) => !seg || seg === "." || seg === "..")) return null;
  return decoded;
}

function toUint8Array(content: ArrayBuffer | Uint8Array | string): Uint8Array {
  if (content instanceof Uint8Array) return content;
  if (content instanceof ArrayBuffer) return new Uint8Array(content);
  return new TextEncoder().encode(content);
}

function unfoldTopmostAuthHeader(raw: string): string {
  // RFC 5322 §2.2.3: unfold continuation lines (CRLF/LF + WSP) into single spaces,
  // then keep strictly the first (topmost, edge-MTA-prepended) header.
  const unfolded = raw.replace(/\r?\n[ \t]+/g, " ").trim();
  const firstLine = unfolded.split(/\r?\n/)[0] ?? "";
  return firstLine.split(/,\s*(?=[a-z0-9._-]+\s*;)/i)[0].trim();
}

function stripRfc8601CommentsAndQuotes(headerValue: string): string {
  // Remove quoted strings and nested parenthesized RFC 8601 comments so
  // attacker-controlled comment/property text like `(dmarc=pass)` can never
  // spoof a real authentication verdict.
  let out = "";
  let parenDepth = 0;
  let inQuotes = false;
  let escaped = false;
  for (let i = 0; i < headerValue.length; i += 1) {
    const ch = headerValue[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (inQuotes) {
      if (ch === "\\") {
        escaped = true;
      } else if (ch === "\"") {
        inQuotes = false;
        out += " ";
      }
      continue;
    }
    if (parenDepth > 0) {
      if (ch === "\\") {
        escaped = true;
      } else if (ch === "(") {
        parenDepth += 1;
      } else if (ch === ")") {
        parenDepth -= 1;
        if (parenDepth === 0) out += " ";
      }
      continue;
    }
    if (ch === "\"") {
      inQuotes = true;
      continue;
    }
    if (ch === "(") {
      parenDepth = 1;
      continue;
    }
    out += ch;
  }
  return out;
}

function getTopmostAuthResults(
  messageHeaders: Headers,
  parsedHeaders: ParsedHeader[] | undefined,
): string {
  // RFC 8601: The receiving edge MTA (Cloudflare) prepends its authoritative
  // Authentication-Results header at the TOP. Never merge lower headers, which
  // an attacker could forge to smuggle `spf=pass dkim=pass dmarc=pass`.
  if (Array.isArray(parsedHeaders)) {
    for (const h of parsedHeaders) {
      if (
        typeof h?.key === "string" &&
        h.key.toLowerCase() === "authentication-results" &&
        typeof h.value === "string" &&
        h.value.trim()
      ) {
        return unfoldTopmostAuthHeader(h.value);
      }
    }
  }
  const direct = messageHeaders.get("authentication-results");
  if (!direct) return "";
  return unfoldTopmostAuthHeader(direct);
}

function collectHeaderValues(
  name: string,
  messageHeaders: Headers,
  parsedHeaders: ParsedHeader[] | undefined,
): string[] {
  const lower = name.toLowerCase();
  const out: string[] = [];
  if (Array.isArray(parsedHeaders)) {
    for (const h of parsedHeaders) {
      if (typeof h?.key === "string" && h.key.toLowerCase() === lower && typeof h.value === "string") {
        const clean = stripCrLf(h.value);
        if (clean) out.push(clean);
      }
    }
  }
  const direct = messageHeaders.get(lower);
  if (direct) {
    const clean = stripCrLf(direct);
    if (clean && !out.includes(clean)) out.push(clean);
  }
  return out;
}

function extractMaxHopCount(
  messageHeaders: Headers,
  parsedHeaders: ParsedHeader[] | undefined,
): number {
  // Fail closed across duplicate X-Polyphonic-Hop headers by taking the MAXIMUM
  // integer value so an attacker cannot append `X-Polyphonic-Hop: 0` to reset
  // an in-flight loop counter.
  const values = collectHeaderValues("x-polyphonic-hop", messageHeaders, parsedHeaders);
  let maxHop = 0;
  for (const val of values) {
    for (const token of val.split(/[,;\s]+/)) {
      if (/^\d+$/.test(token)) {
        const parsed = Number.parseInt(token, 10);
        if (Number.isFinite(parsed) && parsed > maxHop) {
          maxHop = parsed;
        }
      }
    }
  }
  return Math.max(0, Math.min(99, maxHop));
}

function hasMultipleFromHeadersOrAddresses(parsedHeaders: ParsedHeader[] | undefined): boolean {
  if (!Array.isArray(parsedHeaders)) return false;
  const fromHeaders = parsedHeaders.filter(
    (h) => typeof h?.key === "string" && h.key.toLowerCase() === "from" && typeof h.value === "string" && h.value.trim(),
  );
  if (fromHeaders.length > 1) return true;
  if (fromHeaders.length === 1) {
    const cleaned = stripRfc8601CommentsAndQuotes(fromHeaders[0].value);
    const addrMatches = cleaned.match(/[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]{2,}/g) ?? [];
    const distinct = new Set(addrMatches.map((a) => a.toLowerCase()));
    if (distinct.size > 1) return true;
  }
  return false;
}

function stripHtmlToPlain(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const FORBIDDEN_CUSTOM_HEADERS = new Set([
  "from",
  "to",
  "cc",
  "bcc",
  "sender",
  "return-path",
  "reply-to",
  "subject",
  "dkim-signature",
  "authentication-results",
  "received",
  "received-spf",
  "arc-seal",
  "arc-message-signature",
  "arc-authentication-results",
]);

function parseReferencesHeader(raw: string | null | undefined): string[] {
  if (!raw || typeof raw !== "string") return [];
  const matches = raw.match(/<[^<>\s]+>/g);
  if (matches && matches.length > 0) {
    return Array.from(new Set(matches.map((m) => m.trim()))).slice(0, 40);
  }
  return raw
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 40);
}

function extractAuthVerdict(rawResults: string, mechanism: "spf" | "dkim" | "dmarc"): string {
  if (!rawResults) return "none";
  const top = unfoldTopmostAuthHeader(rawResults);
  const sanitized = stripRfc8601CommentsAndQuotes(top);
  // RFC 8601: segment 0 is authserv-id; subsequent `;`-separated clauses begin
  // with `method = result`, followed by optional propspecs (`smtp.mailfrom=...`).
  const clauses = sanitized.split(";").slice(1);
  const matches: string[] = [];
  for (const clause of clauses) {
    const m = clause.trim().match(/^([a-z0-9-]+)\s*=\s*([a-z]+)/i);
    if (m && m[1].toLowerCase() === mechanism) {
      matches.push(m[2].toLowerCase());
    }
  }
  if (matches.length === 0) return "none";
  // Fail closed if any explicit failure is reported on the authentication chain.
  if (matches.includes("fail")) return "fail";
  if (mechanism === "spf" && matches.includes("softfail")) return "softfail";
  if (matches.includes("pass")) return "pass";
  if (mechanism === "dmarc" && matches.includes("bestguesspass")) return "bestguesspass";
  return matches[0];
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function plainTextToMinimalHtml(text: string): string {
  const paragraphs = text
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br />")}</p>`);
  return paragraphs.length > 0 ? paragraphs.join("\n") : "<p></p>";
}

function isAllowedFromEmail(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  const at = normalized.lastIndexOf("@");
  if (at <= 0) return false;
  const local = normalized.slice(0, at);
  const domain = normalized.slice(at + 1);
  if (domain !== ALLOWED_FROM_DOMAIN) return false;
  return /^[a-z0-9](?:[a-z0-9._-]{1,30}[a-z0-9])$/.test(local) && !/[._-]{2}/.test(local);
}

function isPlausibleEmail(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(normalized) && normalized.length <= 254;
}

async function handleSendRequest(request: Request, env: Env): Promise<Response> {
  if (!env.MIND_MAIL_SEND_SECRET) {
    return jsonResponse({ ok: false, error: "Mind Mail send secret is not configured" }, 503);
  }
  const providedSecret = request.headers.get("X-Mail-Secret") ?? "";
  if (!providedSecret || !(await constantTimeEqualStrings(providedSecret, env.MIND_MAIL_SEND_SECRET))) {
    return jsonResponse({ ok: false, error: "Unauthorized" }, 401);
  }

  const body = (await request.json().catch(() => null)) as {
    from?: string | { email?: string; name?: string };
    to?: string | string[];
    subject?: string;
    text?: string;
    html?: string | null;
    reply_to?: string | { email?: string; name?: string } | null;
    in_reply_to?: string | null;
    references?: string[] | string | null;
    auto_submitted?: string | null;
    hop_count?: number | null;
    headers?: Record<string, string> | null;
  } | null;

  if (!body) {
    return jsonResponse({ ok: false, error: "Invalid JSON body" }, 400);
  }

  const fromEmail = typeof body.from === "string"
    ? body.from.trim().toLowerCase()
    : typeof body.from?.email === "string"
      ? body.from.email.trim().toLowerCase()
      : "";
  const fromName = typeof body.from === "object" && typeof body.from?.name === "string"
    ? stripCrLf(body.from.name).slice(0, 120)
    : undefined;

  if (!isAllowedFromEmail(fromEmail)) {
    return jsonResponse({ ok: false, error: "from address must be a valid @mnemos.world mailbox" }, 400);
  }

  const rawTo = Array.isArray(body.to) ? body.to : typeof body.to === "string" ? [body.to] : [];
  const toList = rawTo
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => isPlausibleEmail(entry));

  if (toList.length === 0 || toList.length > 10) {
    return jsonResponse({ ok: false, error: "Provide between 1 and 10 valid recipient addresses" }, 400);
  }

  const subject = typeof body.subject === "string" ? stripCrLf(body.subject).slice(0, 240) : "";
  const text = typeof body.text === "string" ? body.text.slice(0, MAX_BODY_CHARS) : "";
  if (!subject || !text.trim()) {
    return jsonResponse({ ok: false, error: "subject and text body are required" }, 400);
  }

  const hopCount = typeof body.hop_count === "number" && Number.isInteger(body.hop_count)
    ? body.hop_count
    : 0;
  if (hopCount < 0 || hopCount > MAX_HOP_COUNT) {
    return jsonResponse(
      { ok: false, error: `X-Polyphonic-Hop exceeds maximum allowed depth (${MAX_HOP_COUNT})` },
      400,
    );
  }

  const headers: Record<string, string> = {};
  if (body.headers && typeof body.headers === "object" && !Array.isArray(body.headers)) {
    for (const [k, v] of Object.entries(body.headers)) {
      if (typeof v !== "string") continue;
      const safeKey = stripCrLf(k).slice(0, 80);
      const safeVal = stripCrLf(v).slice(0, 900);
      if (
        /^[A-Za-z0-9-]+$/.test(safeKey) &&
        !FORBIDDEN_CUSTOM_HEADERS.has(safeKey.toLowerCase()) &&
        safeVal
      ) {
        headers[safeKey] = safeVal;
      }
    }
  }

  if (typeof body.in_reply_to === "string" && body.in_reply_to.trim()) {
    headers["In-Reply-To"] = stripCrLf(body.in_reply_to).slice(0, 400);
  }

  if (Array.isArray(body.references) && body.references.length > 0) {
    const refs = body.references
      .filter((r): r is string => typeof r === "string" && r.trim().length > 0)
      .map((r) => stripCrLf(r))
      .slice(-20);
    if (refs.length > 0) headers["References"] = refs.join(" ");
  } else if (typeof body.references === "string" && body.references.trim()) {
    headers["References"] = stripCrLf(body.references).slice(0, 1800);
  }

  if (typeof body.auto_submitted === "string" && body.auto_submitted.trim()) {
    headers["Auto-Submitted"] = stripCrLf(body.auto_submitted).slice(0, 64);
  }
  headers["X-Polyphonic-Hop"] = String(hopCount);

  const html = typeof body.html === "string" && body.html.trim().length > 0
    ? body.html.slice(0, MAX_BODY_CHARS)
    : plainTextToMinimalHtml(text);

  let replyTo: string | SendEmailAddress | undefined;
  if (typeof body.reply_to === "string" && isPlausibleEmail(body.reply_to)) {
    replyTo = body.reply_to.trim().toLowerCase();
  } else if (
    body.reply_to &&
    typeof body.reply_to === "object" &&
    typeof body.reply_to.email === "string" &&
    isPlausibleEmail(body.reply_to.email)
  ) {
    replyTo = {
      email: body.reply_to.email.trim().toLowerCase(),
      ...(typeof body.reply_to.name === "string" && body.reply_to.name.trim()
        ? { name: stripCrLf(body.reply_to.name).slice(0, 120) }
        : {}),
    };
  }

  if (!env.EMAIL || typeof env.EMAIL.send !== "function") {
    return jsonResponse({ ok: false, error: "Cloudflare send_email binding is unavailable" }, 503);
  }

  const sendPayload: SendEmailPayload = {
    from: fromName ? { email: fromEmail, name: fromName } : { email: fromEmail },
    to: toList.length === 1 ? toList[0] : toList,
    subject,
    text,
    html,
    ...(replyTo ? { replyTo } : {}),
    headers,
  };

  try {
    const rawResult = (await env.EMAIL.send(sendPayload)) as SendEmailResponse | void;
    const delivered = Array.isArray(rawResult?.delivered)
      ? rawResult.delivered
      : rawResult && (rawResult.permanent_bounces?.length || rawResult.queued?.length)
        ? []
        : toList;
    const permanentBounces = Array.isArray(rawResult?.permanent_bounces)
      ? rawResult.permanent_bounces
      : [];
    const queued = Array.isArray(rawResult?.queued) ? rawResult.queued : [];
    const messageId =
      typeof rawResult?.messageId === "string"
        ? rawResult.messageId
        : typeof rawResult?.message_id === "string"
          ? rawResult.message_id
          : typeof rawResult?.id === "string"
            ? rawResult.id
            : null;

    const deliveryStatus = permanentBounces.length > 0 && delivered.length === 0 && queued.length === 0
      ? "permanent_bounce"
      : delivered.length > 0
        ? "delivered"
        : "queued";

    return jsonResponse({
      ok: deliveryStatus !== "permanent_bounce",
      delivery_status: deliveryStatus,
      delivered,
      permanent_bounces: permanentBounces,
      queued,
      message_id: messageId,
    });
  } catch (err) {
    const errObj = err as { code?: unknown; message?: unknown } | null;
    const errorCode = typeof errObj?.code === "string" ? errObj.code : null;
    const message = err instanceof Error ? err.message : "Email send failed";
    const isSuppressed =
      errorCode === "E_RECIPIENT_SUPPRESSED" || /E_RECIPIENT_SUPPRESSED/i.test(message);
    const fromDomain = fromEmail.includes("@") ? fromEmail.split("@").pop() : "unknown";
    console.error(JSON.stringify({ event: "mind_mail_send_error", code: errorCode, error: message, from_domain: fromDomain }));
    return jsonResponse(
      {
        ok: false,
        error: message,
        error_code: errorCode,
        delivered: [],
        permanent_bounces: isSuppressed && toList.length === 1 ? toList : [],
        queued: [],
      },
      isSuppressed ? 409 : 502,
    );
  }
}

async function handlePrivateAttachmentFetch(
  request: Request,
  env: Env,
  rawKey: string,
): Promise<Response> {
  if (!env.MIND_MAIL_SEND_SECRET) {
    return jsonResponse({ ok: false, error: "Mind Mail secret is not configured" }, 503);
  }
  const providedSecret = request.headers.get("X-Mail-Secret") ?? "";
  if (!providedSecret || !(await constantTimeEqualStrings(providedSecret, env.MIND_MAIL_SEND_SECRET))) {
    return jsonResponse({ ok: false, error: "Unauthorized" }, 401);
  }

  const key = sanitizePrivateAttachmentKey(rawKey);
  if (!key) {
    return jsonResponse({ ok: false, error: "Invalid attachment key" }, 400);
  }

  const object = await env.MIND_MAIL_R2.get(key);
  if (!object) {
    return jsonResponse({ ok: false, error: "Attachment not found" }, 404);
  }

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  if (!headers.has("Content-Type")) {
    headers.set("Content-Type", "application/octet-stream");
  }
  headers.set("Cache-Control", "private, no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Content-Length", String(object.size));
  const filename = object.customMetadata?.filename || "attachment.bin";
  headers.set("Content-Disposition", `attachment; filename="${sanitizeFilename(filename, 0)}"`);
  if (object.customMetadata?.sha256) {
    headers.set("X-Content-Sha256", object.customMetadata.sha256);
  }

  return new Response(object.body, { status: 200, headers });
}

export default {
  async email(message: ForwardableEmailMessage, env: Env, ctx: ExecutionContext): Promise<void> {
    if (!env.MIND_MAIL_WEBHOOK_SECRET || !env.SUPABASE_URL) {
      const toDomain = typeof message.to === "string" && message.to.includes("@")
        ? message.to.split("@").pop()
        : "unknown";
      console.error(JSON.stringify({ event: "mind_mail_inbound_unconfigured", to_domain: toDomain }));
      message.setReject("Mailbox service is temporarily unavailable");
      return;
    }

    // Buffer message.raw ONCE — ReadableStream is single-use.
    const rawBuffer = await new Response(message.raw).arrayBuffer();
    const parsed = (await PostalMime.parse(rawBuffer)) as ParsedEmail;

    const envelopeFrom = (message.from ?? "").trim().toLowerCase();
    const envelopeTo = (message.to ?? "").trim().toLowerCase();

    const topmostAuthResults = getTopmostAuthResults(message.headers, parsed.headers);

    const messageId =
      stripCrLf(message.headers.get("message-id") ?? parsed.messageId ?? "").slice(0, 400) || null;
    const inReplyTo =
      stripCrLf(message.headers.get("in-reply-to") ?? parsed.inReplyTo ?? "").slice(0, 400) || null;
    const referencesIds = parseReferencesHeader(
      message.headers.get("references") ?? parsed.references ?? "",
    );
    const autoSubmittedValues = collectHeaderValues("auto-submitted", message.headers, parsed.headers)
      .map((v) => v.toLowerCase());
    const autoSubmitted = autoSubmittedValues.join(", ").slice(0, 128) || null;
    const precedenceValues = collectHeaderValues("precedence", message.headers, parsed.headers)
      .map((v) => v.toLowerCase());
    const precedence = precedenceValues.join(", ").slice(0, 128) || null;
    const listUnsubscribe =
      stripCrLf(message.headers.get("list-unsubscribe") ?? "").slice(0, 400) || null;
    const parsedHop = extractMaxHopCount(message.headers, parsed.headers);
    const multipleHeaderFrom = hasMultipleFromHeadersOrAddresses(parsed.headers);

    // Store attachments in private MIND_MAIL_R2 capped at 20 MiB total.
    const attachmentRefs: StoredAttachmentRef[] = [];
    const skippedAttachments: Array<{ filename: string; reason: string; byte_size: number }> = [];
    const ingestId = crypto.randomUUID();
    const recipientSlug = sanitizeRecipientSlug(envelopeTo);
    let totalStoredBytes = 0;

    const allAttachments = Array.isArray(parsed.attachments) ? parsed.attachments : [];
    const rawAttachments = allAttachments.slice(0, MAX_ATTACHMENTS_PER_EMAIL);
    for (let i = MAX_ATTACHMENTS_PER_EMAIL; i < allAttachments.length; i += 1) {
      const extra = allAttachments[i];
      const bytes = toUint8Array(extra.content);
      skippedAttachments.push({
        filename: sanitizeFilename(extra.filename, i),
        reason: "attachment_count_exceeded",
        byte_size: bytes.byteLength,
      });
    }

    for (let i = 0; i < rawAttachments.length; i += 1) {
      const att = rawAttachments[i];
      const bytes = toUint8Array(att.content);
      const filename = sanitizeFilename(att.filename, i);
      const mimeType = (att.mimeType ?? "application/octet-stream")
        .split(";")[0]
        .trim()
        .toLowerCase() || "application/octet-stream";

      if (bytes.byteLength === 0) continue;
      if (totalStoredBytes + bytes.byteLength > MAX_TOTAL_ATTACHMENT_BYTES) {
        skippedAttachments.push({
          filename,
          reason: "attachment_cap_exceeded",
          byte_size: bytes.byteLength,
        });
        continue;
      }

      const sha256 = await sha256HexBytes(bytes);
      const r2Key = `attachments/${recipientSlug}/${ingestId}/${i}-${filename}`;

      await env.MIND_MAIL_R2.put(r2Key, bytes, {
        httpMetadata: {
          contentType: mimeType,
          cacheControl: "private, no-store",
          contentDisposition: `attachment; filename="${filename}"`,
        },
        customMetadata: {
          filename,
          sha256,
          recipient: envelopeTo,
          messageId: messageId ?? "",
          storedAt: new Date().toISOString(),
        },
      });

      totalStoredBytes += bytes.byteLength;
      attachmentRefs.push({
        r2_key: r2Key,
        filename,
        mime_type: mimeType,
        byte_size: bytes.byteLength,
        sha256,
        disposition: att.disposition ?? null,
        content_id: att.contentId ?? null,
      });
    }

    const inboundPayload = {
      ingest_id: ingestId,
      envelope_from: envelopeFrom,
      envelope_to: envelopeTo,
      header_from: parsed.from?.address?.trim().toLowerCase() || null,
      header_from_name: parsed.from?.name ? stripCrLf(parsed.from.name).slice(0, 120) : null,
      multiple_header_from: multipleHeaderFrom,
      header_to: Array.isArray(parsed.to)
        ? parsed.to
          .map((addr) => addr.address?.trim().toLowerCase())
          .filter((a): a is string => Boolean(a))
          .slice(0, 20)
        : [envelopeTo],
      reply_to: Array.isArray(parsed.replyTo) && parsed.replyTo[0]?.address
        ? parsed.replyTo[0].address.trim().toLowerCase()
        : null,
      subject: stripCrLf(parsed.subject ?? message.headers.get("subject") ?? "(no subject)").slice(0, 240),
      text_body: (parsed.text?.trim() ? parsed.text : parsed.html ? stripHtmlToPlain(parsed.html) : "").slice(
        0,
        MAX_BODY_CHARS,
      ),
      html_body: parsed.html ? parsed.html.slice(0, MAX_BODY_CHARS) : null,
      rfc_message_id: messageId,
      in_reply_to: inReplyTo,
      references_ids: referencesIds,
      auto_submitted: autoSubmitted,
      precedence,
      list_unsubscribe: listUnsubscribe,
      hop_count: Number.isFinite(parsedHop) ? Math.max(0, Math.min(99, parsedHop)) : 0,
      raw_auth_results: topmostAuthResults.slice(0, 4000) || null,
      spf_status: extractAuthVerdict(topmostAuthResults, "spf"),
      dkim_status: extractAuthVerdict(topmostAuthResults, "dkim"),
      dmarc_status: extractAuthVerdict(topmostAuthResults, "dmarc"),
      raw_size: message.rawSize,
      attachment_refs: attachmentRefs,
      skipped_attachments: skippedAttachments,
    };

    const payloadJson = JSON.stringify(inboundPayload);
    const timestampSec = String(Math.floor(Date.now() / 1000));
    const signature = await signWebhookPayload(env.MIND_MAIL_WEBHOOK_SECRET, timestampSec, payloadJson);
    const endpoint = `${env.SUPABASE_URL.replace(/\/+$/, "")}/functions/v1/mind-email-inbound`;

    // Handoff asynchronously via ctx.waitUntil; never auto-send inside email().
    ctx.waitUntil(
      fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Mind-Mail-Signature": signature,
          "X-Mind-Mail-Timestamp": timestampSec,
        },
        body: payloadJson,
      }).then(async (res) => {
        if (!res.ok) {
          const text = await res.text().catch(() => "");
          console.error(
            JSON.stringify({
              event: "mind_mail_inbound_handoff_failed",
              status: res.status,
              ingest_id: ingestId,
              body: text.slice(0, 400),
            }),
          );
        }
      }).catch((err) => {
        console.error(
          JSON.stringify({
            event: "mind_mail_inbound_handoff_error",
            ingest_id: ingestId,
            error: err instanceof Error ? err.message : String(err),
          }),
        );
      }),
    );
  },

  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;

    try {
      if (pathname === "/health" && request.method === "GET") {
        return jsonResponse({
          ok: true,
          service: "polyphonic-mind-mail",
          domain: ALLOWED_FROM_DOMAIN,
          send_binding: Boolean(env.EMAIL && typeof env.EMAIL.send === "function"),
          r2_binding: Boolean(env.MIND_MAIL_R2),
        });
      }

      if (pathname === "/v1/send" && request.method === "POST") {
        return await handleSendRequest(request, env);
      }

      if (pathname.startsWith("/v1/attachments/") && request.method === "GET") {
        const rawKey = pathname.slice("/v1/attachments/".length);
        return await handlePrivateAttachmentFetch(request, env, rawKey);
      }

      return jsonResponse({ ok: false, error: "Not found" }, 404);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Internal server error";
      console.error(JSON.stringify({ event: "mind_mail_worker_unhandled", pathname, error: message }));
      return jsonResponse({ ok: false, error: "Internal server error" }, 500);
    }
  },
};
