// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #94 Plotter pointer input: the mouse behaves as before, on touch a drag measures, a tap pins the cursor, and a second
// finger or a page scroll gives the previous measurement back.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bindPlotterPointerEvents } from '../workspaces/views/device/plotter/plotter-gestures';
import {
  PLOT_CANVAS_PAD, createInitialPlotterState, type PlotterRuntimeState
} from '../workspaces/views/device/plotter/plotter-math';
import { element, valueAt } from './helpers/css-cascade';

const PLOT_W = 200;
const LEFT = 30;
/** Client x of a position in the plot, 0 (left edge) to 1 (right edge). */
const at = (ratio: number): number => LEFT + PLOT_CANVAS_PAD.left + ratio * PLOT_W;
const localAt = (ratio: number): number => at(ratio) - LEFT;

let canvas: HTMLCanvasElement;
let state: PlotterRuntimeState;
let redraw: ReturnType<typeof vi.fn<() => void>>;

/** jsdom has no PointerEvent: a mouse event with the two pointer fields. */
function send(type: string, x: number, { pointerId = 1, pointerType, ...init }: PointerEventInit, y = 50): void {
  const ev = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, ...init });
  canvas.dispatchEvent(Object.assign(ev, { pointerId, pointerType }));
}
const mouse = (type: string, x: number, init: PointerEventInit = {}): void => send(type, x, { pointerType: 'mouse', ...init });
const touch = (type: string, x: number, pointerId = 1, y = 50): void =>
  send(type, x, { pointerType: 'touch', pointerId, buttons: type === 'pointerup' ? 0 : 1 }, y);
/** A finger that goes down, moves through the points and lifts at the last one; the browser then sends `pointerleave`. */
function swipe(...points: number[]): void {
  touch('pointerdown', points[0]);
  points.slice(1).forEach((x) => touch('pointermove', x));
  touch('pointerup', points.at(-1)!);
  touch('pointerleave', points.at(-1)!);
}
const measure = (): [number, number] | null =>
  state.activeMeasure && [state.activeMeasure.x1Ratio, state.activeMeasure.x2Ratio].map((r) => Math.round(r * 100) / 100) as [number, number];

beforeEach(() => {
  canvas = document.createElement('canvas');
  const width = PLOT_CANVAS_PAD.left + PLOT_W + PLOT_CANVAS_PAD.right;
  canvas.getBoundingClientRect = () => ({ left: LEFT, top: 0, width, height: 100, right: LEFT + width, bottom: 100, x: LEFT, y: 0 }) as DOMRect;
  state = createInitialPlotterState();
  redraw = vi.fn<() => void>();
  bindPlotterPointerEvents(canvas, state, redraw);
});

describe('#94 plotter with the mouse (unchanged)', () => {
  it('moves the cursor on hover and clears it on leave', () => {
    mouse('pointermove', at(0.5));
    expect(state.hoverLocalX).toBe(localAt(0.5));
    mouse('pointerleave', at(0.5));
    expect(state.hoverLocalX).toBeNull();
    expect(redraw).toHaveBeenCalledTimes(2);
  });

  it('measures from the first pixel of a drag and keeps the result; a click clears it', () => {
    mouse('pointerdown', at(0.25));
    expect(measure()).toEqual([0.25, 0.25]);
    mouse('pointermove', at(0.75));
    mouse('pointerleave', at(0.75));
    expect(state.hoverLocalX, 'a captured drag outside the canvas keeps the cursor').toBe(localAt(0.75));
    mouse('pointerup', at(0.75));
    expect([measure(), state.draggingMeasure]).toEqual([[0.25, 0.75], false]);
    mouse('pointerdown', at(0.5));
    mouse('pointerup', at(0.5));
    expect(measure()).toBeNull();
  });

  it('ignores other buttons, presses beside the plot, and the FFT view', () => {
    mouse('pointerdown', at(0.5), { button: 2 });
    mouse('pointerdown', LEFT + 1);
    state.analysisMode = 'fft';
    mouse('pointerdown', at(0.5));
    expect([measure(), state.draggingMeasure]).toEqual([null, false]);
  });
});

