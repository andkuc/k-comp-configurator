// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Where the current for a load can come from, and where it is home again (100% DOM-Free)
import type { BoardProfile, CircuitDocument, CircuitPartInstance, SupplyLoad, SupplyStage } from '../../types';
import { findInputAt, FIXED_RAIL_IDS, resolveBoardNet } from '../board-nets';
import {
  dropSpare, listLoadCircuits, listWaysTo, loadAtConnector, loadMaOf, terminalAt, type Load, type LoadCircuit, type Terminal, type Terminals
} from './connector-loads';
import { isConnector } from './connectors';
import { isSourcePart } from './source';
import { loadSteps, TWO_WAY } from './steps';
import { isPartOf, listWays, stepsFrom, walk } from './ways';

const GND = 'NET_GND';

/** The ways of the minus wire to every net it reaches: through switches and fuses, and through the modules whose ground pins are one point. */
export function groundReach(circuit: CircuitDocument, minus: string | undefined, loads: ReadonlyArray<SupplyLoad>): Terminal[] {
  const throughModules = (net: string): Array<{ to: string; stage: null }> =>
    loads.filter((load) => load.groundNets.includes(net)).flatMap((load) => load.groundNets.map((to) => ({ to, stage: null })));
  const ways = walk<SupplyStage | null>(minus, (net) => [...throughModules(net), ...stepsFrom(circuit, TWO_WAY, net)]);
  return ways.map(({ end, stages, nets, positions }) => ({ net: end, stages: stages.filter((stage) => stage !== null), nets: minus ? [minus, ...nets] : nets, positions }));
}

/**
 * Where the current of a source goes home: to its minus, and to what that wire reaches. When GND is not among it, all that hangs
 * together with the GND of the board counts as well: the wire for the common ground is missing there.
 */
export function listHomesOf(circuit: CircuitDocument, source: CircuitPartInstance, loads: ReadonlyArray<SupplyLoad>): Terminal[] {
  const reach = groundReach(circuit, source.pinNets['-'], loads);
  if (reach.some(({ net }) => net === GND)) return reach;
  return [...reach, ...groundReach(circuit, GND, loads).map((at): Terminal => ({ ...at, isStray: true }))];
}

/** GND and the minus of every battery or adapter. */
export const listHomes = (circuit: CircuitDocument): string[] =>
  [GND, ...circuit.parts.filter(isSourcePart).flatMap((p) => p.pinNets['-'] ?? [])];

/** The board is a load like any other, at each of its inputs. Whether a resistor can be on its way follows from the current it draws at least. */
export const loadOfBoard = (board: BoardProfile): Load => ({
  ma: board.electrical.baseCurrentMa,
  plusNets: [...new Set((board.powerInputs ?? []).map(({ plusPin }) => resolveBoardNet(board, plusPin).id))],
  minusNets: [GND]
});

/** What hangs on the rails the board makes itself and that are no input of it, like 3.3 V: a source can be wired there all the same. */
export const loadOfRails = (board: BoardProfile): Load =>
  ({ ...loadOfBoard(board), plusNets: FIXED_RAIL_IDS.filter((net) => !findInputAt(board, net)) });

/** Inputs that lie behind the first parts of the one at `net`: `VIN` of the K-Comp V2 gets the voltage of the jack through D2. */
function netsBehindInput(board: BoardProfile, net: string): string[] {
  const passed = findInputAt(board, net)?.stages ?? [];
  const inputs = (board.powerInputs ?? []).filter(({ stages }) =>
    stages.length < passed.length && stages.every((s, i) => s.ref === passed[passed.length - stages.length + i].ref));
  return inputs.map(({ plusPin }) => resolveBoardNet(board, plusPin).id);
}

