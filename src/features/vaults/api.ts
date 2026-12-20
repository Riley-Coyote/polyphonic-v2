import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';

export type VaultProvider = 'obsidian' | 'notion' | 'apple_notes';
export type VaultStatus = 'connected' | 'syncing' | 'paused' | 'needs_reconnect' | 'disconnected';
export type VaultSyncMode = 'manual' | 'calm_daily' | 'on_change';

export interface KnowledgeVault {
  id: string;
  user_id: string;
  agent_id: string;
  connection_id: string | null;
  provider: VaultProvider;
  label: string;
  external_vault_id: string | null;
  sync_mode: VaultSyncMode;
  scope_config: Record<string, unknown>;
  status: VaultStatus;
  last_synced_at: string | null;
  last_sync_cursor: string | null;
  doc_count: number;
  created_at: string;
  updated_at: string;
}

export interface VaultDocumentSummary {
  id: string;
  vault_id: string;
  external_doc_id: string;
  title: string;
  path_or_folder: string | null;
  content_sha256: string;
  excerpt: string | null;
  tags: string[];
  wikilinks: string[];
  untrusted_shared: boolean;
  source_updated_at: string | null;
  synced_at: string;
  engram_ids: string[];
}

export interface PairedMacDevice {
  id: string;
  name?: string | null;
  status: string;
  last_seen_at?: string | null;
}

export interface VaultIngestResponse {
  ok: boolean;
  vault_id?: string;
  ingested?: number;
  updated?: number;
  unchanged?: number;
  skipped_locked?: number;
  capped?: boolean;
  remaining_unprocessed?: number;
  doc_count?: number;
  mac_mode?: boolean;
  engrams_created?: number;
  code?: string;
  error?: string;
}

export interface VaultListResponse {
  ok: boolean;
  vaults: KnowledgeVault[];
  paired_mac_devices: PairedMacDevice[];
  max_docs_per_sync: number;
}

export interface ExternalConnectionsListResponse {
  ok: boolean;
  connections: Array<{
    id: string;
    provider: string;
    label: string;
    account_handle: string | null;
    status: string;
    last_synced_at: string | null;
  }>;
  oauth_configured: Record<string, boolean>;
}

async function invokeFn<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body });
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
  return data as T;
}

export const vaultsApi = {
  listVaults(agentId?: string): Promise<VaultListResponse> {
    return invokeFn<VaultListResponse>('vault-ingest', {
      action: 'list_vaults',
      ...(agentId ? { agent_id: agentId } : {}),
    });
  },

  listDocuments(vaultId: string, limit = 50): Promise<{ ok: boolean; documents: VaultDocumentSummary[] }> {
    return invokeFn('vault-ingest', {
      action: 'list_documents',
      vault_id: vaultId,
      limit,
    });
  },

  ingestObsidianFiles(opts: {
    agentId: string;
    vaultId?: string;
    label?: string;
    files: Array<{ path: string; content: string; updated_at?: string }>;
  }): Promise<VaultIngestResponse> {
    return invokeFn<VaultIngestResponse>('vault-ingest', {
      action: 'ingest_obsidian',
      agent_id: opts.agentId,
      ...(opts.vaultId ? { vault_id: opts.vaultId } : {}),
      ...(opts.label ? { label: opts.label } : {}),
      files: opts.files,
    });
  },

  disconnectVault(vaultId: string, forgetMemories: boolean): Promise<{
    ok: boolean;
    vault_id: string;
    forgotten_engrams: number;
    cleared_documents: number;
    status: string;
  }> {
    return invokeFn('vault-ingest', {
      action: 'disconnect_vault',
      vault_id: vaultId,
      forget_memories: forgetMemories,
    });
  },

  triggerBridgeSync(opts: {
    provider: 'obsidian' | 'apple_notes';
    agentId: string;
    vaultId?: string;
    deviceId?: string;
  }): Promise<{ ok: boolean; job_id?: string; device_id?: string; code?: string; error?: string }> {
    return invokeFn('vault-ingest', {
      action: 'trigger_bridge_sync',
      provider: opts.provider,
      agent_id: opts.agentId,
      ...(opts.vaultId ? { vault_id: opts.vaultId } : {}),
      ...(opts.deviceId ? { device_id: opts.deviceId } : {}),
    });
  },

  syncNotion(agentId: string, vaultId?: string): Promise<VaultIngestResponse> {
    return invokeFn<VaultIngestResponse>('vault-sync-notion', {
      agent_id: agentId,
      ...(vaultId ? { vault_id: vaultId } : {}),
    });
  },

  listExternalConnections(): Promise<ExternalConnectionsListResponse> {
    return invokeFn<ExternalConnectionsListResponse>('ext-connections-manage', {
      action: 'list',
    });
  },

  startNotionOAuth(): Promise<{ ok: boolean; bind_url?: string; error?: string; code?: string }> {
    return invokeFn('ext-oauth-start', {
      provider: 'notion',
      return_origin: window.location.origin,
    });
  },
};
