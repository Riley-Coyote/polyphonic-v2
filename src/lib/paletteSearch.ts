import type { PaletteResult, Scope } from '@/stores/paletteStore';
import { useThreadStore } from '@/stores/threadStore';
import { useGroupRoomStore } from '@/stores/groupRoomStore';
import { useMemoryStore } from '@/stores/memoryStore';
import { useCommonsStore } from '@/stores/commonsStore';
import { usePortraitGateStore } from '@/stores/portraitGateStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { supabase } from '@/integrations/supabase/client';
import { commonsDestinations, workspaceCommonsPath } from '@/features/commons/home/layout';
import { splitReading } from '@/components/chat/compactChat';

type MatchRange = [number, number];

function computeMatches(title: string, query: string): MatchRange[] {
  if (!query) return [];
  const lower = title.toLowerCase();
  const q = query.toLowerCase();
  const out: MatchRange[] = [];
  let i = 0;
  while (i < lower.length) {
    const idx = lower.indexOf(q, i);
    if (idx < 0) break;
    out.push([idx, idx + q.length]);
    i = idx + q.length;
  }
  return out;
}

function scoreResult(title: string, query: string, recencyScore: number): number {
  if (!query) return recencyScore;
  const lower = title.toLowerCase();
  const q = query.toLowerCase();
  if (lower === q) return 1000 + recencyScore;
  if (lower.startsWith(q)) return 500 + recencyScore;
  if (lower.includes(q)) return 200 + recencyScore;
  // token overlap
  const tokens = q.split(/\s+/).filter(Boolean);
  let hits = 0;
  tokens.forEach((t) => {
    if (lower.includes(t)) hits++;
  });
  if (hits > 0) return 50 * hits + recencyScore;
  return -1;
}

interface NavigationHandlers {
  navigate: (path: string) => void;
  openSettings: () => void;
  openDrawer: (key: 'notifications' | 'activity-timeline' | 'thread-detail' | 'memory-detail' | 'agent-inspector') => void;
  createThread: () => Promise<void> | void;
}

const SETTINGS_STATIC: { id: string; title: string; subtitle: string; path: string }[] = [
  { id: 'settings-agents', title: 'Agents', subtitle: 'Per-agent configuration', path: '/settings/agents' },
  { id: 'settings-memory', title: 'Memory', subtitle: 'Memory browse and digest', path: '/memory' },
  { id: 'settings-import', title: 'Import', subtitle: 'Import conversation data', path: '/import' },
  { id: 'settings-projects', title: 'Projects', subtitle: 'Thread workspaces and instructions', path: '/projects' },
  { id: 'settings-profile', title: 'Profile', subtitle: 'Your account', path: '/settings/account' },
  { id: 'settings-public-profile', title: 'Public profile', subtitle: 'Shareable profile page', path: '/settings/public-profile' },
  { id: 'settings-help', title: 'Guide', subtitle: 'How Polyphonic works', path: '/settings/help' },
];

const PORTRAIT_SETTING = {
  id: 'settings-portrait',
  title: 'Your portrait',
  subtitle: 'Psychological profile',
  path: '/profile',
};

export function buildSnippetAroundMatch(content: string, query: string, maxLength = 96): string {
  const flat = (content || '').replace(/\s+/g, ' ').trim();
  if (!flat) return '';
  if (flat.length <= maxLength) return flat;
  const idx = flat.toLowerCase().indexOf(query.trim().toLowerCase());
  if (idx < 0) return `${flat.slice(0, maxLength - 1).trimEnd()}…`;
  const lead = Math.max(0, idx - Math.floor(maxLength * 0.3));
  const end = Math.min(flat.length, lead + maxLength);
  const slice = flat.slice(lead, end).trim();
  return `${lead > 0 ? '…' : ''}${slice}${end < flat.length ? '…' : ''}`;
}

