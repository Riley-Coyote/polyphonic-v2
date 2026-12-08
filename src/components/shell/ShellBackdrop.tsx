import { useEffect, useState } from 'react';
import { useThemeStore } from '@/stores/themeStore';

/**
 * Optional atmospheric backdrop mounted strictly behind the L-frame when
 * the user chooses "Backdrop Glass" in Appearance settings. The inner
 * workspace card stays solid opaque (cards are never glass, per SHELL_SPEC).
 * Unmounts completely under `prefers-reduced-transparency: reduce`.
 */
export function ShellBackdrop() {
  const frame = useThemeStore((s) => s.frame);
  const backdrop = useThemeStore((s) => s.backdrop);
  const [reducedTransparency, setReducedTransparency] = useState(() =>
    typeof window !== 'undefined'
    && Boolean(window.matchMedia?.('(prefers-reduced-transparency: reduce)').matches),
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-reduced-transparency: reduce)');
    const onChange = () => setReducedTransparency(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  if (frame !== 'glass' || reducedTransparency) return null;

  return (
    <div
      aria-hidden="true"
      className="poly-shell-backdrop gw"
      data-backdrop={backdrop}
    >
      <div className="poly-shell-backdrop__scene" />
      <div className="poly-shell-backdrop__veil" />
      <div className="poly-shell-backdrop__grain" />
      <div className="poly-shell-backdrop__rim" />
    </div>
  );
}
