// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Lines of the lab sheet's parts list for batteries and adapters: cells, holder or clip, plug and the parts in the lead
import { consumerNames, formatNumber, sourceLabel } from '../../core/hardware';
import { t } from '../../i18n/index';
import { findSourceConnector, FUSE_PART_ID, isShieldConnector } from '../../core/power';
import type { BoardPowerInput, CircuitDocument, CircuitPartInstance, SupplyStatus } from '../../types';
import { buildHolderLines } from '../circuit/holder-bom';
import { connectorName } from '../circuit/part-names';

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

/** What the lead of a source carries at its end so that it fits the connector on the Shield. A screw terminal takes bare wires. */
function connectorPlug(connector: CircuitPartInstance | undefined): { readonly name: string; readonly spec: string } | null {
  if (connector?.partDefId === 'jst-xh') return { name: t('supply.bomXhPlug'), spec: `${connector.valueLabel} · ${t('supply.bomWires')}` };
  if (connector?.partDefId !== 'dc-jack') return null;
  return { name: `${t('supply.bomPlug')} ${formatNumber(5.5, 1)} × ${formatNumber(2.1, 1)} mm`, spec: t('supply.plugPlusInside') };
}

function sourceLines({ source, refDes: ref, report }: SupplyStatus, part: CircuitPartInstance | undefined, connector: CircuitPartInstance | undefined): BomLine[] {
  // With two batteries on the table the list says which one belongs to the servo.
  const refDes = report && !report.input ? `${ref} (${consumerNames(report.consumers)})` : ref;
  const input = report?.input?.connector === 'barrel-jack' ? report.input : undefined;
  if (source.kind === 'adapter') {
    const spec = [`${sourceLabel(source)}, ${source.maxMa} mA`, ...(input ? [plugName(input), connectionText(input)] : [])];
    return [{ qty: 1, name: t('supply.adapter'), spec: spec.join(' · '), source: refDes }];
  }
  const { cell, cells } = source;
  const isBlock = cell.size === '9V';
  const plug = input ? { name: plugName(input), spec: connectionText(input) } : connectorPlug(connector);
  const kind = t(cell.chemistry === 'nimh' ? 'supply.nimh' : 'supply.alkaline');
  return [
    { qty: cells, name: isBlock ? t('supply.bomBlock') : t('supply.bomCell', { size: cell.size }), spec: `${kind} · ${formatNumber(cell.nominalV, 1)} V`, source: refDes },
    ...buildHolderLines(part?.params ?? {}, plug).map((l) => ({ ...l, source: refDes }))
  ];
}

function leadLine(part: CircuitPartInstance): BomLine {
  const model = part.partDefId === FUSE_PART_ID ? [`${part.params.fuseModel}`] : [];
  return { qty: 1, name: part.valueLabel, spec: [t('supply.bomLead'), ...model].join(' · '), source: part.refDes };
}

function connectorLine(part: CircuitPartInstance): BomLine {
  const name = isShieldConnector(part.partDefId) ? connectorName(part.partDefId) : part.valueLabel;
  return { qty: 1, name, spec: `${part.valueLabel} · ${t('supply.placeShield')}`, source: part.refDes };
}

function monitorLine(part: CircuitPartInstance): BomLine {
  return { qty: 1, name: part.valueLabel, spec: t('supply.bomMonitor'), source: part.refDes };
}

export function buildSupplyBomLines(circuit: CircuitDocument | null | undefined, supplies: ReadonlyArray<SupplyStatus>): BomLine[] {
  return supplies.flatMap((status) => {
    const lead = (circuit?.parts ?? []).filter((p) => status.leadRefs.includes(p.refDes));
    const divider = (circuit?.parts ?? []).filter((p) => status.monitor?.partIds.includes(p.id));
    const part = circuit?.parts.find((p) => p.id === status.partId);
    const connector = circuit && part ? findSourceConnector(circuit, part) : undefined;
    return [...sourceLines(status, part, connector), ...(connector ? [connectorLine(connector)] : []), ...lead.map(leadLine), ...divider.map(monitorLine)];
  });
}
