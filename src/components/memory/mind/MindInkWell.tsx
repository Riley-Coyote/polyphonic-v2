/**
 * WP-87b OKLCH Ink Well & 168px Colour Wheel Popover.
 *
 * A 14px circular swatch inside a 28px accessible hit target at the top-right
 * of the Mind head line. Opens a borderless frosted 168px OKLCH disc painted
 * from the cached per-theme + DPR bitmap (`paintDisc` / `discImage` in
 * `@/lib/mnemos/mindWheel`: <30ms first open, <2ms reopen).
 *
 * Interaction contract (all WP-87b review rulings):
 * - 10px centre magnet snaps smoothly onto neutral "Ink" (`a = 0`).
 * - Pointer drag uses `setPointerCapture`; `pointercancel` or mid-drag `Escape`
 *   reverts cleanly to the persisted choice without landing a write.
 * - Single Tab stop `role="slider"` supports `ArrowLeft/Right` (±5°),
 *   `ArrowUp/Down` (±5%), `Shift` (×3), `Home` (Ink), and `Escape`.
 * - `Default` button resets to `null` (default ink) AND returns focus to the disc.
 * - Persisted globally in `localStorage['luca-mind-ink']` via caller `onChoose`.
 */
import * as React from 'react';
import * as PopoverPrimitive from '@radix-ui/react-popover';

import { rgbCss, swatchOf, type MindInk } from '@/lib/mnemos/mindInk';
import {
  DISC_PX,
  MAGNET_PX,
  defaultInk,
  inkAt,
  paintDisc,
  pointOf,
  stepped,
  wordsOf,
} from '@/lib/mnemos/mindWheel';

const RADIUS = DISC_PX / 2;
const KEYS_HINT =
  'Left and right change the colour, up and down change how much. Hold Shift for larger steps. Home for ink.';

export interface MindInkWellProps {
  /** Persisted device choice; `null` is Default (baked blue at night, Ink by day). */
  ink: MindInk | null;
  /** Whether the active card surface is light (daylight ink print). */
  day: boolean;
  /** Live update while dragging or stepping; the living WebGL scene follows smoothly. */
  onSteer: (ink: MindInk | null) => void;
  /** Committed choice on pointer release, key step, or Default reset. */
  onChoose: (ink: MindInk | null) => void;
  /** Optional portal target (defaults to nearest `.poly-mind-stage` ancestor). */
  portalContainer?: HTMLElement | null;
}

export function MindInkWell({
  ink,
  day,
  onSteer,
  onChoose,
  portalContainer,
}: MindInkWellProps): JSX.Element {
  const [open, setOpen] = React.useState(false);
  const [knob, setKnob] = React.useState<MindInk | null>(ink);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const holding = React.useRef(false);

  React.useEffect(() => {
    if (!open && !holding.current) setKnob(ink);
  }, [ink, open]);

  const swatch = React.useMemo(() => rgbCss(swatchOf(knob, day)), [knob, day]);

  const revert = React.useCallback(() => {
    holding.current = false;
    setKnob(ink);
    onSteer(ink);
  }, [ink, onSteer]);

  return (
    <PopoverPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        if (!next && holding.current) revert();
        setOpen(next);
      }}
    >
      <PopoverPrimitive.Trigger asChild>
        <button
          ref={triggerRef}
          type="button"
          className="poly-mind-ink-well"
          aria-label="The mind's colour"
          title="The mind's colour"
          data-testid="mnemos-mind-ink-well"
        >
          <span
            aria-hidden="true"
            className="poly-mind-ink-well-disc"
            style={{ background: swatch }}
          />
        </button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal container={portalContainer ?? undefined}>
        <PopoverPrimitive.Content
          align="end"
          side="bottom"
          sideOffset={8}
          collisionPadding={12}
          className="poly-mind-ink-popover"
          data-day={day ? '' : undefined}
          data-testid="mnemos-mind-ink-wheel"
          onEscapeKeyDown={(e) => {
            if (!holding.current) return;
            // First Escape during an active drag cancels the drag without closing.
            e.preventDefault();
            revert();
          }}
        >
          <Wheel
            committed={ink}
            day={day}
            holding={holding}
            knob={knob}
            onCancel={revert}
            onChoose={(next) => {
              setKnob(next);
              onChoose(next);
            }}
            onSteer={(next) => {
              setKnob(next);
              onSteer(next);
            }}
            swatch={swatch}
          />
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

