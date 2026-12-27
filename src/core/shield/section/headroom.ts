// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Room Between the Two Boards: the Smallest Gap Above Each Part, Exact, With Its Place, and the Way Beside It (µm, 100% DOM-Free)
import type { PointUm } from '../../../types';
import { plansOverlap } from '../body-geom';
import { floatsAbove, hangsDown, type TightSpot } from './air-gap';
import { centroidOf, commonOutline, nearestOn, ringOf, type Ring } from './convex-rings';
import { alongLog, logDirection } from './lying-round';
import { fullOutline, heightsAt } from './plan';
import { solidBoundsUm } from './section';
import type { ShieldSectionScene, ShieldSolid } from './solids';

/** Way from the edge of an overlap into it, so that a cut through the place hits both solids. */
const INSIDE_UM = 2;
/** Solids that share less than this in one direction only touch, as for the bounding boxes of the other bodies. */
const TOUCH_OVERLAP_UM = 100;

/** Outline seen from above, without holes. */
const outlineOf = (o: ShieldSolid): Ring => ringOf(fullOutline(o));

/** Where two solids are in each other, seen from above: the middle of what they share. Null when they only touch. */
export function sharedPlace(a: ShieldSolid, b: ShieldSolid): PointUm | null {
  if (Math.min(a.z1Um, b.z1Um) - Math.max(a.z0Um, b.z0Um) <= TOUCH_OVERLAP_UM) return null;
  const common = plansOverlap(solidBoundsUm(a), solidBoundsUm(b)) ? commonOutline(outlineOf(a), outlineOf(b)) : [];
  if (common.length === 0) return null;
  const sizeOf = (values: number[]): number => Math.max(...values) - Math.min(...values);
  if (Math.min(sizeOf(common.map((p) => p.xUm)), sizeOf(common.map((p) => p.yUm))) <= TOUCH_OVERLAP_UM) return null;
  const middle = centroidOf(common);
  return { xUm: Math.round(middle.xUm), yUm: Math.round(middle.yUm) };
}

/** How two solids lie to each other seen from above: they share a place, or there is a way between them. `at` is its middle. */
export interface PlanWay {
  readonly isShared: boolean;
  readonly wayUm: number;
  readonly at: PointUm;
}

export function planWay(a: ShieldSolid, b: ShieldSolid): PlanWay {
  const [one, other] = [outlineOf(a), outlineOf(b)];
  const rounded = (p: PointUm): PointUm => ({ xUm: Math.round(p.xUm), yUm: Math.round(p.yUm) });
  const common = commonOutline(one, other);
  if (common.length > 0) return { isShared: true, wayUm: 0, at: rounded(centroidOf(common)) };
  // The shortest way between two convex outlines begins or ends at a corner
  let best = { wayUm: Infinity, at: one[0] };
  const pairs = [...one.map((p) => [p, nearestOn(other, p)]), ...other.map((p) => [p, nearestOn(one, p)])];
  for (const [p, q] of pairs) {
    const wayUm = Math.hypot(p.xUm - q.xUm, p.yUm - q.yUm);
    if (wayUm < best.wayUm) best = { wayUm, at: { xUm: (p.xUm + q.xUm) / 2, yUm: (p.yUm + q.yUm) / 2 } };
  }
  return { isShared: false, wayUm: best.wayUm, at: rounded(best.at) };
}

/**
 * Places of an overlap at which the solid can be highest: anywhere for a flat top, so its middle comes first, and next to
 * the axis for a cone or a lying cylinder. The corners help where a hole takes the other places away.
 */
function placesIn(common: Ring, o: ShieldSolid): PointUm[] {
  const middle = centroidOf(common);
  const inwards = (p: PointUm): PointUm => {
    const away = Math.hypot(middle.xUm - p.xUm, middle.yUm - p.yUm);
    const way = away > INSIDE_UM ? INSIDE_UM / away : 1;
    return { xUm: p.xUm + way * (middle.xUm - p.xUm), yUm: p.yUm + way * (middle.yUm - p.yUm) };
  };
  const axis: PointUm[] = [];
  if (o.shape === 'post' || o.shape === 'cone') axis.push(o);
  if (o.shape === 'log') {
    const [[way], [ux, uy]] = [alongLog(o, middle.xUm, middle.yUm), logDirection(o)];
    axis.push({ xUm: o.xUm + way * ux, yUm: o.yUm + way * uy });
  }
  return [middle, ...axis, ...axis.map((p) => inwards(nearestOn(common, p))), ...common.map(inwards)].map((p) => ({
    xUm: Math.round(p.xUm),
    yUm: Math.round(p.yUm)
  }));
}

