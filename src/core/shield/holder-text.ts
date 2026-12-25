// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Words of the battery holder: measures with their letters, sources, sizes and what is wrong or missing
import { formatNumber } from '../hardware';
import { checkBatteryHolder, type HolderProblem } from './battery-holder';
import { t } from '../../i18n/index';
import type { BatteryHolder, HolderGap, HolderLayout, HolderValueSource } from '../../types';

/** One letter per measure, the same in the drawing and beside its field. */
export const HOLDER_LETTERS = { length: 'A', width: 'B', height: 'C', distance: 'D', diameter: 'E', edge: 'F', across: 'G' } as const;
export type HolderMeasureId = keyof typeof HOLDER_LETTERS;

export const formatMm = (mm: number): string => formatNumber(mm, 0, 2);
export const measureName = (id: HolderMeasureId): string => `${HOLDER_LETTERS[id]} · ${t(`holder.${id}`)}`;

const SOURCE_KEYS = { measured: 'holder.srcMeasured', datasheet: 'holder.srcDatasheet', computed: 'holder.srcComputed' } as const;
export const sourceName = (source: HolderValueSource): string => t(SOURCE_KEYS[source]);

export const holderSizeText = (h: BatteryHolder): string => `${[h.length, h.width, h.height].map((v) => formatMm(v.mm)).join(' × ')} mm`;

export function layoutName({ columns, layers, inLine }: HolderLayout): string {
  return [
    t('holder.sideBySide', { count: columns }),
    ...(inLine === 2 ? [t('holder.twoInLine')] : []),
    ...(layers === 2 ? [t('holder.twoLayers')] : [])
  ].join(', ');
}

function gapName(gap: HolderGap): string {
  if (gap === 'pattern') return t('holder.needPattern');
  if (gap === 'points') return t('holder.needPoints');
  if (gap === 'pins') return t('holder.needPins');
  return measureName(gap);
}

/** What the chosen mounting still needs, or an empty string. */
export const missingText = (h: BatteryHolder): string =>
  h.gaps.length > 0 ? t('holder.missing', { list: h.gaps.map(gapName).sort().join(', ') }) : '';

function problemText(p: HolderProblem): string {
  if (p.kind === 'hole-outside') return t('holder.holeOutside', { n: p.hole });
  const field = measureName(p.field);
  return p.kind === 'cells-do-not-fit'
    ? t('holder.tooSmall', { field, mm: formatMm(p.needsMm) })
    : t('holder.offRule', { field, mm: formatMm(p.mm), rule: formatMm(p.ruleMm) });
}

export const holderProblems = (h: BatteryHolder): string[] => checkBatteryHolder(h).map(problemText);
