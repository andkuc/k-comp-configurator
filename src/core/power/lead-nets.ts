// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What the nets between a source and what it feeds carry, for the Shield: the current, and for servos and motors the voltage (100% DOM-Free)
import type { BoardProfile, CircuitDocument, CircuitNetDef, ShieldNetDef, SupplyLoad } from '../../types';
import { FIXED_RAIL_IDS, isSupplyNetId } from '../board-nets';
import { traceSupplyLead, type Lead } from './supply-path';
import { nominalVoltage, voltageBehind } from './supply-report';

export type LeadNet = Pick<ShieldNetDef, 'ownSupply' | 'nominalVoltageV' | 'maxCurrentMa'>;

/**
 * 5 V, 3.3 V, GND and the signals of the board cannot say how much they carry: nobody knows which of their traces is on the way, and
 * the one of a sensor would have to be as wide as that of a motor. `VIN` and the jack only pass on what a source delivers.
 */
const hasCurrent = ({ id, scope }: CircuitNetDef): boolean => scope !== 'board' || (isSupplyNetId(id) && !FIXED_RAIL_IDS.includes(id));

/** Nominal voltage on each net of the plus wire, the one at the source first. */
function voltagesOn({ plusWay }: Lead, plus: string, sourceV: number): Array<readonly [net: string, volts: number]> {
  let volts = sourceV;
  return [[plus, volts], ...plusWay.map(({ to, stages }) => [to, (volts = stages.reduce((v, stage) => voltageBehind(stage, v, 0), volts))] as const)];
}

/**
 * Battery and adapter stay beside the Shield, so the nets of their leads have to say themselves what they carry: `boardMa` up to the
 * board, and the current of blocked servos and motors, because every start needs it for a moment. Only the nets to a servo or a motor
 * get a voltage of their own, and nets of the board keep theirs. Where two sources lead, the higher value counts.
 */
export function listLeadNets(board: BoardProfile, circuit: CircuitDocument, boardMa: number, modules: ReadonlyArray<SupplyLoad>): Map<string, LeadNet> {
  const out = new Map<string, LeadNet>();
  const scopes = new Map(circuit.nets.filter(hasCurrent).map(({ id, scope }) => [id, scope]));
  for (const part of circuit.parts) {
    const sourceV = nominalVoltage(part);
    const { '+': plus, '-': minus } = part.pinNets;
    if (sourceV === null || !plus) continue;
    const lead = traceSupplyLead(board, circuit, part, modules);
    const currents = new Map<string, number>();
    const draws = [...(lead.input ? [{ ...lead, ma: boardMa }] : []), ...lead.loads.map((l) => ({ ...l, ma: Math.max(l.load.currentMa, l.load.stallMa) }))];
    for (const { plusWay, homeWay, ma } of draws) {
      const nets = new Set([plus, ...plusWay.map(({ to }) => to), ...(minus ? [minus] : []), ...homeWay.map(({ to }) => to)]);
      for (const net of nets) currents.set(net, (currents.get(net) ?? 0) + ma);
    }
    for (const [net, ma] of currents) {
      if (scopes.has(net) && ma > 0) out.set(net, { ...out.get(net), maxCurrentMa: Math.max(out.get(net)?.maxCurrentMa ?? 0, ma) });
    }
    for (const [net, volts] of lead.loads.flatMap((l) => voltagesOn(l, plus, sourceV))) {
      if (scopes.get(net) === 'board' || !scopes.has(net)) continue;
      out.set(net, { ...out.get(net), ownSupply: true, nominalVoltageV: Math.max(out.get(net)?.nominalVoltageV ?? 0, Math.round(volts * 100) / 100) });
    }
  }
  return out;
}
