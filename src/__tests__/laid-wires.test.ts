// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #263 The way somebody gave a wire by hand belongs to this wire alone. When the wire goes, or ends somewhere else, the way goes, too:
// before, it stayed in the project, and the next wire took it.
import { describe, expect, it } from 'vitest';
import { boardOf, listBoards } from '../boards';
import {
  addDiscretePart, assignPartPinNet, connectCommonGround, connectPartPins, cornersOfWire, createEmptyCircuit, disconnectCircuitInternalEdge,
  disconnectCircuitPin, layCircuitWire, listCircuitWires, moveCircuitPart, pinIdsOf, removeCircuitPart, rotateCircuitPart, updateDiscretePartParams
} from '../core/circuit';
import type { CircuitDocument, CircuitWire } from '../types';
import { createDice, type Dice } from './design-record/dice';

const WAY = [{ x: 900, y: 40 }, { x: 900, y: 600 }];

/** These parts, called A, B, C … */
const partsOf = (boardId: string, ...partDefIds: string[]): CircuitDocument => partDefIds.reduce((doc, id, i) => {
  const { doc: next, part } = addDiscretePart(doc, id, { workbenchPos: { x: 200 + i * 220, y: 300 } });
  return { ...next, parts: next.parts.map((p) => (p === part ? { ...p, id: String.fromCharCode(65 + i) } : p)) };
}, createEmptyCircuit(boardId));

const toBoard = (partId: string, pinId: string, boardPinId: string): CircuitWire => ({ kind: 'board', from: { partId, pinId }, boardPinId });
const between = (a: string, b: string, pinId = '1'): CircuitWire => ({ kind: 'internal', from: { partId: a, pinId }, to: { partId: b, pinId } });
const wire = (doc: CircuitDocument, partId: string, pinId: string, boardPinId: string): CircuitDocument =>
  assignPartPinNet(doc, boardOf(doc), partId, pinId, { kind: 'board-pin', boardPinId });
const layAll = (doc: CircuitDocument): CircuitDocument => [...listCircuitWires(doc).values()].flat().reduce((d, w) => layCircuitWire(d, w, WAY), doc);
const laid = (doc: CircuitDocument): CircuitWire[] => (doc.laidWires ?? []).map((l) => l.wire);

/** Three resistors, joined at their first pins: two wires, A to B and B to C. The second pin of A is at D8. Somebody laid all three. */
const threeInARow = (): CircuitDocument => {
  const parts = partsOf('kcomp-v2', 'resistor', 'resistor', 'resistor');
  return layAll(wire(connectPartPins(connectPartPins(parts, 'A', '1', 'B', '1').doc, 'B', '1', 'C', '1').doc, 'A', '2', 'D8'));
};

describe('a wire laid by hand', () => {
  it('has the corners somebody gave it last, to a tenth, until it may find its own way again', () => {
    const wires = [toBoard('A', '1', 'D8'), toBoard('A', '2', 'D7')];
    const doc = wire(wire(partsOf('kcomp-v2', 'resistor'), 'A', '1', 'D8'), 'A', '2', 'D7');
    const both = wires.reduce((d, w) => layCircuitWire(d, w, WAY), doc);
    const again = layCircuitWire(both, wires[0], [{ x: 10.04, y: 19.96 }]);
    expect(wires.map((w) => cornersOfWire(again, w))).toEqual([[{ x: 10, y: 20 }], WAY]);
    expect(laid(layCircuitWire(again, wires[0], null))).toEqual([wires[1]]);
    expect(layCircuitWire(layCircuitWire(again, wires[0], null), wires[1], [])).toEqual(doc);
  });

  it('all three wires of the example are there at first', () => {
    expect(laid(threeInARow())).toEqual(expect.arrayContaining([between('A', 'B'), between('B', 'C'), toBoard('A', '2', 'D8')]));
  });

  it('forgets its way when an end is taken off, and the others keep theirs', () => {
    expect(laid(disconnectCircuitPin(threeInARow(), 'C', '1'))).toEqual(expect.arrayContaining([between('A', 'B'), toBoard('A', '2', 'D8')]));
    expect(laid(disconnectCircuitPin(threeInARow(), 'C', '1'))).toHaveLength(2);
    expect(laid(removeCircuitPart(threeInARow(), 'A'))).toEqual([between('B', 'C')]);
  });

  it('does not hand it to the wire that comes instead', () => {
    const [netId] = Object.values(threeInARow().parts[1].pinNets);
    const withoutB = disconnectCircuitInternalEdge(threeInARow(), netId, 'A', '1', 'B', '1');
    expect([...listCircuitWires(withoutB).values()].flat()).toContainEqual(between('A', 'C'));
    expect(laid(withoutB)).toEqual([toBoard('A', '2', 'D8')]);
  });

  it('forgets it at another pin of the board, also when it comes back', () => {
    const moved = wire(threeInARow(), 'A', '2', 'D7');
    expect(laid(moved)).toHaveLength(2);
    expect(laid(wire(moved, 'A', '2', 'D8'))).toHaveLength(2);
  });

  it('forgets it when the net gets a wire to the board: then each pin has its own', () => {
    const doc = wire(threeInARow(), 'B', '2', 'D5');
    expect(laid(connectPartPins(doc, 'B', '1', 'B', '2').doc)).toEqual([toBoard('A', '2', 'D8')]);
  });

  it('forgets it with the pin of the part, and when minus joins the ground of the board', () => {
    const header = wire(wire(updateDiscretePartParams(partsOf('kcomp-v2', 'pin-header'), 'A', { pinCount: 6 }), 'A', '1', 'D8'), 'A', '5', 'D7');
    expect(laid(updateDiscretePartParams(layAll(header), 'A', { pinCount: 2 }))).toEqual([toBoard('A', '1', 'D8')]);
    const source = layAll(connectPartPins(partsOf('kcomp-v2', 'battery', 'resistor'), 'A', '-', 'B', '1').doc);
    expect([laid(source).length, laid(connectCommonGround(source, boardOf(source), 'A', 'H1_GND'))]).toEqual([1, []]);
  });

  it.each([['moves', (doc: CircuitDocument, id: string) => moveCircuitPart(doc, id, { x: 0, y: 0 })], ['turns', rotateCircuitPart]])('finds a new way when a part %s, at either end of it', (_, change) => {
    expect(laid(change(threeInARow(), 'A'))).toEqual([between('B', 'C')]);
    expect(laid(change(threeInARow(), 'B'))).toEqual([toBoard('A', '2', 'D8')]);
    expect(laid(change(threeInARow(), 'C'))).toHaveLength(2);
  });
});

