import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import type {
  GeneratePairCodeResponse,
  ListLinksResponse,
  MessagingChannelLink,
  MessagingPlatform,
  UpdateLinkInput,
} from './types';

export class MessagingChannelsApiError extends Error {
  readonly code?: string;
  readonly status?: number;

  constructor(message: string, code?: string, status?: number) {
    super(message);
    this.name = 'MessagingChannelsApiError';
    this.code = code;
    this.status = status;
  }
}

async function invokeManage<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('messaging-bridge-manage', { body });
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
    throw new MessagingChannelsApiError(message, code, status);
  }
  const payload = data as ({ ok?: boolean; error?: string; code?: string } & T) | null;
  if (!payload) {
    throw new MessagingChannelsApiError('Empty response from messaging bridge service');
  }
  if (payload.ok === false && payload.error) {
    throw new MessagingChannelsApiError(payload.error, payload.code);
  }
  return payload;
}

export const messagingChannelsApi = {
  listLinks(): Promise<ListLinksResponse> {
    return invokeManage<ListLinksResponse>({ action: 'list_links' });
  },

  generatePairCode(platform: MessagingPlatform, agentId: string): Promise<GeneratePairCodeResponse> {
    return invokeManage<GeneratePairCodeResponse>({
      action: 'generate_pair_code',
      platform,
      agent_id: agentId,
    });
  },

  updateLink(input: UpdateLinkInput): Promise<{ ok: true; link: MessagingChannelLink }> {
    return invokeManage<{ ok: true; link: MessagingChannelLink }>({
      action: 'update_link',
      ...input,
    });
  },

  pauseLink(linkId: string): Promise<{ ok: true; link: MessagingChannelLink }> {
    return invokeManage<{ ok: true; link: MessagingChannelLink }>({
      action: 'pause_link',
      link_id: linkId,
    });
  },

  resumeLink(linkId: string): Promise<{ ok: true; link: MessagingChannelLink }> {
    return invokeManage<{ ok: true; link: MessagingChannelLink }>({
      action: 'resume_link',
      link_id: linkId,
    });
  },

  revokeLink(linkId: string): Promise<{ ok: true; link: { id: string; status: string } }> {
    return invokeManage<{ ok: true; link: { id: string; status: string } }>({
      action: 'revoke_link',
      link_id: linkId,
    });
  },
};
