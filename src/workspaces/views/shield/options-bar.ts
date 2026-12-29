// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Contextual Top Options Bar (Tool- & Phase-Adaptive Parameters for All 9 v1a+v1b Tools)
import type { DerivedWorkspace, FabProfileId } from '../../../types';
import {
  computeRulerMetrics,
  countGroupSelectionItems,
  findGndBoardPour,
  formatShieldCoordValue,
  formatShieldLength,
  umToUnit,
  unitToUm,
  type KneeMode
} from '../../../core/shield';
import { html, type Html } from '../../../core/html';
import type { WorkspaceContext } from '../../types';
import type { ShieldExportAction } from './export-panel';
import { readNumberField, readPositiveField } from './number-field';
import { bindShieldDrawOptionsEvents, renderShieldDrawOptionsHtml } from './options-bar-draw';
import { bindShieldOutlineBarEvents, renderShieldOutlineBarControlsHtml } from './outline-inspector';
import type { ShieldRipupMode, ShieldSessionStore } from './session-store';
import type { ShieldSkillCapabilities } from './skill-capabilities';
import { getShieldToolDef } from './tool-registry';

export interface ShieldOptionsBarHandlers {
  onChanged: () => void;
  onHeaderRefresh: () => void;
  onFitCanvas: () => void;
  onExport: (action: ShieldExportAction) => void;
}

const ROUTE_WIDTH_PRESETS_MM: ReadonlyArray<number> = [0.25, 0.4, 0.6, 0.8, 1.2];
const ROUTE_WIDTH_PRESETS_MIL: ReadonlyArray<number> = [10, 16, 24, 32, 48];

const KNEE_LABELS: Readonly<Record<Exclude<KneeMode, 'free'>, string>> = {
  'hv-first': '45° H/V', 'diag-first': '45° Diag', 'ortho-hv': '90° H/V', 'ortho-vh': '90° V/H'
};

export function kneeModeLabel(mode: KneeMode, t: WorkspaceContext['t']): string {
  return mode === 'free' ? t('shield.kneeFree') : KNEE_LABELS[mode];
}

function fmtInput(val: number, decimals: number): string {
  return Number(val.toFixed(decimals)).toString();
}

