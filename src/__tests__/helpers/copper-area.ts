// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Copper of a board as an area: islands of the pours, and what a Gerber file really leaves on the layer.
import { EndType, FillRule, JoinType, area, difference, inflatePaths, intersect, union, type Path64, type Paths64 } from 'clipper2-ts';
import type { ComputedPourIsland } from '../../core/shield';
import type { PointUm } from '../../types';

export const pathOf = (ring: ReadonlyArray<PointUm>): Path64 => ring.map((p) => ({ x: p.xUm, y: p.yUm }));

/** Islands as one area, each with its holes. */
export function copperOf(islands: ReadonlyArray<ComputedPourIsland>): Paths64 {
  return union(islands.flatMap((i) => difference([pathOf(i.outer)], i.holes.map(pathOf), FillRule.NonZero)), FillRule.NonZero);
}

export const mm2 = (paths: Paths64): number => Math.abs(paths.reduce((sum, p) => sum + area(p), 0)) / 1e6;
export const sharedMm2 = (a: Paths64, b: Paths64): number => mm2(intersect(a, b, FillRule.NonZero));
/** Copper of `b` that is closer to `a` than this. */
export const closerThanMm2 = (a: Paths64, b: Paths64, gapUm: number): number =>
  sharedMm2(inflatePaths(a, gapUm, JoinType.Round, EndType.Polygon, 2, 1), b);

/** The filled regions of a Gerber layer, drawn in the order of the file: `LPC` wipes what is there already. Traces and pads are left out. */
export function gerberRegions(gerber: string): Paths64 {
  let copper: Paths64 = [];
  let clear = false;
  let ring: Path64 | null = null;
  for (const line of gerber.split(/\r?\n/)) {
    if (line.startsWith('%LP')) clear = line.startsWith('%LPC');
    else if (line.startsWith('G36')) ring = [];
    else if (line.startsWith('G37') && ring) {
      const shape = union([ring], FillRule.NonZero);
      copper = clear ? difference(copper, shape, FillRule.NonZero) : union(copper, shape, FillRule.NonZero);
      ring = null;
    } else if (ring) {
      const m = /X(-?\d+)Y(-?\d+)D0[12]/.exec(line);
      if (m) ring.push({ x: Math.round(Number(m[1]) / 1000), y: Math.round(Number(m[2]) / 1000) });
    }
  }
  return copper;
}
