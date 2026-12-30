// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// A circuit from outside can have parts this app does not know (#222), and wires at pins their part does not have (#242). No view shows
// them, so nobody could take them away. Opening a project loads this file and no other of the folder.
import type { CircuitDocument, CircuitPartInstance } from '../../types';
import { keepWires, pruneUnusedNets } from './circuit-nets';
import { getDiscretePartDef, pinIdsOf } from './parts-registry';

export interface FittedCircuit {
  /** The circuit without what is listed below, or the same document if that is nothing. */
  readonly circuit: CircuitDocument;
  readonly unknownParts: ReadonlyArray<CircuitPartInstance>;
  readonly lostWires: ReadonlyArray<{ readonly part: CircuitPartInstance; readonly pinId: string }>;
}

export function fitCircuit(circuit: CircuitDocument): FittedCircuit {
  const { customParts } = circuit;
  const isKnown = ({ partDefId }: CircuitPartInstance): boolean => getDiscretePartDef(partDefId, customParts) !== undefined;
  const unknownParts = circuit.parts.filter((part) => !isKnown(part));
  const known = circuit.parts.filter(isKnown).map((part) => ({ part, pins: pinIdsOf(part, customParts) }));
  const lostWires = known.flatMap(({ part, pins }) => Object.keys(part.pinNets).filter((id) => !pins.has(id)).map((pinId) => ({ part, pinId })));
  if (!unknownParts.length && !lostWires.length) return { circuit, unknownParts, lostWires };

  const parts = known.map(({ part, pins }) => keepWires(part, (id) => pins.has(id)));
  return { circuit: { ...circuit, parts, nets: pruneUnusedNets(parts, circuit.nets) }, unknownParts, lostWires };
}
