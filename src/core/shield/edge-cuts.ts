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

function straightContours(outline: ShieldBoardOutline): EffectiveShieldOutline['contours'] {
  return { outer: polygonToContour(outline.polygon), cutouts: outline.cutouts.map((c) => polygonToContour(c.polygon)) };
}

function polygonAreaAbsUm2(poly: ReadonlyArray<PointUm>): number {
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

/**
 * Chains open `Edge.Cuts` line/arc segments into closed loops (when endpoints meet within `CHAIN_TOL_UM`)
 * and returns any leftover open chains for DRC validation.
 */
function chainOpenEdgeSegments(
  segments: ReadonlyArray<{ a: PointUm; b: PointUm }>
): { loops: PointUm[][]; openChains: PointUm[][] } {
  const remaining = segments.map((s) => ({ a: s.a, b: s.b }));
  const loops: PointUm[][] = [];
  const openChains: PointUm[][] = [];

  while (remaining.length > 0) {
    const seed = remaining.shift()!;
    const chain: PointUm[] = [seed.a, seed.b];
    let extended = true;

    while (extended && remaining.length > 0) {
      extended = false;
      const head = chain[0];
      const tail = chain[chain.length - 1];

      for (let i = 0; i < remaining.length; i++) {
        const seg = remaining[i];
        if (distPointsUm(tail.xUm, tail.yUm, seg.a.xUm, seg.a.yUm) <= CHAIN_TOL_UM) {
          chain.push(seg.b);
          remaining.splice(i, 1);
          extended = true;
          break;
        }
        if (distPointsUm(tail.xUm, tail.yUm, seg.b.xUm, seg.b.yUm) <= CHAIN_TOL_UM) {
          chain.push(seg.a);
          remaining.splice(i, 1);
          extended = true;
          break;
        }
        if (distPointsUm(head.xUm, head.yUm, seg.b.xUm, seg.b.yUm) <= CHAIN_TOL_UM) {
          chain.unshift(seg.a);
          remaining.splice(i, 1);
          extended = true;
          break;
        }
        if (distPointsUm(head.xUm, head.yUm, seg.a.xUm, seg.a.yUm) <= CHAIN_TOL_UM) {
          chain.unshift(seg.b);
          remaining.splice(i, 1);
          extended = true;
          break;
        }
      }
    }

    const first = chain[0];
    const last = chain[chain.length - 1];
    if (chain.length >= 4 && distPointsUm(first.xUm, first.yUm, last.xUm, last.yUm) <= CHAIN_TOL_UM) {
      loops.push(chain.slice(0, -1));
    } else {
      openChains.push(chain);
    }
  }

  return { loops, openChains };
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

  const closedLoops: PointUm[][] = [];
  const looseSegments: Array<{ a: PointUm; b: PointUm }> = [];

  for (const g of edgeGraphics) {
    const flat = flattenGraphicItem(g);
    if (flat.closedLoops.length > 0) {
      for (const lp of flat.closedLoops) {
        if (lp.length >= 3) closedLoops.push([...lp]);
      }
    } else {
      for (const seg of flat.segments) {
        if (distPointsUm(seg.x1Um, seg.y1Um, seg.x2Um, seg.y2Um) >= 20) {
          looseSegments.push({
            a: { xUm: seg.x1Um, yUm: seg.y1Um },
            b: { xUm: seg.x2Um, yUm: seg.y2Um }
          });
        }
      }
    }
  }

  const chained = chainOpenEdgeSegments(looseSegments);
  for (const lp of chained.loops) closedLoops.push(lp);

  const issues: EdgeCutsValidationIssue[] = [];
  for (const oc of chained.openChains) {
    const end = oc[oc.length - 1] || oc[0];
    issues.push({
      code: 'DRC_EDGE_CUTS_OPEN',
      message: 'Unclosed Edge.Cuts contour — connect endpoints into a closed loop for PCB milling.',
      xUm: end?.xUm,
      yUm: end?.yUm
    });
  }

  for (const lp of closedLoops) {
    const hit = hasSelfIntersection(lp);
    if (hit) {
      issues.push({
        code: 'DRC_EDGE_CUTS_SELF_INTERSECT',
        message: 'Self-intersecting Edge.Cuts contour detected — separate crossing edges.',
        xUm: hit.xUm,
        yUm: hit.yUm
      });
    }
  }

  // Sort loops largest area first
  const validLoops = closedLoops
    .map((poly) => ({ poly, areaUm2: polygonAreaAbsUm2(poly) }))
    .filter((entry) => entry.areaUm2 >= 500_000) // >= 0.5 mm²
    .sort((a, b) => b.areaUm2 - a.areaUm2);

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
        openChains: chained.openChains,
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
      openChains: chained.openChains,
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
      openChains: chained.openChains,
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
    openChains: chained.openChains,
    issues
  };
}

