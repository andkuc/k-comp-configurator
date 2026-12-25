// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// A Stack of Solids Cut at One Height and Seen From Above, and What Lies on Top of Each Other at One Place (µm, 100% DOM-Free,
// Knows Nothing About Shields)
import type { PointUm } from '../../../types';
import { pointToSegmentDistUm } from '../routing/geom';
import type { Interval } from './intervals';
import {
  coneRadiusAtUm,
  logRadiusUm,
  solidBoundsUm,
  type BarShape,
  type BoxShape,
  type LogShape,
  type PlateShape,
  type PostShape,
  type SectionSolid
} from './section';

/** Steps along the curved sides of a lying cone. */
const CURVE_STEPS = 24;
/** Thinner layers are rounding noise. */
const MIN_LAYER_UM = 1e-3;

/** Outline seen from above. The round holes of the solid go through it as well. */
export type PlanOutline = BoxShape | PostShape | BarShape | PlateShape;

/** `cut`: the face at this height. `below`: what is seen from there on, looking down. `above`: what has been taken away. */
export interface PlanFace<T extends SectionSolid = SectionSolid> {
  readonly solid: T;
  readonly state: 'below' | 'cut' | 'above';
  readonly outline: PlanOutline;
}

/** Heights of a solid above a point, without its holes; null beside it and for plates. `growUm` widens thin solids. */
export function heightsAbove(o: Exclude<SectionSolid, PlateShape>, x: number, y: number, growUm = 0): Interval | null {
  if (o.shape === 'box') {
    const inside = x >= o.minX - growUm && x <= o.maxX + growUm && y >= o.minY - growUm && y <= o.maxY + growUm;
    return inside ? [o.z0Um, o.z1Um] : null;
  }
  if (o.shape === 'bar') {
    return pointToSegmentDistUm(x, y, o.from.xUm, o.from.yUm, o.to.xUm, o.to.yUm) <= o.radiusUm + growUm ? [o.z0Um, o.z1Um] : null;
  }
  if (o.shape === 'log') {
    const [way, aside] = o.axis === 'x' ? [x - o.xUm, y - o.yUm] : [y - o.yUm, x - o.xUm];
    const { middle: r, slope } = logRadiusUm(o);
    const h2 = (r + slope * way) ** 2 - Math.max(0, Math.abs(aside) - growUm) ** 2;
    if (Math.abs(way) > o.halfLengthUm + growUm || h2 < 0) return null;
    const middle = (o.z0Um + o.z1Um) / 2;
    return [middle - Math.sqrt(h2), middle + Math.sqrt(h2)];
  }
  const away = Math.max(0, Math.hypot(x - o.xUm, y - o.yUm) - growUm);
  if (away > o.radiusUm) return null;
  if (o.shape === 'post' || away <= o.tipRadiusUm) return [o.z0Um, o.z1Um];
  // Cone: the height at which it has become as narrow as this
  const way = ((o.radiusUm - away) / (o.radiusUm - o.tipRadiusUm)) * (o.z1Um - o.z0Um);
  return o.narrow === 'up' ? [o.z0Um, o.z0Um + way] : [o.z1Um - way, o.z1Um];
}

/** Even-odd rule, as for the cut line. */
function insideRings(x: number, y: number, rings: PlateShape['rings']): boolean {
  let inside = false;
  for (const ring of rings) {
    let a = ring[ring.length - 1];
    for (const b of ring) {
      if (a.yUm > y !== b.yUm > y && x < a.xUm + ((b.xUm - a.xUm) * (y - a.yUm)) / (b.yUm - a.yUm)) inside = !inside;
      a = b;
    }
  }
  return inside;
}

/** Where a vertical line runs inside a solid, or null when it misses or goes through a hole. */
export function heightsAt(o: SectionSolid, x: number, y: number): Interval | null {
  if (o.holes?.some((h) => (x - h.xUm) ** 2 + (y - h.yUm) ** 2 < h.radiusUm ** 2)) return null;
  if (o.shape === 'plate') return insideRings(x, y, o.rings) ? [o.z0Um, o.z1Um] : null;
  return heightsAbove(o, x, y);
}

