// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Supply card in the inspector: traffic light and one sentence, opened with voltages, run time, findings and what to set
import { boardOf } from '../../boards';
import { canConnectToJack, canMeasureBattery, listShieldConnectors, type LeadPartKind } from '../../core/circuit';
import {
  formatHours, formatNumber, formatVolts, getCompDef, getDisplayLabel, heaviestOnBoard, inputLabel, monitorText, pickBatteryPin, railLabel, sourceLabel,
  supplyFindingText, wiringFaultTexts
} from '../../core/hardware';
import { html, type Html } from '../../core/html';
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
  /** Connects what is missing for a common GND: the minus wire or the ground pin of a module (SUP-07). */
  readonly onJoinGround: (partId: string) => void;
  readonly onOwnSupply: (instanceId: string) => void;
}

/** `measure` puts in what is missing, the divider or the code block or both; `fit` corrects the divider. */
export type MonitorAction = 'measure' | 'fit';

type Light = 'ok' | 'warn' | 'bad' | 'off';

/** Kept while the panel is drawn again after every change. */
let isOpen = false;

const STATION_TEXT = { fuse: 'supply.fuse', diode: 'supply.diode', 'linear-regulator': 'supply.regulator' } as const;

const unknownBehindText = ({ unknownBehind }: SupplyStatus): string | null =>
  (unknownBehind ? t('supply.unknownBehind', { parts: unknownBehind.join(', ') }) : null);

