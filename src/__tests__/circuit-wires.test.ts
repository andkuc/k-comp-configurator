// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #263 Which wires a circuit has: `listCircuitWires()` says it, the Hardware canvas draws exactly these
import { beforeEach, describe, expect, it } from 'vitest';
import { boardOf } from '../boards';
import {
  addDiscretePart, assignPartPinNet, CORE_DISCRETE_PARTS, createEmptyCircuit, getDiscretePartDef, listCircuitWires, resolvePartPins
} from '../core/circuit';
import { boardToMaster } from '../core/routing';
import { projectStore } from '../store';
import { addComponent } from '../store/project';
import type { CircuitDocument, CircuitWire } from '../types';
import { getWorldCircuitPartPins } from '../ui/circuit/part-svg';
import { createDice, type Dice } from './design-record/dice';
import { found } from './helpers/mouse';
import { startApp } from './helpers/project-app';
import { state } from './helpers/project-state';

type Pt = { readonly x: number; readonly y: number };
/** A wire from a pin to a pin of the board or of a part. */
type Wire = `${string}-${string}`;

/** A circuit of these parts, called A, B, C …, with pins on nets: `{ 'A:1': 'D8', 'B:2': 'K1' }`. `K1`, `K2` … are nets of the circuit. */
function wire(partDefIds: ReadonlyArray<string>, ends: Readonly<Record<string, string>>, boardId = 'kcomp-v2'): CircuitDocument {
  const parts = partDefIds.reduce((doc, id, i) => {
    const { doc: next, part } = addDiscretePart(doc, id, { workbenchPos: { x: 200 + i * 220, y: 300 } });
    return { ...next, parts: next.parts.map((p) => (p === part ? { ...p, id: String.fromCharCode(65 + i) } : p)) };
  }, createEmptyCircuit(boardId));
  return Object.entries(ends).reduce((doc, [pin, end]) => {
    const [partId, pinId] = pin.split(':');
    const node = doc.nets.find(({ label }) => label === end);
    return assignPartPinNet(doc, boardOf(doc), partId, pinId, !/^K\d$/.test(end) ? { kind: 'board-pin', boardPinId: end }
      : node ? { kind: 'net', netId: node.id } : { kind: 'new-node', label: end });
  }, parts);
}

const nameOf = (w: CircuitWire): Wire => `${w.from.partId}:${w.from.pinId}-${w.kind === 'board' ? w.boardPinId : `${w.to.partId}:${w.to.pinId}`}`;
const wiresOf = (doc: CircuitDocument): Wire[] => [...listCircuitWires(doc).values()].flat().map(nameOf);

/** Up to eight parts of any kind, with their pins on the board, on nets of the circuit, or open. */
function roll(dice: Dice, boardId: string): CircuitDocument {
  const kinds = Array.from({ length: 1 + dice.below(8) }, () => dice.pick(CORE_DISCRETE_PARTS)!);
  const pins = kinds.flatMap((def, i) => resolvePartPins(def).map(({ id }) => `${String.fromCharCode(65 + i)}:${id}`));
  const ends = ['K1', 'K2', 'K3', ...Array.from({ length: 4 }, () => dice.pick(Object.keys(boardOf({ boardId }).pins))!)];
  return wire(kinds.map(({ id }) => id), Object.fromEntries(pins.filter(() => !dice.onceIn(4)).map((pin) => [pin, dice.pick(ends)!])), boardId);
}

