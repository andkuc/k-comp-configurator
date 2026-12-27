// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Where 3D Bodies Are in Each Other: Boxes & Round Bodies, One by One (µm, 100% DOM-Free)
import type { Aabb3dUm, AssemblyCollisionIssue, Body3dPrimitive, PointUm } from '../../types';
import { primitiveAabbUm } from './body-geom';

/** Bodies that share less than this in one direction only touch. */
const TOUCH_OVERLAP_UM = 100;

type Axis = 0 | 1 | 2;
type Range = readonly [from: number, to: number];
type Box = readonly [Range, Range, Range];
/** The two directions across each axis. */
const ACROSS: Readonly<Record<Axis, readonly [Axis, Axis]>> = { 0: [1, 2], 1: [0, 2], 2: [0, 1] };

/** A body to compare: its box, and for a round one the direction in which it lies. */
export interface OverlapBody {
  readonly box: Box;
  readonly roundAlong?: Axis;
}
type RoundBody = OverlapBody & { readonly roundAlong: Axis };

/** Bodies that belong together, with the box around all of them: what is outside of it needs no closer look. */
export interface OverlapGroup {
  readonly bodies: ReadonlyArray<OverlapBody>;
  readonly bounds: Box;
}

export type BodyOverlap = Pick<AssemblyCollisionIssue, 'overlapVolumeUm3'> & PointUm;

export function boxBody(b: Aabb3dUm): OverlapBody {
  return { box: [[b.minX, b.maxX], [b.minY, b.maxY], [b.minZ, b.maxZ]] };
}

export function overlapBodyOf(p: Body3dPrimitive): OverlapBody {
  const { box } = boxBody(primitiveAabbUm(p));
  return p.shape === 'box' ? { box } : { box, roundAlong: p.axis === 'x' ? 0 : p.axis === 'y' ? 1 : 2 };
}

export function groupOf(bodies: ReadonlyArray<OverlapBody>): OverlapGroup {
  const around = (axis: Axis): Range => {
    let [from, to] = [Infinity, -Infinity];
    for (const { box } of bodies) [from, to] = [Math.min(from, box[axis][0]), Math.max(to, box[axis][1])];
    return [from, to];
  };
  return { bodies, bounds: [around(0), around(1), around(2)] };
}

const isRound = (o: OverlapBody): o is RoundBody => o.roundAlong !== undefined;
const middleOf = ([from, to]: Range): number => (from + to) / 2;
const common = (a: Range, b: Range): Range => [Math.max(a[0], b[0]), Math.min(a[1], b[1])];
const volumeOf = (box: Box): number => box.reduce((product, [from, to]) => product * (to - from), 1);
const isTouch = (box: Box): boolean => box.some(([from, to]) => !(to - from > TOUCH_OVERLAP_UM));

/** True when two boxes have more in common than a touch in this direction. */
const meetAlong = (a: Box, b: Box, axis: Axis): boolean => Math.min(a[axis][1], b[axis][1]) - Math.max(a[axis][0], b[axis][0]) > TOUCH_OVERLAP_UM;
const boxesMeet = (a: Box, b: Box): boolean => meetAlong(a, b, 0) && meetAlong(a, b, 1) && meetAlong(a, b, 2);

/** The box around what a box and a round body share. A direction in which they share nothing gets a range that is not valid. */
function cutRound(box: Box, o: RoundBody): Box {
  const [p, q] = ACROSS[o.roundAlong];
  const radius = (o.box[p][1] - o.box[p][0]) / 2;
  const out: [Range, Range, Range] = [...box];
  for (const [axis, across] of [[p, q], [q, p]]) {
    const middle = middleOf(o.box[across]);
    // The round body is widest at the place of the box that is closest to its axis
    const aside = Math.max(0, box[across][0] - middle, middle - box[across][1]);
    const half = Math.sqrt(radius ** 2 - aside ** 2);
    out[axis] = common(box[axis], [middleOf(o.box[axis]) - half, middleOf(o.box[axis]) + half]);
  }
  return out;
}

/** The box around what two round bodies in the same direction share, or null when they are beside each other. */
function betweenRounds(box: Box, a: RoundBody, b: RoundBody): Box | null {
  const axes = ACROSS[a.roundAlong];
  const rounds = [a, b].map((o) => ({ at: axes.map((axis) => middleOf(o.box[axis])), radius: (o.box[axes[0]][1] - o.box[axes[0]][0]) / 2 }));
  const [one, other] = rounds;
  const [dx, dy] = [other.at[0] - one.at[0], other.at[1] - one.at[1]];
  const away = Math.hypot(dx, dy);
  if (away >= one.radius + other.radius) return null;
  if (away <= Math.abs(one.radius - other.radius)) return box;
  // The two circles cross at the ends of a chord
  const way = (away ** 2 + one.radius ** 2 - other.radius ** 2) / (2 * away);
  const half = Math.sqrt(Math.max(0, one.radius ** 2 - way ** 2));
  const chord = [
    { middle: one.at[0] + (dx * way) / away, reach: (Math.abs(dy) * half) / away },
    { middle: one.at[1] + (dy * way) / away, reach: (Math.abs(dx) * half) / away }
  ];
  const out: [Range, Range, Range] = [...box];
  axes.forEach((axis, k) => {
    // They share most where one circle has its outermost point inside the other, otherwise where they cross
    const endOf = (sign: 1 | -1): number => {
      const tips = rounds.map((c) => c.at[k] + sign * c.radius);
      const i = rounds.findIndex((c, n) => Math.hypot(tips[n] - rounds[1 - n].at[k], c.at[1 - k] - rounds[1 - n].at[1 - k]) <= rounds[1 - n].radius);
      return i >= 0 ? tips[i] : chord[k].middle + sign * chord[k].reach;
    };
    out[axis] = [endOf(-1), endOf(1)];
  });
  return out;
}

/** The box around what two bodies share, exact in every direction; null when they do not come this far. */
function sharedBox(box: Box, a: OverlapBody, b: OverlapBody): Box | null {
  if (!isRound(a)) return isRound(b) ? cutRound(box, b) : box;
  if (!isRound(b)) return cutRound(box, a);
  if (a.roundAlong === b.roundAlong) return betweenRounds(box, a, b);
  // The second one makes the stretch shorter on which the first one is cut
  return cutRound(cutRound(cutRound(box, a), b), a);
}

/** The largest overlap between two groups of bodies, with the middle of it for the views that show it. */
export function largestOverlap(one: OverlapGroup, other: OverlapGroup): BodyOverlap | null {
  if (!boxesMeet(one.bounds, other.bounds)) return null;
  let [best, bestVolume]: [Box | null, number] = [null, 0];
  for (const a of one.bodies) {
    if (!boxesMeet(a.box, other.bounds)) continue;
    for (const b of other.bodies) {
      if (!boxesMeet(a.box, b.box)) continue;
      const box: Box = [common(a.box[0], b.box[0]), common(a.box[1], b.box[1]), common(a.box[2], b.box[2])];
      // The exact one is never larger than this
      if (volumeOf(box) <= bestVolume) continue;
      const shared = sharedBox(box, a, b);
      if (!shared || isTouch(shared) || volumeOf(shared) <= bestVolume) continue;
      [best, bestVolume] = [shared, volumeOf(shared)];
    }
  }
  return best && { overlapVolumeUm3: Math.round(bestVolume), xUm: Math.round(middleOf(best[0])), yUm: Math.round(middleOf(best[1])) };
}
