import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import GroupsView from '@/pages/GroupsView';
import type { GroupRoom, GroupRoomMember } from '@/lib/groupRooms';

const room: GroupRoom = {
  id: 'room-1',
  owner_user_id: 'user-1',
  title: 'Studio room',
  description: null,
  visibility: 'invite_only',
  state: 'active',
  history_policy: 'join_forward',
  created_at: '2026-07-01T10:00:00.000Z',
  updated_at: '2026-07-01T10:00:00.000Z',
};

const member: GroupRoomMember = {
  id: 'member-1',
  room_id: 'room-1',
  user_id: 'user-1',
  role: 'owner',
  state: 'active',
  joined_at: '2026-07-01T10:00:00.000Z',
  left_at: null,
  last_read_message_id: null,
  muted: false,
  can_see_history_before_join: true,
  display_snapshot: { display_name: 'Riley', handle: 'riley' },
  notification_prefs: {},
  created_at: '2026-07-01T10:00:00.000Z',
  updated_at: '2026-07-01T10:00:00.000Z',
};

const groupStore = {
  rooms: [room],
  membersByRoom: { 'room-1': [member] },
  agentsByRoom: { 'room-1': [] },
  messagesByRoom: { 'room-1': [] },
  hasOlderByRoom: { 'room-1': false },
  loadingOlderRoomId: null,
  jobsByRoom: { 'room-1': [] },
  memoryByRoom: { 'room-1': [] },
  roundtableByRoom: {
    'room-1': { enabled: false, running: false, paused: false, maxTurns: 3, currentTurn: 0 },
  },
  loadingRooms: false,
  loadingRoomId: null,
  creatingRoom: false,
  error: null,
  inviteUrl: null,
  inviteUrlByRoom: {},
  realtimeDegraded: false,
  loadRooms: vi.fn(),
  loadRoom: vi.fn(),
  loadOlderMessages: vi.fn(),
  syncLatestRoomMessages: vi.fn(),
  subscribeRoom: vi.fn(() => () => undefined),
  subscribeAllRooms: vi.fn(() => () => undefined),
  createRoom: vi.fn(),
  renameRoom: vi.fn(),
  setReplyMode: vi.fn(),
  inviteRoom: vi.fn(),
  acceptInvite: vi.fn(),
  addAgent: vi.fn(),
  addModel: vi.fn(),
  removeAgent: vi.fn(),
  sendMessage: vi.fn(),
  requestAgent: vi.fn(),
  retryAgentJob: vi.fn(),
  setRoundtableEnabled: vi.fn(),
  pauseRoundtable: vi.fn(),
  toggleTapback: vi.fn(),
  editMessage: vi.fn(),
  deleteMessage: vi.fn(),
  updateMember: vi.fn(),
  createMemoryCandidate: vi.fn(),
  reviewMemoryCandidate: vi.fn(),
  roomUnreadCount: vi.fn(() => 0),
  roomUnreadSummary: vi.fn(() => ({ unreadCount: 0, muted: false, hasUnreadMention: false })),
  totalUnmutedUnreadCount: vi.fn(() => 0),
  clearError: vi.fn(),
};

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    channel: vi.fn(() => ({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn().mockReturnThis(),
      track: vi.fn(),
      presenceState: vi.fn(() => ({})),
    })),
    removeChannel: vi.fn(),
  },
}));

vi.mock('@/stores/authStore', () => ({
  useAuthStore: vi.fn(() => ({
    id: 'user-1',
    is_anonymous: false,
    app_metadata: {},
  })),
}));

vi.mock('@/stores/agentSettingsStore', () => ({
  useAgentSettingsStore: vi.fn((selector?: (state: { agents: unknown[]; load: () => void }) => unknown) => {
    const state = { agents: [], load: vi.fn() };
    return selector ? selector(state) : state;
  }),
}));

vi.mock('@/stores/groupRoomStore', () => ({
  useGroupRoomStore: vi.fn(() => groupStore),
}));

