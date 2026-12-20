import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import type { CraftKind, CraftListResponse, CraftProject } from './types';

async function invokeCraftManage<T>(body: Record<string, unknown>): Promise<T> {
  if (!supabase?.functions?.invoke) {
    throw new Error('Craft service is unavailable in this environment.');
  }
  const { data, error } = await supabase.functions.invoke('craft-manage', { body });
  if (error) {
    if (error instanceof FunctionsHttpError) {
      try {
        const parsed = (await error.context.json()) as { error?: string };
        if (parsed?.error) throw new Error(parsed.error);
      } catch (inner) {
        if (inner instanceof Error && inner.message && inner !== error) throw inner;
      }
    }
    throw new Error(error.message || 'Craft request failed.');
  }
  if (!data || typeof data !== 'object') {
    throw new Error('Unexpected empty response from craft service.');
  }
  const payload = data as { error?: string } & T;
  if (payload.error) throw new Error(payload.error);
  return payload;
}

export async function listCraftProjects(params: {
  agentId?: string;
  status?: string;
}): Promise<CraftListResponse> {
  return await invokeCraftManage<CraftListResponse>({
    action: 'list',
    ...(params.agentId ? { agent_id: params.agentId } : {}),
    ...(params.status ? { status: params.status } : {}),
  });
}

export async function proposeCraftProject(input: {
  agentId: string;
  title: string;
  brief: string;
  kind: CraftKind;
  targetDays: number;
  maxDailySteps: number;
  maxTotalSteps: number;
  notifyOnMilestone: boolean;
  notifyOnComplete: boolean;
  milestones?: string[];
}): Promise<{ ok: boolean; project: CraftProject }> {
  return await invokeCraftManage<{ ok: boolean; project: CraftProject }>({
    action: 'propose',
    agent_id: input.agentId,
    title: input.title,
    brief: input.brief,
    kind: input.kind,
    target_days: input.targetDays,
    max_daily_steps: input.maxDailySteps,
    max_total_steps: input.maxTotalSteps,
    notify_on_milestone: input.notifyOnMilestone,
    notify_on_complete: input.notifyOnComplete,
    ...(input.milestones?.length ? { milestones: input.milestones } : {}),
  });
}

export async function approveCraftProject(craftProjectId: string): Promise<{ ok: boolean; project: CraftProject }> {
  return await invokeCraftManage({ action: 'approve', craft_project_id: craftProjectId });
}

export async function pauseCraftProject(craftProjectId: string): Promise<{ ok: boolean; project: CraftProject }> {
  return await invokeCraftManage({ action: 'pause', craft_project_id: craftProjectId });
}

export async function resumeCraftProject(
  craftProjectId: string,
  extraSteps?: number,
): Promise<{ ok: boolean; project: CraftProject }> {
  return await invokeCraftManage({
    action: 'resume',
    craft_project_id: craftProjectId,
    ...(typeof extraSteps === 'number' ? { extra_steps: extraSteps } : {}),
  });
}

export async function steerCraftProject(
  craftProjectId: string,
  note: string,
): Promise<{ ok: boolean; project: CraftProject }> {
  return await invokeCraftManage({
    action: 'steer',
    craft_project_id: craftProjectId,
    note,
  });
}

export async function cancelCraftProject(craftProjectId: string): Promise<{ ok: boolean; project: CraftProject }> {
  return await invokeCraftManage({ action: 'cancel', craft_project_id: craftProjectId });
}

export async function runCraftStepNow(craftProjectId: string): Promise<{
  ok: boolean;
  project: CraftProject;
  outcome?: { ok: boolean; skipped?: boolean; reason?: string; summary?: string; error?: string };
}> {
  return await invokeCraftManage({ action: 'run_step_now', craft_project_id: craftProjectId });
}
