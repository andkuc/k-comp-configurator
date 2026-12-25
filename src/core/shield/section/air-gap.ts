// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Air Between the Two Boards: the Smallest Gap of a Cut, a Height Map & Its Tight Spots (µm, 100% DOM-Free)
import type { IntUm, PointUm, ShieldOutlineRectUm } from '../../../types';
import { plansOverlap } from '../body-geom';
import { commonLabel } from '../underside-clearance';
import { makeCutLine, type Interval } from './intervals';
import { heightsAbove, heightsAt as solidHeightsAt } from './plan';
import { solidBoundsUm, uprightIntervals, type SectionFace } from './section';
import type { ShieldSectionScene, ShieldSolid } from './solids';

/** Two gaps closer than this are the same. */
const SAME_UM = 1e-3;
/** Two surfaces that lie on each other in the model. Copper alone makes 35 µm, and no height is known that well. */
export const TOUCH_UM = 50;
/** Way to each side of a spot that belongs to it. */
const NEAR_SPOT_UM = 600;
const GRID_UM: IntUm = 500;

/**
 * Smallest gap of a cut: straight up from the highest solid of the lower board to the lowest one of the upper board.
 * Negative when they overlap. The headers that join the boards do not count.
 */
export interface AirGap {
  readonly gapUm: number;
  /** Place on the cut line. */
  readonly sUm: number;
  readonly zLowerUm: number;
  readonly zUpperUm: number;
  readonly lower: ShieldSolid;
  readonly upper: ShieldSolid;
}

type Sides = Pick<ShieldSectionScene, 'upperBoard' | 'upperBottomUm' | 'upperTopUm'>;

/** Hangs on the upper board: its underside and everything that reaches below it. */
export function hangsDown(o: ShieldSolid, sides: Sides): boolean {
  return !o.mating && o.board === sides.upperBoard && o.z0Um < sides.upperBottomUm + SAME_UM;
}

export function standsBelow(o: ShieldSolid, sides: Sides): boolean {
  return !o.mating && o.board !== sides.upperBoard;
}

/**
 * Belongs to a part on a carrier, but begins above the board that stands on it. Beside that board a sensor may reach over
 * its edge, so this counts only where the same part also stands below it. Parts of a base board have no common owner.
 */
export function floatsAbove(o: ShieldSolid, sides: Pick<Sides, 'upperBoard' | 'upperTopUm'>): boolean {
  return sides.upperBoard === 'base' && o.board === 'shield' && o.z0Um > sides.upperTopUm - SAME_UM;
}

/** Without what only floats above the upper board between two edges of a cut. */
function withoutFloating(faces: ReadonlyArray<SectionFace<ShieldSolid>>, sides: Sides): ReadonlyArray<SectionFace<ShieldSolid>> {
  if (!faces.some((f) => floatsAbove(f.solid, sides))) return faces;
  const standing = new Set(faces.filter((f) => !floatsAbove(f.solid, sides)).map((f) => f.solid.ownerId));
  return faces.filter((f) => standing.has(f.solid.ownerId));
}

/** Lowest and highest point of a face at `s`, which must lie on it. */
function heightsAt(face: SectionFace, sUm: number): Interval {
  if (!face.outline) return [face.z0Um, face.z1Um];
  let low = Infinity;
  let high = -Infinity;
  let [a, za] = face.outline[face.outline.length - 1];
  for (const [b, zb] of face.outline) {
    if (a !== b && (sUm - a) * (sUm - b) <= 0) {
      const z = za + ((zb - za) * (sUm - a)) / (b - a);
      low = Math.min(low, z);
      high = Math.max(high, z);
    }
    [a, za] = [b, zb];
  }
  return low <= high ? [low, high] : [face.z0Um, face.z1Um];
}

/** The face that reaches lowest (or highest) at `s`. */
function extremeAt(faces: ReadonlyArray<SectionFace<ShieldSolid>>, sUm: number, side: 'low' | 'high'): { zUm: number; solid: ShieldSolid } | null {
  const sign = side === 'low' ? 1 : -1;
  let best: { zUm: number; solid: ShieldSolid } | null = null;
  for (const f of faces) {
    const zUm = heightsAt(f, sUm)[side === 'low' ? 0 : 1];
    if (!best || sign * zUm < sign * best.zUm - SAME_UM) best = { zUm, solid: f.solid };
  }
  return best;
}

