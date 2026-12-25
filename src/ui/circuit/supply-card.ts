// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Supply card in the inspector: traffic light and one sentence, opened with voltages, run time, findings and what to set
import { canConnectToJack } from '../../core/circuit';
import { formatHours, formatNumber, formatVolts, inputLabel, railLabel, sourceLabel, supplyFindingText } from '../../core/hardware';
import { escapeHtml } from '../../core/html';
import { t } from '../../i18n/index';
import type { BoardProfile, CircuitDocument, SupplyReport, SupplyStation, SupplyStatus } from '../../types';

export interface SupplyCardCallbacks {
  readonly onInsertDiode: (partId: string) => void;
  readonly onConnectToJack: (partId: string) => void;
}

type Light = 'ok' | 'warn' | 'bad' | 'off';

/** Kept while the panel is drawn again after every change. */
let isOpen = false;

const STATE_TEXT = { open: 'supply.open', 'no-gnd': 'supply.noGnd', reversed: 'supply.reversed' } as const;

function summarize(board: BoardProfile, status: SupplyStatus): { readonly light: Light; readonly text: string } {
  const r = status.report;
  if (!r || status.state !== 'connected') {
    const state = status.state === 'connected' ? 'open' : status.state;
    return { light: state === 'open' ? 'off' : 'bad', text: t(STATE_TEXT[state]) };
  }
  const first = r.findings.find((f) => f.severity === 'error') ?? r.findings[0];
  if (first) return { light: first.severity === 'error' ? 'bad' : 'warn', text: supplyFindingText(board, status, r, first) };
  const rail = railLabel(board, r.input);
  return { light: 'ok', text: r.runtime ? t('supply.ok', { rail, hours: formatHours(r.runtime.clean) }) : t('supply.okAdapter', { rail }) };
}

function stationName(st: SupplyStation, r: SupplyReport): string {
  if (st.kind === 'source') return `${st.ref} · ${sourceLabel(r.source)}`;
  return `${st.ref} · ${t(st.kind === 'diode' ? 'supply.diode' : 'supply.regulator')}`;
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
function renderStepsHtml(r: SupplyReport): string {
  const { plug, stages } = r.input;
  const steps: string[] = [];
  if (plug) {
    const size = { outer: formatNumber(plug.outerMm, 1), inner: formatNumber(plug.innerMm, 1) };
    steps.push(t(plug.plus === 'center' ? 'supply.plugCenter' : 'supply.plugOuter', size));
  }
  for (const s of stages) if (s.kind === 'selector') steps.push(t('tip.supplySwitch', { ref: s.ref, pos: s.position }));
  return steps.length ? `<ul class="supply-steps">${steps.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ul>` : '';
}

function renderDetailsHtml(board: BoardProfile, status: SupplyStatus, r: SupplyReport, showExpert: boolean): string {
  const findings = r.findings
    .map((f) => `<li>${escapeHtml(supplyFindingText(board, status, r, f))}</li>`)
    .join('');
  const heat = showExpert && r.heat && r.heat.watts >= 0.05
    ? `<p>${escapeHtml(t('supply.heat', { ref: r.heat.ref, watts: formatNumber(r.heat.watts, 1), rise: Math.round(r.heat.riseK) }))}</p>`
    : '';
  const limit = t('supply.limit', { input: inputLabel(board, r.input), needed: formatVolts(r.requiredV), rail: railLabel(board, r.input) });
  return `
    ${renderStationsHtml(r)}
    <p>${escapeHtml(limit)}</p>
    ${renderRuntimeHtml(r)}
    ${heat}
    ${renderStepsHtml(r)}
    ${r.findings.length > 1 ? `<ul class="supply-findings">${findings}</ul>` : ''}`;
}

/** The card of a source, or an empty string for every other part. `showExpert` adds heat, for Professional. */
export function renderSupplyCardHtml(
  board: BoardProfile,
  doc: CircuitDocument,
  status: SupplyStatus | undefined,
  showExpert: boolean
): string {
  if (!status) return '';
  const { light, text } = summarize(board, status);
  const summary = `<span class="supply-light is-${light}" aria-hidden="true"></span><span>${escapeHtml(text)}</span>`;
  const buttons = [
    canConnectToJack(doc, board, status.partId)
      ? `<button type="button" class="btn btn-xs btn-primary" data-supply-jack="${escapeHtml(status.partId)}">${escapeHtml(t('supply.toJack'))}</button>`
      : '',
    status.report?.findings.some((f) => f.id === 'SUP-04')
      ? `<button type="button" class="btn btn-xs btn-primary" data-supply-diode="${escapeHtml(status.partId)}">${escapeHtml(t('supply.insertDiode'))}</button>`
      : ''
  ].join('');
  const body = status.report
    ? `<details class="supply-details" ${isOpen ? 'open' : ''}><summary>${summary}</summary>${renderDetailsHtml(board, status, status.report, showExpert)}</details>`
    : `<div class="supply-line">${summary}</div>`;
  return `<section class="supply-card is-${light}" aria-label="${escapeHtml(t('supply.cardTitle'))}">${body}${buttons ? `<div class="supply-actions">${buttons}</div>` : ''}</section>`;
}

export function bindSupplyCardEvents(host: HTMLElement, cb: SupplyCardCallbacks): void {
  const details = host.querySelector<HTMLDetailsElement>('.supply-details');
  details?.addEventListener('toggle', () => { isOpen = details.open; });
  host.querySelector<HTMLElement>('[data-supply-diode]')?.addEventListener('click', (ev) => {
    const id = (ev.currentTarget as HTMLElement).dataset.supplyDiode;
    if (id) cb.onInsertDiode(id);
  });
  host.querySelector<HTMLElement>('[data-supply-jack]')?.addEventListener('click', (ev) => {
    const id = (ev.currentTarget as HTMLElement).dataset.supplyJack;
    if (id) cb.onConnectToJack(id);
  });
}
