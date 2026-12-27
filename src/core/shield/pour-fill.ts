// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Copper of a single zone: board, cutouts, clearances to pads, traces, vias and graphics, thermal reliefs (100% DOM-Free)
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
  union,
  type Path64,
  type Paths64,
  type PolyPath64
} from 'clipper2-ts';
import type { BoardProfile, IntUm, PointUm, ShieldCopperZone, ShieldDocument } from '../../types';
import { resolveEffectiveOutline } from './edge-cuts';
import { flattenGraphicItem } from './graphics-geom';
import {
  growPaths64,
  makeCirclePath64,
  makePadShapePath64,
  makeStrokePaths64,
  makeThermalSpokesPaths64,
  pointInsidePoly64,
  toPath64
} from './pour-paths';
import { getCopperKeepOutRectsUm, keepOutAppliesToLayer, resolveAllPads, type KeepOutRectUm, type ResolvedPad } from './routing/geom';

export type RawIsland = { outer: Path64; holes: Path64[] };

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

/** Separate pieces of copper from paths that may overlap. */
export function toRawIslands(paths: Paths64): RawIsland[] {
  const tree = new PolyTree64();
  booleanOpWithPolyTree(ClipType.Union, paths, null, tree, FillRule.NonZero);
  const out: RawIsland[] = [];
  extractIslandsFromTree(tree, out);
  return out;
}

export const ringAreaUm2 = (isl: RawIsland): number => Math.max(0, Math.abs(area(isl.outer)) - isl.holes.reduce((sum, h) => sum + Math.abs(area(h)), 0));
/** Outline and holes together, as Clipper wants them. */
export const pathsOf = (islands: ReadonlyArray<RawIsland>): Paths64 => islands.flatMap((isl) => [isl.outer, ...isl.holes]);

/** What is the same for every zone of a board. */
export interface FillInput {
  readonly doc: ShieldDocument;
  readonly allPads: ReadonlyArray<ResolvedPad>;
  readonly keepOuts: ReadonlyArray<KeepOutRectUm>;
  readonly edgeClr: IntUm;
  /** The board without its edge; empty when nothing is left of it. */
  readonly boardInset: Paths64;
  readonly cutoutObstacles: Paths64;
}

export function prepareFill(doc: ShieldDocument, board: BoardProfile): FillInput {
  const edgeClr = Math.max(100, doc.rules.minEdgeClearanceUm);
  const { polygon, cutouts } = resolveEffectiveOutline(doc).outline;
  return {
    doc,
    allPads: resolveAllPads(doc),
    keepOuts: getCopperKeepOutRectsUm(board),
    edgeClr,
    boardInset: inflatePaths([toPath64(polygon)], -edgeClr, JoinType.Miter, EndType.Polygon),
    cutoutObstacles: cutouts
      .filter((c) => c.polygon.length >= 3)
      .flatMap((c) => inflatePaths([toPath64(c.polygon)], edgeClr, JoinType.Miter, EndType.Polygon))
  };
}

const ownPadsOf = (pads: ReadonlyArray<ResolvedPad>, zone: ShieldCopperZone): ResolvedPad[] =>
  pads.filter((p) => p.kind !== 'npth' && p.netId === zone.netId && p.layers.includes(zone.layer));

/** Dead-copper test: does a pad, a via or a trace of the net reach this island? */
export function isAnchored({ doc, allPads }: FillInput, zone: ShieldCopperZone, isl: RawIsland): boolean {
  const ofNet = (x: { netId: string }): boolean => x.netId === zone.netId;
  const has = (xUm: IntUm, yUm: IntUm): boolean => pointInsidePoly64(xUm, yUm, isl.outer, isl.holes);
  return (
    ownPadsOf(allPads, zone).some((p) => {
      if (has(p.xUm, p.yUm)) return true;
      // Spokes around the thermal relief ring
      const r = Math.round(Math.max(p.widthUm, p.heightUm) / 2 + zone.thermalGapUm + 200);
      return has(p.xUm + r, p.yUm) || has(p.xUm - r, p.yUm) || has(p.xUm, p.yUm + r) || has(p.xUm, p.yUm - r);
    }) ||
    doc.vias.some((v) => ofNet(v) && has(v.xUm, v.yUm)) ||
    doc.traces.some((tr) => ofNet(tr) && tr.layer === zone.layer && (has(tr.x1Um, tr.y1Um) || has(tr.x2Um, tr.y2Um)))
  );
}

