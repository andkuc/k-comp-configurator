// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Side View of a Stack of Solids: What Stays Visible in Grey Behind a Cut (µm, 100% DOM-Free, Knows Nothing About Shields)
import type { PointUm } from '../../../types';
import { barMiddle, type Interval } from './intervals';
import { logOutlineAt, logRadiusUm, turnedLogSilhouette } from './lying-round';
import { coneRadiusAtUm, solidBoundsUm } from './section';
import type { SectionPoint, SectionSolid } from './shapes';

/** Pieces of a strip lie next to each other with less than this between them. */
const STRIP_GAP_UM = 100;

/** Outline of a solid seen from the side: the rectangle, a circle that fills it, or the `outline` inside it (cones, turned round parts). */
export interface Silhouette<T extends SectionSolid = SectionSolid> {
  readonly solid: T;
  readonly form: 'rect' | 'circle' | 'cone';
  readonly s0Um: number;
  readonly s1Um: number;
  readonly z0Um: number;
  readonly z1Um: number;
  /** Position of the nearest point on the line of sight; a higher value is closer to the viewer. */
  readonly nearUm: number;
  readonly outline?: ReadonlyArray<SectionPoint>;
}

function silhouetteOf<T extends SectionSolid>(solid: T, axis: 'x' | 'y', rangeUm: Interval): Silhouette<T> | null {
  const o: SectionSolid = solid;
  const b = solidBoundsUm(o);
  const [s0Um, s1Um, d0, d1] = axis === 'x' ? [b.minX, b.maxX, b.minY, b.maxY] : [b.minY, b.maxY, b.minX, b.maxX];
  if (d1 < rangeUm[0] || d0 > rangeUm[1]) return null;
  const rect = { solid, s0Um, s1Um, z0Um: o.z0Um, z1Um: o.z1Um, nearUm: axis === 'x' ? d1 : -d0 };
  if (o.shape === 'log' && o.turnDeg) return { ...rect, form: 'cone', outline: turnedLogSilhouette(o, axis, (o.z0Um + o.z1Um) / 2) };
  if (o.shape === 'log' && o.axis !== axis) return { ...rect, form: 'circle' };
  if (o.shape === 'log' && o.taper) {
    const middle = (o.z0Um + o.z1Um) / 2;
    const [r0, r1] = o.taper.towards === 1 ? [o.radiusUm, o.taper.tipRadiusUm] : [o.taper.tipRadiusUm, o.radiusUm];
    return {
      ...rect,
      form: 'cone',
      outline: [
        [s0Um, middle - r0],
        [s1Um, middle - r1],
        [s1Um, middle + r1],
        [s0Um, middle + r0]
      ]
    };
  }
  if (o.shape !== 'cone') return { ...rect, form: 'rect' };
  const middle = (s0Um + s1Um) / 2;
  const [zWide, zTip] = o.narrow === 'up' ? [o.z0Um, o.z1Um] : [o.z1Um, o.z0Um];
  return {
    ...rect,
    form: 'cone',
    outline: [
      [s0Um, zWide],
      [s1Um, zWide],
      [middle + o.tipRadiusUm, zTip],
      [middle - o.tipRadiusUm, zTip]
    ]
  };
}

/** Joins the pieces of each strip that lie next to each other. */
function joinStrips<T extends SectionSolid>(pieces: ReadonlyArray<Silhouette<T>>): Silhouette<T>[] {
  const rows = new Map<string, Silhouette<T>[]>();
  for (const p of pieces) {
    const key = [p.solid.sideStrip, p.z0Um, p.z1Um, p.nearUm].join('|');
    rows.set(key, [...(rows.get(key) ?? []), p]);
  }
  const out: Silhouette<T>[] = [];
  for (const row of rows.values()) {
    const [first, ...rest] = row.sort((a, b) => a.s0Um - b.s0Um);
    out.push(first);
    for (const p of rest) {
      const last = out[out.length - 1];
      if (p.s0Um - last.s1Um < STRIP_GAP_UM) out[out.length - 1] = { ...last, s1Um: Math.max(last.s1Um, p.s1Um) };
      else out.push(p);
    }
  }
  return out;
}

