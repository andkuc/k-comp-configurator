// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Mouse input for jsdom in the order of a browser: `pointerup` comes before `click`, and an element that was replaced in
// between gets no click.
import { resetClickGuard } from '../../ui/workbench/click-guard';
import { until } from './waiting';

export interface At { readonly x: number; readonly y: number }

export function pointer(type: string, target: EventTarget, at: At = { x: 0, y: 0 }, init: MouseEventInit = {}): void {
  const ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y, ...init });
  Object.defineProperty(ev, 'pointerType', { value: 'mouse' });
  Object.defineProperty(ev, 'pointerId', { value: 1 });
  target.dispatchEvent(ev);
}

/** Presses and lets go in place, as somebody does who takes the time for it: no click before counts as a drag any more. */
export function clickOn(target: Element, at?: At): void {
  resetClickGuard();
  pointer('pointerdown', target, at);
  pointer('pointerup', target, at);
  if (target.isConnected) pointer('click', target, at);
}

export const pressKey = (key: string, init: KeyboardEventInit = {}): void => {
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
};

export const found = async (selector: string): Promise<Element> => until(() => {
  const el = document.querySelector(selector);
  if (!el) throw new Error(`${selector} is not there`);
  return el;
});
