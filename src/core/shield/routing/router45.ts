// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Interactive 45-Degree Snap Router, Pad/Via Snapping & Live Clearance Halo Evaluator
import type {
  BoardProfile,
  CopperLayerId,
  IntUm,
  PointUm,
  ShieldDocument,
  ShieldTraceSegment,
  ShieldVia
} from '../../../types';
import { resolveEffectiveOutline } from '../edge-cuts';
import { snapUm } from '../model';
import { calcIpc2221MinWidthMm } from '../patterns/e24';
import {
  distPointToBoardEdgeUm,
  distPointToPadCopperUm,
  distPointsUm,
  distSegmentToBoardEdgeUm,
  distSegmentToPadCopperUm,
  getCopperKeepOutRectsUm,
  keepOutAppliesToLayer,
  pointInBoardUm,
  pointToSegmentDistUm,
  resolveAllPads,
  segmentIntersectsRectUm,
  segmentToSegmentDistUm,
  type ResolvedPad
} from './geom';

export type KneeMode = 'hv-first' | 'diag-first' | 'ortho-hv' | 'ortho-vh' | 'free';

export interface RouteSnapResult {
  readonly xUm: IntUm;
  readonly yUm: IntUm;
  readonly snappedTo: 'pad' | 'via' | 'trace' | 'grid';
  readonly netId: string | null;
  readonly partId?: string;
  readonly partRole?: string;
  readonly label?: string;
}

export interface LiveClearanceHit {
  readonly xUm: IntUm;
  readonly yUm: IntUm;
  readonly actualUm: IntUm;
  readonly requiredUm: IntUm;
  readonly reason: string;
}

export interface LiveClearanceResult {
  readonly ok: boolean;
  readonly requiredClearanceUm: IntUm;
  readonly minObservedUm: IntUm;
  readonly violations: ReadonlyArray<LiveClearanceHit>;
}

/**
 * Builds an exact 45-degree + orthogonal polyline (1 or 2 segments) in integer micrometers.
 * Switching `kneeMode` flips between horizontal/vertical-first and 45-degree-first routing.
 */
export function build45PolylineUm(
  startXUm: IntUm,
  startYUm: IntUm,
  endXUm: IntUm,
  endYUm: IntUm,
  kneeMode: KneeMode = 'hv-first'
): PointUm[] {
  const sx = Math.round(startXUm);
  const sy = Math.round(startYUm);
  const ex = Math.round(endXUm);
  const ey = Math.round(endYUm);

  if (sx === ex && sy === ey) return [{ xUm: sx, yUm: sy }];

  if (kneeMode === 'free') {
    return [
      { xUm: sx, yUm: sy },
      { xUm: ex, yUm: ey }
    ];
  }

  const dx = ex - sx;
  const dy = ey - sy;
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);

  if (kneeMode === 'ortho-hv' || kneeMode === 'ortho-vh') {
    if (adx === 0 || ady === 0) {
      return [
        { xUm: sx, yUm: sy },
        { xUm: ex, yUm: ey }
      ];
    }
    const corner: PointUm = kneeMode === 'ortho-hv' ? { xUm: ex, yUm: sy } : { xUm: sx, yUm: ey };
    return [
      { xUm: sx, yUm: sy },
      corner,
      { xUm: ex, yUm: ey }
    ];
  }

  if (adx === 0 || ady === 0 || adx === ady) {
    return [
      { xUm: sx, yUm: sy },
      { xUm: ex, yUm: ey }
    ];
  }

  const diag = Math.min(adx, ady);
  const dirX = Math.sign(dx);
  const dirY = Math.sign(dy);

  const knee: PointUm =
    kneeMode === 'diag-first'
      ? { xUm: sx + dirX * diag, yUm: sy + dirY * diag }
      : { xUm: ex - dirX * diag, yUm: ey - dirY * diag };

  return [
    { xUm: sx, yUm: sy },
    knee,
    { xUm: ex, yUm: ey }
  ];
}

