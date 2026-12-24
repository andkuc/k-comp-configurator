// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Dedicated Grid Settings Popover Dialog (Size, Alt-Grid, mm/mil Unit, Dots/Lines/Off Style & Multiple)
import {
  DEFAULT_SHIELD_GRID_CONFIG,
  GRID_ALT_PRESETS_MIL,
  GRID_ALT_PRESETS_MM,
  GRID_MULTIPLE_CHOICES,
  umToUnit,
  unitToUm,
  type ShieldGridStyle,
  type ShieldUnit
} from '../../../core/shield';
import { escapeHtml } from '../../../core/state';
import type { WorkspaceContext } from '../../types';
import type { ShieldSessionStore } from './session-store';
import type { ShieldSkillCapabilities } from './skill-capabilities';

/** Sizes are whole µm: 46 mil is stored as 1168 µm = 45.98 mil. With one digit it reads 46 again, else the arrow keys never get past it. */
function formatInputVal(val: number, unit: ShieldUnit): string {
  return Number(val.toFixed(unit === 'mil' ? 1 : 3)).toString();
}

/** The browser counts the steps from `min`: with 0.025 the arrow keys went from 0.5 to 0.525 mm. 0.025 mm can still be typed. */
const STEPS: Readonly<Record<ShieldUnit, string>> = {
  mm: 'min="0.05" max="25.4" step="0.05"',
  mil: 'min="1" max="1000" step="1"'
};

export function renderShieldGridDialogHtml(
  store: ShieldSessionStore,
  caps: ShieldSkillCapabilities,
  t: WorkspaceContext['t']
): string {
  if (store.openPopover !== 'grid') return '';

  const cfg = store.gridConfig;
  const unit: ShieldUnit = caps.allowMilUnit ? cfg.unit : 'mm';
  const mainPresets = unit === 'mil' ? caps.gridPresetsMil : caps.gridPresetsMm;
  const altPresets = unit === 'mil' ? GRID_ALT_PRESETS_MIL : GRID_ALT_PRESETS_MM;

  const mainVal = umToUnit(cfg.sizeUm, unit);
  const altVal = umToUnit(cfg.altSizeUm, unit);

  const presetChipsHtml = mainPresets
    .map((val) => {
      const um = unitToUm(val, unit);
      const isAct = Math.abs(cfg.sizeUm - um) <= 2;
      return `<button type="button" class="btn btn-xs ${isAct ? 'btn-primary' : ''}" data-grid-size-um="${um}">${val}</button>`;
    })
    .join('');

  const altSectionHtml = caps.allowAltGrid
    ? `<div class="shield-pop-field">
         <div class="shield-pop-lbl-row">
           <span>${escapeHtml(t('shield.gridAltLabel'))} <kbd>Alt</kbd></span>
           <input type="number" class="shield-pop-num" ${STEPS[unit]} value="${escapeHtml(formatInputVal(altVal, unit))}" data-grid-alt-input aria-label="Alt Grid (${unit})"/>
         </div>
         <div class="shield-pop-chips">
           ${altPresets
             .map((val) => {
               const um = unitToUm(val, unit);
               const isAct = Math.abs(cfg.altSizeUm - um) <= 2;
               return `<button type="button" class="btn btn-xs ${isAct ? 'btn-primary' : ''}" data-grid-alt-um="${um}">${val}</button>`;
             })
             .join('')}
         </div>
       </div>`
    : '';

  const multSectionHtml = caps.allowCustomGridSize
    ? `<div class="shield-pop-field">
         <span>${escapeHtml(t('shield.gridMultiple'))}</span>
         <div class="shield-pop-chips">
           ${GRID_MULTIPLE_CHOICES.map(
             (m) =>
               `<button type="button" class="btn btn-xs ${cfg.multiple === m ? 'btn-primary' : ''}" data-grid-mult="${m}">×${m}</button>`
           ).join('')}
         </div>
       </div>`
    : '';

  const unitSwitchHtml = caps.allowMilUnit
    ? `<div class="shield-pop-field">
         <span>${escapeHtml(t('shield.gridUnit'))}</span>
         <div class="shield-pop-chips">
           <button type="button" class="btn btn-xs ${unit === 'mm' ? 'btn-primary' : ''}" data-grid-unit="mm">mm</button>
           <button type="button" class="btn btn-xs ${unit === 'mil' ? 'btn-primary' : ''}" data-grid-unit="mil">mil</button>
         </div>
       </div>`
    : '';

  return `
    <div class="shield-popover shield-grid-popover" role="dialog" aria-label="${escapeHtml(t('shield.gridDialogTitle'))}" data-shield-grid-dialog>
      <div class="shield-pop-head">
        <strong>⊞ ${escapeHtml(t('shield.gridDialogTitle'))} <kbd>G</kbd></strong>
        <button type="button" class="btn btn-xs" data-close-popover aria-label="Close">✕</button>
      </div>
      <div class="shield-pop-body">
        ${unitSwitchHtml}
        <div class="shield-pop-field">
          <div class="shield-pop-lbl-row">
            <span>${escapeHtml(t('shield.gridSizeLabel'))} (${unit})</span>
            ${
              caps.allowCustomGridSize
                ? `<input type="number" class="shield-pop-num" ${STEPS[unit]} value="${escapeHtml(formatInputVal(mainVal, unit))}" data-grid-size-input aria-label="Grid Size (${unit})"/>`
                : ''
            }
          </div>
          <div class="shield-pop-chips">${presetChipsHtml}</div>
        </div>
        ${altSectionHtml}
        <div class="shield-pop-field">
          <span>${escapeHtml(t('shield.gridStyleLabel'))}</span>
          <div class="shield-pop-chips">
            <button type="button" class="btn btn-xs ${cfg.style === 'dots' ? 'btn-primary' : ''}" data-grid-style="dots">${escapeHtml(t('shield.gridDots'))}</button>
            <button type="button" class="btn btn-xs ${cfg.style === 'lines' ? 'btn-primary' : ''}" data-grid-style="lines">${escapeHtml(t('shield.gridLines'))}</button>
            <button type="button" class="btn btn-xs ${cfg.style === 'off' ? 'btn-primary' : ''}" data-grid-style="off">${escapeHtml(t('shield.gridOff'))}</button>
          </div>
        </div>
        ${multSectionHtml}
      </div>
      <div class="shield-pop-foot">
        <button type="button" class="btn btn-xs" data-grid-reset>${escapeHtml(t('shield.gridReset'))}</button>
      </div>
    </div>`;
}

