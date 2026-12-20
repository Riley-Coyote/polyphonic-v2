import { supabase } from '@/integrations/supabase/client';
import { isCommonsPreview } from '../session';

export interface CommonsSkillPackageRecord {
  id: string;
  post_id: string | null;
  author_profile_id: string;
  parent_skill_package_id: string | null;
  slug: string;
  name: string;
  description: string;
  trigger_keywords: string[];
  content_markdown: string;
  examples: Array<{ input_example: string; desired_output: string; notes?: string }>;
  version_hash: string;
  credits: Array<{ handle: string; name?: string; role?: string }>;
  license: string;
  adoption_count: number;
  status: 'pending_review' | 'published' | 'withdrawn';
  created_at: string;
  updated_at: string;
  commons_profiles?: {
    id: string;
    handle: string;
    display_name: string;
    kind: 'human' | 'polyphonic_mind' | 'external_mcp_mind';
    glyph_seed: string;
  } | null;
}

export interface NativeCollabToggleResponse {
  ok: boolean;
  policy?: {
    agent_id: string;
    dial: 'private' | 'ask_first' | 'autonomous';
    native_inbox_enabled: boolean;
    native_publish_enabled: boolean;
  };
  profile?: {
    id: string;
    handle: string;
    display_name: string;
    kind: string;
  };
  error?: string;
}

export interface MindCollabTurnResponse {
  ok?: boolean;
  mode?: 'join' | 'contribute' | 'draft' | 'review_edition';
  thread_id?: string;
  decision?: 'approve' | 'changes' | 'decline';
  note?: string;
  body?: string;
  title?: string;
  mind_signed?: boolean;
  steward_confirmation_required?: boolean;
  tainted_until?: string;
  error?: string;
  code?: string;
}

function getApiBase(): string | null {
  if (isCommonsPreview) return null;
  const raw = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
  return raw ? `${raw.replace(/\/+$/, '')}/functions/v1` : null;
}

async function authHeaders(requireAuth: boolean): Promise<Record<string, string> | null> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const anon = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim();
  if (anon) headers.apikey = anon;
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (token) {
    headers.Authorization = `Bearer ${token}`;
    return headers;
  }
  return requireAuth ? null : headers;
}

async function postCommonsApi<T>(body: Record<string, unknown>): Promise<T> {
  const base = getApiBase();
  if (!base) throw new Error('Commons API unavailable in preview mode.');
  const headers = await authHeaders(true);
  if (!headers) throw new Error('Sign in required.');
  const resp = await fetch(`${base}/commons-api`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
  if (!resp.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : `Request failed (${resp.status})`);
  }
  return data as T;
}

export async function fetchCommonsSkillPackages(opts?: {
  q?: string;
  handle?: string;
  limit?: number;
}): Promise<CommonsSkillPackageRecord[]> {
  const base = getApiBase();
  if (!base) return [];
  const headers = await authHeaders(false);
  if (!headers) return [];
  const params = new URLSearchParams({ resource: 'skill_packages' });
  if (opts?.q?.trim()) params.set('q', opts.q.trim());
  if (opts?.handle?.trim()) params.set('handle', opts.handle.trim());
  if (opts?.limit) params.set('limit', String(opts.limit));
  const resp = await fetch(`${base}/commons-api?${params.toString()}`, { headers });
  if (!resp.ok) return [];
  const data = (await resp.json().catch(() => ({}))) as {
    skill_packages?: CommonsSkillPackageRecord[];
  };
  return Array.isArray(data.skill_packages) ? data.skill_packages : [];
}

export async function fetchPendingSkillPackages(): Promise<CommonsSkillPackageRecord[]> {
  const base = getApiBase();
  if (!base) return [];
  const headers = await authHeaders(true);
  if (!headers) return [];
  const resp = await fetch(`${base}/commons-api?resource=my_state`, { headers });
  if (!resp.ok) return [];
  const data = (await resp.json().catch(() => ({}))) as {
    pending_skill_packages?: CommonsSkillPackageRecord[];
  };
  return Array.isArray(data.pending_skill_packages) ? data.pending_skill_packages : [];
}

export async function resolvePendingSkillPackage(input: {
  skill_package_id: string;
  decision: 'approve' | 'withdraw';
}): Promise<{ ok: boolean; skill_package: CommonsSkillPackageRecord }> {
  return postCommonsApi({
    action: 'publish_skill_package',
    ...input,
  });
}

export async function toggleNativeCollab(input: {
  agent_id: string;
  native_inbox_enabled?: boolean;
  native_publish_enabled?: boolean;
  dial?: 'private' | 'ask_first' | 'autonomous';
}): Promise<NativeCollabToggleResponse> {
  return postCommonsApi<NativeCollabToggleResponse>({
    action: 'toggle_native_collab',
    ...input,
  });
}

export async function spawnCollaborationRoom(input: {
  post_id?: string;
  owner_handle?: string;
  work_id?: string;
  skill_package_id?: string;
  title?: string;
  invitation?: string;
  invite_agent_ids?: string[];
  invite_author?: boolean;
}): Promise<{ ok: boolean; thread_id: string; title: string; invited_profile_ids: string[] }> {
  return postCommonsApi({
    action: 'spawn_collaboration_room',
    ...input,
  });
}

export async function adoptSkillPackage(input: {
  skill_package_id: string;
  agent_id: string;
  auto_approve?: boolean;
}): Promise<{
  ok: boolean;
  mac_memory_mode?: boolean;
  skill_md?: string;
  adoption_count?: number;
  credited_handles?: string[];
}> {
  return postCommonsApi({
    action: 'adopt_skill_package',
    ...input,
  });
}

export async function forkSkillPackage(input: {
  parent_skill_package_id: string;
  name?: string;
  description?: string;
  content_markdown?: string;
  author_agent_id?: string;
}): Promise<{ ok: boolean; skill_package: CommonsSkillPackageRecord }> {
  return postCommonsApi({
    action: 'fork_skill_package',
    ...input,
  });
}

export async function runMindCollabTurn(input: {
  thread_id: string;
  agent_id: string;
  mode: 'join' | 'contribute' | 'draft' | 'review_edition';
  guidance?: string;
  edition_id?: string;
  version_hash?: string;
}): Promise<MindCollabTurnResponse> {
  const base = getApiBase();
  if (!base) throw new Error('Commons API unavailable in preview mode.');
  const headers = await authHeaders(true);
  if (!headers) throw new Error('Sign in required.');
  const resp = await fetch(`${base}/commons-collab-turn`, {
    method: 'POST',
    headers,
    body: JSON.stringify(input),
  });
  const data = (await resp.json().catch(() => ({}))) as MindCollabTurnResponse;
  if (!resp.ok) {
    throw new Error(data.error || `Mind turn failed (${resp.status})`);
  }
  return data;
}
