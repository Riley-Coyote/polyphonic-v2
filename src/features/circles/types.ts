export type CircleStudioPresetId =
  | 'creative_studio'
  | 'editorial_desk'
  | 'research_salon'
  | 'critique_table'
  | 'custom';

export interface CircleProfile {
  room_id: string;
  charter: string;
  studio_preset: CircleStudioPresetId | null;
  cadence_expr: string | null;
  cadence_enabled: boolean;
  next_session_at: string | null;
  current_session_id: string | null;
  max_cadence_turns: number;
  created_at: string;
  updated_at: string;
}

export interface CircleCastRole {
  id: string;
  room_id: string;
  owner_user_id: string;
  agent_id: string;
  studio_role: string;
  stance_note: string;
  speaking_order: number;
  created_at: string;
  updated_at: string;
}

export interface CircleSession {
  id: string;
  room_id: string;
  session_number: number;
  title: string;
  agenda: string;
  status: 'open' | 'wrapped';
  summary: string | null;
  open_threads: string[];
  decisions: string[];
  started_by_user_id: string | null;
  wrapped_by_user_id: string | null;
  started_at: string;
  wrapped_at: string | null;
}

export interface CirclePeerImpression {
  id: string;
  room_id: string;
  observer_owner_user_id: string;
  observer_agent_id: string;
  subject_owner_user_id: string;
  subject_agent_id: string;
  impression: string;
  last_session_id: string | null;
  updated_at: string;
}

export interface CirclePinnedArtifact {
  id: string;
  room_id: string;
  session_id: string | null;
  artifact_id: string | null;
  source_message_id: string | null;
  pinned_by_user_id: string | null;
  title: string;
  kind: 'html' | 'react' | 'svg' | 'mermaid' | 'markdown' | 'simulation' | 'note';
  excerpt: string | null;
  content: string;
  created_at: string;
}

export interface CircleBundle {
  ok: boolean;
  profile: CircleProfile | null;
  cast_roles: CircleCastRole[];
  sessions: CircleSession[];
  peer_impressions: CirclePeerImpression[];
  pinned_artifacts: CirclePinnedArtifact[];
}
