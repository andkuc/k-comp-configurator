// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #95 One finger on the Hardware canvas: select, then drag; tap, second tap, long-press; and every drag of the canvas is
// put back by a second finger or a cancelled pointer. The mouse keeps its handlers and thresholds.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardOf } from '../boards';
import { addDiscretePart, assignPartPinNet, connectPartPins, createEmptyCircuit } from '../core/circuit';
import { getCompDef } from '../core/hardware';
import { settingsStore } from '../store';
import { appBus } from '../store/bus';
import { addComponent, getHistoryDepth } from '../store/project';
import { resetHistory } from '../store/project/history';
import { syncHardwareCircuitUi } from '../ui/circuit-bridge';
import { GESTURE_DEFAULTS } from '../ui/input/gestures';
import { closeSheet } from '../ui/layout/sheet';
import { canvasDrags, getCanvasPhase } from '../ui/workbench/canvas-drag';
import { refreshTouchHitSizes, resetViewFit } from '../ui/workbench/layout';
import { setHoveredNet } from '../ui/workbench/wires/net-highlight';
import { createCanvasEnv, type CanvasEnv, type Pt } from './helpers/canvas-env';
import { derive, state } from './helpers/project-state';
import { canvasSelection } from '../store/canvas-selection';
import { getViewBox, setViewBox } from '../ui/workbench/view-box';

let env: CanvasEnv;
let svg: SVGSVGElement;
let module: string;
let partA: string;
let partB: string;

const q = <T extends Element = SVGElement>(sel: string): T => {
  const el = document.querySelector<T>(sel);
  if (!el) throw new Error(`missing ${sel}`);
  return el;
};
const inst = () => state.active.find((i) => i.instanceId === module)!;
const part = (id: string) => state.circuit!.parts.find((p) => p.id === id)!;
const sheetTitle = (): string | null => document.querySelector('.sheet-title')?.textContent ?? null;
const sheetItems = (): string[] => Array.from(document.querySelectorAll('.sheet-item-lbl')).map((el) => el.textContent ?? '');
const pickAction = (label: string): void =>
  Array.from(document.querySelectorAll<HTMLElement>('.sheet-item')).find((el) => el.textContent?.includes(label))!.click();
const info = (): string | null => {
  const tip = document.getElementById('boardTooltip')!;
  return tip.classList.contains('is-pinned') && !tip.classList.contains('hidden') ? tip.textContent : null;
};
const START: Pt = { x: 200, y: 200 };
const tap = (target: Element, pt: Pt = START, id = 1): void => {
  env.pointer('pointerdown', target, id, pt);
  env.pointer('pointerup', window, id, pt);
  // The browser looks up the target of the click anew: a tap that rendered the canvas hits the new element
  (target.isConnected ? target : svg).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
};
const drag = (target: Element, by: Pt, type = 'touch', id = 1): void => {
  env.pointer('pointerdown', target, id, START, type);
  env.pointer('pointermove', window, id, { x: START.x + by.x, y: START.y + by.y }, type);
};

/** Everything the user could have changed, and everything the canvas shows. */
const design = (): string => JSON.stringify({
  active: state.active.map((i) => [i.pinMap, i.attachments ?? null, i.wireWaypoints ?? null, i.customPos ?? null, i.rotation || 0]),
  circuit: state.circuit
});
const LAYERS = ['componentsLayer', 'wiresLayer', 'handlesLayer', 'circuitLayer', 'circuitWiresLayer', 'dragOverlayLayer'];
const picture = (): string => LAYERS.map((id) => q(`#${id}`).innerHTML).join('\n');

const card = (): SVGElement => q(`#componentsLayer .comp-card-svg[data-inst-id="${module}"]`);
const partEl = (id: string): Element => q(`[data-circuit-card="${id}"]`);
const pinEl = (id: string, pin: string): Element => q(`[data-circuit-pin="${id}"][data-pin-id="${pin}"]`);
const boardWire = (): string => `[data-circuit-wire="bwire::${partA}::1"]`;

