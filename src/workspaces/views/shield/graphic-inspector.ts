// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Selected Graphic Item Property Card for the Shield PCB Right Inspector
import type { ShieldLayerId } from '../../../types';
import { formatShieldCoordValue, umToUnit, unitToUm, type ShieldUnit } from '../../../core/shield';
import { escapeHtml } from '../../../core/html';
import type { WorkspaceContext } from '../../types';
import { formatShieldLayerName } from './layer-popover';
import { readPositiveField } from './number-field';
import type { ShieldSessionStore } from './session-store';
import type { ShieldSkillCapabilities } from './skill-capabilities';

/**
 * The browser counts the steps from `min`: with 0.08 the arrow keys went from 11 to 11.1 mil. So `min` is the smallest multiple of
 * `step` that is taken over as it is, see the 400 and 80 µm below; less can still be typed. Both units end at 200 mm.
 */
const STEPS: Readonly<Record<'height' | 'stroke', Readonly<Record<ShieldUnit, string>>>> = {
  height: { mm: 'min="0.4" max="200" step="0.1"', mil: 'min="20" max="7870" step="5"' },
  stroke: { mm: 'min="0.1" max="200" step="0.05"', mil: 'min="4" max="7870" step="1"' }
};

export function renderSelectedGraphicCardHtml(
  store: ShieldSessionStore,
  caps: ShieldSkillCapabilities,
  t: WorkspaceContext['t']
): string {
  const g = store.getSelectedGraphic();
  if (!g) return '';
  const { unit } = store;
  const dec = unit === 'mil' ? 1 : 2;
  const layerOpts = caps.availableLayers
    .filter((l) => (l !== 'F.Cu' && l !== 'B.Cu') || caps.allowFreeCopperLayers || g.layer === l)
    .map((l) => `<option value="${l}" ${l === g.layer ? 'selected' : ''}>${escapeHtml(formatShieldLayerName(l, t))}</option>`)
    .join('');

  const textField =
    g.kind === 'text'
      ? `<label class="shield-field"><span>${escapeHtml(t('shield.toolText'))}</span>
           <input type="text" class="shield-silk-input" maxlength="48" value="${escapeHtml(g.text || '')}" data-gfx-text/>
         </label>
         <label class="shield-field"><span>H (${unit})</span>
           <input type="number" class="shield-silk-input" ${STEPS.height[unit]} value="${Number(umToUnit(g.heightUm ?? 1400, unit).toFixed(dec))}" data-gfx-height/>
         </label>`
      : '';

  const fillToggle =
    (g.kind === 'circle' || g.kind === 'polygon') && g.layer !== 'Edge.Cuts'
      ? `<label class="shield-chk"><input type="checkbox" data-gfx-filled ${g.filled ? 'checked' : ''}/> ${escapeHtml(t('shield.drawFilled'))}</label>`
      : '';

  const strokeField =
    g.kind !== 'qr-project'
      ? `<label class="shield-field"><span>${escapeHtml(t('shield.optWidthShort'))} (${unit})</span>
           <input type="number" class="shield-silk-input" ${STEPS.stroke[unit]} value="${Number(umToUnit(g.strokeWidthUm ?? 200, unit).toFixed(dec))}" data-gfx-stroke/>
         </label>`
      : '';

  return `
    <div class="shield-prop-card" data-selected-graphic-card>
      <div class="shield-prop-head">
        <strong>${escapeHtml(g.label || g.kind.toUpperCase())}</strong>
        <span class="shield-badge" title="${escapeHtml(g.layer)}">${escapeHtml(formatShieldLayerName(g.layer, t))}</span>
      </div>
      <label class="shield-field">
        <span>${escapeHtml(t('shield.drawLayerShort'))}</span>
        <select class="shield-select shield-select-full" data-gfx-layer>${layerOpts}</select>
      </label>
      ${textField}
      ${strokeField}
      ${fillToggle}
      <div class="shield-prop-coords">
        <span>X: ${formatShieldCoordValue(g.xUm, unit)} ${unit}</span>
        <span>Y: ${formatShieldCoordValue(g.yUm, unit)} ${unit}</span>
        <span>${escapeHtml(g.rotationDeg ?? 0)}°</span>
      </div>
      <div class="shield-prop-actions">
        <button type="button" class="btn btn-xs" data-gfx-act="rotate">↻ 90° (R)</button>
        <button type="button" class="btn btn-xs" data-gfx-act="flip">⇅ Top/Bot (F)</button>
        <button type="button" class="btn btn-xs btn-danger" data-gfx-act="delete">✕</button>
      </div>
    </div>`;
}

export function bindSelectedGraphicCardEvents(
  host: HTMLElement,
  store: ShieldSessionStore,
  onChanged: () => void
): void {
  const card = host.querySelector<HTMLElement>('[data-selected-graphic-card]');
  const g = store.getSelectedGraphic();
  if (!card || !g) return;
  const { unit } = store;

  card.querySelector<HTMLSelectElement>('[data-gfx-layer]')?.addEventListener('change', (ev) => {
    const nextLayer = (ev.currentTarget as HTMLSelectElement).value as ShieldLayerId;
    const isBot = nextLayer === 'B.SilkS' || nextLayer === 'B.Cu';
    store.updateGraphic(g.id, {
      layer: nextLayer,
      ...(g.kind === 'text' || g.kind === 'svg-vector' ? { mirror: isBot } : {}),
      ...(nextLayer === 'Edge.Cuts' ? { filled: false } : {})
    });
    onChanged();
  });
  card.querySelector<HTMLInputElement>('[data-gfx-text]')?.addEventListener('change', (ev) => {
    const field = ev.currentTarget as HTMLInputElement;
    const val = field.value.trim();
    if (!val) {
      field.value = field.defaultValue; // a text cannot be empty: the stored one again (#146)
      return;
    }
    store.updateGraphic(g.id, { text: val.slice(0, 48) });
    onChanged();
  });
  card.querySelector<HTMLInputElement>('[data-gfx-height]')?.addEventListener('change', (ev) => {
    const v = readPositiveField(ev);
    if (v !== null) {
      store.updateGraphic(g.id, { heightUm: Math.max(400, unitToUm(v, unit)) });
      onChanged();
    }
  });
  card.querySelector<HTMLInputElement>('[data-gfx-stroke]')?.addEventListener('change', (ev) => {
    const v = readPositiveField(ev);
    if (v !== null) {
      store.updateGraphic(g.id, { strokeWidthUm: Math.max(80, unitToUm(v, unit)) });
      onChanged();
    }
  });
  card.querySelector<HTMLInputElement>('[data-gfx-filled]')?.addEventListener('change', (ev) => {
    store.updateGraphic(g.id, { filled: (ev.currentTarget as HTMLInputElement).checked });
    onChanged();
  });
  card.querySelectorAll<HTMLElement>('[data-gfx-act]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const a = btn.dataset.gfxAct;
      if (a === 'rotate') store.rotateGraphic(g.id, store.rotateStepDeg);
      else if (a === 'flip') store.flipGraphic(g.id);
      else if (a === 'delete') store.deleteGraphic(g.id);
      onChanged();
    });
  });
}