describe('the wires of a circuit', () => {
  it('a pin on a net of the board has its own wire there', () => {
    expect(wiresOf(wire(['resistor', 'led'], { 'A:1': 'D8', 'A:2': 'H1_GND', 'B:K': 'H1_GND' }))).toEqual(['A:1-D8', 'A:2-H1_GND', 'B:K-H1_GND']);
  });

  it('pins on a net of the circuit are joined in a row, whatever was wired first', () => {
    const inARow = ['A:2-B:A', 'B:A-C:1'];
    expect(wiresOf(wire(['resistor', 'led', 'resistor'], { 'A:2': 'K1', 'B:A': 'K1', 'C:1': 'K1' }))).toEqual(inARow);
    expect(wiresOf(wire(['resistor', 'led', 'resistor'], { 'C:1': 'K1', 'B:A': 'K1', 'A:2': 'K1' }))).toEqual(inARow);
  });

  it('a pin alone on a net has none, but the net is listed: it has a place and with it a color', () => {
    const doc = wire(['resistor'], { 'A:1': 'K1', 'A:2': 'D8' });
    expect([...listCircuitWires(doc)].map(([, wires]) => wires.length)).toEqual([0, 1]);
  });

  it('two wires on the same net can end at different pins of the board: minus goes where plus goes', () => {
    const doc = wire(['battery', 'resistor'], { 'B:1': 'H1_GND', 'A:-': 'DCJ_MINUS', 'A:+': 'DCJ_PLUS' });
    expect(wiresOf(doc).sort()).toEqual(['A:+-DCJ_PLUS', 'A:--DCJ_MINUS', 'B:1-H1_GND']);
  });

  it('a pin or part nobody knows has none', () => {
    const doc = wire(['resistor', 'led'], { 'A:1': 'D8', 'B:A': 'D8' });
    const [resistor, led] = doc.parts;
    expect(wiresOf({ ...doc, parts: [{ ...resistor, pinNets: { ...resistor.pinNets, '9': 'NET_D8' } }, { ...led, partDefId: 'flux-capacitor' }] })).toEqual(['A:1-D8']);
  });

  it.each(['kcomp-v2', 'esp32-s3-devkit'])('in 300 random circuits for %s: one wire for each pin on the board, and one less than pins on the other nets', (boardId) => {
    const dice = createDice(263);
    let [toBoard, between] = [0, 0];
    for (let n = 0; n < 300; n++) {
      const doc = roll(dice, boardId);
      for (const [netId, wires] of listCircuitWires(doc)) {
        const pins = doc.parts.flatMap((part) => Object.entries(part.pinNets).filter(([, id]) => id === netId).map(([pinId]) => `${part.id}:${pinId}`));
        const isOfBoard = doc.nets.find(({ id }) => id === netId)!.scope === 'board';
        expect(wires.map(({ kind }) => kind)).toEqual(Array(isOfBoard ? pins.length : pins.length - 1).fill(isOfBoard ? 'board' : 'internal'));
        const joined = new Set(wires.flatMap((w) => [w.from, ...(w.kind === 'internal' ? [w.to] : [])]).map(({ partId, pinId }) => `${partId}:${pinId}`));
        if (pins.length > 1) expect([...joined].sort()).toEqual([...pins].sort());
        if (isOfBoard) toBoard += wires.length;
        else between += wires.length;
      }
    }
    expect([toBoard > 1000, between > 400]).toEqual([true, true]);
  });
});

