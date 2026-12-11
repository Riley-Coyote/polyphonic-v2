import * as React from "react";

const MOBILE_BREAKPOINT = 768;

function readIsMobile(): boolean {
  if (typeof window === "undefined") return false;
  return window.innerWidth < MOBILE_BREAKPOINT;
}

export function useIsMobile() {
  // Initialize synchronously so the first render matches the actual viewport.
  // Returning `false` on first paint and flipping to `true` after an effect
  // causes mobile-only/desktop-only subtrees (e.g. the desktop `<select>` for
  // thinking effort) to mount-then-unmount in the same commit, which trips
  // a NotFoundError on `removeChild` for native `<select>` on mobile webkit.
  const [isMobile, setIsMobile] = React.useState<boolean>(readIsMobile);

  React.useEffect(() => {
    const onChange = () => {
      setIsMobile(window.innerWidth < MOBILE_BREAKPOINT);
    };
    // Re-sync once in case the viewport changed between module eval and mount.
    onChange();
    if (typeof window.matchMedia !== "function") {
      window.addEventListener("resize", onChange);
      return () => window.removeEventListener("resize", onChange);
    }
    const mql = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`);
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);

  return isMobile;
}
