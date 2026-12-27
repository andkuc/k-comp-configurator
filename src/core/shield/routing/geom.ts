// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free IntUm 2D PCB Geometry Helpers for Routing, Copper Pours & DRC
import type {
  BoardProfile,
  CopperLayerId,
  FootprintPadDef,
  IntUm,
  PadElectricalRole,
  PadKind,
  PadShape,
  PlacedShieldPart,
  PointUm,
  ShieldBoardOutline,
  ShieldDocument
} from '../../../types';
import { getFootprintDef } from '../footprints';
import { mmToUm, transformLocalToWorldUm, type RectBoundsUm } from '../model';
import { resolveSolderLayers } from '../solder-access';

export interface ResolvedPad {
  readonly key: string;
  readonly partId: string;
  readonly refDes: string;
  readonly partRole: PlacedShieldPart['role'];
  readonly padId: string;
  readonly padName: string;
  readonly netId: string;
  readonly xUm: IntUm;
  readonly yUm: IntUm;
  readonly widthUm: IntUm;
  readonly heightUm: IntUm;
  readonly drillUm: IntUm;
  readonly kind: PadKind;
  readonly shape: PadShape;
  readonly layers: ReadonlyArray<CopperLayerId>;
  /** Layers on which a trace gets a joint with the pin: all of `layers`, or one side on boards without plated holes. */
  readonly solderLayers: ReadonlyArray<CopperLayerId>;
  readonly rotationDeg: number;
  readonly electricalRole?: PadElectricalRole;
}

export interface KeepOutRectUm {
  readonly id: string;
  readonly reason: string;
  readonly minX: IntUm;
  readonly minY: IntUm;
  readonly maxX: IntUm;
  readonly maxY: IntUm;
  readonly side: 'top' | 'bottom' | 'both';
  readonly kind: 'copper' | 'height' | 'access' | 'all';
}

export function resolvePartPadLayers(pad: FootprintPadDef, part: PlacedShieldPart): ReadonlyArray<CopperLayerId> {
  if (pad.kind === 'tht' || pad.kind === 'npth') return ['F.Cu', 'B.Cu'];
  if (part.side === 'bottom') {
    return pad.layers.map((l) => (l === 'F.Cu' ? 'B.Cu' : 'F.Cu'));
  }
  return pad.layers;
}

export function resolveAllPads(doc: ShieldDocument): ResolvedPad[] {
  const out: ResolvedPad[] = [];
  for (const part of doc.parts) {
    const fp = getFootprintDef(part.footprintId);
    if (!fp) continue;
    for (const pad of fp.pads) {
      const world = transformLocalToWorldUm(pad.xUm, pad.yUm, part);
      const layers = resolvePartPadLayers(pad, part);
      out.push({
        key: `${part.id}:${pad.id}`,
        partId: part.id,
        refDes: part.refDes,
        partRole: part.role,
        padId: pad.id,
        padName: pad.name || pad.id,
        netId: part.padNets[pad.id] || '',
        xUm: world.xUm,
        yUm: world.yUm,
        widthUm: pad.widthUm,
        heightUm: pad.heightUm,
        drillUm: pad.drillUm ?? 0,
        kind: pad.kind,
        shape: pad.shape,
        layers,
        solderLayers: resolveSolderLayers(pad, part, fp, layers, doc.rules),
        rotationDeg: part.rotationDeg,
        electricalRole: pad.electricalRole
      });
    }
  }
  return out;
}

export function padBoundsUm(pad: ResolvedPad, expandUm = 0): RectBoundsUm {
  const half = Math.ceil(Math.hypot(pad.widthUm, pad.heightUm) / 2) + expandUm;
  return {
    minX: pad.xUm - half,
    minY: pad.yUm - half,
    maxX: pad.xUm + half,
    maxY: pad.yUm + half
  };
}

export function segmentBoundsUm(
  x1Um: IntUm,
  y1Um: IntUm,
  x2Um: IntUm,
  y2Um: IntUm,
  expandUm = 0
): RectBoundsUm {
  return {
    minX: Math.min(x1Um, x2Um) - expandUm,
    minY: Math.min(y1Um, y2Um) - expandUm,
    maxX: Math.max(x1Um, x2Um) + expandUm,
    maxY: Math.max(y1Um, y2Um) + expandUm
  };
}