function summarize(board: BoardProfile, status: SupplyStatus): { readonly light: Light; readonly text: string } {
  const r = status.report;
  const [fault] = wiringFaultTexts(status);
  if (fault) return { light: 'bad', text: fault };
  if (!r) return { light: 'off', text: unknownBehindText(status) ?? (status.waitsFor ? t('supply.waitsFor', { ref: status.waitsFor }) : t('supply.open')) };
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

/** The voltage behind every part on the way, for a fresh source, at the limit and when it is empty. Without a limit there is nothing to judge. */
function renderStationsHtml(r: SupplyReport): Html {
  const hasLimit = r.requiredV > 0;
  const columns = (['fresh', 'limit', 'empty'] as const).filter((c) => (c === 'limit' ? hasLimit : c === 'fresh' || r.source.kind === 'battery'));
  const heads = { fresh: r.source.kind === 'battery' ? 'supply.colFresh' : 'supply.volts', limit: 'supply.colLimit', empty: 'supply.colEmpty' };
  const rows = r.stations.map((st, i) => {
    const isLast = i === r.stations.length - 1;
    const cells = columns.map((c) => {
      const isLow = st[c] < st.limit - 0.005;
      const mark = isLast && hasLimit ? html` <span aria-hidden="true">${isLow ? '✗' : '✓'}</span>` : '';
      return html`<td class="${isLow ? 'is-low' : ''}">${formatNumber(st[c], 1)} V${mark}</td>`;
    });
    return html`<tr><th scope="row">${stationName(st, r)}</th>${cells}</tr>`;
  });
  return html`
    <table class="supply-table">
      <thead><tr><td></td>${columns.map((c) => html`<th scope="col">${t(heads[c])}</th>`)}</tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
}

function renderRuntimeHtml(r: SupplyReport): Html {
  const ma = Math.round(r.loadMa);
  const load = t(r.loadMeasured ? 'supply.loadMeasured' : 'supply.loadEstimated', { ma });
  if (!r.runtime) return html`<p>${load}</p>`;
  if (r.requiredV === 0) return html`<p>${load} ${t('supply.runtimeTotal', { total: formatHours(r.runtime.total) })}</p>`;
  const pct = Math.round(r.cleanShare * 100);
  const text = pct > 0
    ? t('supply.runtime', { clean: formatHours(r.runtime.clean), total: formatHours(r.runtime.total) })
    : t('supply.runtimeNever', { total: formatHours(r.runtime.total) });
  return html`
    <div class="supply-bar" aria-hidden="true"><span style="width:${pct}%"></span></div>
    <p>${load} ${text}</p>`;
}

/** What has to be done on the real board. */
function renderStepsHtml({ input }: SupplyReport): Html | null {
  if (!input) return null;
  const { plug, stages } = input;
  const steps: string[] = [];
  if (plug) {
    const size = { outer: formatNumber(plug.outerMm, 1), inner: formatNumber(plug.innerMm, 1) };
    steps.push(t(plug.plus === 'center' ? 'supply.plugCenter' : 'supply.plugOuter', size));
  }
  for (const s of stages) if (s.kind === 'selector') steps.push(t('tip.supplySwitch', { ref: s.ref, pos: s.position }));
  return steps.length ? html`<ul class="supply-steps">${steps.map((s) => html`<li>${s}</li>`)}</ul>` : null;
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

function renderDetailsHtml(board: BoardProfile, r: SupplyReport, monitorLine: string, showExpert: boolean): Html {
  const heat = showExpert && r.heat && r.heat.watts >= 0.05
    ? html`<p>${t('supply.heat', { ref: r.heat.ref, watts: formatNumber(r.heat.watts, 1), rise: Math.round(r.heat.riseK) })}</p>`
    : '';
  const limit = r.input ? t('supply.limit', { input: inputLabel(board, r.input), needed: formatVolts(r.requiredV), rail: railLabel(board, r.input) }) : '';
  return html`
    ${renderStationsHtml(r)}
    ${limit ? html`<p>${limit}</p>` : ''}
    ${renderRuntimeHtml(r)}
    ${r.switchedBy ? html`<p>${t('supply.switchedBy', { parts: r.switchedBy.join(', ') })}</p>` : ''}
    ${renderModuleLoadsHtml(r)}
    ${monitorLine ? html`<p data-supply-monitor>${monitorLine}</p>` : ''}
    ${heat}
    ${renderStepsHtml(r)}`;
}

/** All that is wrong besides the sentence at the top. Without a fault of the wires, the findings stand there together once there are two. */
function renderFindingsHtml(board: BoardProfile, status: SupplyStatus): Html | '' {
  const { report } = status;
  const [fault, ...moreFaults] = wiringFaultTexts(status);
  const findings = report ? report.findings.filter((f) => f.severity !== 'hint').map((f) => supplyFindingText(board, status, report, f)) : [];
  const texts = fault || findings.length > 1 ? [...moreFaults, ...findings] : [];
  return texts.length > 0 ? html`<ul class="supply-findings">${texts.map((text) => html`<li>${text}</li>`)}</ul>` : '';
}

const INSERT_TEXT = { diode: 'supply.insertDiode', switch: 'supply.insertSwitch', fuse: 'supply.insertFuse' } as const;

function renderInsertButton(partId: string, kinds: ReadonlyArray<LeadPartKind>): Html {
  const label = t(kinds.length > 1 ? 'supply.insertSwitchFuse' : INSERT_TEXT[kinds[0]]);
  return html`<button type="button" class="btn btn-xs btn-primary" data-supply-insert="${kinds.join(' ')}" data-supply-part="${partId}">${label}</button>`;
}

/** The other way to the board, for a source without wires: over a connector on the Shield. */
function renderShieldWayHtml(board: BoardProfile, doc: CircuitDocument, status: SupplyStatus): Html | null {
  const { partId, source, report } = status;
  if (report && !report.input) return renderModuleShieldWayHtml(board, doc, status);
  const buttons = listShieldConnectors(doc, board, partId).map((c) =>
    html`<button type="button" class="btn btn-xs" data-supply-shield="${c}" data-supply-part="${partId}">${connectorName(c)}</button>`);
  return buttons.length ? html`<p>${t(source.kind === 'battery' ? 'supply.viaShield' : 'supply.viaShieldAdapter')}</p><div class="supply-actions">${buttons}</div>` : null;
}

/** The card of a source, `null` for every other part. `showExpert` adds heat, for Professional. */
export function renderSupplyCardHtml(design: Design, doc: CircuitDocument, status: SupplyStatus | undefined, showExpert: boolean): Html | null {
  if (!status) return null;
  const board = boardOf(design);
  const { light, text } = summarize(board, status);
  const summary = html`<span class="supply-light" aria-hidden="true"></span><span>${text}</span>`;
  const frame = (content: Html): Html => html`<section class="supply-card${light === 'off' ? '' : ` is-${light}`}" aria-label="${t('supply.cardTitle')}">${content}</section>`;
  // Shorted all the time: no run time comes true, and nothing is worth adding to the lead
  if (status.short?.isClosed) return frame(html`<div>${summary}</div>`);
  const hint = status.report?.findings.find((f) => f.severity === 'hint');
  const hintHtml = status.report && hint ? html`<p data-supply-hint>${supplyFindingText(board, status, status.report, hint)}</p>` : '';
  const monitor = getMonitorState(design, doc, status);
  // Too much current for the source: a servo with a battery of its own takes the load off it.
  const heavy = status.report?.input && !status.report.loadLimitRef && status.report.findings.some((f) => f.id === 'SUP-05') ? heaviestOnBoard(design.active) : null;
  const buttons = [
    canConnectToJack(doc, board, status.partId)
      ? html`<button type="button" class="btn btn-xs btn-primary" data-supply-jack="${status.partId}">${t('supply.toJack')}</button>`
      : '',
    status.report?.findings.some((f) => f.id === 'SUP-07')
      ? html`<button type="button" class="btn btn-xs btn-primary" data-supply-ground="${status.partId}">${t('supply.joinGround')}</button>`
      : '',
    heavy ? html`<button type="button" class="btn btn-xs btn-primary" data-supply-own="${heavy.instanceId}">${t('supply.ownFor', { name: getDisplayLabel(getCompDef(heavy.compId)) })}</button>` : '',
    status.report?.findings.some((f) => f.id === 'SUP-04') ? renderInsertButton(status.partId, ['diode']) : '',
    status.report && hint ? renderInsertButton(status.partId, status.report.missingInLead) : '',
    ...monitor.buttons.map(({ action, label }) =>
      html`<button type="button" class="btn btn-xs${action === 'fit' ? ' btn-primary' : ''}" data-supply-monitor-action="${action}" data-supply-part="${status.partId}">${t(label)}</button>`)
  ].filter(Boolean);
  const unknownBehind = status.report ? unknownBehindText(status) : null;
  const body = status.report
    ? html`<details class="supply-details" ${isOpen ? 'open' : ''}><summary>${summary}</summary>${renderDetailsHtml(board, status.report, monitor.text, showExpert)}${renderFindingsHtml(board, status)}</details>`
    : html`<div>${summary}</div>${renderFindingsHtml(board, status)}`;
  return frame(html`${body}${unknownBehind && html`<p>${unknownBehind}</p>`}${renderShortCircuitNote(status.report)}${hintHtml}${buttons.length > 0 && html`<div class="supply-actions">${buttons}</div>`}${renderShieldWayHtml(board, doc, status)}`);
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
