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
import { html, type Html } from '../../../core/html';
import type { WorkspaceContext } from '../../types';
import { formatKeepOutLabel } from './canvas-renderer';
import { readNumberField } from './number-field';
import type { ShieldSessionStore } from './session-store';

/** Renders the Outline Mode, Fit/Compact & Keep-Out Zone checkboxes body inside the top Options-Bar dropdown. */
export function renderOutlineInspectorHtml(
  store: ShieldSessionStore,
  t: WorkspaceContext['t']
): Html | null {
  const doc = store.doc;
  const board = store.board;
  if (!doc || !board) return null;

  const mode = doc.outline.mode ?? 'parametric';
  const eff = resolveEffectiveOutline(doc);
  const autoOn = doc.outline.autoCutoutKeepOuts !== false;
  const zones = listOverlappingCutoutZones(doc, board);

  const edgeStatusHtml =
    eff.issues.length > 0
      ? html`<div class="shield-check-warn">⚠ ${eff.issues[0].message}</div>`
      : eff.userCutoutPolygons.length > 0
        ? html`<div class="shield-check-ok">✓ ${t('shield.outlineUserCutouts', { count: eff.userCutoutPolygons.length })}</div>`
        : '';

  const radiusMm = (clampCornerRadiusUm(doc.outline.cornerRadiusUm) / 1000).toFixed(1);
  const radiusHtml = html`
    <label class="shield-opt-group" title="${t('shield.outlineCornerRadiusTip')}">
      <span>${t('shield.outlineCornerRadius')}</span>
      <input type="number" class="shield-opt-num shield-opt-num-xs" min="0" max="${MAX_CORNER_RADIUS_UM / 1000}" step="0.5" value="${radiusMm}" data-outline-radius aria-label="${t('shield.outlineCornerRadius')}"/>
      <span>mm</span>
    </label>`;

  const modeSwitcherHtml = html`
    <div class="shield-outline-mode-bar" role="group" aria-label="Outline Mode">
      <button type="button" class="btn btn-xs ${mode === 'parametric' ? 'btn-primary' : ''}" data-outline-mode="parametric">${t('shield.outlineModeParametric')}</button>
      <button type="button" class="btn btn-xs ${mode === 'custom-edge-cuts' ? 'btn-primary' : ''}" data-outline-mode="custom-edge-cuts">${t('shield.outlineModeCustom')}</button>
    </div>`;

  const zonesHtml =
    zones.length === 0
      ? html`<p class="shield-muted">${t('shield.outlineNoZones')}</p>`
      : html`<div class="shield-outline-zones-box">
           <div class="shield-pop-subtitle">${t('shield.outlineCutoutZones')} (${zones.length})</div>
           <div class="shield-outline-zones-list" data-scroll="zones">
             ${zones
               .map(
                 (z) => html`
                   <label class="shield-chk" title="${z.reason}">
                     <input type="checkbox" data-outline-zone="${z.id}" ${z.cutoutActive ? 'checked' : ''}/>
                     <span>${formatKeepOutLabel(z.id)}</span>
                   </label>`
               )}
           </div>
         </div>`;

  return html`
    <div class="shield-outline-dd-body" data-outline-inspector>
      ${modeSwitcherHtml}
      ${edgeStatusHtml}
      ${
        mode === 'custom-edge-cuts'
          ? html`<p class="shield-muted">${t('shield.outlineCustomHint')}</p>`
          : html`<p class="shield-muted">${t('shield.outlineDragHint')}</p>
             <div class="shield-prop-actions">
               <button type="button" class="btn btn-xs" data-outline-fit>⬚ ${t('shield.outlineFitBoard')}</button>
               <button type="button" class="btn btn-xs" data-outline-compact>⤢ ${t('shield.outlineCompact')}</button>
             </div>
             ${radiusHtml}
             <div class="shield-pop-divider"></div>
             <label class="shield-chk">
               <input type="checkbox" data-outline-auto-cutout ${autoOn ? 'checked' : ''}/>
               <span>${t('shield.outlineAutoCutout')}</span>
             </label>
             ${zonesHtml}`
      }
    </div>`;
}

/** Renders inline W × H mm inputs and the clickable Outline & Keep-Outs Checkbox Dropdown for the top Options Bar. */
export function renderShieldOutlineBarControlsHtml(
  store: ShieldSessionStore,
  t: WorkspaceContext['t']
): Html | null {
  const doc = store.doc;
  const board = store.board;
  if (!doc || !board) return null;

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
      ? html`<label class="shield-opt-group" title="${t('shield.outlineWidth')}">
           <span>B</span>
           <input type="number" class="shield-opt-num" min="15" max="220" step="1" value="${wMm}" data-outline-w aria-label="${t('shield.outlineWidth')}"/>
         </label>
         <span class="shield-opt-hint" aria-hidden="true">×</span>
         <label class="shield-opt-group" title="${t('shield.outlineHeight')}">
           <span>H</span>
           <input type="number" class="shield-opt-num" min="15" max="220" step="1" value="${hMm}" data-outline-h aria-label="${t('shield.outlineHeight')}"/>
           <span>mm</span>
         </label>`
      : html`<span class="shield-opt-pill">${t('shield.outlineModeCustom')}</span>`;

  const badgeHtml =
    eff.issues.length > 0
      ? html`<span class="shield-status-pill-badge">⚠</span>`
      : activeCutouts > 0
        ? html`<span class="shield-badge">${activeCutouts}</span>`
        : '';

  const dropdownHtml = isOpen
    ? html`<div class="shield-popover shield-outline-dropdown" data-scroll="outline" role="dialog" aria-label="${t('shield.outlineTitle')}" data-shield-outline-dropdown>
         <div class="shield-pop-head">
           <strong>⬚ ${t('shield.outlineTitle')}</strong>
           <button type="button" class="btn btn-xs" data-close-outline-menu aria-label="Close">✕</button>
         </div>
         ${renderOutlineInspectorHtml(store, t)}
       </div>`
    : '';

  return html`
    ${sizeControlsHtml}
    <div class="shield-outline-dd-wrap">
      <button type="button" class="btn btn-xs shield-outline-dd-btn ${isOpen ? 'active' : ''}" data-toggle-outline-menu aria-expanded="${String(isOpen)}" title="${t('shield.outlineMenuTip')}">
        ⬚ ${t('shield.outlineMenuBtn')}${badgeHtml} ▾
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
    const radiusMm = readNumberField(ev);
    if (radiusMm === null) return;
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
   * A size that ends up at the stored outline is no step: the field shows the stored value again (#144).
   */
  const bindSize = (sel: string, min: 'minX' | 'minY', max: 'maxX' | 'maxY'): void => {
    slot.querySelector<HTMLInputElement>(sel)?.addEventListener('change', (ev) => {
      const field = ev.currentTarget as HTMLInputElement;
      const { doc, board } = store;
      const mm = readNumberField(ev);
      if (mm === null || !doc || !board) return;
      const cur = getEditableBaseRectUm(doc.outline);
      const mid = Math.round((cur[min] + cur[max]) / 2);
      const half = Math.round(mmToUm(Math.max(15, mm)) / 2);
      const rect = { ...cur, [min]: mid - half, [max]: mid + half };
      const next = clampShieldRectUm(rect, doc, board);
      const stored = doc.outline.baseRectUm; // the fixed outline of a preset has none: the first input rebuilds it
      const same = stored && (['minX', 'minY', 'maxX', 'maxY'] as const).every((edge) => next[edge] === stored[edge]);
      if (same) {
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
