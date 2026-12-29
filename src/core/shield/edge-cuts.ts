// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Hybrid Edge.Cuts Resolver (Auto-Cutouts in Parametric Mode, Free Custom Outline Mode & Contour Validation)
import type {
  BoardProfile,
  IntUm,
  PointUm,
  ShieldBoardOutline,
  ShieldDocument,
  ShieldGraphicItem,
  ShieldOutlineMode
} from '../../types';
import { flattenGraphicItem } from './graphics-geom';
import { getHeaderFilletProtection, rebuildShieldOutlineFromRect } from './outline-editor';
import { filletShieldOutline, polygonToContour, type OutlineContour } from './outline-fillet';
import { distPointsUm, pointInPolygonUm, segmentsIntersect } from './routing/geom';

export interface EdgeCutsValidationIssue {
  readonly code: 'DRC_EDGE_CUTS_OPEN' | 'DRC_EDGE_CUTS_SELF_INTERSECT' | 'DRC_CUSTOM_OUTLINE_INVALID';
  readonly message: string;
  readonly xUm?: IntUm;
  readonly yUm?: IntUm;
}

export interface EffectiveShieldOutline {
  readonly mode: ShieldOutlineMode;
  /** Effective outline; in parametric mode polygon & cutouts carry the flattened `cornerRadiusUm` fillets. */
  readonly outline: ShieldBoardOutline;
  /** Exact Edge.Cuts contours (lines + fillet arcs) for fab exports; `cutouts` aligns with `outline.cutouts`. */
  readonly contours: { readonly outer: OutlineContour; readonly cutouts: ReadonlyArray<OutlineContour> };
  readonly userCutoutPolygons: ReadonlyArray<ReadonlyArray<PointUm>>;
  readonly openChains: ReadonlyArray<ReadonlyArray<PointUm>>;
  readonly issues: ReadonlyArray<EdgeCutsValidationIssue>;
}

const CHAIN_TOL_UM = 160;

/** Synthetic Edge.Cuts graphics written by `convertOutlineToCustomEdgeCuts` (outer outline + frozen cutouts). */
const FROZEN_OUTER_OUTLINE_ID = 'edge_outer_outline';
const FROZEN_CUTOUT_ID_PREFIX = 'edge_auto_cutout_';

/** They belong to custom mode; in parametric mode they would become user cutouts (#111). */
function isFrozenOutlineGraphicId(id: string): boolean {
  return id === FROZEN_OUTER_OUTLINE_ID || id.startsWith(FROZEN_CUTOUT_ID_PREFIX);
}

function straightContours(outline: ShieldBoardOutline): EffectiveShieldOutline['contours'] {
  return { outer: polygonToContour(outline.polygon), cutouts: outline.cutouts.map((c) => polygonToContour(c.polygon)) };
}

export function polygonAreaAbsUm2(poly: ReadonlyArray<PointUm>): number {
  if (poly.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    sum += a.xUm * b.yUm - b.xUm * a.yUm;
  }
  return Math.abs(sum) * 0.5;
}

function polygonCentroidUm(poly: ReadonlyArray<PointUm>): PointUm {
  const n = Math.max(1, poly.length);
  return {
    xUm: Math.round(poly.reduce((acc, p) => acc + p.xUm, 0) / n),
    yUm: Math.round(poly.reduce((acc, p) => acc + p.yUm, 0) / n)
  };
}

function hasSelfIntersection(poly: ReadonlyArray<PointUm>): PointUm | null {
  const n = poly.length;
  if (n < 4) return null;
  for (let i = 0; i < n; i++) {
    const a1 = poly[i];
    const a2 = poly[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const b1 = poly[j];
      const b2 = poly[(j + 1) % n];
      // Ignore shared corner endpoints
      if (
        distPointsUm(a1.xUm, a1.yUm, b1.xUm, b1.yUm) < 20 ||
        distPointsUm(a1.xUm, a1.yUm, b2.xUm, b2.yUm) < 20 ||
        distPointsUm(a2.xUm, a2.yUm, b1.xUm, b1.yUm) < 20 ||
        distPointsUm(a2.xUm, a2.yUm, b2.xUm, b2.yUm) < 20
      ) {
        continue;
      }
      if (segmentsIntersect(a1.xUm, a1.yUm, a2.xUm, a2.yUm, b1.xUm, b1.yUm, b2.xUm, b2.yUm)) {
        return {
          xUm: Math.round((a1.xUm + a2.xUm + b1.xUm + b2.xUm) / 4),
          yUm: Math.round((a1.yUm + a2.yUm + b1.yUm + b2.yUm) / 4)
        };
      }
    }
  }
  return null;
}

