// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Supply card in the inspector: traffic light and one sentence, opened with voltages, run time, findings and what to set
import { boardOf } from '../../boards';
import { canConnectToJack, canMeasureBattery, listShieldConnectors, type LeadPartKind } from '../../core/circuit';
import {
  formatHours, formatNumber, formatVolts, getCompDef, getDisplayLabel, heaviestOnBoard, inputLabel, monitorText, pickBatteryPin, railLabel, sourceLabel,
  supplyFindingText
} from '../../core/hardware';
import { escapeHtml } from '../../core/html';
import { batteryWarnV } from '../../core/patterns';
import { listAdcPins, type ShieldConnector } from '../../core/power';
import { t } from '../../i18n/index';
import type { BoardProfile, CircuitDocument, Design, SupplyReport, SupplyStation, SupplyStatus } from '../../types';
import { moduleSupplySummary, renderModuleLoadsHtml, renderModuleShieldWayHtml, renderShortCircuitNote } from './module-supply-card';
import { connectorName } from './part-names';

export interface SupplyCardCallbacks {
  readonly onInsertLeadParts: (partId: string, kinds: ReadonlyArray<LeadPartKind>) => void;
  readonly onConnectToJack: (partId: string) => void;
  readonly onConnectToShield: (partId: string, connector: ShieldConnector) => void;
  readonly onBatteryMonitor: (partId: string, action: MonitorAction) => void;
  /** Joins the minus wire with GND of the board (SUP-07). */
  readonly onJoinGround: (partId: string) => void;
  readonly onOwnSupply: (instanceId: string) => void;
}

/** `measure` puts in what is missing, the divider or the code block or both; `fit` corrects the divider. */
export type MonitorAction = 'measure' | 'fit';

type Light = 'ok' | 'warn' | 'bad' | 'off';

/** Kept while the panel is drawn again after every change. */
let isOpen = false;

const STATION_TEXT = { fuse: 'supply.fuse', diode: 'supply.diode', 'linear-regulator': 'supply.regulator' } as const;
const STATE_TEXT = { open: 'supply.open', 'no-gnd': 'supply.noGnd', reversed: 'supply.reversed' } as const;

function summarize(board: BoardProfile, status: SupplyStatus): { readonly light: Light; readonly text: string } {
  const r = status.report;
  // Without a common ground there is a report as well, and its first finding says so.
  if (!r || (status.state !== 'connected' && !r.findings.some((f) => f.id === 'SUP-07'))) {
    const state = status.state === 'connected' ? 'open' : status.state;
    return { light: state === 'open' ? 'off' : 'bad', text: t(STATE_TEXT[state]) };
  }
  const first = r.findings.find((f) => f.severity === 'error') ?? r.findings.find((f) => f.severity === 'warning');
  if (first) return { light: first.severity === 'error' ? 'bad' : 'warn', text: supplyFindingText(board, status, r, first) };
  if (!r.input) return { light: 'ok', text: moduleSupplySummary(r) };
  const rail = railLabel(board, r.input);
  return { light: 'ok', text: r.runtime ? t('supply.ok', { rail, hours: formatHours(r.runtime.clean) }) : t('supply.okAdapter', { rail }) };
}

function stationName(st: SupplyStation, r: SupplyReport): string {
  if (st.kind === 'source') return `${st.ref} · ${sourceLabel(r.source)}`;
  return `${st.ref} · ${t(STATION_TEXT[st.kind])}`;
}

/** The voltage behind every part on the way, for a fresh source, at the limit and when it is empty. */
function renderStationsHtml(r: SupplyReport): string {
  const columns = r.source.kind === 'battery' ? (['fresh', 'limit', 'empty'] as const) : (['fresh', 'limit'] as const);
  const heads = { fresh: r.source.kind === 'battery' ? 'supply.colFresh' : 'supply.volts', limit: 'supply.colLimit', empty: 'supply.colEmpty' };
  const rows = r.stations.map((st, i) => {
    const isLast = i === r.stations.length - 1;
    const cells = columns.map((c) => {
      const isLow = st[c] < st.limit - 0.005;
      const mark = isLast ? ` <span aria-hidden="true">${isLow ? '✗' : '✓'}</span>` : '';
      return `<td class="${isLow ? 'is-low' : ''}">${formatNumber(st[c], 1)} V${mark}</td>`;
    });
    return `<tr><th scope="row">${escapeHtml(stationName(st, r))}</th>${cells.join('')}</tr>`;
  });
  return `
    <table class="supply-table">
      <thead><tr><td></td>${columns.map((c) => `<th scope="col">${escapeHtml(t(heads[c]))}</th>`).join('')}</tr></thead>
      <tbody>${rows.join('')}</tbody>
    </table>`;
}

