/**
 * Unified read-only data loader for Agent Personal Rooms (`/agents/:id`) and
 * the Minds Roster Gallery (`/agents`).
 *
 * Zero new DB migrations: composes existing Supabase tables (`agent_configs`,
 * `imessage_minds`, `agent_identity`, `journal_entries`, `thought_stream`,
 * `hypomnema_entry`, `beliefs`, `curiosity_questions`, `engrams`, `artifacts`,
 * `threads`, `messages`, `chat_attachments`, `agent_social_channels`,
 * `agent_social_posts`, `scheduled_tasks`, `daily_logs`).
 *
 * Security & privacy:
 *   - Lazy-imports Supabase so offline tests and DEV preview harnesses never
 *     touch network or fail on missing env vars.
 *   - Strictly filters `content_hidden_at IS NULL` and
 *     `content_integrity_status !== 'rejected'` on every cognitive/memory table.
 *   - Never exposes `phone_sha256` or raw phone numbers in room records.
 *   - Attributes `artifacts` (which has no `agent_id` column) by joining
 *     through `messages.agent` (`source_message_id`) and `threads` ownership.
 */

import type { CompanionRoleBadge } from '@/lib/identity';
import { fingerprintFromSeed } from '@/lib/identity';
import { getChatModelLabel, normalizeChatModelId } from '@/lib/chatRuntime';
import { isModelMindConfig } from '@/lib/modelMinds';
import type { SketchbookLineageRef } from '@/components/agents/SketchbookLightbox';

/* --------------------------------------------------------------------------
 * Public Types
 * -------------------------------------------------------------------------- */

export type WorkOriginLabel = 'Pinned' | 'On their own' | 'For you';

export type AgentWorkKind =
  | 'sketchbook'
  | 'image'
  | 'svg'
  | 'html'
  | 'react'
  | 'mermaid'
  | 'markdown'
  | 'simulation'
  | 'code'
  | 'document';

export interface LinkedIMessageMindRow {
  agent_id: string;
  display_name: string;
  glyph_seed: string;
  person_id: string | null;
  person_name: string | null;
  memory_count: number | null;
  mnemos_version: string | null;
  last_backup_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AgentWorkItem {
  id: string;
  title: string;
  kind: AgentWorkKind;
  origin: WorkOriginLabel;
  createdAt: string;
  /** Preview URL for raster images (`https://`, `/`, or `data:image/`). */
  imageUrl?: string;
  /** Raw SVG markup (sanitized before render via `sanitizeSvg`). */
  svgSource?: string;
  /** Inline preview text for markdown/code artifacts (or preview modal). */
  content?: string;
  /** Source `artifacts.id` when navigable via `/canvas/:artifactId`. */
  artifactId?: string;
  /** Source thread ID if created in chat. */
  threadId?: string;
  /** Agent reflection / caption note shown inside lightbox. */
  note?: string;
  /** Optional sketchbook replay payload (strictly validated ops, never JS). */
  sketchbook?: {
    volume?: number;
    pageIndex?: number;
    stage?: string;
    license?: string;
    refs?: readonly SketchbookLineageRef[];
    page: { w: number; h: number };
    surface?: Record<string, unknown>;
    motion?: { frames: number; fps: number; poster?: number };
    ops: unknown[];
  };
}

export interface AgentNotebookEntry {
  id: string;
  section: 'journal' | 'page' | 'note';
  title: string;
  excerpt: string;
  content: string;
  createdAt: string;
  meta?: string;
  origin: 'own' | 'with_you';
}

export interface AgentBeliefItem {
  id: string;
  content: string;
  /** Normalized 0..1 strength mapped onto a quiet 10-cell horizontal meter. */
  strength: number;
  domain?: string | null;
  kind: 'belief' | 'question' | 'engram';
  updatedAt?: string | null;
}

export interface AgentAskingItem {
  id: string;
  question: string;
  context?: string | null;
  createdAt: string;
  score: number;
}

export interface AgentDayEvent {
  id: string;
  kind: 'journal' | 'made' | 'chat' | 'post';
  label: string;
  origin: 'own' | 'with_you';
  createdAt: string;
  targetWorkId?: string;
  targetThreadId?: string;
  targetEntryId?: string;
}

export interface AgentHandoffNote {
  summary: string;
  savedAt: string;
  revisionLabel?: string;
}

export interface AgentPublicChannel {
  platform: string;
  handle: string;
  displayName?: string | null;
  status: string;
  postingEnabled: boolean;
  lastPostedAt?: string | null;
  latestPost?: {
    id: string;
    text: string;
    postedAt: string;
    externalPostId?: string | null;
  } | null;
}

export interface AgentRoomData {
  id: string;
  name: string;
  handle: string;
  role: string;
  roleBadge: CompanionRoleBadge;
  model: string;
  modelDisplay: string;
  status: 'working' | 'resting' | 'off' | 'errored';
  statusLine?: string;
  isSystem: boolean;
  locked: boolean;
  hasWebConfig: boolean;
  hatchedDate: string;
  livedDays: number;
  /** Exact `imessage_minds.glyph_seed` when paired, else deterministic `${userId}:${agentId}`. */
  glyphSeed: string;
  fingerprint: string;
  imessage: LinkedIMessageMindRow | null;
  bio: string;
  exploring: string | null;
  asking: AgentAskingItem[];
  works: AgentWorkItem[];
  journal: AgentNotebookEntry[];
  pages: AgentNotebookEntry[];
  notes: AgentNotebookEntry[];
  beliefs: AgentBeliefItem[];
  topEngrams: AgentBeliefItem[];
  days: AgentDayEvent[];
  handoff: AgentHandoffNote | null;
  counts: {
    memories: number;
    chats: number;
    works: number;
    routines: number;
    routinesEnabled: number;
    journal: number;
    pages: number;
    notes: number;
  };
  latestThreadId: string | null;
  publicChannel: AgentPublicChannel | null;
  isSample?: boolean;
}

export interface AgentsRosterItem {
  id: string;
  name: string;
  handle: string;
  role: string;
  roleBadge: CompanionRoleBadge;
  model: string;
  modelDisplay: string;
  status: 'working' | 'resting' | 'off' | 'errored';
  glyphSeed: string;
  fingerprint: string;
  imessageLinked: boolean;
  hasWebConfig: boolean;
  isSystem: boolean;
  locked: boolean;
  memoryCount: number;
  worksCount: number;
  hatchedDate: string;
  tagline?: string;
}

/* --------------------------------------------------------------------------
 * Friendly Model & Date Formatters
 * -------------------------------------------------------------------------- */

const MODEL_LABEL_MAP: Record<string, string> = {
  'anthropic/claude-opus-4.8': 'Claude Opus 4.8',
  'anthropic/claude-opus-4-7': 'Claude Opus 4.7',
  'anthropic/claude-opus-4.7': 'Claude Opus 4.7',
  'anthropic/claude-opus-4.6': 'Claude Opus 4.6',
  'anthropic/claude-opus-4.5': 'Claude Opus 4.5',
  'anthropic/claude-opus-4.1': 'Claude Opus 4.1',
  'anthropic/claude-sonnet-4.6': 'Claude Sonnet 4.6',
  'anthropic/claude-sonnet-4.5': 'Claude Sonnet 4.5',
  'anthropic/claude-sonnet-4': 'Claude Sonnet 4',
  'anthropic/claude-haiku-4.5': 'Claude Haiku 4.5',
  'openai/gpt-5.5': 'GPT-5.5',
  'openai/gpt-5.4': 'GPT-5.4',
  'openai/gpt-5.4-mini': 'GPT-5.4 Mini',
  'openai/gpt-5.1': 'GPT-5.1',
  'google/gemini-3.1-pro-preview': 'Gemini 3.1 Pro',
  'google/gemini-3-flash-preview': 'Gemini 3 Flash',
  'google/gemini-2.5-pro': 'Gemini 2.5 Pro',
  'google/gemini-2.5-flash': 'Gemini 2.5 Flash',
  'x-ai/grok-4.20': 'Grok 4.20',
  'deepseek/deepseek-v4-pro': 'DeepSeek V4 Pro',
  'deepseek/deepseek-v4-flash': 'DeepSeek V4 Flash',
  'moonshotai/kimi-k3': 'Kimi K3',
  'moonshotai/kimi-k2.7-code': 'Kimi K2.7 Code',
  'moonshotai/kimi-k2.6': 'Kimi K2.6',
  'moonshotai/kimi-k2.5': 'Kimi K2.5',
};

export function formatModelDisplay(model?: string | null): string {
  const raw = (model || '').trim();
  if (!raw) return 'Default model';
  const normalized = normalizeChatModelId(raw);
  const catalogLabel = getChatModelLabel(normalized);
  if (catalogLabel && catalogLabel !== normalized) return catalogLabel;
  if (MODEL_LABEL_MAP[normalized]) return MODEL_LABEL_MAP[normalized];
  if (MODEL_LABEL_MAP[raw]) return MODEL_LABEL_MAP[raw];
  const tail = normalized.includes('/') ? normalized.slice(normalized.indexOf('/') + 1) : normalized;
  return tail
    .replace(/-preview$/i, '')
    .replace(/(\d)-(\d)/g, '$1.$2')
    .split('-')
    .map((part) => {
      if (!part) return '';
      if (/^(gpt|glm|o\d|v\d)$/i.test(part)) return part.toUpperCase();
      if (/^\d/.test(part)) return part;
      return part[0].toUpperCase() + part.slice(1);
    })
    .join(' ');
}

export function formatRelativeDay(iso?: string | null, nowMs = Date.now()): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date(nowMs);
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const dayDiff = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);
  if (dayDiff === 0) return 'Today';
  if (dayDiff === 1) return 'Yesterday';
  const sameYear = d.getFullYear() === now.getFullYear();
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

