// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Drawing the panels again while somebody works in them (#135, #136, #147). Nearly every edit writes the HTML of the options
// bar, the inspector and the popover anew, and the control in use goes with it: a key press loses its focus, a mouse press its
// click, a list its scroll position.
import type { Html } from '../../../core/html';
import { refocus } from '../../../ui/layout/dialog';
import { setHtml } from '../../../ui/markup';

export interface ShieldRedraw {
  /**
   * Writes the content of a region; the control used with the keyboard keeps the focus, and a list with a name in
   * `data-scroll` the place it was scrolled to. `false`: it stays as it is, with its
   * listeners, the focus and what is half typed; under a pressed mouse button it is drawn after the click. Also `false` if what
   * was half typed has just been taken over, and the region drawn with it.
   */
  draw(region: HTMLElement, content: Html | null): boolean;
  /** For a redraw that no control of the panels asked for: regions that would look the same stay. */
  onlyChanges(step: () => void): void;
  /** Leaves the field in use, so what was typed is stored: before anything that a press does without giving the focus away. */
  takeOver(): void;
  /** Before all other listeners of the canvas: a press takes over what was typed while its part is still the selected one. */
  bindCanvas(canvas: HTMLCanvasElement): void;
  /** From here to `unmount()` an edit or a press, here or in a sheet, no longer drops the focus or the click. */
  bind(): void;
  unmount(): void;
}

/** The command line is not among them: it is never drawn again while it is open. */
const TYPED = 'input[type="text"]:not([data-shield-cli-input]), input[type="number"]';
/** Buttons, lists and checkboxes only if they are used with the keyboard; after a mouse click the next key is meant for the board. */
const KEEPS_FOCUS = `${TYPED}, :focus-visible`;

const listsIn = (region: HTMLElement): HTMLElement[] => [...region.querySelectorAll<HTMLElement>('[data-scroll]')];

/** Writes the content; the lists in it stay where somebody scrolled them, as long as they are still there (#278). */
function write(region: HTMLElement, content: Html | null): void {
  const moved = listsIn(region).filter((list) => list.scrollTop || list.scrollLeft);
  const places = new Map(moved.map(({ dataset, scrollTop, scrollLeft }) => [dataset.scroll, { scrollTop, scrollLeft }]));
  setHtml(region, content);
  for (const list of listsIn(region)) Object.assign(list, places.get(list.dataset.scroll));
}

/** `refresh` draws everything again, for what had to wait. */
export function createShieldRedraw(refresh: () => void): ShieldRedraw {
  const drawn = new WeakMap<HTMLElement, string>();
  let sparing = false;
  let pressed = false;
  /** Under the pressed mouse button, or the list that it opened: its region waits, or the release would not make a click. */
  let held: EventTarget | null = null;
  let waiting = false;
  let abort: AbortController | null = null;

  const onlyChanges = (step: () => void): void => {
    sparing = true;
    try {
      step();
    } finally {
      sparing = false;
    }
  };

  const release = (): void => {
    if (held instanceof HTMLSelectElement && document.activeElement === held) return; // open until it takes over or is left
    held = null;
    if (!waiting) return;
    waiting = false;
    onlyChanges(refresh);
  };

  /** The browser is about to give the focus to a control that has just been drawn again as well. */
  const goOn = ({ relatedTarget: next }: FocusEvent): void => {
    if (next instanceof HTMLElement && !next.isConnected) refocus(next, pressed ? 'end' : 'all');
  };

  /** Runs before the listeners of the control itself, which draw it again. */
  const onChange = ({ target }: Event): void => {
    if (target === held) held = null; // a list or a spin button takes over during the press
    // Left with Tab: `blur` comes after `change`, and no longer reaches the document
    if (target instanceof HTMLElement && document.activeElement !== target) target.addEventListener('blur', goOn, { once: true });
  };

  const takeOver = (): void => {
    const el = document.activeElement;
    if (el instanceof HTMLElement && el.matches(TYPED)) el.blur();
  };

  const unmount = (): void => {
    abort?.abort();
    abort = null;
  };

  return {
    draw(region, content) {
      const markup = content?.toString() ?? '';
      if (sparing && drawn.get(region) === markup) return false;
      if (held instanceof Node && region.contains(held)) {
        drawn.delete(region);
        waiting = true;
        return false;
      }
      const el = document.activeElement;
      const used = el instanceof HTMLElement && region.contains(el) && el.matches(KEEPS_FOCUS) ? el : null;
      // The browser sends `change` for a half typed value at the latest when its field is removed. That draws the region with the
      // new value, and `content`, which is older, would then be written over it (#147).
      drawn.delete(region);
      if (used instanceof HTMLInputElement && used.value !== used.defaultValue) takeOver();
      const isNewer = drawn.has(region);
      if (!isNewer) {
        drawn.set(region, markup);
        write(region, content);
      }
      if (used) refocus(used, 'end', region); // not anywhere: ↻ and ⇅ are in the options bar and in the inspector
      return !isNewer;
    },
    onlyChanges,
    takeOver,
    bindCanvas(canvas) {
      canvas.addEventListener('pointerdown', takeOver);
    },
    bind() {
      unmount();
      abort = new AbortController();
      const { signal } = abort;
      const on = <K extends keyof DocumentEventMap>(type: K, run: (e: DocumentEventMap[K]) => void): void => {
        document.addEventListener(type, run, { capture: true, signal });
      };
      on('pointerdown', () => {
        pressed = true;
        held = null;
      });
      on('keydown', () => {
        pressed = false;
        if (held instanceof HTMLSelectElement) held = null; // closed again: an open list has the keys to itself
      });
      // Not `pointerdown`: a finger sends that long before the field loses the focus
      on('mousedown', (e) => { held = e.button === 0 ? e.target : null; });
      on('click', () => { if (!(held instanceof HTMLSelectElement)) held = null; }); // what it does is drawn at once
      on('mouseup', () => { setTimeout(release); }); // after the click and what the browser does with it
      on('mousemove', (e) => { if (held && !e.buttons) release(); }); // released out of sight, e.g. after a drag
      on('blur', (e) => {
        if (!waiting || pressed) return;
        release(); // a list closed without a choice, left with Tab
        goOn(e);
      });
      on('change', onChange);
    },
    unmount
  };
}
