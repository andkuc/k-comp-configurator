// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Lines of the lab sheet's parts list for batteries and adapters: cells, holder or clip, plug and the parts in the lead
import { formatNumber, sourceLabel } from '../../core/hardware';
import { t } from '../../i18n/index';
import type { BoardPowerInput, CircuitDocument, CircuitPartInstance, SupplyStatus } from '../../types';
import { buildHolderLines } from '../circuit/holder-bom';

export interface BomLine {
  readonly qty: number;
  readonly name: string;
  readonly spec: string;
  readonly source: string;
  readonly isWire?: boolean;
}

/** Plug size and polarity, and the switch of the board that has to be set. */
function connectionText(input: BoardPowerInput | undefined): string {
  if (!input) return '';
  const { plug, stages } = input;
  const parts = stages.flatMap((s) => (s.kind === 'selector' ? [`${s.ref}: ${s.position}`] : []));
  if (plug) parts.unshift(t(plug.plus === 'center' ? 'supply.plugPlusInside' : 'supply.plugPlusOutside'));
  return parts.join(' · ');
}

function plugName(input: BoardPowerInput): string {
  const size = input.plug ? ` ${formatNumber(input.plug.outerMm, 1)} × ${formatNumber(input.plug.innerMm, 1)} mm` : '';
  return `${t('supply.bomPlug')}${size}`;
}

function sourceLines({ source, refDes, report }: SupplyStatus, part: CircuitPartInstance | undefined): BomLine[] {
  const input = report?.input.connector === 'barrel-jack' ? report.input : undefined;
  if (source.kind === 'adapter') {
    const spec = [`${sourceLabel(source)}, ${source.maxMa} mA`, ...(input ? [plugName(input), connectionText(input)] : [])];
    return [{ qty: 1, name: t('supply.adapter'), spec: spec.join(' · '), source: refDes }];
  }
  const { cell, cells } = source;
  const isBlock = cell.size === '9V';
  const plug = input ? { name: plugName(input), spec: connectionText(input) } : null;
  const kind = t(cell.chemistry === 'nimh' ? 'supply.nimh' : 'supply.alkaline');
  return [
    { qty: cells, name: isBlock ? t('supply.bomBlock') : t('supply.bomCell', { size: cell.size }), spec: `${kind} · ${formatNumber(cell.nominalV, 1)} V`, source: refDes },
    ...buildHolderLines(part?.params ?? {}, plug).map((l) => ({ ...l, source: refDes }))
  ];
}

export function buildSupplyBomLines(circuit: CircuitDocument | null | undefined, supplies: ReadonlyArray<SupplyStatus>): BomLine[] {
  return supplies.flatMap((status) => {
    const lead = (circuit?.parts ?? []).filter((p) => status.leadRefs.includes(p.refDes));
    return [...sourceLines(status, circuit?.parts.find((p) => p.id === status.partId)), ...lead.map((p) => ({ qty: 1, name: p.valueLabel, spec: t('supply.bomLead'), source: p.refDes }))];
  });
}
