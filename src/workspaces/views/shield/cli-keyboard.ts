// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Command Line above the On-Screen Keyboard (#97, MF-22): it floats over the canvas while typing instead of taking height
// from it, so the drawing stays where it is.
import { getCoveredHeightBelow, onVisualViewportChange } from '../../../ui/layout/viewport';

export interface CliKeyboardController {
  bind(): void;
  unmount(): void;
}

/** `getSlot` returns the slot of the command line at the lower edge of the canvas area; it is rebuilt with the view. */
export function createCliKeyboard(getSlot: () => HTMLElement | null): CliKeyboardController {
  let liftPx = 0;
  let abort: AbortController | null = null;

  const refresh = (): void => {
    const slot = getSlot();
    if (!slot) return;
    slot.style.transform = '';
    liftPx = 0;
    if (slot.contains(document.activeElement)) {
      const box = slot.getBoundingClientRect();
      const top = slot.parentElement?.getBoundingClientRect().top ?? 0;
      liftPx = Math.min(getCoveredHeightBelow(box.bottom), Math.max(0, box.top - top));
    }
    if (liftPx > 0) slot.style.transform = `translateY(${-liftPx}px)`;
    slot.classList.toggle('is-lifted', liftPx > 0);
  };

  const unmount = (): void => {
    abort?.abort();
    abort = null;
    liftPx = 0;
  };

  return {
    bind() {
      unmount();
      abort = new AbortController();
      const { signal } = abort;
      const inSlot = (e: Event): boolean => !!getSlot()?.contains(e.target as Node | null);
      // Not on `focusout`: the line would drop away under the finger. The keyboard reports its closing by itself.
      document.addEventListener('focusin', (e) => { if (inSlot(e)) refresh(); }, { signal });
      // Suggestions and switches keep the focus in the field, so the keyboard stays open for the next word.
      document.addEventListener('mousedown', (e) => {
        if (liftPx > 0 && inSlot(e) && (e.target as Element).closest('button')) e.preventDefault();
      }, { signal });
      signal.addEventListener('abort', onVisualViewportChange(refresh), { once: true });
    },
    unmount
  };
}
