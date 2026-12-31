// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure 2D Routing Geometry, Orthogonal Polyline Simplification, Rounded Paths & Obstacle-Aware Overlap Resolver (100% DOM-Free)
import { getBoardGeometry } from '../../boards';
import type { BoardSetup } from '../../types';

export type RoutingEdge = 'top' | 'bottom' | 'left' | 'right';

export interface Point2D {
  x: number;
  y: number;
}

export interface BoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface RoutedWireGeometry {
  d: string;
  exitX: number;
  vertical: boolean;
}

export interface RoutableBox {
  x: number;
  y: number;
  w: number;
  h: number;
  inst?: {
    instanceId?: string;
    rotation?: number;
  } | null;
  _isBreadboard?: boolean;
  _curBpId?: string;
  _carrierApproach?: RoutingEdge | null;
}

export interface OverlapWireJob {
  bpId: string;
  pts: Point2D[];
  locked?: boolean;
}

interface OrthoSegment {
  wi: number;
  i: number;
  isInt: boolean;
  c: number;
  lo: number;
  hi: number;
}

export function rotatePoint(x: number, y: number, cx: number, cy: number, deg: number): Point2D {
  if (!deg) return { x, y };
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = x - cx;
  const dy = y - cy;
  return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
}

/** The upright rectangle around a box that is turned around its middle. */
export function getRotatedBoxBounds(b: RoutableBox, rotOverride: number | null = null): BoundingBox {
  const rot = rotOverride ?? b.inst?.rotation ?? 0;
  if (rot % 360 === 0) return { minX: b.x, minY: b.y, maxX: b.x + b.w, maxY: b.y + b.h };
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const rad = (rot * Math.PI) / 180;
  // Exact for steps of 90°, so that no edge overlaps by a rounding error
  const cos = rot % 90 === 0 ? (rot % 180 === 0 ? 1 : 0) : Math.abs(Math.cos(rad));
  const sin = rot % 90 === 0 ? 1 - cos : Math.abs(Math.sin(rad));
  const halfW = (b.w * cos + b.h * sin) / 2;
  const halfH = (b.w * sin + b.h * cos) / 2;
  return { minX: cx - halfW, minY: cy - halfH, maxX: cx + halfW, maxY: cy + halfH };
}

/** From a place on the board, as in `board.json`, to the canvas. */
export function boardToMaster(design: BoardSetup, x: number, y: number): Point2D {
  const g = getBoardGeometry(design);
  return { x: g.tx + x * g.scale, y: g.ty + y * g.scale };
}

/**
 * Normalizes a polyline by removing near-duplicate points, merging colinear segments,
 * and pruning zero-area 180-degree foldbacks / hairpins while preserving exact endpoints.
 */
export function simplifyOrthoPoints(points: ReadonlyArray<Point2D>, eps = 0.5): Point2D[] {
  if (points.length <= 1) return points.map((p) => ({ x: p.x, y: p.y }));

  let cur: Point2D[] = [{ x: points[0].x, y: points[0].y }];
  for (let i = 1; i < points.length; i++) {
    const p = points[i];
    const prev = cur[cur.length - 1];
    if (Math.hypot(p.x - prev.x, p.y - prev.y) > eps) {
      cur.push({ x: p.x, y: p.y });
    } else if (i === points.length - 1 && cur.length > 1) {
      cur[cur.length - 1] = { x: p.x, y: p.y };
    }
  }

  let changed = true;
  let guard = 0;
  while (changed && cur.length >= 3 && guard < 16) {
    changed = false;
    guard++;
    const nextPts: Point2D[] = [cur[0]];
    for (let i = 1; i < cur.length - 1; i++) {
      const a = nextPts[nextPts.length - 1];
      const b = cur[i];
      const c = cur[i + 1];
      const v1x = b.x - a.x;
      const v1y = b.y - a.y;
      const v2x = c.x - b.x;
      const v2y = c.y - b.y;
      const d1 = Math.hypot(v1x, v1y);
      const d2 = Math.hypot(v2x, v2y);
      if (d1 <= eps || d2 <= eps) {
        changed = true;
        continue;
      }
      // Cross product normalized by lengths: ~0 means either colinear (0°) or foldback (180°).
      const cross = Math.abs(v1x * v2y - v1y * v2x) / (d1 * d2);
      if (cross < 1e-3) {
        changed = true;
        continue;
      }
      nextPts.push(b);
    }
    const last = cur[cur.length - 1];
    if (Math.hypot(last.x - nextPts[nextPts.length - 1].x, last.y - nextPts[nextPts.length - 1].y) > eps) {
      nextPts.push(last);
    } else if (nextPts.length > 1) {
      nextPts[nextPts.length - 1] = last;
    }
    cur = nextPts;
  }

  return cur;
}