export function distPointsUm(x1: number, y1: number, x2: number, y2: number): number {
  return Math.hypot(x2 - x1, y2 - y1);
}

/** Position of the point on a segment that is nearest to `p`: 0 at its start, 1 at its end. */
function nearestOnSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  return lenSq <= 1e-6 ? 0 : Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
}

export function nearestPointOnSegmentUm(px: number, py: number, a: PointUm, b: PointUm): PointUm {
  const t = nearestOnSegment(px, py, a.xUm, a.yUm, b.xUm, b.yUm);
  return { xUm: Math.round(a.xUm + t * (b.xUm - a.xUm)), yUm: Math.round(a.yUm + t * (b.yUm - a.yUm)) };
}

export function pointToSegmentDistUm(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const t = nearestOnSegment(px, py, x1, y1, x2, y2);
  return Math.hypot(px - (x1 + t * (x2 - x1)), py - (y1 + t * (y2 - y1)));
}

function cross2(ax: number, ay: number, bx: number, by: number): number {
  return ax * by - ay * bx;
}

function onSegment(ax: number, ay: number, bx: number, by: number, px: number, py: number): boolean {
  return (
    px >= Math.min(ax, bx) - 1e-6 &&
    px <= Math.max(ax, bx) + 1e-6 &&
    py >= Math.min(ay, by) - 1e-6 &&
    py <= Math.max(ay, by) + 1e-6
  );
}

export function segmentsIntersect(
  a1x: number,
  a1y: number,
  a2x: number,
  a2y: number,
  b1x: number,
  b1y: number,
  b2x: number,
  b2y: number
): boolean {
  const d1 = cross2(b2x - b1x, b2y - b1y, a1x - b1x, a1y - b1y);
  const d2 = cross2(b2x - b1x, b2y - b1y, a2x - b1x, a2y - b1y);
  const d3 = cross2(a2x - a1x, a2y - a1y, b1x - a1x, b1y - a1y);
  const d4 = cross2(a2x - a1x, a2y - a1y, b2x - a1x, b2y - a1y);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  if (Math.abs(d1) < 1e-6 && onSegment(b1x, b1y, b2x, b2y, a1x, a1y)) return true;
  if (Math.abs(d2) < 1e-6 && onSegment(b1x, b1y, b2x, b2y, a2x, a2y)) return true;
  if (Math.abs(d3) < 1e-6 && onSegment(a1x, a1y, a2x, a2y, b1x, b1y)) return true;
  if (Math.abs(d4) < 1e-6 && onSegment(a1x, a1y, a2x, a2y, b2x, b2y)) return true;
  return false;
}

export function segmentToSegmentDistUm(
  a1x: number,
  a1y: number,
  a2x: number,
  a2y: number,
  b1x: number,
  b1y: number,
  b2x: number,
  b2y: number
): number {
  if (segmentsIntersect(a1x, a1y, a2x, a2y, b1x, b1y, b2x, b2y)) return 0;
  return Math.min(
    pointToSegmentDistUm(a1x, a1y, b1x, b1y, b2x, b2y),
    pointToSegmentDistUm(a2x, a2y, b1x, b1y, b2x, b2y),
    pointToSegmentDistUm(b1x, b1y, a1x, a1y, a2x, a2y),
    pointToSegmentDistUm(b2x, b2y, a1x, a1y, a2x, a2y)
  );
}

/** Distance from point to outer copper boundary of a pad (0 if inside pad copper). */
export function distPointToPadCopperUm(px: number, py: number, pad: ResolvedPad): number {
  if (pad.shape === 'circle' || pad.shape === 'oval') {
    const r = Math.max(pad.widthUm, pad.heightUm) / 2;
    return Math.max(0, Math.hypot(px - pad.xUm, py - pad.yUm) - r);
  }
  const rad = (-pad.rotationDeg * Math.PI) / 180;
  const dx = px - pad.xUm;
  const dy = py - pad.yUm;
  const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
  const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
  const ex = Math.max(0, Math.abs(lx) - pad.widthUm / 2);
  const ey = Math.max(0, Math.abs(ly) - pad.heightUm / 2);
  return Math.hypot(ex, ey);
}

