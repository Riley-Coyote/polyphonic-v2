import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import type {
  FigmaConnectionSummary,
  FigmaInspectionResponse,
  PublishingConnectionSummary,
  PublishingDestination,
  PublishingDraftData,
  PublishingProvider,
} from './types';

async function invokeFn<T>(
  fnName: string,
  body: Record<string, unknown>,
  opts?: { allowFalseOk?: boolean },
): Promise<T> {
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
  if (!resp) throw new Error(`Empty response from ${fnName}`);
  if (!opts?.allowFalseOk && resp.ok === false && typeof resp.error === 'string') {
    throw new Error(resp.error);
  }
  return resp;
}

export const publishingApi = {
  listDestinations: () =>
    invokeFn<{
      ok: true;
      destinations: PublishingDestination[];
      connections: PublishingConnectionSummary[];
      recent_drafts: PublishingDraftData[];
      oauth_configured: { x_publishing: boolean };
    }>('publish-dispatch', { action: 'list_destinations' }),

  upsertDestination: (payload: {
    destination_id?: string;
    provider: PublishingProvider;
    label: string;
    site_url?: string;
    ghost_admin_key?: string;
    wp_username?: string;
    wp_app_password?: string;
    repo_owner?: string;
    repo_name?: string;
    base_branch?: string;
    content_dir?: string;
    connection_id?: string;
  }) =>
    invokeFn<{ ok: true; destination: PublishingDestination }>('publish-dispatch', {
      action: 'upsert_destination',
      ...payload,
    }),

  deleteDestination: (destinationId: string) =>
    invokeFn<{ ok: true; deleted: boolean }>('publish-dispatch', {
      action: 'delete_destination',
      destination_id: destinationId,
    }),

  createDraft: (payload: Record<string, unknown>) =>
    invokeFn<{ ok: true; draft: PublishingDraftData }>('publish-dispatch', {
      action: 'create_draft',
      ...payload,
    }),

  resumeFailedThread: (draftId: string, versionHash: string) =>
    invokeFn<{ ok: boolean; draft: PublishingDraftData; error?: string }>(
      'publish-dispatch',
      {
        action: 'resume_failed_thread',
        draft_id: draftId,
        version_hash: versionHash,
      },
      { allowFalseOk: true },
    ),

  syncSubstackRss: (publicationUrl: string) =>
    invokeFn<{
      ok: true;
      feed_title: string;
      feed_url: string;
      items: Array<{ guid: string; title: string; link: string | null; published_at: string | null }>;
    }>('publish-dispatch', {
      action: 'sync_substack_rss',
      publication_url: publicationUrl,
    }),

  figmaStatus: () =>
    invokeFn<{
      ok: true;
      connection: FigmaConnectionSummary | null;
      oauth_configured: boolean;
      required_scopes: string[];
    }>('figma-context', { action: 'status' }),

  figmaInspect: (url: string, agentId = 'luca') =>
    invokeFn<{ ok: true; inspection: FigmaInspectionResponse }>('figma-context', {
      action: 'inspect_file',
      url,
      agent_id: agentId,
    }),

  figmaExportFrames: (opts: {
    fileKey: string;
    fileName: string;
    nodeIds: string[];
    rememberVisually?: boolean;
    agentId?: string;
  }) =>
    invokeFn<{
      ok: true;
      exported: Array<{
        node_id: string;
        attachment_id: string | null;
        signed_url: string | null;
        sensory_ingest: { ok: boolean; skipped?: boolean; skip_reason?: string } | null;
      }>;
    }>('figma-context', {
      action: 'export_frames',
      file_key: opts.fileKey,
      file_name: opts.fileName,
      node_ids: opts.nodeIds,
      remember_visually: opts.rememberVisually ?? true,
      agent_id: opts.agentId ?? 'luca',
    }),

  saveFigmaPat: (token: string, label = 'Figma') =>
    invokeFn<{ ok: true; connection: FigmaConnectionSummary }>('ext-connections-manage', {
      action: 'save_token',
      provider: 'figma',
      label,
      secret: { token, token_type: 'pat' },
      granted_scopes: ['file_content:read', 'file_comments:read', 'library_content:read'],
    }),

  startOAuth: (provider: 'figma' | 'x_publishing', scopes?: string[]) =>
    invokeFn<{ ok: true; bind_url: string }>('ext-oauth-start', {
      provider,
      ...(scopes ? { scopes } : {}),
      return_origin: typeof window !== 'undefined' ? window.location.origin : undefined,
    }),

  disconnectConnection: (connectionId: string) =>
    invokeFn<{ ok: true; disconnected: boolean }>('ext-connections-manage', {
      action: 'disconnect',
      connection_id: connectionId,
    }),
};
