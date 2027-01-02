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
import { html, type Html } from '../../../core/html';
import type { WorkspaceContext } from '../../types';
import { readPositiveField } from './number-field';
import type { ShieldSessionStore } from './session-store';
import type { ShieldSkillCapabilities } from './skill-capabilities';

/** Sizes are whole µm: 46 mil is stored as 1168 µm = 45.98 mil. With one digit it reads 46 again, else the arrow keys never get past it. */
function formatInputVal(val: number, unit: ShieldUnit): string {
  return Number(val.toFixed(unit === 'mil' ? 1 : 3)).toString();
}

/** The browser counts the steps from `min`: with 0.025 the arrow keys went from 0.5 to 0.525 mm. 0.025 mm can still be typed. */
const STEPS: Readonly<Record<ShieldUnit, Html>> = {
  mm: html`min="0.05" max="25.4" step="0.05"`,
  mil: html`min="1" max="1000" step="1"`
};

export function renderShieldGridDialogHtml(
  store: ShieldSessionStore,
  caps: ShieldSkillCapabilities,
  t: WorkspaceContext['t']
): Html | null {
  if (store.openPopover !== 'grid') return null;

  const cfg = store.gridConfig;
  const { unit } = store;
  const mainPresets = unit === 'mil' ? caps.gridPresetsMil : caps.gridPresetsMm;
  const altPresets = unit === 'mil' ? GRID_ALT_PRESETS_MIL : GRID_ALT_PRESETS_MM;

  const mainVal = umToUnit(cfg.sizeUm, unit);
  const altVal = umToUnit(cfg.altSizeUm, unit);

  const presetChipsHtml = mainPresets
    .map((val) => {
      const um = unitToUm(val, unit);
      const isAct = Math.abs(cfg.sizeUm - um) <= 2;
      return html`<button type="button" class="btn btn-xs ${isAct ? 'btn-primary' : ''}" data-grid-size-um="${um}">${val}</button>`;
    });

  const altSectionHtml = caps.allowAltGrid
    ? html`<div class="shield-pop-field">
         <div class="shield-pop-lbl-row">
           <span>${t('shield.gridAltLabel')} <kbd>Alt</kbd></span>
           <input type="number" class="shield-pop-num" ${STEPS[unit]} value="${formatInputVal(altVal, unit)}" data-grid-alt-input aria-label="Alt Grid (${unit})"/>
         </div>
         <div class="shield-pop-chips">
           ${altPresets
             .map((val) => {
               const um = unitToUm(val, unit);
               const isAct = Math.abs(cfg.altSizeUm - um) <= 2;
               return html`<button type="button" class="btn btn-xs ${isAct ? 'btn-primary' : ''}" data-grid-alt-um="${um}">${val}</button>`;
             })}
         </div>
       </div>`
    : '';

  const multSectionHtml = caps.allowCustomGridSize
    ? html`<div class="shield-pop-field">
         <span>${t('shield.gridMultiple')}</span>
         <div class="shield-pop-chips">
           ${GRID_MULTIPLE_CHOICES.map(
             (m) =>
               html`<button type="button" class="btn btn-xs ${cfg.multiple === m ? 'btn-primary' : ''}" data-grid-mult="${m}">×${m}</button>`
           )}
         </div>
       </div>`
    : '';

  const unitSwitchHtml = caps.allowMilUnit
    ? html`<div class="shield-pop-field">
         <span>${t('shield.gridUnit')}</span>
         <div class="shield-pop-chips">
           <button type="button" class="btn btn-xs ${unit === 'mm' ? 'btn-primary' : ''}" data-grid-unit="mm">mm</button>
           <button type="button" class="btn btn-xs ${unit === 'mil' ? 'btn-primary' : ''}" data-grid-unit="mil">mil</button>
         </div>
       </div>`
    : '';

  return html`
    <div class="shield-popover" role="dialog" aria-label="${t('shield.gridDialogTitle')}" data-shield-grid-dialog>
      <div class="shield-pop-head">
        <strong>⊞ ${t('shield.gridDialogTitle')} <kbd>G</kbd></strong>
        <button type="button" class="btn btn-xs" data-close-popover aria-label="Close">✕</button>
      </div>
      <div class="shield-pop-body" data-scroll="grid">
        ${unitSwitchHtml}
        <div class="shield-pop-field">
          <div class="shield-pop-lbl-row">
            <span>${t('shield.gridSizeLabel')} (${unit})</span>
            ${
              caps.allowCustomGridSize
                ? html`<input type="number" class="shield-pop-num" ${STEPS[unit]} value="${formatInputVal(mainVal, unit)}" data-grid-size-input aria-label="Grid Size (${unit})"/>`
                : ''
            }
          </div>
          <div class="shield-pop-chips">${presetChipsHtml}</div>
        </div>
        ${altSectionHtml}
        <div class="shield-pop-field">
          <span>${t('shield.gridStyleLabel')}</span>
          <div class="shield-pop-chips">
            <button type="button" class="btn btn-xs ${cfg.style === 'dots' ? 'btn-primary' : ''}" data-grid-style="dots">${t('shield.gridDots')}</button>
            <button type="button" class="btn btn-xs ${cfg.style === 'lines' ? 'btn-primary' : ''}" data-grid-style="lines">${t('shield.gridLines')}</button>
            <button type="button" class="btn btn-xs ${cfg.style === 'off' ? 'btn-primary' : ''}" data-grid-style="off">${t('shield.gridOff')}</button>
          </div>
        </div>
        ${multSectionHtml}
      </div>
      <div class="shield-pop-foot">
        <button type="button" class="btn btn-xs" data-grid-reset>${t('shield.gridReset')}</button>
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
  const { unit } = store;

  dlg.querySelector<HTMLElement>('[data-close-popover]')?.addEventListener('click', () => {
    store.openPopover = 'none';
    onChanged();
  });
  dlg.querySelectorAll<HTMLElement>('[data-grid-unit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.updateGridConfig({ unit: btn.dataset.gridUnit === 'mil' ? 'mil' : 'mm' });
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
    const val = readPositiveField(ev);
    if (val !== null) {
      store.updateGridConfig({ sizeUm: unitToUm(val, unit) });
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
    const val = readPositiveField(ev);
    if (val !== null) {
      store.updateGridConfig({ altSizeUm: unitToUm(val, unit) });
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
