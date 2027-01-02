// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #208 "Fit" and the pictures of the canvas show the whole design: modules, parts of the circuit and all wires, also those that
// somebody laid by hand. On a phone the board alone fills the screen as long as there is nothing else.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assignPartPinNet, connectPartPins, disconnectCircuitPin, layCircuitWire } from '../core/circuit';
import { listPartBounds } from '../core/circuit-part-places';
import { BASE_VB } from '../core/constants';
import { boardOf } from '../boards';
import { projectStore } from '../store';
import { addComponent, performUndo, removeComponent, resetToNewDesign, setCarrierEnabled } from '../store/project';
import { uiSessionStore } from '../store/ui-session';
import type { CircuitDocument, ViewBoxRect } from '../types';
import { chooseBoard } from '../ui/board-switcher';
import { setMobileView } from '../ui/dom-utils';
import { takeCleanPicture } from '../ui/workbench/clean-picture';
import { getBoardBounds, zoomToBoard } from '../ui/workbench/layout';
import { getViewBox, setViewBox } from '../ui/workbench/view-box';
import { createDice, type Dice } from './design-record/dice';
import { found } from './helpers/mouse';
import { byId, startApp } from './helpers/project-app';
import { state } from './helpers/project-state';
import { circuitOf, instanceId, putCircuit } from './helpers/project-steps';

type Pt = { readonly x: number; readonly y: number };

/** What *Fit* shows of the design as it is now. */
function fit(): ViewBoxRect {
  byId('btnZoomFit').click();
  return { ...getViewBox() };
}

/** How far the points lie outside the view, 0 when it shows all of them. */
const outside = ({ x, y, w, h }: ViewBoxRect, points: ReadonlyArray<Pt>): number =>
  Math.max(0, ...points.flatMap((p) => [x - p.x, p.x - x - w, y - p.y, p.y - y - h]));

const cornersOfParts = (): Pt[] =>
  listPartBounds(state.circuit?.parts ?? []).flatMap(({ minX, minY, maxX, maxY }) => [{ x: minX, y: minY }, { x: maxX, y: maxY }]);

/** Points on a wire: its corners, and for a curve 20 places along the way. */
function pointsOf(d: string): Pt[] {
  const [first, ...numbers] = (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number).reduce<Pt[]>((pts, n, i, all) => (i % 2 ? [...pts, { x: all[i - 1], y: n }] : pts), []);
  if (!d.includes('C')) return [first, ...numbers];
  const [c1, c2, end] = numbers;
  const at = (k: keyof Pt, t: number): number => (1 - t) ** 3 * first[k] + 3 * (1 - t) ** 2 * t * c1[k] + 3 * (1 - t) * t ** 2 * c2[k] + t ** 3 * end[k];
  return Array.from({ length: 21 }, (_, i) => ({ x: at('x', i / 20), y: at('y', i / 20) }));
}

const drawnWires = (): Pt[][] => [...document.querySelectorAll('#masterSvg .wire-stroke')].map((wire) => pointsOf(wire.getAttribute('d')!));

/** Four parts and a servo with its supply from them, somewhere and turned, and with wires to the board and to each other. */
function scatter(dice: Dice): CircuitDocument {
  const BOARD_PINS = ['D5', 'D8', 'H1_GND', 'PWR_5V'];
  const place = (): Pt => ({ x: dice.below(2600) - 700, y: dice.below(1700) - 500 });
  const [servo] = state.active;
  let doc = circuitOf('resistor', 'led', 'nmos', 'relay');
  for (const { id, partDefId } of doc.parts) {
    const pins = partDefId === 'nmos' ? ['G', 'D', 'S'] : partDefId === 'relay' ? ['COIL1', 'COM'] : partDefId === 'led' ? ['A', 'K'] : ['1', '2'];
    for (const pin of pins) doc = assignPartPinNet(doc, boardOf(state), id, pin, { kind: 'board-pin', boardPinId: dice.pick(BOARD_PINS)! });
  }
  Object.assign(servo, { customPos: { ...servo.customPos, ...place() }, rotation: 30 * dice.below(12), supplyNets: { '5V': dice.pick(doc.nets)!.id } });
  return { ...doc, parts: doc.parts.map((part) => ({ ...part, workbenchPos: dice.onceIn(5) ? null : place(), rotation: 90 * dice.below(4) })) };
}

function show(circuit: CircuitDocument, wireMode: 'smart' | 'curved' = 'smart'): void {
  Object.assign(state, { circuit, wireMode });
  projectStore.recompute();
}