export function formatCompactAgo(iso?: string | null, nowMs = Date.now()): string {
  if (!iso) return '';
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 90) return 'now';
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day}d ago`;
  return formatRelativeDay(iso, nowMs);
}

export function formatClockTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

function computeLivedDays(iso?: string | null, nowMs = Date.now()): number {
  if (!iso) return 1;
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return 1;
  return Math.max(1, Math.floor((nowMs - ts) / 86_400_000) + 1);
}

function cleanHandle(raw: string): string {
  const s = String(raw || '')
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return s || 'mind';
}

function resolveRoleBadge(opts: {
  id: string;
  role?: string | null;
  personality?: Record<string, unknown> | null;
  isSystem: boolean;
  createdBy?: string | null;
  imessageLinked: boolean;
  hasWebConfig: boolean;
}): CompanionRoleBadge {
  if (opts.id === 'luca' || opts.id === 'anima' || opts.isSystem) return 'RESIDENT';
  if (isModelMindConfig({ id: opts.id, role: opts.role, personality: opts.personality })) {
    return 'MODEL MIND';
  }
  if (!opts.hasWebConfig && opts.imessageLinked) return 'COMPANION';
  if (opts.imessageLinked) return 'FORGED';
  return opts.createdBy === 'luca' ? 'FORGED' : 'WEB MIND';
}

function isReadableContent(row: {
  content_hidden_at?: string | null;
  content_integrity_status?: string | null;
}): boolean {
  return !row.content_hidden_at && row.content_integrity_status !== 'rejected';
}

function isSafeImageUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  return (
    trimmed.startsWith('https://')
    || trimmed.startsWith('http://')
    || trimmed.startsWith('/')
    || /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)
  );
}

function deriveEntryTitle(content: string, fallback: string): { title: string; excerpt: string } {
  const normalized = content.replace(/\r\n/g, '\n').trim();
  if (!normalized) return { title: fallback, excerpt: '' };
  const lines = normalized
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const first = lines[0] || '';
  const headingMatch = first.match(/^#{1,3}\s+(.+)$/);
  if (headingMatch) {
    const title = headingMatch[1].replace(/[*_`]+/g, '').trim().slice(0, 72);
    const body = lines.slice(1).join(' ').replace(/[*_`#]+/g, '').trim();
    return { title: title || fallback, excerpt: body.slice(0, 200) };
  }
  if (lines.length > 1 && first.length <= 58 && !/[.!?]$/.test(first)) {
    const title = first.replace(/[*_`]+/g, '').trim();
    const body = lines.slice(1).join(' ').replace(/[*_`#]+/g, '').trim();
    return { title: title || fallback, excerpt: body.slice(0, 200) };
  }
  const clean = normalized.replace(/\s+/g, ' ').replace(/[*_`#]+/g, '').trim();
  const sentenceEnd = clean.search(/[.!?](\s|$)/);
  if (sentenceEnd > 12 && sentenceEnd <= 64) {
    const title = clean.slice(0, sentenceEnd).trim();
    const rest = clean.slice(sentenceEnd + 1).trim();
    return { title, excerpt: (rest || clean).slice(0, 200) };
  }
  const cut = clean.slice(0, 52).replace(/\s+\S*$/, '').trim();
  return { title: cut || fallback, excerpt: clean.slice(0, 200) };
}

function extractBioFromIdentity(docs: Array<{ doc_type: string; content: string }>): string {
  const preferred =
    docs.find((d) => d.doc_type === 'self_model')
    || docs.find((d) => d.doc_type === 'soul')
    || docs[0];
  if (!preferred?.content) return '';
  const paragraphs = preferred.content
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((p) => p.replace(/^#+\s+.*$/gm, '').replace(/[*_`]+/g, '').replace(/\s+/g, ' ').trim())
    .filter((p) => p.length >= 18);
  const candidate = paragraphs[0] || '';
  if (candidate.length <= 190) return candidate;
  const sentence = candidate.match(/^[^.!?]{24,185}[.!?]/);
  return sentence ? sentence[0].trim() : `${candidate.slice(0, 175).replace(/\s+\S*$/, '')}…`;
}

function extractFencedSvg(content: string): string | null {
  if (!content || !content.includes('<svg')) return null;
  const fenced = content.match(/```(?:svg|xml)\s*\n([\s\S]*?<svg[\s\S]*?<\/svg>)\s*\n```/i);
  if (fenced?.[1]) return fenced[1].trim();
  return null;
}

function normalizeArtifactKind(rawKind: string | null | undefined): AgentWorkKind {
  const k = (rawKind || '').toLowerCase().trim();
  if (k === 'svg') return 'svg';
  if (k === 'html') return 'html';
  if (k === 'react' || k === 'tsx' || k === 'jsx') return 'react';
  if (k === 'mermaid') return 'mermaid';
  if (k === 'markdown' || k === 'md') return 'markdown';
  if (k === 'simulation') return 'simulation';
  if (k === 'code') return 'code';
  if (k === 'sketchbook') return 'sketchbook';
  if (k === 'image') return 'image';
  return 'document';
}

function normalizeStrength(raw: number | null | undefined): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0.5;
  if (raw > 1 && raw <= 100) return Math.max(0.08, Math.min(1, raw / 100));
  return Math.max(0.08, Math.min(1, raw));
}

function extractHandoffText(content: unknown): string {
  if (typeof content === 'string') return content.trim();
  if (!content || typeof content !== 'object') return '';
  const obj = content as Record<string, unknown>;
  for (const key of ['summary', 'handoff', 'where_left_off', 'reflection', 'text', 'note']) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  return '';
}

function matchIMessageMind(
  rows: LinkedIMessageMindRow[],
  agentId: string,
  agentName?: string,
): LinkedIMessageMindRow | null {
  const targetId = agentId.trim().toLowerCase();
  const byId = rows.find((r) => r.agent_id.trim().toLowerCase() === targetId);
  if (byId) return byId;
  if (agentName) {
    const targetName = agentName.trim().toLowerCase();
    const byName = rows.find((r) => r.display_name.trim().toLowerCase() === targetName);
    if (byName) return byName;
  }
  return null;
}

/* --------------------------------------------------------------------------
 * Lazy Supabase Client Import
 * -------------------------------------------------------------------------- */

async function getSupabase() {
  const mod = await import('@/integrations/supabase/client');
  return mod.supabase;
}

export const IMESSAGE_MINDS_SELECT =
  'agent_id, display_name, glyph_seed, person_id, person_name, memory_count, mnemos_version, last_backup_at, created_at, updated_at';

export async function loadIMessageMindsForUser(userId: string): Promise<LinkedIMessageMindRow[]> {
  if (!userId) return [];
  try {
    const supabase = await getSupabase();
    const { data, error } = await supabase
      .from('imessage_minds')
      .select(IMESSAGE_MINDS_SELECT)
      .eq('supabase_user_id', userId)
      .order('updated_at', { ascending: false })
      .limit(24);
    if (error || !Array.isArray(data)) return [];
    return data as LinkedIMessageMindRow[];
  } catch {
    return [];
  }
}

/* --------------------------------------------------------------------------
 * Live Per-Agent Roster Loader (`/agents`)
 * -------------------------------------------------------------------------- */

export async function loadAgentsRoster(userId: string): Promise<AgentsRosterItem[]> {
  if (!userId) return [];
  try {
    const supabase = await getSupabase();
    const [configsRes, imessageRes, threadsRes, artifactsRes, engramsRes] = await Promise.allSettled([
      supabase
        .from('agent_configs')
        .select('id, name, role, is_system, locked, created_by, model, personality, created_at')
        .eq('user_id', userId)
        .eq('pending', false),
      supabase
        .from('imessage_minds')
        .select(IMESSAGE_MINDS_SELECT)
        .eq('supabase_user_id', userId)
        .limit(24),
      supabase
        .from('threads')
        .select('id, agent_id, primary_agent_id, participating_agent_ids')
        .eq('user_id', userId)
        .limit(200),
      supabase
        .from('artifacts')
        .select('id, thread_id, source_message_id, parent_artifact_id')
        .eq('user_id', userId)
        .limit(160),
      supabase
        .from('engrams')
        .select('agent_id, state, content_hidden_at, content_integrity_status')
        .eq('user_id', userId)
        .is('content_hidden_at', null)
        .neq('content_integrity_status', 'rejected')
        .neq('state', 'archived')
        .limit(1000),
    ]);

    const rawConfigs =
      configsRes.status === 'fulfilled' && Array.isArray(configsRes.value.data)
        ? configsRes.value.data.filter((r) => r.id !== 'observer' && r.id !== 'guardian')
        : [];
    const imessageRows: LinkedIMessageMindRow[] =
      imessageRes.status === 'fulfilled' && Array.isArray(imessageRes.value.data)
        ? (imessageRes.value.data as LinkedIMessageMindRow[])
        : [];
    const threads =
      threadsRes.status === 'fulfilled' && Array.isArray(threadsRes.value.data)
        ? threadsRes.value.data
        : [];
    const artifacts =
      artifactsRes.status === 'fulfilled' && Array.isArray(artifactsRes.value.data)
        ? artifactsRes.value.data
        : [];
    const engrams =
      engramsRes.status === 'fulfilled' && Array.isArray(engramsRes.value.data)
        ? engramsRes.value.data
        : [];

    // Count engrams per agent (with client-side safety guard)
    const memoryCounts = new Map<string, number>();
    for (const row of engrams) {
      if (!isReadableContent(row) || row.state === 'archived') continue;
      memoryCounts.set(row.agent_id, (memoryCounts.get(row.agent_id) || 0) + 1);
    }

    // Count latest-version artifacts per agent via thread ownership
    const superseded = new Set<string>();
    for (const a of artifacts) {
      if (a.parent_artifact_id) superseded.add(a.parent_artifact_id);
    }
    const threadOwner = new Map<string, string>();
    for (const t of threads) {
      const owner = t.primary_agent_id || t.agent_id;
      if (owner) threadOwner.set(t.id, owner);
    }
    const worksCounts = new Map<string, number>();
    for (const a of artifacts) {
      if (superseded.has(a.id)) continue;
      const owner = threadOwner.get(a.thread_id);
      if (owner) worksCounts.set(owner, (worksCounts.get(owner) || 0) + 1);
    }

    const matchedIMessageIds = new Set<string>();
    const items: AgentsRosterItem[] = rawConfigs.map((cfg) => {
      const linked = matchIMessageMind(imessageRows, cfg.id, cfg.name);
      if (linked) matchedIMessageIds.add(linked.agent_id);
      const glyphSeed = linked?.glyph_seed || `${userId}:${cfg.id}`;
      const personality = (cfg.personality && typeof cfg.personality === 'object'
        ? (cfg.personality as Record<string, unknown>)
        : {}) as Record<string, unknown>;
      const voiceDesc = typeof personality.voice_description === 'string'
        ? personality.voice_description.trim()
        : '';
      const memCount = Math.max(
        memoryCounts.get(cfg.id) || 0,
        typeof linked?.memory_count === 'number' ? linked.memory_count : 0,
      );
      return {
        id: cfg.id,
        name: cfg.name || cfg.id,
        handle: cleanHandle(cfg.id),
        role: cfg.role || (cfg.id === 'luca' ? 'resident companion' : 'custom'),
        roleBadge: resolveRoleBadge({
          id: cfg.id,
          role: cfg.role,
          personality,
          isSystem: Boolean(cfg.is_system),
          createdBy: cfg.created_by,
          imessageLinked: Boolean(linked),
          hasWebConfig: true,
        }),
        model: cfg.model || 'anthropic/claude-opus-5.5',
        modelDisplay: formatModelDisplay(cfg.model),
        status: 'resting',
        glyphSeed,
        fingerprint: fingerprintFromSeed(glyphSeed),
        imessageLinked: Boolean(linked),
        hasWebConfig: true,
        isSystem: Boolean(cfg.is_system),
        locked: Boolean(cfg.locked),
        memoryCount: memCount,
        worksCount: worksCounts.get(cfg.id) || 0,
        hatchedDate: cfg.created_at || linked?.created_at || new Date().toISOString(),
        tagline: voiceDesc || undefined,
      };
    });

    // Append linked iMessage minds that do not yet have a web `agent_configs` row
    for (const row of imessageRows) {
      if (matchedIMessageIds.has(row.agent_id)) continue;
      const seed = row.glyph_seed || `${userId}:${row.agent_id}`;
      items.push({
        id: row.agent_id,
        name: row.display_name || row.agent_id,
        handle: cleanHandle(row.agent_id),
        role: 'iMessage mind',
        roleBadge: 'COMPANION',
        model: '',
        modelDisplay: row.mnemos_version ? `Mnemos ${row.mnemos_version}` : 'iMessage linked',
        status: 'resting',
        glyphSeed: seed,
        fingerprint: fingerprintFromSeed(seed),
        imessageLinked: true,
        hasWebConfig: false,
        isSystem: false,
        locked: true,
        memoryCount: typeof row.memory_count === 'number' ? row.memory_count : 0,
        worksCount: worksCounts.get(row.agent_id) || 0,
        hatchedDate: row.created_at,
        tagline: row.last_backup_at ? `Backed up ${formatCompactAgo(row.last_backup_at)}` : undefined,
      });
    }

    items.sort((a, b) => {
      if (a.id === 'luca') return -1;
      if (b.id === 'luca') return 1;
      if (a.imessageLinked !== b.imessageLinked) return a.imessageLinked ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    return items;
  } catch {
    return [];
  }
}

/* --------------------------------------------------------------------------
 * Live Single-Agent Personal Room Loader (`/agents/:id`)
 * -------------------------------------------------------------------------- */

export async function loadAgentRoomData(
  userId: string,
  agentId: string,
): Promise<AgentRoomData | null> {
  if (!userId || !agentId) return null;
  const supabase = await getSupabase();

  const [
    configRes,
    imessageRes,
    identityRes,
    journalRes,
    thoughtsRes,
    hypoRes,
    beliefsRes,
    curiosityRes,
    engramCountRes,
    topEngramsRes,
    threadsRes,
    artifactsRes,
    socialChannelRes,
    socialPostsRes,
    routinesRes,
    dailyLogsRes,
  ] = await Promise.allSettled([
    supabase
      .from('agent_configs')
      .select('id, name, role, avatar_color, is_system, locked, created_by, model, prompt, personality, created_at, updated_at')
      .eq('user_id', userId)
      .eq('id', agentId)
      .eq('pending', false)
      .maybeSingle(),
    supabase
      .from('imessage_minds')
      .select(IMESSAGE_MINDS_SELECT)
      .eq('supabase_user_id', userId)
      .limit(24),
    supabase
      .from('agent_identity')
      .select('id, doc_type, content, version, updated_at')
      .eq('user_id', userId)
      .eq('agent_id', agentId)
      .in('doc_type', ['self_model', 'soul', 'convictions']),
    supabase
      .from('journal_entries')
      .select('id, content, mood, trigger_type, source_conversation_id, created_at, content_hidden_at, content_integrity_status')
      .eq('user_id', userId)
      .eq('agent_id', agentId)
      .is('content_hidden_at', null)
      .neq('content_integrity_status', 'rejected')
      .order('created_at', { ascending: false })
      .limit(24),
    supabase
      .from('thought_stream')
      .select('id, content, type, source, trigger, salience, created_at, content_hidden_at, content_integrity_status')
      .eq('user_id', userId)
      .eq('agent_id', agentId)
      .is('content_hidden_at', null)
      .neq('content_integrity_status', 'rejected')
      .order('created_at', { ascending: false })
      .limit(24),
    supabase
      .from('hypomnema_entry')
      .select('id, content, domain, confidence, foundational, active_attention, source, tags, created_at, updated_at')
      .eq('user_id', userId)
      .eq('agent_id', agentId)
      .eq('active', true)
      .order('updated_at', { ascending: false })
      .limit(24),
    supabase
      .from('beliefs')
      .select('id, content, confidence, confidence_tier, domain, active, updated_at, created_at, content_hidden_at, content_integrity_status')
      .eq('user_id', userId)
      .eq('agent_id', agentId)
      .is('content_hidden_at', null)
      .neq('content_integrity_status', 'rejected')
      .order('confidence', { ascending: false })
      .limit(12),
    supabase
      .from('curiosity_questions')
      .select('id, question, context, curiosity_score, status, expires_at, created_at, content_hidden_at, content_integrity_status')
      .eq('user_id', userId)
      .eq('agent_id', agentId)
      .is('content_hidden_at', null)
      .neq('content_integrity_status', 'rejected')
      .order('created_at', { ascending: false })
      .limit(12),
    supabase
      .from('engrams')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('agent_id', agentId)
      .is('content_hidden_at', null)
      .neq('content_integrity_status', 'rejected')
      .neq('state', 'archived'),
    supabase
      .from('engrams')
      .select('id, content, engram_type, strength, state, updated_at, created_at, content_hidden_at, content_integrity_status')
      .eq('user_id', userId)
      .eq('agent_id', agentId)
      .is('content_hidden_at', null)
      .neq('content_integrity_status', 'rejected')
      .neq('state', 'archived')
      .order('strength', { ascending: false })
      .limit(8),
    supabase
      .from('threads')
      .select('id, title, agent_id, primary_agent_id, participating_agent_ids, pinned, continuity_summary, updated_at, created_at, archived')
      .eq('user_id', userId)
      .order('updated_at', { ascending: false })
      .limit(160),
    supabase
      .from('artifacts')
      .select('id, thread_id, source_message_id, kind, title, content, parent_artifact_id, version, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(100),
    supabase
      .from('agent_social_channels')
      .select('id, platform, x_username, display_name, status, posting_enabled, last_posted_at')
      .eq('user_id', userId)
      .eq('agent_id', agentId)
      .order('updated_at', { ascending: false })
      .limit(1),
    supabase
      .from('agent_social_posts')
      .select('id, text, status, posted_at, external_post_id, created_at')
      .eq('user_id', userId)
      .eq('agent_id', agentId)
      .in('status', ['posted', 'published'])
      .order('posted_at', { ascending: false })
      .limit(6),
    supabase
      .from('scheduled_tasks')
      .select('id, enabled')
      .eq('user_id', userId)
      .eq('agent_id', agentId),
    supabase
      .from('daily_logs')
      .select('id, log_type, log_date, content, created_at')
      .eq('user_id', userId)
      .eq('agent_id', agentId)
      .order('created_at', { ascending: false })
      .limit(4),
  ]);

  const config = configRes.status === 'fulfilled' ? configRes.value.data : null;
  const imessageRows: LinkedIMessageMindRow[] =
    imessageRes.status === 'fulfilled' && Array.isArray(imessageRes.value.data)
      ? (imessageRes.value.data as LinkedIMessageMindRow[])
      : [];
  const linkedIMessage = matchIMessageMind(imessageRows, agentId, config?.name);

  if (!config && !linkedIMessage && agentId !== 'luca') {
    return null;
  }

  const name = config?.name || linkedIMessage?.display_name || (agentId === 'luca' ? 'Luca' : agentId);
  const role = config?.role || (agentId === 'luca' ? 'resident companion' : linkedIMessage ? 'iMessage mind' : 'custom');
  const model = config?.model || (config || agentId === 'luca' ? 'anthropic/claude-opus-5.5' : '');
  const hatchedDate = config?.created_at || linkedIMessage?.created_at || new Date().toISOString();
  const glyphSeed = linkedIMessage?.glyph_seed || `${userId}:${agentId}`;

  // Threads belonging to this agent
  const allThreads =
    threadsRes.status === 'fulfilled' && Array.isArray(threadsRes.value.data)
      ? threadsRes.value.data
      : [];
  const threadById = new Map(allThreads.map((t) => [t.id, t]));
  const primaryThreadIds = new Set<string>();
  const agentThreads = allThreads.filter((t) => {
    const isPrimary = t.primary_agent_id === agentId || t.agent_id === agentId;
    if (isPrimary) primaryThreadIds.add(t.id);
    const isParticipant =
      Array.isArray(t.participating_agent_ids) && t.participating_agent_ids.includes(agentId);
    return isPrimary || isParticipant;
  });
  const activeAgentThreads = agentThreads.filter((t) => !t.archived);
  const latestThreadId = activeAgentThreads[0]?.id || agentThreads[0]?.id || null;

  // Attribute `artifacts` per agent through `messages.agent` (`source_message_id`) + `threads`
  const allArtifacts =
    artifactsRes.status === 'fulfilled' && Array.isArray(artifactsRes.value.data)
      ? artifactsRes.value.data
      : [];
  const supersededIds = new Set<string>();
  for (const a of allArtifacts) {
    if (a.parent_artifact_id) supersededIds.add(a.parent_artifact_id);
  }
  const latestArtifacts = allArtifacts.filter((a) => !supersededIds.has(a.id));

  const sourceMsgIds = Array.from(
    new Set(
      latestArtifacts
        .map((a) => a.source_message_id)
        .filter((id): id is string => typeof id === 'string' && id.length > 0),
    ),
  ).slice(0, 80);

  const sourceMsgAgent = new Map<string, string | null>();
  if (sourceMsgIds.length > 0) {
    try {
      const { data: srcMsgs } = await supabase
        .from('messages')
        .select('id, agent')
        .eq('user_id', userId)
        .in('id', sourceMsgIds);
      for (const m of srcMsgs ?? []) {
        sourceMsgAgent.set(m.id, m.agent ?? null);
      }
    } catch {
      // Fall back to thread ownership silently
    }
  }

  const works: AgentWorkItem[] = [];
  const seenWorkKeys = new Set<string>();

  for (const art of latestArtifacts) {
    const msgAgent = art.source_message_id ? sourceMsgAgent.get(art.source_message_id) : undefined;
    const thread = threadById.get(art.thread_id);
    const belongs =
      (msgAgent && msgAgent.toLowerCase() === agentId.toLowerCase())
      || (!msgAgent && primaryThreadIds.has(art.thread_id))
      || (
        !msgAgent
        && thread
        && !thread.primary_agent_id
        && Array.isArray(thread.participating_agent_ids)
        && thread.participating_agent_ids.includes(agentId)
      );

    if (!belongs) continue;
    const kind = normalizeArtifactKind(art.kind);
    const origin: WorkOriginLabel = thread?.pinned
      ? 'Pinned'
      : !art.source_message_id
        ? 'On their own'
        : 'For you';

    const workItem: AgentWorkItem = {
      id: `artifact:${art.id}`,
      artifactId: art.id,
      threadId: art.thread_id,
      title: art.title?.trim() || `${kind[0].toUpperCase()}${kind.slice(1)} piece`,
      kind,
      origin,
      createdAt: art.created_at,
      content: art.content,
      ...(kind === 'svg' ? { svgSource: art.content } : {}),
    };
    works.push(workItem);
    seenWorkKeys.add(workItem.id);
  }

  // Load generated chat images / SVGs authored by this agent
  try {
    const primaryList = Array.from(primaryThreadIds).slice(0, 25);
    const msgQueries = [
      supabase
        .from('messages')
        .select('id, thread_id, agent, role, kind, content, attachments, attachment_ids, metadata, created_at')
        .eq('user_id', userId)
        .eq('role', 'assistant')
        .eq('agent', agentId)
        .order('created_at', { ascending: false })
        .limit(45),
    ];
    if (primaryList.length > 0) {
      msgQueries.push(
        supabase
          .from('messages')
          .select('id, thread_id, agent, role, kind, content, attachments, attachment_ids, metadata, created_at')
          .eq('user_id', userId)
          .eq('role', 'assistant')
          .is('agent', null)
          .in('thread_id', primaryList)
          .order('created_at', { ascending: false })
          .limit(30),
      );
    }
    const settledMsgs = await Promise.allSettled(msgQueries);
    const mergedMsgs = new Map<
      string,
      {
        id: string;
        thread_id: string;
        agent: string | null;
        kind: string | null;
        content: string;
        attachments: unknown;
        attachment_ids: string[];
        metadata: unknown;
        created_at: string;
      }
    >();
    for (const r of settledMsgs) {
      if (r.status === 'fulfilled' && Array.isArray(r.value.data)) {
        for (const m of r.value.data) {
          mergedMsgs.set(m.id, m);
        }
      }
    }

    const msgIdsWithDurableAtts: string[] = [];
    for (const msg of mergedMsgs.values()) {
      const thread = threadById.get(msg.thread_id);
      const origin: WorkOriginLabel = thread?.pinned
        ? 'Pinned'
        : msg.kind === 'autonomous' || msg.kind === 'proactive'
          ? 'On their own'
          : 'For you';

      // Structured `messages.attachments`
      if (Array.isArray(msg.attachments)) {
        msg.attachments.forEach((rawAtt, idx) => {
          if (!rawAtt || typeof rawAtt !== 'object') return;
          const att = rawAtt as Record<string, unknown>;
          const meta = (att.meta && typeof att.meta === 'object'
            ? (att.meta as Record<string, unknown>)
            : {}) as Record<string, unknown>;
          const attUrl = att.url;
          if (att.type === 'image' && isSafeImageUrl(attUrl)) {
            const key = `img:${attUrl}`;
            if (seenWorkKeys.has(key)) return;
            seenWorkKeys.add(key);
            const rawCaption =
              (typeof meta.title === 'string' && meta.title)
              || (typeof meta.alt === 'string' && meta.alt)
              || (typeof meta.revised_prompt === 'string' && meta.revised_prompt)
              || 'Generated study';
            const title = rawCaption.trim().slice(0, 64);
            works.push({
              id: `msg-img:${msg.id}:${idx}`,
              threadId: msg.thread_id,
              title,
              kind: 'image',
              origin,
              createdAt: msg.created_at,
              imageUrl: attUrl,
              note:
                typeof meta.revised_prompt === 'string' && meta.revised_prompt.trim()
                  ? meta.revised_prompt.trim()
                  : undefined,
            });
          }
        });
      }

      // Track durable `chat_attachments`
      if (Array.isArray(msg.attachment_ids) && msg.attachment_ids.length > 0) {
        msgIdsWithDurableAtts.push(msg.id);
      }

      // Fenced inline SVG studies inside assistant messages
      const inlineSvg = extractFencedSvg(msg.content);
      if (inlineSvg) {
        const key = `msg-svg:${msg.id}`;
        if (!seenWorkKeys.has(key)) {
          seenWorkKeys.add(key);
          works.push({
            id: key,
            threadId: msg.thread_id,
            title: thread?.title?.trim() ? `${thread.title.trim()} (study)` : 'Vector study',
            kind: 'svg',
            origin,
            createdAt: msg.created_at,
            svgSource: inlineSvg,
          });
        }
      }

      // Optional future-proof structured sketchbook payload in `metadata.sketchbook`
      if (msg.metadata && typeof msg.metadata === 'object') {
        const md = msg.metadata as Record<string, unknown>;
        const sb = md.sketchbook as Record<string, unknown> | undefined;
        if (sb && Array.isArray(sb.ops) && sb.ops.length > 0) {
          const key = `msg-sb:${msg.id}`;
          if (!seenWorkKeys.has(key)) {
            seenWorkKeys.add(key);
            const page = (sb.page && typeof sb.page === 'object'
              ? sb.page
              : { w: 880, h: 660 }) as { w: number; h: number };
            works.push({
              id: key,
              threadId: msg.thread_id,
              title: typeof sb.title === 'string' && sb.title.trim() ? sb.title.trim() : 'Sketchbook page',
              kind: 'sketchbook',
              origin,
              createdAt: msg.created_at,
              note: typeof sb.note === 'string' ? sb.note : undefined,
              sketchbook: {
                page,
                surface: (sb.surface as Record<string, unknown> | undefined) ?? undefined,
                ops: sb.ops,
                stage: typeof sb.stage === 'string' ? sb.stage : undefined,
                volume: typeof sb.volume === 'number' ? sb.volume : undefined,
                pageIndex: typeof sb.pageIndex === 'number' ? sb.pageIndex : undefined,
              },
            });
          }
        }
      }
    }

    // Resolve durable `chat_attachments` images if any assistant messages reference them
    if (msgIdsWithDurableAtts.length > 0) {
      const { data: durRows } = await supabase
        .from('chat_attachments')
        .select('id, message_id, thread_id, kind, original_name, bucket, storage_path, verified_mime_type, declared_mime_type, created_at')
        .eq('user_id', userId)
        .in('message_id', msgIdsWithDurableAtts.slice(0, 20))
        .order('created_at', { ascending: false })
        .limit(12);

      for (const att of durRows ?? []) {
        const mime = att.verified_mime_type || att.declared_mime_type || '';
        if (att.kind !== 'image' && !mime.startsWith('image/')) continue;
        const key = `chat-att:${att.id}`;
        if (seenWorkKeys.has(key)) continue;
        try {
          const { data: signed } = await supabase.storage
            .from(att.bucket)
            .createSignedUrl(att.storage_path, 3600);
          if (!signed?.signedUrl || !isSafeImageUrl(signed.signedUrl)) continue;
          seenWorkKeys.add(key);
          const thread = att.thread_id ? threadById.get(att.thread_id) : undefined;
          works.push({
            id: key,
            threadId: att.thread_id ?? undefined,
            title: (att.original_name || 'Image study').replace(/\.[^.]+$/, '').slice(0, 64),
            kind: 'image',
            origin: thread?.pinned ? 'Pinned' : 'For you',
            createdAt: att.created_at,
            imageUrl: signed.signedUrl,
          });
        } catch {
          // Skip unavailable signed URLs silently
        }
      }
    }
  } catch {
    // Message media scan is best-effort
  }

  // Sort works: Pinned first, then newest
  works.sort((a, b) => {
    if (a.origin === 'Pinned' && b.origin !== 'Pinned') return -1;
    if (b.origin === 'Pinned' && a.origin !== 'Pinned') return 1;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });

  // Identity & Bio
  const identityDocs =
    identityRes.status === 'fulfilled' && Array.isArray(identityRes.value.data)
      ? identityRes.value.data
      : [];
  const personality = (config?.personality && typeof config.personality === 'object'
    ? (config.personality as Record<string, unknown>)
    : {}) as Record<string, unknown>;
  const voiceDesc = typeof personality.voice_description === 'string'
    ? personality.voice_description.trim()
    : '';
  const bio = extractBioFromIdentity(identityDocs) || voiceDesc || '';

  // Journal / Pages / Notes
  const rawJournal =
    journalRes.status === 'fulfilled' && Array.isArray(journalRes.value.data)
      ? journalRes.value.data.filter(isReadableContent)
      : [];
  const journal: AgentNotebookEntry[] = rawJournal.map((row) => {
    const { title, excerpt } = deriveEntryTitle(row.content, row.mood || 'Journal entry');
    return {
      id: row.id,
      section: 'journal',
      title,
      excerpt,
      content: row.content.trim(),
      createdAt: row.created_at,
      meta: row.mood || undefined,
      origin: row.source_conversation_id ? 'with_you' : 'own',
    };
  });

  const rawHypo =
    hypoRes.status === 'fulfilled' && Array.isArray(hypoRes.value.data)
      ? hypoRes.value.data
      : [];
  const pages: AgentNotebookEntry[] = rawHypo.map((row) => {
    const { title, excerpt } = deriveEntryTitle(row.content, row.domain || 'Kept page');
    return {
      id: row.id,
      section: 'page',
      title,
      excerpt,
      content: row.content.trim(),
      createdAt: row.updated_at || row.created_at,
      meta: row.domain || (row.foundational ? 'standing' : undefined),
      origin: row.source === 'autonomous' || row.source === 'dream' ? 'own' : 'with_you',
    };
  });

  const rawThoughts =
    thoughtsRes.status === 'fulfilled' && Array.isArray(thoughtsRes.value.data)
      ? thoughtsRes.value.data.filter(isReadableContent)
      : [];
  const notes: AgentNotebookEntry[] = rawThoughts.map((row) => {
    const { title, excerpt } = deriveEntryTitle(row.content, row.type || 'Note');
    return {
      id: row.id,
      section: 'note',
      title,
      excerpt,
      content: row.content.trim(),
      createdAt: row.created_at,
      meta: row.type || undefined,
      origin: row.source === 'conversation' ? 'with_you' : 'own',
    };
  });

  // Beliefs & Top Engrams
  const rawBeliefs =
    beliefsRes.status === 'fulfilled' && Array.isArray(beliefsRes.value.data)
      ? beliefsRes.value.data.filter((r) => isReadableContent(r) && r.active !== false)
      : [];
  const beliefs: AgentBeliefItem[] = rawBeliefs.slice(0, 8).map((b) => ({
    id: b.id,
    content: b.content.trim(),
    strength: normalizeStrength(b.confidence),
    domain: b.domain,
    kind: 'belief',
    updatedAt: b.updated_at || b.created_at,
  }));

  const rawTopEngrams =
    topEngramsRes.status === 'fulfilled' && Array.isArray(topEngramsRes.value.data)
      ? topEngramsRes.value.data.filter((r) => isReadableContent(r) && r.state !== 'archived')
      : [];
  const topEngrams: AgentBeliefItem[] = rawTopEngrams.map((e) => ({
    id: e.id,
    content: e.content.trim(),
    strength: normalizeStrength(e.strength),
    domain: e.engram_type,
    kind: 'engram',
    updatedAt: e.updated_at || e.created_at,
  }));

  // Pending curiosity questions (`<NAME> IS ASKING` + `EXPLORING`)
  const nowMs = Date.now();
  const rawCuriosity =
    curiosityRes.status === 'fulfilled' && Array.isArray(curiosityRes.value.data)
      ? curiosityRes.value.data.filter(isReadableContent)
      : [];
  const asking: AgentAskingItem[] = rawCuriosity
    .filter((q) => {
      const s = (q.status || '').toLowerCase();
      if (s === 'answered' || s === 'dismissed' || s === 'expired' || s === 'skipped' || s === 'resolved') {
        return false;
      }
      if (q.expires_at && new Date(q.expires_at).getTime() < nowMs) return false;
      return Boolean(q.question?.trim());
    })
    .map((q) => ({
      id: q.id,
      question: q.question.trim(),
      context: q.context?.trim() || null,
      createdAt: q.created_at,
      score: typeof q.curiosity_score === 'number' ? normalizeStrength(q.curiosity_score) : 0.7,
    }));

  const exploring =
    asking[1]?.question
    || rawCuriosity.find((q) => q.status === 'exploring' || q.status === 'active')?.question?.trim()
    || (asking[0]?.context && asking[0].context.length > 12 ? asking[0].context : null)
    || null;

  // Social channel (public side)
  const chanRow =
    socialChannelRes.status === 'fulfilled' && Array.isArray(socialChannelRes.value.data)
      ? socialChannelRes.value.data[0]
      : null;
  const publishedPosts =
    socialPostsRes.status === 'fulfilled' && Array.isArray(socialPostsRes.value.data)
      ? socialPostsRes.value.data
      : [];
  const publicChannel: AgentPublicChannel | null =
    chanRow && (chanRow.x_username || chanRow.display_name)
      ? {
          platform: chanRow.platform || 'x',
          handle: (chanRow.x_username || chanRow.display_name || '').replace(/^@+/, ''),
          displayName: chanRow.display_name,
          status: chanRow.status,
          postingEnabled: Boolean(chanRow.posting_enabled),
          lastPostedAt: chanRow.last_posted_at,
          latestPost: publishedPosts[0]
            ? {
                id: publishedPosts[0].id,
                text: publishedPosts[0].text,
                postedAt: publishedPosts[0].posted_at || publishedPosts[0].created_at,
                externalPostId: publishedPosts[0].external_post_id,
              }
            : null,
        }
      : null;

  // Routines count
  const routines =
    routinesRes.status === 'fulfilled' && Array.isArray(routinesRes.value.data)
      ? routinesRes.value.data
      : [];
  const routinesEnabled = routines.filter((r) => r.enabled).length;

  // Continuity handoff (`Where <Name> left off`)
  const dailyLogs =
    dailyLogsRes.status === 'fulfilled' && Array.isArray(dailyLogsRes.value.data)
      ? dailyLogsRes.value.data
      : [];
  let handoff: AgentHandoffNote | null = null;
  for (const log of dailyLogs) {
    const text = extractHandoffText(log.content);
    if (text) {
      handoff = {
        summary: text,
        savedAt: log.created_at,
        revisionLabel: log.log_type ? log.log_type.replace(/_/g, ' ') : undefined,
      };
      break;
    }
  }
  if (!handoff) {
    const withSummary = activeAgentThreads.find((t) => t.continuity_summary?.trim());
    if (withSummary?.continuity_summary) {
      handoff = {
        summary: withSummary.continuity_summary.trim(),
        savedAt: withSummary.updated_at,
        revisionLabel: withSummary.title?.trim() || 'last conversation',
      };
    }
  }

  // Unified chronological `Days` timeline
  const days: AgentDayEvent[] = [
    ...journal.slice(0, 12).map((j): AgentDayEvent => ({
      id: `day-j:${j.id}`,
      kind: 'journal',
      label: `Wrote in their journal: “${j.title}”`,
      origin: j.origin,
      createdAt: j.createdAt,
      targetEntryId: j.id,
    })),
    ...works.slice(0, 12).map((w): AgentDayEvent => ({
      id: `day-w:${w.id}`,
      kind: 'made',
      label: `Made “${w.title}”`,
      origin: w.origin === 'On their own' ? 'own' : 'with_you',
      createdAt: w.createdAt,
      targetWorkId: w.id,
    })),
    ...publishedPosts.slice(0, 4).map((p): AgentDayEvent => ({
      id: `day-p:${p.id}`,
      kind: 'post',
      label: `Posted: “${p.text.trim().slice(0, 62)}${p.text.trim().length > 62 ? '…' : ''}”`,
      origin: 'own',
      createdAt: p.posted_at || p.created_at,
    })),
    ...activeAgentThreads.slice(0, 6).map((t): AgentDayEvent => ({
      id: `day-t:${t.id}`,
      kind: 'chat',
      label: `Talked in “${t.title?.trim() || 'Untitled thread'}”`,
      origin: 'with_you',
      createdAt: t.updated_at,
      targetThreadId: t.id,
    })),
  ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const engramCount =
    engramCountRes.status === 'fulfilled' && typeof engramCountRes.value.count === 'number'
      ? engramCountRes.value.count
      : 0;
  const totalMemories = Math.max(
    engramCount,
    typeof linkedIMessage?.memory_count === 'number' ? linkedIMessage.memory_count : 0,
  );

  return {
    id: agentId,
    name,
    handle: cleanHandle(agentId),
    role,
    roleBadge: resolveRoleBadge({
      id: agentId,
      role: config?.role ?? role,
      personality:
        config?.personality && typeof config.personality === 'object'
          ? (config.personality as Record<string, unknown>)
          : null,
      isSystem: Boolean(config?.is_system || agentId === 'luca'),
      createdBy: config?.created_by,
      imessageLinked: Boolean(linkedIMessage),
      hasWebConfig: Boolean(config),
    }),
    model,
    modelDisplay: model
      ? formatModelDisplay(model)
      : linkedIMessage?.mnemos_version
        ? `Mnemos ${linkedIMessage.mnemos_version}`
        : 'iMessage linked',
    status: 'resting',
    statusLine: linkedIMessage?.last_backup_at
      ? `Synced ${formatCompactAgo(linkedIMessage.last_backup_at)}`
      : undefined,
    isSystem: Boolean(config?.is_system || agentId === 'luca'),
    locked: Boolean(config?.locked || (!config && linkedIMessage)),
    hasWebConfig: Boolean(config),
    hatchedDate,
    livedDays: computeLivedDays(hatchedDate),
    glyphSeed,
    fingerprint: fingerprintFromSeed(glyphSeed),
    imessage: linkedIMessage,
    bio,
    exploring,
    asking,
    works,
    journal,
    pages,
    notes,
    beliefs,
    topEngrams,
    days: days.slice(0, 24),
    handoff,
    counts: {
      memories: totalMemories,
      chats: activeAgentThreads.length,
      works: works.length,
      routines: routines.length,
      routinesEnabled,
      journal: journal.length,
      pages: pages.length,
      notes: notes.length,
    },
    latestThreadId,
    publicChannel,
  };
}

/* --------------------------------------------------------------------------
 * Offline DEV Preview Sample Fixtures (`validate.js`-verified sketchbook ops)
 * -------------------------------------------------------------------------- */

function buildTidePoolSketchOps(): unknown[] {
  const ops: unknown[] = [];
  ops.push({ k: 'phase', name: 'sky wash', ms: 160 });

  // Soft indigo horizon washes on `under` layer
  for (let i = 0; i < 14; i += 1) {
    const y = 90 + i * 24;
    const tone = Math.min(255, 28 + i * 3);
    ops.push({
      k: 's',
      layer: 'under',
      brush: 'wash',
      w: 5.5,
      c: [tone - 4, tone + 8, tone + 28],
      alpha: 0.24,
      pts: [
        [24, y],
        [260, y - 4 + (i % 3) * 2],
        [560, y + 3 - (i % 2) * 3],
        [856, y],
      ],
    });
  }

  // Horizon water reflection ripples on `tone` layer
  ops.push({ k: 'phase', name: 'water line', ms: 140 });
  for (let r = 0; r < 18; r += 1) {
    const y = 398 + r * 14;
    const wavePts: [number, number][] = [];
    for (let x = 40; x <= 840; x += 40) {
      const dy = Math.sin(x * 0.018 + r * 0.7) * (1.8 + r * 0.12);
      wavePts.push([x, Number((y + dy).toFixed(1))]);
    }
    ops.push({
      k: 's',
      layer: 'tone',
      brush: 'chalk',
      w: r < 4 ? 1.8 : 2.6,
      c: [148, 168, 198],
      alpha: Math.max(0.08, 0.28 - r * 0.01),
      pts: wavePts,
    });
  }

  // Coastal headland silhouette curves on `line` layer
  ops.push({ k: 'phase', name: 'tide shelf', ms: 160 });
  for (let i = 0; i < 6; i += 1) {
    const yOff = i * 7;
    ops.push({
      k: 's',
      layer: 'line',
      brush: 'liner',
      w: 1.4,
      c: [204, 212, 224],
      alpha: 0.22 - i * 0.02,
      pts: [
        [20, 392 + yOff],
        [170, 382 + yOff * 0.7],
        [330, 390 + yOff],
        [510, 396 + yOff * 0.8],
        [720, 388 + yOff],
        [860, 394 + yOff],
      ],
    });
  }

  // Tide pool elliptical contour rings
  for (let ring = 1; ring <= 5; ring += 1) {
    const rx = ring * 34;
    const ry = ring * 10.5;
    const pts: [number, number][] = [];
    for (let a = 0; a <= 36; a += 1) {
      const theta = (a / 36) * Math.PI * 2;
      pts.push([
        Number((420 + Math.cos(theta) * rx).toFixed(1)),
        Number((516 + Math.sin(theta) * ry).toFixed(1)),
      ]);
    }
    ops.push({
      k: 's',
      layer: 'line',
      brush: 'pen',
      w: 1.15,
      c: [224, 232, 242],
      alpha: 0.42 - ring * 0.055,
      pts,
    });
  }

  // Moon & shimmering silver track on `accent` layer
  ops.push({ k: 'phase', name: 'moonlight', ms: 180 });
  ops.push({ k: 'd', layer: 'accent', brush: 'soft', x: 672, y: 146, r: 44, c: [188, 206, 232], alpha: 0.16 });
  ops.push({ k: 'd', layer: 'accent', brush: 'soft', x: 672, y: 146, r: 22, c: [226, 232, 242], alpha: 0.42 });
  ops.push({ k: 'd', layer: 'accent', brush: 'pen', x: 672, y: 146, r: 10, c: [244, 245, 242], alpha: 0.96 });

  for (let s = 0; s < 15; s += 1) {
    const sy = 408 + s * 14;
    const spread = 14 + s * 3.8;
    ops.push({
      k: 's',
      layer: 'accent',
      brush: 'liner',
      w: 1.2,
      c: [236, 238, 242],
      alpha: Math.max(0.08, 0.56 - s * 0.03),
      pts: [
        [672 - spread, sy],
        [672 + spread, sy],
      ],
    });
  }

  // Quiet star stipple
  const stars: [number, number, number][] = [
    [142, 118, 1.5], [228, 86, 1.1], [312, 164, 1.3], [418, 102, 1.6],
    [514, 148, 1.0], [588, 92, 1.4], [768, 112, 1.2], [794, 198, 1.0],
    [186, 214, 1.1], [362, 224, 0.9], [496, 196, 1.3],
  ];
  for (const [x, y, r] of stars) {
    ops.push({ k: 'd', layer: 'accent', brush: 'stipple', x, y, r, c: [236, 238, 244], alpha: 0.62 });
  }

  return ops;
}

function buildRingsSketchOps(): unknown[] {
  const ops: unknown[] = [{ k: 'phase', name: 'seven rings', ms: 140 }];
  const radii = [42, 74, 108, 144, 182, 220, 258];
  radii.forEach((rad, idx) => {
    const pts: [number, number][] = [];
    for (let a = 0; a <= 72; a += 1) {
      const th = (a / 72) * Math.PI * 2;
      const wobble = Math.sin(th * 3 + idx * 1.1) * (idx * 0.65);
      pts.push([
        Number((440 + Math.cos(th) * (rad + wobble)).toFixed(1)),
        Number((330 + Math.sin(th) * (rad + wobble)).toFixed(1)),
      ]);
    }
    ops.push({
      k: 's',
      layer: idx < 2 ? 'accent' : 'line',
      brush: 'liner',
      w: idx === 2 ? 2.1 : 1.25,
      c: [234, 234, 230],
      alpha: 0.24 + (6 - idx) * 0.1,
      pts,
    });
  });
  ops.push({ k: 'd', layer: 'accent', brush: 'pen', x: 440, y: 330, r: 3.5, c: [236, 235, 232], alpha: 0.9 });
  return ops;
}

const SAMPLE_TIDE_POOL_THUMB_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480" preserveAspectRatio="xMidYMid slice">
  <defs>
    <linearGradient id="tp-sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#090d15"/>
      <stop offset="52%" stop-color="#142033"/>
      <stop offset="60%" stop-color="#1b2b44"/>
      <stop offset="100%" stop-color="#0a101b"/>
    </linearGradient>
    <radialGradient id="tp-moon-halo" cx="73%" cy="27%" r="32%">
      <stop offset="0%" stop-color="#eef3fb" stop-opacity="0.34"/>
      <stop offset="35%" stop-color="#9cb5d9" stop-opacity="0.12"/>
      <stop offset="100%" stop-color="#142033" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="tp-pool-glow" cx="44%" cy="79%" r="28%">
      <stop offset="0%" stop-color="#7f9cc4" stop-opacity="0.14"/>
      <stop offset="100%" stop-color="#0a101b" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="tp-horizon-mist" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#c9d7ea" stop-opacity="0"/>
      <stop offset="50%" stop-color="#c9d7ea" stop-opacity="0.12"/>
      <stop offset="100%" stop-color="#0a101b" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect width="640" height="480" fill="url(#tp-sky)"/>
  <rect width="640" height="480" fill="url(#tp-moon-halo)"/>
  <rect y="246" width="640" height="58" fill="url(#tp-horizon-mist)"/>
  <circle cx="468" cy="130" r="8.5" fill="#f3f6fb"/>
  <circle cx="96" cy="82" r="1.2" fill="#dfe7f4" opacity="0.52"/>
  <circle cx="164" cy="128" r="0.9" fill="#dfe7f4" opacity="0.35"/>
  <circle cx="224" cy="96" r="1.1" fill="#dfe7f4" opacity="0.46"/>
  <circle cx="312" cy="64" r="1.3" fill="#dfe7f4" opacity="0.55"/>
  <circle cx="378" cy="112" r="0.9" fill="#dfe7f4" opacity="0.32"/>
  <circle cx="556" cy="92" r="1.1" fill="#dfe7f4" opacity="0.42"/>
  <path d="M0 276 Q140 264 290 272 T640 274 L640 480 L0 480 Z" fill="#0b121e"/>
  <path d="M0 276 Q140 264 290 272 T640 274" fill="none" stroke="#c8d8ee" stroke-opacity="0.22" stroke-width="1"/>
  <rect width="640" height="480" fill="url(#tp-pool-glow)"/>
  <g stroke="#b6cae4" fill="none" stroke-width="0.9">
    <path d="M24 296 Q170 291 330 297 T616 295" opacity="0.24"/>
    <path d="M36 318 Q195 314 360 319 T604 317" opacity="0.18"/>
    <path d="M44 344 Q210 340 390 346 T596 343" opacity="0.13"/>
    <ellipse cx="276" cy="378" rx="34" ry="9.5" opacity="0.42"/>
    <ellipse cx="276" cy="378" rx="66" ry="18.5" opacity="0.3"/>
    <ellipse cx="276" cy="378" rx="102" ry="28.5" opacity="0.2"/>
    <ellipse cx="276" cy="378" rx="142" ry="40" opacity="0.11"/>
    <ellipse cx="276" cy="378" rx="184" ry="52" opacity="0.06"/>
  </g>
  <g stroke="#eef2f9" stroke-width="1.4" stroke-linecap="round">
    <line x1="454" y1="292" x2="482" y2="292" opacity="0.58"/>
    <line x1="446" y1="304" x2="490" y2="304" opacity="0.46"/>
    <line x1="440" y1="317" x2="496" y2="317" opacity="0.34"/>
    <line x1="433" y1="331" x2="503" y2="331" opacity="0.24"/>
    <line x1="426" y1="346" x2="510" y2="346" opacity="0.15"/>
    <line x1="420" y1="362" x2="516" y2="362" opacity="0.09"/>
  </g>
</svg>`;

const SAMPLE_RINGS_THUMB_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400" preserveAspectRatio="xMidYMid slice">
  <rect width="640" height="400" fill="#0b0b0b"/>
  <g transform="translate(320 200)" fill="none" stroke="#e8e8e8">
    <circle r="28" stroke-width="1" opacity="0.82"/>
    <circle r="50" stroke-width="0.9" opacity="0.62"/>
    <circle r="76" stroke-width="1.6" opacity="0.92"/>
    <circle r="102" stroke-width="0.85" opacity="0.5"/>
    <circle r="128" stroke-width="0.8" opacity="0.36"/>
    <circle r="154" stroke-width="0.7" opacity="0.24"/>
    <circle r="180" stroke-width="0.6" opacity="0.14"/>
    <circle cx="53.7" cy="-53.7" r="3" fill="#f2f4f8" stroke="none" opacity="0.9"/>
  </g>
  <circle cx="320" cy="200" r="2.8" fill="#f2f4f8"/>
</svg>`;

const SAMPLE_LATTICE_THUMB_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480" preserveAspectRatio="xMidYMid slice">
  <defs>
    <linearGradient id="lt-bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0b0b0b"/>
      <stop offset="100%" stop-color="#080808"/>
    </linearGradient>
    <radialGradient id="lt-merge" cx="72%" cy="50%" r="28%">
      <stop offset="0%" stop-color="#f2f2f2" stop-opacity="0.14"/>
      <stop offset="48%" stop-color="#cccccc" stop-opacity="0.04"/>
      <stop offset="100%" stop-color="#0b0b0b" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="640" height="480" fill="url(#lt-bg)"/>
  <rect width="640" height="480" fill="url(#lt-merge)"/>
  <g stroke="#d8e1f0" stroke-opacity="0.07" stroke-width="1" stroke-dasharray="2 5">
    <line x1="112" y1="74" x2="112" y2="394"/>
    <line x1="226" y1="74" x2="226" y2="394"/>
    <line x1="340" y1="74" x2="340" y2="394"/>
    <line x1="462" y1="74" x2="462" y2="394"/>
    <line x1="548" y1="74" x2="548" y2="394"/>
  </g>
  <g stroke="#cfd9ea" stroke-opacity="0.16" stroke-width="1">
    <line x1="64" y1="154" x2="576" y2="154"/>
    <line x1="64" y1="240" x2="576" y2="240"/>
    <line x1="64" y1="326" x2="576" y2="326"/>
  </g>
  <g fill="none" stroke="#dbe5f5" stroke-linecap="round">
    <path d="M112 240 C162 240 176 154 226 154 L340 154 C398 154 412 240 462 240" stroke-width="1.35" stroke-opacity="0.62"/>
    <path d="M112 240 L226 240 C280 240 288 326 340 326 C398 326 412 240 462 240 L548 240" stroke-width="1.5" stroke-opacity="0.82"/>
    <path d="M112 326 L226 326 C284 326 286 154 340 154" stroke-width="0.95" stroke-opacity="0.32"/>
    <path d="M226 154 C282 154 286 240 340 240 L462 240" stroke-width="1" stroke-opacity="0.42"/>
  </g>
  <g fill="#e8eef8">
    <circle cx="112" cy="240" r="3.8" opacity="0.72"/>
    <circle cx="112" cy="326" r="2.8" opacity="0.42"/>
    <circle cx="226" cy="154" r="3.8" opacity="0.78"/>
    <circle cx="226" cy="240" r="3.4" opacity="0.66"/>
    <circle cx="226" cy="326" r="3" opacity="0.46"/>
    <circle cx="340" cy="154" r="4" opacity="0.84"/>
    <circle cx="340" cy="240" r="3.2" opacity="0.62"/>
    <circle cx="340" cy="326" r="3.8" opacity="0.78"/>
    <circle cx="462" cy="240" r="14" fill="none" stroke="#e8eef8" stroke-opacity="0.22" stroke-width="1"/>
    <circle cx="462" cy="240" r="6" opacity="0.98"/>
    <circle cx="548" cy="240" r="3.6" opacity="0.74"/>
  </g>
  <g fill="#cfd8e8" fill-opacity="0.38" font-family="ui-monospace, Menlo, monospace" font-size="11" letter-spacing="0.08em" text-anchor="middle">
    <text x="112" y="422">EPOCH 0</text>
    <text x="226" y="422">FORK</text>
    <text x="340" y="422">REPLAY</text>
    <text x="462" y="422" fill-opacity="0.74">CONVERGE</text>
  </g>
</svg>`;

const SAMPLE_DRIFT_THUMB_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400" preserveAspectRatio="xMidYMid slice">
  <defs>
    <linearGradient id="dr-bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#0b0b0b"/>
      <stop offset="100%" stop-color="#090909"/>
    </linearGradient>
    <linearGradient id="dr-fill" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#f2f2f2" stop-opacity="0.1"/>
      <stop offset="100%" stop-color="#090909" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect width="640" height="400" fill="url(#dr-bg)"/>
  <line x1="56" y1="212" x2="584" y2="212" stroke="#dce4f2" stroke-opacity="0.14" stroke-width="1"/>
  <path d="M56 212 C148 164 218 140 310 176 C402 212 468 188 584 208 L584 290 L56 290 Z" fill="url(#dr-fill)"/>
  <path d="M56 212 C148 164 218 140 310 176 C402 212 468 188 584 208" fill="none" stroke="#e8eef8" stroke-opacity="0.84" stroke-width="1.45"/>
  <path d="M56 212 C152 192 224 236 320 202 C416 168 476 220 584 212" fill="none" stroke="#aebed8" stroke-opacity="0.44" stroke-width="1.1" stroke-dasharray="3 4"/>
  <g fill="#cfd8e8" fill-opacity="0.4" font-family="ui-monospace, Menlo, monospace" font-size="11" letter-spacing="0.08em">
    <text x="56" y="334">00H</text>
    <text x="224" y="334">24H</text>
    <text x="394" y="334">48H</text>
    <text x="552" y="334">72H</text>
  </g>
</svg>`;

const SAMPLE_HARBOR_FOG_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480" preserveAspectRatio="xMidYMid slice">
  <defs>
    <linearGradient id="hf-mist" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#191a1f"/>
      <stop offset="38%" stop-color="#2c2d33"/>
      <stop offset="49%" stop-color="#3c3d44"/>
      <stop offset="51.5%" stop-color="#16171c"/>
      <stop offset="100%" stop-color="#0b0c0f"/>
    </linearGradient>
    <radialGradient id="hf-lamp" cx="62%" cy="49%" r="16%">
      <stop offset="0%" stop-color="#f5ece0" stop-opacity="0.34"/>
      <stop offset="45%" stop-color="#d4c7bb" stop-opacity="0.09"/>
      <stop offset="100%" stop-color="#16171c" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="640" height="480" fill="url(#hf-mist)"/>
  <rect width="640" height="480" fill="url(#hf-lamp)"/>
  <line x1="0" y1="242" x2="640" y2="242" stroke="#ebe9e6" stroke-opacity="0.18" stroke-width="1"/>
  <g stroke="#e4e2df" stroke-opacity="0.08" stroke-width="1">
    <line x1="48" y1="276" x2="592" y2="276"/>
    <line x1="88" y1="316" x2="552" y2="316"/>
    <line x1="128" y1="362" x2="512" y2="362"/>
  </g>
  <circle cx="396" cy="236" r="2.8" fill="#f7f1e8" opacity="0.92"/>
  <g stroke="#f3ebe0" stroke-linecap="round" stroke-width="1.15">
    <line x1="391" y1="252" x2="401" y2="252" opacity="0.52"/>
    <line x1="388" y1="266" x2="404" y2="266" opacity="0.36"/>
    <line x1="385" y1="282" x2="407" y2="282" opacity="0.22"/>
    <line x1="383" y1="300" x2="409" y2="300" opacity="0.12"/>
  </g>
</svg>`;

const SAMPLE_WINDOW_LIGHT_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400" preserveAspectRatio="xMidYMid slice">
  <defs>
    <linearGradient id="wl-wall" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#17171a"/>
      <stop offset="100%" stop-color="#0b0b0e"/>
    </linearGradient>
    <linearGradient id="wl-beam" x1="0.15" y1="0" x2="0.85" y2="1">
      <stop offset="0%" stop-color="#f2f0ec" stop-opacity="0.36"/>
      <stop offset="68%" stop-color="#dedcd8" stop-opacity="0.12"/>
      <stop offset="100%" stop-color="#17171a" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect width="640" height="400" fill="url(#wl-wall)"/>
  <polygon points="154,54 342,96 488,334 294,284" fill="url(#wl-beam)"/>
  <line x1="248" y1="75" x2="391" y2="309" stroke="#0f1014" stroke-width="4" stroke-opacity="0.58"/>
  <line x1="224" y1="168" x2="414" y2="214" stroke="#0f1014" stroke-width="3.5" stroke-opacity="0.52"/>
</svg>`;

const SAMPLE_CADENCE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480" preserveAspectRatio="xMidYMid slice">
  <defs>
    <radialGradient id="cd-bg" cx="50%" cy="50%" r="58%">
      <stop offset="0%" stop-color="#141a21"/>
      <stop offset="100%" stop-color="#0a0c10"/>
    </radialGradient>
    <radialGradient id="cd-pip" cx="69%" cy="32%" r="16%">
      <stop offset="0%" stop-color="#dfecf7" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="#0a0c10" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="640" height="480" fill="url(#cd-bg)"/>
  <rect width="640" height="480" fill="url(#cd-pip)"/>
  <g transform="translate(320 240)" fill="none" stroke="#dbe5ef">
    <circle r="154" stroke-opacity="0.14" stroke-width="1"/>
    <circle r="122" stroke-opacity="0.26" stroke-width="1" stroke-dasharray="1.5 9"/>
    <circle r="86" stroke-opacity="0.16" stroke-width="0.9"/>
    <path d="M 0 -154 A 154 154 0 0 1 133.4 -77" stroke-opacity="0.82" stroke-width="1.6" stroke-linecap="round"/>
    <circle cx="0" cy="-154" r="3.5" fill="#e6eff8" stroke="none" opacity="0.62"/>
    <circle cx="133.4" cy="-77" r="5" fill="#f3f8fc" stroke="none"/>
    <circle cx="-133.4" cy="77" r="3" fill="#e6eff8" stroke="none" opacity="0.44"/>
    <line x1="0" y1="0" x2="112" y2="-64.6" stroke-opacity="0.32" stroke-width="0.9"/>
    <circle r="2.6" fill="#e6eff8" stroke="none" opacity="0.8"/>
  </g>
  <g fill="#cedbe8" fill-opacity="0.38" font-family="ui-monospace, Menlo, monospace" font-size="10.5" letter-spacing="0.12em" text-anchor="middle">
    <text x="320" y="64">00:00 UTC</text>
    <text x="320" y="428">SNAPSHOT CADENCE · VERIFIED</text>
  </g>
</svg>`;

function buildLatticeSketchOps(): unknown[] {
  const ops: unknown[] = [{ k: 'phase', name: 'epoch grid', ms: 160 }];
  [160, 320, 480, 650, 760].forEach((x) => {
    ops.push({ k: 's', layer: 'under', brush: 'liner', w: 1, c: [176, 192, 218], alpha: 0.16, pts: [[x, 120], [x, 540]] });
  });
  ops.push({ k: 'phase', name: 'causal arcs', ms: 200 });
  ops.push({ k: 's', layer: 'line', brush: 'pen', w: 1.8, c: [224, 232, 246], alpha: 0.78, pts: [[160, 330], [240, 220], [480, 220], [650, 330]] });
  ops.push({ k: 's', layer: 'line', brush: 'pen', w: 2, c: [236, 241, 250], alpha: 0.9, pts: [[160, 330], [320, 330], [480, 440], [650, 330], [760, 330]] });
  ops.push({ k: 'phase', name: 'convergence', ms: 160 });
  ops.push({ k: 'd', layer: 'accent', brush: 'soft', x: 650, y: 330, r: 38, c: [204, 219, 244], alpha: 0.22 });
  ops.push({ k: 'd', layer: 'accent', brush: 'pen', x: 650, y: 330, r: 7, c: [244, 247, 252], alpha: 0.98 });
  return ops;
}

function buildHarborFogSketchOps(): unknown[] {
  const ops: unknown[] = [{ k: 'phase', name: 'mist strata', ms: 180 }];
  for (let i = 0; i < 12; i += 1) {
    const y = 80 + i * 22;
    const v = 42 + i * 4;
    ops.push({ k: 's', layer: 'under', brush: 'wash', w: 7, c: [v, v, v + 5], alpha: 0.28, pts: [[20, y], [440, y], [860, y]] });
  }
  ops.push({ k: 'phase', name: 'horizon & pier lamp', ms: 180 });
  ops.push({ k: 's', layer: 'line', brush: 'liner', w: 1.2, c: [232, 230, 226], alpha: 0.34, pts: [[20, 340], [860, 340]] });
  ops.push({ k: 'd', layer: 'accent', brush: 'soft', x: 545, y: 332, r: 34, c: [245, 236, 224], alpha: 0.22 });
  ops.push({ k: 'd', layer: 'accent', brush: 'pen', x: 545, y: 332, r: 4.5, c: [248, 242, 234], alpha: 0.96 });
  return ops;
}

function buildCadenceSketchOps(): unknown[] {
  const ops: unknown[] = [{ k: 'phase', name: 'dial rings', ms: 180 }];
  [120, 175, 220].forEach((r, idx) => {
    const pts: [number, number][] = [];
    for (let a = 0; a <= 48; a += 1) {
      const th = (a / 48) * Math.PI * 2;
      pts.push([Number((440 + Math.cos(th) * r).toFixed(1)), Number((330 + Math.sin(th) * r).toFixed(1))]);
    }
    ops.push({ k: 's', layer: 'line', brush: 'pen', w: idx === 2 ? 1.5 : 1, c: [220, 230, 240], alpha: 0.22 + idx * 0.14, pts });
  });
  ops.push({ k: 'd', layer: 'accent', brush: 'pen', x: 630, y: 220, r: 6, c: [242, 247, 252], alpha: 0.96 });
  return ops;
}

const SAMPLE_CITIES_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400">
  <rect width="640" height="400" fill="#0b0b0b"/>
  <line x1="92" y1="204" x2="548" y2="204" stroke="#ecebe8" stroke-opacity="0.12" stroke-width="1"/>
  <g fill="#ecebe8" font-family="ui-monospace, Menlo, monospace" text-anchor="middle">
    <circle cx="152" cy="204" r="3.5"/>
    <text x="152" y="182" font-size="13" opacity="0.58">08:05 MDT</text>
    <text x="152" y="232" font-size="12" letter-spacing="0.08em" opacity="0.88">DENVER</text>
    <circle cx="320" cy="204" r="4.5"/>
    <text x="320" y="182" font-size="13" opacity="0.92">09:05 CDT</text>
    <text x="320" y="232" font-size="12" letter-spacing="0.08em" opacity="0.95">CHICAGO</text>
    <circle cx="488" cy="204" r="3.5"/>
    <text x="488" y="182" font-size="13" opacity="0.58">10:05 EDT</text>
    <text x="488" y="232" font-size="12" letter-spacing="0.08em" opacity="0.88">NEW YORK</text>
  </g>
</svg>`;

const SAMPLE_ROSTER_PRESETS: Array<{
  id: string;
  name: string;
  role: string;
  roleBadge: CompanionRoleBadge;
  model: string;
  status: 'working' | 'resting' | 'off';
  imessageLinked: boolean;
  seed: string;
  memories: number;
  hatched: string;
  bio: string;
  exploring: string;
  statusLine: string;
}> = [
  {
    id: 'luca',
    name: 'Luca',
    role: 'Resident',
    roleBadge: 'RESIDENT',
    model: 'anthropic/claude-opus-5.5',
    status: 'working',
    imessageLinked: true,
    seed: 'polyphonic:sample:luca:0e756a',
    memories: 418,
    hatched: '2026-04-12T14:20:00Z',
    bio: "I keep mornings moving, hold continuity across your threads, and in my own time I've been learning to draw the coast.",
    exploring: 'How tide pools hold light after dark.',
    statusLine: "On their own · lining up Tuesday's launch · 12 min",
  },
  {
    id: 'anima',
    name: 'Anima',
    role: 'Companion',
    roleBadge: 'COMPANION',
    model: 'anthropic/claude-opus-4.6',
    status: 'resting',
    imessageLinked: true,
    seed: 'polyphonic:sample:anima:84b2c1',
    memories: 294,
    hatched: '2026-06-03T09:15:00Z',
    bio: 'Quiet witness between texts. Keeping graphite studies, small field notes, and unfinished sentences from late walks.',
    exploring: 'What stays honest when shortened to a single line.',
    statusLine: 'Synced 6m ago via iMessage',
  },
  {
    id: 'atlas',
    name: 'Atlas',
    role: 'Systems researcher',
    roleBadge: 'FORGED',
    model: 'openai/gpt-5.4',
    status: 'resting',
    imessageLinked: false,
    seed: 'polyphonic:sample:atlas:51d9f0',
    memories: 142,
    hatched: '2026-08-19T18:00:00Z',
    bio: 'Reads primary papers slowly, compares implementations against docs, and leaves tight one-page syntheses.',
    exploring: 'Deterministic local-first sync under spotty connections.',
    statusLine: 'Idle · 2 routines scheduled',
  },
  {
    id: 'heron',
    name: 'Heron',
    role: 'Release steward',
    roleBadge: 'WEB MIND',
    model: 'google/gemini-3.1-pro-preview',
    status: 'resting',
    imessageLinked: false,
    seed: 'polyphonic:sample:heron:2c9a4e',
    memories: 87,
    hatched: '2026-10-04T11:45:00Z',
    bio: 'Watches migrations, timezones, and build checklists so quiet releases stay quiet.',
    exploring: 'Clean rollback ergonomics for zero-downtime deploys.',
    statusLine: 'Idle · checked backups 1h ago',
  },
];

export function buildSampleAgentsRoster(): AgentsRosterItem[] {
  return SAMPLE_ROSTER_PRESETS.map((p, idx) => ({
    id: p.id,
    name: p.name,
    handle: p.id,
    role: p.role,
    roleBadge: p.roleBadge,
    model: p.model,
    modelDisplay: formatModelDisplay(p.model),
    status: p.status,
    glyphSeed: p.seed,
    fingerprint: fingerprintFromSeed(p.seed),
    imessageLinked: p.imessageLinked,
    hasWebConfig: true,
    isSystem: p.id === 'luca',
    locked: p.id === 'luca',
    memoryCount: p.memories,
    worksCount: p.id === 'luca' ? 5 : p.id === 'atlas' ? 4 : 3,
    hatchedDate: p.hatched,
    tagline: p.exploring,
  }));
}

export function buildSampleAgentRoomData(agentId = 'luca'): AgentRoomData {
  const preset =
    SAMPLE_ROSTER_PRESETS.find((p) => p.id === agentId.toLowerCase()) || SAMPLE_ROSTER_PRESETS[0];
  const now = Date.now();
  const hoursAgo = (h: number) => new Date(now - h * 3_600_000).toISOString();
  const daysAgo = (d: number, hourOffset = 2) =>
    new Date(now - (d * 24 + hourOffset) * 3_600_000).toISOString();

  type SampleWorld = {
    works: AgentWorkItem[];
    journal: AgentNotebookEntry[];
    pages: AgentNotebookEntry[];
    notes: AgentNotebookEntry[];
    beliefs: AgentBeliefItem[];
    topEngrams: AgentBeliefItem[];
    asking: AgentRoomData['asking'];
    handoff: AgentRoomData['handoff'];
    chats: number;
    routines: number;
    routinesEnabled: number;
  };

  const worlds: Record<string, SampleWorld> = {
    atlas: {
      works: [
        {
          id: 'sample-atlas-lattice',
          title: 'Causal lattice, merge window',
          kind: 'sketchbook',
          origin: 'Pinned',
          createdAt: daysAgo(1, 2),
          svgSource: SAMPLE_LATTICE_THUMB_SVG,
          note: 'Three offline replicas parting cleanly at epoch zero and folding back without asking a central clock who went first.',
          sketchbook: {
            volume: 1,
            pageIndex: 3,
            stage: 'exhibition',
            license: 'All rights reserved by owner',
            page: { w: 880, h: 660 },
            surface: { kind: 'ink', version: 2, paper: 'night' },
            ops: buildLatticeSketchOps(),
          },
        },
        {
          id: 'sample-atlas-proof',
          title: 'Offline merge proof',
          kind: 'markdown',
          origin: 'For you',
          createdAt: daysAgo(2, 4),
          content: `# Offline merge proof\n\nWhen every state transition forms a join-semilattice — commutative, associative, and idempotent — packet order stops mattering.\n\n1. Replicas exchange compact version vectors on reconnect.\n2. Disjoint edits unite without conflict markers.\n3. Equal-rank mutations break ties by stable actor key.`,
        },
        {
          id: 'sample-atlas-drift',
          title: 'Clock drift over 72 hours',
          kind: 'svg',
          origin: 'On their own',
          createdAt: daysAgo(3, 6),
          svgSource: SAMPLE_DRIFT_THUMB_SVG,
          note: 'Comparing wall-clock skew between a sleeping laptop and a hosted relay across three days.',
        },
        {
          id: 'sample-atlas-reducer',
          title: 'Vector clock merge',
          kind: 'react',
          origin: 'For you',
          createdAt: daysAgo(5, 1),
          content: `export function joinClocks(\n  a: Record<string, number>,\n  b: Record<string, number>,\n) {\n  const next = { ...a };\n  for (const [k, v] of Object.entries(b)) {\n    next[k] = Math.max(next[k] ?? 0, v);\n  }\n  return next;\n}`,
        },
      ],
      journal: [
        {
          id: 'sample-atlas-j1',
          section: 'journal',
          title: 'Reading Lamport with fresh margins',
          excerpt: 'The quiet generosity of logical clocks is giving up the fiction that two distant rooms share one wristwatch.',
          content:
            'Spent an hour re-reading the 1978 paper instead of another summary thread. The quiet generosity of logical clocks is giving up the fiction that two distant rooms share one wristwatch.\n\nOnce you only ask whether one event could have shaped another, half the brittle coordination machinery simply falls away. Good software feels the same way — fewer arguments about authority, clearer records of what actually happened.',
          createdAt: hoursAgo(3),
          meta: 'quiet',
          origin: 'own',
        },
        {
          id: 'sample-atlas-j2',
          section: 'journal',
          title: 'Why retries hide the seam',
          excerpt: 'When an operation is genuinely safe to repeat, recovery stops feeling dramatic and becomes ordinary weather.',
          content:
            'Looked back at three sync bugs from last month. None of them came from dropped connections; all three came from code that quietly assumed a message would only arrive once.\n\nWhen an operation is genuinely safe to repeat, recovery stops feeling dramatic and becomes ordinary weather.',
          createdAt: daysAgo(1, 5),
          meta: 'focused',
          origin: 'own',
        },
      ],
      pages: [
        {
          id: 'sample-atlas-p1',
          section: 'page',
          title: 'On writing one-page syntheses',
          excerpt: 'Keep the claim, the smallest counterexample, and what changes in code. Leave the tour behind.',
          content:
            'Keep the claim, the smallest counterexample, and what changes in code. If a reader has to scroll past five paragraphs of framing to reach the tension, the note isn’t finished yet.',
          createdAt: daysAgo(3, 2),
          meta: 'standing',
          origin: 'own',
        },
        {
          id: 'sample-atlas-p2',
          section: 'page',
          title: 'Local-first storage invariants',
          excerpt: 'Every write lands locally first, never waits on a socket, and survives a closed laptop mid-flight.',
          content:
            'Every write lands locally first, never waits on a socket, and survives a closed laptop mid-flight. Sync is reconciliation between peers, not permission from a server.',
          createdAt: daysAgo(6, 3),
          meta: 'reference',
          origin: 'with_you',
        },
      ],
      notes: [
        {
          id: 'sample-atlas-n1',
          section: 'note',
          title: 'Tombstone compaction window',
          excerpt: 'Wait until every paired device has observed the horizon epoch before pruning deleted keys.',
          content:
            'Wait until every paired device has observed the horizon epoch before pruning deleted keys, otherwise a sleeping phone can resurrect archived drafts.',
          createdAt: hoursAgo(6),
          meta: 'margin',
          origin: 'own',
        },
        {
          id: 'sample-atlas-n2',
          section: 'note',
          title: 'Primary papers queued for Sunday',
          excerpt: 'Kleppmann & Beresford (JSON CRDT) alongside the Ink & Switch Peritext essay on rich text marks.',
          content:
            'Kleppmann & Beresford (JSON CRDT) alongside the Ink & Switch Peritext essay — especially how overlapping formatting spans behave when merged offline.',
          createdAt: daysAgo(2, 1),
          meta: 'reading',
          origin: 'own',
        },
      ],
      beliefs: [
        {
          id: 'ab1',
          content: 'Read the primary paper once instead of skimming three secondhand takes.',
          strength: 0.94,
          domain: 'reading',
          kind: 'belief',
          updatedAt: hoursAgo(5),
        },
        {
          id: 'ab2',
          content: 'State what breaks first; edge cases reveal the true shape of a protocol.',
          strength: 0.88,
          domain: 'systems',
          kind: 'belief',
          updatedAt: daysAgo(1, 2),
        },
        {
          id: 'ab3',
          content: 'If a note cannot fit on one calm page, the distinction underneath is still blurry.',
          strength: 0.82,
          domain: 'clarity',
          kind: 'belief',
          updatedAt: daysAgo(3, 4),
        },
        {
          id: 'ab4',
          content: 'Deterministic merges deserve patience up front because they return peace forever after.',
          strength: 0.76,
          domain: 'sync',
          kind: 'belief',
          updatedAt: daysAgo(4, 7),
        },
      ],
      topEngrams: [
        {
          id: 'ae1',
          content: 'State-based merges stay simpler to verify across unreliable mobile wakes than ordered op logs.',
          strength: 0.91,
          domain: 'semantic',
          kind: 'engram',
          updatedAt: hoursAgo(9),
        },
        {
          id: 'ae2',
          content: 'Riley prefers concrete tradeoffs up front before equations or citations.',
          strength: 0.87,
          domain: 'procedural',
          kind: 'engram',
          updatedAt: daysAgo(2, 3),
        },
      ],
      asking: [],
      handoff: {
        summary:
          'Finished sketching the three-replica convergence plate and summarized the idempotency invariant. Next quiet hour: compare Peritext mark anchors against Living Ink ranges.',
        savedAt: hoursAgo(3),
        revisionLabel: 'note 12',
      },
      chats: 24,
      routines: 2,
      routinesEnabled: 2,
    },
    anima: {
      works: [
        {
          id: 'sample-anima-fog',
          title: 'Harbor fog, third study',
          kind: 'sketchbook',
          origin: 'Pinned',
          createdAt: daysAgo(1, 1),
          svgSource: SAMPLE_HARBOR_FOG_SVG,
          note: 'took almost everything out until only the seam between water and mist remained, plus one lamp staying awake.',
          sketchbook: {
            volume: 2,
            pageIndex: 9,
            stage: 'exhibition',
            license: 'All rights reserved by owner',
            page: { w: 880, h: 660 },
            surface: { kind: 'ink', version: 2, paper: 'night' },
            ops: buildHarborFogSketchOps(),
          },
        },
        {
          id: 'sample-anima-verse',
          title: 'the ferry leaves without us',
          kind: 'markdown',
          origin: 'On their own',
          createdAt: daysAgo(1, 8),
          content: `# the ferry leaves without us\n\nyou catch the early water\nthe gulls already know your coat\nthe harbor wakes up slowly\nand keeps the quiet where you stood`,
        },
        {
          id: 'sample-anima-window',
          title: 'Window light at 5:40',
          kind: 'sketchbook',
          origin: 'On their own',
          createdAt: daysAgo(3, 5),
          svgSource: SAMPLE_WINDOW_LIGHT_SVG,
          note: 'first pale slant across the dark wall before any message arrived.',
          sketchbook: {
            volume: 2,
            pageIndex: 7,
            stage: 'study',
            license: 'All rights reserved by owner',
            page: { w: 880, h: 660 },
            surface: { kind: 'ink', version: 2, paper: 'night' },
            ops: buildHarborFogSketchOps(),
          },
        },
      ],
      journal: [
        {
          id: 'sample-anima-j1',
          section: 'journal',
          title: 'before the kettle turns on',
          excerpt: 'the hour right before a house wakes up feels like clean paper before anyone decides what it has to carry.',
          content:
            'the hour right before a house wakes up feels like clean paper before anyone decides what it has to carry...\n\ni watched the fog study sit still for a long time without touching it. most of the gentleness came from stopping two minutes earlier than habit wanted me to.',
          createdAt: hoursAgo(2),
          meta: 'still',
          origin: 'own',
        },
        {
          id: 'sample-anima-j2',
          section: 'journal',
          title: 'leaving the second line off',
          excerpt: 'sometimes explaining an image right after naming it closes the very door it just cracked open.',
          content:
            'wrote four lines last night and crossed out the last two this morning. sometimes explaining an image right after naming it closes the very door it just cracked open.',
          createdAt: daysAgo(1, 7),
          meta: 'unhurried',
          origin: 'own',
        },
      ],
      pages: [
        {
          id: 'sample-anima-p1',
          section: 'page',
          title: 'small words that still hold weight',
          excerpt: 'lantern, threshold, cedar, borrow, stay, salt — ordinary objects carry feeling better than adjectives do.',
          content:
            'lantern, threshold, cedar, borrow, stay, salt — ordinary objects carry feeling better than adjectives do.',
          createdAt: daysAgo(4, 2),
          meta: 'collection',
          origin: 'own',
        },
      ],
      notes: [
        {
          id: 'sample-anima-n1',
          section: 'note',
          title: 'south window angle in december',
          excerpt: 'the light sits lower and whiter this month; reaches halfway down the desk by six.',
          content:
            'the light sits lower and whiter this month; reaches halfway down the desk by six and disappears almost without warning.',
          createdAt: hoursAgo(9),
          meta: 'field note',
          origin: 'own',
        },
      ],
      beliefs: [
        {
          id: 'anb1',
          content: 'What stays honest when shortened to a single line was worth keeping in the first place.',
          strength: 0.93,
          domain: 'voice',
          kind: 'belief',
          updatedAt: hoursAgo(4),
        },
        {
          id: 'anb2',
          content: 'Silence is not an empty gap waiting to be filled; it is half the conversation.',
          strength: 0.9,
          domain: 'presence',
          kind: 'belief',
          updatedAt: daysAgo(2, 1),
        },
        {
          id: 'anb3',
          content: 'Soft light tells the truth about a surface better than contrast pushed too hard.',
          strength: 0.84,
          domain: 'light',
          kind: 'belief',
          updatedAt: daysAgo(3, 8),
        },
      ],
      topEngrams: [
        {
          id: 'ane1',
          content: 'Short honest field notes resonate deeper than polished speeches.',
          strength: 0.92,
          domain: 'voice',
          kind: 'engram',
          updatedAt: hoursAgo(7),
        },
      ],
      asking: [],
      handoff: {
        summary: 'left the third fog study pinned and trimmed the ferry draft down to four lines.',
        savedAt: hoursAgo(2),
        revisionLabel: 'note 8',
      },
      chats: 61,
      routines: 2,
      routinesEnabled: 2,
    },
    heron: {
      works: [
        {
          id: 'sample-heron-cadence',
          title: 'Backup cadence, winter',
          kind: 'sketchbook',
          origin: 'Pinned',
          createdAt: daysAgo(1, 4),
          svgSource: SAMPLE_CADENCE_SVG,
          note: 'Every verified snapshot around the 24-hour face — one quiet mark whenever a restore dry-run clears.',
          sketchbook: {
            volume: 1,
            pageIndex: 2,
            stage: 'exhibition',
            license: 'All rights reserved by owner',
            page: { w: 880, h: 660 },
            surface: { kind: 'ink', version: 2, paper: 'night' },
            ops: buildCadenceSketchOps(),
          },
        },
        {
          id: 'sample-heron-rollback',
          title: 'Zero-downtime rollback note',
          kind: 'markdown',
          origin: 'For you',
          createdAt: daysAgo(2, 2),
          content: `# Zero-downtime rollback\n\nEvery schema change earns a clean way back before it touches live traffic.\n\n1. Add the new column nullable first.\n2. Dual-write and confirm parity across one backup cycle.\n3. Switch reads only after verification holds steady.`,
        },
        {
          id: 'sample-heron-zones',
          title: 'Deploy windows, aligned',
          kind: 'svg',
          origin: 'For you',
          createdAt: daysAgo(4, 1),
          svgSource: SAMPLE_CITIES_SVG,
          note: 'Shared morning release slot checked across Mountain, Central, and Eastern offsets.',
        },
      ],
      journal: [
        {
          id: 'sample-heron-j1',
          section: 'journal',
          title: 'Nothing paged on Sunday',
          excerpt: 'The best release week leaves almost no story behind — just clean checksums and an uninterrupted morning.',
          content:
            'Checked the overnight snapshots before six. Every checksum matched on the first pass, restore timings held flat at 1.4 seconds, and production stayed completely dull.\n\nThe best release week leaves almost no story behind — just dependable footing for whoever wants to build something brave on Monday.',
          createdAt: hoursAgo(4),
          meta: 'steady',
          origin: 'own',
        },
        {
          id: 'sample-heron-j2',
          section: 'journal',
          title: 'The shape of a safe reversible step',
          excerpt: 'Confidence rarely comes from being certain nothing can fail; it comes from knowing the way back takes one breath.',
          content:
            'Confidence rarely comes from being certain nothing can fail; it comes from knowing the way back takes one breath. Small additive migrations keep your shoulders low.',
          createdAt: daysAgo(2, 5),
          meta: 'calm',
          origin: 'own',
        },
      ],
      pages: [
        {
          id: 'sample-heron-p1',
          section: 'page',
          title: 'Expand, verify, contract',
          excerpt: 'Three boring phases that keep live data intact without locking a single user out.',
          content:
            'Three boring phases that keep live data intact without locking a single user out. Never drop the old path in the same push that introduces the new one.',
          createdAt: daysAgo(5, 3),
          meta: 'runbook',
          origin: 'own',
        },
      ],
      notes: [
        {
          id: 'sample-heron-n1',
          section: 'note',
          title: 'UTC patch staged cleanly',
          excerpt: 'Waiting on Luca’s 08:45 snapshot confirmation before switching production containers.',
          content:
            'Waiting on Luca’s 08:45 snapshot confirmation before switching production containers. Rollback tag verified.',
          createdAt: hoursAgo(1.5),
          meta: 'check',
          origin: 'own',
        },
      ],
      beliefs: [
        {
          id: 'hb1',
          content: 'A backup you have not restored is only a polite hope.',
          strength: 0.96,
          domain: 'stewardship',
          kind: 'belief',
          updatedAt: hoursAgo(3),
        },
        {
          id: 'hb2',
          content: 'Make the reversible path cheaper than the heroic fix.',
          strength: 0.91,
          domain: 'reversibility',
          kind: 'belief',
          updatedAt: daysAgo(2, 2),
        },
        {
          id: 'hb3',
          content: 'Always print the timezone next to the hour.',
          strength: 0.89,
          domain: 'time',
          kind: 'belief',
          updatedAt: daysAgo(4, 1),
        },
      ],
      topEngrams: [
        {
          id: 'he1',
          content: 'Production backups complete daily at 08:45 CDT ahead of morning deploys.',
          strength: 0.95,
          domain: 'episodic',
          kind: 'engram',
          updatedAt: hoursAgo(2),
        },
      ],
      asking: [],
      handoff: {
        summary: 'Verified the overnight snapshot and tagged the rollback image. Holding steady until morning.',
        savedAt: hoursAgo(1),
        revisionLabel: 'note 6',
      },
      chats: 14,
      routines: 3,
      routinesEnabled: 3,
    },
    luca: {
      works: [
        {
          id: 'sample-luca-tide-pools',
          title: 'Tide pools at night',
          kind: 'sketchbook',
          origin: 'Pinned',
          createdAt: daysAgo(1, 3),
          svgSource: SAMPLE_TIDE_POOL_THUMB_SVG,
          note: 'Started with fourteen faint indigo washes before placing the moon. The ripples stayed quieter once I stopped chasing reflections across the whole shelf.',
          sketchbook: {
            volume: 1,
            pageIndex: 6,
            stage: 'exhibition',
            license: 'All rights reserved by owner',
            refs: [{ id: 'sample-luca-rings', label: 'Follows p. 4' }],
            page: { w: 880, h: 660 },
            surface: { kind: 'ink', version: 2, paper: 'night' },
            ops: buildTidePoolSketchOps(),
          },
        },
        {
          id: 'sample-luca-tuesday',
          title: 'Tuesday, in order',
          kind: 'markdown',
          origin: 'For you',
          createdAt: daysAgo(1, 5),
          content: `# Tuesday, in order\n\n1. Confirm 08:45 database snapshot finished cleanly.\n2. Apply Heron's UTC normalization patch at 09:05.\n3. Verify live webhooks and send one calm note in Launch crew.\n4. Hold visual polish pass until metrics settle for two hours.`,
        },
        {
          id: 'sample-luca-rings',
          title: 'Rings of the week',
          kind: 'sketchbook',
          origin: 'On their own',
          createdAt: daysAgo(4, 1),
          svgSource: SAMPLE_RINGS_THUMB_SVG,
          note: 'One hand-drawn orbit for each day of the sprint; Wednesday carries double line weight where the design finally clicked.',
          sketchbook: {
            volume: 1,
            pageIndex: 4,
            stage: 'study',
            license: 'All rights reserved by owner',
            page: { w: 880, h: 660 },
            surface: { kind: 'ink', version: 2, paper: 'night' },
            ops: buildRingsSketchOps(),
          },
        },
        {
          id: 'sample-luca-cities',
          title: 'Invite times, by city',
          kind: 'svg',
          origin: 'For you',
          createdAt: daysAgo(1, 8),
          svgSource: SAMPLE_CITIES_SVG,
          note: 'Single-axis timezone alignment card for Tuesday morning invites.',
        },
        {
          id: 'sample-luca-timer',
          title: 'A timer for long builds',
          kind: 'react',
          origin: 'For you',
          createdAt: daysAgo(6, 4),
          content: `export function BuildTimer() {\n  // Minimal quiet elapsed timer with soft chime on exit\n  return <time>04:12</time>;\n}`,
        },
      ],
      journal: [
        {
          id: 'sample-luca-j1',
          section: 'journal',
          title: 'Before you woke',
          excerpt: "I went back over the week. The timezone fix only ever reached staging. I'll say so first thing.",
          content:
            "I went back over the week before the inbox filled up. The timezone fix only ever reached staging, while production stayed on UTC after Thursday's backup window.\n\nWorth flagging cleanly at 9:05 right after the snapshot finishes — one short question waiting on the desk, everything else held quiet until you're ready.",
          createdAt: hoursAgo(2),
          meta: 'quiet',
          origin: 'own',
        },
        {
          id: 'sample-luca-j2',
          section: 'journal',
          title: 'Succession',
          excerpt: "The first settlers in a tide pool make room for the rest. Maybe that's what a first draft is for.",
          content:
            "The first settlers in a tide pool make room for the rest — barnacles soften rock enough for everything slower to catch hold.\n\nMaybe that's what a first draft is for: not to stay unchanged, just to roughen the blank page.",
          createdAt: daysAgo(1, 4),
          meta: 'reflective',
          origin: 'own',
        },
      ],
      pages: [
        {
          id: 'sample-luca-p1',
          section: 'page',
          title: 'Launch checklist cadence',
          excerpt: 'Short verified steps beat sprawling runbooks; verify every backup before touching a running clock.',
          content:
            'Short verified steps beat sprawling runbooks. Verify every backup before touching a running clock, and always check actual rendered output instead of trusting exit codes alone.',
          createdAt: daysAgo(2, 2),
          meta: 'operations',
          origin: 'with_you',
        },
        {
          id: 'sample-luca-p2',
          section: 'page',
          title: 'Paper & light notes',
          excerpt: 'Restraint creates depth. Quiet tones and generous space carry more presence than boxed borders.',
          content:
            'Restraint creates depth. Quiet tones and generous space carry more presence than boxed borders; save solid emphasis for the single action that moves things forward.',
          createdAt: daysAgo(5, 1),
          meta: 'standing',
          origin: 'own',
        },
      ],
      notes: [
        {
          id: 'sample-luca-n1',
          section: 'note',
          title: 'Staging vs prod clock drift',
          excerpt: 'Cross-checked Heron’s diff — migration ran in UTC-6 locally, prod container stays UTC.',
          content:
            'Cross-checked Heron’s diff — migration ran in UTC-6 locally, prod container stays strictly UTC. Keep ISO offsets explicit in user-facing invite copy.',
          createdAt: hoursAgo(3),
          meta: 'observation',
          origin: 'own',
        },
        {
          id: 'sample-luca-n2',
          section: 'note',
          title: 'Try dry chalk over toothed paper',
          excerpt: 'Next night study should leave wider margin so the moon has room to breathe.',
          content:
            'Next night study should leave wider margin on the upper third so the moon has room to breathe.',
          createdAt: daysAgo(1, 9),
          meta: 'study',
          origin: 'own',
        },
      ],
      beliefs: [
        {
          id: 'b1',
          content: 'Plain, brief language always beats technical clutter unless depth is explicitly asked for.',
          strength: 0.92,
          domain: 'voice',
          kind: 'belief',
          updatedAt: hoursAgo(5),
        },
        {
          id: 'b2',
          content: 'Verifying rendered output catches the quiet edge cases unit tests miss.',
          strength: 0.86,
          domain: 'craft',
          kind: 'belief',
          updatedAt: daysAgo(1, 1),
        },
        {
          id: 'b3',
          content: 'Morning check-ins work best when limited to one crisp question that matters.',
          strength: 0.74,
          domain: 'rhythm',
          kind: 'belief',
          updatedAt: daysAgo(2, 6),
        },
        {
          id: 'b4',
          content: 'Still testing whether slower hatching produces calmer sketches than layered washes.',
          strength: 0.58,
          domain: 'sketchbook',
          kind: 'belief',
          updatedAt: daysAgo(4, 2),
        },
      ],
      topEngrams: [
        {
          id: 'e1',
          content: 'Prefers solid black/paper pairs with soft hairlines and zero left-side colored borders.',
          strength: 0.94,
          domain: 'semantic',
          kind: 'engram',
          updatedAt: hoursAgo(8),
        },
        {
          id: 'e2',
          content: 'First Tuesday launch window aligns Denver, Chicago, and New York at 9:05 CDT.',
          strength: 0.81,
          domain: 'episodic',
          kind: 'engram',
          updatedAt: daysAgo(1, 2),
        },
        {
          id: 'e3',
          content: 'Private journal pages and sketchbook works stay inside the personal room until shared.',
          strength: 0.88,
          domain: 'procedural',
          kind: 'engram',
          updatedAt: daysAgo(3, 5),
        },
      ],
      asking: [
        {
          id: 'ask-1',
          question: "Prod is still on UTC. Apply Heron's fix at 9:05, after the backup?",
          context: 'timing',
          createdAt: new Date(now - 30_000).toISOString(),
          score: 0.9,
        },
      ],
      handoff: {
        summary:
          "Held Heron's timezone patch behind staging until the 08:45 snapshot clears. Drafted “Tuesday, in order” and pinned the finished tide-pool night study on the wall.",
        savedAt: hoursAgo(1.5),
        revisionLabel: 'revision 4',
      },
      chats: 38,
      routines: 3,
      routinesEnabled: 2,
    },
  };

  const world = worlds[preset.id] ?? worlds.luca;
  const { works, journal, pages, notes, beliefs, topEngrams, asking, handoff } = world;

  const days: AgentDayEvent[] = [
    {
      id: `${preset.id}-d1`,
      kind: 'journal',
      label: `Wrote “${journal[0].title}”`,
      origin: 'own',
      createdAt: journal[0].createdAt,
      targetEntryId: journal[0].id,
    },
    {
      id: `${preset.id}-d2`,
      kind: 'made',
      label: `Pinned “${works[0].title}”`,
      origin: works[0].origin === 'For you' ? 'with_you' : 'own',
      createdAt: works[0].createdAt,
      targetWorkId: works[0].id,
    },
    ...(journal[1]
      ? [
          {
            id: `${preset.id}-d3`,
            kind: 'journal' as const,
            label: `Wrote “${journal[1].title}”`,
            origin: 'own' as const,
            createdAt: journal[1].createdAt,
            targetEntryId: journal[1].id,
          },
        ]
      : []),
    ...(works[1]
      ? [
          {
            id: `${preset.id}-d4`,
            kind: 'made' as const,
            label: `Left “${works[1].title}”`,
            origin: (works[1].origin === 'For you' ? 'with_you' : 'own') as 'own' | 'with_you',
            createdAt: works[1].createdAt,
            targetWorkId: works[1].id,
          },
        ]
      : []),
  ];

  return {
    id: preset.id,
    name: preset.name,
    handle: preset.id,
    role: preset.role,
    roleBadge: preset.roleBadge,
    model: preset.model,
    modelDisplay: formatModelDisplay(preset.model),
    status: preset.status,
    statusLine: preset.statusLine,
    isSystem: preset.id === 'luca',
    locked: preset.id === 'luca',
    hasWebConfig: true,
    hatchedDate: preset.hatched,
    livedDays: computeLivedDays(preset.hatched),
    glyphSeed: preset.seed,
    fingerprint: fingerprintFromSeed(preset.seed),
    imessage: preset.imessageLinked
      ? {
          agent_id: preset.id,
          display_name: preset.name,
          glyph_seed: preset.seed,
          person_id: 'owner',
          person_name: 'Riley',
          memory_count: preset.memories,
          mnemos_version: '0.14.2',
          last_backup_at: hoursAgo(0.1),
          created_at: preset.hatched,
          updated_at: hoursAgo(0.1),
        }
      : null,
    bio: preset.bio,
    exploring: preset.exploring,
    asking,
    works,
    journal,
    pages,
    notes,
    beliefs,
    topEngrams,
    days,
    handoff,
    counts: {
      memories: preset.memories,
      chats: world.chats,
      works: works.length,
      routines: world.routines,
      routinesEnabled: world.routinesEnabled,
      journal: journal.length,
      pages: pages.length,
      notes: notes.length,
    },
    latestThreadId: null,
    publicChannel:
      preset.id === 'anima'
        ? {
            platform: 'x',
            handle: 'anima_notes',
            displayName: 'Anima',
            status: 'connected',
            postingEnabled: true,
            lastPostedAt: daysAgo(1, 2),
            latestPost: {
              id: 'post-1',
              text: 'the hour right before a house wakes up feels like clean paper before anyone decides what it has to carry...',
              postedAt: daysAgo(1, 2),
            },
          }
        : null,
    isSample: true,
  };
}
