// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Generic 5-Layer Graphic Geometry Engine (Flatten, Arc Math, Hit-Testing, Bounds & Transforms)
import type {
  IntUm,
  PointUm,
  ShieldGraphicItem,
  ShieldLayerId,
  ShieldVectorSubpath
} from '../../types';
import { buildQrSilkscreenRectsUm } from './export/qr-silkscreen';
import type { RectBoundsUm } from './model';
import { distPointsUm, pointInPolygonUm, pointToSegmentDistUm } from './routing/geom';
import { buildVectorTextSegmentsWorld, measureVectorTextUm } from './vector-font';

export interface FlattenedStrokeSegment {
  readonly x1Um: IntUm;
  readonly y1Um: IntUm;
  readonly x2Um: IntUm;
  readonly y2Um: IntUm;
  readonly widthUm: IntUm;
}

export interface FlattenedGraphicGeometry {
  readonly segments: ReadonlyArray<FlattenedStrokeSegment>;
  readonly filledPolygons: ReadonlyArray<ReadonlyArray<PointUm>>;
  readonly closedLoops: ReadonlyArray<ReadonlyArray<PointUm>>;
}

export interface SolvedArcUm {
  readonly cxUm: IntUm;
  readonly cyUm: IntUm;
  readonly radiusUm: IntUm;
  readonly startAngleDeg: number;
  readonly endAngleDeg: number;
  readonly ccw: boolean;
}

function normAngleDeg(deg: number): number {
  const n = ((deg % 360) + 360) % 360;
  return n === 360 ? 0 : n;
}

function roundPt(x: number, y: number): PointUm {
  return { xUm: Math.round(x), yUm: Math.round(y) };
}

/**
 * Solves the unique circle arc passing through `start -> through -> end` in Y-down `IntUm` space.
 * Returns `null` if points are nearly collinear or degenerate.
 */
export function solveArcFrom3PointsUm(
  start: PointUm,
  end: PointUm,
  through: PointUm
): SolvedArcUm | null {
  const ax = start.xUm;
  const ay = start.yUm;
  const bx = through.xUm;
  const by = through.yUm;
  const cx = end.xUm;
  const cy = end.yUm;

  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-3) return null;

  const a2 = ax * ax + ay * ay;
  const b2 = bx * bx + by * by;
  const c2 = cx * cx + cy * cy;
  const ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d;
  const uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
  const r = Math.hypot(ax - ux, ay - uy);
  if (!Number.isFinite(r) || r < 50 || r > 500_000) return null;

  const startDeg = normAngleDeg((Math.atan2(ay - uy, ax - ux) * 180) / Math.PI);
  const throughDeg = normAngleDeg((Math.atan2(by - uy, bx - ux) * 180) / Math.PI);
  const endDeg = normAngleDeg((Math.atan2(cy - uy, cx - ux) * 180) / Math.PI);

  // Check if sweeping CW (increasing angle in Y-down) from start -> end passes through `throughDeg`
  const cwTotal = normAngleDeg(endDeg - startDeg);
  const cwThrough = normAngleDeg(throughDeg - startDeg);
  const ccw = cwThrough > cwTotal;

  return {
    cxUm: Math.round(ux),
    cyUm: Math.round(uy),
    radiusUm: Math.round(r),
    startAngleDeg: Math.round(startDeg * 100) / 100,
    endAngleDeg: Math.round(endDeg * 100) / 100,
    ccw
  };
}

