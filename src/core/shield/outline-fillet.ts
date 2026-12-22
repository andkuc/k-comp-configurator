// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Outline Corner Fillets (cornerRadiusUm -> Line/Arc Edge.Cuts Contours & Flattened Polygons)
import type { IntUm, PointUm, ShieldBoardOutline, ShieldOutlineRectUm } from '../../types';

/** Upper bound of `outline.cornerRadiusUm` (same clamp as the outline editor). */
export const MAX_CORNER_RADIUS_UM: IntUm = 6000;
/**
 * Largest fillet on a concave material corner (cutout corner, notch root). Such a fillet adds material,
 * so it stays within the 1 mm auto-cutout keep-out clearance and can never reach a keep-out body.
 */
export const MAX_CONCAVE_FILLET_UM: IntUm = 1000;
/** Max chord error when fillet arcs are flattened into polygon vertices (DRC, copper, 2D, 3D, CNC, paper). */
export const FILLET_CHORD_TOLERANCE_UM = 10;

const MIN_TURN_RAD = (0.5 * Math.PI) / 180;
/** A protection-limited convex fillet smaller than this stays a sharp corner. */
const MIN_PROTECTED_FILLET_UM = 100;
const MAX_ARC_STEPS = 24;

export interface OutlineLineSegment {
  readonly kind: 'line';
  readonly from: PointUm;
  readonly to: PointUm;
}

export interface OutlineArcSegment {
  readonly kind: 'arc';
  readonly from: PointUm;
  readonly to: PointUm;
  /** Exact (fractional) arc centre in document µm. */
  readonly center: PointUm;
  readonly radiusUm: number;
  /** Signed sweep in document coordinates (Y down), |sweep| < π. */
  readonly sweepRad: number;
}

export type OutlineContourSegment = OutlineLineSegment | OutlineArcSegment;
/** Closed contour: every segment starts where the previous one ends, the last one ends at the first start. */
export type OutlineContour = ReadonlyArray<OutlineContourSegment>;

export interface FilletRadiiUm {
  /** Radius for convex material corners (outer board corners, notch mouths). */
  readonly convexUm: number;
  /** Radius for concave material corners (cutout corners, notch roots). */
  readonly concaveUm: number;
}

/** Material that convex fillets keep: `marginUm` (Euclidean) around each rectangle, e.g. header courtyards. */
export interface FilletProtection {
  readonly rects: ReadonlyArray<ShieldOutlineRectUm>;
  readonly marginUm: number;
}

const NO_PROTECTION: FilletProtection = { rects: [], marginUm: 0 };

export interface FilletedShieldOutline {
  /** Outline whose polygon & cutouts carry the flattened fillets. */
  readonly outline: ShieldBoardOutline;
  readonly outerContour: OutlineContour;
  /** One contour per `outline.cutouts` entry (same order). */
  readonly cutoutContours: ReadonlyArray<OutlineContour>;
}

function signedAreaUm2(pts: ReadonlyArray<PointUm>): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.xUm * b.yUm - b.xUm * a.yUm;
  }
  return sum / 2;
}

function samePoint(a: PointUm, b: PointUm, tolUm = 1): boolean {
  return Math.abs(a.xUm - b.xUm) < tolUm && Math.abs(a.yUm - b.yUm) < tolUm;
}

function roundPt(xUm: number, yUm: number): PointUm {
  return { xUm: Math.round(xUm), yUm: Math.round(yUm) };
}

