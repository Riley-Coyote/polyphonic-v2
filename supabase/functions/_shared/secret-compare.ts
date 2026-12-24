/**
 * Shared constant-time secret comparison and auth helpers for Edge Functions.
 *
 * Uses WebCrypto SHA-256 + constant-time byte XOR for async comparisons (leaks
 * neither content nor length), and provides a synchronous constant-time
 * fallback for sync guards like `requireServiceRole`.
 */

const textEncoder = new TextEncoder();

/**
 * Constant-time string comparison using SHA-256 digests so differing lengths
 * cannot leak via timing side channels.
 */
export async function timingSafeEqualStrings(a: string, b: string): Promise<boolean> {
  const [digestA, digestB] = await Promise.all([
    crypto.subtle.digest("SHA-256", textEncoder.encode(a)),
    crypto.subtle.digest("SHA-256", textEncoder.encode(b)),
  ]);
  const bytesA = new Uint8Array(digestA);
  const bytesB = new Uint8Array(digestB);
  let diff = bytesA.length ^ bytesB.length;
  for (let i = 0; i < bytesA.length; i++) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

/**
 * Synchronous constant-time comparison over UTF-8 bytes without early exit.
 * Pads shorter input virtually so every index up to `max(a, b)` is visited.
 */
export function timingSafeEqualSync(a: string, b: string): boolean {
  const bytesA = textEncoder.encode(a);
  const bytesB = textEncoder.encode(b);
  const maxLen = Math.max(bytesA.length, bytesB.length);
  let diff = bytesA.length ^ bytesB.length;
  for (let i = 0; i < maxLen; i++) {
    const ba = i < bytesA.length ? bytesA[i] : 0;
    const bb = i < bytesB.length ? bytesB[i] : 0;
    diff |= ba ^ bb;
  }
  return diff === 0;
}

/**
 * Fails closed when `secret` is missing or empty, and compares a raw candidate
 * secret in constant time.
 */
export async function isValidRawSecret(
  candidate: string | null | undefined,
  secret: string | null | undefined,
): Promise<boolean> {
  const expected = typeof secret === "string" ? secret.trim() : "";
  const provided = typeof candidate === "string" ? candidate.trim() : "";
  if (!expected || !provided) return false;
  return await timingSafeEqualStrings(provided, expected);
}

/**
 * Validates an `Authorization: Bearer <token>` header against a required secret
 * using constant-time comparison. Fails closed when the secret is unset.
 */
export async function isValidBearerSecret(
  authHeader: string | null | undefined,
  secret: string | null | undefined,
): Promise<boolean> {
  const expected = typeof secret === "string" ? secret.trim() : "";
  if (!expected) return false;
  if (!authHeader || !authHeader.startsWith("Bearer ")) return false;
  const token = authHeader.slice(7).trim();
  if (!token) return false;
  return await timingSafeEqualStrings(token, expected);
}

/**
 * Validates `Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY>` in constant
 * time. Always returns `false` if `SUPABASE_SERVICE_ROLE_KEY` is missing/empty.
 */
export async function isValidServiceRoleBearer(
  authHeader: string | null | undefined,
): Promise<boolean> {
  const denoEnv = (globalThis as { Deno?: { env?: { get(k: string): string | undefined } } }).Deno?.env;
  const serviceKey = denoEnv?.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  return await isValidBearerSecret(authHeader, serviceKey);
}

/**
 * Canonical check for Supabase anonymous guest sessions.
 */
export function isAnonymousUser(user: unknown): boolean {
  const u = (user || {}) as {
    is_anonymous?: boolean;
    app_metadata?: { provider?: string; providers?: string[] };
  };
  return (
    u.is_anonymous === true ||
    u.app_metadata?.provider === "anonymous" ||
    (Array.isArray(u.app_metadata?.providers) && u.app_metadata.providers.includes("anonymous"))
  );
}