const partAt = (x: number, y: number, rotation = 0): CircuitDocument => {
  const doc = circuitOf('resistor');
  return { ...doc, parts: [{ ...doc.parts[0], workbenchPos: { x, y }, rotation }] };
};

beforeEach(() => startApp());

describe('Fit shows the whole design', () => {
  it('an empty board with its surroundings, and nothing changes for parts that lie in them', () => {
    expect(fit()).toEqual(BASE_VB);
    show(partAt(200, 300));
    expect(fit()).toEqual(BASE_VB);
    show(circuitOf('resistor', 'led', 'resistor', 'led')); // where the app puts them itself
    expect(fit()).toEqual(BASE_VB);
  });

  it.each([['below', 300, 1100, 0], ['above', 300, -700, 0], ['left of', -900, 300, 90], ['right of', 2300, 300, 270]])('a part %s the board, with room for its label', (_, x, y, rotation) => {
    show(partAt(x, y, rotation));
    const { x: left, y: top, w, h } = fit();
    const inside = { x: left + 40, y: top + 40, w: w - 80, h: h - 80 };
    expect(outside(inside, cornersOfParts())).toBe(0);
    expect(w / h).toBeCloseTo(BASE_VB.w / BASE_VB.h, 6);
  });

  it.each(['module', 'part'])('a wire of a %s that somebody laid far around, as long as the wires are straight', async (owner) => {
    const far = { x: 1900, y: 400 };
    await addComponent('bmp280');
    const doc = partAt(200, 300);
    const [{ id }] = doc.parts;
    let circuit = assignPartPinNet(doc, boardOf(state), id, '1', { kind: 'board-pin', boardPinId: 'D8' });
    if (owner === 'module') state.active[0].wireWaypoints = { SDA: [{ x: 600, y: 400 }, far] };
    else circuit = layCircuitWire(circuit, { kind: 'board', from: { partId: id, pinId: '1' }, boardPinId: 'D8' }, [far]);
    show(circuit);
    expect(outside(fit(), [{ x: far.x + 15, y: far.y }])).toBe(0);
    show(circuit, 'curved');
    expect(outside(fit(), [far]), 'curved wires go their own way').toBeGreaterThan(0);
  });

  it('no empty stretch where a wire was before it was taken off or led to another pin (#263)', () => {
    const board = boardOf(state);
    const doc = circuitOf('resistor', 'resistor');
    const [a, b] = doc.parts.map(({ id }) => id);
    const joined = connectPartPins(doc, a, '1', b, '1').doc;
    const laid = layCircuitWire(joined, { kind: 'internal', from: { partId: a, pinId: '1' }, to: { partId: b, pinId: '1' } }, [{ x: 1900, y: 400 }]);
    show(laid);
    expect(fit()).not.toEqual(BASE_VB);
    for (const without of [disconnectCircuitPin(laid, b, '1'), assignPartPinNet(laid, board, b, '1', { kind: 'board-pin', boardPinId: 'D8' })]) {
      show(without);
      expect(fit()).toEqual(BASE_VB);
    }
  });

  // 25 designs for each kind of wires, five in a test: all in one test come close to its time limit
  describe.each(['smart', 'curved'] as const)('all parts and wires of 25 random designs, wires: %s', (wireMode) => {
    it.each([0, 5, 10, 15, 20])('five of them from number %i on', async (first) => {
      const dice = createDice(208);
      let [wires, toServo] = [0, 0];
      await addComponent('sg90-180');
      delete state.active[0].pinMap['5V'];
      for (let n = 0; n < first; n++) scatter(dice);
      for (let n = first; n < first + 5; n++) {
        show(scatter(dice), wireMode);
        await found('#circuitWiresLayer .wire-stroke');
        const view = fit();
        expect(outside(view, cornersOfParts()), `parts of design ${n}`).toBe(0);
        expect(outside(view, drawnWires().flat()), `wires of design ${n}`).toBe(0);
        wires += drawnWires().length;
        toServo += document.querySelectorAll('[data-circuit-wire^="mwire"]').length;
      }
      expect([wires > 40, toServo]).toEqual([true, 5]);
    });
  });

  describe('curved wires swing out far', () => {
    /** Two resistors far from each other, whose first pins point up (or down) and hang together. */
    const pair = (y: number, rotation: number): CircuitDocument => {
      let doc = circuitOf('resistor', 'resistor');
      doc = assignPartPinNet(doc, boardOf(state), doc.parts[0].id, '1', { kind: 'new-node' });
      const [netId] = Object.values(doc.parts[0].pinNets);
      doc = assignPartPinNet(doc, boardOf(state), doc.parts[1].id, '1', { kind: 'net', netId });
      return { ...doc, parts: doc.parts.map((part, i) => ({ ...part, workbenchPos: { x: 300 + i * 600, y }, rotation })) };
    };
    /** How far wires leave the boxes of all parts above and below. */
    const swing = (): number => {
      const ys = (points: ReadonlyArray<Pt>): number[] => points.map(({ y }) => y);
      const [parts, wires] = [ys(cornersOfParts()), ys(drawnWires().flat())];
      return Math.max(Math.min(...parts) - Math.min(...wires), Math.max(...wires) - Math.max(...parts));
    };

    it.each([['up', -600, 90], ['down', 1100, 270]])('%s, between two parts', async (_, y, rotation) => {
      show(pair(y, rotation), 'curved');
      await found('#circuitWiresLayer .wire-stroke');
      expect(swing()).toBeGreaterThan(100);
      expect(outside(fit(), drawnWires().flat())).toBe(0);
    });

    it('from a module that takes its supply from a part a bit lower', async () => {
      await addComponent('sg90-180');
      const [servo] = state.active;
      const source = partAt(300, -780, 90);
      const circuit = assignPartPinNet(source, boardOf(state), source.parts[0].id, '1', { kind: 'new-node' });
      delete servo.pinMap['5V'];
      Object.assign(servo, { customPos: { x: 1000, y: -900, w: 1, h: 1 }, rotation: 90, supplyNets: { '5V': circuit.nets[0].id } });
      show(circuit, 'curved');
      await found('[data-circuit-wire^="mwire"]');
      expect(outside(fit(), drawnWires().flat())).toBe(0);
    });

    it('modules on the board alone need no more room than with straight wires', async () => {
      await addComponent('bmp280');
      for (const circuit of [null, partAt(200, 300)]) {
        Object.assign(state, { circuit, wireMode: 'smart' });
        const straight = fit();
        state.wireMode = 'curved';
        expect(fit()).toEqual(straight);
      }
    });
  });

  it('the wires below and above a board that is as high as the picture', async () => {
    await startApp('esp32-s3-devkit');
    state.carrierEnabled = false;
    show(partAt(300, 300));
    const { minX, minY, maxY } = getBoardBounds();
    expect(outside(fit(), [{ x: minX, y: minY - 60 }, { x: minX, y: maxY + 75 }])).toBe(0);
  });

  it('the picture for lab sheet, charter and SVG export has the same frame', () => {
    show(partAt(300, 1100));
    const { x, y, w, h } = fit();
    zoomToBoard(); // the picture does not depend on what somebody looks at
    expect(takeCleanPicture()!.getAttribute('viewBox')).toBe([x, y, w, h].map((v) => v.toFixed(1)).join(' '));
  });
});

