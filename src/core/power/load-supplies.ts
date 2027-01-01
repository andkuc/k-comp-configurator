// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Where the current for a load can come from, and where it is home again (100% DOM-Free)
import type { BoardPowerInput, BoardProfile, CircuitDocument, CircuitPartInstance, SupplyLoad, SupplyStage } from '../../types';
import { findInputAt, FIXED_RAIL_IDS, resolveBoardNet } from '../board-nets';
import { listLoadCircuits, loadAtConnector, loadMaOf, terminalAt, type LoadCircuit, type Terminal, type Terminals } from './connector-loads';
import { isConnector } from './connectors';
import { isSourcePart } from './source';
import { LEAD_STEPS, TWO_WAY } from './steps';
import { findWay, listWays, stepsFrom, walk, type Way } from './ways';

const GND = 'NET_GND';

/** The ways of the minus wire to every net it reaches: through switches and fuses, and through the modules whose ground pins are one point. */
export function groundReach(circuit: CircuitDocument, minus: string | undefined, loads: ReadonlyArray<SupplyLoad>): Terminal[] {
  const throughModules = (net: string): Array<{ to: string; stage: null }> =>
    loads.filter((load) => load.groundNets.includes(net)).flatMap((load) => load.groundNets.map((to) => ({ to, stage: null })));
  const ways = walk<SupplyStage | null>(minus, (net) => [...throughModules(net), ...stepsFrom(circuit, TWO_WAY, net)]);
  return ways.map(({ end, stages, nets, positions }) => ({ net: end, stages: stages.filter((stage) => stage !== null), nets: minus ? [minus, ...nets] : nets, positions }));
}

/** Where the current of a source goes home. The GND of the board always counts: when the source does not reach it, the common ground is missing. */
export function homesOf(reach: ReadonlyArray<Terminal>): Terminal[] {
  return reach.some(({ net }) => net === GND) ? [...reach] : [...reach, { net: GND, stages: [], nets: [], positions: new Map(), isStray: true }];
}

/** GND and the minus of every battery or adapter. */
export const listHomes = (circuit: CircuitDocument): string[] =>
  [GND, ...circuit.parts.filter(isSourcePart).flatMap((p) => p.pinNets['-'] ?? [])];

/** The way of a source to the first input of the board it leads to. */
export const findWayToBoard = (board: BoardProfile, circuit: CircuitDocument, { pinNets }: CircuitPartInstance): Way<SupplyStage, BoardPowerInput> | null =>
  findWay(circuit, pinNets['+'], LEAD_STEPS, (net) => findInputAt(board, net));

/** Inputs that lie behind the first parts of another one: `VIN` of the K-Comp V2 gets the voltage of the jack through D2. */
function netsBehindInput(board: BoardProfile, input: BoardPowerInput): string[] {
  const isBehind = ({ stages }: BoardPowerInput): boolean =>
    stages.length < input.stages.length && stages.every((s, i) => s.ref === input.stages[input.stages.length - stages.length + i].ref);
  return (board.powerInputs ?? []).filter(isBehind).map((i) => resolveBoardNet(board, i.plusPin).id);
}

/** Where loads can take the current of a source: at its plus, and at what the board has behind the input it leads to. */
export function feedsOf(board: BoardProfile, circuit: CircuitDocument, source: CircuitPartInstance): Terminal[] {
  const plus = source.pinNets['+'];
  if (!plus) return [];
  const way = findWayToBoard(board, circuit, source);
  return [...(way ? netsBehindInput(board, way.end).map((net) => ({ net, stages: way.stages, nets: [plus, ...way.nets], positions: way.positions })) : []), terminalAt(plus)];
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
    ({ feeds: feedsOf(board, circuit, source), homes: homesOf(groundReach(circuit, source.pinNets['-'], modules)) }));
  const fed = new Set(sources.flatMap(({ feeds }) => feeds).flatMap((feed) => listWays(circuit, feed.net, LEAD_STEPS)).map(({ end }) => end));
  const railsWhere = (isFed: boolean): LoadSupply[] =>
    circuit.nets.filter((n) => n.scope === 'board' && n.kind === 'power' && fed.has(n.id) === isFed).map(({ id }) => ({ feeds: [terminalAt(id)], homes: [GND] }));
  /** Each of these nets can be the plus, the others are then the way home. */
  const amongThem = (nets: ReadonlyArray<string>): LoadSupply[] => nets.map((plus) => ({ feeds: [terminalAt(plus)], homes: [...new Set([GND, ...nets])].filter((net) => net !== plus) }));

  const others = circuit.parts.filter((p) => p !== connector && isConnector(circuit, p) && loadMaOf(p) === 0).map((p) => Object.values(p.pinNets));
  const plugs = others.filter((nets) => nets.includes(GND)).flat().map((plus): LoadSupply => ({ feeds: [terminalAt(plus)], homes: [GND] }));
  const passing = Object.values(connector?.pinNets ?? {}).filter((net, i, all) => all.indexOf(net) !== i);
  return { sources, rails: railsWhere(false), guesses: [railsWhere(true), plugs, others.flatMap(amongThem), amongThem(passing)] };
}
