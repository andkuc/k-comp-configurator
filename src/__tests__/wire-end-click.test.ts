// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #128 The end of a module wire with the mouse: a press in place stays a click, so the browser can send the double click
// that disconnects an optional pin. jsdom sends every event it is told to; the tests check what a browser needs for it.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getActiveBoard } from '../boards';
import { CATALOG } from '../catalog';
import { getCompDef, moduleSupportsDualPower } from '../core/hardware';
import { state } from '../core/state';
import { settingsStore } from '../store';
import type { ActiveComponentInstance } from '../types';
import { appBus } from '../store/bus';
import { activateOptionalPin, addComponent, getHistoryDepth, performUndo } from '../store/project';
import { resetHistory } from '../store/project/history';
import { canvasDrags } from '../ui/workbench/canvas-drag';
import { resetViewFit } from '../ui/workbench/layout';
import { findDropTargets } from '../ui/workbench/wires/drop-targets';
import { createCanvasEnv, DESKTOP, type CanvasEnv, type Pt } from './helpers/canvas-env';
import { captureSnapshot } from './helpers/project-state';
import { canvasSelection } from '../store/canvas-selection';

let env: CanvasEnv;
let recompute: ReturnType<typeof vi.fn<() => void>>;
let capture: ReturnType<typeof vi.fn<(id: number) => void>>;
let optionalPin: string;

const inst = () => state.active[0]; // undo creates new instances
/** The wire ends come in the order of the connected pins; the optional one is the last that was connected. */
const wireEnd = (pinId = optionalPin, of = inst()): SVGElement => {
  const connected = getCompDef(of.compId)!.pins.filter((p) => of.pinMap[p.id]).map((p) => p.id);
  return document.querySelectorAll<SVGElement>(`#handlesLayer .wire-net-group[data-inst-id="${of.instanceId}"]`)[connected.indexOf(pinId)];
};
const spot = (end: Element): Pt => {
  const dot = end.querySelector('.drag-dot')!;
  return env.toClient({ x: Number(dot.getAttribute('cx')), y: Number(dot.getAttribute('cy')) });
};
/** The spot of the first target this accepts, as the drag that is under way offers it. */
const dropSpot = (of: ActiveComponentInstance, pinId: string, accepts: (boardPinId: string) => boolean): { boardPinId: string; at: Pt } => {
  const def = getCompDef(of.compId)!;
  const { boardPinId, masterPt } = findDropTargets(of, def, def.pins.find((p) => p.id === pinId)!)!.valid.find((x) => accepts(x.boardPinId))!;
  return { boardPinId, at: env.toClient(masterPt) };
};
const picture = (): string => ['wiresLayer', 'handlesLayer', 'dragOverlayLayer'].map((id) => document.getElementById(id)!.innerHTML).join('\n');
const click = (target: Element, type = 'click'): boolean => target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));

beforeAll(() => { env = createCanvasEnv(); });
afterAll(() => env.restoreWindow());

beforeEach(async () => {
  recompute = vi.fn();
  capture = vi.fn();
  env.reset(recompute);
  env.svg.setPointerCapture = capture;
  env.setViewport(DESKTOP);
  settingsStore.applyPreset('professional');
  await addComponent('joystick-2axis');
  optionalPin = getCompDef('joystick-2axis')!.pins.find((p) => p.tier === 'optional')!.id;
  expect(activateOptionalPin(inst().instanceId, optionalPin)).toBe(true);
  resetViewFit();
  canvasSelection.set(null);
  appBus.emit('workspace:recompute');
  resetHistory();
  recompute.mockClear();
});
afterEach(() => {
  Reflect.deleteProperty(env.svg, 'setPointerCapture');
  env.release();
  settingsStore.applyPreset('beginner');
});

