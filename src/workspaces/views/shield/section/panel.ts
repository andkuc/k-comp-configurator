// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Markup of the Section View, and the Words Beside the Pictures: Gap, Tight Spots, Layers & Legend
import type { AirGap, ColumnLayer, PlanLevelId, ShieldSolid } from '../../../../core/shield';
import { escapeHtml } from '../../../../core/html';
import type { WorkspaceContext } from '../../../types';
import { CLOSE_LIMIT_UM, TIGHT_LIMIT_UM, type CutModel } from './model';
import { gapLength, gapNames, gapTone, heightText, markModel, modelNotes, modelReason, solidName, spotNames, thickness, verdict } from './names';
import { surfaceOf } from './shapes';

type Translate = WorkspaceContext['t'];

/** Layers thinner than this are left out of the list. */
const MIN_LAYER_UM = 4;

export const LEVEL_KEYS: Readonly<Record<PlanLevelId, string>> = {
  top: 'shield.cutLevelTop',
  'module-boards': 'shield.cutLevelModules',
  'base-parts': 'shield.cutLevelBaseParts',
  'shield-parts': 'shield.cutLevelShieldParts',
  'copper-top': 'shield.cutLevelCopperTop',
  'shield-board': 'shield.cutLevelShield',
  'copper-bottom': 'shield.cutLevelCopperBottom',
  'lead-tips': 'shield.cutLevelLeads',
  'header-pins': 'shield.cutLevelPins',
  'header-sockets': 'shield.cutLevelSockets',
  'base-board': 'shield.cutLevelBase'
};

const PATTERNS = [
  ['1', 7, 45, 2],
  ['2', 7, -45, 2],
  ['3', 4.5, 45, 1.3],
  ['4', 4.5, -45, 1.3]
] as const;

/** Hatching for the section in px, and for the plan, whose unit is µm: there the view sets the scale. */
function defsHtml(): string {
  const pattern = (id: string, size: number, angle: number, width: number, attrs = ''): string =>
    `<pattern id="${id}" ${attrs} width="${size}" height="${size}" patternUnits="userSpaceOnUse" patternTransform="rotate(${angle})"><path class="cut-hatch-ink" d="M0 0V${size}" stroke-width="${width}"/></pattern>`;
  return `<defs>${PATTERNS.map(([n, size, angle, width]) => pattern(`cut-h${n}`, size, angle, width) + pattern(`cut-p${n}`, size, angle, width, `data-cut-angle="${angle}"`)).join('')}
    ${pattern('cut-p5', 5, 45, 1.6, 'data-cut-angle="45"')}
    <clipPath id="cut-drills"><path data-cut-drills clip-rule="evenodd" d=""/></clipPath></defs>`;
}

export interface ShellOptions {
  /** Grip B, the map and the layers, from Intermediate on. */
  readonly details: boolean;
}

export function shellHtml(t: Translate, { details }: ShellOptions): string {
  const text = (key: string): string => escapeHtml(t(key));
  const grip = (letter: 'a' | 'b', label: string): string =>
    `<div class="cut-grip${letter === 'b' ? ' is-b' : ''}" data-cut-grip="${letter}" role="slider" tabindex="0" aria-orientation="vertical" aria-label="${label}"><span aria-hidden="true">${letter.toUpperCase()}</span></div>`;
  return `
    <div class="cut-view">
      <div class="cut-stage" data-cut-stage>
        <div class="cut-tools" role="toolbar" aria-label="${text('shield.cutTools')}">
          <button type="button" class="btn cut-btn cut-back" data-cut-back>2D</button>
          <div class="cut-group" role="group" aria-label="${text('shield.cutDirection')}">
            <button type="button" class="btn cut-btn" data-cut-axis="x">${text('shield.cutAcross')}</button>
            <button type="button" class="btn cut-btn" data-cut-axis="y">${text('shield.cutLengthwise')}</button>
          </div>
          <div class="cut-group">
            <button type="button" class="btn cut-btn" data-cut-step="-1" aria-label="${text('shield.cutPrev')}" title="${text('shield.cutPrev')}"><span aria-hidden="true">▲</span></button>
            <button type="button" class="btn cut-btn" data-cut-step="1" aria-label="${text('shield.cutNext')}" title="${text('shield.cutNext')}"><span aria-hidden="true">▼</span></button>
          </div>
          ${details ? `<button type="button" class="btn cut-btn" data-cut-map>${text('shield.cutMap')}</button>` : ''}
        </div>
        <p class="cut-caption" data-cut-caption="a"></p>
        <div class="cut-frame">
          <svg class="cut-svg" data-cut-svg="section" role="img" aria-label="${text('shield.cutSectionAlt')}">${defsHtml()}<g data-cut-side></g><g data-cut-faces></g><g data-cut-look="section"></g></svg>
          ${details ? grip('b', text('shield.cutGripB')) : ''}
        </div>
        <p class="cut-caption" data-cut-caption="b"></p>
        <div class="cut-frame">
          <svg class="cut-svg is-plan" data-cut-svg="plan" role="img" aria-label="${text('shield.cutPlanAlt')}"><g data-cut-world><g data-cut-plan></g><g data-cut-gaps></g></g><g data-cut-over></g><g data-cut-look="plan"></g></svg>
          ${grip('a', text('shield.cutGripA'))}
        </div>
      </div>
      <aside class="cut-panel" data-cut-panel aria-label="${text('shield.cutPanel')}">
        <div data-cut-read></div>
        <h4>${text('shield.cutSpots')}</h4>
        <ul class="cut-spots" data-cut-spots></ul>
        ${details ? `<h4>${text('shield.cutLayers')}</h4><ol data-cut-layers></ol>` : ''}
        <h4>${text('shield.cutLegend')}</h4>
        <ul class="cut-legend" data-cut-legend></ul>
      </aside>
      <div class="cut-status" role="status" data-cut-status></div>
    </div>`;
}

