// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Shield canvas in jsdom (#96): session store, mouse handlers and touch host on one <canvas> of a given size, plus pointer
// sequences. jsdom has no PointerEvent, so they are MouseEvents that carry pointerId / pointerType.
import { type Mock, vi } from 'vitest';
import { getBoardById } from '../../boards';
import { createShieldInteractionController, type ShieldInteractionController } from '../../workspaces/views/shield/interaction';
import { ShieldSessionStore } from '../../workspaces/views/shield/session-store';
import { createShieldTouch, type ShieldTouchController } from '../../workspaces/views/shield/touch-controller';
import type { CanvasPoint } from '../../workspaces/views/shield/touch-hits';
import type { ShieldSheetId } from '../../workspaces/views/shield/touch-targets';

export const CANVAS = { width: 390, height: 600 } as const;

export function pointer(target: EventTarget, type: string, at: CanvasPoint, pointerType = 'touch', id = 1, button = 0): void {
  const ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y, button, detail: type === 'pointerdown' ? 1 : 0 });
  Object.defineProperty(ev, 'pointerType', { value: pointerType });
  Object.defineProperty(ev, 'pointerId', { value: id });
  target.dispatchEvent(ev);
}

export interface ShieldTouchEnv {
  readonly store: ShieldSessionStore;
  readonly interaction: ShieldInteractionController;
  readonly touch: ShieldTouchController;
  readonly cv: HTMLCanvasElement;
  readonly host: { openSheet: Mock<(id: ShieldSheetId) => void>; fitCanvas: Mock<() => void>; aims: Array<CanvasPoint | null> };
  /** Canvas pixels of a world point. */
  px(xUm: number, yUm: number): CanvasPoint;
  tap(at: CanvasPoint): void;
  /** Presses, moves in steps and lifts, unless `hold`. The browser sends `pointerleave` after every end. */
  drag(from: CanvasPoint, to: CanvasPoint, opts?: { type?: string; hold?: boolean }): void;
  end(at: CanvasPoint, how?: 'pointerup' | 'pointercancel', type?: string, id?: number): void;
}

export function createShieldTouchEnv(): ShieldTouchEnv {
  const store = new ShieldSessionStore();
  store.hydrateForBoard(getBoardById('kcomp-v2')!);
  store.fitToCanvas(CANVAS.width, CANVAS.height);
  const cv = document.createElement('canvas');
  Object.defineProperty(cv, 'clientWidth', { value: CANVAS.width });
  Object.defineProperty(cv, 'clientHeight', { value: CANVAS.height });
  cv.getBoundingClientRect = () => ({
    left: 0, top: 0, x: 0, y: 0, right: CANVAS.width, bottom: CANVAS.height, width: CANVAS.width, height: CANVAS.height, toJSON: () => ({})
  });
  const tip = document.createElement('div');
  tip.className = 'hidden';
  document.body.append(cv, tip);

  const noop = (): void => {};
  const interaction = createShieldInteractionController(store, {
    drawCanvas: noop, refreshPanels: noop, refreshHeader: noop, allowAltGrid: () => true, canUseTool: () => true, focusMetaInput: noop,
    focusCommandLine: () => false, captureCommandLineKey: () => false, toggleViewFromBelow: noop, getCursorEl: () => null, getTooltipEl: () => tip
  });
  const host: ShieldTouchEnv['host'] = { openSheet: vi.fn<(id: ShieldSheetId) => void>(), fitCanvas: vi.fn<() => void>(), aims: [] };
  const touch = createShieldTouch({
    store, interaction, t: (key) => key, refreshPanels: noop, drawCanvas: noop, zoomTo: noop, openSheet: host.openSheet,
    getTooltipEl: () => tip, showAim: (at) => { host.aims.push(at); }, getGripRect: () => null, fitCanvas: host.fitCanvas, closePopover: noop
  });
  touch.bindCanvas(cv); // before the mouse handlers, as in touch-ui.ts
  interaction.bindCanvas(cv);

  const env: ShieldTouchEnv = {
    store, interaction, touch, cv, host,
    px: (xUm, yUm) => store.worldToScreenPx(xUm, yUm),
    tap(at) {
      pointer(cv, 'pointerdown', at);
      env.end(at);
    },
    drag(from, to, { type = 'touch', hold = false } = {}) {
      pointer(cv, 'pointerdown', from, type);
      for (const k of [0.25, 0.5, 0.75, 1]) {
        pointer(cv, 'pointermove', { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k }, type);
      }
      if (!hold) env.end(to, 'pointerup', type);
    },
    end(at, how = 'pointerup', type = 'touch', id = 1) {
      pointer(cv, how, at, type, id);
      if (type !== 'mouse' || how === 'pointercancel') pointer(cv, 'pointerleave', at, type, id);
    }
  };
  return env;
}
