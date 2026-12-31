// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// A circuit from outside can have parts this app does not know (#222), and wires with an end that does not exist: a pin the part does
// not have (#242), a pin or node nobody has (#244). No view shows them, so nobody could take them away. A net without a part and the
// way of a wire that is not there go, too, as with every change of a circuit: a module on the net would hang on nothing (#245).
// Opening a project loads this file and only what it needs of the folder.
import type { BoardProfile, CircuitDocument, CircuitPartInstance } from '../../types';
import { resolveBoardNet } from '../board-nets';
import { keepWires, tidyCircuit } from './circuit-nets';
import { getDiscretePartDef, pinIdsOf } from './parts-registry';

export interface FittedCircuit {
  /** The circuit without what is listed below. */
  readonly circuit: CircuitDocument;
  readonly unknownParts: ReadonlyArray<CircuitPartInstance>;
  readonly lostWires: ReadonlyArray<{ readonly part: CircuitPartInstance; readonly pinId: string }>;
}

export function fitCircuit(circuit: CircuitDocument, board: BoardProfile): FittedCircuit {
  const { customParts } = circuit;
  const isKnown = ({ partDefId }: CircuitPartInstance): boolean => getDiscretePartDef(partDefId, customParts) !== undefined;
  const netOfPin = new Map(Object.keys(board.pins).map((pinId) => [pinId, resolveBoardNet(board, pinId).id]));
  // A net belongs to pins of the board, or it is a node of the circuit
  const nodes = circuit.nets.filter(({ scope }) => scope === 'circuit-internal').map(({ id }) => id);
  const netIds = new Set([...netOfPin.values(), ...nodes]);

  const unknownParts = circuit.parts.filter((part) => !isKnown(part));
  const known = circuit.parts.filter(isKnown);
  const lostWires = known.flatMap((part) => {
    const pins = pinIdsOf(part, customParts);
    return Object.entries(part.pinNets).filter(([pinId, netId]) => !pins.has(pinId) || !netIds.has(netId)).map(([pinId]) => ({ part, pinId }));
  });
  const parts = known.map((part) => keepWires(part, (pinId) => !lostWires.some((wire) => wire.part === part && wire.pinId === pinId)));
  const nets = circuit.nets.map((net) => ({ ...net, boardPinIds: net.boardPinIds.filter((pinId) => netOfPin.get(pinId) === net.id) }));
  return { circuit: tidyCircuit({ ...circuit, parts, nets }), unknownParts, lostWires };
}
