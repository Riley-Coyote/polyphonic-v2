import { lazy, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useIsMobile } from '@/hooks/use-mobile';
import { useDrawerStore } from '@/stores/drawerStore';
import { useThreadStore } from '@/stores/threadStore';
import { DrawerRouter } from '@/App';
import { usePaletteStore } from '@/stores/paletteStore';
import LucaGuideOverlay from '@/components/guide/LucaGuideOverlay';
import MobileNavDrawer from '@/components/mobile/MobileNavDrawer';
import CommandPalette from '@/components/palette/CommandPalette';
import ThreadDetailDrawer from '@/components/drawers/ThreadDetailDrawer';
import ObserverDrawer from '@/components/drawers/ObserverDrawer';
import NotificationsDrawer from '@/components/drawers/NotificationsDrawer';
import ActivityTimelineDrawer from '@/components/drawers/ActivityTimelineDrawer';
import {
  PREVIEW_ACTIVITY_ENTRIES,
  PREVIEW_INITIATIONS,
  PREVIEW_OBSERVER_NOTES,
  createPreviewThreadDetail,
} from '../drawerPreviewFixtures';

const LiveMindDrawer = lazy(() => import('@/components/drawers/LiveMindDrawer'));
const TraceDrawer = lazy(() => import('@/components/drawers/ContinuityTraceDrawer'));
const initiations = [
  {
    ...PREVIEW_INITIATIONS[0],
    message: 'I found the moment when the flock opens up over the water. Want to try June’s recording there?',
    trigger_reason: 'From A score for the starlings.',
  },
];

export default function WorkspacePanels({ scope }: { scope?: string }) {
  const mobile = useIsMobile();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [notes, setNotes] = useState(PREVIEW_OBSERVER_NOTES);
  const active = useDrawerStore((s) => s.active);
  const close = useDrawerStore((s) => s.close);
  const thread = useThreadStore((s) => s.threads.find((t) => t.id === s.currentThreadId));
  const messages = useThreadStore((s) => s.messages);
  useEffect(
    () => () => {
      close();
      usePaletteStore.getState().setOpen(false);
    },
    [pathname, close],
  );
  const details = active === 'thread-detail' && thread;
  const observer = active === 'observer';
  return (
    <>
      <CommandPalette />
      {mobile && <MobileNavDrawer previewScope={scope} />}
      {!pathname.startsWith('/commons') && <LucaGuideOverlay />}
      <DrawerRouter>
        {details && (
          <ThreadDetailDrawer
            previewData={{
              ...createPreviewThreadDetail(thread.title ?? 'Chat', thread.pinned),
              thread,
              messages,
              activity: [],
              continuity: null,
            }}
            onCloseOverride={close}
          />
        )}
        {active === 'live-mind' && <LiveMindDrawer />}
        {active === 'continuity-trace' && <TraceDrawer previewTrace={null} />}
        {observer && (
          <ObserverDrawer
            previewData={{
              threadId: thread?.id ?? '',
              notes,
              chat: [],
              onTogglePin: (id) =>
                setNotes((items) =>
                  items.map((note) => (note.id === id ? { ...note, pinned: !note.pinned } : note)),
                ),
              onAsk: () => toast('Sign in to ask the observer a question.'),
            }}
            onCloseOverride={close}
          />
        )}
        {active === 'notifications' && (
          <NotificationsDrawer
            previewAgentName="Luca"
            previewInitiations={initiations}
            previewActivity={PREVIEW_ACTIVITY_ENTRIES}
            onOpenThreadOverride={() => navigate('/chat/starlings')}
            onCloseOverride={close}
          />
        )}
        {active === 'activity-timeline' && (
          <ActivityTimelineDrawer
            previewAgentName="Luca"
            previewActivity={PREVIEW_ACTIVITY_ENTRIES}
            onCloseOverride={close}
          />
        )}
      </DrawerRouter>
    </>
  );
}
