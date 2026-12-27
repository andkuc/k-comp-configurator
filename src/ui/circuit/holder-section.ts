// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Battery holder in the inspector (#165): how it is fixed, which holder it is, its size and the way to the measuring card
import { escapeHtml } from '../../core/html';
import { BATTERY_PART_ID } from '../../core/power';
import { formatLayout, holderLayoutsFor, readHolderEntries, resolveBatteryHolder } from '../../core/shield/battery-holder';
import { holderPresetsFor } from '../../catalog/holder-catalog';
import { t } from '../../i18n/index';
import type { NamedSkillPreset } from '../../store/settings';
import type { BatteryHolder, CircuitPartInstance, SupplyStatus } from '../../types';
import { holderProblems, holderSizeText, layoutName, missingText, sourceName } from '../../core/shield/holder-text';

export interface HolderSectionCallbacks {
  readonly onOpenHolderCard: (partId: string) => void;
}

interface Option {
  readonly value: string;
  readonly label: string;
}

/** Selects that the inspector commits like every other parameter. */
function selectHtml(part: CircuitPartInstance, key: string, name: string, current: string, options: ReadonlyArray<Option>): string {
  return `
    <label class="circuit-field">
      <span>${escapeHtml(name)}</span>
      <select class="circuit-select" data-part-param="${escapeHtml(part.id)}" data-param-key="${key}">
        ${options.map((o) => `<option value="${escapeHtml(o.value)}" ${o.value === current ? 'selected' : ''}>${escapeHtml(o.label)}</option>`).join('')}
      </select>
    </label>`;
}

function mountOptions(h: BatteryHolder, isExpert: boolean): Option[] {
  const canSolder = isExpert || h.mount === 'soldered' || Boolean(h.preset?.pins);
  return [
    { value: '', label: t('holder.mountBeside') },
    { value: 'screwed', label: t('holder.mountScrewed') },
    { value: 'taped', label: t('holder.mountTaped') },
    ...(canSolder ? [{ value: 'soldered', label: t('holder.mountSoldered') }] : [])
  ];
}

/** Pads on the Shield cannot feed the jack: it is on no pin header, so only a plug gets there. */
const wantsPlug = (h: BatteryHolder, status: SupplyStatus | undefined): boolean =>
  h.mount !== 'beside' && h.connection !== 'plug' && status?.report?.input?.connector === 'barrel-jack';

/** Empty for other parts, and for beginners as long as nothing was chosen here (§4.3 of the concept). */
export function renderHolderSectionHtml(part: CircuitPartInstance, status: SupplyStatus | undefined, level: NamedSkillPreset): string {
  if (part.partDefId !== BATTERY_PART_ID) return '';
  if (level === 'beginner' && Object.keys(readHolderEntries(part.params)).length === 0) return '';
  const h = resolveBatteryHolder(part.params);
  const presets = holderPresetsFor(h.cell, h.cells).map((p) => ({ value: p.id, label: `${p.maker} ${p.model}` }));
  const layouts = h.preset ? [] : holderLayoutsFor(h.cell, h.cells);
  const sources = [...new Set([h.length, h.width, h.height].map((v) => v.source))].map(sourceName).join(', ');
  const notes = [missingText(h), wantsPlug(h, status) ? t('holder.noJack') : '', ...holderProblems(h)].filter(Boolean);
  return `
    <div class="circuit-subsec">
      <div class="circuit-subsec-lbl">${escapeHtml(t('holder.title'))}</div>
      ${selectHtml(part, 'holderMount', t('holder.mount'), h.mount === 'beside' ? '' : h.mount, mountOptions(h, level === 'professional'))}
      ${presets.length > 0 ? selectHtml(part, 'holderPreset', t('holder.model'), h.preset?.id ?? '', [{ value: '', label: t('holder.noModel') }, ...presets]) : ''}
      ${layouts.length > 1 ? selectHtml(part, 'holderLayout', t('holder.layout'), formatLayout(h.layout), layouts.map((l) => ({ value: formatLayout(l), label: layoutName(l) }))) : ''}
      <p class="holder-size">${escapeHtml(holderSizeText(h))} · ${escapeHtml(sources)}</p>
      ${notes.map((n) => `<p class="holder-note">${escapeHtml(n)}</p>`).join('')}
      <button type="button" class="btn btn-xs" data-holder-card="${escapeHtml(part.id)}">${escapeHtml(t('holder.openCard'))}</button>
    </div>`;
}

export function bindHolderSectionEvents(host: HTMLElement, cb: HolderSectionCallbacks): void {
  host.querySelector<HTMLElement>('[data-holder-card]')?.addEventListener('click', (ev) => {
    const id = (ev.currentTarget as HTMLElement).dataset.holderCard;
    if (id) cb.onOpenHolderCard(id);
  });
}
