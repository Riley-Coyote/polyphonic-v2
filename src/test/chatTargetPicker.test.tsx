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

import { CHAT_MODEL_OPTIONS } from '@/lib/chatRuntime';
import { ChatTargetPicker, type ChatTargetAgentOption } from '@/components/composer/ChatTargetPicker';

const SAMPLE_AGENTS: readonly ChatTargetAgentOption[] = [
  { id: 'luca', name: 'Luca', role: 'resident', avatar_color: 'blue', locked: true },
  { id: 'anima', name: 'Anima', role: 'resident', avatar_color: 'violet', locked: false },
];

beforeEach(() => {
  window.localStorage.removeItem('polyphonic:modelMindsNoticeDismissed:v1');
  document.documentElement.setAttribute('data-luca-shell', '');
});

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute('data-luca-shell');
});

describe('ChatTargetPicker desktop composer placement', () => {
  it('opens the unified agents and models menu and switches targets cleanly', () => {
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
    expect(
      screen.getByText('Each model now keeps their own separate memory. Companions stay unchanged.'),
    ).toBeInTheDocument();

    // Dismissing the quiet model-memory notice keeps the menu open and persists dismissal
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss memory notice' }));
    expect(screen.getByRole('menu', { name: 'Choose agent or model' })).toBeInTheDocument();
    expect(
      screen.queryByText('Each model now keeps their own separate memory. Companions stay unchanged.'),
    ).not.toBeInTheDocument();
    expect(window.localStorage.getItem('polyphonic:modelMindsNoticeDismissed:v1')).toBe('1');

    fireEvent.click(screen.getByRole('menuitemradio', { name: /Anima/i }));
    expect(onSelectAgent).toHaveBeenCalledWith('anima');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Claude Opus 4\.7/i }));
    expect(onSelectModel).toHaveBeenCalledWith('anthropic/claude-opus-4.7');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('filters by provider tab and search query, clearing search before closing on Escape', () => {
    const onSelectModel = vi.fn();
    render(
      <ChatTargetPicker
        activeTarget={{ kind: 'model', id: 'anthropic/claude-fable-5.2' }}
        agentsOverride={SAMPLE_AGENTS}
        variant="composer"
        onSelectAgent={vi.fn()}
        onSelectModel={onSelectModel}
      />,
    );

    const trigger = screen.getByRole('button', { name: 'Choose chat target' });
    expect(trigger).toHaveTextContent('Claude Fable 5.2');

    fireEvent.click(trigger);
    expect(screen.queryByText('Switching starts a new chat')).not.toBeInTheDocument();

    // Filter straight to Google models
    fireEvent.click(screen.getByRole('tab', { name: 'Google' }));
    expect(screen.getByRole('menuitemradio', { name: /Gemini 4 Neon/i })).toBeInTheDocument();
    expect(screen.queryByRole('menuitemradio', { name: /Anima/i })).not.toBeInTheDocument();

    // Switch back to All and search across providers
    fireEvent.click(screen.getByRole('tab', { name: 'All' }));
    const search = screen.getByRole('textbox', { name: 'Search agents or models' });
    fireEvent.change(search, { target: { value: 'qwen4 max' } });
    expect(screen.getByRole('menuitemradio', { name: /Qwen4 Max/i })).toBeInTheDocument();

    // No-match empty state resets cleanly
    fireEvent.change(search, { target: { value: 'definitely-not-a-model' } });
    expect(screen.getByText('No matching agents or models')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filter' }));
    expect(search).toHaveValue('');

    // First Escape clears active search; second closes and returns focus to trigger
    fireEvent.change(search, { target: { value: 'grok 4.7' } });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(search).toHaveValue('');

    fireEvent.keyDown(document, { key: 'ArrowDown' });
    expect(document.activeElement).toHaveAttribute('role', 'menuitemradio');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);
  });

  it('keeps CHAT_MODEL_OPTIONS free of duplicate ids and includes the latest frontier families', () => {
    const ids = CHAT_MODEL_OPTIONS.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const expected of [
      'anthropic/claude-fable-5.2',
      'anthropic/claude-opus-5.5',
      'anthropic/claude-sonnet-5.5',
      'anthropic/claude-haiku-5.5',
      'openai/gpt-6.3-astra',
      'openai/gpt-6.2-astra-pro',
      'openai/gpt-6.2-astra',
      'openai/gpt-6.2-sol',
      'google/gemini-4-neon',
      'google/gemini-4-carbon',
      'google/gemini-4-argon',
      'google/gemini-4-hydrogen',
      'x-ai/grok-4.7',
      'moonshotai/kimi-k3.1-pro',
      'moonshotai/kimi-k3',
      'deepseek/deepseek-v4.1-flash',
      'qwen/qwen4-max',
      'meta/muse-wonder',
      'z-ai/glm-5.4',
      'mistralai/mistral-large-4-0',
      'minimax/minimax-m4',
    ]) {
      expect(ids).toContain(expected);
    }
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
