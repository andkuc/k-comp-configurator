// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// A `visualViewport` for jsdom, which has none (#94, #97). Desktop browsers never shrink theirs for a keyboard, so this is a
// model of what phones report; the behaviour of a real keyboard is checked on a device (concept §11).
import { vi } from 'vitest';

export const WINDOW_H = 800;

export class FakeVisualViewport extends EventTarget {
  offsetTop = 0;
  height = WINDOW_H;
  scale = 1;
  listeners = 0;
  override addEventListener(...args: Parameters<EventTarget['addEventListener']>): void {
    this.listeners++;
    super.addEventListener(...args);
  }
  override removeEventListener(...args: Parameters<EventTarget['removeEventListener']>): void {
    this.listeners--;
    super.removeEventListener(...args);
  }
  change(next: Partial<Pick<FakeVisualViewport, 'offsetTop' | 'height' | 'scale'>>): void {
    Object.assign(this, next);
    this.dispatchEvent(new Event('resize'));
  }
}

/** Undo with `vi.unstubAllGlobals()`. */
export function installVisualViewport(): FakeVisualViewport {
  const vv = new FakeVisualViewport();
  vi.stubGlobal('visualViewport', vv);
  vi.stubGlobal('innerHeight', WINDOW_H);
  return vv;
}