describe('a fresh view on a phone', () => {
  const boardOnly = (): ViewBoxRect => { const now = getViewBox(); zoomToBoard(); const board = getViewBox(); setViewBox(now); return board; };
  const { innerWidth } = window;
  beforeEach(() => { vi.stubGlobal('innerWidth', 390); });
  afterEach(() => { vi.stubGlobal('innerWidth', innerWidth); vi.restoreAllMocks(); });

  it('New design, another board and the breadboard: the empty board fills the screen', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    show(partAt(300, 1100));
    resetToNewDesign();
    expect(getViewBox()).toEqual(boardOnly());
    await performUndo();
    expect(outside(getViewBox(), cornersOfParts()), 'undo brings the part back').toBe(0);
    await chooseBoard('esp32-s3-devkit');
    expect(getViewBox()).toEqual(boardOnly());
    const narrow = getBoardBounds();
    setCarrierEnabled(!state.carrierEnabled);
    expect(getBoardBounds()).not.toEqual(narrow);
    expect(getViewBox()).toEqual(boardOnly());
  });

  it('back to the board after a module came and went: a part of the circuit still counts', async () => {
    const comeAndGo = async (): Promise<void> => {
      setMobileView('parts');
      await addComponent('bmp280');
      removeComponent(instanceId());
      expect(uiSessionStore.get().needsMobileFit).toBe(true);
      setMobileView('board');
    };
    await comeAndGo();
    expect(getViewBox()).toEqual(boardOnly());
    putCircuit('resistor');
    await comeAndGo();
    expect(getViewBox()).toEqual(fit());
    expect(getViewBox()).not.toEqual(boardOnly());
  });
});
