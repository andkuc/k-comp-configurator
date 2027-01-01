// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// A load at a connector or at a module pin: its largest current, and every closed circuit in which that current can flow (100% DOM-Free)
import type { CircuitDocument, CircuitNetDef, CircuitPartInstance, PowerStage, SupplyLoad, SupplyStage } from '../../types';
import { loadSteps, SHORT_STEPS } from './steps';
import { areOpenTogether, isPartOf, listWays, type Positions, type StepTable } from './ways';

const GND = 'NET_GND';

/** The field of a connector that says how much its load draws. */
export const LOAD_FIELD = { key: 'loadMa', max: 10_000 } as const;

/** The largest current of the load at a connector (mA), 0 without one. */
export const loadMaOf = ({ params }: Pick<CircuitPartInstance, 'params'>): number =>
  Math.min(LOAD_FIELD.max, Math.max(0, Math.round(Number(params[LOAD_FIELD.key])) || 0));

/** What draws current: its largest (mA), and the nets at which that can come in and go home. */
export interface Load {
  readonly ma: number;
  readonly plusNets: ReadonlyArray<string>;
  readonly minusNets: ReadonlyArray<string>;
}

/** The motor or lamp at a connector. Nobody knows which of its wires is plus, only that GND never is. */
export function loadAtConnector(connector: CircuitPartInstance): Load {
  const nets = [...new Set(Object.values(connector.pinNets))];
  return { ma: loadMaOf(connector), plusNets: nets.filter((net) => net !== GND), minusNets: nets };
}

/** The servo or the motors behind a module pin. Blocked they draw the most, and every start needs that for a moment. */
export const loadOfModule = ({ netId, groundNets, currentMa, stallMa }: SupplyLoad): Load =>
  ({ ma: Math.max(currentMa, stallMa), plusNets: [netId], minusNets: groundNets });

/** A net where the current for a load comes in or goes home, and what lies between there and the source. */
export interface Terminal {
  readonly net: string;
  readonly stages: ReadonlyArray<SupplyStage>;
  /** What the current passes on the board after `stages`, like D2 between the jack and `VIN`. */
  readonly onBoard?: ReadonlyArray<PowerStage>;
  /** The nets between here and the source, that of the source included. */
  readonly nets: ReadonlyArray<string>;
  readonly positions: Positions;
  /** The source does not reach this net: the wire for the common ground is missing. */
  readonly isStray?: true;
}

/** Nets at which a way begins or ends: with what lies behind them, or just the nets. */
export type Terminals = ReadonlyArray<string | Terminal>;

/** A net with nothing behind it, when it is not known more exactly. */
export const terminalAt = (at: string | Terminal): Terminal => (typeof at === 'string' ? { net: at, stages: [], nets: [], positions: new Map() } : at);

/** A signal pin of the board, which is a switch inside the chip: HIGH it feeds a load, LOW it is the way home. */
export const pinTerminal = ({ id, label }: CircuitNetDef, level: 0 | 1): Terminal =>
  ({ net: id, stages: [{ kind: 'load-switch', ref: label }], nets: [], positions: new Map([[id, level]]) });

/** A way with the net it starts at. */
export interface NetWay<S = SupplyStage> {
  readonly from: Terminal;
  readonly to: Terminal;
  readonly nets: ReadonlyArray<string>;
  readonly stages: ReadonlyArray<S>;
  /** Of all parts that open and close, from the source to the end of the way, or from there back to it. */
  readonly positions: Positions;
}

/** The ways from one of `starts` to one of `ends`. */
function waysBetween<S>(circuit: CircuitDocument, starts: Terminals, steps: StepTable<S>, ends: Terminals, isHome?: (net: string) => boolean): Array<NetWay<S>> {
  const goals = ends.map(terminalAt);
  return starts.map(terminalAt).flatMap((from) =>
    listWays(circuit, from.net, steps, from.positions, isHome).flatMap(({ end, stages, nets, positions }) =>
      goals
        .filter((to) => to.net === end && areOpenTogether(positions, to.positions))
        .map((to): NetWay<S> => ({ from, to, nets: [from.net, ...nets], stages, positions: new Map([...positions, ...to.positions]) }))));
}

/** A supply that reaches GND only through a relay or a transistor, or in one position of a switch, is not at home there: the current can go on to its minus. */
function homeAmong(homes: Terminals): (net: string) => boolean {
  const isHome = homes.map(terminalAt).some(({ net, isStray, positions }) => net === GND && !isStray && positions.size === 0);
  return (net) => isHome && net === GND;
}

/** The ways to a load. */
export const listWaysTo = (circuit: CircuitDocument, { ma, plusNets }: Load, feeds: Terminals): NetWay[] =>
  waysBetween(circuit, feeds, loadSteps(ma), plusNets);

