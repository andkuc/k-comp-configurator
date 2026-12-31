// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Which wires a circuit has, and the way somebody gave them by hand (#263). The circuit only knows nets, a wire is how one of them is
// drawn: on a net of the board each pin has a wire of its own to the board, on all others the pins are joined in a row, one part
// after the other.
import { boardOf } from '../../boards';
import type { CircuitDocument, CircuitPartInstance, CircuitWire, LaidWire, PartPin } from '../../types';
import { pickWireBoardPin } from '../board-nets';
import { pinIdsOf } from './parts-registry';

export const pinKey = ({ partId, pinId }: PartPin): string => `${partId}:${pinId}`;

/** The wires of each net, in the order of the parts and their pins. A pin alone on a net of the circuit has none. */
export function listCircuitWires(doc: CircuitDocument): ReadonlyMap<string, ReadonlyArray<CircuitWire>> {
  const board = boardOf(doc);
  const pinsOfNet = new Map<string, Array<{ readonly part: CircuitPartInstance; readonly pin: PartPin }>>();
  for (const part of doc.parts) {
    for (const pinId of pinIdsOf(part, doc.customParts)) {
      const netId = part.pinNets[pinId];
      if (netId) pinsOfNet.set(netId, [...(pinsOfNet.get(netId) ?? []), { part, pin: { partId: part.id, pinId } }]);
    }
  }

  const wiresOf = (netId: string): CircuitWire[] => {
    const pins = pinsOfNet.get(netId) ?? [];
    const boardPinIds = doc.nets.find(({ id }) => id === netId)?.boardPinIds ?? [];
    const toBoard = pins.flatMap(({ part, pin }): CircuitWire[] => {
      const boardPinId = pickWireBoardPin(board, netId, boardPinIds, Object.values(part.pinNets));
      return boardPinId ? [{ kind: 'board', from: pin, boardPinId }] : [];
    });
    return toBoard.length ? toBoard : pins.slice(1).map(({ pin }, i) => ({ kind: 'internal', from: pins[i].pin, to: pin }));
  };
  return new Map([...pinsOfNet.keys()].map((netId) => [netId, wiresOf(netId)]));
}

const isSamePin = (a: PartPin, b: PartPin): boolean => a.partId === b.partId && a.pinId === b.pinId;

function isSameWire(a: CircuitWire, b: CircuitWire): boolean {
  if (!isSamePin(a.from, b.from)) return false;
  return a.kind === 'board' ? b.kind === 'board' && a.boardPinId === b.boardPinId : b.kind === 'internal' && isSamePin(a.to, b.to);
}

function withLaidWires(doc: CircuitDocument, laidWires: ReadonlyArray<LaidWire>): CircuitDocument {
  if (laidWires.length) return { ...doc, laidWires };
  const { laidWires: _none, ...rest } = doc;
  return rest;
}

/** The corners of a wire laid by hand. */
export const cornersOfWire = (doc: CircuitDocument, wire: CircuitWire): LaidWire['corners'] | undefined =>
  doc.laidWires?.find((laid) => isSameWire(laid.wire, wire))?.corners;

/** Gives a wire these corners. Without any it finds its way itself again. */
export function layCircuitWire(doc: CircuitDocument, wire: CircuitWire, corners: LaidWire['corners'] | null): CircuitDocument {
  const others = (doc.laidWires ?? []).filter((laid) => !isSameWire(laid.wire, wire));
  const rounded = (corners ?? []).map(({ x, y }) => ({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 }));
  return withLaidWires(doc, rounded.length ? [...others, { wire, corners: rounded }] : others);
}

/** For a part that moves or turns: the ways of its wires no longer fit, no matter which end it is. */
export function forgetWaysOfPart(doc: CircuitDocument, partId: string): CircuitDocument {
  const endsThere = (wire: CircuitWire): boolean => wire.from.partId === partId || (wire.kind === 'internal' && wire.to.partId === partId);
  return withLaidWires(doc, (doc.laidWires ?? []).filter(({ wire }) => !endsThere(wire)));
}

/** Without the ways of wires that are gone. */
export function forgetLostWays(doc: CircuitDocument): CircuitDocument {
  if (!doc.laidWires) return doc;
  const wires = [...listCircuitWires(doc).values()].flat();
  return withLaidWires(doc, doc.laidWires.filter((laid) => wires.some((wire) => isSameWire(wire, laid.wire))));
}
