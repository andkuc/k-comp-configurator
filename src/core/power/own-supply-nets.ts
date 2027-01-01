// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The plus wires between a second supply and its servos and motors, with their voltage for Shield and schematic (100% DOM-Free)
import type { CircuitDocument, ShieldNetDef, SupplyLoad } from '../../types';
import { loadSteps } from './steps';
import { nominalVoltage, voltageBehind } from './supply-report';
import { listWays } from './ways';

export type OwnSupplyNet = Required<Pick<ShieldNetDef, 'ownSupply' | 'nominalVoltageV'>>;

/**
 * Battery and adapter stay beside the Shield, so the net itself has to say which voltage it has: the highest one that can be there,
 * with two batteries at a change-over switch that of the stronger one. Nets of the board keep their own values, and behind an LM317
 * nobody knows it.
 */
export function listOwnSupplyNets(circuit: CircuitDocument, modules: ReadonlyArray<SupplyLoad>): Map<string, OwnSupplyNet> {
  const out = new Map<string, OwnSupplyNet>();
  const ofBoard = new Set(circuit.nets.filter((n) => n.scope === 'board').map((n) => n.id));
  const note = (net: string, volts: number): void => {
    if (!ofBoard.has(net)) out.set(net, { ownSupply: true, nominalVoltageV: Math.max(out.get(net)?.nominalVoltageV ?? 0, Math.round(volts * 100) / 100) });
  };
  for (const source of circuit.parts) {
    const plus = source.pinNets['+'];
    const sourceV = nominalVoltage(source);
    if (!plus || sourceV === null) continue;
    for (const { end, stages, nets } of listWays(circuit, plus, loadSteps(0))) {
      if (stages.some(({ kind }) => kind === 'other') || !modules.some(({ netId }) => netId === end)) continue;
      let volts = sourceV;
      note(plus, volts);
      stages.forEach((stage, i) => note(nets[i], volts = voltageBehind(stage, volts, 0)));
    }
  }
  return out;
}
