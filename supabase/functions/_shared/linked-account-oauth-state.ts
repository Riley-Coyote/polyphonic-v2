/**
 * Server-signed, user-bound, single-use OAuth `state` tokens for Linked Accounts
 * (`app-user-oauth-start` / `app-user-oauth-complete`).
 *
 * Binds `userId`, `connector`, a 16-byte CSPRNG server nonce, an optional
 * client-supplied nonce digest, and a 10-minute expiration via HMAC-SHA256.
 * `app-user-oauth-complete` additionally claims the nonce atomically in
 * `public.idempotency_keys` to enforce strict single-use replay protection.
 */

import { type LinkedConnector } from "./linked-accounts-rules.ts";
import { timingSafeEqualStrings } from "./secret-compare.ts";

const STATE_TTL_MS = 10 * 60_000;
const MAX_STATE_TTL_MS = 15 * 60_000;
const DOMAIN_PREFIX = "polyphonic-linked-account-oauth-state-v1:";
const encoder = new TextEncoder();
const decoder = new TextDecoder();

interface LinkedOAuthStatePayload {
  v: 1;
  uid: string;
  c: LinkedConnector;
  n: string;
  cn?: string;
  exp: number;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function resolveSigningKey(secretOverride?: string): Promise<CryptoKey> {
  const denoEnv = (globalThis as { Deno?: { env?: { get(k: string): string | undefined } } }).Deno?.env;
  const rawSecret = (secretOverride ?? denoEnv?.get("LINKED_ACCOUNT_OAUTH_STATE_SECRET") ?? denoEnv?.get("SUPABASE_SERVICE_ROLE_KEY") ?? "").trim();
  if (!rawSecret) {
    throw new Error("OAuth state signing key is not configured");
  }
  const derived = await crypto.subtle.digest("SHA-256", encoder.encode(`${DOMAIN_PREFIX}${rawSecret}`));
  return await crypto.subtle.importKey(
    "raw",
    derived,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
}

async function signPart(encodedPayload: string, secretOverride?: string): Promise<string> {
  const key = await resolveSigningKey(secretOverride);
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(encodedPayload));
  return bytesToBase64Url(new Uint8Array(sig));
}

export async function createLinkedAccountOAuthState(
  userId: string,
  connector: LinkedConnector,
  opts: { clientNonce?: string; nowMs?: number; secretOverride?: string } = {},
): Promise<string> {
  const nonceBytes = new Uint8Array(16);
  crypto.getRandomValues(nonceBytes);
  const now = opts.nowMs ?? Date.now();
  const payload: LinkedOAuthStatePayload = {
    v: 1,
    uid: userId,
    c: connector,
    n: bytesToHex(nonceBytes),
    exp: now + STATE_TTL_MS,
  };
  if (typeof opts.clientNonce === "string" && opts.clientNonce.trim().length > 0) {
    const hash = await crypto.subtle.digest("SHA-256", encoder.encode(opts.clientNonce.trim()));
    payload.cn = bytesToHex(new Uint8Array(hash)).slice(0, 16);
  }
  const encodedPayload = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const signature = await signPart(encodedPayload, opts.secretOverride);
  return `${encodedPayload}.${signature}`;
}

export async function verifyLinkedAccountOAuthState(
  state: string,
  expectedUserId: string,
  expectedConnector: LinkedConnector,
  opts: { nowMs?: number; secretOverride?: string } = {},
): Promise<{ ok: true; nonce: string } | { ok: false; error: string }> {
  if (typeof state !== "string" || state.length < 24 || state.length > 512) {
    return { ok: false, error: "Invalid OAuth state parameter." };
  }
  const dotIdx = state.indexOf(".");
  if (dotIdx <= 0 || dotIdx !== state.lastIndexOf(".")) {
    return { ok: false, error: "Malformed OAuth state parameter." };
  }
  const encodedPayload = state.slice(0, dotIdx);
  const providedSig = state.slice(dotIdx + 1);
  if (!/^[A-Za-z0-9_-]+$/.test(encodedPayload) || !/^[A-Za-z0-9_-]+$/.test(providedSig)) {
    return { ok: false, error: "Malformed OAuth state encoding." };
  }

  let expectedSig: string;
  try {
    expectedSig = await signPart(encodedPayload, opts.secretOverride);
  } catch {
    return { ok: false, error: "OAuth state verification is unavailable." };
  }

  if (!(await timingSafeEqualStrings(providedSig, expectedSig))) {
    return { ok: false, error: "OAuth state signature verification failed." };
  }

  let payload: LinkedOAuthStatePayload;
  try {
    payload = JSON.parse(decoder.decode(base64UrlToBytes(encodedPayload))) as LinkedOAuthStatePayload;
  } catch {
    return { ok: false, error: "Invalid OAuth state payload." };
  }

  const now = opts.nowMs ?? Date.now();
  if (
    !payload ||
    payload.v !== 1 ||
    typeof payload.uid !== "string" ||
    typeof payload.c !== "string" ||
    typeof payload.n !== "string" ||
    !/^[a-f0-9]{32}$/.test(payload.n) ||
    typeof payload.exp !== "number"
  ) {
    return { ok: false, error: "Invalid OAuth state claims." };
  }

  if (payload.uid !== expectedUserId) {
    return { ok: false, error: "OAuth state does not belong to the signed-in account." };
  }
  if (payload.c !== expectedConnector) {
    return { ok: false, error: "OAuth state does not match the requested connector." };
  }
  if (payload.exp <= now || payload.exp > now + MAX_STATE_TTL_MS) {
    return { ok: false, error: "OAuth sign-in state expired. Please try connecting again." };
  }

  return { ok: true, nonce: payload.n };
}