export function polylineToTraceSegments(
  points: ReadonlyArray<PointUm>,
  netId: string,
  layer: CopperLayerId,
  widthUm: IntUm,
  idPrefix = 'tr'
): ShieldTraceSegment[] {
  const out: ShieldTraceSegment[] = [];
  const stamp = Date.now().toString(36);
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (a.xUm === b.xUm && a.yUm === b.yUm) continue;
    out.push({
      id: `${idPrefix}_${stamp}_${i}_${Math.floor(Math.random() * 10000)}`,
      netId,
      layer,
      x1Um: a.xUm,
      y1Um: a.yUm,
      x2Um: b.xUm,
      y2Um: b.yUm,
      widthUm: Math.round(widthUm)
    });
  }
  return out;
}

export function createRuleVia(doc: ShieldDocument, netId: string, xUm: IntUm, yUm: IntUm): ShieldVia {
  const r = doc.rules;
  const drillUm = Math.max(r.minViaDrillUm, r.defaultViaDrillUm ?? r.minViaDrillUm);
  const diameterUm = Math.max(
    r.minViaDiameterUm,
    r.defaultViaDiameterUm ?? r.minViaDiameterUm,
    drillUm + 2 * r.minAnnularRingUm
  );
  return {
    id: `via_${Date.now().toString(36)}_${Math.floor(Math.random() * 10000)}`,
    netId,
    xUm: Math.round(xUm),
    yUm: Math.round(yUm),
    drillUm,
    diameterUm
  };
}

export function getDefaultTraceWidthForNet(doc: ShieldDocument, netId: string): IntUm {
  const r = doc.rules;
  const net = doc.nets.find((n) => n.id === netId);
  let width = r.defaultTraceWidthUm;
  if (net) {
    if (net.kind === 'power' || net.kind === 'gnd') {
      width = Math.max(width, r.powerTraceWidthUm);
    }
    if (net.maxCurrentMa && net.maxCurrentMa > 0) {
      const ipcUm = Math.ceil(calcIpc2221MinWidthMm(net.maxCurrentMa / 1000, r.copperWeightOz, 10) * 1000);
      width = Math.max(width, ipcUm);
    }
    if (net.traceWidthOverrideUm && net.traceWidthOverrideUm > 0) {
      width = Math.max(r.minTraceWidthUm, net.traceWidthOverrideUm);
    }
  }
  return Math.max(r.minTraceWidthUm, Math.round(width));
}

export function snapRouteTarget(
  doc: ShieldDocument,
  rawXUm: IntUm,
  rawYUm: IntUm,
  gridUm: IntUm,
  activeLayer: CopperLayerId,
  activeNetId: string | null = null,
  snapRadiusUm: IntUm = 1200,
  cachedPads?: ReadonlyArray<ResolvedPad>
): RouteSnapResult {
  const pads = cachedPads ?? resolveAllPads(doc);

  let bestPad: ResolvedPad | null = null;
  let bestPadDist = snapRadiusUm;
  for (const p of pads) {
    if (p.kind === 'npth' || !p.layers.includes(activeLayer)) continue;
    if (activeNetId && p.netId !== activeNetId && !(p.partRole === 'jumper' && !p.netId)) continue;
    const d = distPointsUm(rawXUm, rawYUm, p.xUm, p.yUm);
    if (d <= bestPadDist) {
      bestPadDist = d;
      bestPad = p;
    }
  }
  if (bestPad) {
    return {
      xUm: bestPad.xUm,
      yUm: bestPad.yUm,
      snappedTo: 'pad',
      netId: bestPad.netId || null,
      partId: bestPad.partId,
      ...(bestPad.partRole ? { partRole: bestPad.partRole } : {}),
      label: `${bestPad.refDes}.${bestPad.padName}`
    };
  }

  let bestVia: ShieldVia | null = null;
  let bestViaDist = snapRadiusUm;
  for (const v of doc.vias) {
    if (activeNetId && v.netId !== activeNetId) continue;
    const d = distPointsUm(rawXUm, rawYUm, v.xUm, v.yUm);
    if (d <= bestViaDist) {
      bestViaDist = d;
      bestVia = v;
    }
  }
  if (bestVia) {
    return {
      xUm: bestVia.xUm,
      yUm: bestVia.yUm,
      snappedTo: 'via',
      netId: bestVia.netId,
      label: `Via (${bestVia.netId})`
    };
  }

  // Snap to existing trace endpoints of the active net (or any net when starting a route)
  let bestEp: { xUm: IntUm; yUm: IntUm; netId: string } | null = null;
  let bestEpDist = Math.round(snapRadiusUm * 0.8);
  for (const tr of doc.traces) {
    if (tr.layer !== activeLayer) continue;
    if (activeNetId && tr.netId !== activeNetId) continue;
    const d1 = distPointsUm(rawXUm, rawYUm, tr.x1Um, tr.y1Um);
    if (d1 <= bestEpDist) {
      bestEpDist = d1;
      bestEp = { xUm: tr.x1Um, yUm: tr.y1Um, netId: tr.netId };
    }
    const d2 = distPointsUm(rawXUm, rawYUm, tr.x2Um, tr.y2Um);
    if (d2 <= bestEpDist) {
      bestEpDist = d2;
      bestEp = { xUm: tr.x2Um, yUm: tr.y2Um, netId: tr.netId };
    }
  }
  if (bestEp) {
    return {
      xUm: bestEp.xUm,
      yUm: bestEp.yUm,
      snappedTo: 'trace',
      netId: bestEp.netId
    };
  }

  return {
    xUm: snapUm(rawXUm, gridUm),
    yUm: snapUm(rawYUm, gridUm),
    snappedTo: 'grid',
    netId: activeNetId
  };
}