function renderRuntimeHtml(r: SupplyReport): string {
  const ma = Math.round(r.loadMa);
  const load = t(r.loadMeasured ? 'supply.loadMeasured' : 'supply.loadEstimated', { ma });
  if (!r.runtime) return `<p>${escapeHtml(load)}</p>`;
  const pct = Math.round(r.cleanShare * 100);
  const text = pct > 0
    ? t('supply.runtime', { clean: formatHours(r.runtime.clean), total: formatHours(r.runtime.total) })
    : t('supply.runtimeNever', { total: formatHours(r.runtime.total) });
  return `
    <div class="supply-bar" aria-hidden="true"><span style="width:${pct}%"></span></div>
    <p>${escapeHtml(load)} ${escapeHtml(text)}</p>`;
}

/** What has to be done on the real board. */
function renderStepsHtml({ input }: SupplyReport): string {
  if (!input) return '';
  const { plug, stages } = input;
  const steps: string[] = [];
  if (plug) {
    const size = { outer: formatNumber(plug.outerMm, 1), inner: formatNumber(plug.innerMm, 1) };
    steps.push(t(plug.plus === 'center' ? 'supply.plugCenter' : 'supply.plugOuter', size));
  }
  for (const s of stages) if (s.kind === 'selector') steps.push(t('tip.supplySwitch', { ref: s.ref, pos: s.position }));
  return steps.length ? `<ul class="supply-steps">${steps.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ul>` : '';
}

interface MonitorState {
  /** What the card says about measuring the battery, empty when there is nothing to say. */
  readonly text: string;
  readonly buttons: ReadonlyArray<{ readonly action: MonitorAction; readonly label: string }>;
}

function getMonitorState(design: Design, doc: CircuitDocument, { report, monitor, partId }: SupplyStatus): MonitorState {
  const board = boardOf(design);
  const block = design.codeBlocks.find((b) => b.type === 'battery_monitor');
  if (report?.source.kind !== 'battery' || !report.input || listAdcPins(board).length === 0) return { text: '', buttons: [] };
  if (monitor) {
    const buttons = [
      ...(monitor.pinV > monitor.limitV && monitor.r1PartIds.length === 1 ? [{ action: 'fit', label: 'supply.fitDivider' } as const] : []),
      ...(block ? [] : [{ action: 'measure', label: 'supply.addBlock' } as const])
    ];
    return { text: monitorText(board, monitor, block ? batteryWarnV(block.config, monitor) : null), buttons };
  }
  if (!canMeasureBattery(doc, board, partId)) return { text: t('supply.noMeasure'), buttons: [] };
  if (!pickBatteryPin(design)) return { text: t('supply.noPin'), buttons: [] };
  return { text: '', buttons: [{ action: 'measure', label: 'supply.measure' }] };
}

function renderDetailsHtml(board: BoardProfile, status: SupplyStatus, r: SupplyReport, monitorLine: string, showExpert: boolean): string {
  const problems = r.findings.filter((f) => f.severity !== 'hint');
  const findings = problems
    .map((f) => `<li>${escapeHtml(supplyFindingText(board, status, r, f))}</li>`)
    .join('');
  const heat = showExpert && r.heat && r.heat.watts >= 0.05
    ? `<p>${escapeHtml(t('supply.heat', { ref: r.heat.ref, watts: formatNumber(r.heat.watts, 1), rise: Math.round(r.heat.riseK) }))}</p>`
    : '';
  const limit = r.input ? t('supply.limit', { input: inputLabel(board, r.input), needed: formatVolts(r.requiredV), rail: railLabel(board, r.input) }) : '';
  return `
    ${renderStationsHtml(r)}
    ${limit ? `<p>${escapeHtml(limit)}</p>` : ''}
    ${renderRuntimeHtml(r)}
    ${renderModuleLoadsHtml(r)}
    ${monitorLine ? `<p data-supply-monitor>${escapeHtml(monitorLine)}</p>` : ''}
    ${heat}
    ${renderStepsHtml(r)}
    ${problems.length > 1 ? `<ul class="supply-findings">${findings}</ul>` : ''}`;
}

const INSERT_TEXT = { diode: 'supply.insertDiode', switch: 'supply.insertSwitch', fuse: 'supply.insertFuse' } as const;

function renderInsertButton(partId: string, kinds: ReadonlyArray<LeadPartKind>): string {
  const label = t(kinds.length > 1 ? 'supply.insertSwitchFuse' : INSERT_TEXT[kinds[0]]);
  return `<button type="button" class="btn btn-xs btn-primary" data-supply-insert="${kinds.join(' ')}" data-supply-part="${escapeHtml(partId)}">${escapeHtml(label)}</button>`;
}

/** The other way to the board, for a source without wires: over a connector on the Shield. */
function renderShieldWayHtml(board: BoardProfile, doc: CircuitDocument, status: SupplyStatus): string {
  const { partId, source, report } = status;
  if (report && !report.input) return renderModuleShieldWayHtml(board, doc, status);
  const buttons = listShieldConnectors(doc, board, partId).map((c) =>
    `<button type="button" class="btn btn-xs" data-supply-shield="${c}" data-supply-part="${escapeHtml(partId)}">${escapeHtml(connectorName(c))}</button>`);
  return buttons.length ? `<p>${escapeHtml(t(source.kind === 'battery' ? 'supply.viaShield' : 'supply.viaShieldAdapter'))}</p><div class="supply-actions">${buttons.join('')}</div>` : '';
}

