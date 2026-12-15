// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Interactive Single-Graph Auto-Schematic Stage & Virtual DC Multimeter Controls Panel
import { renderAutoSchematicSvg } from '../../../core/shield';
import { escapeHtml, isLightTheme } from '../../../core/state';
import type { WorkspaceContext } from '../../types';
import type { ShieldSessionStore } from './session-store';

export function renderMultimeterControlsHtml(store: ShieldSessionStore, t: WorkspaceContext['t']): string {
  const dc = store.dcReport;
  if (!dc) return '';

  const controlsHtml =
    dc.controls.length === 0
      ? `<span class="shield-muted">${escapeHtml(t('shield.meterEmptyHint'))}</span>`
      : dc.controls
          .map((c) => {
            if (c.kind === 'voltage') {
              const val = Number(c.value);
              return `<label class="shield-meter-ctrl">
                <span>${escapeHtml(c.label)}: <strong>${val.toFixed(1)} V</strong></span>
                <input type="range" min="${c.min ?? 0}" max="${c.max ?? 16}" step="${c.step ?? 0.1}" value="${val}" data-meter-volt="${escapeHtml(c.id)}"/>
              </label>`;
            }
            if (c.kind === 'pin-toggle') {
              const high = Boolean(c.value);
              return `<button type="button" class="btn btn-xs ${high ? 'btn-primary' : ''}" data-meter-pin="${escapeHtml(c.id)}">${escapeHtml(c.label)}: ${high ? 'HIGH' : 'LOW'}</button>`;
            }
            const down = Boolean(c.value);
            return `<button type="button" class="btn btn-xs ${down ? 'btn-primary' : ''}" data-meter-sw="${escapeHtml(c.id)}">${escapeHtml(c.label)}: ${down ? 'PRESSED' : 'OPEN'}</button>`;
          })
          .join('');

  const netReadouts = Array.from(dc.nets.values())
    .filter((n) => n.netId !== 'NET_GND' && (n.adcCount !== undefined || n.voltageV > 0.01))
    .slice(0, 6)
    .map(
      (n) => `<span class="shield-meter-pill">${escapeHtml(n.label)}: <strong>${n.voltageV.toFixed(2)} V</strong>${n.adcCount !== undefined ? ` (ADC ${n.adcCount})` : ''}</span>`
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

export function renderSchematicStageHtml(store: ShieldSessionStore, t: WorkspaceContext['t']): string {
  if (!store.doc || !store.board) return '';
  const svg = renderAutoSchematicSvg(store.doc, store.board, {
    lightTheme: isLightTheme(),
    dcReport: store.dcReport,
    selectedPartId: store.selectedPartId
  });
  return `
    <div class="shield-schem-wrap">
      ${renderMultimeterControlsHtml(store, t)}
      <div class="shield-schem-canvas">${svg}</div>
    </div>`;
}

export function bindMultimeterEvents(
  host: HTMLElement,
  store: ShieldSessionStore,
  onUpdate: () => void
): void {
  host.querySelectorAll<HTMLInputElement>('[data-meter-volt]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const nid = inp.dataset.meterVolt;
      if (nid) {
        store.setMultimeterVoltage(nid, Number(inp.value));
        onUpdate();
      }
    });
  });
  host.querySelectorAll<HTMLElement>('[data-meter-pin]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pid = btn.dataset.meterPin;
      if (pid) {
        store.toggleMultimeterPin(pid);
        onUpdate();
      }
    });
  });
  host.querySelectorAll<HTMLElement>('[data-meter-sw]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sid = btn.dataset.meterSw;
      if (sid) {
        store.toggleMultimeterSwitch(sid);
        onUpdate();
      }
    });
  });
}
