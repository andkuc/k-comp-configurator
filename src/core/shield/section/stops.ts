// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Places Worth a Stop While a Cut Moves Through a Shield Stack: Tight Spots, Pin Rows & Vias, and the Heights of the Plan (µm, 100% DOM-Free)
import type { PointUm, ShieldVia } from '../../../types';
import type { ResolvedPad } from '../routing/geom';
import { SOLDER_JOINT_UM } from '../underside-clearance';
import type { TightSpot } from './air-gap';
import type { Interval } from './intervals';
import type { ShieldSectionScene, ShieldSolid } from './solids';

/** Direction of the cut line seen from above: along x (across the boards) or along y (lengthwise). */
export type CutAxis = 'x' | 'y';

/** The line can leave the Shield by this much on each side. */
const BESIDE_SHIELD_UM = 2_000;
/** Stops closer together than this are one. */
const SAME_STOP_UM = 450;
/** Pads of a row turned by a hair still count as a row. */
const ROW_UM = 10;

export interface CutStop {
  /** Position of the line: y for a cut along x, x for a cut along y. */
  readonly atUm: number;
  readonly spots: ReadonlyArray<TightSpot>;
  /** Parts with all their pins on this line. */
  readonly partIds: ReadonlyArray<string>;
  /** Nets of the vias on this line. */
  readonly viaNetIds: ReadonlyArray<string>;
}

/** Position of the line through a place, and the way along the line to it. */
export function placeOnCut(p: PointUm, axis: CutAxis): { readonly atUm: number; readonly alongUm: number } {
  return axis === 'x' ? { atUm: p.yUm, alongUm: p.xUm } : { atUm: p.xUm, alongUm: p.yUm };
}

/** How far the line goes: over the Shield and a little beyond its edges, where it only stays visible in grey. */
export function cutRangeUm(scene: Pick<ShieldSectionScene, 'shieldBoundsUm'>, axis: CutAxis): Interval {
  const b = scene.shieldBoundsUm;
  return axis === 'x' ? [b.minY - BESIDE_SHIELD_UM, b.maxY + BESIDE_SHIELD_UM] : [b.minX - BESIDE_SHIELD_UM, b.maxX + BESIDE_SHIELD_UM];
}

/** All stops of one direction in the order of their position. Tight spots come first, so a stop has their exact place. */
export function findCutStops(
  input: { readonly spots: ReadonlyArray<TightSpot>; readonly pads: ReadonlyArray<ResolvedPad>; readonly vias: ReadonlyArray<ShieldVia> },
  axis: CutAxis
): CutStop[] {
  const stops: Array<{ atUm: number; spots: TightSpot[]; partIds: string[]; viaNetIds: string[] }> = [];
  const stopAt = (p: PointUm): (typeof stops)[number] => {
    const { atUm } = placeOnCut(p, axis);
    let stop = stops.find((s) => Math.abs(s.atUm - atUm) < SAME_STOP_UM);
    if (!stop) stops.push((stop = { atUm, spots: [], partIds: [], viaNetIds: [] }));
    return stop;
  };
  for (const spot of input.spots) stopAt(spot).spots.push(spot);
  const rows = new Map<string, ResolvedPad[]>();
  for (const pad of input.pads) {
    if (pad.kind === 'tht') rows.set(pad.partId, [...(rows.get(pad.partId) ?? []), pad]);
  }
  for (const [partId, row] of rows) {
    const at = placeOnCut(row[0], axis).atUm;
    if (row.every((p) => Math.abs(placeOnCut(p, axis).atUm - at) < ROW_UM)) stopAt(row[0]).partIds.push(partId);
  }
  for (const via of input.vias) {
    const { viaNetIds } = stopAt(via);
    if (!viaNetIds.includes(via.netId)) viaNetIds.push(via.netId);
  }
  return stops.sort((a, b) => a.atUm - b.atUm);
}

export type PlanLevelId =
  /** Above everything: the plain view from the top. */
  | 'top'
  | 'module-boards'
  | 'base-parts'
  | 'shield-parts'
  | 'copper-top'
  | 'shield-board'
  | 'copper-bottom'
  | 'lead-tips'
  | 'header-pins'
  | 'header-sockets'
  | 'base-board';

export interface PlanLevel {
  readonly id: PlanLevelId;
  readonly zUm: number;
}

/** Height above a board that cuts through the parts on it. */
const THROUGH_PARTS_UM = 1_500;
/** A module board that lies flat, not an upright one. */
const FLAT_BOARD_UM = 3_000;

const middleOf = (o: ShieldSolid): number => (o.z0Um + o.z1Um) / 2;

/** The heights worth a stop, from the top down; only those that exist in this stack. `topUm` lies above everything. */
export function findPlanLevels(scene: ShieldSectionScene, topUm: number): PlanLevel[] {
  const board = (which: ShieldSolid['board']): ShieldSolid => scene.solids.find((o) => o.kind === 'board' && o.board === which)!;
  const [shield, base] = [board('shield'), board('base')];
  const levels: PlanLevel[] = [{ id: 'top', zUm: topUm }];
  const add = (id: PlanLevelId, zUm: number | undefined): void => {
    if (zUm !== undefined) levels.push({ id, zUm });
  };
  /** Middle of the first solid of this kind. */
  const middle = (test: (o: ShieldSolid) => boolean): number | undefined => {
    const found = scene.solids.find(test);
    return found && middleOf(found);
  };

  const flat = scene.solids.filter((o) => o.kind === 'module-board' && o.z1Um - o.z0Um < FLAT_BOARD_UM).map(middleOf);
  const count = (z: number): number => flat.filter((v) => Math.abs(v - z) < 1).length;
  add('module-boards', flat.reduce<number | undefined>((best, z) => (best === undefined || count(z) > count(best) ? z : best), undefined));
  if (scene.upperBoard === 'base') add('base-parts', base.z1Um + THROUGH_PARTS_UM);
  add('shield-parts', shield.z1Um + THROUGH_PARTS_UM);
  add('copper-top', middle((o) => o.kind === 'copper' && o.layer === 'F.Cu'));
  add('shield-board', middleOf(shield));
  add('copper-bottom', middle((o) => o.kind === 'copper' && o.layer === 'B.Cu'));
  // Between the end of the solder and the end of the lead
  add('lead-tips', shield.z0Um - (Math.min(SOLDER_JOINT_UM.coneHeight, SOLDER_JOINT_UM.leadDepth) + SOLDER_JOINT_UM.leadDepth) / 2);
  add('header-pins', middle((o) => o.kind === 'housing' && !!o.mating && o.board === scene.upperBoard));
  add('header-sockets', middle((o) => o.kind === 'housing' && !!o.mating && o.board !== scene.upperBoard));
  add('base-board', middleOf(base));
  return levels.sort((a, b) => b.zUm - a.zUm);
}