describe('GroupsView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    groupStore.error = null;
    groupStore.creatingRoom = false;
  });

  it('renders the room list route', () => {
    render(
      <MemoryRouter initialEntries={['/groups']}>
        <Routes>
          <Route path="/groups" element={<GroupsView />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Rooms' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Studio room/i })).toBeInTheDocument();
  });

  it('renders the room detail route with panels and composer', () => {
    render(
      <MemoryRouter initialEntries={['/groups/room-1']}>
        <Routes>
          <Route path="/groups/:roomId" element={<GroupsView />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Studio room' })).toBeInTheDocument();
    expect(screen.getByLabelText('Room transcript')).toBeInTheDocument();
    expect(screen.getByLabelText('Message the room')).toBeInTheDocument();
    expect(screen.getByRole('tablist', { name: 'Room panels' })).toBeInTheDocument();
  });

  it('surfaces create-room errors on the list route', () => {
    groupStore.error = 'Group room backend is not deployed yet.';
    render(
      <MemoryRouter initialEntries={['/groups']}>
        <Routes>
          <Route path="/groups" element={<GroupsView />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole('status')).toHaveTextContent('Group room backend is not deployed yet.');
  });

  it('shows starter model chips on the rooms view and Roundtable + Pause when multiple models are seated', () => {
    groupStore.agentsByRoom = {
      'room-1': [
        {
          id: 'a-1',
          room_id: 'room-1',
          owner_user_id: 'user-1',
          agent_id: 'model:anthropic/claude-opus-5.5',
          display_name: 'Claude Opus 5.5',
          avatar_color: 'ochre',
          mention_policy: 'members',
          state: 'active',
          added_by_user_id: 'user-1',
          added_at: '2026-12-12T00:00:00.000Z',
          removed_at: null,
          updated_at: '2026-12-12T00:00:00.000Z',
        },
        {
          id: 'a-2',
          room_id: 'room-1',
          owner_user_id: 'user-1',
          agent_id: 'model:openai/gpt-6.3-astra',
          display_name: 'GPT-6.3 Astra',
          avatar_color: 'sage',
          mention_policy: 'members',
          state: 'active',
          added_by_user_id: 'user-1',
          added_at: '2026-12-12T00:00:00.000Z',
          removed_at: null,
          updated_at: '2026-12-12T00:00:00.000Z',
        },
      ],
    };
    groupStore.roundtableByRoom = {
      'room-1': { enabled: true, running: true, paused: false, maxTurns: 3, currentTurn: 1 },
    };

    render(
      <MemoryRouter initialEntries={['/groups/room-1']}>
        <Routes>
          <Route path="/groups/:roomId" element={<GroupsView />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole('button', { name: /@Claude Opus 5\.5/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /@GPT-6\.3 Astra/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /@everyone/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Roundtable · 1\/3/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pause roundtable' })).toBeInTheDocument();

    groupStore.agentsByRoom = { 'room-1': [] };
    groupStore.roundtableByRoom = {
      'room-1': { enabled: false, running: false, paused: false, maxTurns: 3, currentTurn: 0 },
    };
  });

  it('lets users switch between Natural, Roundtable, and Mentions reply modes and retry failed replies', () => {
    groupStore.messagesByRoom = {
      'room-1': [
        {
          id: 'msg-1',
          room_id: 'room-1',
          sender_user_id: 'user-1',
          sender_agent_owner_user_id: null,
          sender_agent_id: null,
          role: 'user',
          content: 'What do you all think?',
          attachments: [],
          metadata: {},
          reply_to_id: null,
          state: 'visible',
          deleted_at: null,
          created_at: '2026-12-22T01:00:00.000Z',
          updated_at: '2026-12-22T01:00:00.000Z',
        },
      ],
    };
    const failedJob = {
      id: 'job-1',
      room_id: 'room-1',
      trigger_message_id: 'msg-1',
      requester_user_id: 'user-1',
      agent_owner_user_id: 'user-1',
      agent_id: 'model:anthropic/claude-opus-5.5',
      request_kind: 'manual' as const,
      status: 'failed' as const,
      idempotency_key: 'room:room-1:message:msg-1:agent:user-1:model:anthropic/claude-opus-5.5',
      error: 'Claude Opus 5.5 needs 2 credits (you have 0). Add credits or connect an OpenRouter key in Settings.',
      response_message_id: null,
      started_at: '2026-12-22T01:00:01.000Z',
      completed_at: '2026-12-22T01:00:02.000Z',
      metadata: {},
      created_at: '2026-12-22T01:00:01.000Z',
      updated_at: '2026-12-22T01:00:02.000Z',
    };
    groupStore.jobsByRoom = { 'room-1': [failedJob] };

    render(
      <MemoryRouter initialEntries={['/groups/room-1']}>
        <Routes>
          <Route path="/groups/:roomId" element={<GroupsView />} />
        </Routes>
      </MemoryRouter>,
    );

    const mentionsBtn = screen.getByRole('button', { name: 'Mentions' });
    fireEvent.click(mentionsBtn);
    expect(groupStore.setReplyMode).toHaveBeenCalledWith('room-1', 'mentions');

    const retryBtn = screen.getByRole('button', { name: /Retry Claude Opus 5\.5/i });
    expect(retryBtn).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Credits & keys/i })).toBeInTheDocument();
    fireEvent.click(retryBtn);
    expect(groupStore.retryAgentJob).toHaveBeenCalledWith(failedJob);

    groupStore.messagesByRoom = { 'room-1': [] };
    groupStore.jobsByRoom = { 'room-1': [] };
  });
});
