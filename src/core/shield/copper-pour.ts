// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Copper Pour Engine (clipper2-ts Integer Paths, Thermal Reliefs & Dead-Copper Filter)
import {
  ClipType,
  EndType,
  FillRule,
  JoinType,
  PolyTree64,
  area,
  booleanOpWithPolyTree,
  difference,
  ellipse,
  inflatePaths,
  intersect,
  pointInPolygon,
  PointInPolygonResult,
  union,
  type Path64,
  type Paths64,
  type PolyPath64
} from 'clipper2-ts';
import type {
  BoardProfile,
  CopperLayerId,
  IntUm,
  PointUm,
  ShieldCopperZone,
  ShieldDocument
} from '../../types';
import { resolveEffectiveOutline } from './edge-cuts';
import { flattenGraphicItem } from './graphics-geom';
import {
  getCopperKeepOutRectsUm,
  keepOutAppliesToLayer,
  resolveAllPads,
  type ResolvedPad
} from './routing/geom';

export interface ComputedPourIsland {
  readonly id: string;
  readonly zoneId: string;
  readonly netId: string;
  readonly layer: CopperLayerId;
  readonly outer: ReadonlyArray<PointUm>;
  readonly holes: ReadonlyArray<ReadonlyArray<PointUm>>;
  readonly areaMm2: number;
}

export interface ComputedCopperPourReport {
  readonly islands: ReadonlyArray<ComputedPourIsland>;
  readonly removedDeadIslands: number;
  readonly totalAreaMm2: number;
}

function toPath64(pts: ReadonlyArray<PointUm>): Path64 {
  return pts.map((p) => ({ x: Math.round(p.xUm), y: Math.round(p.yUm) }));
}

function fromPath64(path: Path64): PointUm[] {
  return path.map((p) => ({ xUm: Math.round(p.x), yUm: Math.round(p.y) }));
}

function makeCirclePath64(cx: IntUm, cy: IntUm, radiusUm: IntUm, steps = 16): Path64 {
  const r = Math.max(50, Math.round(radiusUm));
  return ellipse({ x: Math.round(cx), y: Math.round(cy) }, r, r, steps);
}

function makeRotatedRectPath64(
  cx: IntUm,
  cy: IntUm,
  widthUm: IntUm,
  heightUm: IntUm,
  rotDeg = 0
): Path64 {
  const hw = widthUm / 2;
  const hh = heightUm / 2;
  const rad = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const corners: ReadonlyArray<readonly [number, number]> = [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh]
  ];
  return corners.map(([lx, ly]) => ({
    x: Math.round(cx + lx * cos - ly * sin),
    y: Math.round(cy + lx * sin + ly * cos)
  }));
}

function makePadShapePath64(pad: ResolvedPad): Path64 {
  if (pad.shape === 'circle' || pad.shape === 'oval') {
    return makeCirclePath64(pad.xUm, pad.yUm, Math.round(Math.max(pad.widthUm, pad.heightUm) / 2), 16);
  }
  return makeRotatedRectPath64(pad.xUm, pad.yUm, pad.widthUm, pad.heightUm, pad.rotationDeg);
}

function makeThermalSpokesPaths64(pad: ResolvedPad, spokeWidthUm: IntUm, gapUm: IntUm): Paths64 {
  const spanX = pad.widthUm + 2 * (gapUm + 450);
  const spanY = pad.heightUm + 2 * (gapUm + 450);
  const w = Math.max(150, Math.round(spokeWidthUm));
  const rot = pad.shape === 'rect' || pad.shape === 'roundrect' ? pad.rotationDeg : 0;
  return [
    makeRotatedRectPath64(pad.xUm, pad.yUm, spanX, w, rot),
    makeRotatedRectPath64(pad.xUm, pad.yUm, w, spanY, rot)
  ];
}

function pointInsidePoly64(x: number, y: number, outer: Path64, holes: ReadonlyArray<Path64>): boolean {
  const pt = { x: Math.round(x), y: Math.round(y) };
  if (pointInPolygon(pt, outer) === PointInPolygonResult.IsOutside) return false;
  for (const h of holes) {
    if (pointInPolygon(pt, h) === PointInPolygonResult.IsInside) return false;
  }
  return true;
}

