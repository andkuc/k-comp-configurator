// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Contextual Options Bar Controls & Event Bindings for the 6 v2 Drawing Tools (Polygon, Wire, Arc, Circle, Text, SVG/Logo)
import type { ShieldLayerId, ShieldTextAlign } from '../../../types';
import {
  findGndBoardPour,
  umToUnit,
  unitToUm,
  type KneeMode,
  type ShieldSvgPresetId
} from '../../../core/shield';
import { html, type Html } from '../../../core/html';
import type { WorkspaceContext } from '../../types';
import { formatShieldLayerName } from './layer-popover';
import { readNumberField, readPositiveField } from './number-field';
import {
  getAllowedDrawLayersForTool,
  loadCustomSvgIntoDrawConfig,
  normalizeDrawLayerForTool,
  type ShieldArcDrawMode
} from './session-graphics';
import type { ShieldSessionStore } from './session-store';
import type { ShieldSkillCapabilities } from './skill-capabilities';
import { ZONE_CLEARANCE_STEPS } from './zone-inspector';

export interface ShieldDrawOptionsHandlers {
  onChanged: () => void;
  onHeaderRefresh: () => void;
}

function fmtNum(val: number, decimals: number): string {
  return Number(val.toFixed(decimals)).toString();
}

function renderLayerSelectHtml(
  allowed: ReadonlyArray<ShieldLayerId>,
  selected: ShieldLayerId,
  t: WorkspaceContext['t']
): Html {
  const opts = allowed
    .map((l) => html`<option value="${l}" ${l === selected ? 'selected' : ''}>${formatShieldLayerName(l, t)}</option>`);
  return html`<select class="shield-select shield-opt-select" data-draw-layer aria-label="Draw Layer">${opts}</select>`;
}

/**
 * Renders the contextual controls inside the top Options Bar for the 6 v2 tools:
 * `polygon`, `wire`, `arc`, `circle`, `text`, `svg`. Returns `null` for non-draw tools.
 */
