/**
 * Cryptographic verification & high-entropy pairing primitives for
 * Everyday Messaging Bridges (Telegram, Discord, Slack, WhatsApp).
 *
 * Pure Web Crypto API — works identically in Deno Edge Functions and Node/Vitest.
 * All webhook verifiers operate strictly on exact raw request bytes (`Uint8Array`).
 */

import type { MessagingPlatform } from "./types.ts";

export const DEFAULT_REPLAY_WINDOW_SECONDS = 300; // 5 minutes
export const PAIR_CODE_TTL_MS = 15 * 60 * 1000; // 15 minutes
export const WHATSAPP_CUSTOMER_SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000; // 24 hours

// Unambiguous Crockford-like uppercase alphabet (excludes 0, O, 1, I, L) — 31 symbols (~49.5 bits for 10 chars)
const PAIR_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const PAIR_NORMALIZED_RE = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{5}-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{5}$/;
const HEX_RE = /^[0-9a-f]+$/i;

export interface SignatureVerifyResult {
  valid: boolean;
  reason?: string;
}

/** Constant-time byte array equality that avoids early length-exit side channels. */
export function constantTimeEqualBytes(left: Uint8Array, right: Uint8Array): boolean {
  const maxLen = Math.max(left.length, right.length);
  let diff = left.length ^ right.length;
  for (let i = 0; i < maxLen; i += 1) {
    diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  }
  return diff === 0;
}

/** Constant-time UTF-8 string equality. */
export function constantTimeEqualStrings(left: string, right: string): boolean {
  const encoder = new TextEncoder();
  return constantTimeEqualBytes(encoder.encode(left), encoder.encode(right));
}

export function hexToBytes(hex: string): Uint8Array<ArrayBuffer> | null {
  const trimmed = hex.trim();
  if (!trimmed || trimmed.length % 2 !== 0 || !HEX_RE.test(trimmed)) {
    return null;
  }
  const bytes = new Uint8Array(new ArrayBuffer(trimmed.length / 2));
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = parseInt(trimmed.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function concatBytes(first: Uint8Array, second: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(first.length + second.length));
  out.set(first, 0);
  out.set(second, first.length);
  return out;
}

function readHeader(
  headers: Headers | Record<string, string | null | undefined>,
  name: string,
): string {
  if (headers instanceof Headers) {
    return (headers.get(name) ?? "").trim();
  }
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower && typeof v === "string") {
      return v.trim();
    }
  }
  return "";
}

async function computeHmacSha256Hex(secret: string, message: Uint8Array<ArrayBuffer>): Promise<string> {
  const keyBytes = new TextEncoder().encode(secret);
  const keyBuf = new Uint8Array(new ArrayBuffer(keyBytes.length));
  keyBuf.set(keyBytes);
  const key = await crypto.subtle.importKey(
    "raw",
    keyBuf,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, message);
  return bytesToHex(new Uint8Array(sig));
}

function parseTimestampWithinWindow(
  timestampHeader: string | null | undefined,
  nowMs: number,
  maxSkewSeconds: number,
): { ok: true; timestampStr: string } | { ok: false; reason: string } {
  const trimmed = (timestampHeader ?? "").trim();
  if (!trimmed || !/^\d{9,13}$/.test(trimmed)) {
    return { ok: false, reason: "missing_or_invalid_timestamp" };
  }
  const tsSeconds = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(tsSeconds)) {
    return { ok: false, reason: "invalid_timestamp" };
  }
  const nowSeconds = Math.floor(nowMs / 1000);
  if (Math.abs(nowSeconds - tsSeconds) > maxSkewSeconds) {
    return { ok: false, reason: "timestamp_outside_replay_window" };
  }
  return { ok: true, timestampStr: trimmed };
}

/**
 * Verifies Telegram's `X-Telegram-Bot-Api-Secret-Token` webhook header using
 * constant-time comparison.
 */
export function verifyTelegramSecret(
  headers: Headers | Record<string, string | null | undefined>,
  expectedSecret: string,
): SignatureVerifyResult {
  const secret = expectedSecret.trim();
  if (!secret) {
    return { valid: false, reason: "webhook_secret_not_configured" };
  }
  const provided = readHeader(headers, "X-Telegram-Bot-Api-Secret-Token");
  if (!provided) {
    return { valid: false, reason: "missing_telegram_secret_header" };
  }
  if (!constantTimeEqualStrings(provided, secret)) {
    return { valid: false, reason: "invalid_telegram_secret" };
  }
  return { valid: true };
}

/**
 * Verifies Discord Interaction Ed25519 signature (`X-Signature-Ed25519` +
 * `X-Signature-Timestamp`) over exact raw request bytes using Web Crypto Ed25519
 * with a replay timestamp guard.
 */