/** Synthetic Edge.Cuts graphics written by `convertOutlineToCustomEdgeCuts` (outer outline + frozen cutouts). */
const EDGE_OUTER_ID = 'edge_outer_outline';
const EDGE_AUTO_CUTOUT_PREFIX = 'edge_auto_cutout_';

function isFrozenOutlineGraphic(g: ShieldGraphicItem): boolean {
  return g.id === EDGE_OUTER_ID || g.id.startsWith(EDGE_AUTO_CUTOUT_PREFIX);
}

/**
 * Drops the synthetic custom-mode loops (`edge_outer_outline`, `edge_auto_cutout_*`); user-drawn Edge.Cuts stay.
 * Returns `doc` itself when there are none. In parametric mode these loops would become user cutouts (#111).
 */
export function withoutFrozenOutlineGraphics(doc: ShieldDocument): ShieldDocument {
  if (!doc.graphics.some(isFrozenOutlineGraphic)) return doc;
  return { ...doc, graphics: doc.graphics.filter((g) => !isFrozenOutlineGraphic(g)) };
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
  const hasExistingOuter = doc.graphics.some((g) => g.layer === 'Edge.Cuts' && g.id === EDGE_OUTER_ID);
  const frozen = filletShieldOutline(doc.outline, getHeaderFilletProtection(doc)).outline;
  // Stale frozen cutouts (e.g. from an imported file) are replaced, user-drawn Edge.Cuts stay untouched
  const nextGraphics: ShieldGraphicItem[] = doc.graphics.filter((g) => !g.id.startsWith(EDGE_AUTO_CUTOUT_PREFIX));
  if (!hasExistingOuter && frozen.polygon.length >= 3) nextGraphics.push(edgeCutsPolygon(EDGE_OUTER_ID, frozen.polygon));
  frozen.cutouts
    .filter((c) => c.polygon.length >= 3)
    .forEach((c, idx) => nextGraphics.push(edgeCutsPolygon(`${EDGE_AUTO_CUTOUT_PREFIX}${idx + 1}`, c.polygon)));
  return {
    ...doc,
    outline: { ...doc.outline, mode: 'custom-edge-cuts' },
    graphics: nextGraphics
  };
}

/**
 * Restores parametric outline mode (`outline.mode = 'parametric'`), removing the synthetic outer
 * outline and frozen cutout graphics while keeping user-drawn cutouts intact. `convertOutlineToCustomEdgeCuts`
 * leaves `doc.outline` untouched, so only rectangle outlines (`baseRectUm`) are rebuilt from the keep-outs;
 * fixed preset outlines come back unchanged with their notches, windows, `presetId` and mounting holes (#110).
 */
export function restoreParametricOutline(doc: ShieldDocument, board: BoardProfile): ShieldDocument {
  const cleaned: ShieldDocument = { ...withoutFrozenOutlineGraphics(doc), outline: { ...doc.outline, mode: 'parametric' } };
  const baseRect = doc.outline.baseRectUm;
  return baseRect ? rebuildShieldOutlineFromRect(cleaned, board, baseRect) : cleaned;
}