/** Smallest gap along a cut, exact between all edges of the faces. With `nearUm` only around this place of the line. */
export function computeGapAlongCut(faces: ReadonlyArray<SectionFace<ShieldSolid>>, sides: Sides, nearUm?: number): AirGap | null {
  const [from, to] = nearUm === undefined ? [-Infinity, Infinity] : [nearUm - NEAR_SPOT_UM, nearUm + NEAR_SPOT_UM];
  const inRange = faces.filter((f) => f.s1Um > from && f.s0Um < to);
  const hanging = inRange.filter((f) => hangsDown(f.solid, sides));
  const standing = inRange.filter((f) => standsBelow(f.solid, sides));
  const edges = [...hanging, ...standing].flatMap((f) => [f.s0Um, f.s1Um, ...(f.outline ?? []).map((p) => p[0])]);
  if (nearUm !== undefined) edges.push(from, to);
  const stops = [...new Set(edges)].filter((s) => s >= from && s <= to).sort((a, b) => a - b);

  let best: AirGap | null = null;
  for (let i = 0; i + 1 < stops.length; i++) {
    const [a, b] = [stops[i], stops[i + 1]];
    if (b - a < SAME_UM) continue;
    const covers = (f: SectionFace): boolean => f.s0Um <= a + SAME_UM && f.s1Um >= b - SAME_UM;
    const [above, below] = [hanging.filter(covers), withoutFloating(standing.filter(covers), sides)];
    if (above.length === 0 || below.length === 0) continue;
    // All edges between a and b are straight, so the smallest gap is at one end; the middle is the better place for flat ones
    for (const sUm of [(a + b) / 2, a, b]) {
      const upper = extremeAt(above, sUm, 'low')!;
      const lower = extremeAt(below, sUm, 'high')!;
      const gapUm = upper.zUm - lower.zUm;
      if (best && gapUm >= best.gapUm - SAME_UM) continue;
      best = { gapUm, sUm, zLowerUm: lower.zUm, zUpperUm: upper.zUm, lower: lower.solid, upper: upper.solid };
    }
  }
  return best;
}

/**
 * Heights of both sides on a grid over the Shield, read at the middle of each cell. Cells without a partner have an
 * infinite gap. An overlap narrower than half a cell can fall between two middles, such as a pin just under the edge.
 */
export interface AirGapMap {
  readonly originUm: PointUm;
  readonly cellUm: IntUm;
  readonly columns: number;
  readonly rows: number;
  /** Lowest point of the upper board and highest point of the lower board, row by row. */
  readonly upperZUm: Float32Array;
  readonly lowerZUm: Float32Array;
  readonly upperSolids: ReadonlyArray<ShieldSolid | undefined>;
  readonly lowerSolids: ReadonlyArray<ShieldSolid | undefined>;
}

export function gapAtCellUm(map: AirGapMap, column: number, row: number): number {
  const cell = row * map.columns + column;
  return map.upperZUm[cell] - map.lowerZUm[cell];
}

export function buildAirGapMap(scene: ShieldSectionScene): AirGapMap {
  const { minX, minY, maxX, maxY } = scene.shieldBoundsUm;
  const columns = Math.max(1, Math.ceil((maxX - minX) / GRID_UM));
  const rows = Math.max(1, Math.ceil((maxY - minY) / GRID_UM));
  const upperZUm = new Float32Array(columns * rows).fill(Infinity);
  const lowerZUm = new Float32Array(columns * rows).fill(-Infinity);
  const upperSolids: Array<ShieldSolid | undefined> = new Array(columns * rows);
  const lowerSolids: Array<ShieldSolid | undefined> = new Array(columns * rows);
  const put = (o: ShieldSolid, hangs: boolean, cell: number, [z0, z1]: Interval): void => {
    if (hangs && z0 < upperZUm[cell]) {
      upperZUm[cell] = z0;
      upperSolids[cell] = o;
    } else if (!hangs && z1 > lowerZUm[cell]) {
      lowerZUm[cell] = z1;
      lowerSolids[cell] = o;
    }
  };

  /** The other solids of a part, to see whether it also stands below the place where one floats above the upper board. */
  const standingOf = (o: ShieldSolid): ShieldSolid[] => scene.solids.filter((s) => s.ownerId === o.ownerId && standsBelow(s, scene) && !floatsAbove(s, scene));
  for (const o of scene.solids) {
    const hangs = hangsDown(o, scene);
    if (!hangs && !standsBelow(o, scene)) continue;
    const standing = !hangs && floatsAbove(o, scene) ? standingOf(o) : null;
    const b = solidBoundsUm(o);
    // Half the diagonal of a cell always reaches a cell centre
    const growUm = Math.max(0, GRID_UM / Math.SQRT2 - Math.min(b.maxX - b.minX, b.maxY - b.minY) / 2);
    const first = Math.max(0, Math.floor((b.minX - growUm - minX) / GRID_UM));
    const last = Math.min(columns - 1, Math.floor((b.maxX + growUm - minX) / GRID_UM));
    for (let row = Math.max(0, Math.floor((b.minY - growUm - minY) / GRID_UM)); row < rows; row++) {
      const y = minY + (row + 0.5) * GRID_UM;
      if (y > b.maxY + growUm) break;
      if (o.shape === 'plate') {
        const line = makeCutLine({ xUm: minX, yUm: y }, { xUm: minX + columns * GRID_UM, yUm: y });
        for (const [from, to] of uprightIntervals(line, o)) {
          for (let i = Math.max(0, Math.ceil(from / GRID_UM - 0.5)); i < columns && (i + 0.5) * GRID_UM <= to; i++) {
            put(o, hangs, row * columns + i, [o.z0Um, o.z1Um]);
          }
        }
        continue;
      }
      for (let i = first; i <= last; i++) {
        const x = minX + (i + 0.5) * GRID_UM;
        const heights = heightsAbove(o, x, y, growUm);
        if (heights && (!standing || standing.some((s) => solidHeightsAt(s, x, y)))) put(o, hangs, row * columns + i, heights);
      }
    }
  }
  return { originUm: { xUm: minX, yUm: minY }, cellUm: GRID_UM, columns, rows, upperZUm, lowerZUm, upperSolids, lowerSolids };
}

