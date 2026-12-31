// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Body-Aware Orthogonal & Curved Routing for Discrete Circuit Part Wires (pin exit stubs, no foldbacks, no body crossings; 100% DOM-Free)
import { simplifyOrthoPoints, type BoundingBox, type Point2D, type RoutingEdge } from './geometry';

export interface CircuitRouteOptions {
  /** Straight lead-out length in front of both pins (default 18). */
  readonly stub?: number;
  /** Clearance of the detour channels around an obstacle body (default 10). */
  readonly margin?: number;
}

const BODY_HIT_COST = 100000;
const BEND_COST = 20;
const STUB_BEND_COST = 30;

export function stepOutFrom(pt: Point2D, dir: RoutingEdge, dist: number): Point2D {
  if (dir === 'left') return { x: pt.x - dist, y: pt.y };
  if (dir === 'right') return { x: pt.x + dist, y: pt.y };
  if (dir === 'top') return { x: pt.x, y: pt.y - dist };
  return { x: pt.x, y: pt.y + dist };
}

function segDir(a: Point2D, b: Point2D): Point2D {
  return { x: Math.sign(Math.round((b.x - a.x) * 100)), y: Math.sign(Math.round((b.y - a.y) * 100)) };
}

/** True when the axis-aligned segment a→b enters the open interior of the box. */
export function segmentHitsBox(a: Point2D, b: Point2D, box: BoundingBox, inset = 0.5): boolean {
  const minX = box.minX + inset;
  const maxX = box.maxX - inset;
  const minY = box.minY + inset;
  const maxY = box.maxY - inset;
  if (minX >= maxX || minY >= maxY) return false;
  const loX = Math.min(a.x, b.x);
  const hiX = Math.max(a.x, b.x);
  const loY = Math.min(a.y, b.y);
  const hiY = Math.max(a.y, b.y);
  return hiX > minX && loX < maxX && hiY > minY && loY < maxY;
}

function dedupe(pts: ReadonlyArray<Point2D>): Point2D[] {
  const out: Point2D[] = [];
  for (const p of pts) {
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 0.5) out.push({ x: p.x, y: p.y });
  }
  return out;
}

/**
 * Scores a raw polyline `[start, s1, ...inner, e1, end]`. Returns `Infinity` for non-orthogonal
 * segments and 180° foldbacks (which `simplifyOrthoPoints` would silently prune into a wire that
 * runs straight through the part body). Interior segments (between both stubs) crossing an obstacle
 * body are heavily penalized; bends right at the pin stubs cost extra so wires leave pins straight.
 */
function scoreRoute(raw: ReadonlyArray<Point2D>, s1: Point2D, e1: Point2D, obstacles: ReadonlyArray<BoundingBox>): number {
  const pts = dedupe(raw);
  if (pts.length < 2) return Infinity;
  let cost = 0;
  let prevDir: Point2D | null = null;
  const lastIdx = pts.length - 2;
  for (let i = 0; i <= lastIdx; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (Math.abs(a.x - b.x) > 0.01 && Math.abs(a.y - b.y) > 0.01) return Infinity;
    const d = segDir(a, b);
    cost += Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    if (prevDir) {
      if (prevDir.x === -d.x && prevDir.y === -d.y) return Infinity;
      if (prevDir.x !== d.x || prevDir.y !== d.y) {
        const atStub = Math.hypot(a.x - s1.x, a.y - s1.y) < 0.5 || Math.hypot(a.x - e1.x, a.y - e1.y) < 0.5;
        cost += BEND_COST + (atStub ? STUB_BEND_COST : 0);
      }
    }
    prevDir = d;
    if (i > 0 && i < lastIdx) {
      for (const box of obstacles) {
        if (segmentHitsBox(a, b, box)) cost += BODY_HIT_COST;
      }
    }
  }
  return cost;
}

/**
 * Orthogonal route from a part pin (`start`, leaving in `startDir`) to a target (`end`, whose lead-out
 * points in `endDir`). Candidates with up to four interior corners are built from the stub coordinates,
 * their midpoints and detour channels around every obstacle; the cheapest foldback-free route wins.
 */
export function routeCircuitWire(
  start: Point2D,
  startDir: RoutingEdge,
  end: Point2D,
  endDir: RoutingEdge,
  obstacles: ReadonlyArray<BoundingBox> = [],
  opts: CircuitRouteOptions = {}
): Point2D[] {
  const stub = opts.stub ?? 18;
  const margin = opts.margin ?? 10;
  const s1 = stepOutFrom(start, startDir, stub);
  const e1 = stepOutFrom(end, endDir, stub);

  // Order matters only for exact cost ties: obstacle channels (hugging the part) first, then midpoints.
  const xs: number[] = [];
  const ys: number[] = [];
  for (const b of obstacles) {
    xs.push(b.minX - margin, b.maxX + margin);
    ys.push(b.minY - margin, b.maxY + margin);
  }
  xs.push(Math.round((s1.x + e1.x) / 2), s1.x, e1.x);
  ys.push(Math.round((s1.y + e1.y) / 2), s1.y, e1.y);

  let best: Point2D[] | null = null;
  let bestCost = Infinity;
  const consider = (inner: ReadonlyArray<Point2D>): void => {
    const raw = [start, s1, ...inner, e1, end];
    const cost = scoreRoute(raw, s1, e1, obstacles);
    if (cost < bestCost) {
      bestCost = cost;
      best = raw;
    }
  };

  for (const x of xs) {
    for (const y of ys) {
      // H-V-H-V: leave horizontally to x, vertically to y, horizontally to e1.x, vertically into e1
      consider([{ x, y: s1.y }, { x, y }, { x: e1.x, y }]);
      // V-H-V-H: leave vertically to y, horizontally to x, vertically to e1.y, horizontally into e1
      consider([{ x: s1.x, y }, { x, y }, { x, y: e1.y }]);
    }
  }

  const chosen: Point2D[] = best ?? [start, s1, { x: e1.x, y: s1.y }, e1, end];
  return simplifyOrthoPoints(chosen);
}

const CURVE_PULL = { least: 30, most: 160 };
/** How far a curve leaves the box around its two ends at most: both ends pull the same way with all their strength. */
export const CIRCUIT_CURVE_SWING = 0.75 * CURVE_PULL.most;

/**
 * Cubic Bézier for curved wire mode whose tangents follow the pin exit and the target lead-out,
 * so a pin on a rotated part leaves in its real direction instead of sideways through the body.
 */
export function buildCircuitCurvedPathD(start: Point2D, startDir: RoutingEdge, end: Point2D, endDir: RoutingEdge): string {
  const dist = Math.hypot(end.x - start.x, end.y - start.y);
  const k = Math.max(CURVE_PULL.least, Math.min(CURVE_PULL.most, dist * 0.45));
  const c1 = stepOutFrom(start, startDir, k);
  const c2 = stepOutFrom(end, endDir, k);
  const f = (n: number): string => String(Math.round(n * 10) / 10);
  return `M ${f(start.x)} ${f(start.y)} C ${f(c1.x)} ${f(c1.y)}, ${f(c2.x)} ${f(c2.y)}, ${f(end.x)} ${f(end.y)}`;
}
