// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Takes parts and wires out of a circuit. What only they needed goes with them: the nets, and the way somebody gave a wire.
import type { CircuitDocument, CircuitPartInstance } from '../../types';
import { forgetLostWays } from './circuit-wires';

/** Every change of parts and nets ends here: without the nets nobody uses, and without the ways of wires that are gone. */
export function tidyCircuit(doc: CircuitDocument): CircuitDocument {
  const used = new Set(doc.parts.flatMap((p) => Object.values(p.pinNets)));
  return forgetLostWays({ ...doc, nets: doc.nets.filter((n) => used.has(n.id)) });
}

/** The circuit with only these parts. The same document if all of them stay. */
export function keepParts(doc: CircuitDocument, stays: (part: CircuitPartInstance) => boolean): CircuitDocument {
  const parts = doc.parts.filter(stays);
  return parts.length === doc.parts.length ? doc : tidyCircuit({ ...doc, parts });
}

/** The part with only the wires at these pins. The same part if all of them stay. */
export function keepWires(part: CircuitPartInstance, stays: (pinId: string) => boolean): CircuitPartInstance {
  const wired = Object.entries(part.pinNets);
  const kept = wired.filter(([pinId]) => stays(pinId));
  return kept.length === wired.length ? part : { ...part, pinNets: Object.fromEntries(kept) };
}