/** Drops duplicate, closing and collinear vertices so every remaining vertex is a real corner. */
export function removeRedundantVerticesUm(poly: ReadonlyArray<PointUm>): PointUm[] {
  const pts: PointUm[] = [];
  for (const p of poly) {
    if (pts.length === 0 || !samePoint(pts[pts.length - 1], p)) pts.push(p);
  }
  while (pts.length > 1 && samePoint(pts[0], pts[pts.length - 1])) pts.pop();
  let changed = true;
  while (changed && pts.length > 3) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[(i - 1 + pts.length) % pts.length];
      const v = pts[i];
      const q = pts[(i + 1) % pts.length];
      const cross = (v.xUm - p.xUm) * (q.yUm - v.yUm) - (v.yUm - p.yUm) * (q.xUm - v.xUm);
      const dot = (v.xUm - p.xUm) * (q.xUm - v.xUm) + (v.yUm - p.yUm) * (q.yUm - v.yUm);
      if (cross === 0 && dot > 0) {
        pts.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return pts;
}

/** Straight-edge contour of a closed polygon (no fillets). */
export function polygonToContour(poly: ReadonlyArray<PointUm>): OutlineContourSegment[] {
  if (poly.length < 2) return [];
  return poly.map((p, i) => ({ kind: 'line' as const, from: p, to: poly[(i + 1) % poly.length] }));
}

interface CornerFillet {
  readonly t1: PointUm;
  readonly t2: PointUm;
  readonly arc: { readonly center: PointUm; readonly radiusUm: number; readonly sweepRad: number } | null;
}

function cornerFillet(p: PointUm, v: PointUm, q: PointUm, wantedUm: number): CornerFillet {
  const sharp: CornerFillet = { t1: v, t2: v, arc: null };
  const ax = v.xUm - p.xUm;
  const ay = v.yUm - p.yUm;
  const bx = q.xUm - v.xUm;
  const by = q.yUm - v.yUm;
  const la = Math.hypot(ax, ay);
  const lb = Math.hypot(bx, by);
  const cross = ax * by - ay * bx;
  const turn = Math.atan2(Math.abs(cross), ax * bx + ay * by);
  if (wantedUm <= 0 || turn < MIN_TURN_RAD || turn > Math.PI - MIN_TURN_RAD) return sharp;
  const tanHalf = Math.tan(turn / 2);
  const t = Math.min(wantedUm * tanHalf, la / 2, lb / 2);
  const r = t / tanHalf;
  if (t < 1 || r < 1) return sharp;
  const ux = ax / la;
  const uy = ay / la;
  const s = Math.sign(cross);
  const t1x = v.xUm - ux * t;
  const t1y = v.yUm - uy * t;
  return {
    t1: roundPt(t1x, t1y),
    t2: roundPt(v.xUm + (bx / lb) * t, v.yUm + (by / lb) * t),
    arc: { center: { xUm: t1x - uy * s * r, yUm: t1y + ux * s * r }, radiusUm: r, sweepRad: s * turn }
  };
}

function distPointRectUm(x: number, y: number, k: ShieldOutlineRectUm): number {
  return Math.hypot(Math.max(k.minX - x, 0, x - k.maxX), Math.max(k.minY - y, 0, y - k.maxY));
}

function distPointSegUm(x: number, y: number, a: PointUm, b: PointUm): number {
  const dx = b.xUm - a.xUm;
  const dy = b.yUm - a.yUm;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - a.xUm) * dx + (y - a.yUm) * dy) / len2)) : 0;
  return Math.hypot(x - (a.xUm + t * dx), y - (a.yUm + t * dy));
}

/** Liang–Barsky: does segment a-b touch the closed rectangle? */
function segTouchesRect(a: PointUm, b: PointUm, k: ShieldOutlineRectUm): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = b.xUm - a.xUm;
  const dy = b.yUm - a.yUm;
  const clip = (p: number, q: number): boolean => {
    if (p === 0) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  return clip(-dx, a.xUm - k.minX) && clip(dx, k.maxX - a.xUm) && clip(-dy, a.yUm - k.minY) && clip(dy, k.maxY - a.yUm);
}

function distSegRectUm(a: PointUm, b: PointUm, k: ShieldOutlineRectUm): number {
  if (segTouchesRect(a, b, k)) return 0;
  return Math.min(
    distPointRectUm(a.xUm, a.yUm, k),
    distPointRectUm(b.xUm, b.yUm, k),
    distPointSegUm(k.minX, k.minY, a, b),
    distPointSegUm(k.maxX, k.minY, a, b),
    distPointSegUm(k.minX, k.maxY, a, b),
    distPointSegUm(k.maxX, k.maxY, a, b)
  );
}

/**
 * True when the material a convex fillet removes (corner v, tangent points, flattened arc chords) comes
 * closer than `marginUm` to a protected rectangle (Euclidean, i.e. the rectangle grown by a round margin).
 */