/** Every drag of the Hardware canvas; `select` brings touch into the state where it may start. */
const DRAGS: Array<{ name: string; el: () => Element; select: () => void; immediateWithMouse?: boolean }> = [
  { name: 'module card', el: card, select: () => tap(card()) },
  { name: 'rotation knob', el: () => card().querySelector('.comp-rotate-handle')!, select: () => tap(card()), immediateWithMouse: true },
  { name: 'module wire segment', el: () => q(`#wiresLayer [data-inst-id="${module}"] .wire-seg-hit`), select: () => tap(card()) },
  { name: 'module wire end', el: () => q(`#handlesLayer .wire-drag-handle[data-inst-id="${module}"]`), select: () => tap(card()), immediateWithMouse: true },
  { name: 'optional-pin pad', el: () => card().querySelector('.opt-pin-pad')!, select: () => tap(card()) },
  { name: 'circuit part', el: () => partEl(partA), select: () => tap(partEl(partA)) },
  { name: 'circuit pin', el: () => pinEl(partA, '2'), select: () => tap(partEl(partA)) },
  { name: 'circuit wire segment', el: () => q(`${boardWire()} .wire-seg-hit`), select: () => tap(q(`${boardWire()} .wire-hit-path`)) },
  { name: 'circuit wire end', el: () => q(`${boardWire()} .wire-drag-handle`), select: () => tap(q(`${boardWire()} .wire-hit-path`)), immediateWithMouse: true }
];

beforeAll(async () => {
  env = createCanvasEnv();
  svg = env.svg;
});
afterAll(() => env.restoreWindow());

beforeEach(async () => {
  env.reset(() => { void syncHardwareCircuitUi(derive()); });
  settingsStore.applyPreset('professional');
  await addComponent('joystick-2axis');
  module = state.active[0].instanceId;
  const board = boardOf(state);
  const a = addDiscretePart(createEmptyCircuit(board.id), 'resistor', { workbenchPos: { x: 960, y: 120 }, rotation: 0 });
  const b = addDiscretePart(a.doc, 'led', { workbenchPos: { x: 1100, y: 300 }, rotation: 0 });
  partA = a.part.id;
  partB = b.part.id;
  state.circuit = assignPartPinNet(b.doc, board, partA, '1', { kind: 'board-pin', boardPinId: 'D8' });
  await syncHardwareCircuitUi(derive());
  resetViewFit();
  tap(svg); // nothing selected, whatever the test before left behind
  appBus.emit('workspace:recompute');
  resetHistory();
  window.dispatchEvent(new Event('blur')); // the tap above is not the first half of a double tap
});
afterEach(() => {
  vi.useRealTimers();
  closeSheet();
  env.release();
  settingsStore.applyPreset('beginner');
});