export async function verifyEd25519(opts: {
  publicKeyHex: string;
  signatureHex: string | null | undefined;
  timestamp: string | null | undefined;
  rawBody: Uint8Array;
  nowMs?: number;
  maxSkewSeconds?: number;
}): Promise<SignatureVerifyResult> {
  const publicKeyBytes = hexToBytes(opts.publicKeyHex);
  if (!publicKeyBytes || publicKeyBytes.length !== 32) {
    return { valid: false, reason: "invalid_discord_public_key" };
  }

  const tsCheck = parseTimestampWithinWindow(
    opts.timestamp,
    opts.nowMs ?? Date.now(),
    opts.maxSkewSeconds ?? DEFAULT_REPLAY_WINDOW_SECONDS,
  );
  if ('reason' in tsCheck) {
    return { valid: false, reason: tsCheck.reason };
  }

  const signatureBytes = hexToBytes(opts.signatureHex ?? "");
  if (!signatureBytes || signatureBytes.length !== 64) {
    return { valid: false, reason: "invalid_signature_format" };
  }

  try {
    const cryptoKey = await crypto.subtle.importKey(
      "raw",
      publicKeyBytes,
      { name: "Ed25519" },
      false,
      ["verify"],
    );
    const tsBytes = new TextEncoder().encode(tsCheck.timestampStr);
    const message = concatBytes(tsBytes, opts.rawBody);
    const ok = await crypto.subtle.verify("Ed25519", cryptoKey, signatureBytes, message);
    return ok ? { valid: true } : { valid: false, reason: "ed25519_verification_failed" };
  } catch {
    return { valid: false, reason: "ed25519_verification_error" };
  }
}

/**
 * Computes a Slack `v0=<hex>` signature for raw request bytes + timestamp.
 */
export async function computeSlackSignature(
  signingSecret: string,
  timestamp: string,
  rawBody: Uint8Array,
): Promise<string> {
  const prefix = new TextEncoder().encode(`v0:${timestamp}:`);
  const payload = concatBytes(prefix, rawBody);
  const digest = await computeHmacSha256Hex(signingSecret, payload);
  return `v0=${digest}`;
}

/**
 * Verifies Slack Events API `X-Slack-Signature` (HMAC-SHA256 on raw bytes) with
 * a strict 5-minute replay guard on `X-Slack-Request-Timestamp`.
 */
export async function verifySlackSignature(opts: {
  signingSecret: string;
  signatureHeader: string | null | undefined;
  timestampHeader: string | null | undefined;
  rawBody: Uint8Array;
  nowMs?: number;
  maxSkewSeconds?: number;
}): Promise<SignatureVerifyResult> {
  const secret = opts.signingSecret.trim();
  if (!secret) {
    return { valid: false, reason: "slack_signing_secret_not_configured" };
  }

  const tsCheck = parseTimestampWithinWindow(
    opts.timestampHeader,
    opts.nowMs ?? Date.now(),
    opts.maxSkewSeconds ?? DEFAULT_REPLAY_WINDOW_SECONDS,
  );
  if ('reason' in tsCheck) {
    return { valid: false, reason: tsCheck.reason };
  }

  const provided = (opts.signatureHeader ?? "").trim().toLowerCase();
  if (!/^v0=[0-9a-f]{64}$/.test(provided)) {
    return { valid: false, reason: "invalid_slack_signature_format" };
  }

  const expected = await computeSlackSignature(secret, tsCheck.timestampStr, opts.rawBody);
  if (!constantTimeEqualStrings(provided, expected)) {
    return { valid: false, reason: "slack_signature_mismatch" };
  }
  return { valid: true };
}

/**
 * Computes Meta WhatsApp Cloud API `sha256=<hex>` signature for raw bytes.
 */
export async function computeWhatsappSignature(
  appSecret: string,
  rawBody: Uint8Array,
): Promise<string> {
  const payload = new Uint8Array(new ArrayBuffer(rawBody.length));
  payload.set(rawBody);
  const digest = await computeHmacSha256Hex(appSecret, payload);
  return `sha256=${digest}`;
}

/**
 * Verifies Meta WhatsApp Cloud API `X-Hub-Signature-256` on exact raw bytes.
 */
export async function verifyWhatsappSignature(opts: {
  appSecret: string;
  signatureHeader: string | null | undefined;
  rawBody: Uint8Array;
}): Promise<SignatureVerifyResult> {
  const secret = opts.appSecret.trim();
  if (!secret) {
    return { valid: false, reason: "whatsapp_app_secret_not_configured" };
  }
  const provided = (opts.signatureHeader ?? "").trim().toLowerCase();
  if (!/^sha256=[0-9a-f]{64}$/.test(provided)) {
    return { valid: false, reason: "invalid_whatsapp_signature_format" };
  }
  const expected = await computeWhatsappSignature(secret, opts.rawBody);
  if (!constantTimeEqualStrings(provided, expected)) {
    return { valid: false, reason: "whatsapp_signature_mismatch" };
  }
  return { valid: true };
}

