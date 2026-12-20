import { supabase } from '@/integrations/supabase/client';
import type { SensoryMemoryItem, SensoryModality } from './types';

export interface ListSensoryMemoriesParams {
  agentId?: string;
  modalities?: SensoryModality[];
  engramId?: string;
  search?: string;
  limit?: number;
  offset?: number;
}

export interface ListSensoryMemoriesResponse {
  items: SensoryMemoryItem[];
  total: number;
  macMemoryMode: boolean;
}

export interface SignedSensoryUrl {
  url: string;
  expiresAt: string;
  ttlSeconds: number;
  variant: 'original' | 'thumbnail';
}

// Ephemeral in-memory signed URL cache (strictly session-only, never persisted
// to localStorage/sessionStorage, and dropped well before token expiry).
const ephemeralSignedUrlCache = new Map<string, { url: string; expiresAtMs: number; expiresAt: string; ttlSeconds: number; variant: 'original' | 'thumbnail' }>();

export function clearEphemeralSensoryUrlCache(): void {
  ephemeralSignedUrlCache.clear();
}

export async function listSensoryMemories(
  params: ListSensoryMemoriesParams = {},
): Promise<ListSensoryMemoriesResponse> {
  const { data, error } = await supabase.functions.invoke('sensory-memory-manage', {
    body: {
      action: 'list',
      agent_id: params.agentId,
      modalities: params.modalities && params.modalities.length > 0 ? params.modalities : undefined,
      engram_id: params.engramId,
      search: params.search?.trim() || undefined,
      limit: params.limit ?? 48,
      offset: params.offset ?? 0,
    },
  });

  if (error || !data?.ok) {
    throw new Error(data?.error || error?.message || 'Could not load visual and audio memories');
  }

  return {
    items: Array.isArray(data.items) ? (data.items as SensoryMemoryItem[]) : [],
    total: typeof data.total === 'number' ? data.total : 0,
    macMemoryMode: data.mac_memory_mode === true,
  };
}

export async function signSensoryMemoryUrl(
  sensoryMemoryId: string,
  variant: 'original' | 'thumbnail' = 'original',
): Promise<SignedSensoryUrl> {
  const cacheKey = `${sensoryMemoryId}:${variant}`;
  const cached = ephemeralSignedUrlCache.get(cacheKey);
  if (cached && cached.expiresAtMs - 30_000 > Date.now()) {
    return {
      url: cached.url,
      expiresAt: cached.expiresAt,
      ttlSeconds: cached.ttlSeconds,
      variant: cached.variant,
    };
  }

  const { data, error } = await supabase.functions.invoke('sensory-memory-manage', {
    body: {
      action: 'sign_url',
      sensory_memory_id: sensoryMemoryId,
      variant,
    },
  });

  if (error || !data?.ok || typeof data.url !== 'string') {
    throw new Error(data?.error || error?.message || 'Could not load media preview');
  }

  const expiresAt = typeof data.expires_at === 'string'
    ? data.expires_at
    : new Date(Date.now() + 300_000).toISOString();
  const ttlSeconds = typeof data.ttl_seconds === 'number' ? data.ttl_seconds : 600;
  const resolvedVariant = data.variant === 'thumbnail' ? 'thumbnail' : 'original';

  ephemeralSignedUrlCache.set(cacheKey, {
    url: data.url,
    expiresAtMs: Date.parse(expiresAt) || Date.now() + 300_000,
    expiresAt,
    ttlSeconds,
    variant: resolvedVariant,
  });

  return {
    url: data.url,
    expiresAt,
    ttlSeconds,
    variant: resolvedVariant,
  };
}

export async function deleteSensoryMemory(sensoryMemoryId: string): Promise<void> {
  const { data, error } = await supabase.functions.invoke('sensory-memory-manage', {
    body: {
      action: 'delete',
      sensory_memory_id: sensoryMemoryId,
    },
  });
  if (error || !data?.ok) {
    throw new Error(data?.error || error?.message || 'Could not delete sensory memory');
  }
  ephemeralSignedUrlCache.delete(`${sensoryMemoryId}:original`);
  ephemeralSignedUrlCache.delete(`${sensoryMemoryId}:thumbnail`);
}

export async function recordVoiceNoteMemory(params: {
  attachmentId: string;
  agentId: string;
  threadId?: string | null;
  durationSeconds?: number | null;
  caption?: string | null;
}): Promise<{ ok: boolean; skipped?: boolean; skip_reason?: string; sensory_memory_id?: string | null; error?: string }> {
  const { data, error } = await supabase.functions.invoke('sensory-memory-manage', {
    body: {
      action: 'record_voice_note_memory',
      attachment_id: params.attachmentId,
      agent_id: params.agentId,
      thread_id: params.threadId ?? undefined,
      duration_seconds: params.durationSeconds ?? undefined,
      caption: params.caption ?? undefined,
    },
  });
  if (error || !data) {
    throw new Error(error?.message || 'Could not save voice note memory');
  }
  return data;
}