describe('#95 every canvas drag can be taken back', () => {
  for (const d of DRAGS) {
    it(`${d.name}: a second finger or a cancelled pointer restores it, with touch, pen and mouse`, () => {
      const ways: Array<[string, string, () => void]> = [
        ['touch', 'pinch', () => env.pointer('pointerdown', svg, 2, { x: 60, y: 60 })],
        ['touch', 'pointercancel', () => env.pointer('pointercancel', window, 1, START)],
        ['pen', 'pointercancel', () => env.pointer('pointercancel', window, 1, START, 'pen')],
        ['mouse', 'pointercancel', () => env.pointer('pointercancel', window, 1, START, 'mouse')]
      ];
      const fit = (): void => { resetViewFit(); refreshTouchHitSizes(); }; // a pinch leaves its zoom and hit sizes behind
      d.select();
      appBus.emit('tooltip:hide');
      setHoveredNet(null); // the pinned info goes with the first drag, and its net highlight with it
      fit();
      const [designBefore, pictureBefore] = [design(), picture()];
      for (const [type, way, takeBack] of ways) {
        const at = `${type}, ${way}`;
        drag(d.el(), { x: 40, y: 30 }, type);
        env.pointer('pointermove', window, 1, { x: START.x + 60, y: START.y + 45 }, type);
        expect(canvasDrags.active, at).toBe(true);
        expect(picture(), at).not.toBe(pictureBefore);
        takeBack();
        expect(canvasDrags.active, at).toBe(false);
        expect(getCanvasPhase() === 'pinching', at).toBe(way === 'pinch');
        // The fingers go on and lift: nothing left to change
        env.pointer('pointermove', window, 1, { x: START.x + 90, y: START.y }, type);
        env.pointer('pointerup', window, 1, START, type);
        env.pointer('pointerup', window, 2, { x: 60, y: 60 }, type);
        fit();
        expect(design(), at).toBe(designBefore);
        expect(picture(), at).toBe(pictureBefore);
        expect(getHistoryDepth().undo, at).toBe(0);
        expect(svg.getAttribute('class') ?? '', at).not.toMatch(/dragging|rotating|wiring|panning|hovering/);
      }
    });

    it(`${d.name}: starts after 4 px with the mouse and 8 px with a finger`, () => {
      const at = (dx: number, type: string): boolean => {
        const before = picture();
        env.pointer('pointerdown', d.el(), 1, START, type);
        env.pointer('pointermove', window, 1, { x: START.x + dx, y: START.y }, type);
        const changed = picture() !== before || svg.getAttribute('class')?.match(/dragging|wiring/) !== null;
        env.pointer('pointercancel', window, 1, START, type);
        return changed;
      };
      d.select();
      expect(at(4, 'mouse')).toBe(Boolean(d.immediateWithMouse));
      expect(at(5, 'mouse')).toBe(true);
      expect([at(7.9, 'touch'), at(9, 'touch')]).toEqual([false, true]);
      expect([at(7.9, 'pen'), at(9, 'pen')]).toEqual([false, true]);
    });

    it(`${d.name}: without a selection the finger only moves the view`, () => {
      const before = design();
      const viewBox = svg.getAttribute('viewBox');
      drag(d.el(), { x: 40, y: 30 });
      expect(canvasDrags.active).toBe(false);
      expect([svg.classList.contains('panning'), getCanvasPhase()]).toEqual([true, 'dragging']);
      expect(svg.getAttribute('viewBox')).not.toBe(viewBox);
      env.pointer('pointerup', window, 1, { x: START.x + 40, y: START.y + 30 });
      expect(design()).toBe(before);
      expect(getHistoryDepth().undo).toBe(0);
      expect(canvasSelection.moduleId()).toBeNull();
    });
  }

  it('a selected card and part really move, with one undo step each', () => {
    tap(card());
    drag(card(), { x: 40, y: 30 });
    env.pointer('pointerup', window, 1, { x: START.x + 40, y: START.y + 30 });
    expect(inst().customPos).toBeTruthy();
    expect(getHistoryDepth().undo).toBe(1);
    tap(partEl(partA));
    expect(info()).not.toBeNull();
    drag(partEl(partA), { x: 40, y: 30 });
    expect(info()).toBeNull();
    env.pointer('pointerup', window, 1, { x: START.x + 40, y: START.y + 30 });
    expect(part(partA).workbenchPos).not.toEqual({ x: 960, y: 120 });
    expect(getHistoryDepth().undo).toBe(2);
  });
});

