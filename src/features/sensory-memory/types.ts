export type SensoryModality =
  | 'image'
  | 'sketch'
  | 'voice_note'
  | 'audio_clip'
  | 'video_clip';

export type SensorySourceKind =
  | 'chat_attachment'
  | 'sketchbook'
  | 'mind_mail'
  | 'messaging_bridge'
  | 'quick_capture'
  | 'figma'
  | 'vault'
  | 'manual';

export interface SensoryLinkedEngram {
  engram_id: string;
  relation: 'depicts' | 'recorded_at' | 'sketch_of' | 'clip_from';
  content: string;
  engram_type: string;
  created_at: string;
}

export interface SensoryMemoryItem {
  id: string;
  user_id: string;
  agent_id: string;
  modality: SensoryModality;
  attachment_id: string | null;
  storage_bucket?: string;
  storage_path?: string;
  thumbnail_path?: string | null;
  has_thumbnail?: boolean;
  mime_type: string;
  byte_size: number | null;
  width: number | null;
  height: number | null;
  duration_seconds: number | null;
  sha256: string | null;
  perceptual_summary: string;
  transcript: string | null;
  sensory_tags: string[];
  emotional_tone: string | null;
  source_kind: SensorySourceKind;
  source_thread_id: string | null;
  source_message_id: string | null;
  source_ref: string | null;
  untrusted_origin: boolean;
  metadata: Record<string, unknown>;
  strength: number;
  accessibility: number;
  last_accessed_at: string | null;
  created_at: string;
  updated_at?: string;
  linked_engrams?: SensoryLinkedEngram[];
}

export type SensoryFilterCategory = 'all' | 'photos' | 'sketches' | 'audio' | 'clips';

export const SENSORY_FILTER_PILLS: ReadonlyArray<{
  id: SensoryFilterCategory;
  label: string;
  modalities: SensoryModality[];
}> = [
  { id: 'all', label: 'All', modalities: [] },
  { id: 'photos', label: 'Photos', modalities: ['image'] },
  { id: 'sketches', label: 'Sketches', modalities: ['sketch'] },
  { id: 'audio', label: 'Voice & Audio', modalities: ['voice_note', 'audio_clip'] },
  { id: 'clips', label: 'Clips', modalities: ['video_clip'] },
];

export function modalitiesForCategory(category: SensoryFilterCategory): SensoryModality[] {
  return SENSORY_FILTER_PILLS.find((pill) => pill.id === category)?.modalities ?? [];
}

export function isVisualSensory(modality: SensoryModality): boolean {
  return modality === 'image' || modality === 'sketch';
}

export function isAudioSensory(modality: SensoryModality): boolean {
  return modality === 'voice_note' || modality === 'audio_clip';
}

export function modalityLabel(modality: SensoryModality): string {
  switch (modality) {
    case 'image':
      return 'Photo';
    case 'sketch':
      return 'Sketch';
    case 'voice_note':
      return 'Voice note';
    case 'audio_clip':
      return 'Audio clip';
    case 'video_clip':
      return 'Clip';
  }
}

export function formatSensoryDuration(seconds: number | null | undefined): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}
