// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Layer & Overlay Visibility Popover Manager (F.Cu, B.Cu, F.SilkS, B.SilkS, Edge.Cuts + Visual Overlays)
import type { CopperLayerId, ShieldLayerId, ShieldSilkscreenOptions } from '../../../types';
import { resolveSilkscreenOptions, type ShieldLayerPresetId } from '../../../core/shield';
import { escapeHtml } from '../../../core/state';
import type { WorkspaceContext } from '../../types';
import type { ShieldSessionStore } from './session-store';
import type { ShieldSkillCapabilities } from './skill-capabilities';

const LAYER_META: Readonly<Record<ShieldLayerId, { swatch: string; labelKey: string }>> = {
  'F.Cu': { swatch: '#ef4444', labelKey: 'shield.layerFCu' },
  'B.Cu': { swatch: '#3b82f6', labelKey: 'shield.layerBCu' },
  'F.SilkS': { swatch: '#e2e8f0', labelKey: 'shield.layerFSilk' },
  'B.SilkS': { swatch: '#a78bfa', labelKey: 'shield.layerBSilk' },
  'Edge.Cuts': { swatch: '#22c55e', labelKey: 'shield.layerEdge' }
};

/** Returns an intuitive localized display name for any `ShieldLayerId` (instead of raw CAD codes like `F.SilkS`). */
/** Automatic silkscreen label switches (#75): checkbox id → document option key. */
const SILK_OPTIONS: ReadonlyArray<{ readonly id: string; readonly key: keyof ShieldSilkscreenOptions; readonly labelKey: string }> = [
  { id: 'names', key: 'showNames', labelKey: 'shield.silkAutoNames' },
  { id: 'values', key: 'showValues', labelKey: 'shield.silkAutoValues' },
  { id: 'pins', key: 'showPinLabels', labelKey: 'shield.silkAutoPins' }
];

export function formatShieldLayerName(layer: ShieldLayerId, t: WorkspaceContext['t']): string {
  return t(LAYER_META[layer].labelKey);
}

export function renderShieldLayerPopoverHtml(
  store: ShieldSessionStore,
  caps: ShieldSkillCapabilities,
  t: WorkspaceContext['t']
): string {
  if (store.openPopover !== 'layers') return '';

  const layersHtml = caps.availableLayers
    .map((id) => {
      const meta = LAYER_META[id];
      const visible = store.layerVisibility[id];
      const isCopper = id === 'F.Cu' || id === 'B.Cu';
      const isActive = isCopper && store.activeLayer === id;
      return `
        <div class="shield-layer-row">
          <label class="shield-chk" title="${escapeHtml(id)}">
            <input type="checkbox" data-layer-vis="${id}" ${visible ? 'checked' : ''} />
            <span class="shield-layer-swatch" style="background:${meta.swatch}"></span>
            <span class="shield-layer-name">${escapeHtml(t(meta.labelKey))}</span>
          </label>
          ${
            isCopper
              ? `<button type="button" class="btn btn-xs ${isActive ? 'btn-primary' : ''}" data-set-active-layer="${id}">${isActive ? '●' : '○'}</button>`
              : ''
          }
        </div>`;
    })
    .join('');

  const silk = resolveSilkscreenOptions(store.doc);
  const silkHtml = SILK_OPTIONS.map(
    (o) =>
      `<label class="shield-chk"><input type="checkbox" data-silk-opt="${o.id}" ${silk[o.key] ? 'checked' : ''} /> ${escapeHtml(t(o.labelKey))}</label>`
  ).join('');

  return `
    <div class="shield-popover shield-layer-popover" role="dialog" aria-label="${escapeHtml(t('shield.layersDialogTitle'))}" data-shield-layer-popover>
      <div class="shield-pop-head">
        <strong>⧉ ${escapeHtml(t('shield.layersDialogTitle'))} <kbd>Shift+L</kbd></strong>
        <button type="button" class="btn btn-xs" data-close-popover aria-label="Close">✕</button>
      </div>
      <div class="shield-pop-body">
        <div class="shield-pop-chips">
          <button type="button" class="btn btn-xs" data-layer-preset="all">${escapeHtml(t('shield.layerPresetAll'))}</button>
          <button type="button" class="btn btn-xs" data-layer-preset="top">Top</button>
          <button type="button" class="btn btn-xs" data-layer-preset="bottom">Bottom</button>
          <button type="button" class="btn btn-xs" data-layer-preset="silk-mech">${escapeHtml(t('shield.layerPresetSilk'))}</button>
        </div>
        <div class="shield-layer-list">${layersHtml}</div>
        <div class="shield-pop-divider"></div>
        <div class="shield-pop-subtitle">${escapeHtml(t('shield.silkAutoTitle'))}</div>
        <div class="shield-overlay-grid">${silkHtml}</div>
        <div class="shield-pop-divider"></div>
        <div class="shield-pop-subtitle">${escapeHtml(t('shield.overlaysTitle'))}</div>
        <div class="shield-overlay-grid">
          <label class="shield-chk"><input type="checkbox" data-ov-toggle="xray" ${store.showXRay ? 'checked' : ''} /> X-Ray</label>
          <label class="shield-chk"><input type="checkbox" data-ov-toggle="keepouts" ${store.showKeepOuts ? 'checked' : ''} /> Keep-Outs</label>
          <label class="shield-chk"><input type="checkbox" data-ov-toggle="ratsnest" ${store.showRatsnest ? 'checked' : ''} /> Ratsnest</label>
          <label class="shield-chk"><input type="checkbox" data-ov-toggle="courtyards" ${store.showCourtyards ? 'checked' : ''} /> Courtyards</label>
          <label class="shield-chk"><input type="checkbox" data-ov-toggle="pours" ${store.showCopperPours ? 'checked' : ''} /> Copper Pours</label>
          <label class="shield-chk"><input type="checkbox" data-ov-toggle="drc" ${store.showDrcMarkers ? 'checked' : ''} /> DRC</label>
          <label class="shield-chk"><input type="checkbox" data-ov-toggle="dim" ${store.dimInactiveLayers ? 'checked' : ''} /> ${escapeHtml(t('shield.overlayDim'))}</label>
          ${
            caps.allowIpcOverlay
              ? `<label class="shield-chk"><input type="checkbox" data-ov-toggle="ipc" ${store.showIpcOverlay ? 'checked' : ''} /> IPC-2221</label>`
              : ''
          }
        </div>
      </div>
    </div>`;
}

