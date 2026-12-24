// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Top Options-Bar Board Outline Controls (W x H mm) & Keep-Out Cutouts Checkbox Dropdown Popover
import {
  MAX_CORNER_RADIUS_UM,
  clampCornerRadiusUm,
  clampShieldRectUm,
  getEditableBaseRectUm,
  listOverlappingCutoutZones,
  mmToUm,
  resolveEffectiveOutline
} from '../../../core/shield';
import { escapeHtml } from '../../../core/state';
import type { WorkspaceContext } from '../../types';
import { formatKeepOutLabel } from './canvas-renderer';
import type { ShieldSessionStore } from './session-store';

/** Renders the Outline Mode, Fit/Compact & Keep-Out Zone checkboxes body inside the top Options-Bar dropdown. */
export function renderOutlineInspectorHtml(
  store: ShieldSessionStore,
  t: WorkspaceContext['t']
): string {
  const doc = store.doc;
  const board = store.board;
  if (!doc || !board) return '';

  const mode = doc.outline.mode ?? 'parametric';
  const eff = resolveEffectiveOutline(doc);
  const autoOn = doc.outline.autoCutoutKeepOuts !== false;
  const zones = listOverlappingCutoutZones(doc, board);

  const edgeStatusHtml =
    eff.issues.length > 0
      ? `<div class="shield-check-warn">⚠ ${escapeHtml(eff.issues[0].message)}</div>`
      : eff.userCutoutPolygons.length > 0
        ? `<div class="shield-check-ok">✓ ${escapeHtml(t('shield.outlineUserCutouts', { count: eff.userCutoutPolygons.length }))}</div>`
        : '';

  const radiusMm = (clampCornerRadiusUm(doc.outline.cornerRadiusUm) / 1000).toFixed(1);
  const radiusHtml = `
    <label class="shield-opt-group" title="${escapeHtml(t('shield.outlineCornerRadiusTip'))}">
      <span>${escapeHtml(t('shield.outlineCornerRadius'))}</span>
      <input type="number" class="shield-opt-num shield-opt-num-xs" min="0" max="${MAX_CORNER_RADIUS_UM / 1000}" step="0.5" value="${radiusMm}" data-outline-radius aria-label="${escapeHtml(t('shield.outlineCornerRadius'))}"/>
      <span>mm</span>
    </label>`;

  const modeSwitcherHtml = `
    <div class="shield-outline-mode-bar" role="group" aria-label="Outline Mode">
      <button type="button" class="btn btn-xs ${mode === 'parametric' ? 'btn-primary' : ''}" data-outline-mode="parametric">${escapeHtml(t('shield.outlineModeParametric'))}</button>
      <button type="button" class="btn btn-xs ${mode === 'custom-edge-cuts' ? 'btn-primary' : ''}" data-outline-mode="custom-edge-cuts">${escapeHtml(t('shield.outlineModeCustom'))}</button>
    </div>`;

  const zonesHtml =
    zones.length === 0
      ? `<p class="shield-muted">${escapeHtml(t('shield.outlineNoZones'))}</p>`
      : `<div class="shield-outline-zones-box">
           <div class="shield-pop-subtitle">${escapeHtml(t('shield.outlineCutoutZones'))} (${zones.length})</div>
           <div class="shield-outline-zones-list">
             ${zones
               .map(
                 (z) => `
                   <label class="shield-chk" title="${escapeHtml(z.reason)}">
                     <input type="checkbox" data-outline-zone="${escapeHtml(z.id)}" ${z.cutoutActive ? 'checked' : ''}/>
                     <span>${escapeHtml(formatKeepOutLabel(z.id))}</span>
                   </label>`
               )
               .join('')}
           </div>
         </div>`;

  return `
    <div class="shield-outline-dd-body" data-outline-inspector>
      ${modeSwitcherHtml}
      ${edgeStatusHtml}
      ${
        mode === 'custom-edge-cuts'
          ? `<p class="shield-muted">${escapeHtml(t('shield.outlineCustomHint'))}</p>`
          : `<p class="shield-muted">${escapeHtml(t('shield.outlineDragHint'))}</p>
             <div class="shield-prop-actions">
               <button type="button" class="btn btn-xs" data-outline-fit>⬚ ${escapeHtml(t('shield.outlineFitBoard'))}</button>
               <button type="button" class="btn btn-xs" data-outline-compact>⤢ ${escapeHtml(t('shield.outlineCompact'))}</button>
             </div>
             ${radiusHtml}
             <div class="shield-pop-divider"></div>
             <label class="shield-chk">
               <input type="checkbox" data-outline-auto-cutout ${autoOn ? 'checked' : ''}/>
               <span>${escapeHtml(t('shield.outlineAutoCutout'))}</span>
             </label>
             ${zonesHtml}`
      }
    </div>`;
}