/**
 * Evaluates live copper clearance for a draft 45° route + optional pending via so the UI
 * can draw an immediate green/red clearance halo while routing.
 */
export function evaluateLiveRouteClearance(
  doc: ShieldDocument,
  board: BoardProfile,
  segments: ReadonlyArray<Pick<ShieldTraceSegment, 'x1Um' | 'y1Um' | 'x2Um' | 'y2Um' | 'widthUm' | 'layer'>>,
  netId: string,
  pendingVia?: Pick<ShieldVia, 'xUm' | 'yUm' | 'diameterUm' | 'drillUm'> | null,
  cachedPads?: ReadonlyArray<ResolvedPad>
): LiveClearanceResult {
  const r = doc.rules;
  const pads = cachedPads ?? resolveAllPads(doc);
  const keepOuts = getCopperKeepOutRectsUm(board);
  const { outline } = resolveEffectiveOutline(doc);
  const violations: LiveClearanceHit[] = [];
  let minObserved = Infinity;

  for (const seg of segments) {
    const halfW = seg.widthUm / 2;
    const mx = Math.round((seg.x1Um + seg.x2Um) / 2);
    const my = Math.round((seg.y1Um + seg.y2Um) / 2);

    // 1. Board outline & cutout edge clearance
    if (!pointInBoardUm(mx, my, outline) || !pointInBoardUm(seg.x2Um, seg.y2Um, outline)) {
      violations.push({ xUm: seg.x2Um, yUm: seg.y2Um, actualUm: 0, requiredUm: r.minEdgeClearanceUm, reason: 'Outside shield outline / inside cutout' });
      minObserved = 0;
    } else {
      const edgeClr = distSegmentToBoardEdgeUm(seg.x1Um, seg.y1Um, seg.x2Um, seg.y2Um, outline) - halfW;
      minObserved = Math.min(minObserved, edgeClr);
      if (edgeClr < r.minEdgeClearanceUm - 2) {
        violations.push({ xUm: mx, yUm: my, actualUm: Math.max(0, Math.round(edgeClr)), requiredUm: r.minEdgeClearanceUm, reason: 'Too close to board edge/cutout' });
      }
    }

    // 2. Copper keep-outs (e.g. ESP32-S3 2.4 GHz Antenna)
    for (const ko of keepOuts) {
      if (!keepOutAppliesToLayer(ko, seg.layer)) continue;
      if (segmentIntersectsRectUm(seg.x1Um, seg.y1Um, seg.x2Um, seg.y2Um, ko, halfW)) {
        violations.push({ xUm: mx, yUm: my, actualUm: 0, requiredUm: r.minClearanceUm, reason: `Copper keep-out: ${ko.id}` });
        minObserved = 0;
      }
    }

    // 3. Foreign pads & NPTH mounting holes
    for (const p of pads) {
      if (!p.layers.includes(seg.layer)) continue;
      if (p.kind !== 'npth' && (p.netId === netId || (p.partRole === 'jumper' && !p.netId))) continue;
      const clr = distSegmentToPadCopperUm(seg.x1Um, seg.y1Um, seg.x2Um, seg.y2Um, p) - halfW;
      const req = p.kind === 'npth' ? r.minEdgeClearanceUm : r.minClearanceUm;
      minObserved = Math.min(minObserved, clr);
      if (clr < req - 2) {
        violations.push({
          xUm: p.xUm,
          yUm: p.yUm,
          actualUm: Math.max(0, Math.round(clr)),
          requiredUm: req,
          reason: `Clearance to ${p.refDes}.${p.padName}`
        });
      }
    }

    // 4. Foreign traces on same layer
    for (const tr of doc.traces) {
      if (tr.layer !== seg.layer || tr.netId === netId) continue;
      const clr =
        segmentToSegmentDistUm(seg.x1Um, seg.y1Um, seg.x2Um, seg.y2Um, tr.x1Um, tr.y1Um, tr.x2Um, tr.y2Um) -
        halfW -
        tr.widthUm / 2;
      minObserved = Math.min(minObserved, clr);
      if (clr < r.minClearanceUm - 2) {
        violations.push({
          xUm: mx,
          yUm: my,
          actualUm: Math.max(0, Math.round(clr)),
          requiredUm: r.minClearanceUm,
          reason: `Clearance to trace (${tr.netId})`
        });
      }
    }

    // 5. Foreign vias
    for (const v of doc.vias) {
      if (v.netId === netId) continue;
      const clr = pointToSegmentDistUm(v.xUm, v.yUm, seg.x1Um, seg.y1Um, seg.x2Um, seg.y2Um) - halfW - v.diameterUm / 2;
      minObserved = Math.min(minObserved, clr);
      if (clr < r.minClearanceUm - 2) {
        violations.push({
          xUm: v.xUm,
          yUm: v.yUm,
          actualUm: Math.max(0, Math.round(clr)),
          requiredUm: r.minClearanceUm,
          reason: `Clearance to via (${v.netId})`
        });
      }
    }
  }

  if (pendingVia) {
    const vr = pendingVia.diameterUm / 2;
    const edgeClr = distPointToBoardEdgeUm(pendingVia.xUm, pendingVia.yUm, outline) - vr;
    if (!pointInBoardUm(pendingVia.xUm, pendingVia.yUm, outline) || edgeClr < r.minEdgeClearanceUm - 2) {
      violations.push({
        xUm: pendingVia.xUm,
        yUm: pendingVia.yUm,
        actualUm: Math.max(0, Math.round(edgeClr)),
        requiredUm: r.minEdgeClearanceUm,
        reason: 'Via too close to board edge'
      });
    }
    for (const p of pads) {
      if (p.kind !== 'npth' && p.netId === netId) continue;
      const clr = distPointToPadCopperUm(pendingVia.xUm, pendingVia.yUm, p) - vr;
      if (clr < r.minClearanceUm - 2) {
        violations.push({
          xUm: pendingVia.xUm,
          yUm: pendingVia.yUm,
          actualUm: Math.max(0, Math.round(clr)),
          requiredUm: r.minClearanceUm,
          reason: `Via too close to ${p.refDes}.${p.padName}`
        });
      }
    }
  }

  return {
    ok: violations.length === 0,
    requiredClearanceUm: r.minClearanceUm,
    minObservedUm: Number.isFinite(minObserved) ? Math.max(0, Math.round(minObserved)) : r.minClearanceUm,
    violations
  };
}