type Reach = { readonly solid: ShieldSolid; readonly zUm: number };

/** The lowest underside, or the highest top, of these solids at a place. */
function extremeOf(solids: ReadonlyArray<ShieldSolid>, p: PointUm, side: 'underside' | 'top'): Reach | null {
  let best: Reach | null = null;
  for (const solid of solids) {
    const h = heightsAt(solid, p.xUm, p.yUm);
    if (!h) continue;
    const zUm = side === 'top' ? h[1] : h[0];
    if (!best || (side === 'top' ? zUm > best.zUm : zUm < best.zUm)) best = { solid, zUm };
  }
  return best;
}

/** What hangs below the upper board, and the board itself. */
export function hangingSolids(scene: ShieldSectionScene): ShieldSolid[] {
  return scene.solids.filter((o) => hangsDown(o, scene));
}

/** Places at which a solid of a part can come closest to what hangs above, the likely ones first. */
function* placesBelow(o: ShieldSolid, standing: ReadonlyArray<ShieldSolid>, hanging: ReadonlyArray<ShieldSolid>, floats: boolean): Generator<PointUm> {
  const outline = outlineOf(o);
  for (const above of hanging) {
    if (!plansOverlap(solidBoundsUm(above), solidBoundsUm(o))) continue;
    const below = commonOutline(outlineOf(above), outline);
    if (below.length === 0) continue;
    if (!floats) yield* placesIn(below, o);
    for (const s of floats ? standing : []) {
      const common = plansOverlap(solidBoundsUm(s), solidBoundsUm(o)) ? commonOutline(below, outlineOf(s)) : [];
      if (common.length > 0) yield* placesIn(common, o);
    }
  }
}

/**
 * Smallest gap between the solids of one part and what hangs above them, or null when there is none below `limitUm`. What
 * begins above the upper board counts only where the part also stands below it, like the lever of a joystick on its board;
 * the head of a sensor that reaches over the edge from beside does not. On a plug-in Shield the part of the base board stands
 * and the part of the Shield hangs.
 */
export function findPartHeadroom(
  own: ReadonlyArray<ShieldSolid>,
  hanging: ReadonlyArray<ShieldSolid>,
  scene: Pick<ShieldSectionScene, 'upperBoard' | 'upperTopUm'>,
  limitUm: number
): TightSpot | null {
  const lowestUm = Math.min(...hanging.map((o) => o.z0Um));
  const standing = own.filter((o) => !floatsAbove(o, scene));
  let best: TightSpot | null = null;
  // The tallest first: once a gap is found, only taller solids can have a smaller one
  for (const o of [...own].sort((a, b) => b.z1Um - a.z1Um)) {
    const possibleUm = lowestUm - o.z1Um;
    if (possibleUm >= (best?.gapUm ?? limitUm)) break;
    for (const p of placesBelow(o, standing, hanging, floatsAbove(o, scene))) {
      const [upper, lower] = [extremeOf(hanging, p, 'underside'), extremeOf(own, p, 'top')];
      if (!upper || !lower || !standing.some((s) => heightsAt(s, p.xUm, p.yUm))) continue;
      const gapUm = upper.zUm - lower.zUm;
      if (gapUm < (best?.gapUm ?? limitUm)) best = { ...p, gapUm, upper: upper.solid, lower: lower.solid };
      if (best && best.gapUm <= possibleUm) return best;
    }
  }
  return best;
}

/** Solids of each part of the Shield, without the headers that join the two boards and without copper. */
export function solidsByPart(scene: ShieldSectionScene): Map<string, ShieldSolid[]> {
  const parts = new Map<string, ShieldSolid[]>();
  for (const o of scene.solids) {
    if (o.mating || o.board !== 'shield' || o.kind === 'board' || o.kind === 'copper' || o.kind === 'plating' || o.kind === 'fill') continue;
    const known = parts.get(o.ownerId);
    if (known) known.push(o);
    else parts.set(o.ownerId, [o]);
  }
  return parts;
}

/**
 * The counterpart of `findTightSpots` for a carrier, whose own parts stand below the upper board: every part closer than
 * `limitUm`, tightest first. It needs no grid, so nothing is too narrow for it, and parts that lie over each other are all
 * in the list. Empty for a plug-in Shield.
 */
export function findHeadroomSpots(scene: ShieldSectionScene, limitUm: number): TightSpot[] {
  if (scene.upperBoard !== 'base') return [];
  const hanging = hangingSolids(scene);
  return [...solidsByPart(scene).values()]
    .flatMap((own) => findPartHeadroom(own, hanging, scene, limitUm) ?? [])
    .sort((a, b) => a.gapUm - b.gapUm);
}