/** Renders inline W × H mm inputs and the clickable Outline & Keep-Outs Checkbox Dropdown for the top Options Bar. */
export function renderShieldOutlineBarControlsHtml(
  store: ShieldSessionStore,
  t: WorkspaceContext['t']
): string {
  const doc = store.doc;
  const board = store.board;
  if (!doc || !board) return '';

  const mode = doc.outline.mode ?? 'parametric';
  const eff = resolveEffectiveOutline(doc);
  const rect = getEditableBaseRectUm(eff.outline);
  const wMm = ((rect.maxX - rect.minX) / 1000).toFixed(1);
  const hMm = ((rect.maxY - rect.minY) / 1000).toFixed(1);
  const zones = listOverlappingCutoutZones(doc, board);
  const activeCutouts = zones.filter((z) => z.cutoutActive).length + eff.userCutoutPolygons.length;
  const isOpen = store.openPopover === 'outline';

  const sizeControlsHtml =
    mode === 'parametric'
      ? `<label class="shield-opt-group" title="${escapeHtml(t('shield.outlineWidth'))}">
           <span>B</span>
           <input type="number" class="shield-opt-num" min="15" max="220" step="1" value="${wMm}" data-outline-w aria-label="${escapeHtml(t('shield.outlineWidth'))}"/>
         </label>
         <span class="shield-opt-hint" aria-hidden="true">×</span>
         <label class="shield-opt-group" title="${escapeHtml(t('shield.outlineHeight'))}">
           <span>H</span>
           <input type="number" class="shield-opt-num" min="15" max="220" step="1" value="${hMm}" data-outline-h aria-label="${escapeHtml(t('shield.outlineHeight'))}"/>
           <span>mm</span>
         </label>`
      : `<span class="shield-opt-pill">${escapeHtml(t('shield.outlineModeCustom'))}</span>`;

  const badgeHtml =
    eff.issues.length > 0
      ? `<span class="shield-status-pill-badge">⚠</span>`
      : activeCutouts > 0
        ? `<span class="shield-badge">${activeCutouts}</span>`
        : '';

  const dropdownHtml = isOpen
    ? `<div class="shield-popover shield-outline-dropdown" role="dialog" aria-label="${escapeHtml(t('shield.outlineTitle'))}" data-shield-outline-dropdown>
         <div class="shield-pop-head">
           <strong>⬚ ${escapeHtml(t('shield.outlineTitle'))}</strong>
           <button type="button" class="btn btn-xs" data-close-outline-menu aria-label="Close">✕</button>
         </div>
         ${renderOutlineInspectorHtml(store, t)}
       </div>`
    : '';

  return `
    ${sizeControlsHtml}
    <div class="shield-outline-dd-wrap">
      <button type="button" class="btn btn-xs shield-outline-dd-btn ${isOpen ? 'active' : ''}" data-toggle-outline-menu aria-expanded="${isOpen}" title="${escapeHtml(t('shield.outlineMenuTip'))}">
        ⬚ ${escapeHtml(t('shield.outlineMenuBtn'))}${badgeHtml} ▾
      </button>
      ${dropdownHtml}
    </div>`;
}

