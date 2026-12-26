// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Faces That a Vertical Cut Leaves in a Stack of Solids (µm, 100% DOM-Free, Knows Nothing About Shields)
import type { PointUm } from '../../../types';
import {
  belowZero,
  capsuleIntervals,
  discIntervals,
  rectIntervals,
  ringsIntervals,
  stripInterval,
  subtractIntervals,
  type CutLine,
  type Interval
} from './intervals';

export interface RoundHoleUm {
  readonly xUm: number;
  readonly yUm: number;
  readonly radiusUm: number;
}

/** Height range of a solid, round holes that go all the way through, and how it looks from the side. */
export interface SolidExtent {
  readonly z0Um: number;
  readonly z1Um: number;
  readonly holes?: ReadonlyArray<RoundHoleUm>;
  /** Too thin to be seen from the side, or hidden inside another solid. */
  readonly sideHidden?: true;
  /** Solids of one row with the same key are one piece from the side, such as the plastic of a pin header. */
  readonly sideStrip?: string;
}

interface SolidBase extends SolidExtent {
  /** Position in the list, which is also the drawing order: what sits inside another solid comes after it. */
  readonly id: number;
}

export interface BoxShape {
  readonly shape: 'box';
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/** Upright cylinder. */
export interface PostShape {
  readonly shape: 'post';
  readonly xUm: number;
  readonly yUm: number;
  readonly radiusUm: number;
}

/** Flat bar with round ends, such as a trace. */
export interface BarShape {
  readonly shape: 'bar';
  readonly from: PointUm;
  readonly to: PointUm;
  readonly radiusUm: number;
}

/** Sheet with any outline; further rings are holes in it (even-odd rule). */
export interface PlateShape {
  readonly shape: 'plate';
  readonly rings: ReadonlyArray<ReadonlyArray<PointUm>>;
}

/** Upright truncated cone, wide at the bottom (`narrow: 'up'`) or at the top. */
export interface ConeShape {
  readonly shape: 'cone';
  readonly xUm: number;
  readonly yUm: number;
  readonly radiusUm: number;
  readonly tipRadiusUm: number;
  readonly narrow: 'up' | 'down';
}

/** Cylinder that lies along x or y; with `taper` a lying cone. Its (largest) diameter is the height range of the solid. */
export interface LogShape {
  readonly shape: 'log';
  readonly axis: 'x' | 'y';
  readonly xUm: number;
  readonly yUm: number;
  readonly halfLengthUm: number;
  readonly radiusUm: number;
  /** Radius at the narrow end, which points to larger (1) or smaller (-1) coordinates. */
  readonly taper?: { readonly tipRadiusUm: number; readonly towards: 1 | -1 };
}

export type SolidShape = BoxShape | PostShape | BarShape | PlateShape | ConeShape | LogShape;
export type SectionSolid = SolidBase & SolidShape;

/** Point of a section: way along the cut line, and height. */
export type SectionPoint = readonly [sUm: number, zUm: number];

/** Cut face: a rectangle, or the `outline` inside this rectangle for cones and lying cylinders. */
export interface SectionFace<T extends SectionSolid = SectionSolid> {
  readonly solid: T;
  readonly s0Um: number;
  readonly s1Um: number;
  readonly z0Um: number;
  readonly z1Um: number;
  readonly outline?: ReadonlyArray<SectionPoint>;
}

/** Steps along each side of a curved outline. */
const CURVE_STEPS = 24;

/** Radius of a cone at height z. */
export function coneRadiusAtUm(o: ConeShape & Pick<SolidBase, 'z0Um' | 'z1Um'>, zUm: number): number {
  const way = (o.narrow === 'up' ? zUm - o.z0Um : o.z1Um - zUm) / (o.z1Um - o.z0Um);
  return o.radiusUm + (o.tipRadiusUm - o.radiusUm) * way;
}

/** Radius of a lying cylinder or cone as `middle + slope · way`, with the way along its axis from the middle. */
export function logRadiusUm(o: LogShape): { readonly middle: number; readonly slope: number } {
  if (!o.taper) return { middle: o.radiusUm, slope: 0 };
  const { tipRadiusUm, towards } = o.taper;
  return { middle: (o.radiusUm + tipRadiusUm) / 2, slope: (towards * (tipRadiusUm - o.radiusUm)) / (2 * o.halfLengthUm) };
}

/** Smallest rectangle around a solid seen from above. */
export function solidBoundsUm(o: SectionSolid): { minX: number; minY: number; maxX: number; maxY: number } {
  if (o.shape === 'box') return o;
  if (o.shape === 'bar' || o.shape === 'plate') {
    const points = o.shape === 'bar' ? [o.from, o.to] : o.rings.flat();
    const r = o.shape === 'bar' ? o.radiusUm : 0;
    const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (const p of points) {
      b.minX = Math.min(b.minX, p.xUm - r);
      b.minY = Math.min(b.minY, p.yUm - r);
      b.maxX = Math.max(b.maxX, p.xUm + r);
      b.maxY = Math.max(b.maxY, p.yUm + r);
    }
    return b;
  }
  const isLog = o.shape === 'log';
  const rx = isLog && o.axis === 'x' ? o.halfLengthUm : o.radiusUm;
  const ry = isLog && o.axis === 'y' ? o.halfLengthUm : o.radiusUm;
  return { minX: o.xUm - rx, minY: o.yUm - ry, maxX: o.xUm + rx, maxY: o.yUm + ry };
}

/** Smallest rectangle around several solids seen from above. */
export function unionBoundsUm(solids: ReadonlyArray<SectionSolid>): { minX: number; minY: number; maxX: number; maxY: number } {
  const bounds = solids.map(solidBoundsUm);
  return {
    minX: Math.min(...bounds.map((b) => b.minX)),
    minY: Math.min(...bounds.map((b) => b.minY)),
    maxX: Math.max(...bounds.map((b) => b.maxX)),
    maxY: Math.max(...bounds.map((b) => b.maxY))
  };
}

/** Stretches on which the line is inside a solid with upright walls. */
export function uprightIntervals(cut: CutLine, o: Exclude<SectionSolid, ConeShape | LogShape>): Interval[] {
  let list: Interval[];
  if (o.shape === 'box') list = rectIntervals(cut, o);
  else if (o.shape === 'post') list = discIntervals(cut, o.xUm, o.yUm, o.radiusUm);
  else if (o.shape === 'bar') list = capsuleIntervals(cut, o.from, o.to, o.radiusUm);
  else list = ringsIntervals(cut, o.rings);
  if (list.length === 0 || !o.holes) return list;
  return subtractIntervals(list, o.holes.flatMap((h) => discIntervals(cut, h.xUm, h.yUm, h.radiusUm)));
}

/** Outline from its upper and lower (or right and left) side, or null when nothing is hit. */
function closeOutline(one: SectionPoint[], other: SectionPoint[]): SectionPoint[] | null {
  return one.length > 1 ? [...one, ...other.reverse()] : null;
}

function coneOutline(cut: CutLine, o: ConeShape & SolidBase): SectionPoint[] | null {
  const aside = Math.abs((o.xUm - cut.xUm) * cut.uy - (o.yUm - cut.yUm) * cut.ux);
  if (aside >= o.radiusUm) return null;
  // Beside the axis the cut ends where the cone has become narrower than the distance to the axis
  const reach = Math.min(1, o.radiusUm > o.tipRadiusUm ? (o.radiusUm - aside) / (o.radiusUm - o.tipRadiusUm) : 1);
  const left: SectionPoint[] = [];
  const right: SectionPoint[] = [];
  for (let i = 0; i <= CURVE_STEPS; i++) {
    const way = ((o.z1Um - o.z0Um) * reach * i) / CURVE_STEPS;
    const z = o.narrow === 'up' ? o.z0Um + way : o.z1Um - way;
    const [hit] = discIntervals(cut, o.xUm, o.yUm, coneRadiusAtUm(o, z));
    if (!hit) continue;
    left.push([hit[0], z]);
    right.push([hit[1], z]);
  }
  if (reach < 1) {
    // Both edges meet there, next to the axis
    const s = (o.xUm - cut.xUm) * cut.ux + (o.yUm - cut.yUm) * cut.uy;
    if (s >= 0 && s <= cut.lengthUm) left.push([s, o.narrow === 'up' ? o.z0Um + (o.z1Um - o.z0Um) * reach : o.z1Um - (o.z1Um - o.z0Um) * reach]);
  }
  return closeOutline(left, right);
}

function logOutline(cut: CutLine, o: LogShape & SolidBase): SectionPoint[] | null {
  const alongX = o.axis === 'x';
  const [dx, dy] = [cut.xUm - o.xUm, cut.yUm - o.yUm];
  const [way, wayRate] = alongX ? [dx, cut.ux] : [dy, cut.uy];
  const [aside, asideRate] = alongX ? [dy, cut.uy] : [dx, cut.ux];
  const { middle: r, slope } = logRadiusUm(o);
  // Within the length, and closer to the axis than the radius there, on either side of it
  const inLength = stripInterval([0, cut.lengthUm], way, wayRate, o.halfLengthUm);
  const [r0, rRate] = [r + slope * way, slope * wayRate];
  const oneSide = inLength && belowZero(inLength, aside - r0, asideRate - rRate);
  const hit = oneSide && belowZero(oneSide, -aside - r0, -asideRate - rRate);
  if (!hit) return null;
  const middle = (o.z0Um + o.z1Um) / 2;
  const upper: SectionPoint[] = [];
  const lower: SectionPoint[] = [];
  for (let i = 0; i <= CURVE_STEPS; i++) {
    const s = hit[0] + (hit[1] - hit[0]) * (0.5 - 0.5 * Math.cos((Math.PI * i) / CURVE_STEPS));
    const h = Math.sqrt(Math.max(0, (r0 + rRate * s) ** 2 - (aside + asideRate * s) ** 2));
    upper.push([s, middle + h]);
    lower.push([s, middle - h]);
  }
  return closeOutline(upper, lower);
}

/** Every face that the cut leaves, in the order of the solids. A solid with holes or notches can have several. */
export function computeSection<T extends SectionSolid>(solids: ReadonlyArray<T>, cut: CutLine): SectionFace<T>[] {
  const faces: SectionFace<T>[] = [];
  for (const solid of solids) {
    const o: SectionSolid = solid;
    if (o.shape !== 'cone' && o.shape !== 'log') {
      for (const [s0Um, s1Um] of uprightIntervals(cut, o)) faces.push({ solid, s0Um, s1Um, z0Um: o.z0Um, z1Um: o.z1Um });
      continue;
    }
    const outline = o.shape === 'cone' ? coneOutline(cut, o) : logOutline(cut, o);
    if (!outline) continue;
    const s = outline.map((p) => p[0]);
    const z = outline.map((p) => p[1]);
    faces.push({ solid, s0Um: Math.min(...s), s1Um: Math.max(...s), z0Um: Math.min(...z), z1Um: Math.max(...z), outline });
  }
  return faces;
}
