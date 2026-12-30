// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The load at a connector: its largest current, and the way of that current to every pole and from there home (100% DOM-Free)
import type { CircuitDocument, CircuitPartInstance, SupplyStage } from '../../types';
import { LEAD_STEPS, loadSteps } from './steps';
import { findWay, type StepTable } from './ways';

const GND = 'NET_GND';

/** The field of a connector that says how much hangs on it. */
export const LOAD_FIELD = { key: 'loadMa', max: 10_000 } as const;

/** The largest current of the load at a connector (mA), 0 without one. */
export const loadMaOf = ({ params }: Pick<CircuitPartInstance, 'params'>): number =>
  Math.min(LOAD_FIELD.max, Math.max(0, Math.round(Number(params[LOAD_FIELD.key])) || 0));

/** A way with the net it starts at. The stage of a part that only switches the current or lets it pass is `null`. */
export interface NetWay {
  readonly nets: ReadonlyArray<string>;
  readonly stages: ReadonlyArray<SupplyStage | null>;
}

/** The shortest way from one of `starts` to one of `ends`. */
function shortestWay(circuit: CircuitDocument, starts: ReadonlyArray<string>, steps: StepTable<SupplyStage | null>, ends: ReadonlyArray<string>): NetWay | null {
  const ways = starts.flatMap((start): NetWay[] => {
    const way = findWay(circuit, start, steps, (net) => ends.includes(net) || undefined);
    return way ? [{ nets: [start, ...way.nets], stages: way.stages }] : [];
  });
  return ways.sort((a, b) => a.nets.length - b.nets.length)[0] ?? null;
}

/** One net of a connector: the way from a feed to it, and from it home. */
export interface PoleWays {
  readonly net: string;
  readonly plus: NetWay | null;
  readonly minus: NetWay | null;
}

const polesOf = ({ pinNets }: CircuitPartInstance): string[] => [...new Set(Object.values(pinNets))].filter((net) => net !== GND);

/** Whether the current of the load can come from one of these nets. */
export const isFedFrom = (circuit: CircuitDocument, connector: CircuitPartInstance, feeds: ReadonlyArray<string>): boolean =>
  shortestWay(circuit, feeds, loadSteps(loadMaOf(connector)), polesOf(connector)) !== null;

/**
 * The ways of the current of a load, from `feeds` to each pole of its connector but GND, and from there to `homes`. A pole
 * that is not switched is plus or minus for good. Only one behind a transistor or a relay can be both, to turn a motor round.
 */
export function listPoleWays(circuit: CircuitDocument, connector: CircuitPartInstance, feeds: ReadonlyArray<string>, homes: ReadonlyArray<string>): PoleWays[] {
  const steps = loadSteps(loadMaOf(connector));
  return polesOf(connector).map((net) => {
    const plus = shortestWay(circuit, feeds, LEAD_STEPS, [net]);
    if (plus) return { net, plus, minus: null };
    const minus = shortestWay(circuit, [net], LEAD_STEPS, homes);
    if (minus) return { net, plus: null, minus };
    return { net, plus: shortestWay(circuit, feeds, steps, [net]), minus: shortestWay(circuit, [net], steps, homes) };
  });
}
