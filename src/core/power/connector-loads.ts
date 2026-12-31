// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The load at a connector: its largest current, and the way of that current to every pole and from there home (100% DOM-Free)
import type { CircuitDocument, CircuitPartInstance, SupplyStage } from '../../types';
import { isConnector } from './connectors';
import { isSourcePart } from './source';
import { LEAD_STEPS, loadSteps } from './steps';
import { areOpenTogether, listWays, type Positions, type StepTable } from './ways';

const GND = 'NET_GND';

/** The field of a connector that says how much its load draws. */
export const LOAD_FIELD = { key: 'loadMa', max: 10_000 } as const;

/** The largest current of the load at a connector (mA), 0 without one. */
export const loadMaOf = ({ params }: Pick<CircuitPartInstance, 'params'>): number =>
  Math.min(LOAD_FIELD.max, Math.max(0, Math.round(Number(params[LOAD_FIELD.key])) || 0));

/** A net where the current for a load comes in or goes home, and what lies between there and the source. */
export interface Terminal {
  readonly net: string;
  readonly stages: ReadonlyArray<SupplyStage>;
  readonly positions: Positions;
  /** The source does not reach this net: the wire for the common ground is missing. */
  readonly isStray?: true;
}

/** Nets at which a way begins or ends: with what lies behind them, or just the nets. */
export type Terminals = ReadonlyArray<string | Terminal>;

const terminalAt = (at: string | Terminal): Terminal => (typeof at === 'string' ? { net: at, stages: [], positions: new Map() } : at);

/** A way with the net it starts at. The stage of a part that only lets the current pass is `null`. */
export interface NetWay {
  readonly from: Terminal;
  readonly to: Terminal;
  readonly nets: ReadonlyArray<string>;
  readonly stages: ReadonlyArray<SupplyStage | null>;
  /** Of all switches and relays from the source to the end of the way, or from there back to it. */
  readonly positions: Positions;
}

/** The ways from one of `starts` to one of `ends`, the shortest first. */
function waysBetween(circuit: CircuitDocument, starts: Terminals, steps: StepTable<SupplyStage | null>, ends: Terminals): NetWay[] {
  const goals = ends.map(terminalAt);
  const ways = starts.map(terminalAt).flatMap((from) =>
    listWays(circuit, from.net, steps, from.positions).flatMap(({ end, stages, nets, positions }) =>
      goals
        .filter((to) => to.net === end && areOpenTogether(positions, to.positions))
        .map((to): NetWay => ({ from, to, nets: [from.net, ...nets], stages, positions: new Map([...positions, ...to.positions]) }))));
  return ways.sort((a, b) => a.nets.length - b.nets.length);
}

/** One net of a connector: the ways from a feed to it, and from it home, each with the shortest first. */
export interface PoleWays {
  readonly net: string;
  readonly plus: ReadonlyArray<NetWay>;
  readonly minus: ReadonlyArray<NetWay>;
}

const polesOf = ({ pinNets }: CircuitPartInstance): string[] => [...new Set(Object.values(pinNets))];

/**
 * Where the current for a connector can come from, the surest first: a battery, an adapter or the board, then a connector with
 * GND where a power supply plugs in, then any other connector without a load. Last the connector itself, when the supply comes in
 * at one of its pins and leaves at another. On a single pin it does not: its current stays outside, between supply and load.
 */
export function listFeeds(circuit: CircuitDocument, connector: CircuitPartInstance): string[][] {
  const netsOf = (part: CircuitPartInstance): string[] => Object.values(part.pinNets);
  const others = circuit.parts.filter((p) => p !== connector && isConnector(circuit, p) && loadMaOf(p) === 0).map(netsOf);
  const sure = [
    ...circuit.parts.filter(isSourcePart).flatMap((p) => p.pinNets['+'] ?? []),
    ...circuit.nets.filter((n) => n.scope === 'board' && n.kind === 'power').map((n) => n.id)
  ];
  const plugs = others.filter((nets) => nets.includes(GND)).flat();
  const passing = netsOf(connector).filter((net, i, all) => all.indexOf(net) !== i);
  return [sure, plugs, others.flat(), passing].map((nets) => nets.filter((net) => net !== GND));
}

/** Where the current of a load goes home: GND and the minus of every battery or adapter. */
export const listHomes = (circuit: CircuitDocument): string[] =>
  [GND, ...circuit.parts.filter(isSourcePart).flatMap((p) => p.pinNets['-'] ?? [])];

/** Whether the current of the load can come from one of these nets. */
export const isFedFrom = (circuit: CircuitDocument, connector: CircuitPartInstance, feeds: Terminals): boolean =>
  waysBetween(circuit, feeds, loadSteps(loadMaOf(connector)), polesOf(connector).filter((net) => net !== GND)).length > 0;

/**
 * The ways of the current of a load, from `feeds` to each pole of its connector, and from there to `homes`. What a pole is without
 * a transistor or a relay, that it is for good: plus or minus, or either of them at a slide switch. Only when it is nothing without
 * them, one may lie on its way, as when a relay turns a motor round. GND is never plus.
 */
export function listPoleWays(circuit: CircuitDocument, connector: CircuitPartInstance, feeds: Terminals, homes: Terminals): PoleWays[] {
  return polesOf(connector).map((net) => {
    const through = (steps: StepTable<SupplyStage | null>): PoleWays =>
      ({ net, plus: net === GND ? [] : waysBetween(circuit, feeds, steps, [net]), minus: waysBetween(circuit, [net], steps, homes) });
    const lead = through(LEAD_STEPS);
    return lead.plus.length + lead.minus.length > 0 ? lead : through(loadSteps(loadMaOf(connector)));
  });
}

/** True when something on the way can take the load off the source, by hand or by the board. */
export const canSwitchOff = (stages: ReadonlyArray<SupplyStage | null>): boolean => stages.some((s) => s?.kind === 'switch' || s?.kind === 'load-switch');

/** A closed circuit: from a feed to one pole of the connector, and from another pole home, with every switch in one position. */
export interface LoadCircuit {
  readonly plus: NetWay;
  readonly minus: NetWay;
}

/** The circuit of a load between `feeds` and `homes`, `null` while it is not closed. */
export function findLoadCircuit(circuit: CircuitDocument, connector: CircuitPartInstance, feeds: Terminals, homes: Terminals): LoadCircuit | null {
  const poles = listPoleWays(circuit, connector, feeds, homes);
  const minusBeside = (net: string): NetWay[] => poles.filter((other) => other.net !== net).flatMap(({ minus }) => minus);
  const closed = poles.flatMap(({ net, plus: ways }) => ways.flatMap((plus) =>
    minusBeside(net).filter((minus) => areOpenTogether(plus.positions, minus.positions)).map((minus): LoadCircuit => ({ plus, minus }))));
  const lengthOf = ({ plus, minus }: LoadCircuit): number => plus.nets.length + minus.nets.length;
  return closed.sort((a, b) => lengthOf(a) - lengthOf(b))[0] ?? null;
}