/** A closed Edge.Cuts loop and the graphics it is built from (several for chained loose segments). */
interface EdgeLoop {
  readonly poly: PointUm[];
  readonly graphicIds: ReadonlyArray<string>;
}

interface EdgeSegment {
  readonly a: PointUm;
  readonly b: PointUm;
  readonly graphicId: string;
}

const nearUm = (p: PointUm, q: PointUm): boolean => distPointsUm(p.xUm, p.yUm, q.xUm, q.yUm) <= CHAIN_TOL_UM;

/**
 * Chains open `Edge.Cuts` line/arc segments into closed loops (when endpoints meet within `CHAIN_TOL_UM`)
 * and returns any leftover open chains for DRC validation.
 */
function chainOpenEdgeSegments(segments: ReadonlyArray<EdgeSegment>): { loops: EdgeLoop[]; openChains: PointUm[][] } {
  const remaining = [...segments];
  const loops: EdgeLoop[] = [];
  const openChains: PointUm[][] = [];

  while (remaining.length > 0) {
    const seed = remaining.shift()!;
    const chain: PointUm[] = [seed.a, seed.b];
    const graphicIds = new Set([seed.graphicId]);
    let extended = true;

    while (extended && remaining.length > 0) {
      extended = false;
      const head = chain[0];
      const tail = chain[chain.length - 1];

      for (let i = 0; i < remaining.length; i++) {
        const seg = remaining[i];
        if (nearUm(tail, seg.a)) chain.push(seg.b);
        else if (nearUm(tail, seg.b)) chain.push(seg.a);
        else if (nearUm(head, seg.b)) chain.unshift(seg.a);
        else if (nearUm(head, seg.a)) chain.unshift(seg.b);
        else continue;
        graphicIds.add(seg.graphicId);
        remaining.splice(i, 1);
        extended = true;
        break;
      }
    }

    if (chain.length >= 4 && nearUm(chain[0], chain[chain.length - 1])) {
      loops.push({ poly: chain.slice(0, -1), graphicIds: [...graphicIds] });
    } else {
      openChains.push(chain);
    }
  }

  return { loops, openChains };
}

/** Closed Edge.Cuts loops (closed shapes + chained loose segments) with their source graphics, plus open chains. */
function collectEdgeLoops(edgeGraphics: ReadonlyArray<ShieldGraphicItem>): { loops: EdgeLoop[]; openChains: PointUm[][] } {
  const loops: EdgeLoop[] = [];
  const looseSegments: EdgeSegment[] = [];
  for (const g of edgeGraphics) {
    const flat = flattenGraphicItem(g);
    if (flat.closedLoops.length > 0) {
      for (const lp of flat.closedLoops) {
        if (lp.length >= 3) loops.push({ poly: [...lp], graphicIds: [g.id] });
      }
      continue;
    }
    for (const seg of flat.segments) {
      if (distPointsUm(seg.x1Um, seg.y1Um, seg.x2Um, seg.y2Um) >= 20) {
        looseSegments.push({ a: { xUm: seg.x1Um, yUm: seg.y1Um }, b: { xUm: seg.x2Um, yUm: seg.y2Um }, graphicId: g.id });
      }
    }
  }
  const chained = chainOpenEdgeSegments(looseSegments);
  return { loops: [...loops, ...chained.loops], openChains: chained.openChains };
}

/** Loops of at least 0.5 mm², largest first: in custom mode the first one is the board outline. */
function validLoopsLargestFirst(loops: ReadonlyArray<EdgeLoop>): Array<EdgeLoop & { readonly areaUm2: number }> {
  return loops
    .map((l) => ({ ...l, areaUm2: polygonAreaAbsUm2(l.poly) }))
    .filter((entry) => entry.areaUm2 >= 500_000)
    .sort((a, b) => b.areaUm2 - a.areaUm2);
}

/**
 * Resolves the effective board outline & cutouts combining `doc.outline` with all user-drawn
 * `Edge.Cuts` graphic items:
 * - In `parametric` mode: outer outline stays `doc.outline.polygon`; closed inner `Edge.Cuts` shapes
 *   automatically become board milling cutouts (`cutouts`) for DRC, Copper Pour, 3D and all exports.
 * - In `custom-edge-cuts` mode: largest closed `Edge.Cuts` loop defines the outer board outline,
 *   and nested closed loops become cutouts.
 */
