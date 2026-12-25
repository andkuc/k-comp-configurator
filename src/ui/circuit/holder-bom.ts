// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What a battery holder adds to the parts list of the lab sheet: holder or clip, screws and the plug (#165)
import { holderUm, resolveBatteryHolder } from '../../core/shield/battery-holder';
import { screwForHoleUm } from '../../core/shield/holder-footprint';
import { t } from '../../i18n/index';
import type { CircuitPartInstance } from '../../types';

export interface HolderBomLine {
  readonly qty: number;
  readonly name: string;
  readonly spec: string;
}

const LEAD_TEXT = { wires: 'supply.bomWires', studs: 'holder.bomStuds', plug: 'holder.bomPlug', pins: 'holder.bomPins' } as const;

/** `plug`: what the jack of the board takes, if the battery goes there. For a 9 V block a clip with wires is enough. */
export function buildHolderLines(params: CircuitPartInstance['params'], plug: Omit<HolderBomLine, 'qty'> | null): HolderBomLine[] {
  const h = resolveBatteryHolder(params);
  const { holes, preset } = h;
  const hasPlug = h.connection === 'plug';
  const ownPlug = plug && !hasPlug ? [{ qty: 1, ...plug }] : [];
  const wires = t('supply.bomWires');
  if (h.cell === '9V' && h.mount === 'beside' && !preset && h.connection === 'wires') {
    return [{ qty: 1, name: t('supply.bomClip'), spec: wires }, ...ownPlug];
  }
  const spec = [...(preset ? [`${preset.maker} ${preset.model}`] : []), t(LEAD_TEXT[h.connection]), ...(hasPlug && plug ? [plug.spec] : [])];
  const pack = h.cell === '9V' ? '9 V' : `${h.cells}× ${h.cell}`;
  const isDrilled = h.mount === 'screwed' && holes?.diameter && holes.at.length > 0;
  return [
    { qty: 1, name: t('supply.bomHolder', { pack }), spec: spec.join(' · ') },
    ...(h.connection === 'studs' ? [{ qty: 1, name: t('holder.bomClip'), spec: wires }] : []),
    ...(isDrilled
      ? [{ qty: holes.at.length, name: t('holder.bomScrew', { thread: screwForHoleUm(holderUm(holes.diameter!.mm)).thread }), spec: t('holder.bomForHolder') }]
      : []),
    ...ownPlug
  ];
}
