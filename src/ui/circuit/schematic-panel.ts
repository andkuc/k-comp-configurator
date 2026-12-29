// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Interactive Hardware-Tab Auto-Schematic & Virtual DC Multimeter Stage Overlay
import { CATALOG } from '../../catalog';
import { syncHardwareAndCircuitToShield } from '../../core/circuit';
import {
  renderAutoSchematicSvg,
  solveShieldDcOperatingPoint,
  type DcSimulationReport
} from '../../core/shield';
import { escapeHtml } from '../../core/html';
import { state } from '../../store/state';
import { t } from '../../i18n/index';
import { isLightTheme } from '../../store/ui-session';
import type { BoardProfile, CircuitDocument } from '../../types';

export interface SchematicMeterState {
  pinOutputs: Record<string, boolean | number>;
  externalVoltages: Record<string, number>;
  pressedSwitches: Set<string>;
}

function renderMeterBarHtml(dc: DcSimulationReport): string {
  const controlsHtml =
    dc.controls.length === 0
      ? `<span class="shield-muted">${escapeHtml(t('shield.meterEmptyHint'))}</span>`
      : dc.controls
          .map((c) => {
            if (c.kind === 'voltage') {
              const val = Number(c.value);
              return `<label class="shield-meter-ctrl">
                <span>${escapeHtml(c.label)}: <strong>${val.toFixed(1)} V</strong></span>
                <input type="range" min="${escapeHtml(c.min ?? 0)}" max="${escapeHtml(c.max ?? 16)}" step="${escapeHtml(c.step ?? 0.1)}" value="${escapeHtml(val)}" data-hw-meter-volt="${escapeHtml(c.id)}"/>
              </label>`;
            }
            if (c.kind === 'pin-toggle') {
              const high = Boolean(c.value);
              return `<button type="button" class="btn btn-xs ${high ? 'btn-primary' : ''}" data-hw-meter-pin="${escapeHtml(c.id)}">${escapeHtml(c.label)}: ${high ? 'HIGH' : 'LOW'}</button>`;
            }
            const down = Boolean(c.value);
            return `<button type="button" class="btn btn-xs ${down ? 'btn-primary' : ''}" data-hw-meter-sw="${escapeHtml(c.id)}">${escapeHtml(c.label)}: ${down ? 'PRESSED' : 'OPEN'}</button>`;
          })
          .join('');

  const netReadouts = Array.from(dc.nets.values())
    .filter((n) => n.netId !== 'NET_GND' && (n.adcCount !== undefined || n.voltageV > 0.01))
    .slice(0, 8)
    .map(
      (n) =>
        `<span class="shield-meter-pill">${escapeHtml(n.label)}: <strong>${n.voltageV.toFixed(2)} V</strong>${n.adcCount !== undefined ? ` (ADC ${n.adcCount})` : ''}</span>`
    )
    .join('');

  return `
    <div class="shield-meter-bar">
      <div class="shield-meter-head">
        <strong>⚡ ${escapeHtml(t('shield.meterTitle'))}</strong>
        <div class="shield-meter-pills">${netReadouts || '<span class="shield-muted">0.00 V</span>'}</div>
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
    host.innerHTML = `
      <div class="hw-schem-empty">
        <div class="hw-schem-empty-ico">⏚</div>
        <p>${escapeHtml(t('circuit.schematicEmpty'))}</p>
      </div>`;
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

  const dcReport = solveShieldDcOperatingPoint(synced.doc, board, {
    pinOutputs: meterState.pinOutputs,
    externalVoltages: meterState.externalVoltages,
    pressedSwitches: meterState.pressedSwitches
  });

  const svg = renderAutoSchematicSvg(synced.doc, board, {
    lightTheme: isLightTheme(),
    dcReport,
    selectedPartId
  });

  host.innerHTML = `
    <div class="shield-schem-wrap">
      ${renderMeterBarHtml(dcReport)}
      <div class="shield-schem-canvas">${svg}</div>
    </div>`;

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
      const pid = btn.dataset.hwMeterPin;
      if (pid) {
        meterState.pinOutputs[pid] = !(meterState.pinOutputs[pid] ?? true);
        onRerender();
      }
    });
  });

  host.querySelectorAll<HTMLElement>('[data-hw-meter-sw]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sid = btn.dataset.hwMeterSw;
      if (sid) {
        if (meterState.pressedSwitches.has(sid)) meterState.pressedSwitches.delete(sid);
        else meterState.pressedSwitches.add(sid);
        onRerender();
      }
    });
  });
}
