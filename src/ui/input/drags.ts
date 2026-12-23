// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Drag Controller (#95): the one single-pointer drag of a canvas, on top of the gesture machine. An element hands in what
// a drag does; threshold, pinch priority and `pointercancel` are the same for all of them. No view math, no state import.
import { pointerKind, type GestureMachine, type PointerKind, type PressEnd } from './gestures';

export interface DragHandlers {
  /** Every move once the drag threshold is crossed; with `immediate` also those before it, marked `inPlace`. */
  move(e: PointerEvent, inPlace?: boolean): void;
  /** Lifted after dragging: commit. */
  drop(): void;
  /** Lifted in place, for elements without a `click` handler of their own; default: `cancel`. */
  release?(): void;
  /** Second finger, `pointercancel`, or a press that never became a drag: everything as before the press. */
  cancel(): void;
  /**
   * The press already shows the drag (rewire dots and the rotation knob with the mouse). It commits only past the threshold.
   * For a double click on the element, capture no pointer and leave its DOM alone until then: the browser sends none otherwise.
   */
  immediate?: boolean;
}

export interface DragEnd {
  dropped: boolean;
  /** How the gesture machine classified the press; `null` when it ended without an event (window blur). */
  press: PressEnd | null;
}

export interface DragController {
  readonly active: boolean;
  /** Claims `e` for a drag. `create` runs only if no other drag or pinch is running; it may decline with `null`. */
  begin(e: PointerEvent, create: () => DragHandlers | null): boolean;
  /** Returns whether a drag is running (moves of other pointers are ignored, not passed on). */
  move(e: PointerEvent): boolean;
  /** Ends the drag of this pointer; returns `null` when it was not running one. `null` (window blur): of any pointer,
   *  and only a mouse drag that is under way is still committed. */
  end(e: PointerEvent | null): DragEnd | null;
  /** Cancels the drag of this pointer (without argument: of any); returns whether there was one. */
  cancel(e?: PointerEvent): boolean;
}

interface ActiveDrag {
  pointerId: number;
  kind: PointerKind;
  dragging: boolean;
  handlers: DragHandlers;
}

export function createDragController(getGestures: () => GestureMachine | null): DragController {
  let active: ActiveDrag | null = null;

  return {
    get active(): boolean {
      return active !== null;
    },

    begin(e, create) {
      const gestures = getGestures();
      if (!gestures || active || gestures.phase === 'pinching') return false;
      const handlers = create();
      if (!handlers) return false;
      gestures.press(e);
      active = { pointerId: e.pointerId, kind: pointerKind(e.pointerType), dragging: false, handlers };
      return true;
    },

    move(e) {
      if (!active) return false;
      if (e.pointerId !== active.pointerId) return true;
      if (getGestures()?.movePress(e)?.dragging) active.dragging = true;
      if (active.dragging) active.handlers.move(e);
      else if (active.handlers.immediate) active.handlers.move(e, true);
      return true;
    },

    end(e) {
      if (!active || (e && e.pointerId !== active.pointerId)) return null;
      const { dragging, handlers, kind } = active;
      active = null; // first: the handlers may re-render or start something else
      const press = e ? getGestures()?.releasePress(e) ?? null : null;
      const dropped = dragging && (e !== null || kind === 'mouse');
      if (dropped) handlers.drop();
      else if (press && handlers.release) handlers.release();
      else handlers.cancel();
      return { dropped, press };
    },

    cancel(e) {
      if (!active || (e && e.pointerId !== active.pointerId)) return false;
      const { handlers } = active;
      active = null;
      getGestures()?.cancelPress();
      handlers.cancel();
      return true;
    }
  };
}
