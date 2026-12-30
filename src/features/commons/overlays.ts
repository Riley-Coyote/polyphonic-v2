// The chat shell keeps its drawers mounted even when they're offscreen.
// Only a visible overlay should take precedence over the page's shortcuts.
export function hasOpenOverlay() {
  return Boolean(
    document.querySelector(
      ':is(dialog[open], [role="dialog"], [role="menu"]):not([aria-hidden="true"], [hidden], [data-state="closed"])',
    ),
  );
}

// A portalled menu disappears as soon as its action opens a sheet or page.
// Keep the control that launched it as the way back.
export function actionOrigin() {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return null;
  const trigger = active.closest('[role="menu"]')?.getAttribute('aria-labelledby');
  return (trigger && document.getElementById(trigger)) || active;
}

// An article can move while the catalog fills in behind an overlay. Restore
// the reading position with the control, without disturbing a new view.
export function captureOpener(element = actionOrigin()) {
  if (!element || element === document.body) return null;
  const main = element.closest<HTMLElement>('.ch-main');
  const top = element.getBoundingClientRect().top;
  return {
    element,
    restore() {
      const active = document.activeElement;
      const canRestore =
        !active ||
        active === document.body ||
        Boolean(active instanceof HTMLElement && active.closest('[data-state="closed"]'));
      if (!element.isConnected || !canRestore) return;
      if (main && element.closest('[data-entry], [data-return-point]')) {
        const box = main.getBoundingClientRect();
        const y =
          top >= box.bottom || top + element.offsetHeight <= box.top
            ? box.top + (box.height - element.offsetHeight) / 2
            : top;
        main.scrollTop += element.getBoundingClientRect().top - y;
      }
      element.focus({ preventScroll: true });
    },
  };
}