export function renderShieldOptionsBarHtml(
  store: ShieldSessionStore,
  derived: DerivedWorkspace,
  caps: ShieldSkillCapabilities,
  t: WorkspaceContext['t']
): Html | null {
  const doc = store.doc;
  const mech = derived.board.mechanical;
  if (!doc || !mech) return null;

  const toolDef = getShieldToolDef(store.toolMode);
  const { unit } = store;
  const presets = mech.shieldPresets || [];
  const presetOpts = presets
    .map((p) => html`<option value="${p.id}" ${doc.outline.presetId === p.id ? 'selected' : ''}>${p.label}</option>`);

  const layerLabel = store.activeLayer === 'F.Cu' ? t('shield.layerTopShort') : t('shield.layerBotShort');
  const hasBotPour = findGndBoardPour(doc, 'B.Cu') !== null;
  const hasUnpoured = doc.zones.some((z) => z.poured === false);
  const selectedPart = store.getSelectedPart();

  let controlsHtml: Html;
  const drawOptsHtml = renderShieldDrawOptionsHtml(store, caps, t);

  if (drawOptsHtml !== null) {
    controlsHtml = drawOptsHtml;
  } else if (store.toolMode === 'route') {
    const widthPresets = unit === 'mil' ? ROUTE_WIDTH_PRESETS_MIL : ROUTE_WIDTH_PRESETS_MM;
    const widthOpts = [
      html`<option value="auto" ${store.routeWidthUm === null ? 'selected' : ''}>Auto (${formatShieldLength(doc.rules.defaultTraceWidthUm, unit)})</option>`,
      ...widthPresets.map((w) => {
        const um = unitToUm(w, unit);
        const sel = store.routeWidthUm !== null && Math.abs(store.routeWidthUm - um) <= 5;
        return html`<option value="${um}" ${sel ? 'selected' : ''}>${w} ${unit}</option>`;
      })
    ];
    const customWVal = store.routeWidthUm !== null ? umToUnit(store.routeWidthUm, unit) : umToUnit(doc.rules.defaultTraceWidthUm, unit);
    const kneeOpts: readonly KneeMode[] = ['hv-first', 'diag-first', 'ortho-hv', 'ortho-vh', 'free'];
    controlsHtml = html`
      <button type="button" class="btn btn-xs shield-layer-btn ${store.activeLayer === 'F.Cu' ? 'is-layer-top' : 'is-layer-bot'}" data-toggle-layer title="${t('shield.toggleLayer')}">${layerLabel}</button>
      <label class="shield-opt-group">
        <span>${t('shield.optWidthShort')}</span>
        <select class="shield-select shield-opt-select" data-opt-route-width aria-label="Trace Width">${widthOpts}</select>
      </label>
      ${
        caps.allowCustomGridSize
          ? html`<input type="number" class="shield-opt-num" min="${unit === 'mil' ? '4' : '0.1'}" max="${unit === 'mil' ? '200' : '5'}" step="${unit === 'mil' ? '1' : '0.05'}" value="${fmtInput(customWVal, unit === 'mil' ? 1 : 2)}" data-opt-route-width-num title="${t('shield.optTraceWidth')}" aria-label="Custom Trace Width (${unit})"/>`
          : ''
      }
      <select class="shield-select shield-opt-select" data-opt-knee-select aria-label="Knee Mode">
        ${kneeOpts.map((k) => html`<option value="${k}" ${store.kneeMode === k ? 'selected' : ''}>${kneeModeLabel(k, t)}</option>`)}
      </select>
      <span class="shield-tb-sep"></span>
      <button type="button" class="btn btn-xs" data-act="astar" title="${t('shield.astarHint')}">✨ ${t('shield.astarBtn')}</button>
      <button type="button" class="btn btn-xs ${hasBotPour ? 'active' : ''}" data-act="gnd-pour" title="${t('shield.gndPourTitle')}">GND Pour</button>
      ${hasUnpoured ? html`<button type="button" class="btn btn-xs btn-primary" data-opt-repour>${t('shield.repourBtn')}</button>` : ''}`;
  } else if (store.toolMode === 'ripup') {
    const modes: Array<{ id: ShieldRipupMode; label: string }> = [
      { id: 'segment', label: t('shield.ripupModeSegment') },
      { id: 'path', label: t('shield.ripupModePath') },
      { id: 'net', label: t('shield.ripupModeNet') },
      { id: 'pour', label: t('shield.ripupModePour') }
    ];
    const hasCopper = doc.traces.length > 0 || doc.vias.length > 0;
    controlsHtml = html`
      <div class="shield-opt-seg">
        ${modes
          .map(
            (m) =>
              html`<button type="button" class="btn btn-xs ${store.ripupMode === m.id ? 'btn-primary' : ''}" data-opt-ripup-mode="${m.id}">${m.label}</button>`
          )}
      </div>
      <span class="shield-tb-sep"></span>
      ${hasUnpoured ? html`<button type="button" class="btn btn-xs btn-primary" data-opt-repour>${t('shield.repourBtn')}</button>` : ''}
      <button type="button" class="btn btn-xs btn-danger" data-opt-ripup-all ${hasCopper ? '' : 'disabled'}>${t('shield.ripupAllBtn')}</button>
      <span class="shield-opt-hint">${t('shield.optRipupHint')}</span>`;
  } else if (store.toolMode === 'via') {
    const drillUm = store.viaDrillUm ?? (doc.rules.defaultViaDrillUm ?? doc.rules.minViaDrillUm);
    const diamUm = store.viaDiameterUm ?? (doc.rules.defaultViaDiameterUm ?? doc.rules.minViaDiameterUm);
    const netOpts = [
      html`<option value="" ${!store.viaNetId ? 'selected' : ''}>Auto</option>`,
      ...doc.nets.map((n) => html`<option value="${n.id}" ${store.viaNetId === n.id ? 'selected' : ''}>${n.label}</option>`)
    ];
    controlsHtml = html`
      <button type="button" class="btn btn-xs shield-layer-btn ${store.activeLayer === 'F.Cu' ? 'is-layer-top' : 'is-layer-bot'}" data-toggle-layer title="${t('shield.toggleLayer')}">${layerLabel}</button>
      <label class="shield-opt-group"><span>Net</span><select class="shield-select shield-opt-select" data-opt-via-net aria-label="Via Net">${netOpts}</select></label>
      <label class="shield-opt-group"><span>${t('shield.optDrillShort')} (${unit})</span><input type="number" class="shield-opt-num" min="${unit === 'mil' ? '6' : '0.15'}" max="${unit === 'mil' ? '120' : '3'}" step="${unit === 'mil' ? '1' : '0.05'}" value="${fmtInput(umToUnit(drillUm, unit), unit === 'mil' ? 1 : 2)}" data-opt-via-drill aria-label="Via Drill"/></label>
      <label class="shield-opt-group"><span>Ø (${unit})</span><input type="number" class="shield-opt-num" min="${unit === 'mil' ? '12' : '0.3'}" max="${unit === 'mil' ? '180' : '4.5'}" step="${unit === 'mil' ? '1' : '0.05'}" value="${fmtInput(umToUnit(diamUm, unit), unit === 'mil' ? 1 : 2)}" data-opt-via-diam aria-label="Via Diameter"/></label>
      <button type="button" class="btn btn-xs" data-opt-via-reset>${t('shield.viaRuleMin')}</button>`;
  } else if (store.toolMode === 'group') {
    const cnt = countGroupSelectionItems(store.groupSelection);
    const hasCopper = store.groupSelection.traceIds.length + store.groupSelection.viaIds.length > 0;
    const hasParts = store.groupSelection.partIds.length > 0;
    controlsHtml = html`
      <span class="shield-opt-pill"><strong>${cnt}</strong> ${t('shield.groupSelectedCount')}</span>
      <button type="button" class="btn btn-xs" data-opt-grp="rotate" ${hasParts ? '' : 'disabled'}>↻ 90°</button>
      <button type="button" class="btn btn-xs" data-opt-grp="flip" ${hasParts || store.groupSelection.traceIds.length > 0 ? '' : 'disabled'}>⇅ Flip</button>
      <button type="button" class="btn btn-xs" data-opt-grp="ripup" ${hasCopper ? '' : 'disabled'}>${t('shield.toolRipup')}</button>
      <button type="button" class="btn btn-xs btn-danger" data-opt-grp="delete" ${cnt > 0 ? '' : 'disabled'}>✕</button>
      <button type="button" class="btn btn-xs" data-opt-grp="clear" ${cnt > 0 ? '' : 'disabled'}>${t('shield.groupClear')}</button>
      <span class="shield-opt-hint">${t('shield.optGroupHint')}</span>`;
  } else if (store.toolMode === 'rotate') {
    controlsHtml = html`
      <div class="shield-opt-seg">
        <button type="button" class="btn btn-xs ${store.rotateStepDeg === 90 ? 'btn-primary' : ''}" data-opt-rot-step="90">90°</button>
        ${caps.allowCustomGridSize ? html`<button type="button" class="btn btn-xs ${store.rotateStepDeg === 45 ? 'btn-primary' : ''}" data-opt-rot-step="45">45°</button>` : ''}
      </div>
      <button type="button" class="btn btn-xs" data-part-act="flip" ${selectedPart && !selectedPart.locked ? '' : 'disabled'}>⇅ Top/Bot (F)</button>
      <span class="shield-opt-hint">${t('shield.optRotateHint')}</span>`;
  } else if (store.toolMode === 'name' || store.toolMode === 'value') {
    const isName = store.toolMode === 'name';
    if (!selectedPart) {
      controlsHtml = html`<span class="shield-opt-hint">${t(isName ? 'shield.optNamePickHint' : 'shield.optValuePickHint')}</span>`;
    } else if (selectedPart.locked) {
      controlsHtml = html`
        <span class="shield-opt-pill"><strong>${selectedPart.refDes}</strong></span>
        <span class="shield-opt-hint">🔒 ${t('shield.optLockedProtected')}</span>`;
    } else {
      const curVal = isName ? selectedPart.refDes : selectedPart.valueLabel;
      const syncTag = selectedPart.sourceCircuitPartId
        ? html`<span class="shield-opt-pill" title="${t('shield.optCircuitSyncTip')}">↔ Circuit</span>`
        : '';
      controlsHtml = html`
        <span class="shield-opt-pill"><strong>${selectedPart.refDes}</strong></span>
        <input type="text" class="shield-opt-text" value="${curVal}" maxlength="32" data-opt-meta-input="${isName ? 'refDes' : 'valueLabel'}" aria-label="${isName ? 'RefDes' : 'Value'}"/>
        <button type="button" class="btn btn-xs btn-primary" data-opt-meta-apply>${t('shield.optApply')}</button>
        ${syncTag}`;
    }
  } else if (store.toolMode === 'ruler') {
    const m = store.lastRuler
      ? computeRulerMetrics(store.lastRuler.x1Um, store.lastRuler.y1Um, store.lastRuler.x2Um, store.lastRuler.y2Um)
      : null;
    const readout = m
      ? html`<span class="shield-opt-pill">d <strong>${formatShieldLength(m.distUm, unit)}</strong> · ΔX ${formatShieldCoordValue(m.dxUm, unit)} · ΔY ${formatShieldCoordValue(m.dyUm, unit)} ${unit} · ${m.angleDeg}°</span>`
      : html`<span class="shield-opt-hint">${t('shield.optRulerHint')}</span>`;
    controlsHtml = html`
      <div class="shield-opt-seg">
        <button type="button" class="btn btn-xs ${store.rulerMode === 'measure' ? 'btn-primary' : ''}" data-opt-ruler-mode="measure">${t('shield.rulerMeasure')}</button>
        <button type="button" class="btn btn-xs ${store.rulerMode === 'mark' ? 'btn-primary' : ''}" data-opt-ruler-mode="mark">${t('shield.rulerSetMark')}</button>
      </div>
      ${readout}
      ${store.markOriginUm ? html`<button type="button" class="btn btn-xs" data-opt-clear-mark>${t('shield.rulerClearMark')}</button>` : ''}`;
  } else if (store.phase === 'place') {
    const selQuick = selectedPart
      ? html`<span class="shield-tb-sep"></span>
         <span class="shield-opt-pill"><strong>${selectedPart.refDes}</strong></span>
         <label class="shield-opt-group"><span>X</span><input type="number" class="shield-opt-num" step="${unit === 'mil' ? '5' : '0.1'}" value="${fmtInput(umToUnit(selectedPart.xUm, unit), unit === 'mil' ? 1 : 2)}" data-opt-part-x ${selectedPart.locked ? 'disabled' : ''} aria-label="Part X (${unit})"/></label>
         <label class="shield-opt-group"><span>Y</span><input type="number" class="shield-opt-num" step="${unit === 'mil' ? '5' : '0.1'}" value="${fmtInput(umToUnit(selectedPart.yUm, unit), unit === 'mil' ? 1 : 2)}" data-opt-part-y ${selectedPart.locked ? 'disabled' : ''} aria-label="Part Y (${unit})"/></label>
         ${
           !selectedPart.locked
             ? html`<button type="button" class="btn btn-xs" data-part-act="rotate" title="Rotate (R)">↻ ${store.rotateStepDeg}°</button>
                <button type="button" class="btn btn-xs" data-part-act="flip" title="Flip Top/Bot (F)">⇅ ${selectedPart.side === 'top' ? 'Top' : 'Bot'}</button>`
             : ''
         }`
      : '';
    controlsHtml = html`
      ${presets.length ? html`<label class="shield-opt-group"><span>${t('shield.optBoardPreset')}</span><select class="shield-select" data-shield-preset aria-label="Shield Preset">${presetOpts}</select></label>` : ''}
      ${renderShieldOutlineBarControlsHtml(store, t)}
      <span class="shield-tb-sep"></span>
      <button type="button" class="btn btn-xs" data-shield-side title="${t('shield.toggleSide')}">${t('shield.optSide')}: ${store.activeSide === 'top' ? 'Top' : 'Bot'}</button>
      ${selQuick}`;
  } else if (store.phase === 'route') {
    controlsHtml = html`
      <button type="button" class="btn btn-xs btn-primary" data-tool-mode="route" title="${t('shield.routeHint')}">${t('shield.toolRoute')} (W)</button>
      <button type="button" class="btn btn-xs shield-layer-btn ${store.activeLayer === 'F.Cu' ? 'is-layer-top' : 'is-layer-bot'}" data-toggle-layer title="${t('shield.toggleLayer')}">${layerLabel}</button>
      <span class="shield-tb-sep"></span>
      <button type="button" class="btn btn-xs" data-act="astar" title="${t('shield.astarHint')}">✨ ${t('shield.astarBtn')}</button>
      <button type="button" class="btn btn-xs ${hasBotPour ? 'active' : ''}" data-act="gnd-pour" title="${t('shield.gndPourTitle')}">GND Pour</button>
      ${hasUnpoured ? html`<button type="button" class="btn btn-xs btn-primary" data-opt-repour>${t('shield.repourBtn')}</button>` : ''}`;
  } else if (store.phase === 'check') {
    const errCount = store.preflight?.errorCount ?? 0;
    const warnCount = store.preflight?.warningCount ?? 0;
    const badgeCls = errCount > 0 ? 'is-err' : (warnCount > 0 ? 'is-warn' : 'is-ok');
    const summaryText = errCount > 0 || warnCount > 0 ? `${errCount}E / ${warnCount}W` : t('shield.checkReadyShort');
    controlsHtml = html`
      <span class="shield-step-badge ${badgeCls}">${summaryText}</span>
      ${
        caps.allowIpcOverlay && store.viewMode === '2d'
          ? html`<button type="button" class="btn btn-xs ${store.showIpcOverlay ? 'active' : ''}" data-toggle="ipc" title="${t('shield.ipcHint')}">IPC-2221</button>`
          : ''
      }
      <span class="shield-opt-hint">${t('shield.optCheckHint')}</span>`;
  } else {
    controlsHtml = html`
      ${
        caps.allowCncFabProfile
          ? html`<label class="shield-opt-group"><span>${t('shield.optFabRules')}</span><select class="shield-select" data-shield-rules aria-label="Manufacturing Profile">
               <option value="fab-standard-2layer" ${doc.rules.profileId === 'fab-standard-2layer' ? 'selected' : ''}>${t('shield.fabStandard')}</option>
               <option value="lab-cnc-mill" ${doc.rules.profileId === 'lab-cnc-mill' ? 'selected' : ''}>${t('shield.fabCnc')}</option>
             </select></label>`
          : html`<span class="shield-tb-meta">${t('shield.fabStandard')}</span>`
      }
      <span class="shield-tb-sep"></span>
      <button type="button" class="btn btn-xs btn-primary" data-shield-export="zip">⬇ ${t('shield.exportZip')}</button>
      <button type="button" class="btn btn-xs" data-shield-export="paper-print">🖨 ${t('shield.exportPaper')}</button>`;
  }

  return html`
    <div class="shield-options-bar" role="toolbar" aria-label="${t('shield.optionsBarLabel')}">
      <span class="shield-active-tool-chip">
        ${toolDef.iconSvg}
        <span>${t(toolDef.labelKey)}</span>
        <kbd>${toolDef.shortcut}</kbd>
      </span>
      <span class="shield-tb-sep"></span>
      <div class="shield-options-controls">${controlsHtml}</div>
    </div>`;
}