export function bindOutlineInspectorEvents(
  host: HTMLElement,
  store: ShieldSessionStore,
  onChanged: () => void
): void {
  const root = host.querySelector<HTMLElement>('[data-outline-inspector]');
  if (!root || !store.doc) return;

  root.querySelectorAll<HTMLElement>('[data-outline-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextMode = btn.dataset.outlineMode === 'custom-edge-cuts' ? 'custom-edge-cuts' : 'parametric';
      if (store.switchOutlineMode(nextMode)) onChanged();
    });
  });
  root.querySelector<HTMLElement>('[data-outline-fit]')?.addEventListener('click', () => {
    store.fitOutlineToBaseboard();
    onChanged();
  });
  root.querySelector<HTMLElement>('[data-outline-compact]')?.addEventListener('click', () => {
    store.compactOutlineToParts();
    onChanged();
  });
  root.querySelector<HTMLInputElement>('[data-outline-radius]')?.addEventListener('change', (ev) => {
    const raw = (ev.currentTarget as HTMLInputElement).value.trim();
    const radiusMm = Number(raw);
    if (raw === '' || !Number.isFinite(radiusMm)) return;
    store.setOutlineCornerRadius(mmToUm(Math.max(0, radiusMm)));
    onChanged();
  });
  root.querySelector<HTMLInputElement>('[data-outline-auto-cutout]')?.addEventListener('change', (ev) => {
    store.toggleAutoCutout((ev.currentTarget as HTMLInputElement).checked);
    onChanged();
  });
  root.querySelectorAll<HTMLInputElement>('[data-outline-zone]').forEach((chk) => {
    chk.addEventListener('change', () => {
      const zid = chk.dataset.outlineZone;
      if (zid) {
        store.toggleCutoutZone(zid);
        onChanged();
      }
    });
  });
}

export function bindShieldOutlineBarEvents(
  slot: HTMLElement,
  store: ShieldSessionStore,
  onChanged: () => void,
  onHeaderRefresh: () => void
): void {
  /**
   * Each field resizes only its own side, around the centre: the other one shows a rounded value and stays as stored (#143).
   * An empty field, or a size that ends up at the stored outline, is no step: the field shows the stored value again (#144).
   */
  const bindSize = (sel: string, min: 'minX' | 'minY', max: 'maxX' | 'maxY'): void => {
    slot.querySelector<HTMLInputElement>(sel)?.addEventListener('change', (ev) => {
      const field = ev.currentTarget as HTMLInputElement;
      const { doc, board } = store;
      const mm = Number(field.value);
      if (!doc || !board || !Number.isFinite(mm)) return;
      const cur = getEditableBaseRectUm(doc.outline);
      const mid = Math.round((cur[min] + cur[max]) / 2);
      const half = Math.round(mmToUm(Math.max(15, mm)) / 2);
      const rect = { ...cur, [min]: mid - half, [max]: mid + half };
      const next = clampShieldRectUm(rect, doc, board);
      const stored = doc.outline.baseRectUm; // the fixed outline of a preset has none: the first input rebuilds it
      const same = stored && (['minX', 'minY', 'maxX', 'maxY'] as const).every((edge) => next[edge] === stored[edge]);
      if (field.value === '' || same) {
        field.value = field.defaultValue;
        return;
      }
      store.applyOutlineRect(rect);
      onChanged();
    });
  };
  bindSize('[data-outline-w]', 'minX', 'maxX');
  bindSize('[data-outline-h]', 'minY', 'maxY');

  slot.querySelector<HTMLElement>('[data-toggle-outline-menu]')?.addEventListener('click', () => {
    store.togglePopover('outline');
    onHeaderRefresh();
  });
  slot.querySelector<HTMLElement>('[data-close-outline-menu]')?.addEventListener('click', () => {
    store.openPopover = 'none';
    onHeaderRefresh();
  });

  bindOutlineInspectorEvents(slot, store, onChanged);
}