describe('whatever somebody does', () => {
  const PARTS = ['resistor', 'led', 'nmos', 'relay', 'pin-header', 'battery', 'switch'];

  /** One change, and the part that is somewhere else after it. */
  function change(doc: CircuitDocument, dice: Dice): { next: CircuitDocument; moved?: string } {
    const board = boardOf(doc);
    const pins = doc.parts.flatMap((part) => [...pinIdsOf(part)].map((pinId) => ({ partId: part.id, pinId })));
    const [a, b] = [dice.pick(pins)!, dice.pick(pins)!];
    const wires = [...listCircuitWires(doc)].flatMap(([netId, list]) => list.map((w) => ({ netId, w })));
    const found = dice.pick(wires);
    const roll = dice.below(20);
    if (roll < 6) return { next: assignPartPinNet(doc, board, a.partId, a.pinId, { kind: 'board-pin', boardPinId: dice.pick(Object.keys(board.pins).slice(0, 12))! }) };
    if (roll < 12) return { next: connectPartPins(doc, a.partId, a.pinId, b.partId, b.pinId).doc };
    if (roll < 14) return { next: disconnectCircuitPin(doc, a.partId, a.pinId) };
    if (roll < 16 && found?.w.kind === 'internal') return { next: disconnectCircuitInternalEdge(doc, found.netId, found.w.from.partId, found.w.from.pinId, found.w.to.partId, found.w.to.pinId) };
    if (roll === 16) return { next: moveCircuitPart(doc, a.partId, { x: dice.below(900), y: dice.below(600) }), moved: a.partId };
    if (roll === 17) return { next: rotateCircuitPart(doc, a.partId), moved: a.partId };
    if (roll === 18 && doc.parts.length > 3) return { next: removeCircuitPart(doc, a.partId) };
    const header = doc.parts.find(({ partDefId }) => partDefId === 'pin-header');
    return { next: header ? updateDiscretePartParams(doc, header.id, { pinCount: 2 + dice.below(6) }) : doc };
  }

  const isAt = (partId: string | undefined, w: CircuitWire): boolean => w.from.partId === partId || (w.kind === 'internal' && w.to.partId === partId);

  it.each(listBoards().map(({ id }) => id))('a way is there exactly as long as its wire, at the same place: 150 designs for %s with 25 changes each', (boardId) => {
    const dice = createDice(263);
    let [kept, gone] = [0, 0];
    for (let n = 0; n < 150; n++) {
      let doc = partsOf(boardId, ...Array.from({ length: 6 }, () => dice.pick(PARTS)!));
      for (let step = 0; step < 25; step++) {
        const before = layAll(doc);
        const { next, moved } = change(before, dice);
        const wires = [...listCircuitWires(next).values()].flat();
        const expected = laid(before).filter((w) => !isAt(moved, w) && wires.some((x) => JSON.stringify(x) === JSON.stringify(w)));
        expect(laid(next), `design ${n}, change ${step}`).toEqual(expected);
        kept += expected.length;
        gone += laid(before).length - expected.length;
        doc = next;
      }
    }
    expect([kept > 5000, gone > 1000]).toEqual([true, true]);
  });
});
