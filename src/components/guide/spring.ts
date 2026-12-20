// The Commons' one motion family, for code that moves things itself (windowTokens.css holds the CSS
// half). Movement rides a critically damped spring that settles by 350ms; colour and opacity take the
// short fade. A gesture hands its release speed to the same spring, so a flick and a tap feel alike.

export const springTime = 350;
export const fadeTime = 120;
/** Natural frequency of the spring, rad/s: half way at 79ms, settled by 350ms. */
const omega = 21;

export function reducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** The spring as a CSS easing, read from the tokens so the two halves cannot drift apart. */
export function springEasing() {
  const value = getComputedStyle(document.documentElement).getPropertyValue('--ch-spring').trim();
  return value || 'ease-out';
}

export const springTiming = (): KeyframeAnimationOptions => ({
  duration: springTime,
  easing: springEasing(),
  fill: 'both',
});
export const fadeTiming = (delay = 0): KeyframeAnimationOptions => ({
  duration: fadeTime,
  delay,
  easing: 'ease-out',
  fill: 'both',
});

/**
 * Carry a value from `from` to `to`, starting at `velocity` (units per second), on the critically
 * damped spring. Calls `paint` every frame and `done` once it is within `precision` of rest.
 * Returns a cancel.
 */
export function spring(
  from: number,
  to: number,
  velocity: number,
  paint: (value: number) => void,
  done?: () => void,
  precision = 0.5,
) {
  const a = from - to;
  const b = velocity + omega * a;
  const start = performance.now();
  let frame = requestAnimationFrame(function step(now) {
    const t = Math.max(0, now - start) / 1000;
    const decay = Math.exp(-omega * t);
    const offset = (a + b * t) * decay;
    const speed = (b - omega * (a + b * t)) * decay;
    if (Math.abs(offset) < precision && Math.abs(speed) < precision * 40) {
      paint(to);
      done?.();
      return;
    }
    paint(to + offset);
    frame = requestAnimationFrame(step);
  });
  return () => cancelAnimationFrame(frame);
}