export function resolveEffectiveOutline(doc: ShieldDocument): EffectiveShieldOutline {
  const mode: ShieldOutlineMode = doc.outline.mode ?? 'parametric';
  const edgeGraphics = doc.graphics.filter((g) => g.layer === 'Edge.Cuts');
  // Parametric outlines get their corner radius here (custom Edge.Cuts geometry stays exactly as drawn)
  const filleted = mode === 'parametric' ? filletShieldOutline(doc.outline, getHeaderFilletProtection(doc)) : null;

  if (filleted && edgeGraphics.length === 0) {
    return {
      mode,
      outline: filleted.outline,
      contours: { outer: filleted.outerContour, cutouts: filleted.cutoutContours },
      userCutoutPolygons: [],
      openChains: [],
      issues: []
    };
  }

  const { loops, openChains } = collectEdgeLoops(edgeGraphics);

  const issues: EdgeCutsValidationIssue[] = [];
  for (const oc of openChains) {
    const end = oc[oc.length - 1] || oc[0];
    issues.push({
      code: 'DRC_EDGE_CUTS_OPEN',
      message: 'Unclosed Edge.Cuts contour — connect endpoints into a closed loop for PCB milling.',
      xUm: end?.xUm,
      yUm: end?.yUm
    });
  }

  for (const { poly } of loops) {
    const hit = hasSelfIntersection(poly);
    if (hit) {
      issues.push({
        code: 'DRC_EDGE_CUTS_SELF_INTERSECT',
        message: 'Self-intersecting Edge.Cuts contour detected — separate crossing edges.',
        xUm: hit.xUm,
        yUm: hit.yUm
      });
    }
  }

  const validLoops = validLoopsLargestFirst(loops);

  if (mode === 'custom-edge-cuts') {
    if (validLoops.length === 0) {
      issues.push({
        code: 'DRC_CUSTOM_OUTLINE_INVALID',
        message: 'Custom Edge.Cuts mode requires at least one closed outer contour on the Edge.Cuts layer.'
      });
      return {
        mode,
        outline: doc.outline,
        contours: straightContours(doc.outline),
        userCutoutPolygons: [],
        openChains,
        issues
      };
    }

    const outerLoop = validLoops[0].poly;
    const innerLoops: PointUm[][] = [];
    for (let i = 1; i < validLoops.length; i++) {
      const c = polygonCentroidUm(validLoops[i].poly);
      if (pointInPolygonUm(c.xUm, c.yUm, outerLoop)) {
        innerLoops.push(validLoops[i].poly);
      }
    }

    const nextOutline: ShieldBoardOutline = {
      ...doc.outline,
      mode: 'custom-edge-cuts',
      polygon: outerLoop,
      cutouts: innerLoops.map((poly, idx) => ({
        id: `EDGE_CUTOUT_${idx + 1}`,
        reason: 'User Edge.Cuts cutout',
        polygon: poly
      }))
    };

    return {
      mode,
      outline: nextOutline,
      contours: straightContours(nextOutline),
      userCutoutPolygons: innerLoops,
      openChains,
      issues
    };
  }

  // Parametric mode: keep parametric (filleted) outer polygon & auto-cutouts, append closed inner Edge.Cuts loops as cutouts
  const base = filleted ?? filletShieldOutline(doc.outline, getHeaderFilletProtection(doc));
  const userCutouts: PointUm[][] = [];
  for (const entry of validLoops) {
    const c = polygonCentroidUm(entry.poly);
    if (pointInPolygonUm(c.xUm, c.yUm, doc.outline.polygon)) {
      userCutouts.push(entry.poly);
    }
  }

  if (userCutouts.length === 0) {
    return {
      mode,
      outline: base.outline,
      contours: { outer: base.outerContour, cutouts: base.cutoutContours },
      userCutoutPolygons: [],
      openChains,
      issues
    };
  }

  const mergedCutouts = [
    ...base.outline.cutouts,
    ...userCutouts.map((poly, idx) => ({
      id: `EDGE_CUTOUT_${idx + 1}`,
      reason: 'User Edge.Cuts cutout',
      polygon: poly
    }))
  ];

  return {
    mode,
    outline: {
      ...base.outline,
      cutouts: mergedCutouts
    },
    contours: { outer: base.outerContour, cutouts: [...base.cutoutContours, ...userCutouts.map(polygonToContour)] },
    userCutoutPolygons: userCutouts,
    openChains,
    issues
  };
}