function extractIslandsFromTree(
  node: PolyPath64,
  out: Array<{ outer: Path64; holes: Path64[] }>
): void {
  const count = node.count;
  for (let i = 0; i < count; i++) {
    const child = node.child(i);
    if (!child.isHole && child.poly && child.poly.length >= 3) {
      const holes: Path64[] = [];
      for (let h = 0; h < child.count; h++) {
        const holeNode = child.child(h);
        if (holeNode.isHole && holeNode.poly && holeNode.poly.length >= 3) {
          holes.push(holeNode.poly);
          // Collect any nested copper islands inside this hole recursively
          extractIslandsFromTree(holeNode, out);
        }
      }
      out.push({ outer: child.poly, holes });
    } else {
      extractIslandsFromTree(child, out);
    }
  }
}

/** The pour that covers the whole board on this layer; a zone drawn by hand is none, however large it is. */
export function findGndBoardPour(doc: ShieldDocument, layer?: CopperLayerId): ShieldCopperZone | null {
  return doc.zones.find((z) => !z.polygon && z.netId === 'NET_GND' && (!layer || z.layer === layer)) ?? null;
}

/** Shape of a zone: as drawn by hand, or the board as it is now. */
export function getZonePolygonUm(doc: ShieldDocument, zone: ShieldCopperZone): ReadonlyArray<PointUm> {
  return zone.polygon ?? resolveEffectiveOutline(doc).outline.polygon;
}

/**
 * Creates a standard GND board pour for the active design rules (`fab-standard-2layer` vs `lab-cnc-mill`). It has no
 * shape of its own, so it follows the outline. Computed islands are never serialized into `ShieldDocument`.
 */
export function createDefaultGndZone(
  doc: ShieldDocument,
  layer: CopperLayerId = 'B.Cu'
): ShieldCopperZone {
  const r = doc.rules;
  return {
    id: `zone_gnd_${layer === 'F.Cu' ? 'top' : 'bot'}`,
    netId: 'NET_GND',
    layer,
    priority: 0,
    clearanceUm: Math.max(r.minClearanceUm, r.profileId === 'lab-cnc-mill' ? 450 : 250),
    thermalRelief: true,
    thermalSpokeWidthUm: Math.max(r.minTraceWidthUm, r.profileId === 'lab-cnc-mill' ? 600 : 350),
    thermalGapUm: Math.max(r.minClearanceUm, r.profileId === 'lab-cnc-mill' ? 450 : 300),
    removeDeadCopper: true
  };
}

type RawIsland = { outer: Path64; holes: Path64[] };

/** Islands of one zone from cleaned-up paths. */
function toRawIslands(paths: Paths64): RawIsland[] {
  const tree = new PolyTree64();
  booleanOpWithPolyTree(ClipType.Union, paths, null, tree, FillRule.NonZero);
  const out: RawIsland[] = [];
  extractIslandsFromTree(tree, out);
  return out;
}

const ringAreaUm2 = (isl: RawIsland): number => Math.max(0, Math.abs(area(isl.outer)) - isl.holes.reduce((sum, h) => sum + Math.abs(area(h)), 0));
const toMm2 = (um2: number): number => Number((um2 / 1_000_000).toFixed(2));

/**
 * Zones drawn by hand below a board pour of the same net are one piece of copper with it. Left apart, the Gerber file would
 * cut the holes of one zone out of the copper of the other.
 */
function joinWithBoardPours(doc: ShieldDocument, islands: ReadonlyArray<ComputedPourIsland>): ReadonlyArray<ComputedPourIsland> {
  let out = islands;
  for (const pour of doc.zones.filter((z) => !z.polygon)) {
    const same = out.filter((i) => i.layer === pour.layer && i.netId === pour.netId);
    if (!same.some((i) => i.zoneId === pour.id) || same.every((i) => i.zoneId === pour.id)) continue;
    const joined = toRawIslands(same.flatMap((i) => [i.outer, ...i.holes].map(toPath64)));
    out = [
      ...out.filter((i) => !same.includes(i)),
      ...joined.map((isl, n) => ({
        id: `isl_${pour.id}_joined_${n}`,
        zoneId: pour.id,
        netId: pour.netId,
        layer: pour.layer,
        outer: fromPath64(isl.outer),
        holes: isl.holes.map(fromPath64),
        areaMm2: toMm2(ringAreaUm2(isl))
      }))
    ];
  }
  return out;
}

/**
 * Deterministically computes all copper pour polygons (with clearances, cutouts, copper keep-outs,
 * thermal relief spokes and optional dead-copper removal) using Clipper2 integer arithmetic.
 */
