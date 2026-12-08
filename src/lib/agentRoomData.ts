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
  if (MODEL_LABEL_MAP[raw]) return MODEL_LABEL_MAP[raw];
  const tail = raw.includes('/') ? raw.slice(raw.indexOf('/') + 1) : raw;
  return tail
    .replace(/-preview$/i, '')
    .split('-')
    .map((part) => {
      if (!part) return '';
      if (/^(gpt|o\d|v\d)$/i.test(part)) return part.toUpperCase();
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
  isSystem: boolean;
  createdBy?: string | null;
  imessageLinked: boolean;
  hasWebConfig: boolean;
}): CompanionRoleBadge {
  if (opts.id === 'luca' || opts.id === 'anima' || opts.isSystem) return 'RESIDENT';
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
          isSystem: Boolean(cfg.is_system),
          createdBy: cfg.created_by,
          imessageLinked: Boolean(linked),
          hasWebConfig: true,
        }),
        model: cfg.model || 'anthropic/claude-opus-4-7',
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
  const model = config?.model || (config || agentId === 'luca' ? 'anthropic/claude-opus-4-7' : '');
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

const SAMPLE_TIDE_POOL_THUMB_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200">
  <defs>
    <linearGradient id="tp-sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#0b1019"/>
      <stop offset="58%" stop-color="#152134"/>
      <stop offset="100%" stop-color="#0c1320"/>
    </linearGradient>
    <radialGradient id="tp-moon" cx="76%" cy="22%" r="22%">
      <stop offset="0%" stop-color="#eef2f8" stop-opacity="0.4"/>
      <stop offset="100%" stop-color="#152134" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="320" height="200" fill="url(#tp-sky)"/>
  <rect width="320" height="200" fill="url(#tp-moon)"/>
  <circle cx="244" cy="44" r="4.5" fill="#f3f5f8"/>
  <circle cx="52" cy="36" r="0.8" fill="#dfe6f2" opacity="0.6"/>
  <circle cx="118" cy="48" r="0.7" fill="#dfe6f2" opacity="0.45"/>
  <circle cx="156" cy="28" r="0.9" fill="#dfe6f2" opacity="0.55"/>
  <path d="M0 118 Q62 114 128 117 T256 116 L320 118 L320 200 L0 200 Z" fill="#0d1624"/>
  <g stroke="#b6c8e2" fill="none" stroke-width="0.65">
    <path d="M8 124 Q80 122 160 125 T312 124" opacity="0.28"/>
    <path d="M12 134 Q90 132 180 135 T308 134" opacity="0.2"/>
    <path d="M18 148 Q100 146 192 149 T302 148" opacity="0.16"/>
    <ellipse cx="148" cy="156" rx="18" ry="5.2" opacity="0.38"/>
    <ellipse cx="148" cy="156" rx="34" ry="9.8" opacity="0.28"/>
    <ellipse cx="148" cy="156" rx="52" ry="15" opacity="0.18"/>
    <ellipse cx="148" cy="156" rx="70" ry="20" opacity="0.1"/>
  </g>
  <g stroke="#edf1f7" stroke-width="0.9" stroke-linecap="round">
    <line x1="236" y1="126" x2="252" y2="126" opacity="0.55"/>
    <line x1="231" y1="133" x2="257" y2="133" opacity="0.42"/>
    <line x1="227" y1="141" x2="261" y2="141" opacity="0.28"/>
    <line x1="222" y1="150" x2="266" y2="150" opacity="0.16"/>
  </g>
</svg>`;

const SAMPLE_RINGS_THUMB_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200">
  <rect width="320" height="200" fill="#090a0d"/>
  <g transform="translate(160 100)" fill="none" stroke="#ecebe8">
    <circle r="16" stroke-width="1" opacity="0.88"/>
    <circle r="28" stroke-width="1" opacity="0.72"/>
    <circle r="41" stroke-width="1.35" opacity="0.9"/>
    <circle r="54" stroke-width="0.9" opacity="0.58"/>
    <circle r="67" stroke-width="0.85" opacity="0.44"/>
    <circle r="80" stroke-width="0.75" opacity="0.3"/>
    <circle r="92" stroke-width="0.65" opacity="0.18"/>
  </g>
  <circle cx="160" cy="100" r="2" fill="#ecebe8"/>
</svg>`;

