// The drawing is the door into its viewer. Opening, the picture itself lifts out of its card and
// settles into its place in the viewer; closing, it settles back. One copy of it is ever on screen:
// the card's picture is hidden while it travels, and the viewer's own frame stays hidden until the
// travelling picture lands on it, then the two change places in one frame.
import { fadeTiming, springTiming } from '@/components/guide/spring';

/** The painted part of an image or video box, after object-fit. */
function painted(el: HTMLElement, aspect: number) {
  const box = el.getBoundingClientRect();
  const fit = getComputedStyle(el).objectFit;
  if (!aspect || !box.width || !box.height || (fit !== 'contain' && fit !== 'scale-down')) return box;
  if (box.width / box.height > aspect) {
    const width = box.height * aspect;
    return new DOMRect(box.x + (box.width - width) / 2, box.y, width, box.height);
  }
  const height = box.width / aspect;
  return new DOMRect(box.x, box.y + (box.height - height) / 2, box.width, height);
}

/** The card's picture, if it shows the whole work (never a crop) and is on screen. */
export function doorPicture(trigger?: HTMLElement | null) {
  const img = trigger?.querySelector('img');
  if (!img || !img.complete || !img.naturalWidth || !img.isConnected) return;
  const aspect = img.naturalWidth / img.naturalHeight;
  const fit = getComputedStyle(img).objectFit;
  const box = img.getBoundingClientRect();
  if (!box.width || !box.height || box.bottom < 0 || box.top > innerHeight) return;
  if (fit !== 'contain' && fit !== 'scale-down' && Math.abs(box.width / box.height / aspect - 1) > 0.02) return;
  return img;
}

function flyerFor(img: HTMLImageElement, at: DOMRect) {
  const flyer = document.createElement('img');
  flyer.src = img.currentSrc || img.src;
  flyer.alt = '';
  flyer.setAttribute('aria-hidden', 'true');
  flyer.className = 'ch-art-flyer';
  Object.assign(flyer.style, {
    left: at.x + 'px',
    top: at.y + 'px',
    width: at.width + 'px',
    height: at.height + 'px',
  });
  document.body.append(flyer);
  return flyer;
}

function transformBetween(from: DOMRect, to: DOMRect) {
  return `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.width / to.width}, ${from.height / to.height})`;
}

/** The viewer's frame once it has a size: a video has none until its metadata arrives. */
async function laidOut(media: () => HTMLElement | null, patience = 300) {
  const start = performance.now();
  for (;;) {
    const el = media();
    const box = el?.getBoundingClientRect();
    if (el && box && box.width > 2 && box.height > 2) return el;
    if (performance.now() - start > patience) return;
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
}

const settled = (animations: Animation[]) => Promise.allSettled(animations.map((a) => a.finished));

export type Door = {
  /** Lift the picture into the viewer. Resolves once it has landed and the chrome has come in. */
  open(ready: () => Promise<unknown>): Promise<boolean>;
  /** Settle the picture back into its card, or fade the viewer when it can't. */
  close(): Promise<void>;
  /** Give the card its picture back while the viewer shows another work, or take it again. */
  hold(viewing: boolean): void;
  cancel(): void;
};

/**
 * `overlay` is the viewer's backdrop, holding the dialog. `media` finds the viewer's frame image or
 * video. With reduced motion nothing travels: the viewer fades in and out.
 */
export function createDoor(
  overlay: HTMLElement,
  media: () => HTMLElement | null,
  trigger: HTMLElement | null | undefined,
  still: boolean,
): Door {
  const card = doorPicture(trigger);
  let held = false;
  let flyer: HTMLImageElement | undefined;
  let running: Animation[] = [];
  let cancelled = false;
  const aspect = card ? card.naturalWidth / card.naturalHeight : 0;
  const hideCard = () => {
    held = true;
    card?.style.setProperty('visibility', 'hidden');
  };
  const showCard = () => {
    held = false;
    card?.style.removeProperty('visibility');
  };
  const drop = () => {
    flyer?.remove();
    flyer = undefined;
  };
  const track = (animation: Animation) => {
    running.push(animation);
    return animation;
  };

  return {
    async open(ready) {
      // Set first: it also stills the viewer's own entrance, so the frame is measured where it rests.
      if (still) {
        // Nothing travels: the viewer fades in, and the card gives up its picture as it does.
        hideCard();
        await track(overlay.animate([{ opacity: 0 }, { opacity: 1 }], fadeTiming())).finished.catch(() => {});
        return false;
      }
      overlay.dataset.door = 'flying';
      const target = card && (await laidOut(media));
      if (cancelled) return false;
      if (!card || !target) {
        delete overlay.dataset.door;
        hideCard();
        return false;
      }
      const from = card.getBoundingClientRect();
      const to = painted(target, aspect);
      flyer = flyerFor(card, to);
      hideCard();
      const flight = track(flyer.animate([{ transform: transformBetween(from, to) }, { transform: 'none' }], springTiming()));
      await flight.finished.catch(() => {});
      if (cancelled) return false;
      // Landed: the viewer's chrome fades in around the picture.
      overlay.dataset.door = 'landed';
      await Promise.all([settled(overlay.getAnimations({ subtree: true })), ready()]);
      if (cancelled) return false;
      // Open: the frame shows, in the same frame as the travelling picture goes.
      overlay.dataset.door = 'open';
      drop();
      return true;
    },
    async close() {
      for (const animation of running) animation.cancel();
      running = [];
      drop();
      const target = media();
      const back = !still && held && card?.isConnected && target ? card : undefined;
      // Without travel the whole viewer, picture and all, fades out over the page.
      if (back) overlay.dataset.door = 'closing';
      else overlay.style.setProperty('pointer-events', 'none');
      const fade = track(overlay.animate([{ opacity: 1 }, { opacity: 0 }], fadeTiming()));
      if (!back || !target) {
        await fade.finished.catch(() => {});
        showCard();
        return;
      }
      const from = painted(target, aspect);
      const to = back.getBoundingClientRect();
      flyer = flyerFor(back, from);
      const flight = track(flyer.animate([{ transform: 'none' }, { transform: transformBetween(to, from) }], springTiming()));
      await Promise.allSettled([flight.finished, fade.finished]);
      showCard();
      drop();
    },
    hold(viewing) {
      if (viewing) hideCard();
      else showCard();
    },
    cancel() {
      cancelled = true;
      for (const animation of running) animation.cancel();
      running = [];
      drop();
      showCard();
    },
  };
}
