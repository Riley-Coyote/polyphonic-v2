import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { CompanionOrbDock } from '@/components/shell/CompanionOrb';
import { seedForResident } from '@/components/shell/companionOrbEngine';

describe('CompanionOrb & seedForResident', () => {
  it('uses canonical seed 7 for Luca and deterministic positive seeds for other residents', () => {
    expect(seedForResident('luca')).toBe(7);
    expect(seedForResident('Luca')).toBe(7);
    expect(seedForResident('anima')).toBe(seedForResident('Anima'));
    expect(seedForResident('anima')).toBeGreaterThan(0);
    expect(seedForResident('anima')).not.toBe(seedForResident('heron'));
  });

  it('mounts safely with SVG fallback when WebGL 2 is absent and invokes onOpenRoom', () => {
    const onOpenRoom = vi.fn();
    const { container } = render(
      <CompanionOrbDock residentKey="luca" name="Luca" onOpenRoom={onOpenRoom} />,
    );
    expect(screen.getByTestId('companion-header')).toBeInTheDocument();
    expect(screen.getByText('Luca')).toBeInTheDocument();
    expect(container.querySelector('.poly-companion-orb__fallback')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Open Luca/i }));
    expect(onOpenRoom).toHaveBeenCalledTimes(1);
  });

  it('renders a static non-button dock when no onOpenRoom handler is supplied', () => {
    render(<CompanionOrbDock residentKey="openai/gpt-5.4" name="GPT-5.4" />);
    expect(screen.getByText('GPT-5.4')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