export function bindShieldOptionsBarEvents(
  slot: HTMLElement,
  store: ShieldSessionStore,
  handlers: ShieldOptionsBarHandlers,
  t?: WorkspaceContext['t']
): void {
  const { unit } = store;

  slot.querySelector<HTMLSelectElement>('[data-shield-preset]')?.addEventListener('change', (ev) => {
    store.changePreset((ev.target as HTMLSelectElement).value);
    handlers.onFitCanvas();
    handlers.onChanged();
  });
  slot.querySelector<HTMLSelectElement>('[data-shield-rules]')?.addEventListener('change', (ev) => {
    store.changeFabProfile((ev.target as HTMLSelectElement).value as FabProfileId);
    handlers.onChanged();
  });
  slot.querySelector<HTMLElement>('[data-shield-side]')?.addEventListener('click', () => {
    store.activeSide = store.activeSide === 'top' ? 'bottom' : 'top';
    handlers.onHeaderRefresh();
  });
  slot.querySelector<HTMLElement>('[data-toggle-layer]')?.addEventListener('click', () => {
    store.dropViaAndFlipLayer();
    handlers.onChanged();
  });
  slot.querySelector<HTMLSelectElement>('[data-opt-route-width]')?.addEventListener('change', (ev) => {
    const val = (ev.currentTarget as HTMLSelectElement).value;
    store.setRouteWidthUm(val === 'auto' ? null : Number(val));
    handlers.onHeaderRefresh();
  });
  slot.querySelector<HTMLInputElement>('[data-opt-route-width-num]')?.addEventListener('change', (ev) => {
    const v = readPositiveField(ev);
    if (v !== null) {
      store.setRouteWidthUm(unitToUm(v, unit));
      handlers.onHeaderRefresh();
    }
  });
  slot.querySelector<HTMLSelectElement>('[data-opt-knee-select]')?.addEventListener('change', (ev) => {
    store.setKneeMode((ev.currentTarget as HTMLSelectElement).value as KneeMode);
    handlers.onHeaderRefresh();
  });
  slot.querySelectorAll<HTMLElement>('[data-opt-ripup-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.ripupMode = (btn.dataset.optRipupMode as ShieldRipupMode) || 'segment';
      handlers.onHeaderRefresh();
    });
  });
  slot.querySelector<HTMLElement>('[data-opt-ripup-all]')?.addEventListener('click', () => {
    const promptMsg = t ? t('shield.ripupAllConfirm') : 'Ripup all traces and vias?';
    if (typeof window === 'undefined' || window.confirm(promptMsg)) {
      if (store.ripupAll()) handlers.onChanged();
    }
  });
  slot.querySelector<HTMLElement>('[data-opt-repour]')?.addEventListener('click', () => {
    if (store.repourAllZones()) handlers.onChanged();
  });
  slot.querySelector<HTMLSelectElement>('[data-opt-via-net]')?.addEventListener('change', (ev) => {
    store.viaNetId = (ev.currentTarget as HTMLSelectElement).value || null;
  });
  slot.querySelector<HTMLInputElement>('[data-opt-via-drill]')?.addEventListener('change', (ev) => {
    const v = readPositiveField(ev);
    if (v !== null) {
      store.viaDrillUm = unitToUm(v, unit);
      handlers.onHeaderRefresh();
    }
  });
  slot.querySelector<HTMLInputElement>('[data-opt-via-diam]')?.addEventListener('change', (ev) => {
    const v = readPositiveField(ev);
    if (v !== null) {
      store.viaDiameterUm = unitToUm(v, unit);
      handlers.onHeaderRefresh();
    }
  });
  slot.querySelector<HTMLElement>('[data-opt-via-reset]')?.addEventListener('click', () => {
    store.viaDrillUm = null;
    store.viaDiameterUm = null;
    store.viaNetId = null;
    handlers.onHeaderRefresh();
  });
  slot.querySelectorAll<HTMLElement>('[data-opt-grp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const a = btn.dataset.optGrp;
      if (a === 'rotate') store.rotateGroup(store.rotateStepDeg);
      else if (a === 'flip') store.flipGroup();
      else if (a === 'ripup') store.ripupGroupCopper();
      else if (a === 'delete') store.deleteGroup();
      else if (a === 'clear') store.clearGroupSelection();
      handlers.onChanged();
    });
  });
  slot.querySelectorAll<HTMLElement>('[data-opt-rot-step]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.rotateStepDeg = Number(btn.dataset.optRotStep) === 45 ? 45 : 90;
      handlers.onHeaderRefresh();
    });
  });
  const commitMeta = (): void => {
    const inp = slot.querySelector<HTMLInputElement>('[data-opt-meta-input]');
    const part = store.getSelectedPart();
    if (!inp || !part) return;
    const field = inp.dataset.optMetaInput === 'refDes' ? 'refDes' : 'valueLabel';
    if (store.updatePartMeta(part.id, { [field]: inp.value })) {
      handlers.onChanged();
    } else {
      inp.value = inp.defaultValue; // no name, or nothing new (#146)
    }
  };
  slot.querySelector<HTMLElement>('[data-opt-meta-apply]')?.addEventListener('click', commitMeta);
  slot.querySelector<HTMLInputElement>('[data-opt-meta-input]')?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      commitMeta();
    }
  });
  /** Reads only the field that was changed: the other one shows a rounded value, so that coordinate stays as stored (#143). */
  const bindPartCoord = (axis: 'x' | 'y'): void => {
    slot.querySelector<HTMLInputElement>(`[data-opt-part-${axis}]`)?.addEventListener('change', (ev) => {
      const v = readNumberField(ev);
      const part = store.getSelectedPart();
      if (v === null || !part || part.locked) return;
      const um = unitToUm(v, unit);
      if (store.setPartCoords(part.id, axis === 'x' ? um : part.xUm, axis === 'y' ? um : part.yUm)) handlers.onChanged();
    });
  };
  bindPartCoord('x');
  bindPartCoord('y');
  slot.querySelectorAll<HTMLElement>('[data-opt-ruler-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.rulerMode = btn.dataset.optRulerMode === 'mark' ? 'mark' : 'measure';
      handlers.onHeaderRefresh();
    });
  });
  slot.querySelector<HTMLElement>('[data-opt-clear-mark]')?.addEventListener('click', () => {
    store.markOriginUm = null;
    handlers.onHeaderRefresh();
  });
  slot.querySelector<HTMLElement>('[data-toggle="ipc"]')?.addEventListener('click', () => {
    store.showIpcOverlay = !store.showIpcOverlay;
    handlers.onHeaderRefresh();
  });
  slot.querySelectorAll<HTMLElement>('[data-tool-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.setToolMode((btn.dataset.toolMode as typeof store.toolMode) || 'select');
      store.viewMode = '2d';
      handlers.onHeaderRefresh();
    });
  });
  slot.querySelectorAll<HTMLElement>('[data-part-act]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const act = btn.dataset.partAct;
      if (act === 'rotate') store.rotateSelected(store.rotateStepDeg);
      else if (act === 'flip') store.flipSelectedSide();
      handlers.onChanged();
    });
  });
  slot.querySelectorAll<HTMLElement>('[data-act]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const a = btn.dataset.act;
      if (a === 'astar') {
        store.viewMode = '2d';
        store.canvasStyle = 'cad';
        store.runAStarAssist();
      } else if (a === 'gnd-pour') {
        store.toggleGndPour('B.Cu');
      }
      handlers.onChanged();
    });
  });
  bindShieldOutlineBarEvents(slot, store, handlers.onChanged, handlers.onHeaderRefresh);
  bindShieldDrawOptionsEvents(slot, store, handlers, t);
  slot.querySelectorAll<HTMLElement>('[data-shield-export]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const act = btn.dataset.shieldExport as ShieldExportAction | undefined;
      if (act) handlers.onExport(act);
    });
  });
}
