// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What the supply card says about servos and motors on a source: voltage against their limits, current, and the lead
import { consumerNames, formatHours, formatNumber, formatVolts, getCompDef, getDisplayLabel } from '../../core/hardware';
import { listModuleConnectors } from '../../core/circuit';
import { escapeHtml } from '../../core/html';
import { t } from '../../i18n/index';
import type { BoardProfile, CircuitDocument, SupplyConsumer, SupplyReport, SupplyStatus } from '../../types';
import { connectorName } from './part-names';

const nameOf = (compId: string): string => getDisplayLabel(getCompDef(compId)) || compId;

/** The one sentence when nothing is wrong. */
export function moduleSupplySummary(r: SupplyReport): string {
  const name = consumerNames(r.consumers);
  return r.runtime ? t('supply.okLoad', { name, hours: formatHours(r.runtime.clean) }) : t('supply.okLoadAdapter', { name });
}

function rangeLines({ compId, needs, motors, nominalV }: SupplyConsumer): string[] {
  const line = (name: string, min: number, max: number): string =>
    t('supply.loadRange', { name, min: formatVolts(min), max: formatVolts(max), volts: formatVolts(nominalV) });
  return [
    line(nameOf(compId), needs.minV, needs.maxV),
    ...(motors ? [line(motors.count > 1 ? `${motors.count}× ${nameOf(motors.compId)}` : nameOf(motors.compId), motors.minV, motors.maxV)] : [])
  ];
}

/** What every load may get and gets, the limit, and the current when something is blocked. */
export function renderModuleLoadsHtml(r: SupplyReport): string {
  if (r.consumers.length === 0) return '';
  const lines = [...new Set(r.consumers.flatMap(rangeLines))].map((l) => `<li>${escapeHtml(l)}</li>`);
  const stallMa = r.consumers.reduce((sum, c) => sum + c.stallMa, 0);
  const notes = [
    r.input ? '' : t('supply.limitLoad', { needed: formatVolts(r.requiredV) }),
    stallMa > 0 ? t('supply.stall', { amps: formatNumber(stallMa / 1000, 1) }) : '',
    r.consumers.some((c) => c.motors) ? t('supply.motorsIdle') : ''
  ].filter(Boolean);
  return `<ul class="supply-steps" data-supply-loads>${lines.join('')}</ul>${notes.map((n) => `<p>${escapeHtml(n)}</p>`).join('')}`;
}

/** Fixed note below the card of a motor battery: it has no fuse, so the user has to be careful. */
export function renderShortCircuitNote(r: SupplyReport | undefined): string {
  return r && !r.input && r.source.kind === 'battery' ? `<p data-supply-short>${escapeHtml(t('supply.shortCircuit'))}</p>` : '';
}

/** Connectors on the Shield for a source that feeds modules only. */
export function renderModuleShieldWayHtml(board: BoardProfile, doc: CircuitDocument, { partId, source, report }: SupplyStatus): string {
  if (!report || report.input) return '';
  const buttons = listModuleConnectors(doc, board, partId, report.consumers).map((c) =>
    `<button type="button" class="btn btn-xs" data-supply-shield="${c}" data-supply-part="${escapeHtml(partId)}">${escapeHtml(connectorName(c))}</button>`);
  if (!buttons.length) return '';
  const adds = source.kind === 'battery' && report.missingInLead.includes('switch');
  return `<p>${escapeHtml(t(adds ? 'supply.viaShieldSwitch' : 'supply.viaShieldPlain'))}</p><div class="supply-actions">${buttons.join('')}</div>`;
}