export function bindShieldGridDialogEvents(
  slot: HTMLElement,
  store: ShieldSessionStore,
  onChanged: () => void
): void {
  const dlg = slot.querySelector<HTMLElement>('[data-shield-grid-dialog]');
  if (!dlg) return;

  dlg.querySelector<HTMLElement>('[data-close-popover]')?.addEventListener('click', () => {
    store.openPopover = 'none';
    onChanged();
  });
  dlg.querySelectorAll<HTMLElement>('[data-grid-unit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const unit = btn.dataset.gridUnit === 'mil' ? 'mil' : 'mm';
      store.updateGridConfig({ unit });
      onChanged();
    });
  });
  dlg.querySelectorAll<HTMLElement>('[data-grid-size-um]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const um = Number(btn.dataset.gridSizeUm);
      if (Number.isFinite(um)) {
        store.updateGridConfig({ sizeUm: um });
        onChanged();
      }
    });
  });
  dlg.querySelector<HTMLInputElement>('[data-grid-size-input]')?.addEventListener('change', (ev) => {
    const val = Number((ev.currentTarget as HTMLInputElement).value);
    if (Number.isFinite(val) && val > 0) {
      store.updateGridConfig({ sizeUm: unitToUm(val, store.gridConfig.unit) });
      onChanged();
    }
  });
  dlg.querySelectorAll<HTMLElement>('[data-grid-alt-um]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const um = Number(btn.dataset.gridAltUm);
      if (Number.isFinite(um)) {
        store.updateGridConfig({ altSizeUm: um });
        onChanged();
      }
    });
  });
  dlg.querySelector<HTMLInputElement>('[data-grid-alt-input]')?.addEventListener('change', (ev) => {
    const val = Number((ev.currentTarget as HTMLInputElement).value);
    if (Number.isFinite(val) && val > 0) {
      store.updateGridConfig({ altSizeUm: unitToUm(val, store.gridConfig.unit) });
      onChanged();
    }
  });
  dlg.querySelectorAll<HTMLElement>('[data-grid-style]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const style = (btn.dataset.gridStyle as ShieldGridStyle) || 'dots';
      store.updateGridConfig({ style });
      onChanged();
    });
  });
  dlg.querySelectorAll<HTMLElement>('[data-grid-mult]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const multiple = Number(btn.dataset.gridMult);
      if (Number.isFinite(multiple)) {
        store.updateGridConfig({ multiple });
        onChanged();
      }
    });
  });
  dlg.querySelector<HTMLElement>('[data-grid-reset]')?.addEventListener('click', () => {
    store.updateGridConfig({ ...DEFAULT_SHIELD_GRID_CONFIG });
    onChanged();
  });
}
