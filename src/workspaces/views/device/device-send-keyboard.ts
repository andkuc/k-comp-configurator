// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Send Bar above the On-Screen Keyboard (#94, MF-22): the keyboard covers the page without resizing it, so the bar gets
// a bottom margin of the covered height. The log above gives up that room and keeps its newest lines in view.
import { getCoveredHeightBelow, onVisualViewportChange } from '../../../ui/layout/viewport';

export interface SendBarKeyboardDeps {
  /** The scrolling stage around the monitor. */
  getScroller(): HTMLElement | null;
  /** The log got a new height. */
  onLifted(): void;
}

export interface SendBarKeyboardController {
  bind(form: HTMLElement | null): void;
  unmount(): void;
}

export function createSendBarKeyboard(deps: SendBarKeyboardDeps): SendBarKeyboardController {
  let form: HTMLElement | null = null;
  let liftPx = 0;
  let unsubs: Array<() => void> = [];

  function setLift(px: number): void {
    if (!form) return;
    liftPx = px;
    form.style.marginBottom = px > 0 ? `${px}px` : '';
    form.closest('.dev-monitor-card')?.classList.toggle('is-typing', px > 0);
  }

  /**
   * Measures the bar without a margin and as if the page were scrolled to the top, so the same keyboard always gives the
   * same result. No frame is painted in between, so nothing flickers.
   */
  function refresh(): void {
    if (!form) return;
    const before = liftPx;
    const scroller = deps.getScroller();
    setLift(0);
    if (form.contains(document.activeElement)) {
      setLift(getCoveredHeightBelow(form.getBoundingClientRect().bottom + (scroller?.scrollTop ?? 0)));
      if (liftPx > 0 && scroller) {
        // A log at its minimum height cannot give way: the page got longer instead, so scroll the rest.
        scroller.scrollTop = 0;
        scroller.scrollTop = getCoveredHeightBelow(form.getBoundingClientRect().bottom);
      }
    }
    // Also with an unchanged margin: the log was tall for a moment and lost its scroll position.
    if (before > 0 || liftPx > 0) deps.onLifted();
  }

  function unmount(): void {
    unsubs.forEach((off) => off());
    unsubs = [];
    setLift(0);
    form = null;
  }

  function bind(next: HTMLElement | null): void {
    unmount();
    if (!next) return;
    form = next;
    // Not on `focusout`: the bar would drop away under a finger that is about to tap Send. The keyboard closes a moment
    // later and reports that itself.
    next.addEventListener('focusin', refresh);
    // A tap on Send keeps the focus in the input, so the keyboard stays open for the next command.
    next.querySelector('button[type="submit"]')?.addEventListener('mousedown', (ev) => {
      if (liftPx > 0) ev.preventDefault();
    });
    unsubs = [() => next.removeEventListener('focusin', refresh), onVisualViewportChange(refresh)];
  }

  return { bind, unmount };
}
