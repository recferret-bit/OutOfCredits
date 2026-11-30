/** Captures a stable focus target selector across full container redraws inside hub views. */
export function captureActiveFocusSelector(): string | null {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || active === document.body) return null;
  if (active.id) return `#${CSS.escape(active.id)}`;
  for (const attr of ['data-perk-id', 'data-level-id']) {
    const val = active.getAttribute(attr);
    if (val) return `[${attr}="${CSS.escape(val)}"]`;
  }
  return null;
}

/** Restores focus to the matching element after a container redraw. */
export function restoreActiveFocus(selector: string | null): void {
  if (!selector) return;
  document.querySelector<HTMLElement>(selector)?.focus();
}
