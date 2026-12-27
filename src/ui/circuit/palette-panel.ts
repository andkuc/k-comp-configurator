// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Left Sidebar "Discrete Circuit" Standard Components Palette (Zero Circuit Patterns)
import {
  CORE_DISCRETE_PARTS,
  DISCRETE_CATEGORY_ORDER,
  getDiscretePartDef,
  normalizePartParamsAndLabel,
  packChoiceId,
  QUICK_SOURCES,
  resolvePartChoice
} from '../../core/circuit';
import { escapeHtml } from '../../core/html';
import { CELL_COUNTS } from '../../core/power';
import { t } from '../../i18n/index';
import type { CircuitDocument, DiscretePartCategory, DiscretePartDef } from '../../types';
import type { CircuitUiScope } from '../circuit-slots';
import { partName } from './part-names';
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
  connector: 'circuit.catConnector',
  power: 'circuit.catPower'
};

/** Parts of other categories that belong into the lead of a battery; the short list offers them too. */
const LEAD_PARTS = { switch: 'supply.switch', fuse: 'supply.fuse', diode: 'supply.diode' } as const;

/** "More packs" stays open while the list is drawn again. */
let isMoreOpen = false;

function renderPartButton(id: string, part: DiscretePartDef, title: string, sub: string, params = part.defaultParams): string {
  return `
          <button type="button" class="circuit-std-btn" data-hw-add-part="${escapeHtml(id)}">
            ${renderPartThumbSvg(part, params)}
            <span class="circuit-std-info">
              <strong>${escapeHtml(title)}</strong>
              <span>${escapeHtml(sub)}</span>
            </span>
          </button>`;
}

function renderStandardButton(part: DiscretePartDef, title = partName(part)): string {
  return renderPartButton(part.id, part, title, `${part.defaultValueLabel} · ${part.pins.length}p`);
}

/** Four ready-made sources first, every other pack behind "More packs". */
function renderPowerSectionHtml(): string {
  const quick = QUICK_SOURCES.map((id) => {
    const choice = resolvePartChoice(id);
    const def = getDiscretePartDef(choice.partDefId);
    if (!def) return '';
    const { params, valueLabel } = normalizePartParamsAndLabel(def, choice.params);
    return renderPartButton(id, def, valueLabel, partName(def), params);
  }).join('');
  const packs = (['AA', 'AAA'] as const).map((size) => {
    const chips = CELL_COUNTS.map((n) => packChoiceId(n, size))
      .filter((id) => !QUICK_SOURCES.includes(id))
      .map((id) => `<button type="button" class="circuit-chip" data-hw-add-part="${id}">${id.slice(id.indexOf(':') + 1).replace('x', '× ')}</button>`);
    return `<div class="circuit-chip-strip">${chips.join('')}</div>`;
  });
  return `
        <div class="circuit-pal-section">
          <div class="circuit-pal-sec-title">${escapeHtml(t('circuit.catPower'))}</div>
          <div class="circuit-std-grid">${quick}</div>
          <details class="circuit-pal-more" ${isMoreOpen ? 'open' : ''}>
            <summary>${escapeHtml(t('supply.more'))}</summary>
            ${packs.join('')}
          </details>
        </div>`;
}

function renderLeadPartsHtml(): string {
  const buttons = Object.entries(LEAD_PARTS).map(([id, nameKey]) => {
    const def = getDiscretePartDef(id);
    return def ? renderStandardButton(def, t(nameKey)) : '';
  });
  return `
        <div class="circuit-pal-section">
          <div class="circuit-pal-sec-title">${escapeHtml(t('supply.leadParts'))}</div>
          <div class="circuit-std-grid">${buttons.join('')}</div>
        </div>`;
}

export function renderCircuitPalettePanelHtml(
  doc: CircuitDocument | null,
  activeCategory: DiscretePartCategory | 'all' = 'all',
  scope: CircuitUiScope = 'full'
): string {
  if (scope === 'power') return `<div class="circuit-pal-scroll">${renderPowerSectionHtml()}${renderLeadPartsHtml()}</div>`;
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
      if (cat === 'power') return renderPowerSectionHtml();
      const list = allParts.filter((p) => p.category === cat);
      if (list.length === 0) return '';
      const cards = list.map((p) => renderStandardButton(p)).join('');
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
  const more = host.querySelector<HTMLDetailsElement>('.circuit-pal-more');
  more?.addEventListener('toggle', () => { isMoreOpen = more.open; });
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
