// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Motors and lamps whose current leads through a signal pin of the board, because the circuit has no other way for it (100% DOM-Free)
import type { BoardProfile, CircuitDocument, CircuitNetDef, CircuitPartInstance } from '../../types';
import { findLoadCircuit, loadMaOf, pinTerminal, type Terminal } from './connector-loads';
import { listHomes, listSupplies, type LoadSupply } from './load-supplies';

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
  const signals = circuit.nets.filter(isSignalNet);
  /** Everything but the pins that can feed a load. */
  const suppliesOf = (part: CircuitPartInstance): LoadSupply[] => {
    const { drawn, guesses } = listSupplies(circuit, [], part);
    return [...drawn, ...guesses.flat()].filter(({ plus }) => !signals.some(({ id }) => id === plus));
  };
  const loads = circuit.parts
    .filter((part) => loadMaOf(part) > 0)
    .map((part) => ({ part, supplies: suppliesOf(part) }))
    .filter(({ part, supplies }) => !supplies.some(({ plus, homes }) => findLoadCircuit(circuit, part, [plus], homes)));
  return signals.flatMap((net): PinLoad[] => {
    const homes = [...listHomes(circuit), ...signals.filter((other) => other !== net).map((other) => pinTerminal(other, 0))];
    const fed = loads.map(({ part }) => part).filter((part) => findLoadCircuit(circuit, part, [pinTerminal(net, 1)], homes));
    const isLedHome = ({ part, supplies }: (typeof loads)[number]): boolean => supplies.some(({ plus }) => findLoadCircuit(circuit, part, [plus], [pinTerminal(net, 0)]));
    const parts = loads.filter((load) => fed.includes(load.part) || isLedHome(load)).map(({ part }) => part);
    return parts.length > 0 ? [{ net, parts, fed, currentMa: parts.reduce((sum, part) => sum + loadMaOf(part), 0) }] : [];
  });
}

/** The signal pins that can lead the current of this load home. */
export const homesAtPins = (pinLoads: ReadonlyArray<PinLoad>, connector: CircuitPartInstance): Terminal[] =>
  pinLoads.filter(({ parts }) => parts.includes(connector)).map(({ net }) => pinTerminal(net, 0));
