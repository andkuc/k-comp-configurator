// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// A circuit from outside can have parts this app does not know (#222). Opening a project loads this file and no other of the folder.
import type { CircuitDocument, CircuitPartInstance } from '../../types';
import { keepParts } from './circuit-nets';
import { getDiscretePartDef } from './parts-registry';

export interface FittedCircuit {
  /** The circuit without what the app does not know. */
  readonly circuit: CircuitDocument;
  readonly unknownParts: ReadonlyArray<CircuitPartInstance>;
}

export function fitCircuit(circuit: CircuitDocument): FittedCircuit {
  const isKnown = ({ partDefId }: CircuitPartInstance): boolean => getDiscretePartDef(partDefId, circuit.customParts) !== undefined;
  return { circuit: keepParts(circuit, isKnown), unknownParts: circuit.parts.filter((part) => !isKnown(part)) };
}
