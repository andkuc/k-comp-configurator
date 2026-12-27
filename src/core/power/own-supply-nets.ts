// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The nets between a second supply and its servos and motors, with voltage and current for Shield and schematic (100% DOM-Free)
import type { BoardProfile, CircuitDocument, ShieldNetDef, SupplyLoad } from '../../types';
import { isSourcePart } from './source';
import { nominalVoltage, voltageBehind } from './supply-report';
import { traceSupplyLead } from './supply-path';

export type OwnSupplyNet = Required<Pick<ShieldNetDef, 'ownSupply' | 'nominalVoltageV' | 'maxCurrentMa'>>;

/**
 * Battery and adapter stay beside the Shield, so the net itself has to say what it carries. The current is that of
 * blocked servos and motors: every start needs it for a moment. Nets of the board keep their own values.
 */
export function listOwnSupplyNets(board: BoardProfile, circuit: CircuitDocument, loads: ReadonlyArray<SupplyLoad>): Map<string, OwnSupplyNet> {
  const out = new Map<string, OwnSupplyNet>();
  const scopeOf = new Map(circuit.nets.map((n) => [n.id, n.scope]));
  for (const part of circuit.parts) {
    const source = isSourcePart(part) ? nominalVoltage(part) : null;
    if (source === null) continue;
    for (const { load, plusWay } of traceSupplyLead(board, circuit, part, loads).loads) {
      const ma = Math.max(load.currentMa, load.stallMa);
      let volts = source;
      const nets = [{ net: part.pinNets['+'], volts }, ...plusWay.map(({ stage, net }) => ({ net, volts: (volts = voltageBehind(stage, volts, 0)) }))];
      nets.forEach(({ net, volts: v }, i) => {
        if (!net || scopeOf.get(net) === 'board') return;
        out.set(net, { ownSupply: i === 0 ? 'source' : 'lead', nominalVoltageV: Math.round(v * 100) / 100, maxCurrentMa: (out.get(net)?.maxCurrentMa ?? 0) + ma });
      });
    }
  }
  return out;
}