export function bindShieldLayerPopoverEvents(
  slot: HTMLElement,
  store: ShieldSessionStore,
  onChanged: () => void
): void {
  const pop = slot.querySelector<HTMLElement>('[data-shield-layer-popover]');
  if (!pop) return;

  pop.querySelector<HTMLElement>('[data-close-popover]')?.addEventListener('click', () => {
    store.openPopover = 'none';
    onChanged();
  });
  pop.querySelectorAll<HTMLElement>('[data-layer-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = btn.dataset.layerPreset as ShieldLayerPresetId | undefined;
      if (preset) {
        store.applyLayerPreset(preset);
        onChanged();
      }
    });
  });
  pop.querySelectorAll<HTMLInputElement>('[data-layer-vis]').forEach((chk) => {
    chk.addEventListener('change', () => {
      const id = chk.dataset.layerVis as ShieldLayerId | undefined;
      if (id) {
        store.setLayerVisible(id, chk.checked);
        onChanged();
      }
    });
  });
  pop.querySelectorAll<HTMLElement>('[data-set-active-layer]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const layer = btn.dataset.setActiveLayer as CopperLayerId | undefined;
      if (layer) {
        store.activeLayer = layer;
        store.setLayerVisible(layer, true);
        onChanged();
      }
    });
  });
  pop.querySelectorAll<HTMLInputElement>('[data-silk-opt]').forEach((chk) => {
    chk.addEventListener('change', () => {
      const opt = SILK_OPTIONS.find((o) => o.id === chk.dataset.silkOpt);
      if (opt) {
        store.setSilkscreenOption(opt.key, chk.checked);
        onChanged();
      }
    });
  });
  pop.querySelectorAll<HTMLInputElement>('[data-ov-toggle]').forEach((chk) => {
    chk.addEventListener('change', () => {
      const k = chk.dataset.ovToggle;
      if (k === 'xray') store.showXRay = chk.checked;
      else if (k === 'keepouts') store.showKeepOuts = chk.checked;
      else if (k === 'ratsnest') store.showRatsnest = chk.checked;
      else if (k === 'courtyards') store.showCourtyards = chk.checked;
      else if (k === 'pours') store.showCopperPours = chk.checked;
      else if (k === 'drc') store.showDrcMarkers = chk.checked;
      else if (k === 'dim') store.dimInactiveLayers = chk.checked;
      else if (k === 'ipc') store.showIpcOverlay = chk.checked;
      onChanged();
    });
  });
}