interface WheelProps {
  committed: MindInk | null;
  day: boolean;
  holding: React.MutableRefObject<boolean>;
  knob: MindInk | null;
  onCancel: () => void;
  onChoose: (ink: MindInk | null) => void;
  onSteer: (ink: MindInk | null) => void;
  swatch: string;
}

function Wheel({
  committed,
  day,
  holding,
  knob,
  onCancel,
  onChoose,
  onSteer,
  swatch,
}: WheelProps): JSX.Element {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const discRef = React.useRef<HTMLDivElement>(null);
  const activePointer = React.useRef<number | null>(null);
  const hintId = React.useId();

  // Exact pointer position while held (snapped to (0, 0) inside MAGNET_PX).
  const [held, setHeld] = React.useState<{ x: number; y: number } | null>(null);
  const last = React.useRef<MindInk | null>(knob);
  if (!holding.current) last.current = knob;

  const at = knob ?? defaultInk(day);

  React.useLayoutEffect(() => {
    const el = canvasRef.current;
    if (el) paintDisc(el, day, DISC_PX);
  }, [day]);

  const releaseCapture = (el: HTMLDivElement | null) => {
    const id = activePointer.current;
    activePointer.current = null;
    if (id === null || !el) return;
    try {
      if (el.hasPointerCapture?.(id)) el.releasePointerCapture(id);
    } catch {
      // Synthetic or already-released pointer.
    }
  };

  const aim = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const dx = e.clientX - (box.left + box.width / 2);
    const dy = e.clientY - (box.top + box.height / 2);
    const next = inkAt(dx, dy, RADIUS, last.current ?? defaultInk(day));
    const d = Math.hypot(dx, dy);
    const k = d <= MAGNET_PX ? 0 : d > RADIUS ? RADIUS / d : 1;
    holding.current = true;
    setHeld({ x: dx * k, y: dy * k });
    last.current = next;
    onSteer(next);
  };

  const commitDrag = () => {
    if (!holding.current) return;
    holding.current = false;
    setHeld(null);
    releaseCapture(discRef.current);
    onChoose(last.current);
  };

  const cancelDrag = React.useCallback(() => {
    if (!holding.current) return;
    holding.current = false;
    setHeld(null);
    last.current = committed;
    releaseCapture(discRef.current);
    onCancel();
  }, [committed, holding, onCancel]);

  const activeHeld = holding.current ? held : null;
  const point = activeHeld ?? pointOf(at, RADIUS);
  const words = wordsOf(knob);

  return (
    <div className="poly-mind-ink-wheel">
      <div
        ref={discRef}
        role="slider"
        tabIndex={0}
        aria-label="The mind's colour"
        aria-describedby={hintId}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(at.a * 100)}
        aria-valuetext={words}
        className="poly-mind-ink-disc"
        data-held={activeHeld ? '' : undefined}
        data-testid="mnemos-mind-ink-disc"
        onKeyDown={(e) => {
          if (e.key === 'Escape' && holding.current) {
            e.preventDefault();
            e.stopPropagation();
            cancelDrag();
            return;
          }
          const next = stepped(at, e.key, e.shiftKey);
          if (!next) return;
          e.preventDefault();
          onSteer(next);
          onChoose(next);
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          activePointer.current = e.pointerId;
          try {
            e.currentTarget.setPointerCapture?.(e.pointerId);
          } catch {
            // Ignore in test environments without pointer capture.
          }
          e.currentTarget.focus();
          aim(e);
        }}
        onPointerMove={(e) => {
          if (holding.current) aim(e);
        }}
        onPointerUp={commitDrag}
        onPointerCancel={cancelDrag}
        onLostPointerCapture={commitDrag}
      >
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="poly-mind-ink-disc-paint"
          width={DISC_PX}
          height={DISC_PX}
        />
        <span
          aria-hidden="true"
          className="poly-mind-ink-knob"
          style={{
            background: swatch,
            transform: `translate(${point.x}px, ${point.y}px)`,
          }}
        />
      </div>
      <span className="sr-only" id={hintId}>
        {KEYS_HINT}
      </span>
      <p className="poly-mind-ink-caption">
        <span aria-hidden="true" data-testid="mnemos-mind-ink-words">
          {words}
        </span>
        {knob ? (
          <button
            type="button"
            className="poly-mind-link"
            data-testid="mnemos-mind-ink-default"
            onClick={() => {
              // Button unmounts on reset: return focus to the disc first.
              discRef.current?.focus();
              onSteer(null);
              onChoose(null);
            }}
          >
            Default
          </button>
        ) : null}
      </p>
    </div>
  );
}

export default MindInkWell;