/** Tessellates an arc into ordered `IntUm` polyline points. */
export function tessellateArcUm(
  cxUm: IntUm,
  cyUm: IntUm,
  radiusUm: IntUm,
  startAngleDeg: number,
  endAngleDeg: number,
  ccw = false,
  minSegments = 8
): PointUm[] {
  const r = Math.max(20, Math.round(radiusUm));
  const a0 = normAngleDeg(startAngleDeg);
  const a1 = normAngleDeg(endAngleDeg);
  let sweep = ccw ? -normAngleDeg(a0 - a1) : normAngleDeg(a1 - a0);
  if (Math.abs(sweep) < 0.01) sweep = ccw ? -360 : 360;

  const arcLenUm = (Math.abs(sweep) * Math.PI * r) / 180;
  const steps = Math.max(minSegments, Math.min(96, Math.ceil(arcLenUm / 450)));
  const pts: PointUm[] = [];
  for (let i = 0; i <= steps; i++) {
    const deg = a0 + (sweep * i) / steps;
    const rad = (deg * Math.PI) / 180;
    pts.push(roundPt(cxUm + Math.cos(rad) * r, cyUm + Math.sin(rad) * r));
  }
  return pts;
}

/** Tessellates a full circle into a closed polygon of `IntUm` vertices. */
export function tessellateCircleUm(cxUm: IntUm, cyUm: IntUm, radiusUm: IntUm, segments = 32): PointUm[] {
  const r = Math.max(20, Math.round(radiusUm));
  const steps = Math.max(12, Math.min(96, Math.max(segments, Math.ceil((2 * Math.PI * r) / 600))));
  const pts: PointUm[] = [];
  for (let i = 0; i < steps; i++) {
    const rad = (i / steps) * Math.PI * 2;
    pts.push(roundPt(cxUm + Math.cos(rad) * r, cyUm + Math.sin(rad) * r));
  }
  return pts;
}

function transformLocalPoint(local: PointUm, originXUm: IntUm, originYUm: IntUm, rotDeg: number, mirror = false): PointUm {
  const lx = mirror ? -local.xUm : local.xUm;
  const ly = local.yUm;
  if (rotDeg === 0) return { xUm: originXUm + lx, yUm: originYUm + ly };
  const rad = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return roundPt(originXUm + lx * cos - ly * sin, originYUm + lx * sin + ly * cos);
}

function appendPolylineSegments(
  pts: ReadonlyArray<PointUm>,
  closed: boolean,
  widthUm: IntUm,
  out: FlattenedStrokeSegment[]
): void {
  if (pts.length < 2) return;
  for (let i = 0; i < pts.length - 1; i++) {
    out.push({ x1Um: pts[i].xUm, y1Um: pts[i].yUm, x2Um: pts[i + 1].xUm, y2Um: pts[i + 1].yUm, widthUm });
  }
  if (closed && pts.length >= 3) {
    const last = pts[pts.length - 1];
    const first = pts[0];
    if (last.xUm !== first.xUm || last.yUm !== first.yUm) {
      out.push({ x1Um: last.xUm, y1Um: last.yUm, x2Um: first.xUm, y2Um: first.yUm, widthUm });
    }
  }
}

/**
 * Flattens any `ShieldGraphicItem` on any of the 5 `ShieldLayerId`s into exact world-space `IntUm`
 * stroke segments, filled polygons, and closed outline loops (Single Source of Truth for 2D/3D/DRC/Exports).
 */
