// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Click-to-Place Keyboard Focus (#72): a keyboard placement moves focus to the hint bar (role="status",
// aria-live), so `Enter` places instead of re-activating the catalog item or palette button that started it;
// cancelling or ending the mode hands focus back to that item (re-rendered items are found again by id).

export interface PlacementFocusSource {
  /** Selector and attribute of the source items (catalog item, palette part), as the placement target declares. */
  selector: string;
  attr: string;
  id: string;
}

/** Restores the focus taken by `focusPlacementHint()`. */
export type RestorePlacementFocus = () => void;

function isFocusable(el: Element | null): el is HTMLElement {
  return el instanceof HTMLElement && el.isConnected && !el.closest('.hidden');
}

/** Moves focus to the hint bar; returns how to hand it back to the element (or source item) that had it. */
export function focusPlacementHint(source: PlacementFocusSource): RestorePlacementFocus {
  const before = document.activeElement instanceof HTMLElement && document.activeElement !== document.body
    ? document.activeElement
    : null;
  const bar = document.getElementById('placementHint');
  if (bar) {
    if (!bar.hasAttribute('tabindex')) bar.setAttribute('tabindex', '-1');
    bar.focus({ preventScroll: true });
  }
  return () => {
    // Only hand focus back while it is still on the hint bar (or lost): never steal it from where the user went.
    const now = document.activeElement;
    if (now && now !== document.body && now !== bar && !bar?.contains(now)) return;
    const again = Array.from(document.querySelectorAll<HTMLElement>(source.selector))
      .find((el) => el.getAttribute(source.attr) === source.id) || null;
    const target = isFocusable(before) ? before : isFocusable(again) ? again : null;
    if (target) target.focus({ preventScroll: true });
    else bar?.blur();
  };
}

/** Focuses `el` (made focusable with `tabindex="-1"` if needed) without scrolling. */
export function focusElement(el: HTMLElement): void {
  if (!el.hasAttribute('tabindex') && el.tabIndex < 0) el.setAttribute('tabindex', '-1');
  el.focus({ preventScroll: true });
}