/** Conservative exact-or-tight distance from a segment centerline to pad copper boundary. */
export function distSegmentToPadCopperUm(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  pad: ResolvedPad
): number {
  if (pad.shape === 'circle' || pad.shape === 'oval') {
    const r = Math.max(pad.widthUm, pad.heightUm) / 2;
    return Math.max(0, pointToSegmentDistUm(pad.xUm, pad.yUm, x1, y1, x2, y2) - r);
  }
  const rad = (-pad.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const toLocal = (wx: number, wy: number) => {
    const dx = wx - pad.xUm;
    const dy = wy - pad.yUm;
    return { x: dx * cos - dy * sin, y: dx * sin + dy * cos };
  };
  const a = toLocal(x1, y1);
  const b = toLocal(x2, y2);
  const hw = pad.widthUm / 2;
  const hh = pad.heightUm / 2;
  if (
    (Math.abs(a.x) <= hw && Math.abs(a.y) <= hh) ||
    (Math.abs(b.x) <= hw && Math.abs(b.y) <= hh)
  ) {
    return 0;
  }
  const edges: ReadonlyArray<readonly [number, number, number, number]> = [
    [-hw, -hh, hw, -hh],
    [hw, -hh, hw, hh],
    [hw, hh, -hw, hh],
    [-hw, hh, -hw, -hh]
  ];
  let best = Infinity;
  for (const [ex1, ey1, ex2, ey2] of edges) {
    const d = segmentToSegmentDistUm(a.x, a.y, b.x, b.y, ex1, ey1, ex2, ey2);
    if (d < best) best = d;
    if (best === 0) return 0;
  }
  return best;
}

/** What the distance between two pads needs to know: a pad on the board, or one in the frame of its footprint (not turned). */
export type PadOutline = Pick<ResolvedPad, 'shape' | 'xUm' | 'yUm' | 'widthUm' | 'heightUm'> & { readonly rotationDeg?: number };

/** Every pad is a rectangle with a round rim: `rim` is 0 for rectangles, a circle has only its rim, an oval has both. */
function padCore(pad: PadOutline): { hw: number; hh: number; rim: number } {
  const [w, h] = [pad.widthUm / 2, pad.heightUm / 2];
  if (pad.shape === 'circle') return { hw: 0, hh: 0, rim: Math.max(w, h) };
  const rim = pad.shape === 'oval' ? Math.min(w, h) : 0;
  return { hw: w - rim, hh: h - rim, rim };
}

/** The corners of the core of `b`, seen from `a`: the nearest one to the core of `a`, and whether a side of `a` divides the two. */
function cornersFrom(a: PadOutline, b: PadOutline): { nearUm: number; apart: boolean } {
  const [ca, cb] = [padCore(a), padCore(b)];
  const [ra, rb] = [a, b].map((p) => ((p.rotationDeg ?? 0) * Math.PI) / 180);
  const [dx, dy] = [b.xUm - a.xUm, b.yUm - a.yUm];
  const [cx, cy] = [dx * Math.cos(ra) + dy * Math.sin(ra), dy * Math.cos(ra) - dx * Math.sin(ra)];
  const [cos, sin] = [Math.cos(rb - ra), Math.sin(rb - ra)];
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => ({
    x: cx + sx * cb.hw * cos - sy * cb.hh * sin,
    y: cy + sx * cb.hw * sin + sy * cb.hh * cos
  }));
  return {
    nearUm: Math.min(...corners.map((c) => Math.hypot(Math.max(0, Math.abs(c.x) - ca.hw), Math.max(0, Math.abs(c.y) - ca.hh)))),
    apart: [1, -1].some((s) => corners.every((c) => s * c.x > ca.hw) || corners.every((c) => s * c.y > ca.hh))
  };
}

/** Exact distance between the copper of two pads, turned or not (0 if they touch). Rounded rectangles count with their full corners. */
export function distPadToPadCopperUm(a: PadOutline, b: PadOutline): number {
  const [ab, ba] = [cornersFrom(a, b), cornersFrom(b, a)];
  if (!ab.apart && !ba.apart) return 0;
  return Math.max(0, Math.min(ab.nearUm, ba.nearUm) - padCore(a).rim - padCore(b).rim);
}

