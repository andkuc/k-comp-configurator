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
 * Minimum-web cleanup: morphological opening of the material (inflate −δ, then +δ, square miter joins,
 * δ just below `minWebUm / 2`). This equals a closing of the cutouts: every web narrower than `minWebUm`
 * disappears, merging its neighbouring cutouts (or a cutout and the outside). The opening never adds
 * material, and `keepPaths` (e.g. mating header protection) is unioned back so it is never trimmed.
 */
export function enforceMinimumWebUm(material: Paths64, minWebUm: IntUm, keepPaths: Paths64 = []): PolyTree64 {
  // 1 µm below half: a web of exactly `minWebUm` keeps a 2 µm core and grows back to full width
  const half = Math.floor(minWebUm / 2) - 1;
  const opened =
    half > 0
      ? intersect(
          inflatePaths(inflatePaths(material, -half, JoinType.Miter, EndType.Polygon), half, JoinType.Miter, EndType.Polygon),
          material,
          FillRule.NonZero
        )
      : material;
  const keep = keepPaths.length > 0 ? intersect(keepPaths, material, FillRule.NonZero) : [];
  const tree = new PolyTree64();
  booleanOpWithPolyTree(ClipType.Union, opened, keep, tree, FillRule.NonZero);
  return tree;
}

/** Net PCB material area (µm²) inside an axis-aligned rectangle (holes inside the rectangle are subtracted). */
export function materialAreaInRectUm2(material: Paths64, rect: ShieldOutlineRectUm): number {
  if (material.length === 0 || rect.maxX <= rect.minX || rect.maxY <= rect.minY) return 0;
  const hit = intersect(material, [rectToPath64(rect)], FillRule.NonZero);
  // Clipper returns outers and holes with opposite orientation, so the signed sum is the net area
  let signed = 0;
  for (const p of hit) signed += area(p);
  return Math.abs(signed);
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
      message: `Shield PCB collides mechanically with base-board ${bb.label} (add a cutout or shrink the outline)`
    });
  }
  return out;
}
