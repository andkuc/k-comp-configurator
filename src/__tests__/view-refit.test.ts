// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #97 (MF-18) Hardware view after a rotation or a new size class: an untouched view is fitted anew, one moved by hand stays.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { BASE_VB } from '../core/constants';
import { state } from '../store/state';
import { appBus } from '../store/bus';
import { addComponent } from '../store/project';
import { computeLayoutBounds, refitView, resetViewFit, zoomToBoard } from '../ui/workbench/layout';
import { type CanvasEnv, DESKTOP, PHONE, createCanvasEnv } from './helpers/canvas-env';
import { getViewBox, setViewBox } from '../ui/workbench/view-box';

let env: CanvasEnv;
const view = () => ({ ...getViewBox() });
const viewAfter = (fit: () => void) => { fit(); return view(); };

beforeAll(() => { env = createCanvasEnv(); });
afterAll(() => { env.release(); env.restoreWindow(); });

describe('#97 refit of the Hardware canvas', () => {
  // First in the file: `reset` clears the bus, and the canvas is wired only once.
  it('listens to the layout, but leaves the view alone under a finger', () => {
    env.setViewport(PHONE);
    resetViewFit();
    const before = view();
    env.pointer('pointerdown', env.svg, 1, { x: 60, y: 60 });
    appBus.emit('viewport:refit');
    expect(view()).toEqual(before);
    env.pointer('pointerup', window, 1, { x: 60, y: 60 });
    appBus.emit('viewport:refit');
    expect(view()).not.toEqual(before);
  });

  describe('per view', () => {
    beforeEach(() => env.reset());

    it('an empty board fills the phone and shows its surroundings on the desktop, there and back', () => {
      const board = viewAfter(zoomToBoard);
      const surroundings = viewAfter(resetViewFit);
      expect(surroundings).toEqual(BASE_VB);
      env.setViewport(PHONE);
      refitView();
      expect(view()).toEqual(board);
      env.setViewport(DESKTOP);
      refitView();
      expect(view()).toEqual(surroundings);
    });

    it('takes in modules that came after the last fit', async () => {
      resetViewFit();
      for (const id of ['joystick-2axis', 'bmp280']) await addComponent(id);
      expect(state.active.length).toBe(2);
      refitView();
      expect(view()).toEqual(computeLayoutBounds());
    });

    it('keeps a view that was moved or zoomed by hand, and "Board" with modules around it', async () => {
      resetViewFit();
      setViewBox({ ...view(), x: view().x + 40 });
      const moved = view();
      refitView();
      expect(view()).toEqual(moved);
      await addComponent('bmp280');
      const board = viewAfter(zoomToBoard);
      refitView();
      expect(view()).toEqual(board);
    });
  });
});