describe('#263 wires laid by hand', () => {
  const WIRES = { board: () => boardWire(), other: () => `[data-circuit-wire="bwire::${partB}::K"]`, between: () => '[data-circuit-wire^="nwire"]' };
  const route = (wire: string): string => q(`${wire} .wire-stroke`).getAttribute('d')!;
  const routes = (): string[] => Object.values(WIRES).map((wire) => route(wire()));
  const letGo = (): void => env.pointer('pointerup', window, 1, { x: START.x + 40, y: START.y + 30 }, 'mouse');

  /** Two parts with a wire between them, and one of each to D8. Somebody pulls a piece of all three wires aside. */
  beforeEach(async () => {
    const joined = connectPartPins(state.circuit!, partA, '2', partB, 'A').doc;
    state.circuit = assignPartPinNet(joined, boardOf(state), partB, 'K', { kind: 'board-pin', boardPinId: 'D8' });
    await syncHardwareCircuitUi(derive());
    for (const [i, wire] of Object.values(WIRES).entries()) {
      const before = route(wire());
      drag(q(`${wire()} .wire-seg-hit`), { x: 40, y: 30 }, 'mouse');
      letGo();
      expect(route(wire())).not.toBe(before);
      expect(state.circuit!.laidWires).toHaveLength(i + 1);
    }
  });

  it.each(['first', 'second'])('the %s part moves: its wires find a new way, the others keep theirs, and the picture is the same after the drop', (which) => {
    const [boardRoute, otherRoute] = routes();
    drag(partEl(which === 'first' ? partA : partB), { x: 40, y: 30 }, 'mouse');
    const onTheMove = routes();
    letGo();
    expect(routes()).toEqual(onTheMove);
    expect(which === 'first' ? routes()[1] : routes()[0]).toBe(which === 'first' ? otherRoute : boardRoute);
    expect(state.circuit!.laidWires).toHaveLength(1);
  });

  it('↺ gives a wire its own way back, one step to undo', () => {
    const [undo, laid] = [getHistoryDepth().undo, routes()];
    q(`${WIRES.between()} .wire-hit-path`).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(routes().map((d, i) => d === laid[i])).toEqual([true, true, false]);
    expect([state.circuit!.laidWires?.length, getHistoryDepth().undo]).toEqual([2, undo + 1]);
  });
});

