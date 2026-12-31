// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Motors and lamps whose current leads through a signal pin of the board, because the circuit has no other way for it (100% DOM-Free)
import type { BoardProfile, CircuitDocument, CircuitNetDef, CircuitPartInstance } from '../../types';
import { findLoadCircuit, listFeeds, listHomes, loadMaOf } from './connector-loads';

/** A signal pin of the board with the connectors whose loads it carries, and their current together. */
export interface PinLoad {
  readonly net: CircuitNetDef;
  readonly parts: ReadonlyArray<CircuitPartInstance>;
  /** Those of them the pin feeds itself, when it is HIGH: their current is that of the board. */
  readonly fed: ReadonlyArray<CircuitPartInstance>;
  readonly currentMa: number;
}

export const isSignalNet = ({ scope, kind }: CircuitNetDef): boolean => scope === 'board' && kind !== 'power' && kind !== 'gnd';

/**
 * Every signal pin that is an end of the circuit of a load: switched to HIGH it is the plus, switched to LOW it is the way home.
 * A load whose circuit is closed without a pin, like one behind a transistor, does not count: there the pin only controls or measures.
 */
export function listPinLoads(board: BoardProfile, circuit: CircuitDocument | null | undefined): PinLoad[] {
  if (!circuit || circuit.boardId !== board.id) return [];
  const pins = circuit.nets.filter(isSignalNet).map(({ id }) => id);
  const homes = listHomes(circuit);
  const loads = circuit.parts
    .filter((part) => loadMaOf(part) > 0)
    .map((part) => ({ part, feeds: listFeeds(circuit, part).flat().filter((net) => !pins.includes(net)) }))
    .filter(({ part, feeds }) => findLoadCircuit(circuit, part, feeds, homes) === null);
  return circuit.nets.filter(isSignalNet).flatMap((net): PinLoad[] => {
    const others = pins.filter((id) => id !== net.id);
    const fed = loads.map(({ part }) => part).filter((part) => findLoadCircuit(circuit, part, [net.id], [...homes, ...others]));
    const parts = loads.filter(({ part, feeds }) => fed.includes(part) || findLoadCircuit(circuit, part, feeds, [net.id])).map(({ part }) => part);
    return parts.length > 0 ? [{ net, parts, fed, currentMa: parts.reduce((sum, part) => sum + loadMaOf(part), 0) }] : [];
  });
}

/** The signal pins the current of this load can lead through. */
export const pinsOfLoad = (pinLoads: ReadonlyArray<PinLoad>, connector: CircuitPartInstance): string[] =>
  pinLoads.filter(({ parts }) => parts.includes(connector)).map(({ net }) => net.id);