describe('#128 wire end with the mouse', () => {
  it('a press lights the free pins up; lifted in place, also with a wobble, it leaves everything to the click', () => {
    const before = captureSnapshot();
    const look = picture();
    for (const wobble of [0, 1, 4]) {
      const end = wireEnd();
      const at = spot(end);
      env.pointer('pointerdown', end, 1, at, 'mouse');
      expect(document.getElementById('dragOverlayLayer')!.childElementCount).toBeGreaterThan(0);
      expect(env.svg.classList.contains('wiring-drag')).toBe(true);
      if (wobble) env.pointer('pointermove', window, 1, { x: at.x + wobble, y: at.y }, 'mouse');
      env.pointer('pointerup', window, 1, { x: at.x + wobble, y: at.y }, 'mouse');

      expect(end.isConnected, `${wobble} px`).toBe(true); // no click without the element that was pressed
      expect(capture).not.toHaveBeenCalled(); // captured, the click would go to the canvas
      expect(recompute).not.toHaveBeenCalled();
      expect(picture()).toBe(look);
      expect(env.svg.classList.contains('wiring-drag')).toBe(false);
      expect(canvasDrags.active).toBe(false);
      expect(canvasSelection.moduleId()).toBeNull();
    }
    expect(captureSnapshot()).toBe(before);
    expect(getHistoryDepth().undo).toBe(0);
  });

  it('a click selects the module, a second one keeps it', () => {
    click(wireEnd());
    expect(canvasSelection.moduleId()).toBe(inst().instanceId);
    click(wireEnd());
    expect(canvasSelection.moduleId()).toBe(inst().instanceId);
    expect(recompute).toHaveBeenCalledTimes(1);
  });

  it('a double click disconnects an optional pin in one undo step', async () => {
    const board = inst().pinMap[optionalPin];
    click(wireEnd());
    click(wireEnd());
    click(wireEnd(), 'dblclick');
    expect(inst().pinMap[optionalPin]).toBeUndefined();
    expect(getHistoryDepth().undo).toBe(1);
    await performUndo();
    expect(inst().pinMap[optionalPin]).toBe(board);
  });

  it('past the threshold it is a drag: the pointer is captured once and the drop rewires', () => {
    const end = wireEnd();
    const at = spot(end);
    const board = inst().pinMap[optionalPin];
    env.pointer('pointerdown', end, 1, at, 'mouse');
    const { boardPinId, at: to } = dropSpot(inst(), optionalPin, (pin) => pin !== board);
    env.pointer('pointermove', window, 1, { x: (at.x + to.x) / 2, y: (at.y + to.y) / 2 }, 'mouse');
    env.pointer('pointermove', window, 1, to, 'mouse');
    expect(capture).toHaveBeenCalledTimes(1);
    env.pointer('pointerup', window, 1, to, 'mouse');
    expect(inst().pinMap[optionalPin]).toBe(boardPinId);
    expect(getHistoryDepth().undo).toBe(1);
    expect(recompute).toHaveBeenCalledTimes(1);
  });

  // #54: back on its own header the supply pin stayed at 3.3 V, because the module "was there already".
  it('the supply pin of an I2C module goes to 3.3 V and back to its own header', async () => {
    const def = CATALOG.components.find((c) => c.i2cHeaderSelectable && moduleSupportsDualPower(c))!;
    await addComponent(def.id);
    const { i2cHeader } = state.active[1];
    const vcc = def.pins.find((p) => p.role === 'I2C_VCC')!.id;
    const pinOf = (): string => state.active[1].pinMap[vcc]!;
    const headerVcc = getActiveBoard().i2cHeaders[i2cHeader!].VCC!;
    const dragVccTo = (boardPin: string): void => {
      const end = wireEnd(vcc, state.active[1]);
      env.pointer('pointerdown', end, 1, spot(end), 'mouse');
      const { at: to } = dropSpot(state.active[1], vcc, (pin) => pin === boardPin);
      env.pointer('pointermove', window, 1, to, 'mouse');
      env.pointer('pointerup', window, 1, to, 'mouse');
    };
    expect(pinOf()).toBe(headerVcc);
    resetHistory();
    dragVccTo('PWR_3V3');
    expect(getActiveBoard().pins[pinOf()].caps).toContain('3V3');
    dragVccTo(headerVcc);
    expect([pinOf(), state.active[1].i2cHeader, getHistoryDepth().undo]).toEqual([headerVcc, i2cHeader, 2]);
  });
});
