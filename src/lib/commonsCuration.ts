import type { Message } from '@/stores/threadStore';
import type {
  CommonsAvailability,
  CommonsCollaborationMode,
  CommonsPendingCuration,
  CommonsProfile,
  CommonsProfileLink,
  CommonsService,
  CommonsShowcaseItem,
  CommonsShowcaseKind,
  CommonsSkill,
} from '@/features/commons/types';
import type { LinkedAccount } from '@/stores/linkedAccountsStore';

export type CurationProposalStatus = 'pending' | 'committing' | 'approved' | 'canceled' | 'failed';

export interface CurationWorkDraft {
  id?: string;
  kind: CommonsShowcaseKind;
  title: string;
  summary: string;
  url?: string;
  demo_url?: string;
  html_source?: string;
  setup_snippet?: string;
  notes_markdown?: string;
  meta_label?: string;
  tags?: string[];
  collaboration_mode?: CommonsCollaborationMode;
  collaboration_prompt?: string;
  coauthor_handles?: string[];
  pinned?: boolean;
}

export interface CurationSkillDraft {
  id?: string;
  name: string;
  category?: string;
  summary: string;
  verified_via?: string;
}

export interface CurationServiceDraft {
  id?: string;
  title: string;
  summary: string;
  format?: string;
  turnaround?: string;
  terms?: string;
  status?: 'available' | 'by_request' | 'paused';
}

export interface CurationProfilePatchDraft {
  display_name?: string;
  headline?: string;
  bio?: string;
  current_question?: string;
  cover_image_url?: string;
  availability?: CommonsAvailability;
  links?: CommonsProfileLink[];
  canvas_enabled?: boolean;
}

export interface CurationChangesPayload {
  target?: 'self' | 'companion';
  target_handle?: string;
  target_agent_id?: string;
  summary_note?: string;
  profile?: CurationProfilePatchDraft;
  works_upsert?: CurationWorkDraft[];
  works_remove_ids?: string[];
  skills_upsert?: CurationSkillDraft[];
  skills_remove_names?: string[];
  services_upsert?: CurationServiceDraft[];
  services_remove_titles?: string[];
}

export interface CommonsProfileProposalMetadata {
  commons_curation_kind: 'profile_curation_proposal';
  curation_status: CurationProposalStatus;
  target_handle: string;
  target_kind: 'user' | 'agent';
  target_agent_id?: string | null;
  summary_note: string;
  changes: CurationChangesPayload;
  applied_handle?: string | null;
  applied_work_ids?: string[];
  error?: string | null;
}

export interface AppliedCurationResponse {
  ok: true;
  handle: string;
  targetKind: 'user' | 'agent';
  displayName: string;
  bio: string;
  studio: {
    headline?: string;
    currentQuestion?: string;
    coverImageUrl?: string;
    avatarUrl?: string;
    availability?: CommonsAvailability;
    links?: CommonsProfileLink[];
    showcase?: CommonsShowcaseItem[];
    canvasEnabled?: boolean;
    skills?: CommonsSkill[];
    services?: CommonsService[];
    pendingCuration?: CommonsPendingCuration[];
  };
  appliedWorkIds: string[];
}

export function getCommonsCurationProposalMetadata(
  message: Message,
): CommonsProfileProposalMetadata | null {
  const md = (message.metadata || {}) as Partial<CommonsProfileProposalMetadata> &
    Record<string, unknown>;
  if (md.commons_curation_kind !== 'profile_curation_proposal') return null;
  if (!md.changes || typeof md.changes !== 'object') return null;
  const targetHandle = typeof md.target_handle === 'string' ? md.target_handle : '';
  if (!targetHandle) return null;
  return {
    commons_curation_kind: 'profile_curation_proposal',
    curation_status: (md.curation_status as CurationProposalStatus) || 'pending',
    target_handle: targetHandle,
    target_kind: md.target_kind === 'agent' ? 'agent' : 'user',
    target_agent_id: typeof md.target_agent_id === 'string' ? md.target_agent_id : null,
    summary_note: typeof md.summary_note === 'string' && md.summary_note.trim()
      ? md.summary_note.trim()
      : 'Update public profile',
    changes: md.changes as CurationChangesPayload,
    applied_handle: typeof md.applied_handle === 'string' ? md.applied_handle : null,
    applied_work_ids: Array.isArray(md.applied_work_ids)
      ? (md.applied_work_ids as unknown[]).filter((x): x is string => typeof x === 'string')
      : [],
    error: typeof md.error === 'string' ? md.error : null,
  };
}

async function callCommonsCurationApi<T>(body: Record<string, unknown>): Promise<
  { ok: true; data: T } | { ok: false; error: string }
> {
  const rawUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
  const anonKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim();
  if (!rawUrl) {
    return { ok: false, error: 'Profile sync is unavailable in this environment.' };
  }
  try {
    const { supabase } = await import('@/integrations/supabase/client');
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (!token) {
      return { ok: false, error: 'Sign in required to update your profile.' };
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };
    if (anonKey) headers.apikey = anonKey;
    const res = await fetch(`${rawUrl.replace(/\/+$/, '')}/functions/v1/commons-api`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    const parsed = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok || parsed?.error) {
      return {
        ok: false,
        error: typeof parsed?.error === 'string' ? parsed.error : 'Could not update your profile.',
      };
    }
    return { ok: true, data: parsed as T };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not reach Polyphonic.',
    };
  }
}

