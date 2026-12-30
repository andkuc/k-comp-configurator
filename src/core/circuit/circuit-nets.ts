// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Takes parts and wires out of a circuit. What only they needed goes with them: the nets, and the path somebody gave a wire.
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

/** The part with only the wires at these pins. The same part if all of them stay. */
export function keepWires(part: CircuitPartInstance, stays: (pinId: string) => boolean): CircuitPartInstance {
  const gone = new Set(Object.keys(part.pinNets).filter((pinId) => !stays(pinId)));
  if (!gone.size) return part;
  const { wireWaypoints = {}, ...rest } = part;
  const pinNets = Object.fromEntries(Object.entries(part.pinNets).filter(([pinId]) => !gone.has(pinId)));
  const paths = Object.entries(wireWaypoints).filter(([key]) => !gone.has(key));
  return { ...rest, pinNets, ...(paths.length ? { wireWaypoints: Object.fromEntries(paths) } : {}) };
}
