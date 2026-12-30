// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Interactive Hardware-Tab Auto-Schematic & Virtual DC Multimeter Stage Overlay
import { CATALOG } from '../../catalog';
import {
  measureCircuit,
  PIN_STATES,
  syncHardwareAndCircuitToShield,
  type MeterControl,
  type MeterReport,
  type PinControl,
  type PinState
} from '../../core/circuit';
import { renderAutoSchematicSvg } from '../../core/shield';
import { html, type Html } from '../../core/html';
import { state } from '../../store/state';
import { t } from '../../i18n/index';
import { isLightTheme } from '../../store/ui-session';
import type { BoardProfile, CircuitDocument } from '../../types';
import { keepFocus } from '../layout/dialog';
import { setHtml } from '../markup';

/** What is set at the multimeter. It belongs to the view, not to the project. */
export interface SchematicMeterState {
  readonly pinStates: Record<string, PinState>;
  readonly pressedSwitches: Set<string>;
}

export const createMeterState = (): SchematicMeterState => ({ pinStates: {}, pressedSwitches: new Set() });

function renderPinControlHtml({ pinId, state }: PinControl): Html {
  return html`<span class="shield-meter-ctrl" role="group" aria-label="${pinId}" title="${t('shield.meterPinHint', { pin: pinId })}">
    <strong>${pinId}</strong>
    <span class="shield-opt-seg">${PIN_STATES.map((s) => html`<button type="button" class="btn btn-xs ${s === state ? 'btn-primary' : ''}" aria-pressed="${String(s === state)}" data-hw-meter-pin="${pinId}" data-pin-state="${s}">${s}</button>`)}</span>
  </span>`;
}

function renderControlHtml(c: MeterControl): Html {
  if (c.kind === 'pin') return renderPinControlHtml(c);
  return html`<button type="button" class="btn btn-xs ${c.isPressed ? 'btn-primary' : ''}" aria-pressed="${String(c.isPressed)}" data-hw-meter-sw="${c.partId}">${c.label}: ${c.isPressed ? 'PRESSED' : 'OPEN'}</button>`;
}

function renderMeterBarHtml({ undecided, nets, controls }: MeterReport): Html {
  const controlsHtml = controls.length === 0
    ? html`<span class="shield-muted">${t('shield.meterEmptyHint')}</span>`
    : controls.map(renderControlHtml);

  const readouts = [...nets.values()]
    .filter((n) => n.netId !== 'NET_GND' && (n.adcCount !== undefined || Math.abs(n.voltageV) > 0.01))
    .slice(0, 8)
    .map(({ label, voltageV, adcCount }) => html`<span class="shield-meter-pill">${label}: <strong>${voltageV.toFixed(2)} V</strong>${adcCount !== undefined ? ` (ADC ${adcCount})` : ''}</span>`);
  const readoutsHtml = undecided
    ? html`<div class="shield-check-warn" role="status">⚠ ${t('shield.meterUndecided', { part: undecided })}</div>`
    : html`<div class="shield-meter-pills">${readouts}</div>`;

  return html`
    <div class="shield-meter-bar">
      <div class="shield-meter-head">
        <strong>⚡ ${t('shield.meterTitle')}</strong>
        ${readoutsHtml}
      </div>
      <div class="shield-meter-ctrls">${controlsHtml}</div>
    </div>`;
}

export function renderHardwareSchematicOverlay(
  host: HTMLElement,
  board: BoardProfile,
  doc: CircuitDocument | null,
  selectedPartId: string | null,
  meterState: SchematicMeterState,
  onRerender: () => void
): void {
  if (!doc || doc.parts.length === 0) {
    setHtml(host, html`
      <div class="hw-schem-empty">
        <div class="hw-schem-empty-ico">⏚</div>
        <p>${t('circuit.schematicEmpty')}</p>
      </div>`);
    return;
  }

  // The schematic is drawn from a Shield nobody keeps: the circuit with its sources, and the modules
  const synced = syncHardwareAndCircuitToShield({
    board,
    catalog: CATALOG,
    activeModules: state.active,
    circuit: doc,
    existingShield: state.shield,
    includeOffBoard: true
  });

  const meter = measureCircuit(board, doc, meterState);

  const svg = renderAutoSchematicSvg(synced.doc, board, {
    lightTheme: isLightTheme(),
    meter,
    selectedPartId
  });

  setHtml(host, html`
    <div class="shield-schem-wrap">
      ${renderMeterBarHtml(meter)}
      <div class="shield-schem-canvas">${svg}</div>
    </div>`);

  host.querySelectorAll<HTMLElement>('[data-hw-meter-pin]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const { hwMeterPin: pinId, pinState } = btn.dataset;
      const next = PIN_STATES.find((s) => s === pinState);
      if (pinId && next) {
        meterState.pinStates[pinId] = next;
        keepFocus(onRerender);
      }
    });
  });

  host.querySelectorAll<HTMLElement>('[data-hw-meter-sw]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sid = btn.dataset.hwMeterSw;
      if (sid) {
        if (meterState.pressedSwitches.has(sid)) meterState.pressedSwitches.delete(sid);
        else meterState.pressedSwitches.add(sid);
        keepFocus(onRerender);
      }
    });
  });
}
