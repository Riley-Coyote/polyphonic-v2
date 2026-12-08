import * as React from "react";

import { cn } from "@/lib/utils";
import "@/styles/thinking-cells.css";

/**
 * Thinking, in the house's little language: three cells breathing on their
 * own rhythms, so they never tick together — in place of three bouncing dots.
 *
 * The cells are drawn as one liquid through an SVG metaball filter. When two
 * neighbours swell at the same moment they join at a neck, and they part as
 * one draws back, so joins come and go as events rather than states.
 * Decorative: the word beside them carries the meaning. Under reduced motion
 * (or `resting={true}`) they rest apart at `scale(0.8)`.
 */
export function ThinkingCells({
  className,
  resting = false,
}: {
  className?: string;
  /** Waiting on something that isn't arriving: the cells hold their rest
   *  form (middle size, apart), the same one reduced motion shows. */
  resting?: boolean;
}) {
  // A filter is found by id, so every instance needs its own, and React's ids
  // carry characters a `url(#…)` reference should not have to escape.
  const filterId = `luca-thinking-${React.useId().replace(/[^\w-]/g, "")}`;
  return (
    <svg
      aria-hidden="true"
      className={cn("luca-thinking-cells", className)}
      data-resting={resting ? "true" : undefined}
      data-testid="thinking-cells"
      focusable="false"
      viewBox="0 0 16 8"
    >
      <filter
        colorInterpolationFilters="sRGB"
        height="260%"
        id={filterId}
        width="140%"
        x="-20%"
        y="-80%"
      >
        {/* The liquid: blur the cells into one another, then cut the blur back
            to a hard edge. Two edges closer than about a pixel bridge, as two
            drops do; farther apart, each keeps its own round. */}
        <feGaussianBlur stdDeviation="0.8" />
        <feColorMatrix values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 18 -8" />
      </filter>
      <g fill="currentColor" filter={`url(#${filterId})`}>
        <circle cx="3" cy="4" r="2.2" />
        <circle cx="8" cy="4" r="2.2" />
        <circle cx="13" cy="4" r="2.2" />
      </g>
    </svg>
  );
}

export default ThinkingCells;