describe('#95 taps', () => {
  it('module card: selects with info, then the action sheet; rotate and remove work from there', () => {
    tap(card());
    expect(canvasSelection.moduleId()).toBe(module);
    expect(info()).toContain('tap again for actions');
    expect(sheetTitle()).toBeNull();
    tap(card());
    expect(info()).toBeNull();
    expect(sheetItems()).toEqual(['Rotate 90°', 'Info & PDF docs', 'Remove']);
    pickAction('Rotate');
    expect(inst().rotation).toBe(90);
    expect(getHistoryDepth().undo).toBe(1);
    tap(card());
    expect(sheetItems()).toContain('Reset position and rotation');
    pickAction('Reset position');
    expect(inst().rotation).toBe(0);
    expect(getHistoryDepth().undo).toBe(2);
    tap(card());
    pickAction('Remove');
    expect(state.active).toEqual([]);
  });

  it('[i] [↻] [✕] belong to the card until it is selected', () => {
    tap(card().querySelector('.comp-quick-remove')!);
    expect(state.active).toHaveLength(1);
    expect(canvasSelection.moduleId()).toBe(module);
    tap(card().querySelector('.comp-quick-rotate')!);
    expect(inst().rotation).toBe(90);
    expect(sheetTitle()).toBeNull();
    tap(card().querySelector('.comp-quick-remove')!);
    expect(state.active).toEqual([]);
  });

  it('module wire: selects the module, lights the net up, names the wire in the sheet', () => {
    const seg = (): Element => q(`#wiresLayer [data-inst-id="${module}"] .wire-seg-hit`);
    tap(seg());
    expect(canvasSelection.moduleId()).toBe(module);
    expect(svg.classList.contains('net-hovering')).toBe(true);
    expect(info()).not.toMatch(/click/i);
    tap(seg());
    expect(sheetTitle()).toMatch(/ • /);
    expect(sheetItems()).toContain('Rotate 90°');
    closeSheet();
    drag(seg(), { x: 40, y: 30 });
    env.pointer('pointerup', window, 1, { x: START.x + 40, y: START.y + 30 });
    expect(Object.keys(inst().wireWaypoints ?? {})).toHaveLength(1);
    tap(seg());
    tap(seg());
    pickAction('Reset wire path');
    expect(Object.keys(inst().wireWaypoints ?? {})).toHaveLength(0);
  });

  it('circuit part and wire: select one thing at a time, rotate and delete by touch alone', () => {
    tap(card());
    tap(partEl(partA));
    expect(canvasSelection.moduleId()).toBeNull();
    expect(info()).toContain('R1');
    tap(partEl(partA));
    expect(sheetItems()).toEqual(['Rotate 90°', 'Properties', 'Remove']);
    pickAction('Rotate');
    expect(part(partA).rotation).toBe(90);
    const wire = (): Element => q(`${boardWire()} .wire-hit-path`);
    const selected = (): boolean => !!document.querySelector(`${boardWire()} [data-del-circuit-wire]`);
    expect(selected()).toBe(false);
    tap(wire());
    expect(selected()).toBe(true);
    expect(info()).toContain('R1:Pin 1');
    tap(wire());
    expect(sheetItems()).toEqual(['Delete wire']);
    closeSheet();
    // ✕ shows up where the finger selected the wire: a double tap there must not delete it
    tap(q('[data-del-circuit-wire]'));
    expect(part(partA).pinNets['1']).toBeTruthy();
    expect(sheetItems()).toEqual(['Delete wire']);
    pickAction('Delete');
    expect(part(partA).pinNets['1']).toBeFalsy();
  });

  it('circuit pin: second tap starts a wire, the next tap on a pin connects, one beside it cancels', () => {
    const banner = (): boolean => !q('#circuitWireBanner').classList.contains('hidden');
    tap(pinEl(partA, '2'));
    expect(banner()).toBe(false);
    tap(pinEl(partA, '2'));
    expect(banner()).toBe(true);
    expect(q('#circuitWireBanner').textContent).toContain('Tap');
    expect(document.querySelectorAll('#dragOverlayLayer .pin-drop-target').length).toBeGreaterThan(5);
    expect(document.querySelectorAll('#dragOverlayLayer path')).toHaveLength(0); // no cable without a pointer
    tap(svg);
    expect(banner()).toBe(false);
    expect(part(partA).pinNets['2']).toBeFalsy();

    tap(pinEl(partA, '2'));
    tap(pinEl(partA, '2'));
    tap(pinEl(partB, 'A'));
    expect(part(partA).pinNets['2']).toBe(part(partB).pinNets.A);
    expect(part(partA).pinNets['2']).toBeTruthy();

    tap(pinEl(partB, 'K'));
    tap(pinEl(partB, 'K'));
    tap(q('.kcomp-pin-hit[data-pin="D9"]'));
    expect(part(partB).pinNets.K).toBe('NET_D9');
    expect(banner()).toBe(false);
  });

  it('a part is wired to the DC jack by taps', () => {
    for (const [from, to, net] of [['1', 'DCJ_PLUS', 'NET_DC_IN'], ['2', 'DCJ_MINUS', 'NET_GND'], ['2', 'PWR_VIN', 'NET_VIN']] as const) {
      tap(pinEl(partA, from));
      tap(pinEl(partA, from));
      tap(q(`.kcomp-pin-hit[data-pin="${to}"]`));
      expect(part(partA).pinNets[from], to).toBe(net);
    }
  });

  it.each([
    ['DCJ_PLUS', /at least 7\.8 V.*S4.*EXT/],
    ['EXT_VIN', /at least 7\.0 V.*S4.*EXT/],
    ['PWR_VIN', /at least 7\.0 V.*S4.*EXT/],
    ['DCJ_MINUS', /GND/],
    ['PWR_5V', /available/i]
  ])('a tap on the supply pin %s tells what it needs', (pin, text) => {
    tap(q(`.kcomp-pin-hit[data-pin="${pin}"]`));
    expect(info()).toMatch(text);
  });

  it('board pin informs only, onboard zones switch on the second tap, DIP switches on the first', () => {
    const pin = q('.kcomp-pin-hit[data-pin="D8"]');
    tap(pin);
    expect(info()).toContain('D8');
    tap(pin);
    expect(info()).toBeNull();
    const zone = q('.ob-pcb-hit');
    const id = zone.getAttribute('data-ob-hit')!;
    const before = Boolean(state.onboard[id]);
    tap(zone);
    expect(Boolean(state.onboard[id])).toBe(before);
    expect(info()).toMatch(/tap again|used/i);
    tap(zone);
    expect(Boolean(state.onboard[id])).toBe(!before);
    const undo = getHistoryDepth().undo;
    const dip = derive().dipStates.find((d) => !d.forcedOff && !d.lockedOn)!;
    tap(q(`[data-dip="${dip.id}"]`));
    expect(getHistoryDepth().undo).toBeGreaterThan(undo);
  });

  it('optional-pin pad: explains itself, connects on the second tap', () => {
    const pad = (): Element => card().querySelector('.opt-pin-pad')!;
    const pin = pad().getAttribute('data-opt-pin')!;
    expect(getCompDef(inst().compId)!.pins.find((p) => p.id === pin)?.tier).toBe('optional');
    tap(pad());
    expect(inst().pinMap[pin]).toBeFalsy();
    expect(info()).toContain(pin);
    tap(pad());
    expect(inst().pinMap[pin]).toBeTruthy();
  });

  it('empty canvas: clears the selection, a double tap fits the view, a tap outside hides the info', () => {
    vi.useFakeTimers();
    tap(card());
    tap(svg, { x: 20, y: 20 });
    expect(canvasSelection.moduleId()).toBeNull();
    vi.advanceTimersByTime(1000);
    setViewBox({ x: 0, y: 0, w: 500, h: 261 });
    tap(svg, { x: 20, y: 20 });
    expect(getViewBox().w).toBe(500);
    tap(svg, { x: 20, y: 20 });
    expect(getViewBox().w).not.toBe(500);
    tap(card());
    expect(info()).not.toBeNull();
    env.pointer('pointerdown', document.body, 1, START);
    expect(info()).toBeNull();
    expect(canvasSelection.moduleId()).toBe(module);
  });

  it('the nearest pin under the finger counts, but not one that a card covers', () => {
    const rect = (x: number, y: number): DOMRect => ({ left: x - 12, right: x + 12, top: y - 12, bottom: y + 12, width: 24, height: 24, x, y, toJSON: () => ({}) });
    const [far, near] = ['D7', 'D8'].map((p) => q<SVGElement>(`#boardMount circle.kcomp-pin-hit[data-pin="${p}"]`));
    far.getBoundingClientRect = () => rect(START.x - 9, START.y);
    near.getBoundingClientRect = () => rect(START.x + 3, START.y);
    let stack: Element[] = [far, near];
    document.elementsFromPoint = () => stack;
    try {
      tap(far);
      expect(info()).toContain('D8');
      tap(svg, { x: 20, y: 20 });
      stack = [card(), near];
      tap(card());
      expect(canvasSelection.moduleId()).toBe(module);
      expect(info()).not.toContain('D8');
      // Selected and covered by another element: the drag still gets it
      stack = [far, card()];
      drag(far, { x: 40, y: 30 });
      expect(svg.classList.contains('comp-dragging')).toBe(true);
      expect(card().getAttribute('transform')).toMatch(/^translate\((?!0, 0\))/);
    } finally {
      delete (document as { elementsFromPoint?: unknown }).elementsFromPoint;
    }
  });
});

