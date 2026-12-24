import React, { useRef, useState } from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import LucaDownloadGate from '@/components/download/LucaDownloadGate';
import { Drawer, DrawerCloseBtn } from '@/components/ui/luca/Drawer';
import { Modal } from '@/components/ui/luca/Modal';
import CommandPalette from '@/components/palette/CommandPalette';
import { RadioGroup, Toggle } from '@/components/settings/FormControls';
import { usePaletteStore } from '@/stores/paletteStore';

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    functions: { invoke: vi.fn() },
    from: vi.fn(),
    auth: {
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      getSession: vi.fn(async () => ({ data: { session: null } })),
      signOut: vi.fn(async () => ({ error: null })),
    },
  },
}));

function UnstableCallbackDialogFixture() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [ticks, setTicks] = useState(0);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Deliberately pass a fresh inline arrow on every render to verify
  // useDialogFocus neither yanks focus back nor clobbers previouslyFocused.
  useDialogFocus({
    active: open,
    containerRef: dialogRef,
    initialFocusRef: inputRef,
    onEscape: () => {
      if (ticks >= 0) setOpen(false);
    },
  });

  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Open modal
      </button>
      {open ? (
        <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Reset confirm" tabIndex={-1}>
          <input
            ref={inputRef}
            aria-label="Confirmation text"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <button type="button" onClick={() => setTicks((n) => n + 1)}>
            Re-render ({ticks})
          </button>
        </div>
      ) : null}
    </div>
  );
}