export function readingHtml(gap: AirGap | null, atSpot: boolean, model: CutModel, t: Translate): string {
  if (!gap) return `<div class="cut-read"><p>${escapeHtml(t('shield.cutBeside', { board: model.boardName }))}</p></div>`;
  const notes = modelNotes(gap, model, t);
  return `
    <div class="cut-read is-${gapTone(gap.gapUm)}">
      <h4>${escapeHtml(t(atSpot ? 'shield.cutGapHere' : 'shield.cutGapSmallest'))}</h4>
      <strong class="cut-value">${markModel(gapLength(gap.gapUm), gap.upper, gap.lower)}</strong>
      <p>${escapeHtml(gapNames(gap, model, t))}</p>
      <p>${escapeHtml(verdict(gap.gapUm, t))}</p>
      ${notes.length > 0 ? `<p class="cut-note">≈ ${escapeHtml(notes.join(' '))}</p>` : ''}
    </div>`;
}

export function spotsHtml(model: CutModel, t: Translate): string {
  if (model.spots.length === 0) return `<li class="cut-note">${escapeHtml(t('shield.cutNoSpots', { limit: heightText(TIGHT_LIMIT_UM) }))}</li>`;
  return model.spots
    .map(
      (s, i) => `<li><button type="button" class="cut-spot is-${gapTone(s.gapUm)}" data-cut-spot="${i}"><i aria-hidden="true"></i><span>${escapeHtml(spotNames(s, model))}</span><em>${markModel(gapLength(s.gapUm), s.upper, s.lower)}</em></button></li>`
    )
    .join('');
}

export function layersHtml(column: ReadonlyArray<ColumnLayer<ShieldSolid>>, model: CutModel, t: Translate): string {
  if (column.length === 0) return `<li class="cut-layer is-air"><i aria-hidden="true"></i><span>${escapeHtml(t('shield.cutNoLayers'))}</span></li>`;
  return column
    .map((layer, i) => ({ layer, isModel: [layer.solid, ...(layer.solid ? [] : [column[i - 1]?.solid, column[i + 1]?.solid])].some((o) => o && modelReason(o)) }))
    .filter(({ layer }) => layer.z1Um - layer.z0Um >= MIN_LAYER_UM)
    .map(({ layer: { solid, z0Um, z1Um }, isModel }) => {
      const surface = solid && surfaceOf(solid);
      const name = solid ? solidName(solid, model, t) : t('shield.cutAir');
      return `<li class="cut-layer ${surface ? surface.cls : 'is-air'}" ${surface ? surface.style : ''}><i aria-hidden="true"></i><span>${escapeHtml(name)}</span><em>${isModel ? '≈\u00a0' : ''}${thickness(z1Um - z0Um)}</em></li>`;
    })
    .join('');
}

export function legendHtml(model: CutModel, showMap: boolean, t: Translate): string {
  const row = (cls: string, text: string): string => `<li><i class="cut-key ${cls}" aria-hidden="true"></i><span>${escapeHtml(text)}</span></li>`;
  return [
    row('is-cut', t('shield.cutKeyCut')),
    row('is-shield', t('shield.cutKeyRest', { name: 'Shield' })),
    row('is-base', t('shield.cutKeyRest', { name: model.boardName })),
    `<li><b class="cut-key-sign" aria-hidden="true">≈</b><span>${escapeHtml(t('shield.cutKeyModel'))}</span></li>`,
    ...(showMap
      ? [
          row('is-map-err', t('shield.cutKeyOverlap')),
          row('is-map-warn', t('shield.cutBelow', { limit: heightText(CLOSE_LIMIT_UM) })),
          row('is-map-near', t('shield.cutBelow', { limit: heightText(TIGHT_LIMIT_UM) }))
        ]
      : [])
  ].join('');
}