/** Where loads can take the current of a source: at its plus, and at what the board has behind the inputs it leads to, unless the plus wire gets there itself. */
export function feedsOf(board: BoardProfile, circuit: CircuitDocument, { pinNets: { '+': plus } }: CircuitPartInstance): Terminal[] {
  if (!plus) return [];
  const ways = listWaysTo(circuit, loadOfBoard(board), [plus]);
  const direct = ways.filter(({ stages }) => !stages.some(({ kind }) => kind === 'other'));
  const behind = ways.flatMap(({ to, stages, nets, positions }) => netsBehindInput(board, to.net).map((net) => ({ net, stages, nets, positions, poles: net })));
  const isReached = ({ net, positions }: Terminal): boolean => direct.some((way) => way.to.net === net && isPartOf(way.positions, positions));
  return [...dropSpare(behind.filter((feed) => !isReached(feed)), []), terminalAt(plus)];
}

/**
 * The circuits of the load at a connector on a source, the surest first. None when that one leads over a rail of the board: then the
 * current of the load is part of what the board draws.
 */
export function listSourceCircuits(circuit: CircuitDocument, connector: CircuitPartInstance, feeds: Terminals, homes: Terminals): LoadCircuit[] {
  const found = listLoadCircuits(circuit, loadAtConnector(connector), feeds, homes);
  return found[0]?.plus.nets.some((net) => FIXED_RAIL_IDS.includes(net)) ? [] : found;
}

/** Where the current of a load comes from, and where it is home. */
export interface LoadSupply {
  readonly feeds: ReadonlyArray<Terminal>;
  readonly homes: Terminals;
}

export interface LoadSupplies {
  /** Every battery and adapter. */
  readonly sources: ReadonlyArray<LoadSupply>;
  /** The rails of the board that no source leads to. */
  readonly rails: ReadonlyArray<LoadSupply>;
  /**
   * What feeds the load only where nothing surer does, in groups, the surest first: a rail that a source leads to, then a supply that
   * stands outside, at a connector with GND or at any other one, both only without a load. Last the connector of the load itself, when
   * the supply comes in at one of its pins and leaves at another. On a single pin it does not: its current stays outside, between
   * supply and load.
   */
  readonly guesses: ReadonlyArray<ReadonlyArray<LoadSupply>>;
}

/** Everything that can feed the load at `connector`, or without one that at a module pin. `modules` can join two grounds. */
export function listSupplies(board: BoardProfile, circuit: CircuitDocument, modules: ReadonlyArray<SupplyLoad>, connector?: CircuitPartInstance): LoadSupplies {
  const sources = circuit.parts.filter(isSourcePart).map((source): LoadSupply =>
    ({ feeds: feedsOf(board, circuit, source), homes: listHomesOf(circuit, source, modules) }));
  const fed = new Set(sources.flatMap(({ feeds }) => feeds).flatMap((feed) => listWays(circuit, feed.net, loadSteps(0))).map(({ end }) => end));
  const railsWhere = (isFed: boolean): LoadSupply[] =>
    circuit.nets.filter((n) => n.scope === 'board' && n.kind === 'power' && fed.has(n.id) === isFed).map(({ id }) => ({ feeds: [terminalAt(id)], homes: [GND] }));
  /** Each of these nets can be the plus, the others are then the way home. */
  const amongThem = (nets: ReadonlyArray<string>): LoadSupply[] => nets.map((plus) => ({ feeds: [terminalAt(plus)], homes: [...new Set([GND, ...nets])].filter((net) => net !== plus) }));

  const others = circuit.parts.filter((p) => p !== connector && isConnector(circuit, p) && loadMaOf(p) === 0).map((p) => Object.values(p.pinNets));
  const plugs = others.filter((nets) => nets.includes(GND)).flat().map((plus): LoadSupply => ({ feeds: [terminalAt(plus)], homes: [GND] }));
  const passing = Object.values(connector?.pinNets ?? {}).filter((net, i, all) => all.indexOf(net) !== i);
  return { sources, rails: railsWhere(false), guesses: [railsWhere(true), plugs, others.flatMap(amongThem), amongThem(passing)] };
}
