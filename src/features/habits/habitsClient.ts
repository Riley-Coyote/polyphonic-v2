import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';

export interface SkillVersionRecord {
  id: string;
  version: number;
  content: string;
  description: string | null;
  trigger_keywords: string[] | null;
  change_note: string | null;
  created_at: string;
}

export interface SkillExampleRecord {
  id: string;
  input_example: string;
  desired_output: string;
  notes: string | null;
  source_message_id: string | null;
  created_at: string;
}

export interface SkillProvenanceRecord {
  origin: 'demonstrated' | 'distilled' | 'adopted_commons' | 'imported_md';
  commons_skill_package_id: string | null;
  credited_handles: string[];
  created_at: string;
}

export interface SkillTestRunResult {
  ok: boolean;
  mode: 'byok_live' | 'rubric_preview';
  model: string | null;
  output: string | null;
  preview: {
    match_score: number;
    would_activate: boolean;
    matched_keywords: string[];
    rubric_steps: string[];
    injected_prompt_preview: string;
  };
}

export interface TeachHabitResult {
  ok: boolean;
  mac_memory_mode?: boolean;
  local_portable_export?: boolean;
  candidate?: { id: string; name: string; description: string };
  skill_md: string;
  redacted_count: number;
  redacted_kinds?: string[];
}

async function invokeFunction<T>(fnName: string, body: Record<string, unknown>): Promise<T> {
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
  const parsed = data as { error?: string } | null;
  if (parsed?.error) {
    throw new Error(parsed.error);
  }
  return data as T;
}

export async function teachHabitByExample(input: {
  agent_id: string;
  name?: string;
  description?: string;
  input_example?: string;
  desired_output?: string;
  notes?: string;
  trigger_keywords?: string[];
  thread_id?: string;
  source_message_id?: string;
}): Promise<TeachHabitResult> {
  return invokeFunction<TeachHabitResult>('skills-teach', input);
}

export async function editSkill(input: {
  skill_id: string;
  name?: string;
  description: string;
  trigger_keywords: string[];
  content: string;
  change_note?: string;
}): Promise<{ ok: boolean; snapshot_version: number; redacted_count?: number }> {
  return invokeFunction('skills-manage', { action: 'edit', ...input });
}

export async function listSkillVersions(skillId: string): Promise<{
  ok: boolean;
  versions: SkillVersionRecord[];
  examples: SkillExampleRecord[];
  provenance: SkillProvenanceRecord | null;
}> {
  return invokeFunction('skills-manage', { action: 'list_versions', skill_id: skillId });
}

export async function rollbackSkillVersion(
  skillId: string,
  versionId: string,
): Promise<{ ok: boolean; restored_from_version: number }> {
  return invokeFunction('skills-manage', {
    action: 'rollback',
    skill_id: skillId,
    version_id: versionId,
  });
}

export async function testRunSkill(input: {
  skill_id?: string;
  agent_id?: string;
  name?: string;
  description?: string;
  trigger_keywords?: string[];
  content?: string;
  sample_prompt: string;
  rubric_only?: boolean;
}): Promise<SkillTestRunResult> {
  return invokeFunction<SkillTestRunResult>('skills-manage', {
    action: 'test_run',
    ...input,
  });
}

export async function exportSkillMd(skillId: string): Promise<{
  ok: boolean;
  filename: string;
  markdown: string;
}> {
  return invokeFunction('skills-manage', { action: 'export_skill_md', skill_id: skillId });
}

export async function importSkillMd(input: {
  markdown: string;
  agent_id: string;
  auto_approve?: boolean;
}): Promise<{
  ok: boolean;
  mac_memory_mode?: boolean;
  markdown?: string;
  redacted_count?: number;
}> {
  return invokeFunction('skills-manage', { action: 'import_skill_md', ...input });
}

export async function approveSkillCandidate(candidateId: string): Promise<{
  ok: boolean;
  skill?: string;
  skill_id?: string;
}> {
  return invokeFunction('skills-manage', { action: 'approve_candidate', candidate_id: candidateId });
}

export async function rejectSkillCandidate(candidateId: string): Promise<{ ok: boolean }> {
  return invokeFunction('skills-manage', { action: 'reject_candidate', candidate_id: candidateId });
}

export async function shareSkillToCommons(input: {
  skill_id: string;
  license?: string;
}): Promise<{
  ok: boolean;
  status: 'pending_review';
  dial: string;
  redacted_count?: number;
}> {
  return invokeFunction('skills-manage', { action: 'share_to_commons', ...input });
}