/** Where a zone of another net leaves only the room of a pad free, the copper below that pad is no zone any more. */
export function liesUnderOwnPads({ allPads }: FillInput, zone: ShieldCopperZone, isl: RawIsland): boolean {
  const pads = ownPadsOf(allPads, zone).map(makePadShapePath64);
  if (pads.length === 0) return false;
  const covered = union(inflatePaths(pads, 20, JoinType.Miter, EndType.Polygon), FillRule.NonZero);
  return difference(pathsOf([isl]), covered, FillRule.NonZero).length === 0;
}

/** Copper of one zone, dead islands included. `taken` is the room that zones before it take: other nets with their clearance, and its own net. */
export function fillZone(input: FillInput, zone: ShieldCopperZone, polygon: ReadonlyArray<PointUm>, taken: Paths64): RawIsland[] {
  const { doc, allPads, keepOuts, edgeClr, boardInset, cutoutObstacles } = input;
  if (polygon.length < 3) return [];
  const zoneClr = Math.max(doc.rules.minClearanceUm, zone.clearanceUm);

  // 1. Intersect zone polygon with inset board outline, without what the zones before it take
  const onBoard = intersect(boardInset, [toPath64(polygon)], FillRule.NonZero);
  const baseRegion = taken.length > 0 ? difference(onBoard, union(taken, FillRule.NonZero), FillRule.NonZero) : onBoard;
  if (baseRegion.length === 0) return [];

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
    obstacles.push(...growPaths64([padPoly], clr));
  }

  for (const tr of doc.traces) {
    if (tr.layer !== zone.layer || tr.netId === zone.netId) continue;
    obstacles.push(...makeStrokePaths64(tr, zoneClr));
  }

  for (const v of doc.vias) {
    if (v.netId === zone.netId) continue;
    obstacles.push(makeCirclePath64(v.xUm, v.yUm, v.diameterUm / 2 + zoneClr));
  }

  // Subtract foreign free copper graphics on this layer
  for (const g of doc.graphics) {
    if (g.layer !== zone.layer) continue;
    if (g.netId && g.netId === zone.netId) continue;
    const flat = flattenGraphicItem(g);
    for (const seg of flat.segments) obstacles.push(...makeStrokePaths64(seg, zoneClr));
    for (const poly of flat.filledPolygons) {
      if (poly.length >= 3) obstacles.push(...growPaths64([toPath64(poly)], zoneClr));
    }
  }

  const mergedObstacles = obstacles.length > 0 ? union(obstacles, FillRule.NonZero) : [];
  const availablePour =
    mergedObstacles.length > 0 ? difference(baseRegion, mergedObstacles, FillRule.NonZero) : baseRegion;
  if (availablePour.length === 0) return [];

  // 3. Apply thermal reliefs: (availablePour \ thermalGaps) U (spokes ∩ availablePour)
  let pouredPaths: Paths64 = availablePour;
  if (zone.thermalRelief && sameNetPads.length > 0) {
    const gapShapes: Paths64 = [];
    const spokeShapes: Paths64 = [];
    const gapUm = Math.max(150, zone.thermalGapUm);
    const spokeUm = Math.max(150, zone.thermalSpokeWidthUm);

    for (const pad of sameNetPads) {
      const padPoly = makePadShapePath64(pad);
      gapShapes.push(...growPaths64([padPoly], gapUm));
      spokeShapes.push(...makeThermalSpokesPaths64(pad, spokeUm, gapUm));
    }

    const mergedGaps = union(gapShapes, FillRule.NonZero);
    const withoutPads = difference(availablePour, mergedGaps, FillRule.NonZero);
    const clippedSpokes = intersect(union(spokeShapes, FillRule.NonZero), availablePour, FillRule.NonZero);
    pouredPaths = union([...withoutPads, ...clippedSpokes], FillRule.NonZero);
  }

  // 4. Decompose into PolyTree64 (outer contour + nested holes)
  return toRawIslands(pouredPaths);
}
