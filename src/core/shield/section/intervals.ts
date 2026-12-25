// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Where a Straight Cut Line, Seen From Above, Runs Inside a Shape (µm, 100% DOM-Free)
import type { PointUm } from '../../../types';

/** Stretch of a cut line, measured from its start. */
export type Interval = readonly [number, number];

/** A cut seen from above: start, direction (length 1) and length. */
export interface CutLine {
  readonly xUm: number;
  readonly yUm: number;
  readonly ux: number;
  readonly uy: number;
  readonly lengthUm: number;
}

/** Shorter stretches are rounding noise of the arithmetic, not material. */
const MIN_STRETCH_UM = 1e-6;
/** Two stretches this close belong together: an edge that the line only touches does not split a face. */
const TOUCHING_UM = 1e-3;
const PARALLEL = 1e-9;

export function makeCutLine(from: PointUm, to: PointUm): CutLine {
  const lengthUm = Math.hypot(to.xUm - from.xUm, to.yUm - from.yUm);
  if (lengthUm === 0) return { xUm: from.xUm, yUm: from.yUm, ux: 1, uy: 0, lengthUm };
  return { xUm: from.xUm, yUm: from.yUm, ux: (to.xUm - from.xUm) / lengthUm, uy: (to.yUm - from.yUm) / lengthUm, lengthUm };
}

export function pointOnCut(cut: CutLine, sUm: number): PointUm {
  return { xUm: cut.xUm + cut.ux * sUm, yUm: cut.yUm + cut.uy * sUm };
}

/** Part of a stretch on which `value + rate · s` is below zero, or null. */
export function belowZero(within: Interval, value: number, rate: number): Interval | null {
  if (Math.abs(rate) < PARALLEL) return value < 0 ? within : null;
  const zero = -value / rate;
  const [from, to] = rate > 0 ? [within[0], Math.min(within[1], zero)] : [Math.max(within[0], zero), within[1]];
  return to - from > MIN_STRETCH_UM ? [from, to] : null;
}

/** Part of a stretch on which `offset + rate · s` stays between -half and +half, or null. */
export function stripInterval(within: Interval, offset: number, rate: number, half: number): Interval | null {
  const under = belowZero(within, offset - half, rate);
  return under && belowZero(under, -offset - half, -rate);
}

export function rectIntervals(cut: CutLine, r: { minX: number; minY: number; maxX: number; maxY: number }): Interval[] {
  const alongX = stripInterval([0, cut.lengthUm], cut.xUm - (r.minX + r.maxX) / 2, cut.ux, (r.maxX - r.minX) / 2);
  const both = alongX && stripInterval(alongX, cut.yUm - (r.minY + r.maxY) / 2, cut.uy, (r.maxY - r.minY) / 2);
  return both ? [both] : [];
}

export function discIntervals(cut: CutLine, xUm: number, yUm: number, radiusUm: number): Interval[] {
  const middle = (xUm - cut.xUm) * cut.ux + (yUm - cut.yUm) * cut.uy;
  const aside = (xUm - cut.xUm) * cut.uy - (yUm - cut.yUm) * cut.ux;
  const half = Math.sqrt(Math.max(0, radiusUm * radiusUm - aside * aside));
  const from = Math.max(0, middle - half);
  const to = Math.min(cut.lengthUm, middle + half);
  return to - from > MIN_STRETCH_UM ? [[from, to]] : [];
}

/** Closed rings by the even-odd rule: outlines and the holes in them, which must not overlap each other. */
export function ringsIntervals(cut: CutLine, rings: ReadonlyArray<ReadonlyArray<PointUm>>): Interval[] {
  const crossings: number[] = [];
  const side = (p: PointUm): number => (p.xUm - cut.xUm) * cut.uy - (p.yUm - cut.yUm) * cut.ux;
  for (const ring of rings) {
    let a = ring[ring.length - 1];
    for (const b of ring) {
      const da = side(a);
      const db = side(b);
      if (da > 0 !== db > 0) {
        const k = da / (da - db);
        const x = a.xUm + k * (b.xUm - a.xUm);
        const y = a.yUm + k * (b.yUm - a.yUm);
        crossings.push((x - cut.xUm) * cut.ux + (y - cut.yUm) * cut.uy);
      }
      a = b;
    }
  }
  crossings.sort((p, q) => p - q);
  const out: Interval[] = [];
  for (let i = 0; i + 1 < crossings.length; i += 2) {
    const from = Math.max(0, crossings[i]);
    const to = Math.min(cut.lengthUm, crossings[i + 1]);
    if (to - from <= MIN_STRETCH_UM) continue;
    const last = out[out.length - 1];
    if (last && from - last[1] < TOUCHING_UM) out[out.length - 1] = [last[0], to];
    else out.push([from, to]);
  }
  return out;
}

/** Rectangle between the round ends of a bar; `from` and `to` must differ. */
export function barMiddle(from: PointUm, to: PointUm, radiusUm: number): PointUm[] {
  const length = Math.hypot(to.xUm - from.xUm, to.yUm - from.yUm);
  const nx = (-(to.yUm - from.yUm) / length) * radiusUm;
  const ny = ((to.xUm - from.xUm) / length) * radiusUm;
  return [
    { xUm: from.xUm + nx, yUm: from.yUm + ny },
    { xUm: to.xUm + nx, yUm: to.yUm + ny },
    { xUm: to.xUm - nx, yUm: to.yUm - ny },
    { xUm: from.xUm - nx, yUm: from.yUm - ny }
  ];
}

/** A line with round ends, such as a trace. */
export function capsuleIntervals(cut: CutLine, a: PointUm, b: PointUm, radiusUm: number): Interval[] {
  const ends = [...discIntervals(cut, a.xUm, a.yUm, radiusUm), ...discIntervals(cut, b.xUm, b.yUm, radiusUm)];
  if (a.xUm === b.xUm && a.yUm === b.yUm) return joinIntervals(ends);
  return joinIntervals([...ends, ...ringsIntervals(cut, [barMiddle(a, b, radiusUm)])]);
}

export function joinIntervals(list: ReadonlyArray<Interval>): Interval[] {
  const out: Interval[] = [];
  for (const [from, to] of [...list].sort((p, q) => p[0] - q[0])) {
    const last = out[out.length - 1];
    if (last && from <= last[1] + MIN_STRETCH_UM) out[out.length - 1] = [last[0], Math.max(last[1], to)];
    else out.push([from, to]);
  }
  return out;
}

export function subtractIntervals(list: ReadonlyArray<Interval>, holes: ReadonlyArray<Interval>): Interval[] {
  let out = [...list];
  for (const [from, to] of holes) {
    out = out.flatMap(([a, b]): Interval[] => {
      if (to <= a || from >= b) return [[a, b]];
      const rest: Interval[] = [
        [a, Math.min(b, from)],
        [Math.max(a, to), b]
      ];
      return rest.filter(([p, q]) => q - p > MIN_STRETCH_UM);
    });
  }
  return out;
}
