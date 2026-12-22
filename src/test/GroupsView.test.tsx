import { act, fireEvent, render, screen, within } from '@testing-library/react';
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

  it('lets users switch between Natural, Roundtable, and Mentions reply modes and retry failed replies', async () => {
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

    const modeTrigger = screen.getByRole('button', { name: /Reply mode: Natural/i });
    fireEvent.keyDown(modeTrigger, { key: 'Enter' });
    const mentionsItem = await screen.findByRole('menuitemradio', { name: /Mentions/i });
    fireEvent.click(mentionsItem);
    expect(groupStore.setReplyMode).toHaveBeenCalledWith('room-1', 'mentions');

    const retryBtn = screen.getByRole('button', { name: /Retry Claude Opus 5\.5/i });
    expect(retryBtn).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Credits & keys/i })).toBeInTheDocument();
    fireEvent.click(retryBtn);
    expect(groupStore.retryAgentJob).toHaveBeenCalledWith(failedJob);

    groupStore.messagesByRoom = { 'room-1': [] };
    groupStore.jobsByRoom = { 'room-1': [] };
  });

  it('uses a compact 4-icon floating toolbar per message with More overflow and delete confirmation dialog', async () => {
    groupStore.messagesByRoom = {
      'room-1': [
        {
          id: 'msg-user-1',
          room_id: 'room-1',
          sender_user_id: 'user-1',
          sender_agent_owner_user_id: null,
          sender_agent_id: null,
          role: 'user',
          content: 'Compare the two layouts.',
          attachments: [],
          metadata: {},
          reply_to_id: null,
          state: 'visible',
          deleted_at: null,
          created_at: '2026-12-22T01:00:00.000Z',
          updated_at: '2026-12-22T01:00:00.000Z',
        },
        {
          id: 'msg-asst-1',
          room_id: 'room-1',
          sender_user_id: null,
          sender_agent_owner_user_id: 'user-1',
          sender_agent_id: 'model:anthropic/claude-opus-5.5',
          role: 'assistant',
          content: 'Keep the chrome quiet and let the transcript breathe.',
          attachments: [],
          metadata: {},
          reply_to_id: null,
          state: 'visible',
          deleted_at: null,
          created_at: '2026-12-22T01:00:05.000Z',
          updated_at: '2026-12-22T01:00:05.000Z',
        },
      ],
    };

    render(
      <MemoryRouter initialEntries={['/groups/room-1']}>
        <Routes>
          <Route path="/groups/:roomId" element={<GroupsView />} />
        </Routes>
      </MemoryRouter>,
    );

    const toolbars = screen.getAllByRole('toolbar', { name: 'Message actions' });
    expect(toolbars).toHaveLength(2);

    // Self message: 4 icon-only buttons (React, Reply, Edit, More)
    const selfButtons = within(toolbars[0]).getAllByRole('button');
    expect(selfButtons).toHaveLength(4);
    expect(selfButtons.map((b) => b.getAttribute('aria-label'))).toEqual([
      'React',
      'Reply',
      'Edit message',
      'More actions',
    ]);
    // Icon-only: no visible button text labels cluttering the pill
    for (const btn of selfButtons) {
      expect(btn.textContent?.trim()).toBe('');
    }

    // Assistant message: 4 icon-only buttons (React, Reply, Copy, More)
    const assistantButtons = within(toolbars[1]).getAllByRole('button');
    expect(assistantButtons).toHaveLength(4);
    expect(assistantButtons.map((b) => b.getAttribute('aria-label'))).toEqual([
      'React',
      'Reply',
      'Copy message',
      'More actions',
    ]);

    // Roving keyboard arrow navigation inside toolbar
    act(() => {
      selfButtons[0].focus();
    });
    fireEvent.keyDown(toolbars[0], { key: 'ArrowRight' });
    expect(document.activeElement).toBe(selfButtons[1]);
    fireEvent.keyDown(toolbars[0], { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(selfButtons[0]);

    // Open More menu on self message -> Save to private/room memory + Copy + Delete
    fireEvent.keyDown(selfButtons[3], { key: 'Enter' });
    expect(await screen.findByRole('menuitem', { name: /Copy text/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Save to private memory/i })).toBeInTheDocument();
    const saveRoomItem = screen.getByRole('menuitem', { name: /Save to room memory/i });
    fireEvent.click(saveRoomItem);
    expect(groupStore.createMemoryCandidate).toHaveBeenCalledWith(
      'room-1',
      'msg-user-1',
      'Compare the two layouts.',
      'room',
    );

    // Open More menu -> Delete message opens confirmation AlertDialog
    fireEvent.keyDown(selfButtons[3], { key: 'Enter' });
    const deleteItem = await screen.findByRole('menuitem', { name: /Delete message/i });
    fireEvent.click(deleteItem);

    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Delete this message?')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(groupStore.deleteMessage).not.toHaveBeenCalled();

    // Confirm delete actually deletes
    fireEvent.keyDown(selfButtons[3], { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: /Delete message/i }));
    const confirmDialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Delete' }));
    expect(groupStore.deleteMessage).toHaveBeenCalledWith('room-1', 'msg-user-1');

    groupStore.messagesByRoom = { 'room-1': [] };
  });

  it('keeps the room inspector to 5 single-row tabs with Studio sub-views and shows seated minds first', () => {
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
      ],
    };

    render(
      <MemoryRouter initialEntries={['/groups/room-1']}>
        <Routes>
          <Route path="/groups/:roomId" element={<GroupsView />} />
        </Routes>
      </MemoryRouter>,
    );

    const tablist = screen.getByRole('tablist', { name: 'Room panels' });
    const tabs = within(tablist).getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['Minds', 'Members', 'Memory', 'Studio', 'Settings']);

    // Seated minds heading appears before Add a mind section in DOM order
    const seatedHeading = screen.getByRole('heading', { name: 'Seated minds' });
    const addSectionLabel = screen.getByText('Add a mind');
    expect(
      Boolean(seatedHeading.compareDocumentPosition(addSectionLabel) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);

    // Switching to Studio exposes Roles / Sessions / Board sub-tabs
    fireEvent.click(screen.getByRole('tab', { name: 'Studio' }));
    const studioTabs = within(screen.getByRole('tablist', { name: 'Studio views' })).getAllByRole('tab');
    expect(studioTabs.map((t) => t.textContent)).toEqual(['Roles', 'Sessions', 'Board']);

    // WAI-ARIA arrow navigation on Room panels tablist
    const studioTab = screen.getByRole('tab', { name: 'Studio' });
    act(() => {
      studioTab.focus();
    });
    fireEvent.keyDown(tablist, { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: 'Settings' })).toHaveAttribute('aria-selected', 'true');

    groupStore.agentsByRoom = { 'room-1': [] };
  });

  it('maintains valid roving tabIndex on 3-button attachment-only toolbars and keeps side panel open when pressing Escape inside menus/dialogs', async () => {
    groupStore.messagesByRoom = {
      'room-1': [
        {
          id: 'msg-attach-only',
          room_id: 'room-1',
          sender_user_id: null,
          sender_agent_owner_user_id: 'user-1',
          sender_agent_id: 'model:anthropic/claude-opus-5.5',
          role: 'assistant',
          content: '',
          attachments: [
            {
              bucket: 'group-attachments',
              path: 'room-1/spec.pdf',
              name: 'spec.pdf',
            },
          ],
          metadata: {},
          reply_to_id: null,
          state: 'visible',
          deleted_at: null,
          created_at: '2026-12-22T01:00:00.000Z',
          updated_at: '2026-12-22T01:00:00.000Z',
        },
      ],
    };

    const { container } = render(
      <MemoryRouter initialEntries={['/groups/room-1']}>
        <Routes>
          <Route path="/groups/:roomId" element={<GroupsView />} />
        </Routes>
      </MemoryRouter>,
    );

    const toolbar = screen.getByRole('toolbar', { name: 'Message actions' });
    const buttons = within(toolbar).getAllByRole('button');
    // No text content -> Copy button omitted -> 3 buttons: React, Reply, More
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['React', 'Reply', 'More actions']);

    act(() => {
      buttons[0].focus();
    });
    fireEvent.keyDown(toolbar, { key: 'ArrowRight' });
    fireEvent.keyDown(toolbar, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(buttons[2]);
    // More button MUST hold tabIndex=0 so the toolbar stays reachable via Tab
    expect(buttons[2].getAttribute('tabindex')).toBe('0');
    expect(buttons[0].getAttribute('tabindex')).toBe('-1');
    expect(buttons[1].getAttribute('tabindex')).toBe('-1');

    // Open the side panel via the Members button
    fireEvent.click(screen.getByRole('button', { name: /1 member/i }));
    const side = container.querySelector('.groups-side');
    expect(side?.getAttribute('data-desktop-open')).toBe('true');

    // Open Delete AlertDialog while side panel is open, press Escape -> side panel stays open
    fireEvent.keyDown(buttons[2], { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: /Delete message/i }));
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(side?.getAttribute('data-desktop-open')).toBe('true');

    groupStore.messagesByRoom = { 'room-1': [] };
  });

  it('keeps at most one mobile message action toolbar open at a time when tapping different messages', () => {
    const origWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 });
    groupStore.messagesByRoom = {
      'room-1': [
        {
          id: 'msg-m-1',
          room_id: 'room-1',
          sender_user_id: 'user-1',
          sender_agent_owner_user_id: null,
          sender_agent_id: null,
          role: 'user',
          content: 'First mobile message',
          attachments: [],
          metadata: {},
          reply_to_id: null,
          state: 'visible',
          deleted_at: null,
          created_at: '2026-12-22T01:00:00.000Z',
          updated_at: '2026-12-22T01:00:00.000Z',
        },
        {
          id: 'msg-m-2',
          room_id: 'room-1',
          sender_user_id: null,
          sender_agent_owner_user_id: 'user-1',
          sender_agent_id: 'model:anthropic/claude-opus-5.5',
          role: 'assistant',
          content: 'Second mobile message',
          attachments: [],
          metadata: {},
          reply_to_id: null,
          state: 'visible',
          deleted_at: null,
          created_at: '2026-12-22T01:00:05.000Z',
          updated_at: '2026-12-22T01:00:05.000Z',
        },
      ],
    };

    try {
      const { container } = render(
        <MemoryRouter initialEntries={['/groups/room-1']}>
          <Routes>
            <Route path="/groups/:roomId" element={<GroupsView />} />
          </Routes>
        </MemoryRouter>,
      );

      const bodies = container.querySelectorAll('.groups-message__body');
      fireEvent.click(bodies[0]);
      expect(container.querySelectorAll('.groups-message[data-actions-open="true"]')).toHaveLength(1);
      expect(container.querySelector('[data-group-msg-id="msg-m-1"]')).toHaveAttribute('data-actions-open', 'true');

      fireEvent.click(bodies[1]);
      expect(container.querySelectorAll('.groups-message[data-actions-open="true"]')).toHaveLength(1);
      expect(container.querySelector('[data-group-msg-id="msg-m-1"]')).not.toHaveAttribute('data-actions-open');
      expect(container.querySelector('[data-group-msg-id="msg-m-2"]')).toHaveAttribute('data-actions-open', 'true');
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: origWidth });
      groupStore.messagesByRoom = { 'room-1': [] };
    }
  });
});
