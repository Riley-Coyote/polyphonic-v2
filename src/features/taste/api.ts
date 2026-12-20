import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import type {
  TasteConnectionSummary,
  TasteDigest,
  TasteItem,
  TasteOAuthReadiness,
  TasteProvider,
  TasteSource,
} from './types';

async function invokeFn<T>(fnName: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(fnName, { body });
  if (error) {
    let message = error.message;
    if (error instanceof FunctionsHttpError) {
      const payload = await error.context.json().catch(() => null);
      if (payload && typeof payload.error === 'string') {
        message = payload.error;
      }
    }
    throw new Error(message);
  }
  const resp = data as (T & { ok?: boolean; error?: string }) | null;
  if (!resp) {
    throw new Error(`Empty response from ${fnName}`);
  }
  if (resp.ok === false && typeof resp.error === 'string') {
    throw new Error(resp.error);
  }
  return resp;
}

export const tasteApi = {
  listSources: () =>
    invokeFn<{
      ok: true;
      sources: TasteSource[];
      connections: TasteConnectionSummary[];
      oauth_configured: TasteOAuthReadiness;
    }>('taste-sync', { action: 'list_sources' }),

  listItems: (opts?: { provider?: TasteProvider; limit?: number }) =>
    invokeFn<{ ok: true; items: TasteItem[] }>('taste-sync', {
      action: 'list_items',
      ...(opts?.provider ? { provider: opts.provider } : {}),
      limit: opts?.limit ?? 40,
    }),

  addPodcastRss: (opts: { feedUrl?: string; opmlXml?: string; label?: string; agentId?: string }) =>
    invokeFn<{
      ok: true;
      source?: TasteSource;
      sources?: TasteSource[];
      synced_count?: number;
      imported_count?: number;
      skipped_unsafe?: number;
      feed_title?: string;
    }>('taste-sync', {
      action: 'add_podcast_rss',
      ...(opts.feedUrl ? { feed_url: opts.feedUrl } : {}),
      ...(opts.opmlXml ? { opml_xml: opts.opmlXml } : {}),
      ...(opts.label ? { label: opts.label } : {}),
      agent_id: opts.agentId ?? 'luca',
    }),

  importAppleMusic: (opts: {
    content?: string;
    format?: 'auto' | 'xml' | 'csv';
    musicUserToken?: string;
    label?: string;
    agentId?: string;
  }) =>
    invokeFn<{
      ok: true;
      source?: TasteSource | null;
      imported_count?: number;
      format?: 'xml' | 'csv';
      mode?: string;
    }>('taste-sync', {
      action: 'import_apple_music',
      ...(opts.content ? { content: opts.content, format: opts.format ?? 'auto' } : {}),
      ...(opts.musicUserToken ? { music_user_token: opts.musicUserToken } : {}),
      ...(opts.label ? { label: opts.label } : {}),
      agent_id: opts.agentId ?? 'luca',
    }),

  lookupYouTubeUrl: (url: string, agentId = 'luca') =>
    invokeFn<{ ok: true; source: TasteSource; item: TasteItem }>('taste-sync', {
      action: 'lookup_youtube_url',
      url,
      agent_id: agentId,
    }),

  syncSource: (opts: { sourceId?: string; provider?: TasteProvider; agentId?: string }) =>
    invokeFn<{ ok: true; source_id: string; synced_count: number; warnings: string[] }>('taste-sync', {
      action: 'sync_source',
      ...(opts.sourceId ? { source_id: opts.sourceId } : {}),
      ...(opts.provider ? { provider: opts.provider } : {}),
      agent_id: opts.agentId ?? 'luca',
    }),

  addNote: (itemId: string, userNote: string, tasteTags?: string[]) =>
    invokeFn<{ ok: true; item: TasteItem }>('taste-sync', {
      action: 'add_note',
      item_id: itemId,
      user_note: userNote,
      ...(tasteTags ? { taste_tags: tasteTags } : {}),
    }),

  deleteSource: (sourceId: string) =>
    invokeFn<{ ok: true; deleted: boolean; source_id: string }>('taste-sync', {
      action: 'delete_source',
      source_id: sourceId,
    }),

  synthesizeDigest: (opts?: { agentId?: string; persistToMemory?: boolean }) =>
    invokeFn<{ ok: true; digest: TasteDigest }>('taste-sync', {
      action: 'synthesize_taste_digest',
      agent_id: opts?.agentId ?? 'luca',
      persist_to_memory: opts?.persistToMemory ?? true,
    }),

  startOAuth: (provider: 'spotify' | 'youtube', scopes: string[]) =>
    invokeFn<{ ok: true; bind_url: string; connection_id: string }>('ext-oauth-start', {
      provider,
      scopes,
      return_origin: typeof window !== 'undefined' ? window.location.origin : undefined,
    }),

  disconnectVaultConnection: (connectionId: string) =>
    invokeFn<{ ok: true; disconnected: boolean }>('ext-connections-manage', {
      action: 'disconnect',
      connection_id: connectionId,
    }),
};