export function renderShieldDrawOptionsHtml(
  store: ShieldSessionStore,
  caps: ShieldSkillCapabilities,
  t: WorkspaceContext['t']
): Html | null {
  const doc = store.doc;
  if (!doc) return null;
  const tool = store.toolMode;
  if (tool !== 'polygon' && tool !== 'wire' && tool !== 'arc' && tool !== 'circle' && tool !== 'text' && tool !== 'svg') {
    return null;
  }

  const cfg = store.drawConfig;
  const { unit } = store;
  const dec = unit === 'mil' ? 1 : 2;
  const allowedLayers = getAllowedDrawLayersForTool(tool, caps);
  const effLayer = normalizeDrawLayerForTool(tool, cfg.layer, caps, store.activeLayer);
  cfg.layer = effLayer;
  const layerSelect = renderLayerSelectHtml(allowedLayers, effLayer, t);

  if (tool === 'polygon') {
    const isCopper = effLayer === 'F.Cu' || effLayer === 'B.Cu';
    if (isCopper) {
      const netOpts = doc.nets
        .map((n) => html`<option value="${n.id}" ${cfg.zoneNetId === n.id ? 'selected' : ''}>${n.label}</option>`);
      const hasBotGnd = findGndBoardPour(doc, 'B.Cu') !== null;
      return html`
        <label class="shield-opt-group"><span>${t('shield.drawLayerShort')}</span>${layerSelect}</label>
        <label class="shield-opt-group"><span>Net</span><select class="shield-select shield-opt-select" data-draw-zone-net aria-label="Zone Net">${netOpts}</select></label>
        <label class="shield-opt-group"><span>${t('shield.drawIsolate')} (${unit})</span>
          <input type="number" class="shield-opt-num" ${ZONE_CLEARANCE_STEPS[unit]} value="${fmtNum(umToUnit(cfg.zoneClearanceUm, unit), dec)}" data-draw-zone-clr aria-label="Isolate"/>
        </label>
        <label class="shield-opt-group"><span>${t('shield.drawRankShort')}</span>
          <input type="number" class="shield-opt-num shield-opt-num-xs" min="0" max="9" step="1" value="${cfg.zonePriority}" data-draw-zone-rank aria-label="Priority"/>
        </label>
        <label class="shield-chk"><input type="checkbox" data-draw-zone-thermal ${cfg.zoneThermalRelief ? 'checked' : ''}/> ${t('shield.drawThermalShort')}</label>
        <label class="shield-chk"><input type="checkbox" data-draw-zone-dead ${cfg.zoneRemoveDeadCopper ? 'checked' : ''}/> ${t('shield.drawDeadShort')}</label>
        <span class="shield-tb-sep"></span>
        <button type="button" class="btn btn-xs ${hasBotGnd ? 'active' : 'btn-primary'}" data-act="gnd-pour" title="${t('shield.gndPourTitle')}">1-Click GND</button>`;
    }
    return html`
      <label class="shield-opt-group"><span>${t('shield.drawLayerShort')}</span>${layerSelect}</label>
      <label class="shield-opt-group"><span>${t('shield.optWidthShort')} (${unit})</span>
        <input type="number" class="shield-opt-num" min="${unit === 'mil' ? '4' : '0.1'}" max="${unit === 'mil' ? '120' : '3'}" step="${unit === 'mil' ? '1' : '0.05'}" value="${fmtNum(umToUnit(cfg.strokeWidthUm, unit), dec)}" data-draw-width aria-label="Stroke Width"/>
      </label>
      ${
        effLayer !== 'Edge.Cuts'
          ? html`<div class="shield-opt-seg">
               <button type="button" class="btn btn-xs ${!cfg.filled ? 'btn-primary' : ''}" data-draw-fill="0">${t('shield.drawOutline')}</button>
               <button type="button" class="btn btn-xs ${cfg.filled ? 'btn-primary' : ''}" data-draw-fill="1">${t('shield.drawFilled')}</button>
             </div>`
          : html`<span class="shield-opt-pill">${t('shield.layerEdge')}</span>`
      }
      <span class="shield-opt-hint">${t('shield.drawPolyHint')}</span>`;
  }

  if (tool === 'wire') {
    const kneeOpts: Array<{ id: KneeMode; label: string }> = [
      { id: 'hv-first', label: '45° H/V' },
      { id: 'diag-first', label: '45° Diag' },
      { id: 'ortho-hv', label: '90° H/V' },
      { id: 'ortho-vh', label: '90° V/H' },
      { id: 'free', label: t('shield.kneeFree') }
    ];
    return html`
      <label class="shield-opt-group"><span>${t('shield.drawLayerShort')}</span>${layerSelect}</label>
      <label class="shield-opt-group"><span>${t('shield.optWidthShort')} (${unit})</span>
        <input type="number" class="shield-opt-num" min="${unit === 'mil' ? '4' : '0.1'}" max="${unit === 'mil' ? '120' : '3'}" step="${unit === 'mil' ? '1' : '0.05'}" value="${fmtNum(umToUnit(cfg.strokeWidthUm, unit), dec)}" data-draw-width aria-label="Stroke Width"/>
      </label>
      <select class="shield-select shield-opt-select" data-opt-knee-select aria-label="Knee Mode">
        ${kneeOpts.map((k) => html`<option value="${k.id}" ${store.kneeMode === k.id ? 'selected' : ''}>${k.label}</option>`)}
      </select>
      <span class="shield-opt-hint">${t('shield.drawWireHint')}</span>`;
  }

  if (tool === 'arc') {
    return html`
      <label class="shield-opt-group"><span>${t('shield.drawLayerShort')}</span>${layerSelect}</label>
      <label class="shield-opt-group"><span>${t('shield.optWidthShort')} (${unit})</span>
        <input type="number" class="shield-opt-num" min="${unit === 'mil' ? '4' : '0.1'}" max="${unit === 'mil' ? '120' : '3'}" step="${unit === 'mil' ? '1' : '0.05'}" value="${fmtNum(umToUnit(cfg.strokeWidthUm, unit), dec)}" data-draw-width aria-label="Stroke Width"/>
      </label>
      <div class="shield-opt-seg">
        <button type="button" class="btn btn-xs ${cfg.arcMode === '3-point' ? 'btn-primary' : ''}" data-draw-arc-mode="3-point">${t('shield.drawArc3Pt')}</button>
        <button type="button" class="btn btn-xs ${cfg.arcMode === 'center-angle' ? 'btn-primary' : ''}" data-draw-arc-mode="center-angle">${t('shield.drawArcCenter')}</button>
      </div>
      <span class="shield-opt-hint">${t('shield.drawArcHint')}</span>`;
  }

  if (tool === 'circle') {
    return html`
      <label class="shield-opt-group"><span>${t('shield.drawLayerShort')}</span>${layerSelect}</label>
      <label class="shield-opt-group"><span>${t('shield.optWidthShort')} (${unit})</span>
        <input type="number" class="shield-opt-num" min="${unit === 'mil' ? '4' : '0.1'}" max="${unit === 'mil' ? '120' : '3'}" step="${unit === 'mil' ? '1' : '0.05'}" value="${fmtNum(umToUnit(cfg.strokeWidthUm, unit), dec)}" data-draw-width aria-label="Stroke Width"/>
      </label>
      ${
        effLayer !== 'Edge.Cuts'
          ? html`<div class="shield-opt-seg">
               <button type="button" class="btn btn-xs ${!cfg.filled ? 'btn-primary' : ''}" data-draw-fill="0">${t('shield.drawOutline')}</button>
               <button type="button" class="btn btn-xs ${cfg.filled ? 'btn-primary' : ''}" data-draw-fill="1">${t('shield.drawFilled')}</button>
             </div>`
          : html`<span class="shield-opt-pill">${t('shield.outlineCutoutBadge')}</span>`
      }
      <span class="shield-opt-hint">${t('shield.drawCircleHint')}</span>`;
  }

  if (tool === 'text') {
    const aligns: ReadonlyArray<{ id: ShieldTextAlign; label: string }> = [
      { id: 'left', label: 'L' },
      { id: 'center', label: 'C' },
      { id: 'right', label: 'R' }
    ];
    return html`
      <label class="shield-opt-group"><span>${t('shield.drawLayerShort')}</span>${layerSelect}</label>
      <input type="text" class="shield-opt-text" value="${cfg.textValue}" maxlength="48" placeholder="${t('shield.silkTextPlaceholder')}" data-draw-text-val aria-label="Vector Text"/>
      <label class="shield-opt-group"><span>H (${unit})</span>
        <input type="number" class="shield-opt-num" min="${unit === 'mil' ? '20' : '0.5'}" max="${unit === 'mil' ? '400' : '10'}" step="${unit === 'mil' ? '5' : '0.1'}" value="${fmtNum(umToUnit(cfg.textHeightUm, unit), dec)}" data-draw-text-h aria-label="Text Height"/>
      </label>
      <label class="shield-opt-group"><span>${t('shield.optWidthShort')}</span>
        <input type="number" class="shield-opt-num shield-opt-num-xs" min="${unit === 'mil' ? '4' : '0.1'}" max="${unit === 'mil' ? '40' : '1'}" step="${unit === 'mil' ? '1' : '0.05'}" value="${fmtNum(umToUnit(cfg.textStrokeWidthUm, unit), dec)}" data-draw-text-sw aria-label="Text Stroke"/>
      </label>
      <button type="button" class="btn btn-xs" data-draw-text-rot title="Rotate 90° (R)">↻ ${cfg.textRotationDeg}°</button>
      <div class="shield-opt-seg">
        ${aligns.map((a) => html`<button type="button" class="btn btn-xs ${cfg.textAlign === a.id ? 'btn-primary' : ''}" data-draw-text-align="${a.id}">${a.label}</button>`)}
      </div>`;
  }

  // tool === 'svg'
  const presets: ReadonlyArray<{ id: ShieldSvgPresetId | 'custom'; label: string }> = [
    { id: 'oshw', label: t('shield.svgPresetOshw') },
    { id: 'esd', label: t('shield.svgPresetEsd') },
    { id: 'high-voltage', label: t('shield.svgPresetHv') },
    { id: 'pin1-arrow', label: t('shield.svgPresetPin1') },
    { id: 'qr-project', label: t('shield.svgPresetQr') },
    ...(cfg.customSvgPaths.length > 0 ? [{ id: 'custom' as const, label: cfg.customSvgLabel || t('shield.svgPresetCustom') }] : [])
  ];
  return html`
    <label class="shield-opt-group"><span>${t('shield.drawLayerShort')}</span>${layerSelect}</label>
    <select class="shield-select shield-opt-select" data-draw-svg-preset aria-label="Symbol Preset">
      ${presets.map((p) => html`<option value="${p.id}" ${cfg.svgPresetId === p.id ? 'selected' : ''}>${p.label}</option>`)}
    </select>
    <label class="shield-opt-group"><span>${t('shield.drawSizeShort')} (${unit})</span>
      <input type="number" class="shield-opt-num" min="${unit === 'mil' ? '80' : '2'}" max="${unit === 'mil' ? '2400' : '60'}" step="${unit === 'mil' ? '20' : '1'}" value="${fmtNum(umToUnit(cfg.svgWidthUm, unit), dec)}" data-draw-svg-size aria-label="Symbol Width"/>
    </label>
    <button type="button" class="btn btn-xs" data-draw-svg-rot title="Rotate 90° (R)">↻ ${cfg.svgRotationDeg}°</button>
    <label class="btn btn-xs shield-file-btn" title="${t('shield.drawSvgImportTip')}">
      ⬆ ${t('shield.drawSvgImport')}
      <input type="file" accept=".svg,image/svg+xml" class="hidden" data-draw-svg-file/>
    </label>`;
}