export function computeShieldCopperPours(
  doc: ShieldDocument,
  board: BoardProfile
): ComputedCopperPourReport {
  if (doc.zones.length === 0) {
    return { islands: [], removedDeadIslands: 0, totalAreaMm2: 0 };
  }

  const allPads = resolveAllPads(doc);
  const keepOuts = getCopperKeepOutRectsUm(board);
  const edgeClr = Math.max(100, doc.rules.minEdgeClearanceUm);
  const effectiveOutline = resolveEffectiveOutline(doc).outline;

  const boardInset = inflatePaths([toPath64(effectiveOutline.polygon)], -edgeClr, JoinType.Miter, EndType.Polygon);
  if (boardInset.length === 0) {
    return { islands: [], removedDeadIslands: 0, totalAreaMm2: 0 };
  }

  const cutoutObstacles: Paths64 = [];
  for (const c of effectiveOutline.cutouts) {
    if (c.polygon.length < 3) continue;
    const expanded = inflatePaths([toPath64(c.polygon)], edgeClr, JoinType.Miter, EndType.Polygon);
    for (const p of expanded) cutoutObstacles.push(p);
  }

  const sortedZones = [...doc.zones].sort((a, b) => a.priority - b.priority);
  const islands: ComputedPourIsland[] = [];
  let removedDeadIslands = 0;
  let seq = 0;

  for (const zone of sortedZones) {
    const polygon = getZonePolygonUm(doc, zone);
    if (polygon.length < 3 || zone.poured === false) continue;
    const zoneClr = Math.max(doc.rules.minClearanceUm, zone.clearanceUm);

    // 1. Intersect zone polygon with inset board outline
    let baseRegion = intersect(boardInset, [toPath64(polygon)], FillRule.NonZero);
    if (baseRegion.length === 0) continue;

    // 2. Collect cutouts, copper keep-outs & foreign copper obstacles on this layer
    const obstacles: Paths64 = [...cutoutObstacles];

    for (const ko of keepOuts) {
      if (!keepOutAppliesToLayer(ko, zone.layer)) continue;
      obstacles.push([
        { x: ko.minX - zoneClr, y: ko.minY - zoneClr },
        { x: ko.maxX + zoneClr, y: ko.minY - zoneClr },
        { x: ko.maxX + zoneClr, y: ko.maxY + zoneClr },
        { x: ko.minX - zoneClr, y: ko.maxY + zoneClr }
      ]);
    }

    const sameNetPads: ResolvedPad[] = [];
    for (const pad of allPads) {
      if (!pad.layers.includes(zone.layer)) continue;
      if (pad.kind !== 'npth' && pad.netId === zone.netId) {
        sameNetPads.push(pad);
        continue;
      }
      const padPoly = makePadShapePath64(pad);
      const clr = pad.kind === 'npth' ? edgeClr : zoneClr;
      const inflated = inflatePaths([padPoly], clr, JoinType.Round, EndType.Polygon, 2, 120);
      for (const p of inflated) obstacles.push(p);
    }

    for (const tr of doc.traces) {
      if (tr.layer !== zone.layer || tr.netId === zone.netId) continue;
      const line: Path64 = [
        { x: Math.round(tr.x1Um), y: Math.round(tr.y1Um) },
        { x: Math.round(tr.x2Um), y: Math.round(tr.y2Um) }
      ];
      const inflated = inflatePaths([line], Math.round(tr.widthUm / 2 + zoneClr), JoinType.Round, EndType.Round, 2, 120);
      for (const p of inflated) obstacles.push(p);
    }

    for (const v of doc.vias) {
      if (v.netId === zone.netId) continue;
      obstacles.push(makeCirclePath64(v.xUm, v.yUm, Math.round(v.diameterUm / 2 + zoneClr), 16));
    }

    // Subtract foreign free copper graphics on this layer
    for (const g of doc.graphics) {
      if (g.layer !== zone.layer) continue;
      if (g.netId && g.netId === zone.netId) continue;
      const flat = flattenGraphicItem(g);
      for (const seg of flat.segments) {
        const line: Path64 = [
          { x: seg.x1Um, y: seg.y1Um },
          { x: seg.x2Um, y: seg.y2Um }
        ];
        for (const p of inflatePaths([line], Math.round(seg.widthUm / 2 + zoneClr), JoinType.Round, EndType.Round, 2, 120)) {
          obstacles.push(p);
        }
      }
      for (const poly of flat.filledPolygons) {
        if (poly.length < 3) continue;
        for (const p of inflatePaths([toPath64(poly)], zoneClr, JoinType.Round, EndType.Polygon, 2, 120)) {
          obstacles.push(p);
        }
      }
    }

    const mergedObstacles = obstacles.length > 0 ? union(obstacles, FillRule.NonZero) : [];
    const availablePour =
      mergedObstacles.length > 0 ? difference(baseRegion, mergedObstacles, FillRule.NonZero) : baseRegion;
    if (availablePour.length === 0) continue;

    // 3. Apply thermal reliefs: (availablePour \ thermalGaps) U (spokes ∩ availablePour)
    let pouredPaths: Paths64 = availablePour;
    if (zone.thermalRelief && sameNetPads.length > 0) {
      const gapShapes: Paths64 = [];
      const spokeShapes: Paths64 = [];
      const gapUm = Math.max(150, zone.thermalGapUm);
      const spokeUm = Math.max(150, zone.thermalSpokeWidthUm);

      for (const pad of sameNetPads) {
        const padPoly = makePadShapePath64(pad);
        const gap = inflatePaths([padPoly], gapUm, JoinType.Round, EndType.Polygon, 2, 120);
        for (const g of gap) gapShapes.push(g);
        for (const s of makeThermalSpokesPaths64(pad, spokeUm, gapUm)) spokeShapes.push(s);
      }

      const mergedGaps = union(gapShapes, FillRule.NonZero);
      const withoutPads = difference(availablePour, mergedGaps, FillRule.NonZero);
      const clippedSpokes = intersect(union(spokeShapes, FillRule.NonZero), availablePour, FillRule.NonZero);
      pouredPaths = union([...withoutPads, ...clippedSpokes], FillRule.NonZero);
    }

    if (pouredPaths.length === 0) continue;

    // 4. Decompose into PolyTree64 (outer contour + nested holes) & apply dead-copper filter
    const rawIslands = toRawIslands(pouredPaths);

    const sameNetVias = doc.vias.filter((v) => v.netId === zone.netId);
    const sameNetTraces = doc.traces.filter((t) => t.netId === zone.netId && t.layer === zone.layer);

    for (const isl of rawIslands) {
      const netAreaUm2 = ringAreaUm2(isl);
      if (netAreaUm2 < 250_000) continue; // Drop sub-0.25 mm² manufacturing slivers

      if (zone.removeDeadCopper) {
        let anchored = false;
        for (const p of sameNetPads) {
          if (pointInsidePoly64(p.xUm, p.yUm, isl.outer, isl.holes)) {
            anchored = true;
            break;
          }
          // Check spoke anchors around thermal relief ring
          const r = Math.round(Math.max(p.widthUm, p.heightUm) / 2 + zone.thermalGapUm + 200);
          if (
            pointInsidePoly64(p.xUm + r, p.yUm, isl.outer, isl.holes) ||
            pointInsidePoly64(p.xUm - r, p.yUm, isl.outer, isl.holes) ||
            pointInsidePoly64(p.xUm, p.yUm + r, isl.outer, isl.holes) ||
            pointInsidePoly64(p.xUm, p.yUm - r, isl.outer, isl.holes)
          ) {
            anchored = true;
            break;
          }
        }
        if (!anchored) {
          for (const v of sameNetVias) {
            if (pointInsidePoly64(v.xUm, v.yUm, isl.outer, isl.holes)) {
              anchored = true;
              break;
            }
          }
        }
        if (!anchored) {
          for (const tr of sameNetTraces) {
            if (
              pointInsidePoly64(tr.x1Um, tr.y1Um, isl.outer, isl.holes) ||
              pointInsidePoly64(tr.x2Um, tr.y2Um, isl.outer, isl.holes)
            ) {
              anchored = true;
              break;
            }
          }
        }
        if (!anchored) {
          removedDeadIslands++;
          continue;
        }
      }

      islands.push({
        id: `isl_${zone.id}_${seq++}`,
        zoneId: zone.id,
        netId: zone.netId,
        layer: zone.layer,
        outer: fromPath64(isl.outer),
        holes: isl.holes.map(fromPath64),
        areaMm2: toMm2(netAreaUm2)
      });
    }
  }

  const joined = joinWithBoardPours(doc, islands);
  return {
    islands: joined,
    removedDeadIslands,
    totalAreaMm2: Number(joined.reduce((sum, i) => sum + i.areaMm2, 0).toFixed(2))
  };
}
