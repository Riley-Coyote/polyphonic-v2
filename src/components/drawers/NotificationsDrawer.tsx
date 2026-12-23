import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import {
  DrawerHeader,
  DrawerCrumb,
  DrawerTitle,
  DrawerEscChip,
  DrawerCloseBtn,
  DrawerBody,
  DrawerSection,
  DrawerSectionLabel,
  DrawerFooter,
  DrawerFooterSep,
  Pill,
  EmptyState,
} from '@/components/ui/luca';
import { AgentFace } from '@/components/shell/AgentFace';
import { formatMonthDayTime, formatRelativeCompact } from '@/lib/formatTime';
import {
  useNotificationStore,
  filterActivityForAgent,
  filterInitiationsForAgent,
  normalizeNotificationAgentId,
  selectUnreadCountForAgent,
  type NotificationFilter,
  type ThoughtInitiation,
  type ActivityEntry,
} from '@/stores/notificationStore';
import { useAuthStore } from '@/stores/authStore';
import { useDrawerStore } from '@/stores/drawerStore';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { usePermissionModalStore } from '@/stores/permissionModalStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { useThreadStore } from '@/stores/threadStore';
import { supabase } from '@/integrations/supabase/client';

export interface NotificationsDrawerProps {
  previewAgentName?: string;
  previewInitiations?: ThoughtInitiation[];
  previewActivity?: ActivityEntry[];
  onCloseOverride?: () => void;
  onOpenFullTimeline?: () => void;
  onOpenPreferences?: () => void;
  onOpenThreadOverride?: () => void;
}

type Category = 'agents' | 'permissions' | 'memory' | 'other';

interface NormalItem {
  id: string;
  kind: 'initiation' | 'activity';
  category: Category;
  source: string | null;
  agentId: string;
  actor: string;
  verb: string;
  target: string | null;
  snippet: string | null;
  meta: string | null;
  time: string;
  status?: string;
  raw: ThoughtInitiation | ActivityEntry;
}

function classifyActivity(a: ActivityEntry): Category {
  const t = (a.activity_type || '').toLowerCase();
  const s = (a.source || '').toLowerCase();
  const agentId = normalizeNotificationAgentId(a.agent_id);
  if (t.includes('permission') || t.includes('approval')) return 'permissions';
  if (t.includes('memory') || t.includes('engram') || t.includes('consolidat')) return 'memory';
  if (agentId !== 'luca' || ['luca', 'vektor', 'anima', 'observer', 'guardian'].includes(s)) return 'agents';
  return 'other';
}

function labelForAgent(agentId: string, names: Map<string, string>): string {
  const fromStore = names.get(agentId);
  if (fromStore) return fromStore;
  if (agentId === 'guardian' || agentId === 'observer') return 'Observer';
  return agentId.charAt(0).toUpperCase() + agentId.slice(1);
}

function glyphClassForAgent(agentId: string): string {
  if (agentId === 'vektor' || agentId === 'anima' || agentId === 'observer') return agentId;
  if (agentId === 'guardian') return 'observer';
  if (agentId === 'luca') return 'luca';
  return 'custom';
}