/** Graphics the custom-mode board outline (largest closed Edge.Cuts loop) is built from; empty in parametric mode. */
function customOuterGraphicIds(doc: ShieldDocument): ReadonlySet<string> {
  if (doc.outline.mode !== 'custom-edge-cuts') return new Set();
  const outer = validLoopsLargestFirst(collectEdgeLoops(doc.graphics.filter((g) => g.layer === 'Edge.Cuts')).loops)[0];
  return new Set(outer?.graphicIds ?? []);
}

/**
 * Drops the custom-mode outline graphics when leaving custom mode: the synthetic loops (`edge_outer_outline`,
 * `edge_auto_cutout_*`, #111) and every graphic of the custom board outline, also a user-drawn one (#112).
 * In parametric mode they would become user cutouts. Other user-drawn Edge.Cuts stay; returns `doc` itself
 * when nothing is dropped.
 */
export function withoutCustomOutlineGraphics(doc: ShieldDocument): ShieldDocument {
  const outerIds = customOuterGraphicIds(doc);
  const drop = (g: ShieldGraphicItem): boolean => isFrozenOutlineGraphicId(g.id) || (g.layer === 'Edge.Cuts' && outerIds.has(g.id));
  if (!doc.graphics.some(drop)) return doc;
  return { ...doc, graphics: doc.graphics.filter((g) => !drop(g)) };
}

function edgeCutsPolygon(id: string, poly: ReadonlyArray<PointUm>): ShieldGraphicItem {
  const c = polygonCentroidUm(poly);
  return {
    id,
    layer: 'Edge.Cuts',
    kind: 'polygon',
    xUm: c.xUm,
    yUm: c.yUm,
    strokeWidthUm: 150,
    closed: true,
    points: poly.map((p) => ({ xUm: p.xUm, yUm: p.yUm }))
  };
}

/**
 * Converts a parametric outline into editable `Edge.Cuts` graphic polygons and switches `outline.mode`
 * to `'custom-edge-cuts'`: the visible (filleted) outer shape and every auto-cutout / preset cutout
 * window, since custom mode reads cutouts from closed Edge.Cuts loops only (#106).
 */
export function convertOutlineToCustomEdgeCuts(doc: ShieldDocument): ShieldDocument {
  if (doc.outline.mode === 'custom-edge-cuts') return doc;
  const hasExistingOuter = doc.graphics.some((g) => g.layer === 'Edge.Cuts' && g.id === FROZEN_OUTER_OUTLINE_ID);
  const frozen = filletShieldOutline(doc.outline, getHeaderFilletProtection(doc)).outline;
  // Stale frozen cutouts (e.g. from an imported file) are replaced, user-drawn Edge.Cuts stay untouched
  const nextGraphics: ShieldGraphicItem[] = doc.graphics.filter((g) => !g.id.startsWith(FROZEN_CUTOUT_ID_PREFIX));
  if (!hasExistingOuter && frozen.polygon.length >= 3) nextGraphics.push(edgeCutsPolygon(FROZEN_OUTER_OUTLINE_ID, frozen.polygon));
  frozen.cutouts
    .filter((c) => c.polygon.length >= 3)
    .forEach((c, idx) => nextGraphics.push(edgeCutsPolygon(`${FROZEN_CUTOUT_ID_PREFIX}${idx + 1}`, c.polygon)));
  return {
    ...doc,
    outline: { ...doc.outline, mode: 'custom-edge-cuts' },
    graphics: nextGraphics
  };
}

/**
 * Restores parametric outline mode (`outline.mode = 'parametric'`), removing the custom board outline
 * (synthetic or user-drawn) and the frozen cutout graphics while keeping user-drawn cutouts intact.
 * `convertOutlineToCustomEdgeCuts` leaves `doc.outline` untouched, so only rectangle outlines (`baseRectUm`)
 * are rebuilt from the keep-outs; fixed preset outlines come back unchanged with their notches, windows,
 * `presetId` and mounting holes (#110).
 */
export function restoreParametricOutline(doc: ShieldDocument, board: BoardProfile): ShieldDocument {
  const cleaned: ShieldDocument = { ...withoutCustomOutlineGraphics(doc), outline: { ...doc.outline, mode: 'parametric' } };
  const baseRect = doc.outline.baseRectUm;
  return baseRect ? rebuildShieldOutlineFromRect(cleaned, board, baseRect) : cleaned;
}