export function flattenGraphicItem(item: ShieldGraphicItem): FlattenedGraphicGeometry {
  const segments: FlattenedStrokeSegment[] = [];
  const filledPolygons: PointUm[][] = [];
  const closedLoops: PointUm[][] = [];
  const strokeW = Math.max(50, Math.round(item.strokeWidthUm ?? (item.layer === 'Edge.Cuts' ? 150 : 200)));

  if (item.kind === 'wire' || item.kind === 'line') {
    const pts = item.points ?? [];
    if (pts.length >= 2) {
      const isClosed =
        Boolean(item.closed) ||
        (pts.length >= 3 && distPointsUm(pts[0].xUm, pts[0].yUm, pts[pts.length - 1].xUm, pts[pts.length - 1].yUm) <= 60);
      appendPolylineSegments(pts, isClosed, strokeW, segments);
      if (isClosed && pts.length >= 3) {
        const clean =
          distPointsUm(pts[0].xUm, pts[0].yUm, pts[pts.length - 1].xUm, pts[pts.length - 1].yUm) <= 60
            ? pts.slice(0, -1)
            : [...pts];
        if (clean.length >= 3) closedLoops.push(clean);
      }
    }
    return { segments, filledPolygons, closedLoops };
  }

  if (item.kind === 'polygon') {
    const pts = item.points ?? [];
    if (pts.length >= 3) {
      const loop = [...pts];
      closedLoops.push(loop);
      if (item.filled && item.layer !== 'Edge.Cuts') {
        filledPolygons.push(loop);
      } else {
        appendPolylineSegments(loop, true, strokeW, segments);
      }
    }
    return { segments, filledPolygons, closedLoops };
  }

  if (item.kind === 'rect') {
    const w = Math.max(100, item.widthUm ?? item.sizeUm ?? 5000);
    const h = Math.max(100, item.heightUm ?? item.sizeUm ?? 5000);
    const loop: PointUm[] = [
      { xUm: item.xUm, yUm: item.yUm },
      { xUm: item.xUm + w, yUm: item.yUm },
      { xUm: item.xUm + w, yUm: item.yUm + h },
      { xUm: item.xUm, yUm: item.yUm + h }
    ];
    closedLoops.push(loop);
    if (item.filled && item.layer !== 'Edge.Cuts') filledPolygons.push(loop);
    else appendPolylineSegments(loop, true, strokeW, segments);
    return { segments, filledPolygons, closedLoops };
  }

  if (item.kind === 'circle') {
    const r = Math.max(50, Math.round(item.radiusUm ?? 1500));
    const loop = tessellateCircleUm(item.xUm, item.yUm, r, 32);
    closedLoops.push(loop);
    if (item.filled && item.layer !== 'Edge.Cuts') {
      filledPolygons.push(loop);
    } else {
      appendPolylineSegments(loop, true, strokeW, segments);
    }
    return { segments, filledPolygons, closedLoops };
  }

  if (item.kind === 'arc') {
    const r = Math.max(50, Math.round(item.radiusUm ?? 2000));
    const pts = tessellateArcUm(
      item.xUm,
      item.yUm,
      r,
      item.startAngleDeg ?? 0,
      item.endAngleDeg ?? 90,
      Boolean(item.ccw)
    );
    appendPolylineSegments(pts, false, strokeW, segments);
    return { segments, filledPolygons, closedLoops };
  }

  if (item.kind === 'text' && item.text) {
    const autoMirror = item.mirror ?? (item.layer === 'B.SilkS' || item.layer === 'B.Cu');
    const segs = buildVectorTextSegmentsWorld(item.text, item.xUm, item.yUm, {
      heightUm: item.heightUm ?? 1400,
      rotationDeg: item.rotationDeg ?? 0,
      align: item.align ?? 'center',
      mirror: autoMirror
    });
    const tw = Math.max(80, Math.round(item.strokeWidthUm ?? 180));
    for (const s of segs) segments.push({ ...s, widthUm: tw });
    return { segments, filledPolygons, closedLoops };
  }

  if (item.kind === 'qr-project' && item.text) {
    const qr = buildQrSilkscreenRectsUm(item.text, item.xUm, item.yUm, item.sizeUm ?? 9000);
    for (const rc of qr.rects) {
      filledPolygons.push([
        { xUm: rc.xUm, yUm: rc.yUm },
        { xUm: rc.xUm + rc.widthUm, yUm: rc.yUm },
        { xUm: rc.xUm + rc.widthUm, yUm: rc.yUm + rc.heightUm },
        { xUm: rc.xUm, yUm: rc.yUm + rc.heightUm }
      ]);
    }
    return { segments, filledPolygons, closedLoops };
  }

  if (item.kind === 'svg-vector' && item.paths) {
    const rot = item.rotationDeg ?? 0;
    const mirror = item.mirror ?? (item.layer === 'B.SilkS' || item.layer === 'B.Cu');
    for (const sp of item.paths) {
      if (sp.points.length < 2) continue;
      const worldPts = sp.points.map((pt) => transformLocalPoint(pt, item.xUm, item.yUm, rot, mirror));
      if (sp.closed && worldPts.length >= 3) {
        closedLoops.push(worldPts);
      }
      if (sp.filled && sp.closed && worldPts.length >= 3 && item.layer !== 'Edge.Cuts') {
        filledPolygons.push(worldPts);
      } else {
        appendPolylineSegments(worldPts, sp.closed, Math.max(60, sp.strokeWidthUm ?? strokeW), segments);
      }
    }
    return { segments, filledPolygons, closedLoops };
  }

  return { segments, filledPolygons, closedLoops };
}

