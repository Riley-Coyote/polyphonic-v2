import React, { useEffect, useMemo, useRef } from 'react';
import { ArrowLeft } from 'lucide-react';
import {
  DrawerHeader,
  DrawerTitle,
  DrawerEscChip,
  DrawerCloseBtn,
  DrawerBody,
  DrawerSection,
  DrawerSectionLabel,
  EmptyState,
} from '@/components/ui/luca';
import { useDrawerStore } from '@/stores/drawerStore';
import { useAuthStore } from '@/stores/authStore';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { filterActivityForAgent, useNotificationStore, type ActivityEntry } from '@/stores/notificationStore';
import ActivityTimeline, { activityLogToTimeline, type TimelineRow } from '@/components/timeline/ActivityTimeline';
import { formatMonthDayTime, formatRelativeCompact } from '@/lib/formatTime';

function formatDesktopDayLabel(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return 'Earlier';
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function DesktopTimelineList({ rows, emptyText }: { rows: TimelineRow[]; emptyText: string }) {
  const grouped = useMemo(() => {
    const map = new Map<string, { label: string; rows: TimelineRow[] }>();
    rows.forEach((row) => {
      const d = new Date(row.timestamp);
      const key = Number.isFinite(d.getTime()) ? d.toDateString() : 'earlier';
      if (!map.has(key)) map.set(key, { label: formatDesktopDayLabel(row.timestamp), rows: [] });
      map.get(key)!.rows.push(row);
    });
    return Array.from(map.entries()).map(([key, value]) => ({ key, ...value }));
  }, [rows]);

  if (rows.length === 0) {
    return <EmptyState text={emptyText} />;
  }

  return (
    <div className="timeline">
      {grouped.map((group) => (
        <React.Fragment key={group.key}>
          <div className="timeline-divider">
            <span className="timeline-divider-time timeline-divider-time--exact">{group.label}</span>
            <span className="timeline-divider-line" aria-hidden="true" />
          </div>
          {group.rows.map((row) => {
            const isCheckpoint = row.type === 'checkpoint';
            return (
              <div key={row.id} className="timeline-row">
                <span className={`timeline-dot ${row.type ?? 'default'}`} aria-hidden="true" />
                <time
                  className="timeline-time"
                  dateTime={row.timestamp}
                  title={formatMonthDayTime(row.timestamp)}
                >
                  {formatRelativeCompact(row.timestamp)}
                </time>
                <span className="timeline-text">
                  {isCheckpoint ? (
                    <>
                      <span className="checkpoint-label">{row.verb}</span>
                      {row.description && <span className="checkpoint-desc">{row.description}</span>}
                    </>
                  ) : (
                    <>
                      {row.agent && <span className="agent">{row.agent}</span>}
                      {row.agent && ' '}
                      <span>{row.verb}</span>
                      {row.target && (
                        <>
                          {' '}
                          <span className="file-ref">{row.target}</span>
                        </>
                      )}
                      {row.description && (
                        <span className="checkpoint-desc">{row.description}</span>
                      )}
                    </>
                  )}
                </span>
                <span className="timeline-meta">{row.duration ?? ''}</span>
              </div>
            );
          })}
        </React.Fragment>
      ))}
    </div>
  );
}

function friendlyTimelineSource(rawSource: string | null, fallbackName: string): string {
  if (!rawSource) return fallbackName;
  const key = rawSource.toLowerCase().trim();
  if (key === 'mnemos_consolidate' || key === 'memory_consolidation') return 'Memory';
  if (key === 'quiet_hour' || key === 'quiet-hour') return 'Quiet hour';
  if (key === 'autonomous') return 'On their own';
  if (key === 'group-room') return 'Group room';
  if (key === 'imessage') return 'iMessage';
  if (key === 'scheduler' || key === 'cron') return 'Routine';
  if (key === 'luca') return 'Luca';
  if (key === 'anima') return 'Anima';
  return rawSource.replace(/[_-]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

export interface ActivityTimelineDrawerProps {
  previewAgentName?: string;
  previewActivity?: ActivityEntry[];
  onBack?: () => void;
  onCloseOverride?: () => void;
}

function labelForAgent(agentId: string, agents: { id: string; name: string }[]): string {
  const fromStore = agents.find((agent) => agent.id === agentId)?.name;
  if (fromStore) return fromStore;
  if (agentId === 'guardian' || agentId === 'observer') return 'Observer';
  return agentId.charAt(0).toUpperCase() + agentId.slice(1);
}

/**
 * ActivityTimelineDrawer — full chronological view of every surfaced
 * autonomous activity. Backed by entity_activity_log via notificationStore.
 *
 * Differs from NotificationsDrawer: no filters, no separate initiation
 * section, just the unbroken timeline of what the active agent has been doing.
 */
export default function ActivityTimelineDrawer({
  previewAgentName,
  previewActivity,
  onBack,
  onCloseOverride,
}: ActivityTimelineDrawerProps = {}) {
  const isPreview = previewActivity !== undefined;
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop' || isPreview;
  const storeClose = useDrawerStore((s) => s.close);
  const close = onCloseOverride ?? storeClose;
  const user = useAuthStore((s) => s.user);
  const activity = useNotificationStore((s) => s.activity);
  const lastSeenAt = useNotificationStore((s) => s.lastSeenAt);
  const readIds = useNotificationStore((s) => s.readIds);
  const load = useNotificationStore((s) => s.load);
  const subscribe = useNotificationStore((s) => s.subscribe);
  const markRead = useNotificationStore((s) => s.markRead);
  const activeAgentId = useAgentScopeStore((s) => s.activeAgentId);
  const availableAgents = useAgentScopeStore((s) => s.availableAgents);
  const activeAgentName = useMemo(
    () => previewAgentName ?? labelForAgent(activeAgentId, availableAgents),
    [previewAgentName, activeAgentId, availableAgents],
  );

  const scopedActivity = useMemo(
    () => (isPreview ? (previewActivity ?? []) : filterActivityForAgent(activity, activeAgentId)),
    [isPreview, previewActivity, activity, activeAgentId],
  );
  const scopedActivityRef = useRef(scopedActivity);

  // Ensure data is hydrated when the drawer opens directly.
  useEffect(() => {
    if (isPreview || !user) return;
    load(user.id);
    const unsubscribe = subscribe(user.id);
    return unsubscribe;
  }, [isPreview, user, load, subscribe]);

  useEffect(() => {
    scopedActivityRef.current = scopedActivity;
  }, [scopedActivity]);

  // Mark only the visible agent scope read on close. Global profile-level
  // last_seen_activity_at would clear other agents too.
  useEffect(() => {
    if (isPreview) return;
    return () => {
      scopedActivityRef.current.forEach((entry) => markRead(entry.id));
    };
  }, [isPreview, markRead]);

  const rows = useMemo(
    () =>
      activityLogToTimeline(
        scopedActivity.map((a) => ({
          id: a.id,
          activity_type: a.activity_type,
          title: a.title,
          summary: a.summary,
          content: a.content,
          source: isDesktopShell
            ? friendlyTimelineSource(a.source, activeAgentName)
            : (a.source ?? activeAgentName),
          created_at: a.created_at,
        })),
      ),
    [scopedActivity, activeAgentName, isDesktopShell],
  );

  const seenMs = lastSeenAt ? new Date(lastSeenAt).getTime() : 0;
  const unseen = isPreview
    ? []
    : scopedActivity.filter((a) => new Date(a.created_at).getTime() > seenMs && !readIds.has(a.id));

  const handleBack = onBack ?? (() => useDrawerStore.getState().open('notifications'));

  return (
    <>
      <DrawerHeader>
        {isDesktopShell && (
          <button
            type="button"
            className="poly-drawer-back-btn"
            onClick={handleBack}
            aria-label="Back to activity"
            title="Back"
          >
            <ArrowLeft size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}
        <div className="drawer-header-col">
          <DrawerTitle>{isDesktopShell ? `${activeAgentName} timeline` : `${activeAgentName} activity timeline`}</DrawerTitle>
        </div>
        <DrawerEscChip />
        <DrawerCloseBtn onClick={close} ariaLabel="Close timeline" />
      </DrawerHeader>
      <DrawerBody>
        {unseen.length > 0 && (
          <DrawerSection>
            <DrawerSectionLabel>
              {unseen.length} new since you last looked
            </DrawerSectionLabel>
          </DrawerSection>
        )}
        <DrawerSection>
          {isDesktopShell ? (
            <DesktopTimelineList
              rows={rows}
              emptyText={`${activeAgentName} hasn't done anything on their own yet — give them some time.`}
            />
          ) : (
            <ActivityTimeline
              rows={rows}
              showDateDividers
              emptyText={`${activeAgentName} hasn't done anything on their own yet — give them some time.`}
            />
          )}
        </DrawerSection>
      </DrawerBody>
    </>
  );
}
