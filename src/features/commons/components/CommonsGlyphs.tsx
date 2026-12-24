import { Bookmark } from 'lucide-react';

export function BookmarkGlyph({ size = 18 }: { size?: number }) {
  return (
    <span className="ch-bookmark" aria-hidden="true">
      <Bookmark size={size} />
      <Bookmark size={size} fill="currentColor" />
    </span>
  );
}

/** Clean concentric resonance mark matching the Lucide vector stroke weight of adjacent actions. */
export function ResonateGlyph({ active = false, size = 14 }: { active?: boolean; size?: number }) {
  return (
    <span
      className="pc-resonate-icon"
      data-active={active ? 'true' : 'false'}
      aria-hidden="true"
      style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="8.8" />
        {active ? (
          <circle cx="12" cy="12" r="4.5" fill="currentColor" stroke="none" />
        ) : (
          <circle cx="12" cy="12" r="3.8" />
        )}
      </svg>
    </span>
  );
}
