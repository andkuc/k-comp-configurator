// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Follows the wires from a source through fuses, switches, diodes and regulators to the board and to the modules it feeds (100% DOM-Free)
import type { BoardPowerInput, BoardProfile, CircuitDocument, CircuitPartInstance, SupplyLeadState, SupplyLoad, SupplyStage } from '../../types';
import { resolveBoardNet } from '../board-nets';
import { FUSE_PART_ID, getFuseModel } from './fuse';

const GND = 'NET_GND';
const FIXED_REGULATORS: Readonly<Record<string, number>> = { LM7805: 5, LM7809: 9, LM7812: 12 };

/** A way through one part, from the net it is entered at. */
interface Step {
  readonly to: string | undefined;
  readonly stage: SupplyStage;
}

function switchSteps(part: CircuitPartInstance, from: string): Step[] {
  const { '1': a, '2': com, '3': b } = part.pinNets;
  const stage: SupplyStage = { kind: 'switch', ref: part.refDes };
  // A lead that arrives at COM leaves at one of the two positions, and the other way round.
  if (from === com) return [{ to: a, stage }, { to: b, stage }];
  return from === a || from === b ? [{ to: com, stage }] : [];
}

function fuseSteps(part: CircuitPartInstance, from: string): Step[] {
  const { '1': a, '2': b } = part.pinNets;
  const { ohm, holdMa } = getFuseModel(part.params.fuseModel);
  return from === a || from === b ? [{ to: from === a ? b : a, stage: { kind: 'fuse', ref: part.refDes, ohm, holdMa } }] : [];
}

const STEPS: Readonly<Record<string, (part: CircuitPartInstance, from: string) => Step[]>> = {
  switch: switchSteps,
  [FUSE_PART_ID]: fuseSteps,
  diode: (part, from) => {
    if (part.pinNets.A !== from) return [];
    return [{ to: part.pinNets.K, stage: { kind: 'diode', ref: part.refDes, dropV: Number(part.params.forwardVoltageV) || 0.7 } }];
  },
  lm78xx: (part, from) => {
    if (part.pinNets.IN !== from || part.pinNets.GND !== GND) return [];
    const outV = FIXED_REGULATORS[String(part.params.regModel)] ?? 5;
    const stage: SupplyStage = { kind: 'linear-regulator', ref: part.refDes, outV, dropoutV: 2, quiescentMa: 5, rthKPerW: 65 };
    return [{ to: part.pinNets.OUT, stage }];
  }
};

/** Parts that pass the current both ways, so they may also lie in the minus wire. */
const TWO_WAY = ['switch', FUSE_PART_ID];

interface Way<T> {
  readonly end: T;
  readonly stages: ReadonlyArray<SupplyStage>;
  /** The net behind each of the stages. */
  readonly nets: ReadonlyArray<string>;
}

/** The shortest way from a net to one that `arrive` accepts. `via` names the parts that may lie in between. */
function findWay<T>(
  circuit: CircuitDocument,
  start: string | undefined,
  via: ReadonlyArray<string>,
  arrive: (netId: string) => T | undefined
): Way<T> | null {
  if (!start) return null;
  const seen = new Set([start]);
  const queue: Array<{ net: string; stages: SupplyStage[]; nets: string[] }> = [{ net: start, stages: [], nets: [] }];
  for (let here = queue.shift(); here; here = queue.shift()) {
    const { net, stages, nets } = here;
    const end = arrive(net);
    if (end !== undefined) return { end, stages, nets };
    if (net === GND) continue;
    for (const part of circuit.parts) {
      if (!via.includes(part.partDefId)) continue;
      for (const { to, stage } of STEPS[part.partDefId](part, net)) {
        if (!to || seen.has(to)) continue;
        seen.add(to);
        queue.push({ net: to, stages: [...stages, stage], nets: [...nets, to] });
      }
    }
  }
  return null;
}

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
    for (const part of circuit.parts) {
      if (!TWO_WAY.includes(part.partDefId)) continue;
      for (const { to, stage } of STEPS[part.partDefId](part, net)) if (to) queue.push({ net: to, stages: [...stages, stage] });
    }
  }
  return reached;
}

const NO_LEAD = { stages: [], loads: [], hasCommonGnd: true, plusWay: [] } as const;

const toPlusWay = (way: Way<unknown>): SupplyLead['plusWay'] => way.stages.map((stage, i) => ({ stage, net: way.nets[i] }));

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
    const way = findWay(circuit, plus, Object.keys(STEPS), (net) => (net === load.netId ? true : undefined));
    if (!way) return [];
    const home = load.groundNets.map((net) => reach.get(net)).find((stages) => stages !== undefined);
    return [{ load, stages: [...way.stages, ...(home ?? [])], plusWay: toPlusWay(way) }];
  });
  // A ground pin without any wire is an open pin, and that is reported for the module.
  const hasCommonGnd = back !== undefined && fed.every(({ load }) => load.groundNets.length === 0 || load.groundNets.some((net) => reach.has(net)));

  const way = findWay(circuit, plus, Object.keys(STEPS), inputAt);
  if (!way) {
    if (fed.length === 0) return { ...NO_LEAD, state: 'open' };
    return { state: hasCommonGnd ? 'connected' : 'no-gnd', stages: [], loads: fed, hasCommonGnd, plusWay: fed[0].plusWay };
  }
  const plusWay = toPlusWay(way);
  if (!back) return { state: 'no-gnd', stages: [], loads: fed, hasCommonGnd: false, plusWay };
  return { state: hasCommonGnd ? 'connected' : 'no-gnd', input: way.end, stages: [...way.stages, ...back], loads: fed, hasCommonGnd, plusWay };
}
