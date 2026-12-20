// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Left Sidebar "Discrete Circuit" 5-Category Standard Components Palette (Zero Circuit Patterns)
import { CORE_DISCRETE_PARTS, DISCRETE_CATEGORY_ORDER } from '../../core/circuit';
import { escapeHtml } from '../../core/state';
import { t } from '../../i18n/index';
import type { CircuitDocument, DiscretePartCategory } from '../../types';
import { renderPartThumbSvg } from './part-svg';

export interface PalettePanelCallbacks {
  /**
   * A palette part was activated (click, touch or keyboard, #72): the event tells the placement how;
   * `Shift` adds immediately instead of starting click-to-place (#71).
   */
  readonly onAddPart: (partDefId: string, ev: MouseEvent) => void;
  readonly onSelectCategory: (cat: DiscretePartCategory | 'all') => void;
}

const CAT_I18N: Readonly<Record<DiscretePartCategory, string>> = {
  passive: 'circuit.catPassive',
  semiconductor: 'circuit.catSemiconductor',
  electromech: 'circuit.catElectromech',
  ic: 'circuit.catIc',
  connector: 'circuit.catConnector'
};

export function renderCircuitPalettePanelHtml(
  doc: CircuitDocument | null,
  activeCategory: DiscretePartCategory | 'all' = 'all'
): string {
  const customParts = doc?.customParts || [];
  const allParts = [...CORE_DISCRETE_PARTS, ...customParts];

  const filterBar = `
    <div class="circuit-cat-tabs" role="tablist">
      <button type="button" class="circuit-cat-pill ${activeCategory === 'all' ? 'active' : ''}" data-circuit-cat="all">${escapeHtml(t('circuit.catAll'))}</button>
      ${DISCRETE_CATEGORY_ORDER.map(
        (cat) =>
          `<button type="button" class="circuit-cat-pill ${activeCategory === cat ? 'active' : ''}" data-circuit-cat="${cat}">${escapeHtml(t(CAT_I18N[cat]))}</button>`
      ).join('')}
    </div>`;

  const visibleCats = activeCategory === 'all' ? DISCRETE_CATEGORY_ORDER : [activeCategory];
  const sectionsHtml = visibleCats
    .map((cat) => {
      const list = allParts.filter((p) => p.category === cat);
      if (list.length === 0) return '';
      const cards = list
        .map(
          (part) => `
          <button type="button" class="circuit-std-btn" data-hw-add-part="${escapeHtml(part.id)}">
            ${renderPartThumbSvg(part)}
            <span class="circuit-std-info">
              <strong>${escapeHtml(part.name)}</strong>
              <span>${escapeHtml(part.defaultValueLabel)} · ${part.pins.length}p</span>
            </span>
          </button>`
        )
        .join('');
      return `
        <div class="circuit-pal-section">
          <div class="circuit-pal-sec-title">${escapeHtml(t(CAT_I18N[cat]))}</div>
          <div class="circuit-std-grid">${cards}</div>
        </div>`;
    })
    .join('');

  return `
    <div class="circuit-pal-scroll">
      ${filterBar}
      ${sectionsHtml}
    </div>`;
}

export function bindCircuitPaletteEvents(
  host: HTMLElement,
  cb: PalettePanelCallbacks
): void {
  host.querySelectorAll<HTMLElement>('[data-circuit-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cat = btn.dataset.circuitCat as DiscretePartCategory | 'all' | undefined;
      if (cat) cb.onSelectCategory(cat);
    });
  });
  host.querySelectorAll<HTMLElement>('[data-hw-add-part]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      const defId = btn.dataset.hwAddPart;
      if (defId) cb.onAddPart(defId, ev);
    });
  });
}
