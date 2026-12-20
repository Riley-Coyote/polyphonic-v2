import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import type {
  CircleBundle,
  CircleCastRole,
  CirclePeerImpression,
  CirclePinnedArtifact,
  CircleProfile,
  CircleSession,
  CircleStudioPresetId,
} from './types';

async function invokeCircleManage<T>(body: Record<string, unknown>): Promise<T> {
  if (!supabase?.functions?.invoke) {
    throw new Error('Circle studio service is unavailable in this environment.');
  }
  const { data, error } = await supabase.functions.invoke('circle-session-manage', { body });
  if (error) {
    if (error instanceof FunctionsHttpError) {
      try {
        const parsed = (await error.context.json()) as { error?: string };
        if (parsed?.error) throw new Error(parsed.error);
      } catch (inner) {
        if (inner instanceof Error && inner.message && inner !== error) throw inner;
      }
    }
    throw new Error(error.message || 'Circle request failed.');
  }
  if (!data || typeof data !== 'object') {
    throw new Error('Unexpected empty response from circle service.');
  }
  const payload = data as { error?: string } & T;
  if (payload.error) throw new Error(payload.error);
  return payload;
}

export async function getCircleBundle(roomId: string): Promise<CircleBundle> {
  return await invokeCircleManage<CircleBundle>({ action: 'get_circle', room_id: roomId });
}

export async function configureCircle(input: {
  roomId: string;
  charter?: string;
  studioPreset?: CircleStudioPresetId | null;
  cadenceExpr?: string | null;
  cadenceEnabled?: boolean;
  maxCadenceTurns?: number;
  applyPresetRoles?: boolean;
}): Promise<{ ok: boolean; profile: CircleProfile; cast_roles?: CircleCastRole[] }> {
  return await invokeCircleManage({
    action: 'configure_circle',
    room_id: input.roomId,
    ...(input.charter !== undefined ? { charter: input.charter } : {}),
    ...(input.studioPreset !== undefined ? { studio_preset: input.studioPreset } : {}),
    ...(input.cadenceExpr !== undefined ? { cadence_expr: input.cadenceExpr } : {}),
    ...(input.cadenceEnabled !== undefined ? { cadence_enabled: input.cadenceEnabled } : {}),
    ...(input.maxCadenceTurns !== undefined ? { max_cadence_turns: input.maxCadenceTurns } : {}),
    ...(input.applyPresetRoles ? { apply_preset_roles: true } : {}),
  });
}

export async function saveCastRole(input: {
  roomId: string;
  ownerUserId: string;
  agentId: string;
  studioRole: string;
  stanceNote: string;
  speakingOrder: number;
}): Promise<{ ok: boolean; cast_role: CircleCastRole }> {
  return await invokeCircleManage({
    action: 'save_cast_role',
    room_id: input.roomId,
    owner_user_id: input.ownerUserId,
    agent_id: input.agentId,
    studio_role: input.studioRole,
    stance_note: input.stanceNote,
    speaking_order: input.speakingOrder,
  });
}

export async function startCircleSession(input: {
  roomId: string;
  title?: string;
  agenda?: string;
}): Promise<{ ok: boolean; session: CircleSession }> {
  return await invokeCircleManage({
    action: 'start_session',
    room_id: input.roomId,
    ...(input.title ? { title: input.title } : {}),
    ...(input.agenda ? { agenda: input.agenda } : {}),
  });
}

export async function wrapCircleSessionApi(input: {
  roomId: string;
  sessionId?: string;
}): Promise<{ ok: boolean; session: CircleSession; peer_impressions: CirclePeerImpression[]; visible_turn_count: number }> {
  return await invokeCircleManage({
    action: 'wrap_session',
    room_id: input.roomId,
    ...(input.sessionId ? { session_id: input.sessionId } : {}),
  });
}

export async function pinCircleArtifact(input: {
  roomId: string;
  title?: string;
  kind?: CirclePinnedArtifact['kind'];
  content?: string;
  excerpt?: string;
  sourceMessageId?: string;
  artifactId?: string;
  sessionId?: string;
}): Promise<{ ok: boolean; pinned_artifact: CirclePinnedArtifact }> {
  return await invokeCircleManage({
    action: 'pin_artifact',
    room_id: input.roomId,
    ...(input.title ? { title: input.title } : {}),
    ...(input.kind ? { kind: input.kind } : {}),
    ...(input.content ? { content: input.content } : {}),
    ...(input.excerpt ? { excerpt: input.excerpt } : {}),
    ...(input.sourceMessageId ? { source_message_id: input.sourceMessageId } : {}),
    ...(input.artifactId ? { artifact_id: input.artifactId } : {}),
    ...(input.sessionId ? { session_id: input.sessionId } : {}),
  });
}

export async function unpinCircleArtifact(roomId: string, pinnedId: string): Promise<{ ok: boolean; unpinned_id: string }> {
  return await invokeCircleManage({
    action: 'unpin_artifact',
    room_id: roomId,
    pinned_id: pinnedId,
  });
}
