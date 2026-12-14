import { act, fireEvent, render, screen } from '@testing-library/react';
import * as React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Keep WebGL/canvas painting lightweight in jsdom while exercising the full React tree
vi.mock('@/components/frontdoor/AlpinePaintingCanvas', () => ({
  AlpinePaintingCanvas: ({ className }: { className?: string }) =>
    React.createElement('div', {
      'data-testid': 'alpine-painting-canvas',
      className,
      'aria-hidden': 'true',
    }),
  default: ({ className }: { className?: string }) =>
    React.createElement('div', {
      'data-testid': 'alpine-painting-canvas',
      className,
      'aria-hidden': 'true',
    }),
}));

import LivingInkShowcasePage from '@/pages/LivingInkShowcasePage';
import RichBody from '@/components/rich/RichBody';
import {
  SHOWCASE_CHAPTERS,
  estimateStreamDurationMs,
  tokenizeLivingInkStream,
} from '@/pages/livingInkShowcaseScenes';
import {
  EXPRESSION_COLORS,
  expressionColor,
  openInkLinkStart,
  parseExpressionSyntax,
  plainExpressionText,
  type ExpressionColorName,
} from '@/lib/ink';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { useThemeStore } from '@/stores/themeStore';

const namedColor = (name: string) => {
  const key = expressionColor(name) as ExpressionColorName | undefined;
  return key ? EXPRESSION_COLORS[key] : undefined;
};

function mockReducedMotion(matches: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('prefers-reduced-motion') ? matches : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe('Living Ink Phase 1 — color & direct text expression', () => {
  it('supports rich color stops, registers, kinetic impulses, and fading ink while rejecting out-of-scope layer keys', () => {
    expect(parseExpressionSyntax('reflection~gold?wet&open', namedColor)).toMatchObject({
      wet: true,
      register: 'open',
    });
    expect(parseExpressionSyntax('clarity?drawn&nod', namedColor)).toMatchObject({
      register: 'drawn',
      motion: 'nod',
    });
    expect(parseExpressionSyntax('reflection?fade', namedColor)).toMatchObject({
      fade: true,
    });

    // Mutually exclusive direct text registers are rejected cleanly
    expect(parseExpressionSyntax('warmth?open&drawn', namedColor)).toBeUndefined();

    // Deferred non-text-only layers stay cleanly disabled in Phase 1
    expect(parseExpressionSyntax('warmth?margin=side+note', namedColor)).toBeUndefined();
    expect(parseExpressionSyntax('warmth?sub=hidden+thought', namedColor)).toBeUndefined();
    expect(parseExpressionSyntax('warmth?mem=c4d82e10', namedColor)).toBeUndefined();
    expect(parseExpressionSyntax('warmth?recall=earlier+words', namedColor)).toBeUndefined();
  });

  it('round-trips every showcase chapter byte-for-byte with zero mid-syntax leaks', () => {
    for (const chapter of SHOWCASE_CHAPTERS) {
      const source = chapter.assistantMessage.content;
      const steps = tokenizeLivingInkStream(source);

      expect(steps.map((s) => s.chunk).join('')).toBe(source);
      expect(estimateStreamDurationMs(source)).toBeGreaterThan(500);

      let prefix = '';
      for (const step of steps) {
        prefix += step.chunk;
        const openAt = openInkLinkStart(prefix);
        const safe = openAt === -1 ? prefix : prefix.slice(0, openAt);
        expect(safe).not.toMatch(/\(ink:[^)\s]*$/);
      }
    }
  });

  it('keeps Living Ink scenes focused purely on color with zero deferred marks', () => {
    for (const chapter of SHOWCASE_CHAPTERS) {
      const allText = [
        ...chapter.priorMessages.map((m) => m.content),
        chapter.assistantMessage.content,
        chapter.followUpUserMessage?.content ?? '',
      ].join('\n');
      expect(allText).not.toContain('~~');
      expect(allText).not.toMatch(/[?&](?:revise|sub|margin|mem|recall)=/i);
      expect(allText).not.toMatch(/^::(?:mood|breath|chord)/m);
    }
  });

  it('preserves colored span DOM identity across streaming chunks in RichBody (zero remount flicker)', () => {
    mockReducedMotion(false);
    const { container, rerender } = render(
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(RichBody, {
          source: '[Stop polishing the doorway](ink:warmth). The sentence',
          streaming: true,
          livingInk: true,
          messageId: 'stream-stability-test',
        }),
      ),
    );

    const firstField = container.querySelector('[data-ink-field]');
    expect(firstField).not.toBeNull();

    rerender(
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(RichBody, {
          source:
            '[Stop polishing the doorway](ink:warmth). The sentence you nearly deleted is alive.',
          streaming: true,
          livingInk: true,
          messageId: 'stream-stability-test',
        }),
      ),
    );

    expect(container.querySelector('[data-ink-field]')).toBe(firstField);
  });

  it('handles fading ink cleanly across Full, Calm, and Plain modes without React hook mismatches', () => {
    mockReducedMotion(false);
    const source = 'A quiet line with [delicate fading ink](ink:reflection?fade).';
    const { container, rerender } = render(
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(RichBody, {
          source,
          livingInk: true,
          freshFade: true,
          livingInkModeOverride: 'full',
          messageId: 'fade-mode-test',
        }),
      ),
    );

    const fadeEl = container.querySelector('[data-expression-fade]');
    expect(fadeEl).toHaveAttribute('data-ink-fade', 'fresh');

    rerender(
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(RichBody, {
          source,
          livingInk: true,
          freshFade: true,
          livingInkModeOverride: 'calm',
          messageId: 'fade-mode-test',
        }),
      ),
    );
    expect(container.querySelector('[data-expression-fade]')).toHaveAttribute(
      'data-ink-fade',
      'settled-calm',
    );

    rerender(
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(RichBody, {
          source,
          livingInk: true,
          freshFade: true,
          livingInkModeOverride: 'plain',
          messageId: 'fade-mode-test',
        }),
      ),
    );
    expect(container.textContent).toContain('delicate fading ink');
  });
});

