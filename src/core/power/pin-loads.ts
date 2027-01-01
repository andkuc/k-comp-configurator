// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Motors and lamps whose current leads through a signal pin of the board, because the circuit has no other way for it (100% DOM-Free)
import type { BoardProfile, CircuitDocument, CircuitNetDef, CircuitPartInstance } from '../../types';
import { findLoadCircuit, listLoadCircuits, loadAtConnector, loadMaOf, pinTerminal, type Terminal } from './connector-loads';
import { pickPeak, totalMaOf, type Draw } from './load-peak';
import { listHomes, listSupplies } from './load-supplies';
import type { Positions } from './ways';

/** A connector with a load, and the positions in which its current flows. */
export interface LoadRuns extends Required<Draw> {
  readonly part: CircuitPartInstance;
}

/** A signal pin of the board that has to carry loads. */
export interface PinLoad {
  readonly net: CircuitNetDef;
  /** Every connector whose load it can carry, with the positions in which it does. Its own position is among them: 1 is HIGH. */
  readonly loads: ReadonlyArray<LoadRuns>;
  /** Those of them that draw the most at the same time, and their current together. */
  readonly peak: ReadonlyArray<CircuitPartInstance>;
  readonly currentMa: number;
}

export const isSignalNet = ({ scope, kind }: CircuitNetDef): boolean => scope === 'board' && kind !== 'power' && kind !== 'gnd';

/**
 * The loads that run only over signal pins: switched to HIGH a pin is the plus, switched to LOW it is the way home. A load whose
 * circuit is closed without a pin, like one behind a transistor, does not count: there the pin only controls or measures.
 */
function listRunsOverPins(board: BoardProfile, circuit: CircuitDocument, signals: ReadonlyArray<CircuitNetDef>): LoadRuns[] {
  const lows = signals.map((net) => pinTerminal(net, 0));
  const homes = [...listHomes(circuit), ...lows];
  return circuit.parts.filter((part) => loadMaOf(part) > 0).flatMap((part): LoadRuns[] => {
    const { sources, rails, guesses } = listSupplies(board, circuit, [], part);
    const supplies = [...sources, ...rails, ...guesses.flat()].filter(({ feeds }) => !feeds.some(({ net }) => signals.some(({ id }) => id === net)));
    if (supplies.some((supply) => findLoadCircuit(circuit, part, supply.feeds, supply.homes))) return [];
    const load = loadAtConnector(part);
    const circuits = [
      ...signals.flatMap((net) => listLoadCircuits(circuit, load, [pinTerminal(net, 1)], homes)),
      ...supplies.flatMap(({ feeds }) => listLoadCircuits(circuit, load, feeds, lows))
    ];
    return [{ part, ma: load.ma, runs: circuits.map(({ positions }) => positions) }];
  });
}

/** Every signal pin that has to carry a load, and the most it carries at the same time. */
export function listPinLoads(board: BoardProfile, circuit: CircuitDocument | null | undefined): PinLoad[] {
  if (!circuit || circuit.boardId !== board.id) return [];
  const signals = circuit.nets.filter(isSignalNet);
  const overPins = listRunsOverPins(board, circuit, signals);
  return signals.flatMap((net): PinLoad[] => {
    const loads = overPins.map((load) => ({ ...load, runs: load.runs.filter((run) => run.has(net.id)) })).filter(({ runs }) => runs.length > 0);
    const peak = pickPeak(loads);
    return loads.length > 0 ? [{ net, loads, peak: peak.map(({ part }) => part), currentMa: totalMaOf(peak) }] : [];
  });
}

/** The signal pins that can lead the current of this load home. */
export const homesAtPins = (pinLoads: ReadonlyArray<PinLoad>, connector: CircuitPartInstance): Terminal[] =>
  pinLoads.filter(({ loads }) => loads.some(({ part }) => part === connector)).map(({ net }) => pinTerminal(net, 0));

/** The positions in which signal pins feed this load themselves: its current is that of the board. */
export const runsFedByPins = (pinLoads: ReadonlyArray<PinLoad>, connector: CircuitPartInstance): Positions[] =>
  pinLoads.flatMap(({ net, loads }) => loads.filter(({ part }) => part === connector).flatMap(({ runs }) => runs.filter((run) => run.get(net.id) === 1)));
