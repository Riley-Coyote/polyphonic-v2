import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  TAPBACK_DEFINITIONS,
  getSelfTapbackKind,
  summarizeTapbacks,
  toggleTapbackEntries,
  type TapbackEntry,
} from '@/lib/tapbacks';
import { TapbackBadges, TapbackPicker } from '@/components/messages/TapbackControls';

describe('tapbacks logic & controls', () => {
  it('adds, swaps, and removes tapbacks with iMessage single-reaction-per-person semantics', () => {
    let entries: TapbackEntry[] = [];

    // Place Love
    entries = toggleTapbackEntries(entries, 'user-1', 'heart', 'Riley', '2026-12-12T00:00:00Z');
    expect(entries).toHaveLength(1);
    expect(getSelfTapbackKind(entries, 'user-1')).toBe('heart');

    // Swap Love -> Laugh (single tapback per person)
    entries = toggleTapbackEntries(entries, 'user-1', 'haha', 'Riley', '2026-12-12T00:00:01Z');
    expect(entries).toHaveLength(1);
    expect(getSelfTapbackKind(entries, 'user-1')).toBe('haha');

    // Second person also taps Laugh
    entries = toggleTapbackEntries(entries, 'user-2', 'haha', 'Alex', '2026-12-12T00:00:02Z');
    const summaries = summarizeTapbacks(entries, 'user-1');
    expect(summaries).toHaveLength(1);
    expect(summaries[0]).toMatchObject({
      kind: 'haha',
      count: 2,
      reactedBySelf: true,
      tooltip: 'You and Alex laughed at this',
    });

    // Tapping Laugh again removes only user-1's tapback
    entries = toggleTapbackEntries(entries, 'user-1', 'haha', 'Riley', '2026-12-12T00:00:03Z');
    expect(entries).toHaveLength(1);
    expect(getSelfTapbackKind(entries, 'user-1')).toBeNull();
    expect(summarizeTapbacks(entries, 'user-1')[0].tooltip).toBe('Alex laughed at this');
  });

  it('renders all six classic tapbacks, invokes onSelect + onClose, and toggles badges on click', () => {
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

    fireEvent.click(screen.getByRole('button', { name: 'Emphasize' }));
    expect(onSelect).toHaveBeenCalledWith('exclaim');
    expect(onClose).toHaveBeenCalledTimes(1);

    const onToggleBadge = vi.fn();
    render(
      <TapbackBadges
        placement="corner"
        align="right"
        summaries={[
          {
            kind: 'exclaim',
            label: 'Emphasize',
            count: 2,
            reactedBySelf: true,
            actors: ['You', 'Alex'],
            tooltip: 'You and Alex emphasized this',
          },
        ]}
        onToggleKind={onToggleBadge}
      />,
    );

    const badge = screen.getByRole('button', { name: /You and Alex emphasized this/i });
    expect(badge).toHaveTextContent('2');
    fireEvent.click(badge);
    expect(onToggleBadge).toHaveBeenCalledWith('exclaim');
  });
});