/** Where the line of sight at (s, z) meets a silhouette, on the scale of `nearUm`; null beside it. */
function frontAtUm(g: Silhouette, axis: 'x' | 'y', s: number, z: number): number | null {
  const o = g.solid;
  const split = (p: PointUm): [number, number] => (axis === 'x' ? [p.xUm, p.yUm] : [p.yUm, -p.xUm]);
  const bulge = (depth: number, r: number, aside: number): number | null => (Math.abs(aside) < r ? depth + Math.sqrt(r * r - aside * aside) : null);
  const round = (p: PointUm, r: number): number | null => bulge(split(p)[1], r, s - split(p)[0]);
  const edges = (rings: ReadonlyArray<ReadonlyArray<PointUm>>): Array<number | null> =>
    rings.flatMap((ring) =>
      ring.map((p, i) => {
        const [[a, da], [b, db]] = [split(ring[(i || ring.length) - 1]), split(p)];
        return a > s !== b > s ? da + ((db - da) * (s - a)) / (b - a) : null;
      })
    );
  const nearest = (list: ReadonlyArray<number | null>): number | null =>
    list.reduce((best, d) => (d !== null && (best === null || d > best) ? d : best), null);

  if (o.shape === 'post') return round(o, o.radiusUm);
  if (o.shape === 'cone') return round(o, coneRadiusAtUm(o, z));
  if (o.shape === 'plate') return nearest(edges(o.rings));
  if (o.shape === 'bar') return nearest([round(o.from, o.radiusUm), round(o.to, o.radiusUm), ...edges([barMiddle(o.from, o.to, o.radiusUm)])]);
  if (o.shape === 'box') return g.nearUm;
  const [c, depth] = split(o);
  const height = z - (o.z0Um + o.z1Um) / 2;
  if (o.turnDeg) {
    const at = logOutlineAt(o, height);
    return at?.shape === 'plate' ? nearest(edges(at.rings)) : null;
  }
  if (o.axis !== axis) return Math.hypot(s - c, height) < o.radiusUm ? g.nearUm : null;
  const { middle, slope } = logRadiusUm(o);
  return bulge(depth, middle + slope * (s - c), height);
}

/** Places inside the common rectangle of two silhouettes at which their distance is compared. */
const PROBES = [0.5, 0.05, 0.95];

/**
 * True when `a`, whose nearest point is farther away, is in front of `b` all the same: beside the middle of a round part
 * there is room in front of it. Solids that go through each other have no order, then the nearest point decides.
 */
function standsInFront(a: Silhouette, b: Silhouette, axis: 'x' | 'y'): boolean {
  const [s0, s1] = [Math.max(a.s0Um, b.s0Um), Math.min(a.s1Um, b.s1Um)];
  const [z0, z1] = [Math.max(a.z0Um, b.z0Um), Math.min(a.z1Um, b.z1Um)];
  let inFront = false;
  for (const ks of PROBES) {
    for (const kz of PROBES) {
      const [s, z] = [s0 + ks * (s1 - s0), z0 + kz * (z1 - z0)];
      const [da, db] = [frontAtUm(a, axis, s, z), frontAtUm(b, axis, s, z)];
      if (da === null || db === null) continue;
      if (da <= db) return false;
      inFront = true;
    }
  }
  return inFront;
}

/** Farthest first, so that each silhouette is drawn after everything it covers. */
function sortByDepth<T extends SectionSolid>(list: ReadonlyArray<Silhouette<T>>, axis: 'x' | 'y'): Silhouette<T>[] {
  const sorted = [...list].sort((a, b) => a.nearUm - b.nearUm || a.solid.id - b.solid.id);
  const waitsFor = sorted.map(() => 0);
  const covers = sorted.map((): number[] => []);
  sorted.forEach((b, j) => {
    for (let i = 0; i < j; i++) {
      const a = sorted[i];
      if (a.s0Um >= b.s1Um || b.s0Um >= a.s1Um || a.z0Um >= b.z1Um || b.z0Um >= a.z1Um) continue;
      const flat = a.solid.shape === 'box' && b.solid.shape === 'box';
      const [first, second] = !flat && standsInFront(a, b, axis) ? [j, i] : [i, j];
      covers[first].push(second);
      waitsFor[second]++;
    }
  });
  const out: Silhouette<T>[] = [];
  const open = new Set(sorted.keys());
  while (open.size > 0) {
    // The farthest one that nothing has to come before; in a ring of parts simply the farthest
    let next = -1;
    for (const i of open) {
      if (next < 0) next = i;
      if (waitsFor[i] > 0) continue;
      next = i;
      break;
    }
    open.delete(next);
    out.push(sorted[next]);
    for (const i of covers[next]) waitsFor[i]--;
  }
  return out;
}

/**
 * Everything that a cut at a position in `rangeUm` could hit, seen from the side, in drawing order: the farthest first,
 * so that what is nearer covers it. Across (`axis: 'x'`) the view goes towards smaller y, lengthwise (`'y'`) towards
 * larger x. The picture does not depend on where the cut is.
 */
export function computeSideView<T extends SectionSolid>(solids: ReadonlyArray<T>, axis: 'x' | 'y', rangeUm: Interval): Silhouette<T>[] {
  const seen = solids.flatMap((solid) => (solid.sideHidden ? [] : (silhouetteOf(solid, axis, rangeUm) ?? [])));
  const single = seen.filter((p) => p.solid.sideStrip === undefined);
  const strips = joinStrips(seen.filter((p) => p.solid.sideStrip !== undefined));
  return sortByDepth([...single, ...strips], axis);
}