/** Outline of a lying cylinder or cone where it is as high as `aboveAxisUm`; 0 gives the whole one seen from above. */
function logOutline(o: LogShape, aboveAxisUm: number): PlanOutline | null {
  const { middle, slope } = logRadiusUm(o);
  const half = o.halfLengthUm;
  const alongX = o.axis === 'x';
  if (slope === 0) {
    const chord = Math.sqrt(Math.max(0, middle ** 2 - aboveAxisUm ** 2));
    if (chord === 0) return null;
    const [rx, ry] = alongX ? [half, chord] : [chord, half];
    return { shape: 'box', minX: o.xUm - rx, minY: o.yUm - ry, maxX: o.xUm + rx, maxY: o.yUm + ry };
  }
  // The cone reaches this height only on the stretch where its radius is larger
  const end = (Math.abs(aboveAxisUm) - middle) / slope;
  const [from, to] = slope > 0 ? [Math.max(-half, end), half] : [-half, Math.min(half, end)];
  if (to <= from) return null;
  const one: PointUm[] = [];
  const other: PointUm[] = [];
  const steps = aboveAxisUm === 0 ? 1 : CURVE_STEPS;
  for (let i = 0; i <= steps; i++) {
    // Closer steps where the sides bend most, at the narrow end
    const part = slope > 0 ? (i / steps) ** 2 : 1 - (1 - i / steps) ** 2;
    const way = from + (to - from) * part;
    const chord = Math.sqrt(Math.max(0, (middle + slope * way) ** 2 - aboveAxisUm ** 2));
    const at = (aside: number): PointUm => (alongX ? { xUm: o.xUm + way, yUm: o.yUm + aside } : { xUm: o.xUm + aside, yUm: o.yUm + way });
    one.push(at(chord));
    other.push(at(-chord));
  }
  return { shape: 'plate', rings: [[...one, ...other.reverse()]] };
}

/** Outline of a whole solid seen from above. */
function fullOutline(o: SectionSolid): PlanOutline {
  if (o.shape === 'cone') return { shape: 'post', xUm: o.xUm, yUm: o.yUm, radiusUm: o.radiusUm };
  return o.shape === 'log' ? logOutline(o, 0)! : o;
}

/** What a cut at `zUm`, which goes through the solid, leaves: the face, and the wider rest below it for round ones. */
function cutFaces<T extends SectionSolid>(solid: T, zUm: number): PlanFace<T>[] {
  const o: SectionSolid = solid;
  if (o.shape === 'cone') {
    const outline: PostShape = { shape: 'post', xUm: o.xUm, yUm: o.yUm, radiusUm: coneRadiusAtUm(o, zUm) };
    const rest: PlanFace<T>[] = o.narrow === 'up' ? [{ solid, state: 'below', outline: fullOutline(o) }] : [];
    return [...rest, { solid, state: 'cut', outline }];
  }
  if (o.shape !== 'log') return [{ solid, state: 'cut', outline: o }];
  const aboveAxisUm = zUm - (o.z0Um + o.z1Um) / 2;
  const outline = logOutline(o, aboveAxisUm);
  const rest: PlanFace<T>[] = aboveAxisUm > 0 ? [{ solid, state: 'below', outline: fullOutline(o) }] : [];
  return outline ? [...rest, { solid, state: 'cut', outline }] : rest;
}

/** Places inside the common rectangle of two solids at which their heights are compared. */
const PROBES = [0.5, 0.05, 0.95];

type Bounds = ReturnType<typeof solidBoundsUm>;

/** True when `a` ends lower than `b` and is seen in front of it all the same: beside the crest of a round part. */
function liesOnTop(a: SectionSolid, p: Bounds, b: SectionSolid, q: Bounds, zUm: number): boolean {
  const [x0, x1] = [Math.max(p.minX, q.minX), Math.min(p.maxX, q.maxX)];
  const [y0, y1] = [Math.max(p.minY, q.minY), Math.min(p.maxY, q.maxY)];
  if (x0 >= x1 || y0 >= y1) return false;
  let onTop = false;
  for (const kx of PROBES) {
    for (const ky of PROBES) {
      const [x, y] = [x0 + kx * (x1 - x0), y0 + ky * (y1 - y0)];
      const [ha, hb] = [heightsAt(a, x, y), heightsAt(b, x, y)];
      if (!ha || !hb || ha[0] >= zUm || hb[0] >= zUm) continue;
      if (Math.min(ha[1], zUm) <= Math.min(hb[1], zUm)) return false;
      onTop = true;
    }
  }
  return onTop;
}

