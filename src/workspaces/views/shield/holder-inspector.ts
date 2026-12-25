// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Battery holder in the Shield (#165): the measuring card of the Hardware view, opened from the part or from a finding
import { BATTERY_PART_ID } from '../../../core/power';
import { escapeHtml } from '../../../core/html';
import type { PlacedShieldPart } from '../../../types';
import { openHolderCard } from '../../../ui/circuit/holder-editor';
import type { WorkspaceContext } from '../../types';
import { findSourcePart } from './session-actions';
import type { ShieldSessionStore } from './session-store';

export function renderHolderButtonHtml(part: PlacedShieldPart, t: WorkspaceContext['t']): string {
  if (part.partDefId !== BATTERY_PART_ID) return '';
  return `<button type="button" class="btn btn-xs" data-holder-card="${escapeHtml(part.id)}">${escapeHtml(t('holder.openCard'))}</button>`;
}

/** Every finished input is one step that can be undone. */
export function measurePlacedHolder(store: ShieldSessionStore, partId: string, onRefresh: () => void): void {
  const battery = findSourcePart(store, partId);
  if (!battery) return;
  openHolderCard(battery, (patch) => {
    store.updateBatteryHolder(partId, patch);
    onRefresh();
  });
}

export function bindHolderButton(host: HTMLElement, store: ShieldSessionStore, onRefresh: () => void): void {
  host.querySelectorAll<HTMLElement>('[data-holder-card]').forEach((btn) => {
    btn.addEventListener('click', () => measurePlacedHolder(store, btn.dataset.holderCard ?? '', onRefresh));
  });
}
