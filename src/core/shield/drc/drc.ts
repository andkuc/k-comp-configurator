// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Geometric Design Rule Check (DRC) Engine (Fab-Standard & Lab-CNC Profiles, IntUm)
import type { BoardProfile, CopperLayerId, IntUm, ShieldDocument, ShieldTraceSegment, ShieldVia } from '../../../types';
import { resolveEffectiveOutline } from '../edge-cuts';
import { isModuleBreakoutFootprintId } from '../module-footprint';
import { UniformSpatialGrid } from '../spatial-grid';
import { runGraphicAndEdgeCutsDrc } from './drc-graphics';
import { checkMinimumMaterialWebs } from './min-web';
import {
  distPadToPadCopperUm,
  distPointToBoardEdgeUm,
  distPointToPadCopperUm,
  distPointsUm,
  distSegmentToBoardEdgeUm,
  distSegmentToPadCopperUm,
  getCopperKeepOutRectsUm,
  keepOutAppliesToLayer,
  padBoundsUm,
  pointInBoardUm,
  pointToSegmentDistUm,
  resolveAllPads,
  segmentBoundsUm,
  segmentIntersectsRectUm,
  segmentToSegmentDistUm,
  type ResolvedPad
} from '../routing/geom';
import type { ShieldDiagnosticIssue } from './types';

type CopperPrimitive =
  | { readonly kind: 'pad'; readonly id: string; readonly netId: string; readonly layer: CopperLayerId; readonly pad: ResolvedPad }
  | { readonly kind: 'trace'; readonly id: string; readonly netId: string; readonly layer: CopperLayerId; readonly trace: ShieldTraceSegment }
  | { readonly kind: 'via'; readonly id: string; readonly netId: string; readonly layer: CopperLayerId; readonly via: ShieldVia };

interface DrillPrimitive {
  readonly id: string;
  readonly partId?: string;
  readonly label: string;
  readonly xUm: IntUm;
  readonly yUm: IntUm;
  readonly drillUm: IntUm;
}

function pairDistanceCopperUm(a: CopperPrimitive, b: CopperPrimitive): { distUm: number; xUm: IntUm; yUm: IntUm } {
  if (a.kind === 'trace' && b.kind === 'trace') {
    const d =
      segmentToSegmentDistUm(
        a.trace.x1Um,
        a.trace.y1Um,
        a.trace.x2Um,
        a.trace.y2Um,
        b.trace.x1Um,
        b.trace.y1Um,
        b.trace.x2Um,
        b.trace.y2Um
      ) -
      a.trace.widthUm / 2 -
      b.trace.widthUm / 2;
    return {
      distUm: d,
      xUm: Math.round((a.trace.x1Um + a.trace.x2Um + b.trace.x1Um + b.trace.x2Um) / 4),
      yUm: Math.round((a.trace.y1Um + a.trace.y2Um + b.trace.y1Um + b.trace.y2Um) / 4)
    };
  }
  if (a.kind === 'trace' && b.kind === 'pad') {
    const d = distSegmentToPadCopperUm(a.trace.x1Um, a.trace.y1Um, a.trace.x2Um, a.trace.y2Um, b.pad) - a.trace.widthUm / 2;
    return { distUm: d, xUm: b.pad.xUm, yUm: b.pad.yUm };
  }
  if (a.kind === 'pad' && b.kind === 'trace') {
    return pairDistanceCopperUm(b, a);
  }
  if (a.kind === 'trace' && b.kind === 'via') {
    const d =
      pointToSegmentDistUm(b.via.xUm, b.via.yUm, a.trace.x1Um, a.trace.y1Um, a.trace.x2Um, a.trace.y2Um) -
      a.trace.widthUm / 2 -
      b.via.diameterUm / 2;
    return { distUm: d, xUm: b.via.xUm, yUm: b.via.yUm };
  }
  if (a.kind === 'via' && b.kind === 'trace') {
    return pairDistanceCopperUm(b, a);
  }
  if (a.kind === 'pad' && b.kind === 'via') {
    const d = distPointToPadCopperUm(b.via.xUm, b.via.yUm, a.pad) - b.via.diameterUm / 2;
    return { distUm: d, xUm: b.via.xUm, yUm: b.via.yUm };
  }
  if (a.kind === 'via' && b.kind === 'pad') {
    return pairDistanceCopperUm(b, a);
  }
  if (a.kind === 'via' && b.kind === 'via') {
    const d = distPointsUm(a.via.xUm, a.via.yUm, b.via.xUm, b.via.yUm) - (a.via.diameterUm + b.via.diameterUm) / 2;
    return { distUm: d, xUm: Math.round((a.via.xUm + b.via.xUm) / 2), yUm: Math.round((a.via.yUm + b.via.yUm) / 2) };
  }
  // pad <-> pad
  const pa = (a as Extract<CopperPrimitive, { kind: 'pad' }>).pad;
  const pb = (b as Extract<CopperPrimitive, { kind: 'pad' }>).pad;
  return {
    distUm: distPadToPadCopperUm(pa, pb),
    xUm: Math.round((pa.xUm + pb.xUm) / 2),
    yUm: Math.round((pa.yUm + pb.yUm) / 2)
  };
}