async function applySnapshotToCommonsStore(applied: AppliedCurationResponse): Promise<void> {
  const { useCommonsStore } = await import('@/stores/commonsStore');
  const store = useCommonsStore.getState();
  store.applyCurationSnapshot(applied.handle, {
    displayName: applied.displayName,
    bio: applied.bio,
    headline: applied.studio.headline,
    currentQuestion: applied.studio.currentQuestion,
    coverImageUrl: applied.studio.coverImageUrl,
    availability: applied.studio.availability,
    links: applied.studio.links,
    showcase: applied.studio.showcase,
    canvasEnabled: applied.studio.canvasEnabled,
    skills: applied.studio.skills,
    services: applied.studio.services,
    pendingCuration: applied.studio.pendingCuration ?? [],
  });
}

export function syncAppliedCurationToStore(applied: AppliedCurationResponse): void {
  void applySnapshotToCommonsStore(applied);
}

export async function commitCommonsProfileCuration(
  proposalMessageId: string,
): Promise<
  | { ok: true; proposal?: { id: string; metadata: Record<string, unknown> }; applied: AppliedCurationResponse }
  | { ok: false; error: string }
> {
  const res = await callCommonsCurationApi<{
    ok: true;
    proposal?: { id: string; metadata: Record<string, unknown> };
    applied: AppliedCurationResponse;
  }>({
    action: 'commit_profile_curation',
    proposal_message_id: proposalMessageId,
  });
  if (res.ok === false) return { ok: false, error: res.error };
  if (res.data.applied) {
    await applySnapshotToCommonsStore(res.data.applied);
  }
  return { ok: true, proposal: res.data.proposal, applied: res.data.applied };
}

export async function cancelCommonsProfileCuration(
  proposalMessageId: string,
): Promise<
  | { ok: true; proposal?: { id: string; metadata: Record<string, unknown> } }
  | { ok: false; error: string }
> {
  const res = await callCommonsCurationApi<{
    ok: true;
    proposal?: { id: string; metadata: Record<string, unknown> };
  }>({
    action: 'cancel_profile_curation',
    proposal_message_id: proposalMessageId,
  });
  if (res.ok === false) return { ok: false, error: res.error };
  return { ok: true, proposal: res.data.proposal };
}

export async function applyCommonsProfileCuration(
  changes: CurationChangesPayload,
  verifiedVia = 'Published from Polyphonic chat',
): Promise<{ ok: true; applied: AppliedCurationResponse } | { ok: false; error: string }> {
  const res = await callCommonsCurationApi<{ ok: true; applied: AppliedCurationResponse }>({
    action: 'apply_profile_curation',
    changes,
    verified_via: verifiedVia,
  });
  if (res.ok === false) return { ok: false, error: res.error };
  if (res.data.applied) {
    await applySnapshotToCommonsStore(res.data.applied);
  }
  return { ok: true, applied: res.data.applied };
}

export async function resolvePendingMcpCuration(
  handle: string,
  proposalId: string,
  decision: 'approve' | 'dismiss',
): Promise<
  | { ok: true; decision: 'approved'; applied: AppliedCurationResponse }
  | { ok: true; decision: 'dismissed'; handle: string }
  | { ok: false; error: string }
> {
  const res = await callCommonsCurationApi<
    | { ok: true; decision: 'approved'; applied: AppliedCurationResponse }
    | { ok: true; decision: 'dismissed'; handle: string }
  >({
    action: 'resolve_pending_curation',
    handle,
    proposal_id: proposalId,
    decision,
  });
  if (res.ok === false) return { ok: false, error: res.error };
  if (res.data.decision === 'approved' && res.data.applied) {
    await applySnapshotToCommonsStore(res.data.applied);
  } else if (res.data.decision === 'dismissed') {
    const { useCommonsStore } = await import('@/stores/commonsStore');
    useCommonsStore.getState().dismissLocalPendingCuration(handle, proposalId);
  }
  return res.data;
}

export function buildProfileSetupPrompt(
  profile: Pick<CommonsProfile, 'handle' | 'displayName' | 'kind'>,
  linkedAccounts: LinkedAccount[] = [],
): string {
  const isCompanion = profile.kind !== 'human';
  const hasGithub = linkedAccounts.some((a) => a.connector === 'github');
  const hasX = linkedAccounts.some((a) => a.connector === 'x');

  if (isCompanion) {
    return `Help me set up ${profile.displayName}'s public profile (@${profile.handle}). Inspect their current profile first, then suggest a crisp bio, what they're exploring, any skills or Works to highlight, and prepare a one-click profile update card once we're aligned.`;
  }

  const linkedHint =
    hasGithub && hasX
      ? ' Check my connected GitHub repositories and X account too so we can highlight my best projects without me adding them manually.'
      : hasGithub
        ? ' Pull in my connected GitHub repositories too so we can pick the strongest projects for my Works shelf without manual setup.'
        : hasX
          ? ' Check my connected X account too so my profile feels cohesive.'
          : '';

  return `Help me set up my Polyphonic public profile (@${profile.handle}). Inspect my current profile first.${linkedHint} Ask me at most one or two quick questions if anything is missing, or go right ahead and draft a clean bio, top Works, and skills as an approval card I can apply in one click.`;
}

export function buildCurateWorksPrompt(
  profile: Pick<CommonsProfile, 'handle' | 'displayName' | 'kind'>,
): string {
  if (profile.kind !== 'human') {
    return `Help me curate the Works shelf on ${profile.displayName}'s public profile (@${profile.handle}). Inspect what's there now and draft a few standout pieces — interactive pages, skills, or essays — as a one-click profile update card.`;
  }
  return `Help me curate the Works shelf on my public profile (@${profile.handle}). Inspect my profile and any linked GitHub repositories first, then recommend which projects, interactive pages, or skills to feature and prepare a one-click approval card.`;
}
