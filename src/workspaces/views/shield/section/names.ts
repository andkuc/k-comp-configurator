// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Words of the Section View (#163): What a Solid Is Called, Lengths, and Which Heights Are Only Model Values
import { SOLDER_JOINT_UM, TOUCH_UM, formatShieldCoordValue, type AirGap, type CutAxis, type CutStop, type ShieldSolid, type ShieldUnit, type TightSpot } from '../../../../core/shield';
import type { WorkspaceContext } from '../../../types';
import { CLOSE_LIMIT_UM, type CutModel } from './model';

type Translate = WorkspaceContext['t'];

/** Below this, a thickness reads better in µm. */
const THIN_UM = 100;

/** Without zeros behind the point, and with a real minus sign. */
const trimmed = (value: number, digits: number): string => String(+value.toFixed(digits) || 0).replace('-', '−');

/** Heights are in mm like in the findings of the pre-flight check, whatever unit the grid has. */
export function heightText(um: number): string {
  return `${trimmed(um / 1000, 2)}\u00a0mm`;
}

export function gapLength(um: number): string {
  return heightText(Math.abs(um) <= TOUCH_UM ? 0 : um);
}

export function thickness(um: number): string {
  return um < THIN_UM ? `${trimmed(um, 0)}\u00a0µm` : `${trimmed(um / 1000, 2)}\u00a0mm`;
}

/** Position of the line as the 2D view shows it for the pointer. */
export function positionText(axis: CutAxis, atUm: number, unit: ShieldUnit): string {
  return `${axis === 'x' ? 'Y' : 'X'}\u00a0${formatShieldCoordValue(Math.round(atUm), unit)}\u00a0${unit}`;
}

export type GapTone = 'err' | 'warn' | 'ok';

export function gapTone(gapUm: number): GapTone {
  if (gapUm < -TOUCH_UM) return 'err';
  return gapUm < CLOSE_LIMIT_UM ? 'warn' : 'ok';
}

export function verdict(gapUm: number, t: Translate): string {
  if (gapUm < -TOUCH_UM) return t('shield.cutOverlap');
  if (gapUm <= TOUCH_UM) return t('shield.cutTouch');
  return t(gapUm < CLOSE_LIMIT_UM ? 'shield.cutClose' : 'shield.cutFree');
}

/** Bodies on the base board have no measured height yet (#101), and how far a lead sticks out is assumed. */
export function modelReason(o: ShieldSolid): 'height' | 'lead' | null {
  if (o.board === 'base' && o.kind === 'body') return 'height';
  return o.kind === 'lead' || o.kind === 'joint' ? 'lead' : null;
}

/** `≈` marks every length that depends on a model value. */
export function markModel(text: string, ...ends: ReadonlyArray<ShieldSolid | null | undefined>): string {
  return ends.some((o) => o && modelReason(o)) ? `≈\u00a0${text}` : text;
}

export function modelNotes(gap: AirGap, model: CutModel, t: Translate): string[] {
  const ends = [gap.upper, gap.lower];
  const tall = ends.find((o) => modelReason(o) === 'height');
  return [
    ...(tall ? [t('shield.cutModelHeight', { name: model.partOf(tall)?.title ?? '' })] : []),
    ...(ends.some((o) => modelReason(o) === 'lead') ? [t('shield.cutModelLead', { length: heightText(SOLDER_JOINT_UM.leadDepth) })] : [])
  ];
}

export function solidName(o: ShieldSolid, model: CutModel, t: Translate): string {
  const part = model.partOf(o);
  const pin = `${part?.name ?? ''}${o.padName ? `.${o.padName}` : ''}`;
  switch (o.kind) {
    case 'board':
      return t('shield.cutNameBoard', { name: part?.name ?? '' });
    case 'copper':
      return t('shield.cutNameCopper', { layer: o.layer ?? '', net: model.netLabel(o.netId) }).trim();
    case 'plating':
      return t('shield.cutNamePlating');
    case 'fill':
      return t('shield.cutNameSolder', { name: o.refDes ? `${o.refDes}.${o.padName}` : '' }).trim();
    case 'joint':
      return t('shield.cutNameSolder', { name: pin });
    case 'lead':
      return t('shield.cutNameLead', { name: pin });
    case 'contact':
      return t('shield.cutNamePin', { name: pin });
    case 'housing':
      return t('shield.cutNameHeader', { name: part?.name ?? '' });
    default:
      return part?.title ?? o.label ?? '';
  }
}

export function gapNames(gap: Pick<AirGap, 'upper' | 'lower'>, model: CutModel, t: Translate): string {
  return `${solidName(gap.upper, model, t)} ↔ ${solidName(gap.lower, model, t)}`;
}

/** A tight spot is about whole parts: "R1 ↔ C11_S (47µ)", or "Shield ↔ …" for the bare board with its copper. */
export function spotNames(spot: TightSpot, model: CutModel): string {
  const nameOf = (o: ShieldSolid): string => {
    const part = model.partOf(o);
    if (!part) return o.board === 'shield' ? 'Shield' : model.boardName;
    return o.board === 'base' ? part.title : part.name;
  };
  return `${nameOf(spot.upper)} ↔ ${nameOf(spot.lower)}`;
}

/** What is on a stop: its tight spots first, otherwise the rows of pins and the vias. */
export function stopName(stop: CutStop, model: CutModel): string {
  if (stop.spots.length > 0) return stop.spots.map((s) => spotNames(s, model)).join(', ');
  const rows = stop.partIds.map((id) => model.parts.find((p) => p.id === id)?.name ?? '');
  const vias = stop.viaNetIds.map((id) => `Via ${model.netLabel(id)}`);
  return [...rows, ...vias].filter(Boolean).join(', ');
}
