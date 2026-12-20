import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';

export interface PersonalCaptureTokenSummary {
  id: string;
  user_id: string;
  agent_id: string;
  label: string;
  token_prefix: string;
  scopes: string[];
  allow_quick_ask: boolean;
  usage_count: number;
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface QuickCaptureItemSummary {
  id: string;
  user_id: string;
  agent_id: string;
  token_id: string | null;
  mode: 'capture' | 'ask';
  text_body: string | null;
  source_url: string | null;
  tags: string[];
  attachment_id: string | null;
  sensory_memory_id: string | null;
  engram_id: string | null;
  local_sync_status: 'none' | 'pending_mac' | 'synced';
  reply_text: string | null;
  created_at: string;
}

export class CaptureTokensApiError extends Error {
  readonly code?: string;
  readonly status?: number;

  constructor(message: string, code?: string, status?: number) {
    super(message);
    this.name = 'CaptureTokensApiError';
    this.code = code;
    this.status = status;
  }
}

async function invokeCaptureTokens<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('capture-tokens-manage', { body });
  if (error) {
    let message = error.message;
    let code: string | undefined;
    let status: number | undefined;
    if (error instanceof FunctionsHttpError) {
      status = error.context.status;
      const parsed = (await error.context.json().catch(() => null)) as
        | { error?: string; code?: string }
        | null;
      if (parsed?.error) message = parsed.error;
      if (parsed?.code) code = parsed.code;
    }
    throw new CaptureTokensApiError(message, code, status);
  }
  const parsed = data as ({ ok?: boolean; error?: string; code?: string } & T) | null;
  if (!parsed) throw new CaptureTokensApiError('Empty response from capture key service.');
  if (parsed.ok === false && parsed.error) {
    throw new CaptureTokensApiError(parsed.error, parsed.code);
  }
  return parsed;
}

export async function listCaptureTokens(): Promise<{
  tokens: PersonalCaptureTokenSummary[];
  quickCaptureUrl: string;
}> {
  const res = await invokeCaptureTokens<{
    tokens: PersonalCaptureTokenSummary[];
    quick_capture_url: string;
  }>({ action: 'list' });
  return {
    tokens: Array.isArray(res.tokens) ? res.tokens : [],
    quickCaptureUrl: res.quick_capture_url || '',
  };
}

export async function createCaptureToken(input: {
  label?: string;
  agentId?: string;
  allowQuickAsk?: boolean;
  expiresInDays?: number | null;
}): Promise<{
  token: string;
  record: PersonalCaptureTokenSummary;
  quickCaptureUrl: string;
}> {
  const res = await invokeCaptureTokens<{
    token: string;
    record: PersonalCaptureTokenSummary;
    quick_capture_url: string;
  }>({
    action: 'create',
    label: input.label,
    agent_id: input.agentId ?? 'luca',
    allow_quick_ask: input.allowQuickAsk === true,
    expires_in_days: input.expiresInDays ?? null,
  });
  return {
    token: res.token,
    record: res.record,
    quickCaptureUrl: res.quick_capture_url || '',
  };
}

export async function revokeCaptureToken(tokenId: string): Promise<PersonalCaptureTokenSummary> {
  const res = await invokeCaptureTokens<{ record: PersonalCaptureTokenSummary }>({
    action: 'revoke',
    token_id: tokenId,
  });
  return res.record;
}

export async function listRecentCaptures(limit = 12): Promise<QuickCaptureItemSummary[]> {
  const res = await invokeCaptureTokens<{ items: QuickCaptureItemSummary[] }>({
    action: 'list_recent_captures',
    limit,
  });
  return Array.isArray(res.items) ? res.items : [];
}