/** Computes an axis-aligned bounding box in `IntUm` around a `ShieldGraphicItem`. */
export function getGraphicBoundsUm(item: ShieldGraphicItem): RectBoundsUm {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const include = (x: IntUm, y: IntUm, pad = 0): void => {
    if (x - pad < minX) minX = x - pad;
    if (y - pad < minY) minY = y - pad;
    if (x + pad > maxX) maxX = x + pad;
    if (y + pad > maxY) maxY = y + pad;
  };

  if (item.kind === 'circle') {
    const r = Math.max(50, item.radiusUm ?? 1000) + Math.ceil((item.strokeWidthUm ?? 200) / 2);
    return { minX: item.xUm - r, minY: item.yUm - r, maxX: item.xUm + r, maxY: item.yUm + r };
  }
  if (item.kind === 'qr-project') {
    const s = Math.max(1000, item.sizeUm ?? 9000);
    return { minX: item.xUm, minY: item.yUm, maxX: item.xUm + s, maxY: item.yUm + s };
  }

  const flat = flattenGraphicItem(item);
  for (const seg of flat.segments) {
    const pad = Math.ceil(seg.widthUm / 2);
    include(seg.x1Um, seg.y1Um, pad);
    include(seg.x2Um, seg.y2Um, pad);
  }
  for (const poly of flat.filledPolygons) {
    for (const p of poly) include(p.xUm, p.yUm, 0);
  }
  if (!Number.isFinite(minX)) {
    if (item.kind === 'text' && item.text) {
      const m = measureVectorTextUm(item.text, item.heightUm ?? 1400, item.align ?? 'center');
      return {
        minX: item.xUm + m.minXLocalUm,
        minY: item.yUm - Math.round(m.heightUm / 2),
        maxX: item.xUm + m.maxXLocalUm,
        maxY: item.yUm + Math.round(m.heightUm / 2)
      };
    }
    return { minX: item.xUm - 500, minY: item.yUm - 500, maxX: item.xUm + 500, maxY: item.yUm + 500 };
  }
  return { minX: Math.round(minX), minY: Math.round(minY), maxX: Math.round(maxX), maxY: Math.round(maxY) };
}

/** Hit-tests a world point against a single `ShieldGraphicItem`. */
export function hitTestGraphicItem(
  item: ShieldGraphicItem,
  xUm: IntUm,
  yUm: IntUm,
  toleranceUm: IntUm = 650
): boolean {
  const b = getGraphicBoundsUm(item);
  if (xUm < b.minX - toleranceUm || xUm > b.maxX + toleranceUm || yUm < b.minY - toleranceUm || yUm > b.maxY + toleranceUm) {
    return false;
  }
  if (item.kind === 'text' || item.kind === 'qr-project' || item.kind === 'svg-vector') {
    return true;
  }
  const flat = flattenGraphicItem(item);
  for (const poly of flat.filledPolygons) {
    if (poly.length >= 3 && pointInPolygonUm(xUm, yUm, poly)) return true;
  }
  for (const seg of flat.segments) {
    if (pointToSegmentDistUm(xUm, yUm, seg.x1Um, seg.y1Um, seg.x2Um, seg.y2Um) <= toleranceUm + seg.widthUm / 2) {
      return true;
    }
  }
  return false;
}

