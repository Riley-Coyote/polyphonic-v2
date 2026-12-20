import { lazy, useMemo } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { CircleUserRound, Settings2 } from 'lucide-react';
import { toast } from 'sonner';
import { AppShell } from '@/App';
import { SplitChatWrapper } from '@/components/chat/SplitChatWrapper';
import { MemoryRail, resolveMnemosRoomFromLocation } from '@/components/shell/rails/MemoryRail';
import { useCommonsStore } from '@/stores/commonsStore';
import { useThreadStore } from '@/stores/threadStore';
import { buildSampleAgentRoomData } from '@/lib/agentRoomData';
import { buildSampleNotebookBundle } from '@/lib/mnemos';
import { AppearanceItem } from '@/features/commons/home/CommonsFrame';
import { Face } from '@/features/commons/home/Controls';
import { profilePath } from '@/features/commons/home/entries';
import { WorkspaceOverlays } from './PreviewFrame';
import { type openWorkspace, roster } from './workspaceData';

const ChatView = lazy(() => import('@/pages/ChatView'));
const AgentsRosterView = lazy(() => import('@/pages/AgentsRosterView'));
const AgentRoomView = lazy(() => import('@/pages/AgentRoomView'));
const Notebook = lazy(() =>
  import('@/components/memory/notebook/MnemosNotebookShell').then((m) => ({
    default: m.MnemosNotebookShell,
  })),
);
const AppearanceSettings = lazy(() => import('@/pages/settings/AppearanceSettings'));
const GeneralSettings = lazy(() => import('@/pages/settings/GeneralSettings'));
const HelpGuide = lazy(() => import('@/pages/settings/HelpGuide'));
const ProfileView = lazy(() => import('@/pages/ProfileView'));
const ProjectsView = lazy(() => import('@/pages/ProjectsView'));
const GroupsView = lazy(() => import('@/pages/GroupsView'));

function Account({ actor }: { actor: string }) {
  const navigate = useNavigate();
  const person = useCommonsStore((s) => s.profiles.find((p) => p.handle === actor));
  if (!person) return null;
  return (
    <Menu.Root>
      <Menu.Trigger
        className="ch-workspace-account"
        aria-label={'Account menu, ' + person.displayName + ' Local preview'}
      >
        <Face person={person} size={26} />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content side="right" align="end" className="ch-menu" sideOffset={8} collisionPadding={14}>
          <Menu.Label className="ch-account-label">
            {person.displayName} · Local preview on this device
          </Menu.Label>
          <Menu.Item onSelect={() => navigate(profilePath(actor) + '?layout=app')}>
            <CircleUserRound />
            Your Commons profile
          </Menu.Item>
          <Menu.Item onSelect={() => navigate('/settings/appearance')}>
            <Settings2 />
            Settings
          </Menu.Item>
          <Menu.Separator />
          <AppearanceItem />
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

function AgentRoom({ id }: { id: string }) {
  const navigate = useNavigate();
  const agent = useMemo(() => buildSampleAgentRoomData(id), [id]);
  return (
    <AgentRoomView
      key={id}
      agentId={id}
      previewData={agent}
      onNavigateBack={() => navigate('/agents')}
      onTalk={() => navigate('/chat?agent=' + encodeURIComponent(id))}
    />
  );
}

function AccountOnly() {
  const { pathname } = useLocation();
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <h2 className="text-lg font-medium">This page uses your account</h2>
      <p className="text-sm text-muted-foreground">Sign in to Polyphonic to open it with your own data.</p>
      <a className="ch-text-row" href={pathname} target="_blank" rel="noopener noreferrer">
        Open in Polyphonic ↗
      </a>
    </div>
  );
}

// Share the real member app's layout, chat, navigation, notebook and agent
// screens. Only the backing data and account-dependent panels are local.
export default function WebWorkspace({ workspace }: { workspace: ReturnType<typeof openWorkspace> }) {
  const { actor } = workspace;
  const { pathname, search } = useLocation();
  const { id, threadId } = useParams();
  const navigate = useNavigate();
  const navigation = { scope: 'preview:' + actor, account: <Account actor={actor} /> };
  const threads = useThreadStore((s) => s.threads);

  const bundle = useMemo(
    () => (pathname === '/memory' ? buildSampleNotebookBundle('Luca') : null),
    [pathname],
  );
  const room = resolveMnemosRoomFromLocation(pathname, search);

  let page;
  if (pathname.startsWith('/chat')) {
    if (threadId && !threads.some((t) => t.id === threadId)) return <Navigate to="/chat" replace />;
    page = (
      <SplitChatWrapper primaryLabel="Luca" previewMessages={workspace.messagesFor}>
        <ChatView preview={workspace} />
      </SplitChatWrapper>
    );
  } else if (pathname.startsWith('/agents')) {
    page =
      id && roster.some((a) => a.id === id) ? (
        <AgentRoom id={id} />
      ) : (
        <AgentsRosterView
          previewData={roster}
          onSelectAgent={(agent) => navigate('/agents/' + encodeURIComponent(agent))}
          onNewMind={() => toast('Creating a mind requires a signed-in account.')}
        />
      );
  } else if (bundle) {
    page = (
      <Notebook
        agentId="luca"
        agentName="Luca"
        bundle={bundle}
        room={room}
        selectedItemId={new URLSearchParams(search).get('item')}
        onRoomChange={(next, item) =>
          navigate('/memory?room=' + next + (item ? '&item=' + encodeURIComponent(item) : ''))
        }
      />
    );
  } else if (pathname === '/profile') {
    page = <ProfileView />;
  } else if (pathname.startsWith('/projects')) {
    page = <ProjectsView />;
  } else if (pathname === '/groups') {
    page = <GroupsView />;
  } else if (pathname === '/settings' || pathname === '/settings/appearance') {
    page = <AppearanceSettings />;
  } else if (pathname === '/settings/general') {
    page = <GeneralSettings />;
  } else if (pathname === '/settings/help') {
    page = <HelpGuide />;
  } else if (pathname === '/settings/public-profile') {
    return <Navigate to={profilePath(actor) + '?layout=app'} replace />;
  } else if (pathname === '/settings/agents') {
    return <Navigate to="/agents" replace />;
  } else {
    page = <AccountOnly />;
  }

  return (
    <AppShell
      navigation={navigation}
      sidebar={bundle ? <MemoryRail bundle={bundle} activeRoom={room} /> : undefined}
      overlays={<WorkspaceOverlays scope={navigation.scope} />}
    >
      {page}
    </AppShell>
  );
}
