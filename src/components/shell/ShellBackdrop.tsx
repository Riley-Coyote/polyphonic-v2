import { useThemeStore } from '@/stores/themeStore';

/**
 * Optional atmospheric backdrop mounted strictly behind the L-frame when
 * the user chooses "Backdrop Glass" in Appearance settings. The inner
 * workspace card stays solid opaque (cards are never glass, per SHELL_SPEC).
 */
export function ShellBackdrop() {
  const frame = useThemeStore((s) => s.frame);
  const backdrop = useThemeStore((s) => s.backdrop);

  if (frame !== 'glass') return null;

  return (
    <div
      aria-hidden="true"
      className="poly-shell-backdrop"
      data-backdrop={backdrop}
    >
      <div className="poly-shell-backdrop__scene" />
      <div className="poly-shell-backdrop__veil" />
    </div>
  );
}
