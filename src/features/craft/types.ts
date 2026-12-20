import type { ExternalDraftCardData } from '@/components/drafts/ExternalDraftCard';

export type CraftKind = 'research' | 'art' | 'writing' | 'build' | 'synthesis';

export type CraftStatus =
  | 'proposed'
  | 'active'
  | 'paused'
  | 'awaiting_feedback'
  | 'completed'
  | 'cancelled'
  | 'budget_paused';

export type CraftMilestoneStatus = 'pending' | 'in_progress' | 'completed' | 'skipped';

export interface CraftSteeringNote {
  note: string;
  at: string;
}

export interface CraftWorkingState {
  notes?: string;
  steering_notes?: CraftSteeringNote[];
  latest_artifact_id?: string | null;
  latest_artifact_version?: number;
  delivered_artifact_ids?: string[];
  feedback_question?: string | null;
  [key: string]: unknown;
}

export interface CraftProject {
  id: string;
  user_id: string;
  agent_id: string;
  thread_id: string | null;
  project_id: string | null;
  title: string;
  brief: string;
  kind: CraftKind;
  status: CraftStatus;
  target_days: number;
  max_daily_steps: number;
  max_total_steps: number;
  steps_completed: number;
  daily_steps_used: number;
  daily_steps_date: string | null;
  current_milestone_index: number;
  working_state: CraftWorkingState;
  next_work_at: string | null;
  notify_on_milestone: boolean;
  notify_on_complete: boolean;
  lease_until: string | null;
  created_at: string;
  updated_at: string;
}

export interface CraftMilestone {
  id: string;
  craft_project_id: string;
  milestone_index: number;
  title: string;
  description: string | null;
  status: CraftMilestoneStatus;
  artifact_id: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CraftWorkLog {
  id: string;
  craft_project_id: string;
  agent_id: string;
  step_number: number;
  milestone_index: number;
  action_kind: string;
  summary: string;
  tools_used: string[];
  artifact_id: string | null;
  external_draft_id: string | null;
  status: 'completed' | 'skipped' | 'awaiting_feedback' | 'budget_paused' | 'error';
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface CraftArtifact {
  id: string;
  title: string | null;
  kind: string;
  version: number;
  content: string;
  created_at: string;
}

export interface CraftListResponse {
  ok: boolean;
  projects: CraftProject[];
  milestonesByProject: Record<string, CraftMilestone[]>;
  logsByProject: Record<string, CraftWorkLog[]>;
  artifactsByProject: Record<string, CraftArtifact[]>;
  draftsByProject: Record<string, ExternalDraftCardData[]>;
}
