// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What Two Solids of Any Shape Share, Compared Height by Height: Turned Boxes, Lying Cylinders & Cones (µm, 100% DOM-Free)
import type { PointUm } from '../../../types';
import { centroidOf, commonOutline, doubleArea, outlineDepthUm, ringOf } from './convex-rings';
import { outlineAt } from './plan';
import type { SectionSolid } from './shapes';

/** Steps of the search for a height; each one leaves two thirds, or half, of the range. */
const SEARCH_STEPS = 32;
const HALVINGS = 16;

const isCurved = (o: SectionSolid): boolean => o.shape === 'log' || o.shape === 'cone';

export interface SolidOverlap extends PointUm {
  /** Height range that they share. */
  readonly z0Um: number;
  readonly z1Um: number;
  /** What they have in common seen from above, where they are deepest in each other. */
  readonly areaUm2: number;
}

/**
 * What two convex solids share, or null when it is less than `touchUm` in some direction. Their holes do not count. At each
 * height both are a flat convex shape, and how deep these are in each other has a single peak over the height, because the
 * solids are convex as a whole. So a search from both ends finds it.
 */
export function solidOverlap(a: SectionSolid, b: SectionSolid, touchUm: number): SolidOverlap | null {
  const [low, high] = [Math.max(a.z0Um, b.z0Um), Math.min(a.z1Um, b.z1Um)];
  if (!(high - low > touchUm)) return null;
  const depthAt = (z: number): number => {
    const [p, q] = [outlineAt(a, z), outlineAt(b, z)];
    return p && q ? outlineDepthUm(p, q) : -Infinity;
  };
  let [from, to, best] = [low, high, (low + high) / 2];
  if (isCurved(a) || isCurved(b)) {
    let [l, h] = [low, high];
    for (let i = 0; i < SEARCH_STEPS; i++) {
      const [p, q] = [l + (h - l) / 3, h - (h - l) / 3];
      if (depthAt(p) < depthAt(q)) l = p;
      else h = q;
    }
    best = (l + h) / 2;
  }
  if (!(depthAt(best) > touchUm)) return null;
  if (isCurved(a) || isCurved(b)) {
    /** The last height, from the best one towards this end, at which they still share something. */
    const reach = (end: number): number => {
      if (depthAt(end) > 0) return end;
      let [inside, outside] = [best, end];
      for (let i = 0; i < HALVINGS; i++) {
        const middle = (inside + outside) / 2;
        if (depthAt(middle) > 0) inside = middle;
        else outside = middle;
      }
      return inside;
    };
    [from, to] = [reach(low), reach(high)];
    if (!(to - from > touchUm)) return null;
  }
  const common = commonOutline(ringOf(outlineAt(a, best)!), ringOf(outlineAt(b, best)!));
  return common.length > 0 ? { ...centroidOf(common), z0Um: from, z1Um: to, areaUm2: Math.abs(doubleArea(common)) / 2 } : null;
}
