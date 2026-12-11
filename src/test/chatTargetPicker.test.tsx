import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/stores/authStore', () => ({
  useAuthStore: (select: (state: { user: null }) => unknown) => select({ user: null }),
}));

vi.mock('@/stores/agentSettingsStore', () => ({
  useAgentSettingsStore: (select: (state: { agents: []; load: () => Promise<void> }) => unknown) =>
    select({ agents: [], load: vi.fn().mockResolvedValue(undefined) }),
}));

vi.mock('@/stores/shellVersionStore', () => ({
  useShellVersionStore: (select: (state: { version: 'desktop' }) => unknown) =>
    select({ version: 'desktop' }),
}));

import { ChatTargetPicker, type ChatTargetAgentOption } from '@/components/composer/ChatTargetPicker';

const SAMPLE_AGENTS: readonly ChatTargetAgentOption[] = [
  { id: 'luca', name: 'Luca', role: 'resident', avatar_color: 'blue', locked: true },
  { id: 'anima', name: 'Anima', role: 'resident', avatar_color: 'violet', locked: false },
];

beforeEach(() => {
  document.documentElement.setAttribute('data-luca-shell', '');
});

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute('data-luca-shell');
});

describe('ChatTargetPicker desktop composer placement', () => {
  it('opens the unified agents and models menu upward and switches targets cleanly', () => {
    const onSelectAgent = vi.fn();
    const onSelectModel = vi.fn();

    render(
      <ChatTargetPicker
        activeTarget={{ kind: 'agent', id: 'luca' }}
        agentsOverride={SAMPLE_AGENTS}
        variant="composer"
        startsNewChat
        onSelectAgent={onSelectAgent}
        onSelectModel={onSelectModel}
      />,
    );

    const trigger = screen.getByRole('button', { name: 'Choose chat target' });
    expect(trigger).toHaveTextContent('Luca');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(trigger);
    const menu = screen.getByRole('menu', { name: 'Choose agent or model' });
    expect(menu).toHaveClass('poly-target-menu');
    expect(screen.getByText('Switching starts a new chat')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('menuitemradio', { name: /Anima/i }));
    expect(onSelectAgent).toHaveBeenCalledWith('anima');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Claude Opus 4\.7/i }));
    expect(onSelectModel).toHaveBeenCalledWith('anthropic/claude-opus-4-7');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('omits the new-chat hint on blank threads and supports Escape focus return and ArrowDown', () => {
    render(
      <ChatTargetPicker
        activeTarget={{ kind: 'model', id: 'anthropic/claude-opus-4-7' }}
        agentsOverride={SAMPLE_AGENTS}
        variant="composer"
        onSelectAgent={vi.fn()}
        onSelectModel={vi.fn()}
      />,
    );

    const trigger = screen.getByRole('button', { name: 'Choose chat target' });
    expect(trigger).toHaveTextContent('Claude Opus 4.7');

    fireEvent.click(trigger);
    expect(screen.queryByText('Switching starts a new chat')).not.toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'ArrowDown' });
    expect(document.activeElement).toHaveAttribute('role', 'menuitemradio');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);
  });

  it('mounts the composer picker inside renderDesktopComposerTrailing without duplicating the top bar trigger', () => {
    const chatView = readFileSync(join(process.cwd(), 'src/pages/ChatView.tsx'), 'utf8');
    const trailingMatch = chatView.match(
      /const renderDesktopComposerTrailing = \(\) => \{([\s\S]*?)\n {2}\};/,
    );
    expect(trailingMatch).not.toBeNull();
    expect(trailingMatch![1]).toContain('<ChatTargetPicker');
    expect(trailingMatch![1]).toContain('variant="composer"');
    expect(trailingMatch![1]).toContain(
      'byokEnabled && !connectedChatActive && !threadMetadataPending && !alcoveOpen',
    );
    expect(trailingMatch![1]).toContain('startsNewChat={messages.length > 0}');
    expect(chatView).toContain('name={currentResponderLabel}');
  });
});
