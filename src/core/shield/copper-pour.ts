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
  inflatePaths,
  intersect,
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
import { orderZonesForFill } from './pour-order';
import {
  fromPath64,
  makeCirclePath64,
  makePadShapePath64,
  makeThermalSpokesPaths64,
  pointInsidePoly64,
  toPath64
} from './pour-paths';
import {
  getCopperKeepOutRectsUm,
  keepOutAppliesToLayer,
  resolveAllPads,
  type KeepOutRectUm,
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

/** A zone that has no copper at all, because zones of other nets that come before it take its room (#199). */
export interface DisplacedZone {
  readonly zoneId: string;
  readonly byZoneIds: ReadonlyArray<string>;
}

export interface ComputedCopperPourReport {
  readonly islands: ReadonlyArray<ComputedPourIsland>;
  readonly displaced: ReadonlyArray<DisplacedZone>;
  readonly removedDeadIslands: number;
  readonly totalAreaMm2: number;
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

/** What is the same for every zone of a board. */
interface FillInput {
  readonly doc: ShieldDocument;
  readonly allPads: ReadonlyArray<ResolvedPad>;
  readonly keepOuts: ReadonlyArray<KeepOutRectUm>;
  readonly edgeClr: IntUm;
  readonly boardInset: Paths64;
  readonly cutoutObstacles: Paths64;
}

interface ZoneFill {
  readonly islands: ReadonlyArray<RawIsland>;
  readonly removedDead: number;
}

const NO_COPPER: ZoneFill = { islands: [], removedDead: 0 };

/** Dead-copper test: does a pad, a via or a trace of the net reach this island? */
function isAnchored(
  isl: RawIsland,
  zone: ShieldCopperZone,
  pads: ReadonlyArray<ResolvedPad>,
  vias: ShieldDocument['vias'],
  traces: ShieldDocument['traces']
): boolean {
  const has = (xUm: IntUm, yUm: IntUm): boolean => pointInsidePoly64(xUm, yUm, isl.outer, isl.holes);
  return (
    pads.some((p) => {
      if (has(p.xUm, p.yUm)) return true;
      // Spokes around the thermal relief ring
      const r = Math.round(Math.max(p.widthUm, p.heightUm) / 2 + zone.thermalGapUm + 200);
      return has(p.xUm + r, p.yUm) || has(p.xUm - r, p.yUm) || has(p.xUm, p.yUm + r) || has(p.xUm, p.yUm - r);
    }) ||
    vias.some((v) => has(v.xUm, v.yUm)) ||
    traces.some((tr) => has(tr.x1Um, tr.y1Um) || has(tr.x2Um, tr.y2Um))
  );
}

/** Copper of one zone. `foreignPours` is the room of the zones of other nets that come before it, clearance included. */
function fillZone(input: FillInput, zone: ShieldCopperZone, foreignPours: Paths64): ZoneFill {
  const { doc, allPads, keepOuts, edgeClr, boardInset, cutoutObstacles } = input;
  const polygon = getZonePolygonUm(doc, zone);
  if (polygon.length < 3) return NO_COPPER;
  const zoneClr = Math.max(doc.rules.minClearanceUm, zone.clearanceUm);

  // 1. Intersect zone polygon with inset board outline, without the room of the zones that come before it
  const onBoard = intersect(boardInset, [toPath64(polygon)], FillRule.NonZero);
  const baseRegion = foreignPours.length > 0 ? difference(onBoard, union(foreignPours, FillRule.NonZero), FillRule.NonZero) : onBoard;
  if (baseRegion.length === 0) return NO_COPPER;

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
  if (availablePour.length === 0) return NO_COPPER;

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

  // 4. Decompose into PolyTree64 (outer contour + nested holes) & apply dead-copper filter
  const rawIslands = toRawIslands(pouredPaths);
  const kept: RawIsland[] = [];
  let removedDead = 0;

  const sameNetVias = doc.vias.filter((v) => v.netId === zone.netId);
  const sameNetTraces = doc.traces.filter((t) => t.netId === zone.netId && t.layer === zone.layer);

  for (const isl of rawIslands) {
    const netAreaUm2 = ringAreaUm2(isl);
    if (netAreaUm2 < 250_000) continue; // Drop sub-0.25 mm² manufacturing slivers

    if (zone.removeDeadCopper && !isAnchored(isl, zone, sameNetPads, sameNetVias, sameNetTraces)) {
      removedDead++;
      continue;
    }
    kept.push(isl);
  }
  return { islands: kept, removedDead };
}

interface FilledZone {
  readonly zone: ShieldCopperZone;
  readonly copper: Paths64;
}

/** A round corner made of straight pieces cuts inwards by up to this much. */
const ARC_ERROR_UM = 5;

/** The room that each earlier zone of another net on this layer takes: its copper and the larger clearance of the two, also at corners. */
function roomOfForeignPours(doc: ShieldDocument, zone: ShieldCopperZone, filled: ReadonlyArray<FilledZone>): Array<{ zoneId: string; room: Paths64 }> {
  return filled
    .filter((f) => f.zone.layer === zone.layer && f.zone.netId !== zone.netId && f.copper.length > 0)
    .map((f) => {
      const gapUm = Math.max(doc.rules.minClearanceUm, zone.clearanceUm, f.zone.clearanceUm);
      return { zoneId: f.zone.id, room: inflatePaths(f.copper, gapUm + ARC_ERROR_UM, JoinType.Round, EndType.Polygon, 2, ARC_ERROR_UM) };
    });
}

/** Where a zone of another net leaves only the room of a pad free, the copper below that pad is no zone any more. */
function liesUnderOwnPads(isl: RawIsland, input: FillInput, zone: ShieldCopperZone): boolean {
  const pads = input.allPads.filter((p) => p.kind !== 'npth' && p.netId === zone.netId && p.layers.includes(zone.layer)).map(makePadShapePath64);
  if (pads.length === 0) return false;
  const covered = inflatePaths(pads, ARC_ERROR_UM, JoinType.Miter, EndType.Polygon);
  return difference([isl.outer, ...isl.holes], union(covered, FillRule.NonZero), FillRule.NonZero).length === 0;
}

/** The zones that leave this one without copper; empty when it would have none without them either. */
function findDisplacingZones(input: FillInput, zone: ShieldCopperZone, foreign: ReadonlyArray<{ zoneId: string; room: Paths64 }>): string[] {
  if (foreign.length === 0) return [];
  const alone = fillZone(input, zone, []).islands.flatMap((isl) => [isl.outer, ...isl.holes]);
  return alone.length === 0 ? [] : foreign.filter((f) => intersect(alone, f.room, FillRule.NonZero).length > 0).map((f) => f.zoneId);
}

/**
 * Deterministically computes all copper pour polygons (with clearances, cutouts, copper keep-outs,
 * thermal relief spokes and optional dead-copper removal) using Clipper2 integer arithmetic. Zones of different nets
 * never share copper: each one leaves room for those that come before it (`orderZonesForFill`, #199).
 */
export function computeShieldCopperPours(
  doc: ShieldDocument,
  board: BoardProfile
): ComputedCopperPourReport {
  if (doc.zones.length === 0) {
    return { islands: [], displaced: [], removedDeadIslands: 0, totalAreaMm2: 0 };
  }

  const allPads = resolveAllPads(doc);
  const keepOuts = getCopperKeepOutRectsUm(board);
  const edgeClr = Math.max(100, doc.rules.minEdgeClearanceUm);
  const effectiveOutline = resolveEffectiveOutline(doc).outline;

  const boardInset = inflatePaths([toPath64(effectiveOutline.polygon)], -edgeClr, JoinType.Miter, EndType.Polygon);
  if (boardInset.length === 0) {
    return { islands: [], displaced: [], removedDeadIslands: 0, totalAreaMm2: 0 };
  }

  const cutoutObstacles: Paths64 = [];
  for (const c of effectiveOutline.cutouts) {
    if (c.polygon.length < 3) continue;
    const expanded = inflatePaths([toPath64(c.polygon)], edgeClr, JoinType.Miter, EndType.Polygon);
    for (const p of expanded) cutoutObstacles.push(p);
  }

  const input: FillInput = { doc, allPads, keepOuts, edgeClr, boardInset, cutoutObstacles };
  const filled: FilledZone[] = [];
  const displaced: DisplacedZone[] = [];
  const islands: ComputedPourIsland[] = [];
  let removedDeadIslands = 0;
  let seq = 0;

  for (const zone of orderZonesForFill(doc.zones)) {
    if (zone.poured === false) continue;
    const foreign = roomOfForeignPours(doc, zone, filled);
    const fill = fillZone(input, zone, foreign.flatMap((f) => f.room));
    const kept = foreign.length > 0 ? fill.islands.filter((isl) => !liesUnderOwnPads(isl, input, zone)) : fill.islands;
    filled.push({ zone, copper: kept.flatMap((isl) => [isl.outer, ...isl.holes]) });
    removedDeadIslands += fill.removedDead;
    if (kept.length === 0) {
      const byZoneIds = findDisplacingZones(input, zone, foreign);
      if (byZoneIds.length > 0) displaced.push({ zoneId: zone.id, byZoneIds });
    }
    for (const isl of kept) {
      islands.push({
        id: `isl_${zone.id}_${seq++}`,
        zoneId: zone.id,
        netId: zone.netId,
        layer: zone.layer,
        outer: fromPath64(isl.outer),
        holes: isl.holes.map(fromPath64),
        areaMm2: toMm2(ringAreaUm2(isl))
      });
    }
  }

  const joined = joinWithBoardPours(doc, islands);
  return {
    islands: joined,
    displaced,
    removedDeadIslands,
    totalAreaMm2: Number(joined.reduce((sum, i) => sum + i.areaMm2, 0).toFixed(2))
  };
}
