// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Drawing the panels again while somebody types in them (#135). Nearly every edit writes the HTML of the options bar, the
// inspector and the popover anew, and the field goes with it: without the focus, the next Backspace deletes the selected part.
import { refocus } from '../../../ui/layout/dialog';

export interface ShieldRedraw {
  /** Writes the content of a region. `false`: it stays as it is, with its listeners, the focus and what is half typed. */
  draw(region: HTMLElement, html: string): boolean;
  /** For a redraw that no control of the panels asked for: regions that would look the same stay. */
  onlyChanges(step: () => void): void;
  /** Before all other listeners of the canvas: a press takes over what was typed while its part is still the selected one. */
  bindCanvas(canvas: HTMLCanvasElement): void;
  /** From here to `unmount()` the edit of a field, here or in a sheet, no longer drops the focus. */
  bind(): void;
  unmount(): void;
}

/** The command line is not among them: it is never drawn again while it is open. */
const TYPED = 'input[type="text"]:not([data-shield-cli-input]), input[type="number"]';
/** A list or checkbox only if it is used with the keyboard; after a mouse click the next key is meant for the board. */
const KEEPS_FOCUS = `${TYPED}, :focus-visible`;

export function createShieldRedraw(): ShieldRedraw {
  const drawn = new WeakMap<HTMLElement, string>();
  let sparing = false;
  let pressed = false;
  let abort: AbortController | null = null;

  /** Runs before the listeners of the field itself, which draw it again. */
  const onChange = (e: Event): void => {
    const el = e.target;
    if (!(el instanceof HTMLElement)) return;
    if (document.activeElement === el) {
      // Enter, arrow keys: the same field goes on
      if (el.matches(KEEPS_FOCUS)) el.addEventListener('change', () => { if (!el.isConnected) refocus(el); }, { once: true });
      return;
    }
    // Left with Tab or a click: the browser is about to give the focus to a control that has just been drawn again as well
    el.addEventListener('blur', ({ relatedTarget: next }) => {
      if (next instanceof HTMLElement && !next.isConnected) refocus(next, pressed ? 'end' : 'all');
    }, { once: true });
  };

  const unmount = (): void => {
    abort?.abort();
    abort = null;
  };

  return {
    draw(region, html) {
      if (sparing && drawn.get(region) === html) return false;
      drawn.set(region, html);
      region.innerHTML = html;
      return true;
    },
    onlyChanges(step) {
      sparing = true;
      try {
        step();
      } finally {
        sparing = false;
      }
    },
    bindCanvas(canvas) {
      canvas.addEventListener('pointerdown', () => {
        const el = document.activeElement;
        if (el instanceof HTMLElement && el.matches(TYPED)) el.blur();
      });
    },
    bind() {
      unmount();
      abort = new AbortController();
      const options = { capture: true, signal: abort.signal };
      for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, () => { pressed = type === 'pointerdown'; }, options);
      document.addEventListener('change', onChange, options);
    },
    unmount
  };
}