export function pointInPolygonUm(px: number, py: number, poly: ReadonlyArray<PointUm>): boolean {
  let inside = false;
  const n = poly.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i].xUm;
    const yi = poly[i].yUm;
    const xj = poly[j].xUm;
    const yj = poly[j].yUm;
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointInBoardUm(px: number, py: number, outline: ShieldBoardOutline): boolean {
  if (!pointInPolygonUm(px, py, outline.polygon)) return false;
  for (const c of outline.cutouts) {
    if (pointInPolygonUm(px, py, c.polygon)) return false;
  }
  return true;
}

export function distPointToPolygonBoundaryUm(px: number, py: number, poly: ReadonlyArray<PointUm>): number {
  let best = Infinity;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const d = pointToSegmentDistUm(px, py, a.xUm, a.yUm, b.xUm, b.yUm);
    if (d < best) best = d;
  }
  return best;
}

export function distSegmentToPolygonBoundaryUm(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  poly: ReadonlyArray<PointUm>
): number {
  let best = Infinity;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const d = segmentToSegmentDistUm(x1, y1, x2, y2, a.xUm, a.yUm, b.xUm, b.yUm);
    if (d < best) best = d;
    if (best === 0) return 0;
  }
  return best;
}

export function distPointToBoardEdgeUm(px: number, py: number, outline: ShieldBoardOutline): number {
  let best = distPointToPolygonBoundaryUm(px, py, outline.polygon);
  for (const c of outline.cutouts) {
    best = Math.min(best, distPointToPolygonBoundaryUm(px, py, c.polygon));
  }
  return best;
}

export function distSegmentToBoardEdgeUm(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  outline: ShieldBoardOutline
): number {
  let best = distSegmentToPolygonBoundaryUm(x1, y1, x2, y2, outline.polygon);
  for (const c of outline.cutouts) {
    best = Math.min(best, distSegmentToPolygonBoundaryUm(x1, y1, x2, y2, c.polygon));
  }
  return best;
}

export function getCopperKeepOutRectsUm(board: BoardProfile): KeepOutRectUm[] {
  const zones = board.mechanical?.keepOutZones || [];
  const out: KeepOutRectUm[] = [];
  for (const z of zones) {
    const kind = z.kind || 'access';
    if (kind !== 'copper' && kind !== 'all') continue;
    out.push({
      id: z.id,
      reason: z.reason,
      minX: mmToUm(z.xMm),
      minY: mmToUm(z.yMm),
      maxX: mmToUm(z.xMm + z.widthMm),
      maxY: mmToUm(z.yMm + z.heightMm),
      side: z.side || 'both',
      kind
    });
  }
  return out;
}

export function keepOutAppliesToLayer(ko: KeepOutRectUm, layer: CopperLayerId): boolean {
  if (ko.side === 'both') return true;
  return (ko.side === 'top' && layer === 'F.Cu') || (ko.side === 'bottom' && layer === 'B.Cu');
}

export function segmentIntersectsRectUm(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  rect: { minX: number; minY: number; maxX: number; maxY: number },
  marginUm = 0
): boolean {
  const rMinX = rect.minX - marginUm;
  const rMinY = rect.minY - marginUm;
  const rMaxX = rect.maxX + marginUm;
  const rMaxY = rect.maxY + marginUm;
  if (Math.max(x1, x2) < rMinX || Math.min(x1, x2) > rMaxX || Math.max(y1, y2) < rMinY || Math.min(y1, y2) > rMaxY) {
    return false;
  }
  if ((x1 >= rMinX && x1 <= rMaxX && y1 >= rMinY && y1 <= rMaxY) || (x2 >= rMinX && x2 <= rMaxX && y2 >= rMinY && y2 <= rMaxY)) {
    return true;
  }
  return (
    segmentsIntersect(x1, y1, x2, y2, rMinX, rMinY, rMaxX, rMinY) ||
    segmentsIntersect(x1, y1, x2, y2, rMaxX, rMinY, rMaxX, rMaxY) ||
    segmentsIntersect(x1, y1, x2, y2, rMaxX, rMaxY, rMinX, rMaxY) ||
    segmentsIntersect(x1, y1, x2, y2, rMinX, rMaxY, rMinX, rMinY)
  );
}
