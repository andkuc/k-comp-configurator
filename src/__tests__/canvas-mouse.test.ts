// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #214 The Hardware canvas with the mouse: the wheel zooms, a press beside the parts moves the view, a click on the board switches.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addComponent } from '../store/project';
import { resetViewFit } from '../ui/workbench/layout';
import { clientToSvg } from '../ui/workbench/shared';
import { getViewBox } from '../ui/workbench/view-box';
import { createCanvasEnv, DESKTOP, type CanvasEnv, type Pt } from './helpers/canvas-env';
import { derive, state } from './helpers/project-state';

const AT: Pt = { x: 300, y: 250 };
let env: CanvasEnv;

beforeAll(() => { env = createCanvasEnv(); });
beforeEach(() => {
  env.reset();
  env.setViewport(DESKTOP);
  resetViewFit();
});
afterEach(() => {
  env.pointer('pointerup', window, 1, AT, 'mouse');
  env.release();
});
afterAll(() => { env.restoreWindow(); });

const press = (target: Element, button = 0): void => env.pointer('pointerdown', target, 1, AT, 'mouse', button);
const pans = (): boolean => env.svg.classList.contains('panning');
const find = (selector: string): Element => document.querySelector(selector)!;

describe('#214 the canvas with the mouse', () => {
  it('the wheel zooms in and out, and the place under the mouse stays where it is', () => {
    const wheel = (deltaY: number): WheelEvent => {
      const ev = new WheelEvent('wheel', { deltaY, clientX: AT.x, clientY: AT.y, bubbles: true, cancelable: true });
      env.svg.dispatchEvent(ev);
      return ev;
    };
    const start = getViewBox();
    const place = clientToSvg(AT.x, AT.y);
    const isInPlace = (): void => {
      const now = clientToSvg(AT.x, AT.y);
      expect([now.x - place.x, now.y - place.y].map((d) => Math.abs(d) < 0.01)).toEqual([true, true]);
    };
    expect(wheel(-100).defaultPrevented).toBe(true);
    expect(getViewBox().w / start.w).toBeCloseTo(0.87);
    isInPlace();
    wheel(100);
    expect(getViewBox().w / start.w).toBeCloseTo(0.87 * 1.15);
    isInPlace();
  });

  it('the browser does not zoom the page with two fingers on the canvas', () => {
    for (const type of ['gesturestart', 'gesturechange']) {
      const ev = new Event(type, { bubbles: true, cancelable: true });
      env.svg.dispatchEvent(ev);
      expect(ev.defaultPrevented, type).toBe(true);
    }
  });

  it('a press on the background or the board moves the view, with the left button only', () => {
    for (const target of [env.svg, find('#kcomp-board-root'), find('.ob-pcb-hit')]) {
      press(target);
      expect(pans()).toBe(true);
      env.pointer('pointerup', window, 1, AT, 'mouse');
      expect(pans()).toBe(false);
      press(target, 2);
      expect(pans()).toBe(false);
    }
  });

  it('a press on something that can be used does not', async () => {
    await addComponent('bmp280');
    const card = find('#componentsLayer .comp-card-svg');
    const things = [card, card.querySelector('.comp-quick-btn')!, card.querySelector('.comp-rotate-handle')!, find('.wire-seg-hit'), find('[data-dip]')];
    for (const target of things) {
      expect(target).toBeInstanceOf(Element);
      press(target);
      expect(pans(), target.getAttribute('class') ?? '').toBe(false);
      env.pointer('pointerup', window, 1, AT, 'mouse');
    }
  });

  it('a click on a switch or a part of the board turns it on and goes no further', () => {
    const further = vi.fn();
    find('#boardMount').addEventListener('click', further);
    const click = (el: Element): boolean => el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    const zone = find('.ob-pcb-hit');
    const id = zone.getAttribute('data-ob-hit')!;
    click(zone);
    expect(state.onboard[id]).toBe(true);
    click(zone);
    expect(state.onboard[id]).toBe(false);

    const switchesOn = (): number[] => derive().dipStates.filter((d) => d.on).map((d) => d.id);
    const before = switchesOn();
    const off = derive().dipStates.find((d) => !d.on && state.onboard[d.onboardId ?? ''] === false)!;
    click(find(`[data-dip="${off.id}"]`));
    expect(switchesOn().filter((num) => !before.includes(num))).toEqual([off.id]);
    expect(further).not.toHaveBeenCalled();
    find('#boardMount').removeEventListener('click', further);
  });
});