/** Translates any `ShieldGraphicItem` cleanly by `(dxUm, dyUm)`. */
export function translateGraphicItem(item: ShieldGraphicItem, dxUm: IntUm, dyUm: IntUm): ShieldGraphicItem {
  const dx = Math.round(dxUm);
  const dy = Math.round(dyUm);
  return {
    ...item,
    xUm: item.xUm + dx,
    yUm: item.yUm + dy,
    ...(item.points ? { points: item.points.map((p) => ({ xUm: p.xUm + dx, yUm: p.yUm + dy })) } : {})
  };
}

/** Rotates any `ShieldGraphicItem` around its anchor or bounding center by `deltaDeg`. */
export function rotateGraphicItem(item: ShieldGraphicItem, deltaDeg: number): ShieldGraphicItem {
  const nextRot = normAngleDeg((item.rotationDeg ?? 0) + deltaDeg);
  if (item.kind === 'text' || item.kind === 'svg-vector' || item.kind === 'qr-project') {
    return { ...item, rotationDeg: nextRot };
  }
  if (item.kind === 'arc') {
    return {
      ...item,
      startAngleDeg: normAngleDeg((item.startAngleDeg ?? 0) + deltaDeg),
      endAngleDeg: normAngleDeg((item.endAngleDeg ?? 90) + deltaDeg)
    };
  }
  if ((item.kind === 'wire' || item.kind === 'polygon' || item.kind === 'line') && item.points?.length) {
    const cx = Math.round(item.points.reduce((a, p) => a + p.xUm, 0) / item.points.length);
    const cy = Math.round(item.points.reduce((a, p) => a + p.yUm, 0) / item.points.length);
    const rad = (deltaDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const nextPts = item.points.map((p) => {
      const rx = p.xUm - cx;
      const ry = p.yUm - cy;
      return roundPt(cx + rx * cos - ry * sin, cy + rx * sin + ry * cos);
    });
    return { ...item, xUm: cx, yUm: cy, points: nextPts };
  }
  return item;
}

/** Flips a graphic between Top and Bottom layer (`F.Cu <-> B.Cu`, `F.SilkS <-> B.SilkS`; `Edge.Cuts` unchanged). */
export function flipGraphicLayer(layer: ShieldLayerId): ShieldLayerId {
  if (layer === 'F.Cu') return 'B.Cu';
  if (layer === 'B.Cu') return 'F.Cu';
  if (layer === 'F.SilkS') return 'B.SilkS';
  if (layer === 'B.SilkS') return 'F.SilkS';
  return 'Edge.Cuts';
}

export function flipGraphicItem(item: ShieldGraphicItem): ShieldGraphicItem {
  const nextLayer = flipGraphicLayer(item.layer);
  if (nextLayer === item.layer) return item;
  const isBottom = nextLayer === 'B.SilkS' || nextLayer === 'B.Cu';
  if (item.kind === 'text' || item.kind === 'svg-vector') {
    return { ...item, layer: nextLayer, mirror: isBottom };
  }
  return { ...item, layer: nextLayer };
}

/** Computes centroid of a polygon or polyline for anchor storage. */
export function computePointsCentroidUm(pts: ReadonlyArray<PointUm>): PointUm {
  if (pts.length === 0) return { xUm: 0, yUm: 0 };
  const sx = pts.reduce((a, p) => a + p.xUm, 0);
  const sy = pts.reduce((a, p) => a + p.yUm, 0);
  return { xUm: Math.round(sx / pts.length), yUm: Math.round(sy / pts.length) };
}

export function scaleVectorSubpaths(
  paths: ReadonlyArray<ShieldVectorSubpath>,
  scale: number
): ShieldVectorSubpath[] {
  return paths.map((sp) => ({
    ...sp,
    points: sp.points.map((p) => roundPt(p.xUm * scale, p.yUm * scale))
  }));
}
