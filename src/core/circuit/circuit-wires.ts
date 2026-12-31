// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Which wires a circuit has (#263). The circuit only knows nets, a wire is how one of them is drawn: on a net of the board each pin
// has a wire of its own to the board, on all others the pins are joined in a row, one part after the other.
import { boardOf } from '../../boards';
import type { CircuitDocument, CircuitPartInstance } from '../../types';
import { pickWireBoardPin } from '../board-nets';
import { pinIdsOf } from './parts-registry';

export interface PartPin {
  readonly partId: string;
  readonly pinId: string;
}

export type CircuitWire =
  | { readonly kind: 'board'; readonly from: PartPin; readonly boardPinId: string }
  | { readonly kind: 'internal'; readonly from: PartPin; readonly to: PartPin };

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