const SAMPLE_CITIES_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400">
  <rect width="640" height="400" fill="#0c0d10"/>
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
    role: 'Resident companion',
    roleBadge: 'RESIDENT',
    model: 'anthropic/claude-opus-4-7',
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
    role: 'iMessage companion',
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
    worksCount: idx === 0 ? 5 : idx === 1 ? 3 : idx === 2 ? 2 : 1,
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

  const works: AgentWorkItem[] = [
    {
      id: `sample-${preset.id}-tide-pools`,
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
        refs: [{ id: `sample-${preset.id}-rings`, label: 'Follows p. 4' }],
        page: { w: 880, h: 660 },
        surface: { kind: 'ink', version: 2, paper: 'night' },
        ops: buildTidePoolSketchOps(),
      },
    },
    {
      id: `sample-${preset.id}-tuesday`,
      title: 'Tuesday, in order',
      kind: 'markdown',
      origin: 'For you',
      createdAt: daysAgo(1, 5),
      content: `# Tuesday, in order\n\n1. Confirm 08:45 database snapshot finished cleanly.\n2. Apply Heron's UTC normalization patch at 09:05.\n3. Verify live webhooks and send one calm note in Launch crew.\n4. Hold visual polish pass until metrics settle for two hours.`,
    },
    {
      id: `sample-${preset.id}-cities`,
      title: 'Invite times, by city',
      kind: 'svg',
      origin: 'For you',
      createdAt: daysAgo(1, 8),
      svgSource: SAMPLE_CITIES_SVG,
      note: 'Single-axis timezone alignment card for Tuesday morning invites.',
    },
    {
      id: `sample-${preset.id}-rings`,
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
      id: `sample-${preset.id}-timer`,
      title: 'A timer for long builds',
      kind: 'react',
      origin: 'For you',
      createdAt: daysAgo(6, 4),
      content: `export function BuildTimer() {\n  // Minimal quiet elapsed timer with soft chime on exit\n  return <time>04:12</time>;\n}`,
    },
  ];

  const journal: AgentNotebookEntry[] = [
    {
      id: `sample-${preset.id}-j1`,
      section: 'journal',
      title: 'Before you woke',
      excerpt: "I went back over the week. The timezone fix only ever reached staging. I'll say so first thing.",
      content:
        "I went back over the week before the inbox filled up. The timezone fix only ever reached staging, while production stayed on UTC after Thursday's backup window. Worth flagging cleanly at 9:05 right after the snapshot finishes.",
      createdAt: hoursAgo(2),
      meta: 'quiet',
      origin: 'own',
    },
    {
      id: `sample-${preset.id}-j2`,
      section: 'journal',
      title: 'Succession',
      excerpt: "The first settlers in a tide pool make room for the rest. Maybe that's what a first draft is for.",
      content:
        "The first settlers in a tide pool make room for the rest — barnacles soften rock enough for everything slower to catch hold. Maybe that's what a first draft is for: not to stay unchanged, just to roughen the blank page.",
      createdAt: daysAgo(1, 4),
      meta: 'reflective',
      origin: 'own',
    },
  ];

  const pages: AgentNotebookEntry[] = [
    {
      id: `sample-${preset.id}-p1`,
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
      id: `sample-${preset.id}-p2`,
      section: 'page',
      title: 'Paper & light notes',
      excerpt: 'Restraint creates depth. Hairlines and quiet greys carry more presence than boxed borders.',
      content:
        'Restraint creates depth. Hairlines and quiet greys carry more presence than boxed borders; save solid emphasis for the single action that moves things forward.',
      createdAt: daysAgo(5, 1),
      meta: 'standing',
      origin: 'own',
    },
  ];

  const notes: AgentNotebookEntry[] = [
    {
      id: `sample-${preset.id}-n1`,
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
      id: `sample-${preset.id}-n2`,
      section: 'note',
      title: 'Try dry chalk over toothed paper',
      excerpt: 'Next night study should leave wider margin so the moon has room to breathe.',
      content:
        'Next night study should leave wider margin on the upper third so the moon has room to breathe.',
      createdAt: daysAgo(1, 9),
      meta: 'study',
      origin: 'own',
    },
  ];

  const beliefs: AgentBeliefItem[] = [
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
      strength: 0.52,
      domain: 'sketchbook',
      kind: 'belief',
      updatedAt: daysAgo(4, 2),
    },
  ];

  const topEngrams: AgentBeliefItem[] = [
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
  ];

  const days: AgentDayEvent[] = [
    {
      id: 'd1',
      kind: 'journal',
      label: 'Wrote in their journal: “Before you woke”',
      origin: 'own',
      createdAt: hoursAgo(2),
      targetEntryId: journal[0].id,
    },
    {
      id: 'd2',
      kind: 'made',
      label: 'Made “Tide pools at night”',
      origin: 'own',
      createdAt: hoursAgo(7),
      targetWorkId: works[0].id,
    },
    {
      id: 'd3',
      kind: 'journal',
      label: 'Wrote in their journal: “Succession”',
      origin: 'own',
      createdAt: daysAgo(1, 4),
      targetEntryId: journal[1].id,
    },
    {
      id: 'd4',
      kind: 'made',
      label: 'Made “Tuesday, in order”',
      origin: 'with_you',
      createdAt: daysAgo(1, 6),
      targetWorkId: works[1].id,
    },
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
    asking: [
      {
        id: 'ask-1',
        question: "Prod is still on UTC. Apply Heron's fix at 9:05, after the backup?",
        context: 'rollout',
        createdAt: new Date(now - 30_000).toISOString(),
        score: 0.9,
      },
    ],
    works,
    journal,
    pages,
    notes,
    beliefs,
    topEngrams,
    days,
    handoff: {
      summary:
        "Held Heron's timezone patch behind staging until the 08:45 snapshot clears. Drafted “Tuesday, in order” and pinned the finished tide-pool night study on the wall.",
      savedAt: hoursAgo(1.5),
      revisionLabel: 'revision 4',
    },
    counts: {
      memories: preset.memories,
      chats: 24,
      works: works.length,
      routines: 3,
      routinesEnabled: 2,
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
              text: 'the hour right before a house wakes up feels like paper before the first pencil line...',
              postedAt: daysAgo(1, 2),
            },
          }
        : null,
    isSample: true,
  };
}
