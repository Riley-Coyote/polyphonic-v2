/**
 * External Integration Vault Cipher (Wave 0).
 *
 * Mirrors Polyphonic's `ProviderCipher` AES-GCM 256-bit authenticated
 * encryption with per-user, per-record, per-purpose AAD binding.
 * Pure Web Crypto API (works identically in Deno Edge Functions and Node/Vitest).
 */

export type ExternalVaultErrorCode =
  | "vault_invalid_request"
  | "vault_auth_required"
  | "vault_permission_required"
  | "vault_configuration_required"
  | "vault_too_large"
  | "vault_malformed"
  | "vault_unavailable"
  | "vault_not_found"
  | "vault_conflict"
  | "draft_version_mismatch";

export class ExternalVaultError extends Error {
  readonly code: ExternalVaultErrorCode;
  readonly status: number;

  constructor(code: ExternalVaultErrorCode, status = 500, message?: string) {
    super(message ?? code);
    this.name = "ExternalVaultError";
    this.code = code;
    this.status = status;
  }
}

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function assertUuid(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  ) {
    throw new ExternalVaultError("vault_invalid_request", 400, "Invalid UUID");
  }
  return value.toLowerCase();
}

export function safeLabel(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= 120
    ? value.trim()
    : fallback;
}

export function base64UrlEncode(data: Uint8Array): string {
  let out = "";
  for (const byte of data) out += String.fromCharCode(byte);
  return btoa(out).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlDecode(value: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_+/=-]+$/.test(value) || value.length > 131_072) {
    throw new ExternalVaultError("vault_configuration_required", 503, "Invalid base64 payload");
  }
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  try {
    const binary = atob(normalized + pad);
    const bytes = new Uint8Array(new ArrayBuffer(binary.length));
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    throw new ExternalVaultError("vault_configuration_required", 503, "Malformed base64 payload");
  }
}

export function randomOpaque(byteLength = 32): string {
  return base64UrlEncode(crypto.getRandomValues(new Uint8Array(byteLength)));
}

export async function hashOpaque(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return base64UrlEncode(new Uint8Array(digest));
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function constantTimeEqualStrings(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) {
    diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  }
  return diff === 0;
}

export async function generatePkcePair(): Promise<{
  verifier: string;
  challenge: string;
  method: "S256";
}> {
  const verifier = randomOpaque(48);
  const challenge = await hashOpaque(verifier);
  return { verifier, challenge, method: "S256" };
}

/**
 * Resolves the 32-byte AES-GCM vault master key from Edge Function env vars.
 * Supports dedicated `EXTERNAL_VAULT_ENCRYPTION_KEY` with fallback to
 * `PROVIDER_CREDENTIAL_ENCRYPTION_KEY` (the repo's existing AES-GCM vault key
 * used by `ProviderCipher`) so existing deployments work seamlessly.
 */
export function resolveVaultKeyFromEnv(): string {
  const denoEnv = (globalThis as { Deno?: { env?: { get(k: string): string | undefined } } }).Deno?.env;
  const key = (
    denoEnv?.get("EXTERNAL_VAULT_ENCRYPTION_KEY") ||
    denoEnv?.get("PROVIDER_CREDENTIAL_ENCRYPTION_KEY") ||
    ""
  ).trim();
  if (!key) {
    throw new ExternalVaultError(
      "vault_configuration_required",
      503,
      "External vault encryption key is not configured",
    );
  }
  return key;
}

/**
 * AES-GCM 256-bit authenticated cipher.
 *
 * AAD binds every ciphertext strictly to `polyphonic-external:v1:<purpose>:<user>:<recordId>`.
 * Attempting to decrypt a ciphertext under a different userId, recordId, or purpose
 * always fails authentication.
 */
export class ExternalVaultCipher {
  private constructor(private readonly key: CryptoKey) {}

  static async create(encodedKey: string): Promise<ExternalVaultCipher> {
    const bytes = base64UrlDecode(encodedKey);
    if (bytes.length !== 32) {
      throw new ExternalVaultError(
        "vault_configuration_required",
        503,
        "Vault encryption key must decode to exactly 32 bytes",
      );
    }
    const key = await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, [
      "encrypt",
      "decrypt",
    ]);
    return new ExternalVaultCipher(key);
  }

  async seal(
    value: unknown,
    userId: string,
    recordId: string,
    purpose = "credential",
  ): Promise<string> {
    const bytes = new TextEncoder().encode(JSON.stringify(value));
    if (bytes.length > 60_000) {
      throw new ExternalVaultError("vault_too_large", 413, "Secret payload exceeds 60 KB limit");
    }
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const additionalData = new TextEncoder().encode(
      `polyphonic-external:v1:${purpose}:${userId}:${recordId}`,
    );
    const encrypted = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData },
      this.key,
      bytes,
    );
    return `v1.${base64UrlEncode(iv)}.${base64UrlEncode(new Uint8Array(encrypted))}`;
  }

  async open<T = unknown>(
    ciphertext: string,
    userId: string,
    recordId: string,
    purpose = "credential",
  ): Promise<T> {
    try {
      const parts = ciphertext.split(".");
      if (parts.length !== 3 || parts[0] !== "v1") throw new Error("bad_envelope");
      const iv = base64UrlDecode(parts[1]);
      if (iv.length !== 12) throw new Error("bad_iv");
      const additionalData = new TextEncoder().encode(
        `polyphonic-external:v1:${purpose}:${userId}:${recordId}`,
      );
      const decrypted = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv, additionalData },
        this.key,
        base64UrlDecode(parts[2]),
      );
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(decrypted)) as T;
    } catch {
      throw new ExternalVaultError(
        "vault_permission_required",
        403,
        "Could not authenticate or decrypt vault secret",
      );
    }
  }
}