export function roundedOrthoPath(points: ReadonlyArray<Point2D>, radius = 7): string {
  const pts = simplifyOrthoPoints(points, 0.8);
  if (pts.length < 2) return '';
  if (pts.length === 2) {
    return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)} L ${pts[1].x.toFixed(1)} ${pts[1].y.toFixed(1)}`;
  }
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const cur = pts[i];
    const next = pts[i + 1];
    const d1 = Math.hypot(cur.x - prev.x, cur.y - prev.y);
    const d2 = Math.hypot(next.x - cur.x, next.y - cur.y);
    const r = Math.min(radius, d1 * 0.44, d2 * 0.44);
    if (r < 1) {
      d += ` L ${cur.x.toFixed(1)} ${cur.y.toFixed(1)}`;
      continue;
    }
    const ax = cur.x - ((cur.x - prev.x) / d1) * r;
    const ay = cur.y - ((cur.y - prev.y) / d1) * r;
    const bx = cur.x + ((next.x - cur.x) / d2) * r;
    const by = cur.y + ((next.y - cur.y) / d2) * r;
    d += ` L ${ax.toFixed(1)} ${ay.toFixed(1)} Q ${cur.x.toFixed(1)} ${cur.y.toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}`;
  }
  const last = pts[pts.length - 1];
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
}

function segmentIntersectsBox(
  isHorizontal: boolean,
  c: number,
  lo: number,
  hi: number,
  box: BoundingBox
): boolean {
  if (isHorizontal) {
    return c > box.minY && c < box.maxY && hi > box.minX && lo < box.maxX;
  }
  return c > box.minX && c < box.maxX && hi > box.minY && lo < box.maxY;
}

function preservesTerminalDirection(
  pts: ReadonlyArray<Point2D>,
  segIdx: number,
  isHorizontal: boolean,
  cand: number
): boolean {
  const minClear = 2.0;
  if (segIdx === 1) {
    const p0 = isHorizontal ? pts[0].y : pts[0].x;
    const p1 = isHorizontal ? pts[1].y : pts[1].x;
    if (p1 > p0 + 0.5 && cand < p0 + minClear) return false;
    if (p1 < p0 - 0.5 && cand > p0 - minClear) return false;
  }
  if (segIdx + 1 === pts.length - 2) {
    const pEnd = isHorizontal ? pts[pts.length - 1].y : pts[pts.length - 1].x;
    const pPrev = isHorizontal ? pts[segIdx + 1].y : pts[segIdx + 1].x;
    if (pPrev > pEnd + 0.5 && cand < pEnd + minClear) return false;
    if (pPrev < pEnd - 0.5 && cand > pEnd - minClear) return false;
  }
  return true;
}

export function resolveSmartOverlaps(
  wireJobs: ReadonlyArray<OverlapWireJob>,
  tol = 4.2,
  step = 5.5,
  passes = 8,
  obstacles: ReadonlyArray<BoundingBox> = []
): void {
  // Normalize polylines before overlap resolution so interior-segment checks never operate on colinear stubs
  for (const job of wireJobs) {
    const simplified = simplifyOrthoPoints(job.pts, 0.5);
    job.pts.splice(0, job.pts.length, ...simplified);
  }

  const bps = wireJobs.map((j) => j.bpId);

  const collectSegs = (): { hs: OrthoSegment[]; vs: OrthoSegment[] } => {
    const hs: OrthoSegment[] = [];
    const vs: OrthoSegment[] = [];
    for (let wi = 0; wi < wireJobs.length; wi++) {
      const pts = wireJobs[wi].pts;
      const n = pts.length;
      for (let i = 0; i < n - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const isInt = i > 0 && i + 1 < n - 1;
        if (Math.abs(a.y - b.y) < 0.5 && Math.abs(b.x - a.x) > 1.0) {
          hs.push({ wi, i, isInt, c: a.y, lo: Math.min(a.x, b.x), hi: Math.max(a.x, b.x) });
        } else if (Math.abs(a.x - b.x) < 0.5 && Math.abs(b.y - a.y) > 1.0) {
          vs.push({ wi, i, isInt, c: a.x, lo: Math.min(a.y, b.y), hi: Math.max(a.y, b.y) });
        }
      }
    }
    return { hs, vs };
  };

  const hitsObstacle = (isHorizontal: boolean, cand: number, lo: number, hi: number): boolean => {
    for (const obs of obstacles) {
      if (segmentIntersectsBox(isHorizontal, cand, lo, hi, obs)) return true;
    }
    return false;
  };

  const isFree = (
    segs: ReadonlyArray<OrthoSegment>,
    myIdx: number,
    cand: number,
    lo: number,
    hi: number,
    ignoreSameBp: boolean,
    isHorizontal: boolean
  ): boolean => {
    const ts = segs[myIdx];
    const pts = wireJobs[ts.wi].pts;
    if (!preservesTerminalDirection(pts, ts.i, isHorizontal, cand)) return false;
    if (hitsObstacle(isHorizontal, cand, lo, hi)) return false;
    const myW = ts.wi;
    for (let k = 0; k < segs.length; k++) {
      if (k === myIdx || segs[k].wi === myW) continue;
      if (ignoreSameBp && bps[segs[k].wi] === bps[myW]) continue;
      if (Math.abs(segs[k].c - cand) < tol && (Math.min(segs[k].hi, hi) - Math.max(segs[k].lo, lo)) > 3.0) {
        return false;
      }
    }
    return true;
  };

  const mults = [1, -1, 2, -2, 3, -3, 4, -4];
  for (let pass = 0; pass < passes; pass++) {
    let changed = false;
    const { hs, vs } = collectSegs();

    for (let a = 0; a < hs.length; a++) {
      for (let b = a + 1; b < hs.length; b++) {
        const s1 = hs[a], s2 = hs[b];
        if (s1.wi === s2.wi) continue;
        if (Math.abs(s1.c - s2.c) < tol && (Math.min(s1.hi, s2.hi) - Math.max(s1.lo, s2.lo)) > 3.0) {
          const s2CanMove = s2.isInt && !wireJobs[s2.wi].locked;
          const s1CanMove = s1.isInt && !wireJobs[s1.wi].locked;
          const tIdx = s2CanMove ? b : (s1CanMove ? a : -1);
          if (tIdx === -1) continue;
          const ts = hs[tIdx];
          for (const m of mults) {
            const cand = ts.c + m * step;
            if (isFree(hs, tIdx, cand, ts.lo, ts.hi, false, true)) {
              wireJobs[ts.wi].pts[ts.i].y = cand;
              wireJobs[ts.wi].pts[ts.i + 1].y = cand;
              ts.c = cand;
              changed = true;
              break;
            }
          }
        }
      }
    }

    for (let a = 0; a < vs.length; a++) {
      for (let b = a + 1; b < vs.length; b++) {
        const s1 = vs[a], s2 = vs[b];
        if (s1.wi === s2.wi || bps[s1.wi] === bps[s2.wi]) continue;
        if (Math.abs(s1.c - s2.c) < tol && (Math.min(s1.hi, s2.hi) - Math.max(s1.lo, s2.lo)) > 3.0) {
          const s2CanMove = s2.isInt && !wireJobs[s2.wi].locked;
          const s1CanMove = s1.isInt && !wireJobs[s1.wi].locked;
          const tIdx = s2CanMove ? b : (s1CanMove ? a : -1);
          if (tIdx === -1) continue;
          const ts = vs[tIdx];
          for (const m of mults) {
            const cand = ts.c + m * step;
            if (isFree(vs, tIdx, cand, ts.lo, ts.hi, true, false)) {
              wireJobs[ts.wi].pts[ts.i].x = cand;
              wireJobs[ts.wi].pts[ts.i + 1].x = cand;
              ts.c = cand;
              changed = true;
              break;
            }
          }
        }
      }
    }
    if (!changed) break;
  }

  for (const job of wireJobs) {
    const simplified = simplifyOrthoPoints(job.pts, 0.5);
    job.pts.splice(0, job.pts.length, ...simplified);
  }
}
