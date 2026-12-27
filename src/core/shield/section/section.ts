// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Faces That a Vertical Cut Leaves in a Stack of Solids (µm, 100% DOM-Free, Knows Nothing About Shields)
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
import { alongLog, logDirection, logRadiusUm } from './lying-round';
import type { ConeShape, LogShape, SectionPoint, SectionSolid, SolidBase } from './shapes';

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
  const [ux, uy] = o.shape === 'log' ? logDirection(o).map(Math.abs) : [0, 0];
  const [rx, ry] = o.shape === 'log' ? [ux * o.halfLengthUm + uy * o.radiusUm, uy * o.halfLengthUm + ux * o.radiusUm] : [o.radiusUm, o.radiusUm];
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
  const [ux, uy] = logDirection(o);
  const [way, aside] = alongLog(o, cut.xUm, cut.yUm);
  const [wayRate, asideRate] = [cut.ux * ux + cut.uy * uy, cut.uy * ux - cut.ux * uy];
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
