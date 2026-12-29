// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Copper Area Card for the Shield PCB Right Inspector, and the list to pick an area without a mouse (#204)
import { netText, umToUnit, unitToUm, type ShieldUnit } from '../../../core/shield';
import { escapeHtml } from '../../../core/html';
import type { WorkspaceContext } from '../../types';
import { formatShieldLayerName } from './layer-popover';
import { readNumberField, readPositiveField } from './number-field';
import type { ShieldSessionStore } from './session-store';
import type { ShieldSkillCapabilities } from './skill-capabilities';

/** The fields of the polygon tool and of the card take the same values. */
export const ZONE_CLEARANCE_STEPS: Readonly<Record<ShieldUnit, string>> = {
  mm: 'min="0.15" max="3" step="0.05"',
  mil: 'min="6" max="120" step="1"'
};

const formatClearance = (um: number, unit: ShieldUnit): string => String(Number(umToUnit(um, unit).toFixed(unit === 'mil' ? 1 : 2)));

export function renderSelectedZoneCardHtml(store: ShieldSessionStore, caps: ShieldSkillCapabilities, t: WorkspaceContext['t']): string {
  const { doc, unit } = store;
  const zone = store.getSelectedZone();
  if (!doc || !zone) return '';
  // The pour of the board is GND: that is what its button in the options bar puts on and takes off again
  const netField = zone.polygon
    ? `<label class="shield-field">
        <span>Net</span>
        <select class="shield-select shield-select-full" data-zone-net>${doc.nets
          .map((n) => `<option value="${escapeHtml(n.id)}" ${n.id === zone.netId ? 'selected' : ''}>${escapeHtml(n.label)}</option>`)
          .join('')}</select>
      </label>`
    : '';
  // Whoever has no polygon tool does not know these from drawing either
  const moreFields = caps.isBeginner
    ? ''
    : `<label class="shield-field" title="${escapeHtml(t('shield.zoneRankTip'))}">
        <span>${escapeHtml(t('shield.drawRankShort'))}</span>
        <input type="number" class="shield-silk-input" min="0" max="9" step="1" value="${escapeHtml(zone.priority)}" data-zone-rank/>
      </label>
      <label class="shield-chk"><input type="checkbox" data-zone-thermal ${zone.thermalRelief ? 'checked' : ''}/> ${escapeHtml(t('shield.drawThermalShort'))}</label>
      <label class="shield-chk"><input type="checkbox" data-zone-dead ${zone.removeDeadCopper ? 'checked' : ''}/> ${escapeHtml(t('shield.drawDeadShort'))}</label>`;
  const isEmpty = zone.poured === false || Boolean(store.pours?.emptyZoneIds.includes(zone.id));

  return `
    <div class="shield-prop-card" data-selected-zone-card>
      <div class="shield-prop-head">
        <strong>${escapeHtml(netText(doc, zone.netId))}</strong>
        <span class="shield-badge" title="${escapeHtml(zone.layer)}">${escapeHtml(formatShieldLayerName(zone.layer, t))}</span>
      </div>
      <p class="shield-muted">${escapeHtml(t(zone.polygon ? 'shield.zoneDrawn' : 'shield.zoneBoard'))}</p>
      ${isEmpty ? `<p class="shield-muted" data-zone-empty>⚠ ${escapeHtml(t('shield.zoneEmpty'))}</p>` : ''}
      ${netField}
      <label class="shield-field">
        <span>${escapeHtml(t('shield.drawIsolate'))} (${unit})</span>
        <input type="number" class="shield-silk-input" ${ZONE_CLEARANCE_STEPS[unit]} value="${formatClearance(Math.max(doc.rules.minClearanceUm, zone.clearanceUm), unit)}" data-zone-clr/>
      </label>
      ${moreFields}
      <div class="shield-prop-actions">
        <button type="button" class="btn btn-xs btn-danger" data-zone-delete>✕ ${escapeHtml(t('action.remove'))}</button>
      </div>
    </div>`;
}

/** Every area as a button: with the keyboard there is no click on the board. */
export function renderZoneListHtml(store: ShieldSessionStore, t: WorkspaceContext['t']): string {
  const { doc } = store;
  if (!doc || doc.zones.length === 0) return '';
  return `
    <div class="shield-section">
      <h4>${escapeHtml(t('shield.zoneList'))}</h4>
      ${doc.zones
        .map((z) => `
          <button type="button" class="shield-part-btn ${store.selectedZoneId === z.id ? 'active' : ''}" data-select-zone="${escapeHtml(z.id)}">
            <span class="shield-part-name">${escapeHtml(netText(doc, z.netId))}</span>
            <span class="shield-part-meta"><span>${escapeHtml(formatShieldLayerName(z.layer, t))}</span></span>
          </button>`)
        .join('')}
    </div>`;
}

export function bindZoneCardEvents(host: HTMLElement, store: ShieldSessionStore, onChanged: () => void): void {
  host.querySelectorAll<HTMLElement>('[data-select-zone]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.clearSelection();
      store.selectedZoneId = btn.dataset.selectZone ?? null;
      store.viewMode = '2d';
      onChanged();
    });
  });

  const card = host.querySelector<HTMLElement>('[data-selected-zone-card]');
  const zone = store.getSelectedZone();
  if (!card || !zone) return;
  const { unit } = store;
  const onField = (selector: string, take: (ev: Event) => void): void => {
    card.querySelector(selector)?.addEventListener('change', take);
  };
  const isChecked = (ev: Event): boolean => (ev.currentTarget as HTMLInputElement).checked;

  onField('[data-zone-net]', (ev) => {
    store.updateZone(zone.id, { netId: (ev.currentTarget as HTMLSelectElement).value });
    onChanged();
  });
  onField('[data-zone-clr]', (ev) => {
    const v = readPositiveField(ev);
    if (v === null) return;
    store.updateZone(zone.id, { clearanceUm: unitToUm(v, unit) });
    onChanged();
  });
  onField('[data-zone-rank]', (ev) => {
    const v = readNumberField(ev);
    if (v === null) return;
    store.updateZone(zone.id, { priority: v });
    onChanged();
  });
  onField('[data-zone-thermal]', (ev) => {
    store.updateZone(zone.id, { thermalRelief: isChecked(ev) });
    onChanged();
  });
  onField('[data-zone-dead]', (ev) => {
    store.updateZone(zone.id, { removeDeadCopper: isChecked(ev) });
    onChanged();
  });
  card.querySelector('[data-zone-delete]')?.addEventListener('click', () => {
    store.deleteZone(zone.id);
    onChanged();
  });
}
