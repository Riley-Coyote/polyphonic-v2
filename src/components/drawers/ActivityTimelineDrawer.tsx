import React, { useEffect, useMemo, useRef } from 'react';
import { ArrowLeft } from 'lucide-react';
import {
  DrawerHeader,
  DrawerCrumb,
  DrawerTitle,
  DrawerEscChip,
  DrawerCloseBtn,
  DrawerBody,
  DrawerSection,
  DrawerSectionLabel,
} from '@/components/ui/luca';
import { useDrawerStore } from '@/stores/drawerStore';
import { useAuthStore } from '@/stores/authStore';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { filterActivityForAgent, useNotificationStore, type ActivityEntry } from '@/stores/notificationStore';
import ActivityTimeline, { activityLogToTimeline } from '@/components/timeline/ActivityTimeline';

function friendlyTimelineSource(rawSource: string | null, fallbackName: string): string {
  if (!rawSource) return fallbackName;
  const key = rawSource.toLowerCase().trim();
  if (key === 'mnemos_consolidate' || key === 'memory_consolidation') return 'Memory';
  if (key === 'quiet_hour' || key === 'quiet-hour') return 'Quiet hour';
  if (key === 'autonomous') return 'On its own';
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
          {isDesktopShell && <DrawerCrumb label="Chronological log" />}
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
          <ActivityTimeline
            rows={rows}
            showDateDividers
            emptyText={`${activeAgentName} hasn't done anything autonomous yet — give it some time.`}
          />
        </DrawerSection>
      </DrawerBody>
    </>
  );
}
