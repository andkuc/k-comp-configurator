// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Hardware Canvas Drags (#95): module cards, wires, optional-pin pads and circuit parts share one drag controller.
// events.ts owns the gesture machine and routes the window pointer events; elements only call `canvasDrags.begin()`.
import { createDragController } from '../input/drags';
import type { GestureMachine } from '../input/gestures';

let machine: GestureMachine | null = null;

export function bindCanvasGestures(gestures: GestureMachine): void {
  machine = gestures;
}

/** Until events.ts has bound its machine, `begin()` declines. */
export const canvasDrags = createDragController(() => machine);
