// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Places of the circuit UI in the Hardware tab, shared by the always-loaded bridge and the lazy controller
import { t } from '../i18n/index';
import { $ } from './dom-utils';

/** `power`: only batteries, adapters and what belongs into their lead. `full`: every circuit part. */
export type CircuitUiScope = 'off' | 'power' | 'full';
export type CatalogSource = 'modules' | 'circuit';

const CIRCUIT_SLOTS = [
  '#catalogSourceSwitch',
  '#circuitCatalogPanel',
  '#hwStageModeSwitch',
  '#hwSchematicOverlay',
  '#circuitWireBanner',
  '#circuitInspectorSlot'
] as const;

/** Leaves the Hardware tab as if there were no circuits. */
export function hideCircuitSlots(): void {
  for (const id of CIRCUIT_SLOTS) ($(id) as HTMLElement | null)?.classList.add('hidden');
  ($('#modulesCatalogBody') as HTMLElement | null)?.classList.remove('hidden');
  for (const id of ['#circuitWiresLayer', '#circuitLayer']) {
    const layer = $(id) as SVGElement | null;
    if (layer) layer.innerHTML = '';
  }
}

/** The switch above the parts list; its second half is named after what the list offers. */
export function showCatalogSwitch(source: CatalogSource, scope: CircuitUiScope): void {
  const bar = $('#catalogSourceSwitch') as HTMLElement | null;
  if (!bar) return;
  bar.classList.remove('hidden');
  bar.querySelectorAll<HTMLElement>('[data-cat-src]').forEach((btn) => {
    const active = btn.dataset.catSrc === source;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
    if (btn.dataset.catSrc !== 'circuit') return;
    btn.dataset.i18n = scope === 'power' ? 'circuit.srcPower' : 'circuit.srcDiscrete';
    btn.textContent = t(btn.dataset.i18n);
  });
}
