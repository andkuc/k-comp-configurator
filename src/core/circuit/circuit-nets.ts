// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The nets a circuit needs: a net nobody uses any more goes with the part or wire that had it
import type { CircuitDocument, CircuitNetDef, CircuitPartInstance } from '../../types';

export function pruneUnusedNets(parts: ReadonlyArray<CircuitPartInstance>, nets: ReadonlyArray<CircuitNetDef>): CircuitNetDef[] {
  const used = new Set(parts.flatMap((p) => Object.values(p.pinNets)));
  return nets.filter((n) => used.has(n.id));
}

/** The circuit with only these parts, and without the nets nobody uses then. The same document if all of them stay. */
export function keepParts(doc: CircuitDocument, stays: (part: CircuitPartInstance) => boolean): CircuitDocument {
  const parts = doc.parts.filter(stays);
  return parts.length === doc.parts.length ? doc : { ...doc, parts, nets: pruneUnusedNets(parts, doc.nets) };
}