/** Place where something of the upper board comes close to something of the lower one. */
export interface TightSpot extends PointUm {
  readonly gapUm: number;
  readonly upper: ShieldSolid;
  readonly lower: ShieldSolid;
  /** Name of the lower part, common to all the bodies it is made of. */
  readonly lowerLabel?: string;
}

interface SpotDraft {
  gapUm: number;
  readonly key: string;
  readonly plans: ShieldOutlineRectUm[];
  readonly labels: string[];
  upper: ShieldSolid;
  lower: ShieldSolid;
  cells: PointUm[];
}

/** Who a tight spot is about: a part with its leads and joints, a wire via, or the bare board with its copper. */
function spotOwner(o: ShieldSolid): string {
  return o.kind === 'board' || o.kind === 'copper' || o.kind === 'plating' || o.kind === 'fill' ? 'board' : o.ownerId;
}

function centreOf(o: ShieldSolid): PointUm | null {
  return 'xUm' in o ? { xUm: o.xUm, yUm: o.yUm } : null;
}

function placeSpot(d: SpotDraft): PointUm {
  // The axis of the lead, or of a round part below the bare board; otherwise the cell in the middle of the tight area
  const own = (spotOwner(d.upper) !== 'board' ? centreOf(d.upper) : null) ?? (d.lower.shape === 'post' ? centreOf(d.lower) : null);
  if (own) return own;
  const mean = (pick: (p: PointUm) => number): number => d.cells.reduce((sum, p) => sum + pick(p), 0) / d.cells.length;
  const [x, y] = [mean((p) => p.xUm), mean((p) => p.yUm)];
  const away = (p: PointUm): number => Math.hypot(p.xUm - x, p.yUm - y);
  return d.cells.reduce((best, p) => (away(p) < away(best) ? p : best));
}

/**
 * Everything below a plug-in Shield closer than `limitUm`, tightest first: one entry for each owner above and part below, with
 * its worst gap. For a carrier use `findHeadroomSpots`: here two parts that lie over each other count as one.
 */
export function findTightSpots(map: AirGapMap, limitUm: number): TightSpot[] {
  const drafts = new Map<string, SpotDraft>();
  for (let row = 0; row < map.rows; row++) {
    for (let column = 0; column < map.columns; column++) {
      const cell = row * map.columns + column;
      const gapUm = gapAtCellUm(map, column, row);
      const [upper, lower] = [map.upperSolids[cell], map.lowerSolids[cell]];
      if (!(gapUm < limitUm) || !upper || !lower) continue;
      const at = { xUm: map.originUm.xUm + (column + 0.5) * map.cellUm, yUm: map.originUm.yUm + (row + 0.5) * map.cellUm };
      const key = `${spotOwner(upper)}|${lower.ownerId}`;
      const known = drafts.get(key);
      if (!known) {
        const labels = lower.label ? [lower.label] : [];
        drafts.set(key, { key: spotOwner(upper), gapUm, upper, lower, cells: [at], plans: [solidBoundsUm(lower)], labels });
      } else if (gapUm < known.gapUm - SAME_UM) Object.assign(known, { gapUm, upper, lower, cells: [at] });
      else if (gapUm < known.gapUm + SAME_UM) known.cells.push(at);
    }
  }
  // A component of several bodies counts once
  const merged: SpotDraft[] = [];
  for (const d of [...drafts.values()].sort((a, b) => a.gapUm - b.gapUm)) {
    const same = merged.find((m) => m.key === d.key && m.lower.kind === d.lower.kind && m.plans.some((p) => plansOverlap(p, d.plans[0])));
    if (!same) merged.push(d);
    else {
      same.plans.push(...d.plans);
      same.labels.push(...d.labels);
    }
  }
  return merged.map((d) => ({
    ...placeSpot(d),
    gapUm: d.gapUm,
    upper: d.upper,
    lower: d.lower,
    ...(d.labels.length > 0 ? { lowerLabel: commonLabel(d.labels) } : {})
  }));
}
