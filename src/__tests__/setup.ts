// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Vitest jsdom Setup: Lightweight Canvas 2D Context Stub (eliminates jsdom Not-Implemented noise in Plotter tests)
// and an Error for a Check of Markup as if It Were a String
import { html } from '../core/html';

// Vitest takes `Html` for an empty list, so `expect(markup).not.toContain('…')` would be green whatever is in it
Object.defineProperty(Object.getPrototypeOf(html``), 'length', {
  get() { throw new Error('This is markup, not a string: expect(String(markup))'); }
});

if (typeof HTMLCanvasElement !== 'undefined') {
  const noop = () => {};
  const stubCtx2d = {
    canvas: null as HTMLCanvasElement | null,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '10px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
    save: noop,
    restore: noop,
    scale: noop,
    translate: noop,
    rotate: noop,
    setTransform: noop,
    clearRect: noop,
    fillRect: noop,
    strokeRect: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    arc: noop,
    rect: noop,
    clip: noop,
    fill: noop,
    stroke: noop,
    setLineDash: noop,
    fillText: noop,
    strokeText: noop,
    measureText: (text: string) => ({ width: text.length * 6 })
  };

  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    writable: true,
    value(contextId: string) {
      if (contextId === '2d') return { ...stubCtx2d, canvas: this };
      return null;
    }
  });
}
