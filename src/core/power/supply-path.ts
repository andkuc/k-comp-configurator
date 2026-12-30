// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Follows the wires from a source through fuses, switches, diodes and regulators to the board and to the modules it feeds (100% DOM-Free)
import type { BoardPowerInput, BoardProfile, CircuitDocument, CircuitPartInstance, SupplyLeadState, SupplyLoad, SupplyStage } from '../../types';
import { resolveBoardNet } from '../board-nets';
import { LEAD_STEPS, TWO_WAY } from './steps';
import { findWay, stepsFrom, type Way } from './ways';

const GND = 'NET_GND';

/** A module pin the source feeds, with the parts in the plus wire up to it and those in the minus wire. */
export interface LoadLead {
  readonly load: SupplyLoad;
  readonly stages: ReadonlyArray<SupplyStage>;
  readonly plusWay: SupplyLead['plusWay'];
}

export interface SupplyLead {
  readonly state: SupplyLeadState;
  readonly input?: BoardPowerInput;
  readonly stages: ReadonlyArray<SupplyStage>;
  /** Servos and motors the plus wire leads to. */
  readonly loads: ReadonlyArray<LoadLead>;
  /** False when a load has no way back to the source, or the source has none to the ground of the board. */
  readonly hasCommonGnd: boolean;
  /** The parts in the plus wire in the order the current passes them, each with the net behind it. */
  readonly plusWay: ReadonlyArray<{ readonly stage: SupplyStage; readonly net: string }>;
}

/** All nets the minus wire reaches, through switches and fuses and through the modules whose ground pins are one point. */
function groundReach(circuit: CircuitDocument, minus: string | undefined, loads: ReadonlyArray<SupplyLoad>): Map<string, SupplyStage[]> {
  const reached = new Map<string, SupplyStage[]>();
  const queue: Array<{ net: string; stages: SupplyStage[] }> = minus ? [{ net: minus, stages: [] }] : [];
  for (let here = queue.shift(); here; here = queue.shift()) {
    const { net, stages } = here;
    if (reached.has(net)) continue;
    reached.set(net, stages);
    for (const load of loads) if (load.groundNets.includes(net)) queue.push(...load.groundNets.map((to) => ({ net: to, stages })));
    for (const { to, stage } of stepsFrom(circuit, TWO_WAY, net)) queue.push({ net: to, stages: [...stages, stage] });
  }
  return reached;
}

const NO_LEAD = { stages: [], loads: [], hasCommonGnd: true, plusWay: [] } as const;

const toPlusWay = (way: Way<SupplyStage, unknown>): SupplyLead['plusWay'] => way.stages.map((stage, i) => ({ stage, net: way.nets[i] }));

/** Where the two wires of a source lead. `loads` are the module pins that hang on nets of the circuit. */
export function traceSupplyLead(
  board: BoardProfile,
  circuit: CircuitDocument,
  part: CircuitPartInstance,
  loads: ReadonlyArray<SupplyLoad> = []
): SupplyLead {
  const inputAt = (netId: string): BoardPowerInput | undefined =>
    board.powerInputs?.find((i) => resolveBoardNet(board, i.plusPin).id === netId);
  const gndAt = (netId: string): true | undefined => (netId === GND || loads.some((l) => l.groundNets.includes(netId)) ? true : undefined);
  const loadAt = (netId: string): SupplyLoad | undefined => loads.find((l) => l.netId === netId);
  const plus = part.pinNets['+'];
  const minus = part.pinNets['-'];

  if (findWay(circuit, plus, TWO_WAY, gndAt) && findWay(circuit, minus, TWO_WAY, (net) => inputAt(net) ?? loadAt(net))) {
    return { ...NO_LEAD, state: 'reversed' };
  }
  const reach = groundReach(circuit, minus, loads);
  const back = reach.get(GND);
  const fed = loads.flatMap((load): LoadLead[] => {
    const way = findWay(circuit, plus, LEAD_STEPS, (net) => (net === load.netId ? true : undefined));
    if (!way) return [];
    const home = load.groundNets.map((net) => reach.get(net)).find((stages) => stages !== undefined);
    return [{ load, stages: [...way.stages, ...(home ?? [])], plusWay: toPlusWay(way) }];
  });
  // A ground pin without any wire is an open pin, and that is reported for the module.
  const hasCommonGnd = back !== undefined && fed.every(({ load }) => load.groundNets.length === 0 || load.groundNets.some((net) => reach.has(net)));

  const way = findWay(circuit, plus, LEAD_STEPS, inputAt);
  if (!way) {
    if (fed.length === 0) return { ...NO_LEAD, state: 'open' };
    return { state: hasCommonGnd ? 'connected' : 'no-gnd', stages: [], loads: fed, hasCommonGnd, plusWay: fed[0].plusWay };
  }
  const plusWay = toPlusWay(way);
  if (!back) return { state: 'no-gnd', stages: [], loads: fed, hasCommonGnd: false, plusWay };
  return { state: hasCommonGnd ? 'connected' : 'no-gnd', input: way.end, stages: [...way.stages, ...back], loads: fed, hasCommonGnd, plusWay };
}
