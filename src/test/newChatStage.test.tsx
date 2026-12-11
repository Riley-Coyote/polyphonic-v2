import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { NEW_CHAT_STARTERS, NewChatHero, NewChatStarterDeck } from '@/components/chat/NewChatStage';

describe('NewChatStage', () => {
  it('renders a neutral Polyphonic front-door hero with no pinned agent name', () => {
    const { container } = render(<NewChatHero />);
    expect(screen.getByRole('heading', { level: 1, name: 'POLYPHONIC' })).toBeTruthy();
    expect(container.textContent).not.toMatch(/luca|anima|here when you are/i);
  });

  it('renders four visual artwork starter cards and populates an editable prompt on click', () => {
    const onSelect = vi.fn();
    render(<NewChatStarterDeck onSelect={onSelect} />);

    expect(NEW_CHAT_STARTERS).toHaveLength(4);
    for (const starter of NEW_CHAT_STARTERS) {
      expect(screen.getByRole('button', { name: new RegExp(starter.title, 'i') })).toBeTruthy();
    }

    fireEvent.click(screen.getByRole('button', { name: /Deep research/i }));
    expect(onSelect).toHaveBeenCalledWith(NEW_CHAT_STARTERS[0].prompt, NEW_CHAT_STARTERS[0]);
  });

  it('disables starter cards cleanly when chat input is disabled', () => {
    const onSelect = vi.fn();
    render(<NewChatStarterDeck onSelect={onSelect} disabled />);
    const btn = screen.getByRole('button', { name: /Create an image/i }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    fireEvent.click(btn);
    expect(onSelect).not.toHaveBeenCalled();
  });
});
