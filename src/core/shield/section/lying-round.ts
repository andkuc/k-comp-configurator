// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Lying Cylinders & Cones, Also Turned: Their Axis, Their Radius & Their Outline From Above and From the Side (µm, 100% DOM-Free)
import type { PointUm } from '../../../types';
import type { BoxShape, LogShape, PlateShape, SectionPoint } from './shapes';

/** Steps along the curved sides of a lying cone. */
const CURVE_STEPS = 24;
/** Corners of a half circle at the end of a turned lying cylinder. */
const END_STEPS = 12;

/** Direction of the axis of a lying cylinder (length 1). */
export function logDirection(o: Pick<LogShape, 'axis' | 'turnDeg'>): readonly [ux: number, uy: number] {
  if (!o.turnDeg) return o.axis === 'x' ? [1, 0] : [0, 1];
  const rad = (o.turnDeg * Math.PI) / 180;
  return o.axis === 'x' ? [Math.cos(rad), Math.sin(rad)] : [-Math.sin(rad), Math.cos(rad)];
}

/** A place as seen from the middle of a lying cylinder: the way along its axis, and the way beside it. */
export function alongLog(o: LogShape, xUm: number, yUm: number): readonly [way: number, aside: number] {
  const [ux, uy] = logDirection(o);
  const [dx, dy] = [xUm - o.xUm, yUm - o.yUm];
  return [dx * ux + dy * uy, dy * ux - dx * uy];
}

/** Radius of a lying cylinder or cone as `middle + slope · way`, with the way along its axis from the middle. */
export function logRadiusUm(o: LogShape): { readonly middle: number; readonly slope: number } {
  if (!o.taper) return { middle: o.radiusUm, slope: 0 };
  const { tipRadiusUm, towards } = o.taper;
  return { middle: (o.radiusUm + tipRadiusUm) / 2, slope: (towards * (tipRadiusUm - o.radiusUm)) / (2 * o.halfLengthUm) };
}

/** Outline of a lying cylinder or cone where it is as high as `aboveAxisUm`; 0 gives the whole one seen from above. */
export function logOutlineAt(o: LogShape, aboveAxisUm: number): BoxShape | PlateShape | null {
  const { middle, slope } = logRadiusUm(o);
  const half = o.halfLengthUm;
  const [ux, uy] = logDirection(o);
  const place = (way: number, aside: number): PointUm => ({ xUm: o.xUm + way * ux - aside * uy, yUm: o.yUm + way * uy + aside * ux });
  if (slope === 0) {
    const chord = Math.sqrt(Math.max(0, middle ** 2 - aboveAxisUm ** 2));
    if (chord === 0) return null;
    if (o.turnDeg) return { shape: 'plate', rings: [[place(-half, -chord), place(half, -chord), place(half, chord), place(-half, chord)]] };
    const [rx, ry] = o.axis === 'x' ? [half, chord] : [chord, half];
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
    one.push(place(way, chord));
    other.push(place(way, -chord));
  }
  return { shape: 'plate', rings: [[...one, ...other.reverse()]] };
}

/** A lying cylinder at an angle to the line of sight: both round ends, narrowed by the angle, and what is between them. */
export function turnedLogSilhouette(o: LogShape, axis: 'x' | 'y', middleUm: number): SectionPoint[] {
  const [ux, uy] = logDirection(o);
  const [along, across, centre] = axis === 'x' ? [ux, uy, o.xUm] : [uy, ux, o.yUm];
  const { middle, slope } = logRadiusUm(o);
  const points = [-1, 1].flatMap((end) => {
    const r = middle + slope * end * o.halfLengthUm;
    return Array.from({ length: 2 * END_STEPS }, (_, i): SectionPoint => {
      const a = (Math.PI * i) / END_STEPS;
      return [centre + end * o.halfLengthUm * along + r * across * Math.cos(a), middleUm + r * Math.sin(a)];
    });
  });
  // Convex hull: along the lower side to the right, and back along the upper one
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const chain = (list: ReadonlyArray<SectionPoint>): SectionPoint[] => {
    const out: SectionPoint[] = [];
    for (const p of list) {
      while (out.length > 1) {
        const [a, b] = out.slice(-2);
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...chain(points), ...chain([...points].reverse())];
}
