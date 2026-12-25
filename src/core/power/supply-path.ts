// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Follows the wires from a source through diodes, switches and regulators to an input of the board (100% DOM-Free)
import type { BoardPowerInput, BoardProfile, CircuitDocument, CircuitPartInstance, SupplyLeadState, SupplyStage } from '../../types';
import { resolveBoardNet } from '../board-nets';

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

const STEPS: Readonly<Record<string, (part: CircuitPartInstance, from: string) => Step[]>> = {
  switch: switchSteps,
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

interface Way<T> {
  readonly end: T;
  readonly stages: ReadonlyArray<SupplyStage>;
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
  const queue: Array<{ net: string; stages: SupplyStage[] }> = [{ net: start, stages: [] }];
  for (let here = queue.shift(); here; here = queue.shift()) {
    const { net, stages } = here;
    const end = arrive(net);
    if (end !== undefined) return { end, stages };
    if (net === GND) continue;
    for (const part of circuit.parts) {
      if (!via.includes(part.partDefId)) continue;
      for (const { to, stage } of STEPS[part.partDefId](part, net)) {
        if (!to || seen.has(to)) continue;
        seen.add(to);
        queue.push({ net: to, stages: [...stages, stage] });
      }
    }
  }
  return null;
}

export interface SupplyLead {
  readonly state: SupplyLeadState;
  readonly input?: BoardPowerInput;
  readonly stages: ReadonlyArray<SupplyStage>;
}

/** Where the two wires of a source lead. */
export function traceSupplyLead(board: BoardProfile, circuit: CircuitDocument, part: CircuitPartInstance): SupplyLead {
  const inputAt = (netId: string): BoardPowerInput | undefined =>
    board.powerInputs?.find((i) => resolveBoardNet(board, i.plusPin).id === netId);
  const gndAt = (netId: string): true | undefined => (netId === GND ? true : undefined);
  const plus = part.pinNets['+'];
  const minus = part.pinNets['-'];

  if (findWay(circuit, plus, ['switch'], gndAt) && findWay(circuit, minus, ['switch'], inputAt)) {
    return { state: 'reversed', stages: [] };
  }
  const way = findWay(circuit, plus, Object.keys(STEPS), inputAt);
  if (!way) return { state: 'open', stages: [] };
  const back = findWay(circuit, minus, ['switch'], gndAt);
  if (!back) return { state: 'no-gnd', stages: [] };
  return { state: 'connected', input: way.end, stages: [...way.stages, ...back.stages] };
}