const isCurved = (o: SectionSolid): boolean => o.shape === 'cone' || o.shape === 'log';

/** Lowest first, so that each one is drawn after everything it covers. */
function sortByHeight<T extends SectionSolid>(faces: ReadonlyArray<PlanFace<T>>, zUm: number): PlanFace<T>[] {
  const topOf = (f: PlanFace<T>): number => Math.min(zUm, f.solid.z1Um);
  const out = [...faces].sort((a, b) => topOf(a) - topOf(b) || a.solid.id - b.solid.id);
  // Only round parts can end higher than something that covers them; they move down to just before it
  const bounds = new Map(out.map((f) => [f, solidBoundsUm(f.solid)]));
  for (const round of out.filter((f) => isCurved(f.solid))) {
    const at = out.indexOf(round);
    const own = bounds.get(round)!;
    const first = out.findIndex((f, i) => i < at && liesOnTop(f.solid, bounds.get(f)!, round.solid, own, zUm));
    if (first < 0) continue;
    out.splice(at, 1);
    out.splice(first, 0, round);
  }
  return out;
}

/**
 * Horizontal cut at `zUm`, seen from above, in drawing order: what lies below it from the lowest to the highest, then the cut
 * faces in the order of the solids, then what lies above. Above every solid it is the plain view from the top.
 */
export function computePlan<T extends SectionSolid>(solids: ReadonlyArray<T>, zUm: number): PlanFace<T>[] {
  const all = solids.flatMap((solid): PlanFace<T>[] => {
    if (solid.z0Um < zUm && zUm < solid.z1Um) return cutFaces(solid, zUm);
    return [{ solid, state: solid.z0Um >= zUm ? 'above' : 'below', outline: fullOutline(solid) }];
  });
  const of = (state: PlanFace['state']): PlanFace<T>[] => all.filter((f) => f.state === state);
  return [...sortByHeight(of('below'), zUm), ...of('cut'), ...of('above')];
}

/** The solid that is seen from `zUm` looking down on a place: the cut one there, or the highest below it. */
export function solidSeenAt<T extends SectionSolid>(solids: ReadonlyArray<T>, x: number, y: number, zUm: number): T | null {
  let best: { solid: T; topUm: number } | null = null;
  for (const solid of solids) {
    const h = solid.z0Um < zUm ? heightsAt(solid, x, y) : null;
    if (!h || h[0] >= zUm) continue;
    const topUm = Math.min(zUm, h[1]);
    if (!best || topUm >= best.topUm) best = { solid, topUm };
  }
  return best && best.solid;
}

/** One layer of a column; without a solid it is air. */
export interface ColumnLayer<T extends SectionSolid = SectionSolid> {
  readonly solid: T | null;
  readonly z0Um: number;
  readonly z1Um: number;
}

/** What lies on top of each other at one place, from the top down. Inside another solid the inner one counts. */
export function computeColumn<T extends SectionSolid>(solids: ReadonlyArray<T>, x: number, y: number): ColumnLayer<T>[] {
  const hits = solids.flatMap((solid) => {
    const h = heightsAt(solid, x, y);
    return h && h[1] - h[0] > MIN_LAYER_UM ? [{ solid, z0Um: h[0], z1Um: h[1] }] : [];
  });
  const edges = [...new Set(hits.flatMap((h) => [h.z0Um, h.z1Um]))].sort((a, b) => b - a);
  const out: ColumnLayer<T>[] = [];
  for (let i = 0; i + 1 < edges.length; i++) {
    const [z1Um, z0Um] = [edges[i], edges[i + 1]];
    if (z1Um - z0Um < MIN_LAYER_UM) continue;
    const middle = (z0Um + z1Um) / 2;
    const solid = hits.filter((h) => h.z0Um < middle && middle < h.z1Um).pop()?.solid ?? null;
    const last = out[out.length - 1];
    if (last && last.solid === solid) out[out.length - 1] = { ...last, z0Um };
    else out.push({ solid, z0Um, z1Um });
  }
  return out;
}
