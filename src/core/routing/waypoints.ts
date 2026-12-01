// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure Headless Manhattan Segment Dragging & Manual Waypoint Rubber-Banding Geometry (100% DOM-Free)
import { simplifyOrthoPoints, type Point2D } from './geometry';

export type SegmentAxis = 'h' | 'v';

export interface DraggableOrthoSegment {
  segIdx: number;
  axis: SegmentAxis;
  a: Point2D;
  b: Point2D;
  isInterior: boolean;
}

const MIN_DRAGGABLE_SEG_LEN = 4.0;
const OUTER_STUB_MAX = 16.0;

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

/**
 * Extracts all straight orthogonal segments long enough to grab and drag with the pointer.
 */
export function extractOrthoSegments(pts: ReadonlyArray<Point2D>): DraggableOrthoSegment[] {
  const segs: DraggableOrthoSegment[] = [];
  const n = pts.length;
  for (let i = 0; i < n - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = Math.abs(b.x - a.x);
    const dy = Math.abs(b.y - a.y);
    const isInterior = i > 0 && i + 1 < n - 1;
    if (dy < 0.5 && dx >= MIN_DRAGGABLE_SEG_LEN) {
      segs.push({ segIdx: i, axis: 'h', a, b, isInterior });
    } else if (dx < 0.5 && dy >= MIN_DRAGGABLE_SEG_LEN) {
      segs.push({ segIdx: i, axis: 'v', a, b, isInterior });
    }
  }
  return segs;
}

/**
 * Moves a single orthogonal segment perpendicular to its axis, preserving exact start/end pins
 * and 100% orthogonality. If an outer segment is dragged, cleanly introduces an orthogonal Z-jog.
 */
export function dragOrthoSegment(
  basePts: ReadonlyArray<Point2D>,
  segIdx: number,
  axis: SegmentAxis,
  targetCoord: number
): Point2D[] {
  const n = basePts.length;
  if (n < 2 || segIdx < 0 || segIdx >= n - 1 || !Number.isFinite(targetCoord)) {
    return basePts.map((p) => ({ x: p.x, y: p.y }));
  }

  const pts = basePts.map((p) => ({ x: p.x, y: p.y }));
  const isFirst = segIdx === 0;
  const isLast = segIdx === n - 2;

  // Interior segment: shift both endpoints of the segment along the perpendicular axis
  if (!isFirst && !isLast) {
    if (axis === 'h') {
      pts[segIdx].y = targetCoord;
      pts[segIdx + 1].y = targetCoord;
    } else {
      pts[segIdx].x = targetCoord;
      pts[segIdx + 1].x = targetCoord;
    }
    return simplifyOrthoPoints(pts, 0.5);
  }

  const a = pts[segIdx];
  const b = pts[segIdx + 1];
  const curCoord = axis === 'h' ? a.y : a.x;
  if (Math.abs(targetCoord - curCoord) < 1.0) {
    return simplifyOrthoPoints(pts, 0.5);
  }

  // Pure 2-point straight wire (both first & last): insert a symmetric 4-corner orthogonal detour
  if (isFirst && isLast) {
    if (axis === 'h') {
      const span = Math.abs(b.x - a.x);
      const dir = Math.sign(b.x - a.x) || 1;
      const stub = Math.min(OUTER_STUB_MAX, span * 0.3);
      const x1 = a.x + dir * stub;
      const x2 = b.x - dir * stub;
      return simplifyOrthoPoints([
        a,
        { x: x1, y: a.y },
        { x: x1, y: targetCoord },
        { x: x2, y: targetCoord },
        { x: x2, y: b.y },
        b
      ], 0.5);
    }
    const span = Math.abs(b.y - a.y);
    const dir = Math.sign(b.y - a.y) || 1;
    const stub = Math.min(OUTER_STUB_MAX, span * 0.3);
    const y1 = a.y + dir * stub;
    const y2 = b.y - dir * stub;
    return simplifyOrthoPoints([
      a,
      { x: a.x, y: y1 },
      { x: targetCoord, y: y1 },
      { x: targetCoord, y: y2 },
      { x: b.x, y: y2 },
      b
    ], 0.5);
  }

  // First segment attached to start pin: leave a clean short pin stub, jog perpendicular, then join b's axis
  if (isFirst) {
    if (axis === 'h') {
      const span = Math.abs(b.x - a.x);
      const dir = Math.sign(b.x - a.x) || 1;
      const stub = Math.min(OUTER_STUB_MAX, span * 0.35);
      const jx = a.x + dir * stub;
      return simplifyOrthoPoints([
        a,
        { x: jx, y: a.y },
        { x: jx, y: targetCoord },
        { x: b.x, y: targetCoord },
        ...pts.slice(2)
      ], 0.5);
    }
    const span = Math.abs(b.y - a.y);
    const dir = Math.sign(b.y - a.y) || 1;
    const stub = Math.min(OUTER_STUB_MAX, span * 0.35);
    const jy = a.y + dir * stub;
    return simplifyOrthoPoints([
      a,
      { x: a.x, y: jy },
      { x: targetCoord, y: jy },
      { x: targetCoord, y: b.y },
      ...pts.slice(2)
    ], 0.5);
  }

  // Last segment attached to end pin: shift a's perpendicular axis, jog back cleanly before end pin
  if (axis === 'h') {
    const span = Math.abs(b.x - a.x);
    const dir = Math.sign(b.x - a.x) || 1;
    const stub = Math.min(OUTER_STUB_MAX, span * 0.35);
    const jx = b.x - dir * stub;
    return simplifyOrthoPoints([
      ...pts.slice(0, n - 2),
      { x: a.x, y: targetCoord },
      { x: jx, y: targetCoord },
      { x: jx, y: b.y },
      b
    ], 0.5);
  }
  const span = Math.abs(b.y - a.y);
  const dir = Math.sign(b.y - a.y) || 1;
  const stub = Math.min(OUTER_STUB_MAX, span * 0.35);
  const jy = b.y - dir * stub;
  return simplifyOrthoPoints([
    ...pts.slice(0, n - 2),
    { x: targetCoord, y: a.y },
    { x: targetCoord, y: jy },
    { x: b.x, y: jy },
    b
  ], 0.5);
}