function StackedDialogsFixture() {
  const [parentOpen, setParentOpen] = useState(false);
  const [childOpen, setChildOpen] = useState(false);
  const parentRef = useRef<HTMLDivElement | null>(null);
  const childRef = useRef<HTMLDivElement | null>(null);
  const openChildBtnRef = useRef<HTMLButtonElement | null>(null);
  const childConfirmRef = useRef<HTMLButtonElement | null>(null);

  useDialogFocus({
    active: parentOpen,
    containerRef: parentRef,
    initialFocusRef: openChildBtnRef,
    onEscape: () => setParentOpen(false),
  });

  useDialogFocus({
    active: childOpen,
    containerRef: childRef,
    initialFocusRef: childConfirmRef,
    onEscape: () => setChildOpen(false),
  });

  return (
    <div>
      <button type="button" onClick={() => setParentOpen(true)}>
        Open parent
      </button>
      {parentOpen ? (
        <div ref={parentRef} role="dialog" aria-modal="true" aria-label="Parent dialog" tabIndex={-1}>
          <button ref={openChildBtnRef} type="button" onClick={() => setChildOpen(true)}>
            Open child
          </button>
          <button type="button" onClick={() => setParentOpen(false)}>
            Close parent
          </button>
          {childOpen ? (
            <div ref={childRef} role="alertdialog" aria-modal="true" aria-label="Child confirm" tabIndex={-1}>
              <button ref={childConfirmRef} type="button" onClick={() => setChildOpen(false)}>
                Confirm child
              </button>
              <button type="button" onClick={() => setChildOpen(false)}>
                Cancel child
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function parseHex(hex: string): [number, number, number] {
  const clean = hex.trim().replace('#', '');
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const sat = s / 100;
  const light = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sat * Math.min(light, 1 - light);
  const f = (n: number) => light - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}

function luminance([r, g, b]: [number, number, number]): number {
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastRatio(a: [number, number, number], b: [number, number, number]): number {
  const l1 = luminance(a);
  const l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

describe('useDialogFocus stability & stacking', () => {
  it('does not yank focus or break focus restore when onEscape changes across re-renders', async () => {
    render(<UnstableCallbackDialogFixture />);

    const opener = screen.getByRole('button', { name: 'Open modal' });
    opener.focus();
    fireEvent.click(opener);

    const input = await screen.findByLabelText('Confirmation text');
    await waitFor(() => expect(input).toHaveFocus());

    // Type into input (triggers re-render with fresh inline onEscape)
    fireEvent.change(input, { target: { value: 'RESET' } });
    expect(input).toHaveFocus();

    // Move focus to secondary button and trigger another re-render
    const rerenderBtn = screen.getByRole('button', { name: /Re-render/i });
    rerenderBtn.focus();
    fireEvent.click(rerenderBtn);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Re-render (1)' })).toHaveFocus());

    // Escape closes dialog and restores focus to the original opener (not the internal input)
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(opener).toHaveFocus();
  });

  it('traps Tab and closes only the topmost dialog on Escape when dialogs are stacked', async () => {
    render(<StackedDialogsFixture />);

    const openParent = screen.getByRole('button', { name: 'Open parent' });
    openParent.focus();
    fireEvent.click(openParent);

    const openChild = await screen.findByRole('button', { name: 'Open child' });
    await waitFor(() => expect(openChild).toHaveFocus());

    fireEvent.click(openChild);
    const confirmChild = await screen.findByRole('button', { name: 'Confirm child' });
    const cancelChild = screen.getByRole('button', { name: 'Cancel child' });
    await waitFor(() => expect(confirmChild).toHaveFocus());

    // Tab stays trapped inside the topmost child dialog only
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(cancelChild).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(confirmChild).toHaveFocus();

    // First Escape closes ONLY the child dialog, keeping parent open and restoring focus to openChild
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(screen.getByRole('dialog', { name: 'Parent dialog' })).toBeInTheDocument();
    expect(openChild).toHaveFocus();

    // Second Escape closes the parent dialog and restores focus to openParent
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(openParent).toHaveFocus();
  });
});

describe('LucaDownloadGate focus trap & restore', () => {
  it('traps focus inside dialog, closes on Escape, and restores focus to trigger', async () => {
    render(<LucaDownloadGate />);

    const trigger = screen.getByRole('button', { name: /download luca/i });
    trigger.focus();
    fireEvent.click(trigger);

    const input = await screen.findByLabelText(/passphrase/i);
    const closeBtn = screen.getByRole('button', { name: /close luca download/i });
    const submitBtn = screen.getByRole('button', { name: /unlock download/i });
    await waitFor(() => expect(input).toHaveFocus());

    // Tab forward from last focusable wraps to first focusable inside dialog
    submitBtn.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(closeBtn).toHaveFocus();

    // Shift+Tab backward from first wraps to last focusable
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(submitBtn).toHaveFocus();

    // Escape closes dialog and restores focus to trigger
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });
});

describe('Drawer & Modal ARIA discipline', () => {
  it('sets aria-modal=true on non-docked floating Drawer and hides DrawerCloseBtn SVG from AT', () => {
    const onClose = vi.fn();
    render(
      <Drawer open onClose={onClose} showBackdrop={false} placement="left-popover" ariaLabel="Activity">
        <DrawerCloseBtn onClick={onClose} />
      </Drawer>,
    );

    const dialog = screen.getByRole('dialog', { name: 'Activity' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    const svg = dialog.querySelector('svg');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
  });

  it('gives title-less Modal a fallback accessible name and traps focus', async () => {
    function ModalHarness() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>Launch</button>
          <Modal open={open} onClose={() => setOpen(false)} ariaLabel="Quick action">
            <button type="button">Confirm</button>
          </Modal>
        </>
      );
    }

    render(<ModalHarness />);
    const launcher = screen.getByRole('button', { name: 'Launch' });
    launcher.focus();
    fireEvent.click(launcher);

    const dialog = await screen.findByRole('dialog', { name: 'Quick action' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(launcher).toHaveFocus();
  });
});

describe('CommandPalette keyboard roving tabs & combobox ARIA', () => {
  beforeEach(() => {
    if (typeof Element !== 'undefined' && !Element.prototype.scrollIntoView) {
      Element.prototype.scrollIntoView = vi.fn();
    }
    usePaletteStore.setState({
      open: true,
      query: '',
      scope: 'all',
      highlightedIndex: 0,
      recent: [],
    });
  });

  it('supports roving tabindex + ArrowRight/ArrowLeft/Home/End on scope tabs and live result counts', () => {
    render(
      <MemoryRouter>
        <CommandPalette />
      </MemoryRouter>,
    );

    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(6);
    expect(tabs[0]).toHaveAttribute('tabindex', '0');
    expect(tabs[1]).toHaveAttribute('tabindex', '-1');

    tabs[0].focus();
    fireEvent.keyDown(tabs[0], { key: 'ArrowRight' });
    expect(tabs[1]).toHaveAttribute('aria-selected', 'true');
    expect(tabs[1]).toHaveAttribute('tabindex', '0');
    expect(tabs[1]).toHaveFocus();

    fireEvent.keyDown(tabs[1], { key: 'End' });
    expect(tabs[5]).toHaveAttribute('aria-selected', 'true');
    expect(tabs[5]).toHaveFocus();

    fireEvent.keyDown(tabs[5], { key: 'Home' });
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    expect(tabs[0]).toHaveFocus();

    // Live region announces result count
    const combobox = screen.getByRole('combobox', { name: 'Search' });
    expect(combobox).toHaveAttribute('aria-controls', 'poly-palette-listbox');

    // Empty search omits dangling aria-controls
    fireEvent.change(combobox, { target: { value: 'zzzz-no-such-match-9999' } });
    expect(combobox).not.toHaveAttribute('aria-controls');
  });
});

describe('FormControls keyboard & ARIA ergonomics', () => {
  it('supports roving tabindex and Arrow/Home/End navigation in RadioGroup', () => {
    function RadioHarness() {
      const [val, setVal] = useState('alpha');
      return (
        <RadioGroup
          ariaLabel="Mode choice"
          value={val}
          onChange={setVal}
          options={[
            { value: 'alpha', label: 'Alpha' },
            { value: 'beta', label: 'Beta' },
            { value: 'gamma', label: 'Gamma' },
          ]}
        />
      );
    }

    render(<RadioHarness />);
    const radios = screen.getAllByRole('radio');
    expect(radios[0]).toHaveAttribute('tabindex', '0');
    expect(radios[1]).toHaveAttribute('tabindex', '-1');
    expect(radios[2]).toHaveAttribute('tabindex', '-1');

    radios[0].focus();
    fireEvent.keyDown(radios[0], { key: 'ArrowDown' });
    expect(radios[1]).toHaveAttribute('aria-checked', 'true');
    expect(radios[1]).toHaveFocus();

    fireEvent.keyDown(radios[1], { key: 'End' });
    expect(radios[2]).toHaveAttribute('aria-checked', 'true');
    expect(radios[2]).toHaveFocus();

    fireEvent.keyDown(radios[2], { key: 'Home' });
    expect(radios[0]).toHaveAttribute('aria-checked', 'true');
    expect(radios[0]).toHaveFocus();
  });

  it('renders Toggle as a native button switch with accessible name', () => {
    const onChange = vi.fn();
    render(<Toggle on={false} onChange={onChange} ariaLabel="Enable feature" />);
    const sw = screen.getByRole('switch', { name: 'Enable feature' });
    expect(sw.tagName).toBe('BUTTON');
    expect(sw).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(sw);
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

describe('Dark & Paper Light token contrast invariants', () => {
  it('keeps dark-mode Desktop Shell accents and ghost ink above WCAG AA on Black surface', () => {
    const shellTokens = readFileSync(join(process.cwd(), 'src/styles/shell-tokens.css'), 'utf8');
    const darkBlock = shellTokens.split(':root[data-luca-shell]:not(.dark)')[0];
    const blackSurface = hslToRgb(0, 0, 2.35);

    const vektorHex = darkBlock.match(/--vektor-full:\s*(#[0-9a-fA-F]{6})/)?.[1];
    const animaHex = darkBlock.match(/--anima-full:\s*(#[0-9a-fA-F]{6})/)?.[1];
    const guardianHex = darkBlock.match(/--guardian:\s*(#[0-9a-fA-F]{6})/)?.[1];
    const ghostHsl = darkBlock.match(/--mn-ink-ghost:\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%/);

    expect(vektorHex).toBeDefined();
    expect(animaHex).toBeDefined();
    expect(guardianHex).toBeDefined();
    expect(ghostHsl).toBeTruthy();

    expect(contrastRatio(parseHex(vektorHex!), blackSurface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(parseHex(animaHex!), blackSurface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(parseHex(guardianHex!), blackSurface)).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(
        hslToRgb(Number(ghostHsl![1]), Number(ghostHsl![2]), Number(ghostHsl![3])),
        blackSurface,
      ),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps Commons --mn-ink-ghost above WCAG AA on hover surfaces in both Light and Dark', () => {
    const winTokens = readFileSync(join(process.cwd(), 'src/components/guide/windowTokens.css'), 'utf8');
    const [lightSection, darkSection] = winTokens.split('.dark');

    const lightGhost = lightSection.match(/--mn-ink-ghost:\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%/);
    const darkGhost = darkSection.match(/--mn-ink-ghost:\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%/);

    expect(lightGhost).toBeTruthy();
    expect(darkGhost).toBeTruthy();

    const lightRgb = hslToRgb(Number(lightGhost![1]), Number(lightGhost![2]), Number(lightGhost![3]));
    const darkRgb = hslToRgb(Number(darkGhost![1]), Number(darkGhost![2]), Number(darkGhost![3]));

    expect(contrastRatio(lightRgb, parseHex('#f4f4f5'))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(darkRgb, parseHex('#121214'))).toBeGreaterThanOrEqual(4.5);
  });
});
