// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free DRC Checks for Free 5-Layer Copper Graphics & Hybrid Edge.Cuts Contour Validation
import type { BoardProfile, CopperLayerId, ShieldDocument } from '../../../types';
import type { EffectiveShieldOutline } from '../edge-cuts';
import { flattenGraphicItem } from '../graphics-geom';
import {
  distSegmentToBoardEdgeUm,
  distSegmentToPadCopperUm,
  getCopperKeepOutRectsUm,
  keepOutAppliesToLayer,
  pointInBoardUm,
  pointToSegmentDistUm,
  segmentIntersectsRectUm,
  segmentToSegmentDistUm,
  type ResolvedPad
} from '../routing/geom';
import type { ShieldDiagnosticIssue } from './types';

/**
 * Validates `Edge.Cuts` contours (open endpoints, self-intersections, missing custom outer loop)
 * and checks free copper graphics (`F.Cu` / `B.Cu`) for edge clearance, keep-out compliance, and
 * copper-to-copper clearance against pads, traces, and vias.
 */
export function runGraphicAndEdgeCutsDrc(
  doc: ShieldDocument,
  board: BoardProfile,
  effective: EffectiveShieldOutline,
  pads: ReadonlyArray<ResolvedPad>
): ShieldDiagnosticIssue[] {
  const issues: ShieldDiagnosticIssue[] = [];
  const r = doc.rules;
  const keepOuts = getCopperKeepOutRectsUm(board);

  // 1. Hybrid Edge.Cuts contour validation (open loops, self-intersections, custom outline validity)
  effective.issues.forEach((edgeIss, idx) => {
    issues.push({
      id: `drc_edge_cuts_${edgeIss.code.toLowerCase()}_${idx}`,
      code: edgeIss.code,
      category: 'drc',
      severity: 'error',
      title:
        edgeIss.code === 'DRC_EDGE_CUTS_OPEN'
          ? 'Open Edge.Cuts contour detected'
          : edgeIss.code === 'DRC_EDGE_CUTS_SELF_INTERSECT'
            ? 'Self-intersecting Edge.Cuts contour'
            : 'Invalid custom Edge.Cuts board outline',
      explanation: edgeIss.message,
      ...(edgeIss.xUm !== undefined ? { xUm: edgeIss.xUm } : {}),
      ...(edgeIss.yUm !== undefined ? { yUm: edgeIss.yUm } : {})
    });
  });

  // 2. Free copper graphics clearance & edge clearance (F.Cu / B.Cu)
  let copperGraphicHits = 0;
  const maxGraphicHits = 24;

  for (const g of doc.graphics) {
    if (copperGraphicHits >= maxGraphicHits) break;
    if (g.layer !== 'F.Cu' && g.layer !== 'B.Cu') continue;
    const layer: CopperLayerId = g.layer;
    const flat = flattenGraphicItem(g);

    // Collect boundary segments for both stroked primitives and filled polygon edges
    const checkSegs: Array<{ x1Um: number; y1Um: number; x2Um: number; y2Um: number; halfW: number }> = [];
    for (const seg of flat.segments) {
      checkSegs.push({
        x1Um: seg.x1Um,
        y1Um: seg.y1Um,
        x2Um: seg.x2Um,
        y2Um: seg.y2Um,
        halfW: seg.widthUm / 2
      });
    }
    for (const poly of flat.filledPolygons) {
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        checkSegs.push({ x1Um: a.xUm, y1Um: a.yUm, x2Um: b.xUm, y2Um: b.yUm, halfW: 0 });
      }
    }

    let edgeFlagged = false;
    let koFlagged = false;
    let clrFlagged = false;

    for (const seg of checkSegs) {
      if (copperGraphicHits >= maxGraphicHits) break;
      const mx = Math.round((seg.x1Um + seg.x2Um) / 2);
      const my = Math.round((seg.y1Um + seg.y2Um) / 2);

      // Edge / cutout clearance
      if (!edgeFlagged) {
        const inside =
          pointInBoardUm(seg.x1Um, seg.y1Um, effective.outline) &&
          pointInBoardUm(seg.x2Um, seg.y2Um, effective.outline);
        const edgeDist = distSegmentToBoardEdgeUm(seg.x1Um, seg.y1Um, seg.x2Um, seg.y2Um, effective.outline) - seg.halfW;
        if (!inside || edgeDist < r.minEdgeClearanceUm - 2) {
          edgeFlagged = true;
          copperGraphicHits++;
          issues.push({
            id: `drc_gfx_edge_${g.id}`,
            code: 'DRC_EDGE_CLEARANCE',
            category: 'drc',
            severity: 'error',
            title: `Copper graphic (${g.kind}) on ${layer} violates board/cutout edge clearance`,
            explanation: `Free copper on ${layer} must stay at least ${(r.minEdgeClearanceUm / 1000).toFixed(2)} mm inside the board outline and cutouts.`,
            xUm: mx,
            yUm: my,
            layer
          });
        }
      }

      // Copper keep-out zones
      if (!koFlagged) {
        for (const ko of keepOuts) {
          if (!keepOutAppliesToLayer(ko, layer)) continue;
          if (segmentIntersectsRectUm(seg.x1Um, seg.y1Um, seg.x2Um, seg.y2Um, ko, seg.halfW)) {
            koFlagged = true;
            copperGraphicHits++;
            issues.push({
              id: `drc_gfx_ko_${g.id}_${ko.id}`,
              code: 'DRC_COPPER_KEEPOUT',
              category: 'drc',
              severity: 'error',
              title: `Copper graphic (${g.kind}) enters keep-out "${ko.id}"`,
              explanation: `${ko.reason} — keep ${layer} copper graphics outside this keep-out zone.`,
              xUm: mx,
              yUm: my,
              layer
            });
            break;
          }
        }
      }

      // Clearance against pads, traces, and vias on same copper layer
      if (!clrFlagged) {
        for (const pad of pads) {
          if (!pad.layers.includes(layer)) continue;
          if (g.netId && pad.kind !== 'npth' && pad.netId === g.netId) continue;
          const reqClr = pad.kind === 'npth' ? r.minEdgeClearanceUm : r.minClearanceUm;
          const d = distSegmentToPadCopperUm(seg.x1Um, seg.y1Um, seg.x2Um, seg.y2Um, pad) - seg.halfW;
          if (d < reqClr - 2) {
            clrFlagged = true;
            copperGraphicHits++;
            issues.push({
              id: `drc_gfx_clr_pad_${g.id}_${pad.key}`,
              code: 'DRC_CLEARANCE',
              category: 'drc',
              severity: 'error',
              title: `Copper graphic (${g.kind}) too close to ${pad.refDes}.${pad.padName} on ${layer}`,
              explanation: `Clearance is ${Math.max(0, d / 1000).toFixed(2)} mm (minimum ${(reqClr / 1000).toFixed(2)} mm for "${r.profileId}").`,
              xUm: pad.xUm,
              yUm: pad.yUm,
              layer,
              netId: pad.netId || undefined
            });
            break;
          }
        }
      }

      if (!clrFlagged) {
        for (const tr of doc.traces) {
          if (tr.layer !== layer) continue;
          if (g.netId && tr.netId === g.netId) continue;
          const d =
            segmentToSegmentDistUm(seg.x1Um, seg.y1Um, seg.x2Um, seg.y2Um, tr.x1Um, tr.y1Um, tr.x2Um, tr.y2Um) -
            seg.halfW -
            tr.widthUm / 2;
          if (d < r.minClearanceUm - 2) {
            clrFlagged = true;
            copperGraphicHits++;
            issues.push({
              id: `drc_gfx_clr_tr_${g.id}_${tr.id}`,
              code: 'DRC_CLEARANCE',
              category: 'drc',
              severity: 'error',
              title: `Copper graphic (${g.kind}) violates clearance to trace ${tr.netId} on ${layer}`,
              explanation: `Clearance is ${Math.max(0, d / 1000).toFixed(2)} mm (minimum ${(r.minClearanceUm / 1000).toFixed(2)} mm).`,
              xUm: mx,
              yUm: my,
              layer,
              netId: tr.netId
            });
            break;
          }
        }
      }

      if (!clrFlagged) {
        for (const v of doc.vias) {
          if (g.netId && v.netId === g.netId) continue;
          const d =
            pointToSegmentDistUm(v.xUm, v.yUm, seg.x1Um, seg.y1Um, seg.x2Um, seg.y2Um) -
            seg.halfW -
            v.diameterUm / 2;
          if (d < r.minClearanceUm - 2) {
            clrFlagged = true;
            copperGraphicHits++;
            issues.push({
              id: `drc_gfx_clr_via_${g.id}_${v.id}`,
              code: 'DRC_CLEARANCE',
              category: 'drc',
              severity: 'error',
              title: `Copper graphic (${g.kind}) violates clearance to via (${v.netId}) on ${layer}`,
              explanation: `Clearance is ${Math.max(0, d / 1000).toFixed(2)} mm (minimum ${(r.minClearanceUm / 1000).toFixed(2)} mm).`,
              xUm: v.xUm,
              yUm: v.yUm,
              layer,
              netId: v.netId
            });
            break;
          }
        }
      }
    }
  }

  return issues;
}
