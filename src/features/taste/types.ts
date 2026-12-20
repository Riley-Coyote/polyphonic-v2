export type TasteProvider = 'spotify' | 'apple_music' | 'youtube' | 'podcast_rss';

export type TasteMediaType =
  | 'track'
  | 'album'
  | 'playlist'
  | 'video'
  | 'channel'
  | 'podcast_episode';

export interface TasteSource {
  id: string;
  user_id: string;
  agent_id: string;
  connection_id: string | null;
  provider: TasteProvider;
  label: string;
  config: Record<string, unknown>;
  sync_enabled: boolean;
  last_synced_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TasteItem {
  id: string;
  user_id: string;
  agent_id: string;
  source_id: string;
  provider: TasteProvider;
  external_id: string;
  media_type: TasteMediaType;
  title: string;
  creator: string | null;
  url: string | null;
  artwork_url: string | null;
  duration_seconds: number | null;
  consumed_at: string | null;
  user_note: string | null;
  taste_tags: string[];
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface TasteConnectionSummary {
  id: string;
  provider: string;
  label: string;
  account_handle: string | null;
  status: string;
  last_synced_at: string | null;
  last_error: string | null;
}

export interface TasteOAuthReadiness {
  spotify: boolean;
  youtube: boolean;
  apple_music_musickit: boolean;
}

export interface TasteDigest {
  period_key: string;
  item_count: number;
  providers: Record<string, number>;
  media_types: Record<string, number>;
  recurring_creators: Array<{ name: string; count: number }>;
  top_tags: Array<{ tag: string; count: number }>;
  personal_notes: Array<{ title: string; note: string }>;
  summary_text: string;
  mac_memory_mode: boolean;
  skipped_cloud_memory: boolean;
  skip_reason: string | null;
  engram_id: string | null;
}