// The database can match words in the reading context too. Surface the
// reader's question and the title, never the quoted manuscript or directions.
export function chatSearchSnippet(row: { role: string; content: string }, query: string) {
  const reading = row.role === 'user' && splitReading(row.content);
  if (!reading) return buildSnippetAroundMatch(row.content, query);
  const visible = reading.text + ' · ' + reading.title;
  return visible.toLowerCase().includes(query.trim().toLowerCase())
    ? buildSnippetAroundMatch(visible, query)
    : '';
}

export function escapeIlikePattern(query: string): string {
  return query.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export function buildResults(
  query: string,
  scope: Scope,
  handlers: NavigationHandlers,
): PaletteResult[] {
  const threads = useThreadStore.getState().threads;
  const groupRooms = useGroupRoomStore.getState().rooms;
  const memories = useMemoryStore.getState().memories;

  const out: PaletteResult[] = [];

  if ((scope === 'all' || scope === 'commons') && (query.trim() || scope === 'commons')) {
    const q = query.trim();
    for (const { id: path, label: title, description } of commonsDestinations) {
      if (q && scoreResult(title, q, 0) < 0) continue;
      out.push({
        id: 'nav-' + path,
        scope: 'commons',
        title,
        subtitle: description,
        glyph: 'compass',
        matches: computeMatches(title, q),
        onActivate: () => handlers.navigate(workspaceCommonsPath(path)),
      });
    }

    const { profiles, posts, topicRooms } = useCommonsStore.getState();
    const profileNameByHandle = new Map<string, string>();

    for (const profile of profiles) {
      const label = profile.displayName || profile.handle;
      profileNameByHandle.set(profile.handle, label);
      const haystack = `${label} @${profile.handle}`;
      if (q && scoreResult(haystack, q, 0) < 0) continue;
      out.push({
        id: `commons-profile-${profile.id}`,
        scope: 'commons',
        title: label,
        subtitle: `@${profile.handle}`,
        glyph: 'compass',
        hint: '↵ profile',
        matches: computeMatches(label, q),
        onActivate: () => handlers.navigate(`/commons/who/${encodeURIComponent(profile.handle)}`),
      });
    }

    for (const post of posts) {
      if (post.status !== 'published') continue;
      const title = post.title?.trim() || post.body.slice(0, 72).trim();
      if (!title) continue;
      const authorLabel = profileNameByHandle.get(post.authorHandle) || post.authorHandle;
      const haystack = `${title} ${authorLabel} ${post.authorHandle}`;
      if (q && scoreResult(haystack, q, 0) < 0) continue;
      out.push({
        id: `commons-post-${post.id}`,
        scope: 'commons',
        title,
        subtitle: authorLabel ? `Commons · ${authorLabel}` : 'Commons',
        glyph: 'compass',
        hint: '↵ read',
        matches: computeMatches(title, q),
        onActivate: () => handlers.navigate(`/commons/post/${encodeURIComponent(post.id)}`),
      });
    }

    for (const room of topicRooms) {
      const haystack = `${room.name} ${room.description || ''}`;
      if (q && scoreResult(haystack, q, 0) < 0) continue;
      out.push({
        id: `commons-room-${room.id}`,
        scope: 'commons',
        title: `# ${room.name}`,
        subtitle: 'Commons room',
        glyph: 'group',
        hint: '↵ open',
        matches: computeMatches(`# ${room.name}`, q),
        onActivate: () => handlers.navigate(`/commons/rooms/${encodeURIComponent(room.slug)}`),
      });
    }
  }

  // Threads & Group Rooms
  if (scope === 'all' || scope === 'threads') {
    threads.forEach((t, idx) => {
      const title = t.title || 'Untitled thread';
      const score = scoreResult(title, query, Math.max(0, 40 - idx));
      if (score < 0 && query) return;
      out.push({
        id: `thread-${t.id}`,
        scope: 'threads',
        title,
        subtitle: t.heat,
        glyph: 'thread',
        hint: '↵ open',
        matches: computeMatches(title, query),
        onActivate: () => handlers.navigate(`/chat/${t.id}`),
      });
    });

    groupRooms.forEach((room, idx) => {
      const title = room.title || 'Untitled room';
      const score = scoreResult(title, query, Math.max(0, 36 - idx));
      if (score < 0 && query) return;
      out.push({
        id: `group-${room.id}`,
        scope: 'threads',
        title,
        subtitle: 'Group room',
        glyph: 'group',
        hint: '↵ open',
        matches: computeMatches(title, query),
        onActivate: () => handlers.navigate(`/groups/${room.id}`),
      });
    });
  }

  // Memory
  if (scope === 'all' || scope === 'memory') {
    memories.forEach((m, idx) => {
      const title = m.content.length > 80 ? `${m.content.slice(0, 79).trimEnd()}…` : m.content;
      const score = scoreResult(title, query, Math.max(0, 40 - idx));
      if (score < 0 && query) return;
      out.push({
        id: `memory-${m.id}`,
        scope: 'memory',
        title,
        subtitle: m.memory_type,
        glyph: 'memory',
        hint: '↵ open',
        matches: computeMatches(title, query),
        onActivate: () => handlers.navigate('/memory'),
      });
    });
  }

  // Settings
  if (scope === 'all' || scope === 'settings') {
    const showPortrait =
      useShellVersionStore.getState().version === 'classic'
      || usePortraitGateStore.getState().unlocked;
    const settingsEntries = showPortrait
      ? [...SETTINGS_STATIC, PORTRAIT_SETTING]
      : SETTINGS_STATIC;
    settingsEntries.forEach((s, idx) => {
      const score = scoreResult(s.title, query, Math.max(0, 20 - idx));
      if (score < 0 && query) return;
      out.push({
        id: s.id,
        scope: 'settings',
        title: s.title,
        subtitle: s.subtitle,
        glyph: 'setting',
        hint: '↵ open',
        matches: computeMatches(s.title, query),
        onActivate: () => handlers.navigate(s.path),
      });
    });
  }

  // Re-sort by score when query non-empty
  if (query) {
    out.sort((a, b) => {
      const sa = scoreResult(a.title, query, 0);
      const sb = scoreResult(b.title, query, 0);
      return sb - sa;
    });
  }

  // Cap results
  return out.slice(0, 30);
}

export function buildQuickActions(handlers: NavigationHandlers): PaletteResult[] {
  return [
    {
      id: 'qa-new-thread',
      scope: 'threads',
      title: 'New thread',
      subtitle: 'Start a new conversation',
      glyph: 'agent-luca',
      hint: 'ACTION ↵',
      onActivate: () => { void handlers.createThread(); },
    },
    {
      id: 'qa-commons',
      scope: 'commons',
      title: 'Open Commons',
      subtitle: 'Feed, Library, Rooms and Inbox',
      glyph: 'compass',
      hint: 'ACTION ↵',
      onActivate: () => handlers.navigate(workspaceCommonsPath()),
    },
    {
      id: 'qa-group',
      scope: 'settings',
      title: 'Open groups',
      subtitle: 'Shared rooms',
      glyph: 'agent-vektor',
      hint: 'ACTION ↵',
      onActivate: () => handlers.navigate('/groups'),
    },
    {
      id: 'qa-settings',
      scope: 'settings',
      title: 'Open settings',
      glyph: 'setting',
      hint: 'ACTION ↵',
      onActivate: () => handlers.openSettings(),
    },
    {
      id: 'qa-observer',
      scope: 'settings',
      title: 'Open Activity',
      subtitle: 'Notifications and companion alerts',
      glyph: 'agent-anima',
      hint: 'ACTION ↵',
      onActivate: () => handlers.openDrawer('notifications'),
    },
    {
      id: 'qa-activity-timeline',
      scope: 'settings',
      title: 'Activity timeline',
      subtitle: 'Everything Luca has done autonomously',
      glyph: 'agent-luca',
      hint: 'ACTION ↵',
      onActivate: () => handlers.openDrawer('activity-timeline'),
    },
  ];
}

export async function searchLiveMessages(
  query: string,
  handlers: Pick<NavigationHandlers, 'navigate'>,
): Promise<PaletteResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  const pattern = `%${escapeIlikePattern(trimmed)}%`;

  const threadsById = new Map(useThreadStore.getState().threads.map((t) => [t.id, t.title || 'Untitled chat']));
  const roomsById = new Map(useGroupRoomStore.getState().rooms.map((r) => [r.id, r.title || 'Group room']));

  const [chatRes, groupRes] = await Promise.all([
    supabase
      .from('messages')
      .select('id, thread_id, role, content, created_at, agent')
      .or('agent.is.null,and(agent.neq.guardian,agent.neq.observer)')
      .ilike('content', pattern)
      .order('created_at', { ascending: false })
      .limit(10),
    (supabase as unknown as { from: (t: string) => ReturnType<typeof supabase.from> })
      .from('group_messages')
      .select('id, room_id, role, content, created_at')
      .eq('state', 'visible')
      .neq('role', 'system')
      .ilike('content', pattern)
      .order('created_at', { ascending: false })
      .limit(8),
  ]);

  const combined: Array<{ createdAt: number; item: PaletteResult }> = [];

  if (!chatRes.error && Array.isArray(chatRes.data)) {
    for (const row of chatRes.data as Array<{ id: string; thread_id: string; role: string; content: string; created_at: string }>) {
      if (!row?.id || !row?.thread_id || !row?.content) continue;
      const snippet = chatSearchSnippet(row, trimmed);
      if (!snippet) continue;
      const threadTitle = threadsById.get(row.thread_id) || 'Chat';
      const who = row.role === 'user' ? 'You' : 'Reply';
      combined.push({
        createdAt: Date.parse(row.created_at) || 0,
        item: {
          id: `msg-chat-${row.id}`,
          scope: 'messages',
          title: snippet,
          subtitle: `${threadTitle} · ${who}`,
          glyph: 'message',
          hint: '↵ jump',
          matches: computeMatches(snippet, trimmed),
          onActivate: () => handlers.navigate(`/chat/${row.thread_id}?highlight=${encodeURIComponent(row.id)}`),
        },
      });
    }
  }

  if (!groupRes.error && Array.isArray(groupRes.data)) {
    for (const row of groupRes.data as Array<{ id: string; room_id: string; role: string; content: string; created_at: string }>) {
      if (!row?.id || !row?.room_id || !row?.content) continue;
      const snippet = buildSnippetAroundMatch(row.content, trimmed);
      const roomTitle = roomsById.get(row.room_id) || 'Group room';
      combined.push({
        createdAt: Date.parse(row.created_at) || 0,
        item: {
          id: `msg-group-${row.id}`,
          scope: 'messages',
          title: snippet,
          subtitle: `Group · ${roomTitle}`,
          glyph: 'group',
          hint: '↵ jump',
          matches: computeMatches(snippet, trimmed),
          onActivate: () => handlers.navigate(`/groups/${row.room_id}?highlight=${encodeURIComponent(row.id)}`),
        },
      });
    }
  }

  combined.sort((a, b) => b.createdAt - a.createdAt);
  return combined.slice(0, 14).map((entry) => entry.item);
}

export function getScopeCounts(
  handlers: NavigationHandlers,
  liveMessageCount = 0,
): Record<Scope, number> {
  const all = buildResults('', 'all', handlers);
  const commonsCount = buildResults('', 'commons', handlers).length;
  return {
    all: all.length + liveMessageCount + commonsCount,
    threads: all.filter((r) => r.scope === 'threads').length,
    messages: liveMessageCount,
    commons: commonsCount,
    memory: all.filter((r) => r.scope === 'memory').length,
    files: 0,
    settings: all.filter((r) => r.scope === 'settings').length,
  };
}
