// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Where the current for a load can come from, and where it is home again (100% DOM-Free)
import type { CircuitDocument, CircuitPartInstance, SupplyLoad, SupplyStage } from '../../types';
import { loadMaOf, type Terminal, type Terminals } from './connector-loads';
import { isConnector } from './connectors';
import { isSourcePart } from './source';
import { LEAD_STEPS, TWO_WAY } from './steps';
import { findWay, stepsFrom, walk } from './ways';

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

/** The net the current of a load comes from, and where it is home. */
export interface LoadSupply {
  readonly plus: string;
  readonly homes: Terminals;
}

export interface LoadSupplies {
  /** Every battery and adapter, and the rails of the board unless a source leads to them. */
  readonly drawn: ReadonlyArray<LoadSupply>;
  /**
   * For a supply that stands outside, in groups, the surest first: a connector with GND, then any other one, both only without a
   * load. Last the connector of the load itself, when the supply comes in at one of its pins and leaves at another. On a single
   * pin it does not: its current stays outside, between supply and load.
   */
  readonly guesses: ReadonlyArray<ReadonlyArray<LoadSupply>>;
}

/** Everything that can feed the load at `connector`, or without one that at a module pin. `modules` can join two grounds. */
export function listSupplies(circuit: CircuitDocument, modules: ReadonlyArray<SupplyLoad>, connector?: CircuitPartInstance): LoadSupplies {
  const sources = circuit.parts.filter(isSourcePart).flatMap(({ pinNets }): LoadSupply[] =>
    (pinNets['+'] ? [{ plus: pinNets['+'], homes: homesOf(groundReach(circuit, pinNets['-'], modules)) }] : []));
  const isBehindSource = (rail: string): boolean => sources.some(({ plus }) => findWay(circuit, plus, LEAD_STEPS, (net) => (net === rail ? true : undefined)) !== null);
  const rails = circuit.nets.filter((n) => n.scope === 'board' && n.kind === 'power' && !isBehindSource(n.id)).map(({ id }): LoadSupply => ({ plus: id, homes: [GND] }));
  /** Each of these nets can be the plus, the others are then the way home. */
  const amongThem = (nets: ReadonlyArray<string>): LoadSupply[] => nets.map((plus) => ({ plus, homes: [...new Set([GND, ...nets])].filter((net) => net !== plus) }));

  const others = circuit.parts.filter((p) => p !== connector && isConnector(circuit, p) && loadMaOf(p) === 0).map((p) => Object.values(p.pinNets));
  const plugs = others.filter((nets) => nets.includes(GND)).flat().map((plus) => ({ plus, homes: [GND] }));
  const passing = Object.values(connector?.pinNets ?? {}).filter((net, i, all) => all.indexOf(net) !== i);
  return { drawn: [...sources, ...rails], guesses: [plugs, others.flatMap(amongThem), amongThem(passing)] };
}
