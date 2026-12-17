// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Board Outline Size & Keep-Out Auto-Cutout Inspector Panel for the Shield PCB Editor
import {
  getEditableBaseRectUm,
  listOverlappingCutoutZones,
  mmToUm,
  resolveEffectiveOutline
} from '../../../core/shield';
import { escapeHtml } from '../../../core/state';
import type { WorkspaceContext } from '../../types';
import { formatKeepOutLabel } from './canvas-renderer';
import type { ShieldSessionStore } from './session-store';

export function renderOutlineInspectorHtml(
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
  const autoOn = doc.outline.autoCutoutKeepOuts !== false;
  const zones = listOverlappingCutoutZones(doc, board);

  const edgeStatusHtml =
    eff.issues.length > 0
      ? `<div class="shield-check-warn" style="margin:4px 0">⚠ ${escapeHtml(eff.issues[0].message)}</div>`
      : eff.userCutoutPolygons.length > 0
        ? `<div class="shield-check-ok" style="margin:4px 0">✓ ${escapeHtml(t('shield.outlineUserCutouts', { count: eff.userCutoutPolygons.length }))}</div>`
        : '';

  const modeSwitcherHtml = `
    <div class="shield-outline-mode-bar" role="group" aria-label="Outline Mode">
      <button type="button" class="btn btn-xs ${mode === 'parametric' ? 'btn-primary' : ''}" data-outline-mode="parametric">${escapeHtml(t('shield.outlineModeParametric'))}</button>
      <button type="button" class="btn btn-xs ${mode === 'custom-edge-cuts' ? 'btn-primary' : ''}" data-outline-mode="custom-edge-cuts">${escapeHtml(t('shield.outlineModeCustom'))}</button>
    </div>`;

  const zonesHtml =
    zones.length === 0
      ? `<p class="shield-muted" style="margin:4px 0 0;font-size:var(--fs-2xs)">${escapeHtml(t('shield.outlineNoZones'))}</p>`
      : `<div style="margin-top:6px">
           <div class="shield-muted" style="font-size:var(--fs-2xs);margin-bottom:3px">${escapeHtml(t('shield.outlineCutoutZones'))} (${zones.length})</div>
           <div style="display:flex;flex-direction:column;gap:3px">
             ${zones
               .map(
                 (z) => `
                   <label style="display:flex;align-items:center;gap:6px;font-size:var(--fs-xs);cursor:pointer" title="${escapeHtml(z.reason)}">
                     <input type="checkbox" data-outline-zone="${escapeHtml(z.id)}" ${z.cutoutActive ? 'checked' : ''}/>
                     <span>${escapeHtml(formatKeepOutLabel(z.id))}</span>
                   </label>`
               )
               .join('')}
           </div>
         </div>`;

  return `
    <div class="shield-section" data-outline-inspector>
      <h4>${escapeHtml(t('shield.outlineTitle'))}</h4>
      ${modeSwitcherHtml}
      ${edgeStatusHtml}
      ${
        mode === 'custom-edge-cuts'
          ? `<p class="shield-muted" style="margin:4px 0 0;font-size:var(--fs-2xs)">${escapeHtml(t('shield.outlineCustomHint'))}</p>`
          : `<p class="shield-muted" style="margin:4px 0 6px;font-size:var(--fs-2xs)">${escapeHtml(t('shield.outlineDragHint'))}</p>
             <div class="shield-prop-actions" style="gap:6px;margin-bottom:6px">
               <label class="shield-field" style="flex:1;margin:0">
                 <span>${escapeHtml(t('shield.outlineWidth'))}</span>
                 <input type="number" class="shield-silk-input" min="15" max="220" step="1" value="${wMm}" data-outline-w/>
               </label>
               <label class="shield-field" style="flex:1;margin:0">
                 <span>${escapeHtml(t('shield.outlineHeight'))}</span>
                 <input type="number" class="shield-silk-input" min="15" max="220" step="1" value="${hMm}" data-outline-h/>
               </label>
             </div>
             <div class="shield-prop-actions" style="margin-bottom:6px">
               <button type="button" class="btn btn-xs" data-outline-fit>⬚ ${escapeHtml(t('shield.outlineFitBoard'))}</button>
               <button type="button" class="btn btn-xs" data-outline-compact>⤢ ${escapeHtml(t('shield.outlineCompact'))}</button>
             </div>
             <label class="shield-field" style="flex-direction:row;align-items:center;gap:6px;cursor:pointer;margin:0">
               <input type="checkbox" data-outline-auto-cutout ${autoOn ? 'checked' : ''}/>
               <span>${escapeHtml(t('shield.outlineAutoCutout'))}</span>
             </label>
             ${zonesHtml}`
      }
    </div>`;
}

export function bindOutlineInspectorEvents(
  host: HTMLElement,
  store: ShieldSessionStore,
  onChanged: () => void
): void {
  const root = host.querySelector<HTMLElement>('[data-outline-inspector]');
  if (!root || !store.doc) return;

  const commitSize = (): void => {
    if (!store.doc) return;
    const wEl = root.querySelector<HTMLInputElement>('[data-outline-w]');
    const hEl = root.querySelector<HTMLInputElement>('[data-outline-h]');
    const wMm = Number(wEl?.value);
    const hMm = Number(hEl?.value);
    if (!Number.isFinite(wMm) || !Number.isFinite(hMm)) return;
    const cur = getEditableBaseRectUm(store.doc.outline);
    const cx = Math.round((cur.minX + cur.maxX) / 2);
    const cy = Math.round((cur.minY + cur.maxY) / 2);
    const hw = Math.round(mmToUm(Math.max(15, wMm)) / 2);
    const hh = Math.round(mmToUm(Math.max(15, hMm)) / 2);
    store.applyOutlineRect({ minX: cx - hw, minY: cy - hh, maxX: cx + hw, maxY: cy + hh });
    onChanged();
  };

  root.querySelectorAll<HTMLElement>('[data-outline-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextMode = btn.dataset.outlineMode === 'custom-edge-cuts' ? 'custom-edge-cuts' : 'parametric';
      if (store.switchOutlineMode(nextMode)) onChanged();
    });
  });

  root.querySelector<HTMLInputElement>('[data-outline-w]')?.addEventListener('change', commitSize);
  root.querySelector<HTMLInputElement>('[data-outline-h]')?.addEventListener('change', commitSize);

  root.querySelector<HTMLElement>('[data-outline-fit]')?.addEventListener('click', () => {
    store.fitOutlineToBaseboard();
    onChanged();
  });
  root.querySelector<HTMLElement>('[data-outline-compact]')?.addEventListener('click', () => {
    store.compactOutlineToParts();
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
