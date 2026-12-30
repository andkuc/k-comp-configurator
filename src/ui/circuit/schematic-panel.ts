// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Interactive Hardware-Tab Auto-Schematic & Virtual DC Multimeter Stage Overlay
import { CATALOG } from '../../catalog';
import { syncHardwareAndCircuitToShield } from '../../core/circuit';
import {
  PIN_STATES,
  renderAutoSchematicSvg,
  solveShieldDcOperatingPoint,
  type DcInteractiveControl,
  type DcPinControl,
  type DcSimulationReport,
  type PinState
} from '../../core/shield';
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
  readonly externalVoltages: Record<string, number>;
  readonly pressedSwitches: Set<string>;
}

export const createMeterState = (): SchematicMeterState => ({ pinStates: {}, externalVoltages: {}, pressedSwitches: new Set() });

function renderPinControlHtml({ id, value }: DcPinControl): Html {
  return html`<span class="shield-meter-ctrl" role="group" aria-label="${id}" title="${t('shield.meterPinHint', { pin: id })}">
    <strong>${id}</strong>
    <span class="shield-opt-seg">${PIN_STATES.map((s) => html`<button type="button" class="btn btn-xs ${s === value ? 'btn-primary' : ''}" aria-pressed="${String(s === value)}" data-hw-meter-pin="${id}" data-pin-state="${s}">${s}</button>`)}</span>
  </span>`;
}

function renderControlHtml(c: DcInteractiveControl): Html {
  if (c.kind === 'pin') return renderPinControlHtml(c);
  if (c.kind === 'voltage') {
    return html`<label class="shield-meter-ctrl">
      <span>${c.label}: <strong>${c.value.toFixed(1)} V</strong></span>
      <input type="range" min="${c.min}" max="${c.max}" step="${c.step}" value="${c.value}" data-hw-meter-volt="${c.id}"/>
    </label>`;
  }
  return html`<button type="button" class="btn btn-xs ${c.value ? 'btn-primary' : ''}" aria-pressed="${String(c.value)}" data-hw-meter-sw="${c.id}">${c.label}: ${c.value ? 'PRESSED' : 'OPEN'}</button>`;
}

function renderMeterBarHtml(dc: DcSimulationReport): Html {
  const controlsHtml = dc.controls.length === 0
    ? html`<span class="shield-muted">${t('shield.meterEmptyHint')}</span>`
    : dc.controls.map(renderControlHtml);

  const netReadouts = Array.from(dc.nets.values())
    .filter((n) => n.netId !== 'NET_GND' && (n.adcCount !== undefined || n.voltageV > 0.01))
    .slice(0, 8)
    .map(
      (n) =>
        html`<span class="shield-meter-pill">${n.label}: <strong>${n.voltageV.toFixed(2)} V</strong>${n.adcCount !== undefined ? ` (ADC ${n.adcCount})` : ''}</span>`
    );

  return html`
    <div class="shield-meter-bar">
      <div class="shield-meter-head">
        <strong>⚡ ${t('shield.meterTitle')}</strong>
        <div class="shield-meter-pills">${netReadouts.length > 0 ? netReadouts : html`<span class="shield-muted">0.00 V</span>`}</div>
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

  // Project live CircuitDocument + active modules into a transient ShieldDocument for Auto-Schematic & DC Solver
  const synced = syncHardwareAndCircuitToShield({
    board,
    catalog: CATALOG,
    activeModules: state.active,
    circuit: doc,
    existingShield: state.shield,
    includeOffBoard: true
  });

  const dcReport = solveShieldDcOperatingPoint(synced.doc, board, meterState);

  const svg = renderAutoSchematicSvg(synced.doc, board, {
    lightTheme: isLightTheme(),
    dcReport,
    selectedPartId
  });

  setHtml(host, html`
    <div class="shield-schem-wrap">
      ${renderMeterBarHtml(dcReport)}
      <div class="shield-schem-canvas">${svg}</div>
    </div>`);

  host.querySelectorAll<HTMLInputElement>('[data-hw-meter-volt]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const nid = inp.dataset.hwMeterVolt;
      if (nid) {
        meterState.externalVoltages[nid] = Number(inp.value);
        onRerender();
      }
    });
  });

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
