import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import type { ExternalDraftCardData } from '@/components/drafts/ExternalDraftCard';

export interface RhythmPreferences {
  user_id?: string;
  agent_id: string;
  morning_enabled: boolean;
  morning_hour: number;
  evening_enabled: boolean;
  evening_hour: number;
  timezone: string;
  ics_feed_urls: string[];
  include_calendar: boolean;
  include_mail: boolean;
  include_tasks: boolean;
  updated_at?: string;
}

export interface RhythmConnection {
  id: string;
  provider: string;
  label: string;
  account_handle: string | null;
  workspace_id: string | null;
  status: string;
  granted_scopes: string[];
  expires_at: string | null;
  last_synced_at: string | null;
  last_error: string | null;
}

export interface RhythmPairedDevice {
  id: string;
  name?: string | null;
  status: string;
  last_seen_at?: string | null;
}

export interface RhythmPreferencesResponse {
  ok: boolean;
  preferences: RhythmPreferences;
  connections: RhythmConnection[];
  oauth_configured: Record<string, boolean>;
  paired_mac_devices: RhythmPairedDevice[];
}

export interface RhythmBriefRunResponse {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  error?: string;
  period?: 'morning' | 'evening';
  headline?: string;
  brief?: string;
  sources_used?: string[];
  staged_drafts?: ExternalDraftCardData[];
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

export const rhythmApi = {
  getPreferences(agentId: string): Promise<RhythmPreferencesResponse> {
    return invokeFn<RhythmPreferencesResponse>('rhythm-manage', {
      action: 'get_preferences',
      agent_id: agentId,
    });
  },

  savePreferences(prefs: RhythmPreferences): Promise<{ ok: boolean; preferences: RhythmPreferences }> {
    return invokeFn('rhythm-manage', {
      action: 'save_preferences',
      ...prefs,
    });
  },

  listDrafts(agentId?: string): Promise<{ ok: boolean; drafts: ExternalDraftCardData[] }> {
    return invokeFn('rhythm-manage', {
      action: 'list_pending_drafts',
      ...(agentId ? { agent_id: agentId } : {}),
    });
  },

  runBriefNow(agentId: string, period?: 'morning' | 'evening'): Promise<RhythmBriefRunResponse> {
    return invokeFn<RhythmBriefRunResponse>('rhythm-manage', {
      action: 'run_brief_now',
      agent_id: agentId,
      ...(period ? { period } : {}),
    });
  },

  syncAppleBridge(
    kind: 'apple_calendar_sync' | 'apple_reminders_sync',
    agentId: string,
  ): Promise<{ ok: boolean; job_id?: string; code?: string; error?: string }> {
    return invokeFn('rhythm-manage', {
      action: 'sync_apple_bridge',
      kind,
      agent_id: agentId,
    });
  },

  startOAuth(provider: string): Promise<{ ok: boolean; bind_url?: string; error?: string }> {
    return invokeFn('ext-oauth-start', {
      provider,
      return_origin: window.location.origin,
    });
  },

  disconnectConnection(connectionId: string): Promise<{ ok: boolean; disconnected?: boolean }> {
    return invokeFn('ext-connections-manage', {
      action: 'disconnect',
      connection_id: connectionId,
    });
  },
};
