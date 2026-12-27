// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Convex Outlines Seen From Above: What Two of Them Share, Its Middle & How Deep They Are in Each Other (µm, 100% DOM-Free)
import type { PointUm } from '../../../types';
import type { PlanOutline } from './plan';

export type Ring = ReadonlyArray<PointUm>;

/** Corners of the polygon that stands for a circle. */
const CIRCLE_CORNERS = 48;
/** Overlaps smaller than this are rounding noise (µm²). */
const MIN_AREA_UM2 = 1;

/** Corners of an outline, without holes. Every solid of a part is convex, and so is a board. */
export function ringOf(o: PlanOutline): Ring {
  if (o.shape === 'plate') return o.rings[0];
  if (o.shape === 'post') {
    return Array.from({ length: CIRCLE_CORNERS }, (_, i) => {
      const a = (2 * Math.PI * i) / CIRCLE_CORNERS;
      return { xUm: o.xUm + o.radiusUm * Math.cos(a), yUm: o.yUm + o.radiusUm * Math.sin(a) };
    });
  }
  if (o.shape === 'bar') {
    // With square ends
    const [dx, dy] = [o.to.xUm - o.from.xUm, o.to.yUm - o.from.yUm];
    const k = o.radiusUm / (Math.hypot(dx, dy) || 1);
    const [ex, ey] = [dx * k, dy * k];
    return [
      { xUm: o.from.xUm - ex - ey, yUm: o.from.yUm - ey + ex },
      { xUm: o.from.xUm - ex + ey, yUm: o.from.yUm - ey - ex },
      { xUm: o.to.xUm + ex + ey, yUm: o.to.yUm + ey - ex },
      { xUm: o.to.xUm + ex - ey, yUm: o.to.yUm + ey + ex }
    ];
  }
  return [
    { xUm: o.minX, yUm: o.minY },
    { xUm: o.maxX, yUm: o.minY },
    { xUm: o.maxX, yUm: o.maxY },
    { xUm: o.minX, yUm: o.maxY }
  ];
}

/** Twice the area, positive for one direction of the corners and negative for the other. */
export function doubleArea(ring: Ring): number {
  return ring.reduce((sum, b, i) => {
    const a = ring[(i || ring.length) - 1];
    return sum + a.xUm * b.yUm - b.xUm * a.yUm;
  }, 0);
}

/** What two convex outlines have in common; empty when it is next to nothing. */
export function commonOutline(one: Ring, other: Ring): Ring {
  const sign = Math.sign(doubleArea(other));
  let out: PointUm[] = [...one];
  other.forEach((b, i) => {
    const a = other[(i || other.length) - 1];
    // Distance to the edge from a to b, times its length: positive inside
    const inside = (p: PointUm): number => sign * ((b.xUm - a.xUm) * (p.yUm - a.yUm) - (b.yUm - a.yUm) * (p.xUm - a.xUm));
    const next: PointUm[] = [];
    out.forEach((q, j) => {
      const p = out[(j || out.length) - 1];
      const [dp, dq] = [inside(p), inside(q)];
      if (dp >= 0 !== dq >= 0) next.push({ xUm: p.xUm + ((q.xUm - p.xUm) * dp) / (dp - dq), yUm: p.yUm + ((q.yUm - p.yUm) * dp) / (dp - dq) });
      if (dq >= 0) next.push(q);
    });
    out = next;
  });
  return Math.abs(doubleArea(out)) / 2 < MIN_AREA_UM2 ? [] : out;
}

export function centroidOf(ring: Ring): PointUm {
  const [origin] = ring;
  let [x, y, area] = [0, 0, 0];
  for (let i = 1; i + 1 < ring.length; i++) {
    const [a, b] = [ring[i], ring[i + 1]];
    const part = (a.xUm - origin.xUm) * (b.yUm - origin.yUm) - (b.xUm - origin.xUm) * (a.yUm - origin.yUm);
    area += part;
    x += part * (a.xUm + b.xUm + origin.xUm);
    y += part * (a.yUm + b.yUm + origin.yUm);
  }
  return { xUm: x / (3 * area), yUm: y / (3 * area) };
}

/** The place on the edge of an outline that is closest to a point. */
export function nearestOn(ring: Ring, to: PointUm): PointUm {
  let best = { at: ring[0], away: Infinity };
  ring.forEach((b, i) => {
    const a = ring[(i || ring.length) - 1];
    const [dx, dy] = [b.xUm - a.xUm, b.yUm - a.yUm];
    const way = Math.max(0, Math.min(1, ((to.xUm - a.xUm) * dx + (to.yUm - a.yUm) * dy) / (dx * dx + dy * dy || 1)));
    const at = { xUm: a.xUm + way * dx, yUm: a.yUm + way * dy };
    const away = Math.hypot(at.xUm - to.xUm, at.yUm - to.yUm);
    if (away < best.away) best = { at, away };
  });
  return best.at;
}

/** How deep two outlines are in each other across the edges of the first one: the shortest way out over one of them. */
function depthAcrossEdges(one: Ring, other: Ring): number {
  let depth = Infinity;
  one.forEach((b, i) => {
    const a = one[(i || one.length) - 1];
    const [dx, dy] = [b.xUm - a.xUm, b.yUm - a.yUm];
    const length = Math.hypot(dx, dy);
    if (length === 0) return;
    const across = (p: PointUm): number => (dx * p.yUm - dy * p.xUm) / length;
    const [p, q] = [one.map(across), other.map(across)];
    depth = Math.min(depth, Math.max(...p) - Math.min(...q), Math.max(...q) - Math.min(...p));
  });
  return depth;
}

/** Radius of a disc minus the way from its middle to the outline; inside the outline that way is negative. */
function discDepth(disc: { readonly xUm: number; readonly yUm: number; readonly radiusUm: number }, ring: Ring): number {
  const edge = nearestOn(ring, disc);
  const away = Math.hypot(edge.xUm - disc.xUm, edge.yUm - disc.yUm);
  const sign = Math.sign(doubleArea(ring));
  const isInside = ring.every((b, i) => {
    const a = ring[(i || ring.length) - 1];
    return sign * ((b.xUm - a.xUm) * (disc.yUm - a.yUm) - (b.yUm - a.yUm) * (disc.xUm - a.xUm)) >= 0;
  });
  return disc.radiusUm + (isInside ? away : -away);
}

/** Way that one convex outline has to move until the two only touch; negative when there is room between them. Circles are exact. */
export function outlineDepthUm(a: PlanOutline, b: PlanOutline): number {
  if (a.shape === 'post') {
    return b.shape === 'post' ? a.radiusUm + b.radiusUm - Math.hypot(a.xUm - b.xUm, a.yUm - b.yUm) : discDepth(a, ringOf(b));
  }
  if (b.shape === 'post') return discDepth(b, ringOf(a));
  const [one, other] = [ringOf(a), ringOf(b)];
  return Math.min(depthAcrossEdges(one, other), depthAcrossEdges(other, one));
}