describe('#94 plotter with a finger', () => {
  it('measures between the point where the finger went down and where it lifts', () => {
    touch('pointerdown', at(0.2));
    touch('pointermove', at(0.2) + 5);
    expect(measure(), 'below the drag threshold').toBeNull();
    touch('pointermove', at(0.5));
    touch('pointermove', at(0.8));
    expect([measure(), state.draggingMeasure]).toEqual([[0.2, 0.8], true]);
    touch('pointerup', at(0.8));
    expect([measure(), state.draggingMeasure]).toEqual([[0.2, 0.8], false]);
  });

  it('tap: pins the cursor, moves it, and a second tap on it removes it', () => {
    swipe(at(0.4));
    expect(state.hoverLocalX, 'stays after the finger is gone').toBe(localAt(0.4));
    swipe(at(0.9));
    expect(state.hoverLocalX).toBe(localAt(0.9));
    swipe(at(0.9) + 3);
    expect(state.hoverLocalX).toBeNull();
  });

  it('tap: clears a measurement first; a new measurement takes the pinned cursor away', () => {
    swipe(at(0.4));
    swipe(at(0.1), at(0.6));
    expect([measure(), state.hoverLocalX]).toEqual([[0.1, 0.6], null]);
    swipe(at(0.3));
    expect([measure(), state.hoverLocalX]).toEqual([null, null]);
  });

  it('a vertical swipe that the browser takes for scrolling leaves the old measurement alone', () => {
    swipe(at(0.1), at(0.6));
    touch('pointerdown', at(0.3));
    touch('pointermove', at(0.3) + 2, 1, 70);
    touch('pointercancel', at(0.3) + 2, 1, 70);
    touch('pointerleave', at(0.3) + 2, 1, 70);
    expect([measure(), state.draggingMeasure, state.hoverLocalX]).toEqual([[0.1, 0.6], false, null]);
  });

  it('a second finger restores the old measurement, and the remaining finger does not measure', () => {
    swipe(at(0.1), at(0.6));
    touch('pointerdown', at(0.3), 1);
    touch('pointermove', at(0.9), 1);
    expect(measure()).toEqual([0.3, 0.9]);
    touch('pointerdown', at(0.5), 2);
    expect([measure(), state.draggingMeasure]).toEqual([[0.1, 0.6], false]);
    touch('pointermove', at(0.2), 2);
    touch('pointerup', at(0.2), 2);
    touch('pointermove', at(0.4), 1);
    touch('pointerup', at(0.4), 1);
    expect([measure(), state.hoverLocalX]).toEqual([[0.1, 0.6], null]);
    swipe(at(0.2), at(0.7));
    expect(measure(), 'the next single finger measures again').toEqual([0.2, 0.7]);
  });

  it('moves only the cursor in the FFT view', () => {
    state.analysisMode = 'fft';
    swipe(at(0.2), at(0.7));
    expect([measure(), state.hoverLocalX]).toEqual([null, localAt(0.7)]);
  });

  it('starts nothing beside the plot area', () => {
    swipe(LEFT + 1, at(0.5));
    expect([measure(), state.hoverLocalX]).toEqual([null, null]);
  });

  it('declares pan-y: the page scrolls vertically, horizontal drags reach the plotter', () => {
    expect(valueAt(element('div.dev-plotter-canvas-wrap canvas.dev-plotter-canvas'), 'touch-action', 390)).toBe('pan-y');
  });
});

describe('#94 plotter with a pen', () => {
  const pen = (type: string, x: number, buttons: number): void => send(type, x, { pointerType: 'pen', buttons });

  it('hovers like the mouse and measures like a finger', () => {
    pen('pointermove', at(0.5), 0);
    expect(state.hoverLocalX).toBe(localAt(0.5));
    pen('pointerleave', at(0.5), 0);
    expect(state.hoverLocalX).toBeNull();
    pen('pointerdown', at(0.2), 1);
    pen('pointermove', at(0.6), 1);
    pen('pointerup', at(0.6), 0);
    expect(measure()).toEqual([0.2, 0.6]);
  });
});