/** The ways from a load home. */
export const listWaysHome = (circuit: CircuitDocument, { ma, minusNets }: Load, homes: Terminals): NetWay[] =>
  waysBetween(circuit, minusNets, loadSteps(ma), homes, homeAmong(homes));

/** A way from a feed home on which nothing draws current: while it is closed, the supply is shorted. */
export interface Short {
  /** The parts on it, from the feed on. */
  readonly refs: ReadonlyArray<string>;
  readonly positions: Positions;
}

export const listShorts = (circuit: CircuitDocument, feeds: Terminals, homes: Terminals): Short[] =>
  waysBetween(circuit, feeds, SHORT_STEPS, homes, homeAmong(homes)).map(({ from, stages, to, positions }) => {
    const refsOf = (at: Terminal): string[] => at.stages.map(({ ref }) => ref);
    return { refs: [...refsOf(from), ...stages, ...refsOf(to).reverse()], positions };
  });

/** True when something on the way can take the load off the source, by hand or by the board. */
export const canSwitchOff = (stages: ReadonlyArray<SupplyStage>): boolean => stages.some(({ kind }) => kind === 'switch' || kind === 'load-switch');

/** A closed circuit: from a feed to one pole of the load, and from another pole home, with every switch in one position. */
export interface LoadCircuit {
  readonly plus: NetWay;
  readonly minus: NetWay;
  /** The nets of its two poles, in this order. */
  readonly poles: string;
  readonly positions: Positions;
}

type Open = Pick<LoadCircuit, 'positions'>;

/** Without those that are never needed: whenever such a one is open, one of `others` is open as well, or an earlier one between the same poles. */
export const dropSpare = <R extends Open & { readonly poles: string }>(routes: ReadonlyArray<R>, others: ReadonlyArray<Open>): R[] =>
  routes.filter((route, i) => ![...others, ...routes.slice(0, i).filter(({ poles }) => poles === route.poles)].some(({ positions }) => isPartOf(positions, route.positions)));

/** What makes a way less sure, in lengths of a lead. */
const DOUBTS: Partial<Record<SupplyStage['kind'], number>> = { 'load-switch': 1e3, other: 1e6 };
/**
 * A way through the lead of the source comes before one through transistors and relays, last one with unknown voltage, and the shorter one
 * before the longer one. What lies before the net a way starts at counts as well: nothing takes the way over the board beside a wire.
 */
const lengthOf = ({ from: { stages: before, onBoard = [], nets: first }, stages, nets }: NetWay): number =>
  [...before, ...onBoard, ...stages].reduce((sum, { kind }) => sum + (DOUBTS[kind] ?? 0), first.length + onBoard.length + nets.length);
export const bySurest = (a: LoadCircuit, b: LoadCircuit): number => lengthOf(a.plus) + lengthOf(a.minus) - lengthOf(b.plus) - lengthOf(b.minus);
export const pickSurest = (ways: ReadonlyArray<NetWay>): NetWay | undefined => [...ways].sort((a, b) => lengthOf(a) - lengthOf(b))[0];

/** All circuits of a load between `feeds` and `homes`, whatever else is closed with them. */
export function listClosed(circuit: CircuitDocument, load: Load, feeds: Terminals, homes: Terminals): LoadCircuit[] {
  const waysHome = listWaysHome(circuit, load, homes);
  return listWaysTo(circuit, load, feeds).flatMap((plus) => waysHome
    .filter((minus) => minus.from.net !== plus.to.net && areOpenTogether(plus.positions, minus.positions))
    .map((minus): LoadCircuit => ({ plus, minus, poles: `${plus.to.net} ${minus.from.net}`, positions: new Map([...plus.positions, ...minus.positions]) })));
}

/**
 * The circuits of a load between `feeds` and `homes`, the surest first. A longer one between the same two poles is in the list only
 * when it is closed in a position in which the shorter one is not: there it carries the whole current. In a position that shorts the
 * supply, as the two transistors of a bridge can, no load gets any. Without this, the current of a motor would run through the bridge
 * of another one. A home the supply does not reach counts only while no circuit is closed without it.
 */
export function listLoadCircuits(circuit: CircuitDocument, load: Load, feeds: Terminals, homes: Terminals): LoadCircuit[] {
  const closed = listClosed(circuit, load, feeds, homes);
  const shorts = listShorts(circuit, feeds, homes);
  const atHome = dropSpare(closed.filter(({ minus }) => !minus.to.isStray).sort(bySurest), shorts);
  return atHome.length > 0 ? atHome : dropSpare(closed.sort(bySurest), shorts);
}

/** The surest circuit of the load at a connector between `feeds` and `homes`, `null` while none is closed. */
export const findLoadCircuit = (circuit: CircuitDocument, connector: CircuitPartInstance, feeds: Terminals, homes: Terminals): LoadCircuit | null =>
  listLoadCircuits(circuit, loadAtConnector(connector), feeds, homes)[0] ?? null;
