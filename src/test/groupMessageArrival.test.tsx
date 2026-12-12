import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useGroupMessageArrivals } from '@/hooks/useMessageArrival';
import type { GroupMessage } from '@/lib/groupRooms';

function makeMessage(overrides: Partial<GroupMessage> & { id: string }): GroupMessage {
  return {
    room_id: 'room-1',
    sender_user_id: 'user-1',
    sender_agent_owner_user_id: null,
    sender_agent_id: null,
    role: 'user',
    content: 'hello',
    attachments: [],
    metadata: {},
    reply_to_id: null,
    state: 'visible',
    deleted_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

function Probe({
  messages,
  roomId = 'room-1',
  loading = false,
}: {
  messages: GroupMessage[];
  roomId?: string;
  loading?: boolean;
}) {
  const arrivals = useGroupMessageArrivals(messages, {
    roomId,
    selfUserId: 'user-1',
    loading,
  });
  return (
    <div data-testid="arrivals">
      {JSON.stringify([...arrivals.entries()])}
    </div>
  );
}

describe('useGroupMessageArrivals', () => {
  it('keeps initial history and hydration still, animates live own/incoming messages, and never replays on optimistic reconciliation', () => {
    const older = makeMessage({
      id: 'hist-1',
      content: 'Earlier history',
      created_at: new Date(Date.now() - 60_000).toISOString(),
    });

    // Initial mount while room is loading
    const { rerender } = render(<Probe messages={[]} loading />);
    expect(screen.getByTestId('arrivals')).toHaveTextContent('[]');

    // Initial hydration batch finishes — stays completely still
    rerender(<Probe messages={[older]} loading={false} />);
    expect(screen.getByTestId('arrivals')).toHaveTextContent('[]');

    // User hits Send — optimistic message glides in as 'own'
    const optimistic = makeMessage({
      id: 'optimistic:cid-1',
      content: 'Hey @Claude Opus 5.5',
      metadata: { client_message_id: 'cid-1', optimistic: true },
    });
    rerender(<Probe messages={[older, optimistic]} />);
    expect(screen.getByTestId('arrivals')).toHaveTextContent('[["optimistic:cid-1","own"]]');

    // Server confirms the same client_message_id — MUST NOT replay animation
    const persisted = makeMessage({
      id: 'srv-1',
      content: 'Hey @Claude Opus 5.5',
      metadata: { client_message_id: 'cid-1' },
    });
    rerender(<Probe messages={[older, persisted]} />);
    expect(screen.getByTestId('arrivals')).toHaveTextContent('[]');

    // Model replies live — glides in as 'agent'
    const reply = makeMessage({
      id: 'srv-2',
      role: 'assistant',
      sender_user_id: null,
      sender_agent_owner_user_id: 'user-1',
      sender_agent_id: 'model:anthropic/claude-opus-5.5',
      content: 'Ready when you are.',
    });
    rerender(<Probe messages={[older, persisted, reply]} />);
    expect(screen.getByTestId('arrivals')).toHaveTextContent('[["srv-2","agent"]]');

    // Switching rooms keeps the new room's existing transcript still
    const room2Msg = makeMessage({
      id: 'room2-1',
      room_id: 'room-2',
      content: 'Welcome to room 2',
    });
    rerender(<Probe roomId="room-2" messages={[room2Msg]} />);
    expect(screen.getByTestId('arrivals')).toHaveTextContent('[]');
  });
});