/**
 * Verifies Meta WhatsApp GET webhook subscription challenge using timing-safe comparison.
 */
export function verifyWhatsappChallenge(opts: {
  mode: string | null;
  token: string | null;
  challenge: string | null;
  expectedVerifyToken: string;
}): { valid: boolean; challenge?: string; reason?: string } {
  const expected = opts.expectedVerifyToken.trim();
  if (!expected) {
    return { valid: false, reason: "whatsapp_verify_token_not_configured" };
  }
  if (opts.mode !== "subscribe") {
    return { valid: false, reason: "invalid_hub_mode" };
  }
  if (!opts.token || !constantTimeEqualStrings(opts.token, expected)) {
    return { valid: false, reason: "verify_token_mismatch" };
  }
  if (!opts.challenge) {
    return { valid: false, reason: "missing_hub_challenge" };
  }
  return { valid: true, challenge: opts.challenge };
}

/**
 * Enforces Meta WhatsApp Cloud API's 24-hour customer-service window before
 * sending a free-form reply.
 */
export function isWithinWhatsappCustomerServiceWindow(
  lastUserMessageMs: number,
  nowMs: number = Date.now(),
): boolean {
  if (!Number.isFinite(lastUserMessageMs) || lastUserMessageMs <= 0) {
    return false;
  }
  const elapsedMs = nowMs - lastUserMessageMs;
  // Allow up to 5 minutes of clock skew in the future, and strictly <= 24 hours in the past.
  return elapsedMs >= -300_000 && elapsedMs <= WHATSAPP_CUSTOMER_SERVICE_WINDOW_MS;
}

/**
 * Generates a high-entropy 10-character pairing code formatted as `XXXXX-XXXXX`
 * using rejection sampling over Web Crypto CSPRNG (zero modulo bias).
 */
export function generatePairCode(): string {
  const chars: string[] = [];
  const limit = 256 - (256 % PAIR_ALPHABET.length); // 248
  while (chars.length < 10) {
    const buf = crypto.getRandomValues(new Uint8Array(16));
    for (const byte of buf) {
      if (byte >= limit) continue;
      chars.push(PAIR_ALPHABET[byte % PAIR_ALPHABET.length]);
      if (chars.length === 10) break;
    }
  }
  return `${chars.slice(0, 5).join("")}-${chars.slice(5).join("")}`;
}

/** Normalizes user-entered pair code to `XXXXX-XXXXX`, or returns `null` if malformed. */
export function normalizePairCode(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const compact = raw.trim().toUpperCase().replace(/[\s\u2010-\u2015\u2212-]+/g, "");
  if (compact.length !== 10) return null;
  const formatted = `${compact.slice(0, 5)}-${compact.slice(5)}`;
  return PAIR_NORMALIZED_RE.test(formatted) ? formatted : null;
}

/** Computes the SHA-256 hex digest stored in `public.messaging_pair_codes.code_hash`. */
export async function hashPairCode(normalizedCode: string): Promise<string> {
  const canonical = normalizePairCode(normalizedCode);
  if (!canonical) {
    throw new Error("Invalid pairing code format");
  }
  const bytes = new TextEncoder().encode(`polyphonic-pair:v1:${canonical}`);
  const copy = new Uint8Array(new ArrayBuffer(bytes.length));
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy);
  return bytesToHex(new Uint8Array(digest));
}

/**
 * Extracts a pairing code from inbound chat commands like:
 * - `/pair XXXXX-XXXXX`
 * - `pair XXXXX-XXXXX`
 * - `pair XXXXX XXXXX`
 * - `/pair@PolyphonicBot XXXXX-XXXXX`
 * - `<@U12345> /pair XXXXX-XXXXX`
 */
export function extractPairCommand(text: string | null | undefined): string | null {
  if (typeof text !== "string") return null;
  const cleaned = text
    .trim()
    // Strip leading Slack/Discord mentions like `<@U12345>` or `<@!12345>`
    .replace(/^(?:<@!?\w+>\s*)+/, "")
    .trim();
  const match = cleaned.match(/^\/?pair(?:@[a-zA-Z0-9_]+)?\s+([a-zA-Z0-9\s\u2010-\u2015\u2212-]{10,15})\s*$/i);
  if (!match) return null;
  return normalizePairCode(match[1]);
}

export function isValidMessagingPlatform(value: unknown): value is MessagingPlatform {
  return value === "telegram" || value === "discord" || value === "slack" || value === "whatsapp";
}