/** The card of a source, or an empty string for every other part. `showExpert` adds heat, for Professional. */
export function renderSupplyCardHtml(design: Design, doc: CircuitDocument, status: SupplyStatus | undefined, showExpert: boolean): string {
  if (!status) return '';
  const board = boardOf(design);
  const { light, text } = summarize(board, status);
  const hint = status.report?.findings.find((f) => f.severity === 'hint');
  const hintHtml = status.report && hint ? `<p data-supply-hint>${escapeHtml(supplyFindingText(board, status, status.report, hint))}</p>` : '';
  const monitor = getMonitorState(design, doc, status);
  // Too much current for the source: a servo with a battery of its own takes the load off it.
  const heavy = status.report?.input && !status.report.loadLimitRef && status.report.findings.some((f) => f.id === 'SUP-05') ? heaviestOnBoard(design.active) : null;
  const summary = `<span class="supply-light" aria-hidden="true"></span><span>${escapeHtml(text)}</span>`;
  const buttons = [
    canConnectToJack(doc, board, status.partId)
      ? `<button type="button" class="btn btn-xs btn-primary" data-supply-jack="${escapeHtml(status.partId)}">${escapeHtml(t('supply.toJack'))}</button>`
      : '',
    status.report?.findings.some((f) => f.id === 'SUP-07')
      ? `<button type="button" class="btn btn-xs btn-primary" data-supply-ground="${escapeHtml(status.partId)}">${escapeHtml(t('supply.joinGround'))}</button>`
      : '',
    heavy ? `<button type="button" class="btn btn-xs btn-primary" data-supply-own="${escapeHtml(heavy.instanceId)}">${escapeHtml(t('supply.ownFor', { name: getDisplayLabel(getCompDef(heavy.compId)) }))}</button>` : '',
    status.report?.findings.some((f) => f.id === 'SUP-04') ? renderInsertButton(status.partId, ['diode']) : '',
    status.report && hint ? renderInsertButton(status.partId, status.report.missingInLead) : '',
    ...monitor.buttons.map(({ action, label }) =>
      `<button type="button" class="btn btn-xs${action === 'fit' ? ' btn-primary' : ''}" data-supply-monitor-action="${action}" data-supply-part="${escapeHtml(status.partId)}">${escapeHtml(t(label))}</button>`)
  ].join('');
  const body = status.report
    ? `<details class="supply-details" ${isOpen ? 'open' : ''}><summary>${summary}</summary>${renderDetailsHtml(board, status, status.report, monitor.text, showExpert)}</details>`
    : `<div>${summary}</div>`;
  return `<section class="supply-card${light === 'off' ? '' : ` is-${light}`}" aria-label="${escapeHtml(t('supply.cardTitle'))}">${body}${renderShortCircuitNote(status.report)}${hintHtml}${buttons ? `<div class="supply-actions">${buttons}</div>` : ''}${renderShieldWayHtml(board, doc, status)}</section>`;
}

export function bindSupplyCardEvents(host: HTMLElement, cb: SupplyCardCallbacks): void {
  const details = host.querySelector<HTMLDetailsElement>('.supply-details');
  details?.addEventListener('toggle', () => { isOpen = details.open; });
  host.querySelectorAll<HTMLElement>('[data-supply-insert]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const { supplyPart, supplyInsert } = btn.dataset;
      if (supplyPart && supplyInsert) cb.onInsertLeadParts(supplyPart, supplyInsert.split(' ') as LeadPartKind[]);
    });
  });
  host.querySelectorAll<HTMLElement>('[data-supply-shield]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const { supplyPart, supplyShield } = btn.dataset;
      if (supplyPart && supplyShield) cb.onConnectToShield(supplyPart, supplyShield as ShieldConnector);
    });
  });
  host.querySelectorAll<HTMLElement>('[data-supply-monitor-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const { supplyPart, supplyMonitorAction } = btn.dataset;
      if (supplyPart) cb.onBatteryMonitor(supplyPart, supplyMonitorAction === 'fit' ? 'fit' : 'measure');
    });
  });
  host.querySelector<HTMLElement>('[data-supply-ground]')?.addEventListener('click', (ev) => {
    const id = (ev.currentTarget as HTMLElement).dataset.supplyGround;
    if (id) cb.onJoinGround(id);
  });
  host.querySelector<HTMLElement>('[data-supply-own]')?.addEventListener('click', (ev) => {
    const id = (ev.currentTarget as HTMLElement).dataset.supplyOwn;
    if (id) cb.onOwnSupply(id);
  });
  host.querySelector<HTMLElement>('[data-supply-jack]')?.addEventListener('click', (ev) => {
    const id = (ev.currentTarget as HTMLElement).dataset.supplyJack;
    if (id) cb.onConnectToJack(id);
  });
}