function filletIntrudes(v: PointUm, f: CornerFillet, prot: FilletProtection): boolean {
  if (!f.arc) return false;
  const ring = [v, ...flattenContourUm([{ kind: 'arc', from: f.t1, to: f.t2, ...f.arc }]), f.t2];
  for (const k of prot.rects) {
    for (let i = 0; i < ring.length; i++) {
      if (distSegRectUm(ring[i], ring[(i + 1) % ring.length], k) < prot.marginUm - 0.5) return true;
    }
  }
  return false;
}

/**
 * Fillets every corner of a closed polygon. Convex and concave corners are classified by the
 * material side (`isHole` = polygon is a cutout, material lies outside it), and each fillet is
 * limited to half of its adjacent edges so neighbouring fillets never overlap. A convex fillet
 * (which removes material) shrinks to the largest radius that keeps `protection` intact, else stays sharp.
 */
export function filletPolygonUm(
  poly: ReadonlyArray<PointUm>,
  radii: FilletRadiiUm,
  isHole = false,
  protection: FilletProtection = NO_PROTECTION
): OutlineContourSegment[] {
  const pts = removeRedundantVerticesUm(poly);
  const n = pts.length;
  if (n < 3 || (radii.convexUm <= 0 && radii.concaveUm <= 0)) return polygonToContour(poly);
  const orient = Math.sign(signedAreaUm2(pts)) || 1;

  const corners = pts.map((v, i): CornerFillet => {
    const p = pts[(i - 1 + n) % n];
    const q = pts[(i + 1) % n];
    const cross = (v.xUm - p.xUm) * (q.yUm - v.yUm) - (v.yUm - p.yUm) * (q.xUm - v.xUm);
    const materialConvex = (Math.sign(cross) === orient) !== isHole;
    if (!materialConvex) return cornerFillet(p, v, q, radii.concaveUm);
    const full = cornerFillet(p, v, q, radii.convexUm);
    if (protection.rects.length === 0 || !filletIntrudes(v, full, protection)) return full;
    // The removed corner area grows monotonically with the radius: bisect the largest safe one
    let lo = 0;
    let hi = radii.convexUm;
    for (let k = 0; k < 12; k++) {
      const mid = (lo + hi) / 2;
      if (filletIntrudes(v, cornerFillet(p, v, q, mid), protection)) hi = mid;
      else lo = mid;
    }
    return lo >= MIN_PROTECTED_FILLET_UM ? cornerFillet(p, v, q, Math.floor(lo)) : { t1: v, t2: v, arc: null };
  });

  const out: OutlineContourSegment[] = [];
  const start = corners[0].t1;
  let cursor = start;
  const lineTo = (to: PointUm): void => {
    if (samePoint(cursor, to)) return;
    out.push({ kind: 'line', from: cursor, to });
    cursor = to;
  };
  for (let i = 0; i < n; i++) {
    const c = corners[i];
    if (c.arc) {
      lineTo(c.t1);
      out.push({ kind: 'arc', from: cursor, to: c.t2, ...c.arc });
      cursor = c.t2;
    }
    lineTo(corners[(i + 1) % n].t1);
  }
  // Close exactly onto the start (absorbs 1 µm rounding where two fillets share an edge midpoint)
  const last = out[out.length - 1];
  if (last && !(last.to.xUm === start.xUm && last.to.yUm === start.yUm)) {
    out[out.length - 1] = { ...last, to: start };
  }
  return out;
}

function arcSteps(radiusUm: number, sweepRad: number, tolUm: number): number {
  const step = tolUm < radiusUm ? 2 * Math.acos(1 - tolUm / radiusUm) : Math.PI / 2;
  return Math.max(1, Math.min(MAX_ARC_STEPS, Math.ceil(Math.abs(sweepRad) / step)));
}

/** Point at the middle of an arc segment (KiCad `gr_arc` mid point). */
export function arcMidpointUm(seg: OutlineArcSegment): PointUm {
  const a0 = Math.atan2(seg.from.yUm - seg.center.yUm, seg.from.xUm - seg.center.xUm);
  const a = a0 + seg.sweepRad / 2;
  return { xUm: seg.center.xUm + Math.cos(a) * seg.radiusUm, yUm: seg.center.yUm + Math.sin(a) * seg.radiusUm };
}