export function bindShieldDrawOptionsEvents(
  slot: HTMLElement,
  store: ShieldSessionStore,
  handlers: ShieldDrawOptionsHandlers,
  t?: WorkspaceContext['t']
): void {
  const { unit } = store;
  const cfg = store.drawConfig;

  slot.querySelector<HTMLSelectElement>('[data-draw-layer]')?.addEventListener('change', (ev) => {
    const layer = (ev.currentTarget as HTMLSelectElement).value as ShieldLayerId;
    cfg.layer = layer;
    store.setLayerVisible(layer, true);
    handlers.onHeaderRefresh();
  });
  slot.querySelector<HTMLInputElement>('[data-draw-width]')?.addEventListener('change', (ev) => {
    const v = readPositiveField(ev);
    if (v !== null) {
      cfg.strokeWidthUm = Math.max(80, unitToUm(v, unit));
      handlers.onHeaderRefresh();
    }
  });
  slot.querySelectorAll<HTMLElement>('[data-draw-fill]').forEach((btn) => {
    btn.addEventListener('click', () => {
      cfg.filled = btn.dataset.drawFill === '1';
      handlers.onHeaderRefresh();
    });
  });
  slot.querySelector<HTMLSelectElement>('[data-draw-zone-net]')?.addEventListener('change', (ev) => {
    cfg.zoneNetId = (ev.currentTarget as HTMLSelectElement).value || 'NET_GND';
  });
  slot.querySelector<HTMLInputElement>('[data-draw-zone-clr]')?.addEventListener('change', (ev) => {
    const v = readPositiveField(ev);
    if (v !== null) {
      cfg.zoneClearanceUm = Math.max(150, unitToUm(v, unit));
      handlers.onHeaderRefresh();
    }
  });
  slot.querySelector<HTMLInputElement>('[data-draw-zone-rank]')?.addEventListener('change', (ev) => {
    const v = readNumberField(ev);
    if (v !== null) {
      cfg.zonePriority = Math.max(0, Math.min(9, Math.round(v)));
      handlers.onHeaderRefresh();
    }
  });
  slot.querySelector<HTMLInputElement>('[data-draw-zone-thermal]')?.addEventListener('change', (ev) => {
    cfg.zoneThermalRelief = (ev.currentTarget as HTMLInputElement).checked;
  });
  slot.querySelector<HTMLInputElement>('[data-draw-zone-dead]')?.addEventListener('change', (ev) => {
    cfg.zoneRemoveDeadCopper = (ev.currentTarget as HTMLInputElement).checked;
  });
  slot.querySelectorAll<HTMLElement>('[data-draw-arc-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      cfg.arcMode = (btn.dataset.drawArcMode as ShieldArcDrawMode) || '3-point';
      handlers.onHeaderRefresh();
    });
  });
  slot.querySelector<HTMLInputElement>('[data-draw-text-val]')?.addEventListener('input', (ev) => {
    cfg.textValue = (ev.currentTarget as HTMLInputElement).value;
  });
  slot.querySelector<HTMLInputElement>('[data-draw-text-h]')?.addEventListener('change', (ev) => {
    const v = readPositiveField(ev);
    if (v !== null) {
      cfg.textHeightUm = Math.max(400, unitToUm(v, unit));
      handlers.onHeaderRefresh();
    }
  });
  slot.querySelector<HTMLInputElement>('[data-draw-text-sw]')?.addEventListener('change', (ev) => {
    const v = readPositiveField(ev);
    if (v !== null) {
      cfg.textStrokeWidthUm = Math.max(100, unitToUm(v, unit));
      handlers.onHeaderRefresh();
    }
  });
  slot.querySelector<HTMLElement>('[data-draw-text-rot]')?.addEventListener('click', () => {
    cfg.textRotationDeg = (cfg.textRotationDeg + 90) % 360;
    handlers.onHeaderRefresh();
  });
  slot.querySelectorAll<HTMLElement>('[data-draw-text-align]').forEach((btn) => {
    btn.addEventListener('click', () => {
      cfg.textAlign = (btn.dataset.drawTextAlign as ShieldTextAlign) || 'center';
      handlers.onHeaderRefresh();
    });
  });
  slot.querySelector<HTMLSelectElement>('[data-draw-svg-preset]')?.addEventListener('change', (ev) => {
    cfg.svgPresetId = ((ev.currentTarget as HTMLSelectElement).value as ShieldSvgPresetId | 'custom') || 'oshw';
    handlers.onHeaderRefresh();
  });
  slot.querySelector<HTMLInputElement>('[data-draw-svg-size]')?.addEventListener('change', (ev) => {
    const v = readPositiveField(ev);
    if (v !== null) {
      cfg.svgWidthUm = Math.max(1500, unitToUm(v, unit));
      handlers.onHeaderRefresh();
    }
  });
  slot.querySelector<HTMLElement>('[data-draw-svg-rot]')?.addEventListener('click', () => {
    cfg.svgRotationDeg = (cfg.svgRotationDeg + 90) % 360;
    handlers.onHeaderRefresh();
  });
  slot.querySelector<HTMLInputElement>('[data-draw-svg-file]')?.addEventListener('change', (ev) => {
    const inp = ev.currentTarget as HTMLInputElement;
    const file = inp.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const raw = typeof reader.result === 'string' ? reader.result : '';
      const res = loadCustomSvgIntoDrawConfig(cfg, raw, file.name.replace(/\.svg$/i, ''));
      store.statusMessage = res.ok
        ? (t ? t('shield.svgLoaded', { name: cfg.customSvgLabel, count: cfg.customSvgPaths.length }) : `Loaded SVG "${cfg.customSvgLabel}" (${cfg.customSvgPaths.length} paths)`)
        : res.warnings[0] || (t ? t('shield.svgInvalid') : 'Invalid SVG');
      handlers.onHeaderRefresh();
    };
    reader.readAsText(file);
  });
}
