// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Which parts a circuit has and which nets they use. Always loaded, unlike src/core/circuit/, which knows what the parts are:
// opening a project needs only this much (#222)
import { PART_IDS, type CircuitDocument, type CircuitNetDef, type CircuitPartInstance } from '../types';

const LIBRARY: ReadonlySet<string> = new Set(PART_IDS);

/** A part of the library, or one the project brings along. */
export const isKnownPart = ({ customParts }: CircuitDocument, { partDefId }: CircuitPartInstance): boolean =>
  LIBRARY.has(partDefId) || Boolean(customParts?.some((def) => def.id === partDefId));

export function pruneUnusedNets(parts: ReadonlyArray<CircuitPartInstance>, nets: ReadonlyArray<CircuitNetDef>): CircuitNetDef[] {
  const used = new Set(parts.flatMap((p) => Object.values(p.pinNets)));
  return nets.filter((n) => used.has(n.id));
}

/** The circuit with only these parts, and without the nets nobody uses then. The same document if all of them stay. */
export function keepParts(doc: CircuitDocument, stays: (part: CircuitPartInstance) => boolean): CircuitDocument {
  const parts = doc.parts.filter(stays);
  return parts.length === doc.parts.length ? doc : { ...doc, parts, nets: pruneUnusedNets(parts, doc.nets) };
}
