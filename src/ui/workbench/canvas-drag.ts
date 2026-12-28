// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Hardware Canvas Drags (#95): module cards, wires, optional-pin pads and circuit parts share one drag controller.
// events.ts owns the gesture machine and routes the window pointer events; elements only call `canvasDrags.begin()`.
import { createDragController } from '../input/drags';
import type { GestureMachine, GesturePhase } from '../input/gestures';

let machine: GestureMachine | null = null;

export function bindCanvasGestures(gestures: GestureMachine): void {
  machine = gestures;
}

/** Until events.ts has bound its machine, `begin()` declines. */
export const canvasDrags = createDragController(() => machine);

/** What mouse or fingers do on the canvas now: nothing (`idle`), a press, drag or pan, or a pinch. */
export const getCanvasPhase = (): GesturePhase => machine?.phase ?? 'idle';

const BUSY: ReadonlySet<GesturePhase> = new Set<GesturePhase>(['pending', 'dragging', 'pinching']);

/** A press, drag, pan or pinch is under way; labels that belong to hovering stay away. */
export const isCanvasBusy = (): boolean => BUSY.has(getCanvasPhase());