/** Flattens a contour into a closed polygon (arc chords within `tolUm`). */
export function flattenContourUm(contour: OutlineContour, tolUm = FILLET_CHORD_TOLERANCE_UM): PointUm[] {
  const out: PointUm[] = [];
  const push = (p: PointUm): void => {
    if (out.length === 0 || !samePoint(out[out.length - 1], p, 0.5)) out.push(p);
  };
  for (const s of contour) {
    push(s.from);
    if (s.kind !== 'arc') continue;
    const steps = arcSteps(s.radiusUm, s.sweepRad, tolUm);
    const a0 = Math.atan2(s.from.yUm - s.center.yUm, s.from.xUm - s.center.xUm);
    for (let k = 1; k < steps; k++) {
      const a = a0 + (s.sweepRad * k) / steps;
      push(roundPt(s.center.xUm + Math.cos(a) * s.radiusUm, s.center.yUm + Math.sin(a) * s.radiusUm));
    }
  }
  if (out.length > 1 && samePoint(out[0], out[out.length - 1], 0.5)) out.pop();
  return out;
}

/** Fillets all corners of one polygon with a single radius (e.g. the base board in 3D). */
export function roundPolygonCornersUm(poly: ReadonlyArray<PointUm>, radiusUm: number): PointUm[] {
  if (!(radiusUm > 0) || poly.length < 3) return [...poly];
  return flattenContourUm(filletPolygonUm(poly, { convexUm: radiusUm, concaveUm: radiusUm }));
}

export function clampCornerRadiusUm(radiusUm: number | undefined): IntUm {
  if (typeof radiusUm !== 'number' || !Number.isFinite(radiusUm)) return 0;
  return Math.max(0, Math.min(MAX_CORNER_RADIUS_UM, Math.round(radiusUm)));
}

const filletCache = new WeakMap<ShieldBoardOutline, { readonly key: string; readonly result: FilletedShieldOutline }>();

/**
 * Applies `outline.cornerRadiusUm` to the outer outline and every cutout: convex material corners get
 * the full radius, concave ones at most `MAX_CONCAVE_FILLET_UM`; convex fillets never mill into
 * `protection` (mating header courtyards + margin). Results are cached per (immutable) outline.
 */
export function filletShieldOutline(
  outline: ShieldBoardOutline,
  protection: FilletProtection = NO_PROTECTION
): FilletedShieldOutline {
  const key = `${protection.marginUm}|${protection.rects.map((r) => `${r.minX},${r.minY},${r.maxX},${r.maxY}`).join(';')}`;
  const hit = filletCache.get(outline);
  if (hit && hit.key === key) return hit.result;
  const result = computeFilletedOutline(outline, protection);
  filletCache.set(outline, { key, result });
  return result;
}

function computeFilletedOutline(outline: ShieldBoardOutline, protection: FilletProtection): FilletedShieldOutline {
  const convexUm = clampCornerRadiusUm(outline.cornerRadiusUm);
  if (convexUm <= 0 || outline.polygon.length < 3) {
    return {
      outline,
      outerContour: polygonToContour(outline.polygon),
      cutoutContours: outline.cutouts.map((c) => polygonToContour(c.polygon))
    };
  }
  const radii: FilletRadiiUm = { convexUm, concaveUm: Math.min(convexUm, MAX_CONCAVE_FILLET_UM) };
  const outerContour = filletPolygonUm(outline.polygon, radii, false, protection);
  const cutoutContours = outline.cutouts.map((c) =>
    c.polygon.length >= 3 ? filletPolygonUm(c.polygon, radii, true, protection) : polygonToContour(c.polygon)
  );
  return {
    outline: {
      ...outline,
      polygon: flattenContourUm(outerContour),
      cutouts: outline.cutouts.map((c, i) => ({
        ...c,
        polygon: c.polygon.length >= 3 ? flattenContourUm(cutoutContours[i]) : c.polygon
      }))
    },
    outerContour,
    cutoutContours
  };
}
