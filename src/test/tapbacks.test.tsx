import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  TAPBACK_DEFINITIONS,
  getSelfTapbackKind,
  getSelfTapbackKinds,
  normalizeTapbackKind,
  summarizeTapbacks,
  toggleTapbackEntries,
  type TapbackEntry,
} from '@/lib/tapbacks';
import { TapbackBadges, TapbackPicker } from '@/components/messages/TapbackControls';

describe('tapbacks & full emoji reactions', () => {
  it('supports stacking multiple emoji reactions, deduplicating classic aliases, and toggling individually', () => {
    let entries: TapbackEntry[] = [];

    // Place Love (classic kind)
    entries = toggleTapbackEntries(entries, 'user-1', 'heart', 'Riley', '2026-12-12T00:00:00Z');
    expect(entries).toHaveLength(1);
    expect(getSelfTapbackKind(entries, 'user-1')).toBe('heart');

    // Add a custom emoji reaction alongside Love
    entries = toggleTapbackEntries(entries, 'user-1', '🔥', 'Riley', '2026-12-12T00:00:01Z');
    expect(entries).toHaveLength(2);
    expect([...getSelfTapbackKinds(entries, 'user-1')]).toEqual(['heart', '🔥']);

    // Second person also reacts with fire
    entries = toggleTapbackEntries(entries, 'user-2', '🔥', 'Alex', '2026-12-12T00:00:02Z');
    const summaries = summarizeTapbacks(entries, 'user-1');
    expect(summaries).toHaveLength(2);
    expect(summaries[0]).toMatchObject({
      kind: 'heart',
      emoji: '❤️',
      count: 1,
      reactedBySelf: true,
      tooltip: 'You loved this',
    });
    expect(summaries[1]).toMatchObject({
      kind: '🔥',
      emoji: '🔥',
      count: 2,
      reactedBySelf: true,
      tooltip: 'You and Alex reacted 🔥',
    });

    // Toggling the canonical emoji alias '❤️' removes the classic 'heart' entry cleanly
    expect(normalizeTapbackKind('❤️')).toBe('heart');
    entries = toggleTapbackEntries(entries, 'user-1', '❤️', 'Riley', '2026-12-12T00:00:03Z');
    expect(getSelfTapbackKinds(entries, 'user-1').has('heart')).toBe(false);
    expect(getSelfTapbackKinds(entries, 'user-1').has('🔥')).toBe(true);

    // Rejects arbitrary non-emoji text
    expect(normalizeTapbackKind('not-an-emoji')).toBeNull();
  });

  it('renders quick emoji Tapbacks, expands the full searchable emoji drawer, and toggles badges on click', async () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    render(
      <TapbackPicker
        open
        align="right"
        selectedKind="heart"
        onSelect={onSelect}
        onClose={onClose}
      />,
    );

    const toolbar = screen.getByRole('toolbar', { name: 'Tapback reactions' });
    expect(toolbar).toBeInTheDocument();
    expect(TAPBACK_DEFINITIONS).toHaveLength(6);
    expect(screen.getByRole('button', { name: 'Remove Love' })).toHaveAttribute('aria-pressed', 'true');

    // Open full searchable emoji drawer via +
    fireEvent.click(screen.getByRole('button', { name: 'More emoji reactions' }));
    const searchInput = await waitFor(() => screen.getByRole('textbox', { name: 'Search emojis' }));
    fireEvent.change(searchInput, { target: { value: 'rocket' } });

    const rocketBtn = await waitFor(() => screen.getByRole('button', { name: 'Rocket' }));
    fireEvent.click(rocketBtn);
    expect(onSelect).toHaveBeenCalledWith('🚀');
    expect(onClose).toHaveBeenCalledTimes(1);

    const onToggleBadge = vi.fn();
    render(
      <TapbackBadges
        placement="corner"
        align="right"
        summaries={[
          {
            kind: '🚀',
            emoji: '🚀',
            label: '🚀',
            count: 2,
            reactedBySelf: true,
            actors: ['You', 'Alex'],
            tooltip: 'You and Alex reacted 🚀',
          },
        ]}
        onToggleKind={onToggleBadge}
      />,
    );

    const badge = screen.getByRole('button', { name: /You and Alex reacted 🚀/i });
    expect(badge).toHaveTextContent('🚀');
    expect(badge).toHaveTextContent('2');
    fireEvent.click(badge);
    expect(onToggleBadge).toHaveBeenCalledWith('🚀');
  });
});
