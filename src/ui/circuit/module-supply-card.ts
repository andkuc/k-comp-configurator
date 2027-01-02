// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What the supply card says about servos and motor drivers on a source: voltage against their limits, current, and the lead
import { formatHours, formatNumber, formatVolts, getCompDef, getDisplayLabel, loadNames } from '../../core/hardware';
import { listModuleConnectors } from '../../core/circuit';
import { html, type Html } from '../../core/html';
import { t } from '../../i18n/index';
import type { BoardProfile, CircuitDocument, SupplyConsumer, SupplyReport, SupplyStatus } from '../../types';
import { connectorName } from './part-names';

const nameOf = (compId: string): string => getDisplayLabel(getCompDef(compId)) || compId;

/** The one sentence when nothing is wrong. */
export function moduleSupplySummary(r: SupplyReport): string {
  const name = loadNames(r.consumers);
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
export function renderModuleLoadsHtml(r: SupplyReport): Html | null {
  if (r.consumers.length === 0) return null;
  const lines = [...new Set(r.consumers.flatMap(rangeLines))].map((l) => html`<li>${l}</li>`);
  const notes = [
    r.input ? '' : t('supply.limitLoad', { needed: formatVolts(r.requiredV) }),
    r.stallMa > 0 ? t('supply.stall', { amps: formatNumber(r.stallMa / 1000, 1) }) : '',
    r.consumers.some((c) => c.motors) ? t('supply.motorsIdle') : ''
  ].filter(Boolean);
  return html`<ul class="supply-steps" data-supply-loads>${lines}</ul>${notes.map((n) => html`<p>${n}</p>`)}`;
}

/** Fixed note below the card of a motor battery: it has no fuse, so the user has to be careful. */
export function renderShortCircuitNote(r: SupplyReport | undefined): Html | null {
  return r && !r.input && r.source.kind === 'battery' ? html`<p data-supply-short>${t('supply.shortCircuit')}</p>` : null;
}

/** Connectors on the Shield for a source that feeds motors only. */
export function renderModuleShieldWayHtml(board: BoardProfile, doc: CircuitDocument, { partId, source, report }: SupplyStatus): Html | null {
  if (!report || report.input) return null;
  const buttons = listModuleConnectors(doc, board, partId, report.consumers).map((c) =>
    html`<button type="button" class="btn btn-xs" data-supply-shield="${c}" data-supply-part="${partId}">${connectorName(c)}</button>`);
  if (!buttons.length) return null;
  const adds = source.kind === 'battery' && report.missingInLead.includes('switch');
  return html`<p>${t(adds ? 'supply.viaShieldSwitch' : 'supply.viaShieldPlain')}</p><div class="supply-actions">${buttons}</div>`;
}