describe('LivingInkShowcasePage — Pure Color Expression (`/living-ink`)', () => {
  beforeEach(() => {
    mockReducedMotion(true);
    useShellVersionStore.setState({ version: 'desktop' });
    useThemeStore.getState().setMode('dark');
    useThemeStore.getState().setLivingInkMode('full');
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders pure color showcase with zero composer popup cards and zero Live Mind drawer', () => {
    const { container } = render(
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(LivingInkShowcasePage),
      ),
    );

    expect(screen.getByTestId('alpine-painting-canvas')).toBeInTheDocument();
    expect(container.querySelector('.li-loupe-card')).toBeNull();
    expect(container.querySelector('.li-mind-slot')).toBeNull();

    const companion = screen.getByTestId('companion-header');
    expect(companion).toHaveAttribute('data-mark-mode', 'orb');

    for (const chapter of SHOWCASE_CHAPTERS) {
      expect(
        screen.getByRole('button', { name: new RegExp(chapter.threadTitle, 'i') }),
      ).toBeInTheDocument();
    }
  });

  it('respects Full / Calm / Plain and Paper / Obsidian locally without polluting store or breaking Classic shell', () => {
    useShellVersionStore.setState({ version: 'classic' });
    document.documentElement.classList.add('dark');
    document.documentElement.classList.remove('light');
    document.documentElement.setAttribute('data-living-ink-mode', 'full');
    document.documentElement.style.setProperty('--mn-floor', '0 0% 0%');

    const { container, unmount } = render(
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(LivingInkShowcasePage),
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Plain' }));
    expect(container.querySelector('.li-stage')).toHaveAttribute('data-ink-mode', 'plain');
    expect(document.documentElement.getAttribute('data-living-ink-mode')).toBe('plain');
    expect(useThemeStore.getState().livingInkMode).toBe('full');

    fireEvent.click(screen.getByRole('button', { name: 'Calm' }));
    expect(container.querySelector('.li-stage')).toHaveAttribute('data-ink-mode', 'calm');

    fireEvent.click(screen.getByRole('button', { name: /Switch to Daylight Paper/i }));
    expect(container.querySelector('.li-stage')).toHaveAttribute('data-surface', 'paper');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(document.documentElement.classList.contains('light')).toBe(true);

    const plainCh1 = plainExpressionText(SHOWCASE_CHAPTERS[0].assistantMessage.content);
    expect(plainCh1).toContain('Stop polishing the doorway.');
    expect(plainCh1).not.toContain('(ink:');

    unmount();
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.classList.contains('light')).toBe(false);
    expect(document.documentElement.getAttribute('data-living-ink-mode')).toBe('full');
  });

  it('cycles Chapter 3 autonomously through Daylight Paper, Calm, Plain, and Obsidian Full', () => {
    vi.useFakeTimers();
    const { container } = render(
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(LivingInkShowcasePage),
      ),
    );

    fireEvent.click(screen.getByRole('tab', { name: /03 Daylight & Control/i }));
    const stage = container.querySelector('.li-stage');
    expect(stage).toHaveAttribute('data-surface', 'paper');
    expect(stage).toHaveAttribute('data-ink-mode', 'full');

    act(() => {
      vi.advanceTimersByTime(3900);
    });
    expect(stage).toHaveAttribute('data-surface', 'paper');
    expect(stage).toHaveAttribute('data-ink-mode', 'calm');

    act(() => {
      vi.advanceTimersByTime(2700);
    });
    expect(stage).toHaveAttribute('data-surface', 'paper');
    expect(stage).toHaveAttribute('data-ink-mode', 'plain');

    act(() => {
      vi.advanceTimersByTime(2600);
    });
    expect(stage).toHaveAttribute('data-surface', 'dark');
    expect(stage).toHaveAttribute('data-ink-mode', 'full');
  });
});