describe('the Hardware canvas draws them', () => {
  /** Net, color, and the first and last point of each wire. */
  const drawn = (): Array<{ net: string; color: string; ends: Pt[] }> => [...document.querySelectorAll('#circuitWiresLayer .circuit-wire-group')].map((group) => {
    const line = group.querySelector('.wire-stroke')!;
    const numbers = line.getAttribute('d')!.match(/-?\d+(\.\d+)?/g)!.map(Number);
    return { net: group.getAttribute('data-net-id')!, color: line.getAttribute('stroke')!, ends: [numbers.slice(0, 2), numbers.slice(-2)].map(([x, y]) => ({ x, y })) };
  });

  const pinAt = (doc: CircuitDocument, partId: string, pinId: string): Pt => {
    const part = doc.parts.find(({ id }) => id === partId)!;
    return getWorldCircuitPartPins(getDiscretePartDef(part.partDefId)!, part.workbenchPos!, part.rotation, part.params).find((pin) => pin.pinId === pinId)!;
  };

  const near = ({ x, y }: Pt): Pt => ({ x: expect.closeTo(x, 0), y: expect.closeTo(y, 0) });

  beforeEach(() => startApp());

  // 40 circuits in four tests: each of them takes long to draw, and all in one test come close to its time limit
  it.each([0, 10, 20, 30])('each wire from pin to pin, in ten random circuits from number %i on', async (first) => {
    const dice = createDice(74);
    const circuits = Array.from({ length: first + 10 }, () => roll(dice, state.boardId)).slice(first);
    for (const [i, circuit] of circuits.entries()) {
      Object.assign(state, { circuit });
      projectStore.recompute();
      await found('#circuitLayer [data-circuit-card]');
      const expected = [...listCircuitWires(circuit)].flatMap(([net, wires]) => wires.map((w) => ({
        net,
        color: expect.any(String),
        ends: [
          near(pinAt(circuit, w.from.partId, w.from.pinId)),
          near(w.kind === 'board' ? boardToMaster(state, boardOf(state).pins[w.boardPinId].x, boardOf(state).pins[w.boardPinId].y) : pinAt(circuit, w.to.partId, w.to.pinId))
        ]
      })));
      expect(drawn(), `circuit ${first + i}`).toEqual(expected);
    }
  });

  it('one color for each net, the next one for the next net', async () => {
    Object.assign(state, { circuit: wire(['resistor', 'led', 'resistor'], { 'A:1': 'K1', 'A:2': 'K2', 'B:A': 'K2', 'B:K': 'K3', 'C:1': 'K3', 'C:2': 'K2' }) });
    projectStore.recompute();
    await found('#circuitWiresLayer .circuit-wire-group');
    // The net of A:1 has no wire yet, but the first color waits for it
    expect(drawn().map(({ color }) => color)).toEqual(['#a855f7', '#a855f7', '#ec4899']);
  });

  it('the name of a net of the circuit once, at its first wire', async () => {
    Object.assign(state, { circuit: wire(['resistor', 'resistor', 'resistor'], { 'A:1': 'K1', 'B:1': 'K1', 'C:1': 'K1', 'A:2': 'D8', 'B:2': 'K2', 'C:2': 'K2' }) });
    projectStore.recompute();
    await found('#circuitWiresLayer .circuit-wire-group');
    const names = [...document.querySelectorAll('#circuitWiresLayer .circuit-wire-group')].map((group) => group.querySelector('text')?.textContent ?? '');
    expect(names).toEqual(['K1', '', '', 'K2']);
  });

  it('wires that leave a part side by side turn off one after the other', async () => {
    Object.assign(state, { circuit: wire(['nmos'], { 'A:G': 'D5', 'A:D': 'D6', 'A:S': 'D7' }) });
    projectStore.recompute();
    await found('#circuitWiresLayer .circuit-wire-group');
    const turns = [...document.querySelectorAll('#circuitWiresLayer .wire-stroke')].map((line) => line.getAttribute('d')!.split(/[LQ]/)[1].trim().split(/\s+/)[1]);
    expect(new Set(turns).size).toBe(3);
  });

  it('a wire from a module to the nearest pin on its own net, however near another one is', async () => {
    await addComponent('sg90-180');
    const [servo] = state.active;
    const circuit = wire(['resistor', 'resistor', 'resistor'], { 'A:1': 'K1', 'B:1': 'K2', 'C:1': 'K1' });
    delete servo.pinMap['5V'];
    Object.assign(servo, { customPos: { x: 900, y: 500, w: 1, h: 1 }, supplyNets: { '5V': circuit.nets[0].id } });
    const at = [{ x: 100, y: 100 }, { x: 900, y: 420 }, { x: 700, y: 300 }];
    const placed = { ...circuit, parts: circuit.parts.map((part, i) => ({ ...part, workbenchPos: at[i] })) };
    Object.assign(state, { circuit: placed });
    projectStore.recompute();
    await found('[data-circuit-wire^="mwire"]');
    expect(drawn().at(-1)!.ends[1]).toEqual(near(pinAt(placed, 'C', '1')));
  });
});