/**
 * Evaluates full 2-layer geometric DRC against `doc.rules` (`fab-standard-2layer` & `lab-cnc-mill`)
 * using `UniformSpatialGrid` broad-phase acceleration and integer-micrometer exact checks.
 */
export function runShieldDrc(doc: ShieldDocument, board: BoardProfile): ShieldDiagnosticIssue[] {
  const issues: ShieldDiagnosticIssue[] = [];
  const r = doc.rules;
  const pads = resolveAllPads(doc);
  // Pads inside one part are verified footprint internals, except breakout modules: their spacing comes from catalog data (#118)
  const modulePartIds = new Set(doc.parts.filter((p) => isModuleBreakoutFootprintId(p.footprintId)).map((p) => p.id));
  const keepOuts = getCopperKeepOutRectsUm(board);
  const effective = resolveEffectiveOutline(doc);
  const effOutline = effective.outline;

  // 1. Minimum trace width check
  const narrowTraces = doc.traces.filter((t) => t.widthUm < r.minTraceWidthUm);
  if (narrowTraces.length > 0) {
    const first = narrowTraces[0];
    issues.push({
      id: `drc_narrow_traces_${r.profileId}`,
      code: 'DRC_TRACE_WIDTH',
      category: 'drc',
      severity: 'error',
      title: `${narrowTraces.length} trace(s) narrower than ${(r.minTraceWidthUm / 1000).toFixed(2)} mm (${r.profileId})`,
      explanation: `Active profile "${r.profileId}" requires traces >= ${(r.minTraceWidthUm / 1000).toFixed(2)} mm (found ${(first.widthUm / 1000).toFixed(2)} mm).`,
      xUm: Math.round((first.x1Um + first.x2Um) / 2),
      yUm: Math.round((first.y1Um + first.y2Um) / 2),
      layer: first.layer,
      traceId: first.id,
      fix: {
        kind: 'normalize-traces',
        minWidthUm: r.minTraceWidthUm,
        label: `Widen narrow traces to ${(r.minTraceWidthUm / 1000).toFixed(2)} mm`
      }
    });
  }

  // 2. Via drill, outer diameter & annular ring check
  const badVias = doc.vias.filter((v) => {
    const ring = (v.diameterUm - v.drillUm) / 2;
    return v.drillUm < r.minViaDrillUm || v.diameterUm < r.minViaDiameterUm || ring < r.minAnnularRingUm;
  });
  if (badVias.length > 0) {
    const v0 = badVias[0];
    const ringMm = ((v0.diameterUm - v0.drillUm) / 2000).toFixed(2);
    issues.push({
      id: `drc_vias_${r.profileId}`,
      code: 'DRC_VIA_RULES',
      category: 'drc',
      severity: 'error',
      title: `${badVias.length} via(s) violate ${r.profileId} drill/annular-ring limits`,
      explanation: `Profile "${r.profileId}" needs drill >= ${(r.minViaDrillUm / 1000).toFixed(2)} mm, pad >= ${(r.minViaDiameterUm / 1000).toFixed(2)} mm, annular ring >= ${(r.minAnnularRingUm / 1000).toFixed(2)} mm (found ring ${ringMm} mm).`,
      xUm: v0.xUm,
      yUm: v0.yUm,
      viaId: v0.id,
      fix: {
        kind: 'normalize-vias',
        label: `Resize ${badVias.length} via(s) to ${r.profileId}`
      }
    });
  }

  // 3. Board edge / cutout clearance & copper keep-out checks for traces & vias
  for (const tr of doc.traces) {
    const halfW = tr.widthUm / 2;
    const mx = Math.round((tr.x1Um + tr.x2Um) / 2);
    const my = Math.round((tr.y1Um + tr.y2Um) / 2);
    const inside = pointInBoardUm(tr.x1Um, tr.y1Um, effOutline) && pointInBoardUm(tr.x2Um, tr.y2Um, effOutline) && pointInBoardUm(mx, my, effOutline);
    const edgeClr = distSegmentToBoardEdgeUm(tr.x1Um, tr.y1Um, tr.x2Um, tr.y2Um, effOutline) - halfW;
    if (!inside || edgeClr < r.minEdgeClearanceUm - 2) {
      issues.push({
        id: `drc_edge_tr_${tr.id}`,
        code: 'DRC_EDGE_CLEARANCE',
        category: 'drc',
        severity: 'error',
        title: `Trace ${tr.netId} violates board/cutout edge clearance`,
        explanation: !inside
          ? `Trace on ${tr.layer} extends outside the shield outline or into a cutout.`
          : `Trace is ${Math.max(0, edgeClr / 1000).toFixed(2)} mm from board/cutout edge (minimum ${(r.minEdgeClearanceUm / 1000).toFixed(2)} mm).`,
        xUm: mx,
        yUm: my,
        layer: tr.layer,
        netId: tr.netId,
        traceId: tr.id
      });
    }

    for (const ko of keepOuts) {
      if (!keepOutAppliesToLayer(ko, tr.layer)) continue;
      if (segmentIntersectsRectUm(tr.x1Um, tr.y1Um, tr.x2Um, tr.y2Um, ko, halfW)) {
        issues.push({
          id: `drc_ko_tr_${tr.id}_${ko.id}`,
          code: 'DRC_COPPER_KEEPOUT',
          category: 'drc',
          severity: 'error',
          title: `Trace ${tr.netId} enters copper keep-out "${ko.id}"`,
          explanation: `${ko.reason} — keep ${tr.layer} copper completely outside this zone.`,
          xUm: mx,
          yUm: my,
          layer: tr.layer,
          netId: tr.netId,
          traceId: tr.id
        });
      }
    }
  }

  for (const v of doc.vias) {
    const vr = v.diameterUm / 2;
    const edgeClr = distPointToBoardEdgeUm(v.xUm, v.yUm, effOutline) - vr;
    if (!pointInBoardUm(v.xUm, v.yUm, effOutline) || edgeClr < r.minEdgeClearanceUm - 2) {
      issues.push({
        id: `drc_edge_via_${v.id}`,
        code: 'DRC_EDGE_CLEARANCE',
        category: 'drc',
        severity: 'error',
        title: `Via (${v.netId}) too close to board/cutout edge`,
        explanation: `Via clearance to outline/cutout is ${Math.max(0, edgeClr / 1000).toFixed(2)} mm (minimum ${(r.minEdgeClearanceUm / 1000).toFixed(2)} mm).`,
        xUm: v.xUm,
        yUm: v.yUm,
        viaId: v.id,
        netId: v.netId
      });
    }
    for (const ko of keepOuts) {
      if (v.xUm + vr >= ko.minX && v.xUm - vr <= ko.maxX && v.yUm + vr >= ko.minY && v.yUm - vr <= ko.maxY) {
        issues.push({
          id: `drc_ko_via_${v.id}_${ko.id}`,
          code: 'DRC_COPPER_KEEPOUT',
          category: 'drc',
          severity: 'error',
          title: `Via (${v.netId}) placed inside copper keep-out "${ko.id}"`,
          explanation: ko.reason,
          xUm: v.xUm,
          yUm: v.yUm,
          viaId: v.id,
          netId: v.netId
        });
      }
    }
  }

  // 4. Copper-to-copper clearance across different nets via UniformSpatialGrid (per layer)
  const layers: ReadonlyArray<CopperLayerId> = ['F.Cu', 'B.Cu'];
  const maxClrHits = 32;
  let clrHits = 0;

  for (const layer of layers) {
    const grid = new UniformSpatialGrid<CopperPrimitive>(2540);
    const items: Array<{ prim: CopperPrimitive; bounds: ReturnType<typeof padBoundsUm> }> = [];

    for (const pad of pads) {
      if (!pad.layers.includes(layer)) continue;
      const prim: CopperPrimitive = { kind: 'pad', id: `p:${pad.key}`, netId: pad.netId, layer, pad };
      const bounds = padBoundsUm(pad, 0);
      items.push({ prim, bounds });
      grid.insert({ id: prim.id, bounds, item: prim });
    }
    for (const tr of doc.traces) {
      if (tr.layer !== layer) continue;
      const prim: CopperPrimitive = { kind: 'trace', id: `t:${tr.id}`, netId: tr.netId, layer, trace: tr };
      const bounds = segmentBoundsUm(tr.x1Um, tr.y1Um, tr.x2Um, tr.y2Um, Math.ceil(tr.widthUm / 2));
      items.push({ prim, bounds });
      grid.insert({ id: prim.id, bounds, item: prim });
    }
    for (const v of doc.vias) {
      const prim: CopperPrimitive = { kind: 'via', id: `v:${v.id}`, netId: v.netId, layer, via: v };
      const vr = Math.ceil(v.diameterUm / 2);
      const bounds = { minX: v.xUm - vr, minY: v.yUm - vr, maxX: v.xUm + vr, maxY: v.yUm + vr };
      items.push({ prim, bounds });
      grid.insert({ id: prim.id, bounds, item: prim });
    }

    const padMargin = Math.max(r.minClearanceUm, r.minEdgeClearanceUm) + 100;
    const seenPairs = new Set<string>();

    for (const entry of items) {
      if (clrHits >= maxClrHits) break;
      const a = entry.prim;
      const bnd = entry.bounds;
      const nearby = grid.queryRect({
        minX: bnd.minX - padMargin,
        minY: bnd.minY - padMargin,
        maxX: bnd.maxX + padMargin,
        maxY: bnd.maxY + padMargin
      });

      for (const hit of nearby) {
        if (clrHits >= maxClrHits) break;
        const b = hit.item;
        if (a.id === b.id) continue;
        // Skip same-net copper (except NPTH mechanical holes which always need clearance)
        const aIsNpth = a.kind === 'pad' && a.pad.kind === 'npth';
        const bIsNpth = b.kind === 'pad' && b.pad.kind === 'npth';
        if (!aIsNpth && !bIsNpth && a.netId && b.netId && a.netId === b.netId) continue;
        // Skip intra-footprint pad pairs on the same part (verified footprint internals), except breakout modules
        if (a.kind === 'pad' && b.kind === 'pad' && a.pad.partId === b.pad.partId && !modulePartIds.has(a.pad.partId)) continue;

        const pairKey = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
        if (seenPairs.has(pairKey)) continue;
        seenPairs.add(pairKey);

        const reqClr = aIsNpth || bIsNpth ? r.minEdgeClearanceUm : r.minClearanceUm;
        const { distUm, xUm, yUm } = pairDistanceCopperUm(a, b);
        if (distUm < reqClr - 2) {
          clrHits++;
          issues.push({
            id: `drc_clr_${layer}_${clrHits}`,
            code: 'DRC_CLEARANCE',
            category: 'drc',
            severity: 'error',
            title: `Copper clearance violation on ${layer} (${Math.max(0, distUm / 1000).toFixed(2)} mm < ${(reqClr / 1000).toFixed(2)} mm)`,
            explanation: `${a.netId || a.kind} and ${b.netId || b.kind} are too close on ${layer} for "${r.profileId}" rules.`,
            xUm,
            yUm,
            layer,
            netId: a.netId || b.netId
          });
        }
      }
    }
  }

  // 5. Drill-to-drill spacing check
  const drills: DrillPrimitive[] = [];
  for (const p of pads) {
    if (p.drillUm > 0) {
      drills.push({ id: `dp:${p.key}`, partId: p.partId, label: `${p.refDes}.${p.padName}`, xUm: p.xUm, yUm: p.yUm, drillUm: p.drillUm });
    }
  }
  for (const v of doc.vias) {
    drills.push({ id: `dv:${v.id}`, label: `Via(${v.netId})`, xUm: v.xUm, yUm: v.yUm, drillUm: v.drillUm });
  }
  for (let i = 0; i < drills.length; i++) {
    for (let j = i + 1; j < drills.length; j++) {
      const a = drills[i];
      const b = drills[j];
      if (a.partId && b.partId && a.partId === b.partId && !modulePartIds.has(a.partId)) continue;
      const gap = distPointsUm(a.xUm, a.yUm, b.xUm, b.yUm) - (a.drillUm + b.drillUm) / 2;
      if (gap < r.minDrillToDrillUm - 2) {
        issues.push({
          id: `drc_drill_${a.id}_${b.id}`,
          code: 'DRC_DRILL_TO_DRILL',
          category: 'drc',
          severity: 'error',
          title: `Drill spacing too tight between ${a.label} & ${b.label}`,
          explanation: `Edge-to-edge hole distance is ${Math.max(0, gap / 1000).toFixed(2)} mm (minimum ${(r.minDrillToDrillUm / 1000).toFixed(2)} mm for ${r.profileId}).`,
          xUm: Math.round((a.xUm + b.xUm) / 2),
          yUm: Math.round((a.yUm + b.yUm) / 2)
        });
      }
    }
  }

  // 6. Copper pour zone settings vs active manufacturing rules (e.g. Fab -> Lab CNC switch)
  for (const z of doc.zones) {
    const clrTooTight = z.clearanceUm < r.minClearanceUm;
    const spokeTooThin = z.thermalRelief && z.thermalSpokeWidthUm < r.minTraceWidthUm;
    if (clrTooTight || spokeTooThin) {
      issues.push({
        id: `drc_zone_rules_${z.id}`,
        code: 'DRC_POUR_RULES',
        category: 'drc',
        severity: 'warning',
        title: `Copper Pour (${z.layer}) settings tighter than ${r.profileId} rules`,
        explanation: `Zone clearance (${(z.clearanceUm / 1000).toFixed(2)} mm) or thermal spoke (${(z.thermalSpokeWidthUm / 1000).toFixed(2)} mm) is below ${r.profileId} minimums.`,
        layer: z.layer,
        netId: z.netId,
        fix: {
          kind: 'sync-pour-rules',
          zoneId: z.id,
          label: `Sync ${z.layer} Pour to ${r.profileId}`
        }
      });
    }
  }

  // 7. Free copper graphics clearance & Edge.Cuts contour validation
  issues.push(...runGraphicAndEdgeCutsDrc(doc, board, effective, pads));

  // 8. Board material webs below 2 mm (presets, user cutouts & custom Edge.Cuts; #105)
  issues.push(...checkMinimumMaterialWebs(doc, effective));

  return issues;
}
