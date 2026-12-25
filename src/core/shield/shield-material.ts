// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Shield PCB Material Geometry (outline minus cutouts, minimum-web cleanup) for Slab Collisions & Cutout State
import {
  ClipType,
  EndType,
  FillRule,
  JoinType,
  PolyTree64,
  area,
  booleanOpWithPolyTree,
  difference,
  inflatePaths,
  intersect,
  type Path64,
  type PolyPath64,
  type Paths64
} from 'clipper2-ts';
import type {
  AssemblyBoardLayer,
  AssemblyCollisionIssue,
  AssemblySolidBody,
  IntUm,
  PointUm,
  ShieldOutlineRectUm
} from '../../types';

/** Narrowest PCB material web (between two cutouts, or a cutout and the board edge) a fab can route reliably. */
export const MIN_WEB_UM: IntUm = 2000;
/** Same 0.1 mm tolerance as the AABB body-vs-body checks in the assembly IR. */
const SLAB_TOLERANCE_UM = 100;
/** Ignore material hits smaller than 0.1 mm × 0.1 mm. */
const MIN_HIT_AREA_UM2 = 10_000;

function toPath64(poly: ReadonlyArray<PointUm>): Path64 {
  return poly.map((p) => ({ x: Math.round(p.xUm), y: Math.round(p.yUm) }));
}

function rectToPath64(r: ShieldOutlineRectUm): Path64 {
  return [
    { x: Math.round(r.minX), y: Math.round(r.minY) },
    { x: Math.round(r.maxX), y: Math.round(r.minY) },
    { x: Math.round(r.maxX), y: Math.round(r.maxY) },
    { x: Math.round(r.minX), y: Math.round(r.maxY) }
  ];
}

/** Shield PCB material as integer clipper paths: the outer outline minus every cutout polygon. */
export function buildShieldMaterialPaths(
  polygon: ReadonlyArray<PointUm>,
  cutouts: ReadonlyArray<ReadonlyArray<PointUm>>
): Paths64 {
  if (polygon.length < 3) return [];
  const outer: Paths64 = [toPath64(polygon)];
  const holes: Paths64 = cutouts.filter((c) => c.length >= 3).map(toPath64);
  return holes.length > 0 ? difference(outer, holes, FillRule.NonZero) : outer;
}

/**
 * Morphological opening of the material (inflate −δ, then +δ, square miter joins, δ just below
 * `minWebUm / 2`), intersected with the material so it never adds any.
 */
function openMaterial(material: Paths64, minWebUm: IntUm): Paths64 {
  // 1 µm below half: a web of exactly `minWebUm` keeps a 2 µm core and grows back to full width
  const half = Math.floor(minWebUm / 2) - 1;
  if (half <= 0) return material;
  return intersect(
    inflatePaths(inflatePaths(material, -half, JoinType.Miter, EndType.Polygon), half, JoinType.Miter, EndType.Polygon),
    material,
    FillRule.NonZero
  );
}

/**
 * Minimum-web cleanup: the opening of the material equals a closing of the cutouts, so every web narrower
 * than `minWebUm` disappears, merging its neighbouring cutouts (or a cutout and the outside). `keepPaths`
 * (e.g. mating header protection) is unioned back so it is never trimmed.
 */
export function enforceMinimumWebUm(material: Paths64, minWebUm: IntUm, keepPaths: Paths64 = []): PolyTree64 {
  const opened = openMaterial(material, minWebUm);
  const keep = keepPaths.length > 0 ? intersect(keepPaths, material, FillRule.NonZero) : [];
  const tree = new PolyTree64();
  booleanOpWithPolyTree(ClipType.Union, opened, keep, tree, FillRule.NonZero);
  return tree;
}

/** A piece of material that the minimum-web opening would remove (#105). */
export interface ThinMaterialWeb {
  readonly boundsUm: ShieldOutlineRectUm;
  readonly centerUm: PointUm;
  /** Web width: the smallest opening size that removes the piece (exact for straight webs and rings). */
  readonly widthUm: IntUm;
  readonly areaUm2: number;
}

/** Removed pieces thinner or smaller than this are numerical slivers of the offsetting (e.g. on flattened arcs), not webs. */
const MIN_WEB_PIECE_THICKNESS_UM = 50;
const MIN_WEB_PIECE_AREA_UM2 = 10_000;
/** Each width costs a bisection of openings: measure the largest pieces only (bounds the DRC on odd outlines). */
const MAX_MEASURED_WEB_PIECES = 16;

function netAreaUm2(paths: Paths64): number {
  // Clipper returns outers and holes with opposite orientation, so the signed sum is the net area
  let signed = 0;
  for (const p of paths) signed += area(p);
  return Math.abs(signed);
}

/**
 * Width of the web a removed piece belongs to: bisects the smallest opening size that removes at least
 * 10 % of the piece (~1 µm). Tapered webs report a value close to their narrowest point.
 */
function webWidthUm(material: Paths64, piece: Paths64, pieceAreaUm2: number, minWebUm: IntUm): number {
  let lo = 0;
  let hi = minWebUm;
  for (let k = 0; k < 11; k++) {
    const mid = (lo + hi) / 2;
    const removed = intersect(difference(material, openMaterial(material, mid), FillRule.NonZero), piece, FillRule.NonZero);
    if (netAreaUm2(removed) >= 0.1 * pieceAreaUm2) hi = mid;
    else lo = mid;
  }
  return hi;
}

