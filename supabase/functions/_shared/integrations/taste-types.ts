/**
 * Shared types & OAuth token refresh helper for Team G Media & Taste integrations.
 */

import {
  refreshExternalOAuthToken,
  type StoredOAuthTokenSecret,
} from "../external-vault/oauth-engine.ts";
import type {
  ExternalVaultStore,
  StoredExternalConnection,
} from "../external-vault/store.ts";

export type TasteProvider = "spotify" | "apple_music" | "youtube" | "podcast_rss";

export type TasteMediaType =
  | "track"
  | "album"
  | "playlist"
  | "video"
  | "channel"
  | "podcast_episode";

export interface NormalizedTasteItem {
  provider: TasteProvider;
  external_id: string;
  media_type: TasteMediaType;
  title: string;
  creator: string | null;
  url: string | null;
  artwork_url: string | null;
  duration_seconds: number | null;
  consumed_at: string | null;
  taste_tags: string[];
  metadata: Record<string, unknown>;
}

export interface TasteSourceRow {
  id: string;
  user_id: string;
  agent_id: string;
  connection_id: string | null;
  provider: TasteProvider;
  label: string;
  config: Record<string, unknown>;
  sync_enabled: boolean;
  last_synced_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TasteItemRow {
  id: string;
  user_id: string;
  agent_id: string;
  source_id: string;
  provider: TasteProvider;
  external_id: string;
  media_type: TasteMediaType;
  title: string;
  creator: string | null;
  url: string | null;
  artwork_url: string | null;
  duration_seconds: number | null;
  consumed_at: string | null;
  user_note: string | null;
  taste_tags: string[];
  metadata: Record<string, unknown>;
  created_at: string;
}

export function cleanText(value: unknown, maxLen: number): string {
  if (typeof value !== "string") return "";
  return value.split("\0").join("").replace(/\s+/g, " ").trim().slice(0, maxLen);
}

export function normalizeTagList(values: readonly unknown[], maxTags = 8): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of values) {
    if (typeof raw !== "string") continue;
    const tag = raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\s_-]+/g, "")
      .replace(/\s+/g, "-")
      .slice(0, 32);
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag);
    if (out.length >= maxTags) break;
  }
  return out;
}

export function normalizeIsoTimestamp(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).toISOString();
}

export function parseDurationToSeconds(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) {
    return Math.round(raw);
  }
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Plain integer/float seconds
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const n = Number(trimmed);
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
  }

  // HH:MM:SS or MM:SS
  const colonParts = trimmed.split(":");
  if ((colonParts.length === 2 || colonParts.length === 3) && colonParts.every((p) => /^\d+$/.test(p))) {
    const nums = colonParts.map((p) => Number.parseInt(p, 10));
    if (nums.length === 2) return nums[0] * 60 + nums[1];
    return nums[0] * 3600 + nums[1] * 60 + nums[2];
  }

  // ISO 8601 duration (e.g., PT1H12M30S)
  const isoMatch = trimmed.match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/i);
  if (isoMatch) {
    const days = isoMatch[1] ? Number.parseInt(isoMatch[1], 10) : 0;
    const hours = isoMatch[2] ? Number.parseInt(isoMatch[2], 10) : 0;
    const mins = isoMatch[3] ? Number.parseInt(isoMatch[3], 10) : 0;
    const secs = isoMatch[4] ? Number.parseFloat(isoMatch[4]) : 0;
    const total = days * 86400 + hours * 3600 + mins * 60 + secs;
    return Number.isFinite(total) && total >= 0 ? Math.round(total) : null;
  }

  return null;
}

/**
 * Resolves a valid OAuth access token from a Wave 0 `ExternalVaultStore` record,
 * transparently refreshing via `refreshExternalOAuthToken()` when expiring
 * within 60 seconds and a refresh token is present.
 */
export async function resolveFreshVaultAccessToken(opts: {
  store: ExternalVaultStore;
  record: StoredExternalConnection;
  fetchImpl?: typeof fetch;
  nowMs?: number;
}): Promise<{ accessToken: string; tokenType: string; record: StoredExternalConnection }> {
  let activeRecord = opts.record;
  let secret = await opts.store.credential<StoredOAuthTokenSecret & { token?: string }>(activeRecord);

  const nowMs = opts.nowMs ?? Date.now();
  const expiresAtIso = secret.expires_at ?? activeRecord.connection.expires_at;
  const expiresAtMs = expiresAtIso ? Date.parse(expiresAtIso) : NaN;
  const isExpiring = Number.isFinite(expiresAtMs) && expiresAtMs <= nowMs + 60_000;

  if (isExpiring && secret.refresh_token) {
    activeRecord = await refreshExternalOAuthToken({
      store: opts.store,
      record: activeRecord,
      fetchImpl: opts.fetchImpl,
    });
    secret = await opts.store.credential<StoredOAuthTokenSecret & { token?: string }>(activeRecord);
  }

  const token = (secret.access_token || secret.token || "").trim();
  if (!token) {
    throw new Error(`Missing access token for ${activeRecord.connection.provider}`);
  }
  return {
    accessToken: token,
    tokenType: (secret.token_type || "Bearer").trim(),
    record: activeRecord,
  };
}
