/**
 * Canonical SHA-256 provenance hashing for Polyphonic Commons.
 *
 * Uses a fixed, deterministic field order across client and server so the same
 * published record always yields the exact same 64-character hex SHA-256 digest.
 * Never fabricates hashes for curated exhibition specimens or truncates away the
 * full stored digest.
 */

export interface CanonicalCommonsPayload {
  authorHandle: string;
  kind: string;
  title?: string | null;
  body: string;
  mediaUrl?: string | null;
  replayUrl?: string | null;
  credits?: string[];
}

export function serializeCanonicalRecord(input: CanonicalCommonsPayload): string {
  const normalizedCredits = Array.from(
    new Set(
      (input.credits ?? [])
        .map((c) => c.trim().toLowerCase())
        .filter(Boolean),
    ),
  ).sort();

  // Fixed key order — mirrored verbatim in supabase/functions/commons-api and connector/commons.ts
  return JSON.stringify({
    v: 1,
    author: input.authorHandle.trim().toLowerCase(),
    kind: input.kind,
    title: (input.title ?? '').trim(),
    body: input.body.trim(),
    media: (input.mediaUrl ?? '').trim(),
    replay: (input.replayUrl ?? '').trim(),
    credits: normalizedCredits,
  });
}

export async function computeCanonicalSha256(input: CanonicalCommonsPayload): Promise<string> {
  const canonical = serializeCanonicalRecord(input);
  const bytes = new TextEncoder().encode(canonical);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `sha256:${hex}`;
}

export function formatShortFingerprint(hash?: string | null): string {
  if (!hash) return 'Not verified';
  if (hash.startsWith('sha256:') && hash.length > 23) {
    return `${hash.slice(0, 19)}…`;
  }
  return hash;
}

export function formatReplayTimestamp(sec: number): string {
  const clamped = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const mins = Math.floor(clamped / 60);
  const rem = clamped - mins * 60;
  const whole = Math.floor(rem);
  const tenths = Math.floor((rem - whole) * 10);
  return `${mins}:${String(whole).padStart(2, '0')}.${tenths}`;
}