/**
 * Re-attaches persisted manual interior waypoints to current (start, end) endpoints
 * while preserving 100% orthogonality (EDA rubber-banding when a component card moves).
 */
export function attachManualWaypoints(
  start: Point2D,
  end: Point2D,
  waypoints: ReadonlyArray<Point2D>
): Point2D[] {
  const inner = waypoints.map((p) => ({ x: p.x, y: p.y }));
  if (inner.length === 0) {
    return simplifyOrthoPoints([start, { x: end.x, y: start.y }, end], 0.5);
  }

  if (inner.length === 1) {
    const w = inner[0];
    // Single corner L-shape: keep whichever axis aligned closer to end
    const snapX = Math.abs(w.x - end.x) <= Math.abs(w.y - end.y);
    const corner: Point2D = snapX ? { x: end.x, y: start.y } : { x: start.x, y: end.y };
    return simplifyOrthoPoints([start, corner, end], 0.5);
  }

  const out: Point2D[] = [{ x: start.x, y: start.y }];
  const first = inner[0];
  const second = inner[1];
  if (Math.abs(first.x - second.x) < 1.0) {
    // First interior segment is vertical -> start -> first must be horizontal
    first.y = start.y;
  } else if (Math.abs(first.y - second.y) < 1.0) {
    // First interior segment is horizontal -> start -> first must be vertical
    first.x = start.x;
  } else {
    out.push({ x: first.x, y: start.y });
  }

  const last = inner[inner.length - 1];
  const prevLast = inner[inner.length - 2];
  let endElbow: Point2D | null = null;
  if (Math.abs(last.x - prevLast.x) < 1.0) {
    // Last interior segment is vertical -> last -> end must be horizontal
    last.y = end.y;
  } else if (Math.abs(last.y - prevLast.y) < 1.0) {
    // Last interior segment is horizontal -> last -> end must be vertical
    last.x = end.x;
  } else {
    endElbow = { x: last.x, y: end.y };
  }

  out.push(...inner);
  if (endElbow) out.push(endElbow);
  out.push({ x: end.x, y: end.y });

  return simplifyOrthoPoints(out, 0.5);
}

/**
 * Extracts rounded interior vertices (excluding pinned start/end) for compact persistence.
 */
export function extractInteriorWaypoints(pts: ReadonlyArray<Point2D>): Point2D[] {
  const clean = simplifyOrthoPoints(pts, 0.5);
  if (clean.length <= 2) return [];
  return clean.slice(1, -1).map((p) => ({ x: round1(p.x), y: round1(p.y) }));
}