function pathBounds(path: Path64): ShieldOutlineRectUm {
  const xs = path.map((p) => p.x);
  const ys = path.map((p) => p.y);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

/**
 * Every material web narrower than `minWebUm` (the pieces `enforceMinimumWebUm` would remove),
 * narrowest first. Same square opening as the auto-cutout cleanup, so both agree on what a web is.
 */
export function findThinMaterialWebsUm(material: Paths64, minWebUm: IntUm = MIN_WEB_UM): ThinMaterialWeb[] {
  if (material.length === 0) return [];
  const tree = new PolyTree64();
  booleanOpWithPolyTree(ClipType.Difference, material, openMaterial(material, minWebUm), tree, FillRule.NonZero);
  const pieces: Array<{ readonly outer: Path64; readonly paths: Paths64; readonly areaUm2: number }> = [];
  // Outer pieces sit at even depth; their children are holes, whose children are nested outer pieces again
  const visit = (node: PolyPath64, isOuter: boolean): void => {
    for (let i = 0; i < node.count; i++) {
      const child = node.child(i);
      if (isOuter && child.polygon && child.polygon.length >= 3) {
        const holes: Paths64 = [];
        for (let j = 0; j < child.count; j++) {
          const h = child.child(j).polygon;
          if (h && h.length >= 3) holes.push(h);
        }
        const net = Math.abs(area(child.polygon)) - holes.reduce((s, h) => s + Math.abs(area(h)), 0);
        if (net >= MIN_WEB_PIECE_AREA_UM2) pieces.push({ outer: child.polygon, paths: [child.polygon, ...holes], areaUm2: net });
      }
      visit(child, !isOuter);
    }
  };
  visit(tree, true);
  const webs: ThinMaterialWeb[] = [];
  for (const piece of pieces.sort((a, b) => b.areaUm2 - a.areaUm2).slice(0, MAX_MEASURED_WEB_PIECES)) {
    const widthUm = webWidthUm(material, piece.paths, piece.areaUm2, minWebUm);
    if (widthUm < MIN_WEB_PIECE_THICKNESS_UM) continue;
    const b = pathBounds(piece.outer);
    webs.push({
      boundsUm: b,
      centerUm: { xUm: Math.round((b.minX + b.maxX) / 2), yUm: Math.round((b.minY + b.maxY) / 2) },
      widthUm: Math.round(widthUm),
      areaUm2: piece.areaUm2
    });
  }
  return webs.sort((a, b) => a.widthUm - b.widthUm || a.centerUm.yUm - b.centerUm.yUm || a.centerUm.xUm - b.centerUm.xUm);
}

/** Net PCB material area (µm²) inside an axis-aligned rectangle (holes inside the rectangle are subtracted). */
export function materialAreaInRectUm2(material: Paths64, rect: ShieldOutlineRectUm): number {
  if (material.length === 0 || rect.maxX <= rect.minX || rect.maxY <= rect.minY) return 0;
  return netAreaUm2(intersect(material, [rectToPath64(rect)], FillRule.NonZero));
}

/**
 * Builds the material once and returns a predicate telling whether an axis-aligned rectangle lies
 * completely on PCB material (no notch, cutout window or outer edge inside it).
 */
export function createMaterialRectTest(
  polygon: ReadonlyArray<PointUm>,
  cutouts: ReadonlyArray<ReadonlyArray<PointUm>>
): (rect: ShieldOutlineRectUm) => boolean {
  const material = buildShieldMaterialPaths(polygon, cutouts);
  return (rect) => {
    const rectArea = (rect.maxX - rect.minX) * (rect.maxY - rect.minY);
    if (rectArea <= 0) return false;
    return materialAreaInRectUm2(material, rect) >= rectArea - MIN_HIT_AREA_UM2;
  };
}

/**
 * Shield PCB slab vs base-board bodies: reports every base body whose Z range enters the shield slab
 * (> 0.1 mm) while its footprint still lies under PCB material (outline minus cutouts).
 * Footprints are AABBs inset by 0.1 mm, so a body that only touches a cutout edge stays clean.
 */
export function findShieldSlabCollisions(
  shieldLayer: AssemblyBoardLayer,
  baseBodies: ReadonlyArray<AssemblySolidBody>
): AssemblyCollisionIssue[] {
  const zMin = shieldLayer.zBottomUm;
  const zMax = zMin + shieldLayer.thicknessUm;
  const out: AssemblyCollisionIssue[] = [];
  let material: Paths64 | null = null;
  for (const bb of baseBodies) {
    const a = bb.aabbUm;
    const oz = Math.min(a.maxZ, zMax) - Math.max(a.minZ, zMin);
    if (oz <= SLAB_TOLERANCE_UM) continue;
    material ??= buildShieldMaterialPaths(shieldLayer.outlinePolygon, shieldLayer.cutouts);
    const hitArea = materialAreaInRectUm2(material, {
      minX: a.minX + SLAB_TOLERANCE_UM,
      minY: a.minY + SLAB_TOLERANCE_UM,
      maxX: a.maxX - SLAB_TOLERANCE_UM,
      maxY: a.maxY - SLAB_TOLERANCE_UM
    });
    if (hitArea < MIN_HIT_AREA_UM2) continue;
    out.push({
      severity: 'error',
      bodyAId: shieldLayer.id,
      bodyBId: bb.id,
      overlapVolumeUm3: Math.round(hitArea * oz),
      message: `Shield PCB collides mechanically with base-board ${bb.label} (add a cutout or shrink the outline)`,
      xUm: Math.round((a.minX + a.maxX) / 2),
      yUm: Math.round((a.minY + a.maxY) / 2)
    });
  }
  return out;
}