function formatRelativeTime(iso: string): string {
  const now = Date.now();
  const then = new Date(iso).getTime();
  const diff = Math.max(0, now - then);
  const mins = Math.round(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.round(hrs / 24);
  if (days < 7) return `${days}d`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function dayBucket(iso: string): 'today' | 'yesterday' | 'earlier' {
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return 'today';
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'yesterday';
  return 'earlier';
}

function extractRationale(item: NormalItem): string | null {
  if (item.kind === 'initiation') {
    const init = item.raw as ThoughtInitiation;
    return init.trigger_reason ? init.trigger_reason : null;
  }
  const activity = item.raw as ActivityEntry;
  const content = activity.content as Record<string, unknown> | null;
  if (!content) return null;
  const r = content.rationale;
  if (typeof r === 'string' && r.trim().length > 0) return r;
  return null;
}

function friendlyActivityVerb(rawType: string): string {
  const key = (rawType || '').toLowerCase().trim();
  if (key === 'mnemos_insight' || key === 'memory_insight') return 'shared a memory insight';
  if (key === 'mnemos_consolidate' || key === 'memory_consolidation') return 'consolidated memories';
  if (key === 'belief_challenged') return 'revisited a belief';
  if (key === 'thought_deepened') return 'reflected further';
  if (key === 'journal_entry' || key === 'journal_written') return 'wrote in journal';
  if (key === 'sketch_created' || key === 'artifact_created') return 'made something new';
  if (key === 'permission_request' || key === 'approval_request') return 'asked for permission';
  return key.replace(/_/g, ' ');
}

function friendlyActivitySource(rawSource: string | null): string | null {
  if (!rawSource) return null;
  const key = rawSource.toLowerCase().trim();
  if (key === 'mnemos_consolidate') return 'Memory consolidation';
  if (key === 'autonomous') return 'On their own';
  if (key === 'group-room') return 'Group room';
  if (key === 'quiet-hour' || key === 'quiet_hour') return 'Quiet hour';
  if (key === 'imessage') return 'iMessage';
  if (key === 'scheduler' || key === 'cron') return 'Scheduled routine';
  if (['luca', 'anima', 'atlas', 'heron', 'vektor'].includes(key)) return null;
  return rawSource.replace(/[_-]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

function RationaleToggle({ rationale, desktop }: { rationale: string; desktop: boolean }) {
  const [open, setOpen] = useState(false);
  if (desktop) {
    return (
      <div className="poly-rationale-wrap">
        <button
          type="button"
          className="poly-rationale-btn"
          onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
          aria-expanded={open}
        >
          <ChevronRight
            size={12}
            strokeWidth={1.75}
            className="poly-chevron"
            data-open={open ? 'true' : undefined}
            aria-hidden="true"
          />
          <span>{open ? 'Hide reason' : 'Why this appeared'}</span>
        </button>
        {open && <div className="poly-rationale-panel">{rationale}</div>}
      </div>
    );
  }
  return (
    <div style={{ marginTop: 8 }}>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
        style={{
          background: 'transparent',
          border: 'none',
          padding: 0,
          color: 'var(--text-tertiary)',
          fontFamily: 'var(--font-mono)',
          fontSize: 9,
          letterSpacing: 'var(--track-mono)',
          textTransform: 'uppercase',
          cursor: 'pointer',
        }}
        aria-expanded={open}
      >
        {open ? 'hide reason' : 'why am I seeing this?'}
      </button>
      {open && (
        <div
          style={{
            marginTop: 6,
            padding: '8px 10px',
            borderLeft: '1px solid var(--border-faint)',
            color: 'var(--text-body)',
            fontSize: 12,
            lineHeight: 1.55,
            background: 'var(--surface-raised)',
            borderRadius: 'var(--radius-sm)',
          }}
        >
          {rationale}
        </div>
      )}
    </div>
  );
}

function NotifGlyph({ agent, label, permission }: { agent: string; label: string; permission: boolean }) {
  if (permission) {
    return (
      <div className="notif-glyph notif-glyph--permission" aria-hidden="true">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
          <path d="M7 1.5 L12.5 12 L1.5 12 Z" />
          <path d="M7 5.5 L7 8.2" />
          <circle cx="7" cy="10" r="0.6" fill="currentColor" />
        </svg>
      </div>
    );
  }
  const dotClass = `notif-glyph notif-glyph--${glyphClassForAgent(agent)}`;
  const initial = label.trim().charAt(0).toUpperCase() || 'A';
  return (
    <div className={dotClass} aria-hidden="true">
      <span>{initial}</span>
    </div>
  );
}

type PermissionResolution = {
  decision: 'approved' | 'denied';
  remember: boolean;
};

function readPersistedPermissionResolution(item: NormalItem): PermissionResolution | null {
  if (item.kind !== 'activity') return null;
  const content = (item.raw as ActivityEntry).content;
  if (!content) return null;
  const status = content.permission_status;
  if (status === 'approved' || status === 'denied') {
    return {
      decision: status,
      remember: Boolean(content.permission_remember),
    };
  }
  return null;
}

function DesktopNotifCard({
  item,
  isRead,
  rationale,
  permissionResolution,
  onOpenThread,
  onDismiss,
  onResolvePermission,
}: {
  item: NormalItem;
  isRead: boolean;
  rationale: string | null;
  permissionResolution: PermissionResolution | null;
  onOpenThread: (item: NormalItem) => void;
  onDismiss: (item: NormalItem) => void;
  onResolvePermission: (item: NormalItem, decision: 'approved' | 'denied', remember: boolean) => void;
}) {
  const [rationaleOpen, setRationaleOpen] = useState(false);
  const isPermission = item.category === 'permissions';
  const showDismiss = !isPermission && item.kind === 'initiation' && item.status !== 'delivered';
  const metaText = item.meta && item.kind !== 'initiation' ? item.meta : null;
  const hasFoot = Boolean(metaText || rationale || showDismiss);

  return (
    <article
      className={`notif-card${isRead ? ' notif-card--read' : ''}${rationaleOpen ? ' notif-card--expanded' : ''}`}
      tabIndex={0}
      onClick={() => onOpenThread(item)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpenThread(item);
        }
      }}
    >
      <span className="poly-unread-col" aria-hidden="true">
        {!isRead && <span className="poly-unread-dot" />}
      </span>
      {isPermission ? (
        <NotifGlyph agent={item.agentId} label={item.actor} permission />
      ) : (
        <span className="notif-face-wrap" aria-hidden="true">
          <AgentFace id={item.agentId} name={item.actor} size={26} variant="rail" />
        </span>
      )}
      <div className="notif-main">
        <div className="notif-headline">
          <span className="notif-actor">{item.actor}</span>
          <span className="notif-verb">{item.verb}</span>
          {item.target && <span className="notif-target">{item.target}</span>}
          <time
            className="notif-time"
            dateTime={item.time}
            title={formatMonthDayTime(item.time)}
          >
            {formatRelativeCompact(item.time)}
          </time>
        </div>
        {item.snippet && <div className="notif-snippet">{item.snippet}</div>}
        {hasFoot && (
          <div className="poly-notif-foot" data-open={rationaleOpen ? 'true' : undefined}>
            {metaText && <span className="notif-meta-row">{metaText}</span>}
            {rationale && (
              <button
                type="button"
                className="poly-rationale-btn"
                data-open={rationaleOpen ? 'true' : undefined}
                onClick={(e) => {
                  e.stopPropagation();
                  setRationaleOpen((prev) => !prev);
                }}
                aria-expanded={rationaleOpen}
              >
                <ChevronRight
                  size={12}
                  strokeWidth={1.75}
                  className="poly-chevron"
                  data-open={rationaleOpen ? 'true' : undefined}
                  aria-hidden="true"
                />
                <span>{rationaleOpen ? 'Hide reason' : 'Why this appeared'}</span>
              </button>
            )}
            {showDismiss && (
              <button
                type="button"
                className="poly-notif-dismiss"
                onClick={(e) => {
                  e.stopPropagation();
                  onDismiss(item);
                }}
              >
                Dismiss
              </button>
            )}
          </div>
        )}
        {rationale && rationaleOpen && (
          <div className="poly-rationale-panel" onClick={(e) => e.stopPropagation()}>
            {rationale}
          </div>
        )}
        {isPermission && (
          <div className="notif-actions" onClick={(e) => e.stopPropagation()}>
            {permissionResolution ? (
              <span className="notif-meta-row" role="status">
                {permissionResolution.decision === 'approved'
                  ? (permissionResolution.remember ? 'Always allowed for thread' : 'Approved')
                  : 'Denied'}
              </span>
            ) : (
              <>
                <Pill variant="primary" size="xs" onClick={() => onResolvePermission(item, 'approved', false)}>
                  Approve
                </Pill>
                <Pill variant="secondary" size="xs" onClick={() => onResolvePermission(item, 'approved', true)}>
                  Always for thread
                </Pill>
                <Pill variant="ghost" size="xs" onClick={() => onResolvePermission(item, 'denied', false)}>
                  Deny
                </Pill>
              </>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

export default function NotificationsDrawer({
  previewAgentName,
  previewInitiations,
  previewActivity,
  onCloseOverride,
  onOpenFullTimeline,
  onOpenPreferences,
  onOpenThreadOverride,
}: NotificationsDrawerProps = {}) {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const isPreview = previewInitiations !== undefined || previewActivity !== undefined;
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop' || isPreview;
  const storeClose = useDrawerStore((s) => s.close);
  const close = onCloseOverride ?? storeClose;
  const storeInitiations = useNotificationStore((s) => s.initiations);
  const storeActivity = useNotificationStore((s) => s.activity);
  const storeFilter = useNotificationStore((s) => s.filter);
  const storeSetFilter = useNotificationStore((s) => s.setFilter);
  const storeReadIds = useNotificationStore((s) => s.readIds);
  const storeMarkRead = useNotificationStore((s) => s.markRead);
  const updateInitiationStatus = useNotificationStore((s) => s.updateInitiationStatus);
  const activeAgentId = useAgentScopeStore((s) => s.activeAgentId);
  const availableAgents = useAgentScopeStore((s) => s.availableAgents);
  const storeUnreadCount = useNotificationStore((s) => selectUnreadCountForAgent(s, activeAgentId));

  const [previewFilter, setPreviewFilter] = useState<NotificationFilter>('all');
  const [previewReadIds, setPreviewReadIds] = useState<Set<string>>(() => new Set());
  const [previewDismissedIds, setPreviewDismissedIds] = useState<Set<string>>(() => new Set());
  const [resolvedPermissions, setResolvedPermissions] = useState<Record<string, PermissionResolution>>({});

  const filter = isPreview ? previewFilter : storeFilter;
  const setFilter = isPreview ? setPreviewFilter : storeSetFilter;
  const readIds = isPreview ? previewReadIds : storeReadIds;
  const markRead = (id: string) => {
    if (isPreview) {
      setPreviewReadIds((prev) => {
        if (prev.has(id)) return prev;
        const next = new Set(prev);
        next.add(id);
        return next;
      });
      return;
    }
    storeMarkRead(id);
  };

  const agentNameById = useMemo(
    () => new Map(availableAgents.map((agent) => [agent.id, agent.name])),
    [availableAgents],
  );
  const activeAgentName = previewAgentName ?? labelForAgent(activeAgentId, agentNameById);
  const scopedInitiations = useMemo(
    () =>
      isPreview
        ? (previewInitiations ?? []).filter((i) => !previewDismissedIds.has(i.id))
        : filterInitiationsForAgent(storeInitiations, activeAgentId),
    [isPreview, previewInitiations, previewDismissedIds, storeInitiations, activeAgentId],
  );
  const scopedActivity = useMemo(
    () => (isPreview ? (previewActivity ?? []) : filterActivityForAgent(storeActivity, activeAgentId)),
    [isPreview, previewActivity, storeActivity, activeAgentId],
  );

  const items = useMemo<NormalItem[]>(() => {
    const out: NormalItem[] = [];

    scopedInitiations
      .filter((i) => i.status !== 'dismissed')
      .forEach((i) => {
        const agentId = normalizeNotificationAgentId(i.agent_id);
        out.push({
          id: i.id,
          kind: 'initiation',
          category: 'agents',
          source: agentId,
          agentId,
          actor: labelForAgent(agentId, agentNameById),
          verb: 'reached out',
          target: null,
          snippet: i.message,
          meta: i.trigger_reason,
          time: i.created_at,
          status: i.status,
          raw: i,
        });
      });

    scopedActivity.forEach((a) => {
      const category = classifyActivity(a);
      const agentId = normalizeNotificationAgentId(a.agent_id);
      const actor = labelForAgent(agentId, agentNameById);
      const verb = isDesktopShell
        ? friendlyActivityVerb(a.activity_type || '')
        : (a.activity_type || '').replace(/_/g, ' ');
      out.push({
        id: a.id,
        kind: 'activity',
        category,
        source: a.source,
        agentId,
        actor,
        verb,
        target: a.title,
        snippet: a.summary,
        meta: isDesktopShell ? friendlyActivitySource(a.source) : a.source,
        time: a.created_at,
        raw: a,
      });
    });

    return out.sort((x, y) => (y.time > x.time ? 1 : -1));
  }, [scopedInitiations, scopedActivity, agentNameById, isDesktopShell]);

  const counts = useMemo(() => {
    const all = items.length;
    const unread = items.filter((i) => !readIds.has(i.id) && i.status !== 'delivered').length;
    const agents = items.filter((i) => i.category === 'agents').length;
    const permissions = items.filter((i) => i.category === 'permissions').length;
    const memory = items.filter((i) => i.category === 'memory').length;
    return { all, unread, agents, permissions, memory };
  }, [items, readIds]);
  const unreadCount = isPreview ? counts.unread : storeUnreadCount;

  const activeFilter: NotificationFilter =
    isDesktopShell && filter !== 'all' && counts[filter] === 0 ? 'all' : filter;

  const filtered = useMemo(() => {
    switch (activeFilter) {
      case 'unread': return items.filter((i) => !readIds.has(i.id) && i.status !== 'delivered');
      case 'agents': return items.filter((i) => i.category === 'agents');
      case 'permissions': return items.filter((i) => i.category === 'permissions');
      case 'memory': return items.filter((i) => i.category === 'memory');
      default: return items;
    }
  }, [items, activeFilter, readIds]);

  const grouped = useMemo(() => {
    const buckets: Record<'today' | 'yesterday' | 'earlier', NormalItem[]> = {
      today: [],
      yesterday: [],
      earlier: [],
    };
    filtered.forEach((i) => {
      buckets[dayBucket(i.time)].push(i);
    });
    return buckets;
  }, [filtered]);

  const handleOpenThread = (item: NormalItem) => {
    markRead(item.id);
    if (isPreview) {
      close();
      onOpenThreadOverride?.();
      return;
    }
    if (item.kind === 'initiation') {
      updateInitiationStatus(item.id, 'delivered');
    }
    close();
    if (item.kind === 'activity') {
      const content = (item.raw as ActivityEntry).content;
      const roomId = content && typeof content.room_id === 'string' ? content.room_id : null;
      if ((item.raw as ActivityEntry).source === 'group-room' && roomId) {
        navigate(`/groups/${roomId}`);
        return;
      }
      const threadId = content && typeof content.thread_id === 'string' ? content.thread_id : null;
      if (threadId) {
        navigate(`/chat/${threadId}`);
        return;
      }
    }
    navigate('/chat');
  };

  const commitPermissionResolution = async (
    item: NormalItem,
    decision: 'approved' | 'denied',
    remember: boolean,
  ) => {
    setResolvedPermissions((prev) => ({ ...prev, [item.id]: { decision, remember } }));
    markRead(item.id);
    if (isPreview) return;

    if (item.kind === 'initiation') {
      void updateInitiationStatus(item.id, decision === 'approved' ? 'delivered' : 'dismissed');
      return;
    }

    const activity = item.raw as ActivityEntry;
    const content = (activity.content ?? {}) as Record<string, unknown>;
    const resolvedAt = new Date().toISOString();
    const messageId = typeof content.message_id === 'string' ? content.message_id : null;

    if (messageId && user?.id) {
      const threadStore = useThreadStore.getState();
      const loadedMsg = threadStore.messages.find((m) => m.id === messageId);
      const currentMeta = ((loadedMsg?.metadata as Record<string, unknown> | null) ?? {});
      const nextMeta = {
        ...currentMeta,
        permission_status: decision,
        permission_remember: remember,
        permission_resolved_at: resolvedAt,
        permission_error: null,
      };
      if (loadedMsg) {
        threadStore.patchMessage(messageId, { metadata: nextMeta });
      }
      try {
        await supabase
          .from('messages')
          .update({ metadata: nextMeta })
          .eq('id', messageId)
          .eq('user_id', user.id);
      } catch (err) {
        console.warn('[notifications] failed to persist permission message decision', err);
      }
    }

    if (user?.id) {
      const nextContent = {
        ...content,
        permission_status: decision,
        permission_remember: remember,
        permission_resolved_at: resolvedAt,
      };
      try {
        await supabase
          .from('entity_activity_log')
          .update({ content: nextContent })
          .eq('id', activity.id)
          .eq('user_id', user.id);
      } catch (err) {
        console.warn('[notifications] failed to persist permission activity decision', err);
      }
    }
  };

  const handleResolvePermission = (
    item: NormalItem,
    decision: 'approved' | 'denied',
    remember: boolean,
  ) => {
    const content = item.kind === 'activity'
      ? ((item.raw as ActivityEntry).content ?? null)
      : null;
    const isDestructive = Boolean(content?.destructive);
    if (!isPreview && decision === 'approved' && isDestructive) {
      const rawAffected = Array.isArray(content?.affected) ? content.affected : [];
      const affected = rawAffected
        .filter((entry): entry is { label: string; destructive?: boolean } =>
          Boolean(entry && typeof entry === 'object' && typeof (entry as { label?: unknown }).label === 'string'),
        );
      usePermissionModalStore.getState().requestDestructive({
        title: item.target || 'Approve permission request',
        subtitle: item.snippet || `${item.actor} requested approval for a sensitive action.`,
        affected,
        confirmLabel: remember ? 'Always approve' : 'Approve',
        onConfirm: () => {
          void commitPermissionResolution(item, 'approved', remember);
        },
      });
      return;
    }
    void commitPermissionResolution(item, decision, remember);
  };

  const handleDismiss = (item: NormalItem) => {
    if (isPreview) {
      setPreviewDismissedIds((prev) => new Set(prev).add(item.id));
      markRead(item.id);
      return;
    }
    if (item.kind === 'initiation') {
      updateInitiationStatus(item.id, 'dismissed');
    }
    markRead(item.id);
  };

  const handleMarkScopedRead = () => {
    items.forEach((item) => {
      markRead(item.id);
      if (!isPreview && item.kind === 'initiation' && item.status !== 'delivered') {
        void updateInitiationStatus(item.id, 'delivered');
      }
    });
  };

  const handleOpenPreferences = () => {
    if (onOpenPreferences) {
      onOpenPreferences();
      return;
    }
    close();
    navigate('/settings/general');
  };

  const filterChips: { value: NotificationFilter; label: string; count: number }[] = [
    { value: 'all', label: 'All', count: counts.all },
    { value: 'unread', label: 'Unread', count: counts.unread },
    { value: 'agents', label: 'Agents', count: counts.agents },
    { value: 'permissions', label: 'Permissions', count: counts.permissions },
    { value: 'memory', label: 'Memory', count: counts.memory },
  ];

  const visibleFilterChips = isDesktopShell
    ? filterChips.filter((c) => c.value === 'all' || c.count > 0)
    : filterChips;

  const renderCard = (item: NormalItem) => {
    const isPermission = item.category === 'permissions';
    const permissionResolution = resolvedPermissions[item.id] ?? readPersistedPermissionResolution(item);
    const isRead = readIds.has(item.id) || item.status === 'delivered' || Boolean(permissionResolution);
    const rationale = extractRationale(item);

    if (isDesktopShell) {
      return (
        <DesktopNotifCard
          key={item.id}
          item={item}
          isRead={isRead}
          rationale={rationale}
          permissionResolution={permissionResolution}
          onOpenThread={handleOpenThread}
          onDismiss={handleDismiss}
          onResolvePermission={handleResolvePermission}
        />
      );
    }

    return (
      <article
        key={item.id}
        className={`notif-card${isRead ? ' notif-card--read' : ''}`}
        tabIndex={0}
        onClick={() => markRead(item.id)}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            markRead(item.id);
          }
        }}
      >
        <NotifGlyph agent={item.agentId} label={item.actor} permission={isPermission} />
        <div className="notif-main">
          <div className="notif-headline">
            <span className="notif-actor">{item.actor}</span>
            <span className="notif-verb"> {item.verb}</span>
            {item.target && <span className="notif-target"> {item.target}</span>}
            <span className="notif-time">{formatRelativeTime(item.time)}</span>
          </div>
          {item.snippet && <div className="notif-snippet">{item.snippet}</div>}
          {item.meta && (
            <div className="notif-meta-row">{item.meta}</div>
          )}
          {rationale && <RationaleToggle rationale={rationale} desktop={false} />}
          {isPermission ? (
            <div className="notif-actions" onClick={(e) => e.stopPropagation()}>
              {permissionResolution ? (
                <span className="notif-meta-row" role="status">
                  {permissionResolution.decision === 'approved'
                    ? (permissionResolution.remember ? 'Always allowed for thread' : 'Approved')
                    : 'Denied'}
                </span>
              ) : (
                <>
                  <Pill variant="primary" size="xs" onClick={() => handleResolvePermission(item, 'approved', false)}>
                    Approve
                  </Pill>
                  <Pill variant="secondary" size="xs" onClick={() => handleResolvePermission(item, 'approved', true)}>
                    Always for thread
                  </Pill>
                  <Pill variant="ghost" size="xs" onClick={() => handleResolvePermission(item, 'denied', false)}>
                    Deny
                  </Pill>
                </>
              )}
            </div>
          ) : item.kind === 'initiation' && item.status !== 'delivered' ? (
            <div className="notif-actions" onClick={(e) => e.stopPropagation()}>
              <Pill variant="primary" size="xs" onClick={() => handleOpenThread(item)}>Open thread</Pill>
              <Pill variant="ghost" size="xs" onClick={() => handleDismiss(item)}>Dismiss</Pill>
            </div>
          ) : null}
        </div>
      </article>
    );
  };

  const hasAny = filtered.length > 0;

  return (
    <>
      <DrawerHeader>
        <div className="drawer-header-col">
          {isDesktopShell ? (
            <div className="poly-drawer-title-row">
              <DrawerTitle>{activeAgentName} activity</DrawerTitle>
              {unreadCount > 0 && (
                <span className="poly-drawer-title-count" aria-label={`${unreadCount} unread`}>
                  {unreadCount}
                </span>
              )}
            </div>
          ) : (
            <>
              <DrawerCrumb num={unreadCount || '—'} label={unreadCount ? `new for ${activeAgentName}` : `${activeAgentName} caught up`} />
              <DrawerTitle>{activeAgentName} activity</DrawerTitle>
            </>
          )}
        </div>
        <DrawerEscChip />
        <DrawerCloseBtn onClick={close} ariaLabel="Close activity" />
      </DrawerHeader>
      <DrawerBody>
        <div className="notif-filter-row">
          {visibleFilterChips.map((c) => (
            isDesktopShell ? (
              <button
                key={c.value}
                type="button"
                className="notif-filter-pill"
                data-active={activeFilter === c.value ? 'true' : undefined}
                aria-pressed={activeFilter === c.value}
                onClick={() => setFilter(c.value)}
              >
                <span>{c.label}</span>
                <span className="notif-filter-count">{c.count}</span>
              </button>
            ) : (
              <Pill
                key={c.value}
                variant="secondary"
                size="xs"
                active={activeFilter === c.value}
                onClick={() => setFilter(c.value)}
              >
                {c.label} <span className="filter-count">{c.count}</span>
              </Pill>
            )
          ))}
        </div>

        {!hasAny && (
          <DrawerSection>
            <EmptyState
              text="Nothing new."
              hint={`${activeAgentName} will reach out when something is on their mind.`}
            />
          </DrawerSection>
        )}

        {(['today', 'yesterday', 'earlier'] as const).map((bucket) => {
          const list = grouped[bucket];
          if (list.length === 0) return null;
          const label = bucket === 'today' ? 'TODAY' : bucket === 'yesterday' ? 'YESTERDAY' : 'EARLIER';
          return (
            <DrawerSection key={bucket}>
              <DrawerSectionLabel>{label} &nbsp;&nbsp; {list.length}</DrawerSectionLabel>
              <div className="notif-list">{list.map(renderCard)}</div>
            </DrawerSection>
          );
        })}
      </DrawerBody>
      <DrawerFooter>
        <Pill variant="ghost" size="xs" onClick={handleMarkScopedRead}>
          {isDesktopShell ? 'Mark all read' : `Mark ${activeAgentName} read`}
        </Pill>
        <DrawerFooterSep />
        <Pill
          variant="ghost"
          size="xs"
          onClick={() => (onOpenFullTimeline ? onOpenFullTimeline() : useDrawerStore.getState().open('activity-timeline'))}
        >
          Full timeline
        </Pill>
        <Pill variant="ghost" size="xs" onClick={handleOpenPreferences}>Preferences</Pill>
      </DrawerFooter>
    </>
  );
}