describe('#95 long-press, native events and the mouse', () => {
  const hold = (el: Element, type = 'touch'): void => {
    vi.useFakeTimers();
    env.pointer('pointerdown', el, 1, START, type);
    vi.advanceTimersByTime(GESTURE_DEFAULTS.longPressMs);
  };

  it('opens the actions at once, with finger and pen; moving on or lifting afterwards does nothing', () => {
    for (const type of ['touch', 'pen']) {
      tap(svg, { x: 20, y: 20 });
      const before = design();
      hold(partEl(partA), type);
      expect(sheetItems(), type).toEqual(['Rotate 90°', 'Properties', 'Remove']);
      env.pointer('pointermove', window, 1, { x: START.x + 60, y: START.y }, type);
      env.pointer('pointerup', window, 1, { x: START.x + 60, y: START.y }, type);
      partEl(partA).dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      expect(design(), type).toBe(before);
      expect(sheetTitle(), type).not.toBeNull();
      expect([svg.classList.contains('panning'), getCanvasPhase()], type).toEqual([false, 'idle']);
      closeSheet();
      vi.useRealTimers();
    }
  });

  it('is off for the mouse, on bare canvas and once the finger moved', () => {
    hold(partEl(partA), 'mouse');
    expect(sheetTitle()).toBeNull();
    env.pointer('pointerup', window, 1, START, 'mouse');
    hold(svg);
    env.pointer('pointerup', window, 1, START);
    env.pointer('pointerdown', partEl(partA), 1, START);
    env.pointer('pointermove', window, 1, { x: START.x + 12, y: START.y });
    vi.advanceTimersByTime(1000);
    expect(sheetTitle()).toBeNull();
    env.pointer('pointerup', window, 1, { x: START.x + 12, y: START.y });
  });

  it('Android sends its own context menu for a long-press: only the sheet answers, right-click still rotates', () => {
    const menu = (el: Element): MouseEvent => {
      const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
      el.dispatchEvent(ev);
      return ev;
    };
    hold(partEl(partA));
    expect(menu(partEl(partA)).defaultPrevented).toBe(true);
    expect(part(partA).rotation || 0).toBe(0);
    env.pointer('pointerup', window, 1, START);
    closeSheet();
    env.pointer('pointerdown', svg, 1, START);
    expect(menu(svg).defaultPrevented).toBe(true); // else the browser takes the finger away
    env.pointer('pointerup', window, 1, START);
    env.pointer('pointerdown', partEl(partA), 1, START, 'mouse', 2);
    menu(partEl(partA));
    expect(part(partA).rotation).toBe(90);
    env.pointer('pointerdown', partEl(partA), 1, START, 'pen', 2);
    menu(partEl(partA));
    expect(part(partA).rotation).toBe(180);
  });

  it('a tapped click reaches no canvas handler but still closes popovers', () => {
    const outside = vi.fn();
    const onCanvas = vi.fn();
    document.addEventListener('click', outside);
    svg.addEventListener('click', onCanvas);
    try {
      tap(card());
      expect(outside).toHaveBeenCalledTimes(1);
      expect(onCanvas).not.toHaveBeenCalled();
      env.pointer('pointerdown', card(), 1, START, 'mouse');
      env.pointer('pointerup', window, 1, START, 'mouse');
      card().dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      expect(canvasSelection.moduleId()).toBeNull(); // the mouse toggles, as before
    } finally {
      document.removeEventListener('click', outside);
      svg.removeEventListener('click', onCanvas);
    }
  });

  it('hover belongs to mouse and pen: a finger that enters or leaves changes no tooltip', () => {
    const pin = q('.kcomp-pin-hit[data-pin="D8"]');
    const tip = q<HTMLElement>('#boardTooltip');
    env.pointer('pointerenter', pin, 1, START);
    expect(tip.classList.contains('hidden')).toBe(true);
    env.pointer('pointerenter', pin, 1, START, 'mouse');
    expect(tip.classList.contains('hidden')).toBe(false);
    expect(info()).toBeNull(); // follows the mouse, is not pinned
    env.pointer('pointerleave', pin, 1, START, 'mouse');
    expect(tip.classList.contains('hidden')).toBe(true);
    tap(pin);
    env.pointer('pointerleave', pin, 1, START);
    expect(info()).toContain('D8');
  });
});
