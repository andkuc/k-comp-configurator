// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Arrow Buttons of the Nudge Pad (#96): one step per tap, repeated while held. The move is committed on release, so a held
// arrow is one undo step, and `pointercancel` takes it back.
const REPEAT_DELAY_MS = 400;
const REPEAT_MS = 90;

export interface NudgeButtonActions {
  /** Returns `false` when there is nothing to move (any more). */
  move(dx: number, dy: number): boolean;
  commit(): void;
  cancel(): void;
}

/** Binds every `[data-nudge="dx,dy"]` button inside `root`, also later ones. Returns a function that lets go of a held arrow. */
export function bindNudgeButtons(root: HTMLElement, actions: NudgeButtonActions): () => void {
  let held: { pointerId: number; timer: ReturnType<typeof setTimeout> } | null = null;
  /** The click of a press that already moved; keys and screen readers click without a press (`detail` 0). */
  let pressed = false;

  const arrowOf = (e: Event): [number, number] | null => {
    const dir = (e.target as Element | null)?.closest<HTMLElement>('[data-nudge]')?.dataset.nudge;
    if (!dir) return null;
    const [dx, dy] = dir.split(',').map(Number);
    return [dx, dy];
  };
  const letGo = (): boolean => {
    if (!held) return false;
    clearTimeout(held.timer);
    held = null;
    return true;
  };

  root.addEventListener('pointerdown', (e) => {
    const dir = arrowOf(e);
    if (!dir || e.button !== 0 || held) return;
    e.preventDefault();
    pressed = true;
    root.setPointerCapture?.(e.pointerId); // not the arrow: the first step can draw it again, with a new grid size
    if (!actions.move(...dir)) return;
    const repeat = (): void => {
      if (!held) return;
      if (!actions.move(...dir)) {
        letGo();
        return;
      }
      held.timer = setTimeout(repeat, REPEAT_MS);
    };
    held = { pointerId: e.pointerId, timer: setTimeout(repeat, REPEAT_DELAY_MS) };
  });
  root.addEventListener('pointerup', (e) => {
    if (e.pointerId === held?.pointerId && letGo()) actions.commit();
  });
  root.addEventListener('pointercancel', (e) => {
    pressed = false;
    if (e.pointerId === held?.pointerId && letGo()) actions.cancel();
  });
  root.addEventListener('click', (e) => {
    const dir = arrowOf(e);
    if (dir && (e.detail === 0 || !pressed) && actions.move(...dir)) actions.commit();
    pressed = false;
  });
  // Holding a finger on a button opens the browser's menu otherwise
  root.addEventListener('contextmenu', (e) => {
    if (arrowOf(e)) e.preventDefault();
  });

  return () => {
    if (letGo()) actions.cancel();
  };
}
