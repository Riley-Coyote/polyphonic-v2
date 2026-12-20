import type { ExternalDraftCardData } from '@/components/drafts/ExternalDraftCard';

export type PublishingProvider =
  | 'x_threads'
  | 'ghost'
  | 'wordpress'
  | 'github_blog'
  | 'substack_kit';

export interface PublishingDestination {
  id: string;
  user_id: string;
  connection_id: string | null;
  provider: PublishingProvider;
  label: string;
  site_url: string | null;
  config: Record<string, unknown>;
  status: 'connected' | 'paused' | 'needs_reconnect' | 'disconnected';
  created_at: string;
  updated_at: string;
}

export interface PublishingConnectionSummary {
  id: string;
  provider: string;
  label: string;
  account_handle: string | null;
  status: string;
  updated_at: string;
}

export interface FigmaConnectionSummary {
  id: string;
  provider: string;
  label: string;
  account_handle: string | null;
  status: string;
  granted_scopes: string[];
  updated_at: string;
}

export interface FigmaFrameSummary {
  id: string;
  name: string;
  type: string;
  depth: number;
  width: number | null;
  height: number | null;
  textExcerpt: string | null;
}

export interface FigmaCommentSummary {
  id: string;
  author: string;
  message: string;
  createdAt: string | null;
  resolvedAt: string | null;
  nodeId: string | null;
}

export interface FigmaInspectionResponse {
  fileKey: string;
  fileName: string;
  lastModified: string | null;
  nodeId: string | null;
  frames: FigmaFrameSummary[];
  comments: FigmaCommentSummary[];
  untrustedContext: string;
  taintRecorded: boolean;
}

export type PublishingDraftData = ExternalDraftCardData;
