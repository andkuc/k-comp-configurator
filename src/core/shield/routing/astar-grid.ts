// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Routing Grid of the A* Assist: Board Edge, Keep-Outs, Foreign Copper & Places Without Room for a Via (100% DOM-Free)
import type { BoardProfile, CopperLayerId, IntUm, PointUm, ShieldBoardOutline, ShieldDocument, ShieldOutlineRectUm } from '../../../types';
import { resolveEffectiveOutline } from '../edge-cuts';
import { getOutlineBoundsUm } from '../model';
import { SOLDER_FILLET_MM } from '../pin-headers';
import { JOINT_AIR_UM, getStandingBodyRectsUm, getTallBaseRectsUm, isUnplatedBoard } from '../solder-access';
import {
  distPointToPadCopperUm,
  getCopperKeepOutRectsUm,
  keepOutAppliesToLayer,
  pointInBoardUm,
  pointToSegmentDistUm,
  resolveAllPads,
  type ResolvedPad
} from './geom';
import { createRuleVia } from './router45';

/** Bits of `RouteGrid.flags` besides the two of `layerBit` (copper blocked): no via. */
export const NO_VIA = 4;
const BLOCKED = 7;
export const LAYERS: ReadonlyArray<CopperLayerId> = ['F.Cu', 'B.Cu'];

export interface RouteGrid {
  readonly stepUm: IntUm;
  readonly cols: number;
  readonly rows: number;
  readonly originXUm: IntUm;
  readonly originYUm: IntUm;
  readonly flags: Uint8Array;
}

export function layerBit(layer: CopperLayerId): number {
  return layer === 'F.Cu' ? 1 : 2;
}

export function toGridX(g: RouteGrid, xUm: IntUm): number {
  return Math.max(0, Math.min(g.cols - 1, Math.round((xUm - g.originXUm) / g.stepUm)));
}

export function toGridY(g: RouteGrid, yUm: IntUm): number {
  return Math.max(0, Math.min(g.rows - 1, Math.round((yUm - g.originYUm) / g.stepUm)));
}

/** Calls `fn` for the grid cells of a rectangle that is `marginUm` larger on every side. */
export function forCellsAround(
  g: RouteGrid,
  rect: ShieldOutlineRectUm,
  marginUm: number,
  fn: (cell: number, xUm: IntUm, yUm: IntUm) => void
): void {
  const x0 = toGridX(g, rect.minX - marginUm);
  const x1 = toGridX(g, rect.maxX + marginUm);
  const y0 = toGridY(g, rect.minY - marginUm);
  const y1 = toGridY(g, rect.maxY + marginUm);
  for (let gy = y0; gy <= y1; gy++) {
    for (let gx = x0; gx <= x1; gx++) fn(gy * g.cols + gx, g.originXUm + gx * g.stepUm, g.originYUm + gy * g.stepUm);
  }
}

function insideRect(xUm: number, yUm: number, r: ShieldOutlineRectUm, marginUm: number): boolean {
  return xUm >= r.minX - marginUm && xUm <= r.maxX + marginUm && yUm >= r.minY - marginUm && yUm <= r.maxY + marginUm;
}

function spanRect(a: PointUm, b: PointUm): ShieldOutlineRectUm {
  return { minX: Math.min(a.xUm, b.xUm), minY: Math.min(a.yUm, b.yUm), maxX: Math.max(a.xUm, b.xUm), maxY: Math.max(a.yUm, b.yUm) };
}

function pointRect(p: PointUm): ShieldOutlineRectUm {
  return spanRect(p, p);
}

/** What a new trace and a new via of the routed net need around their center line. */
interface RouteNeeds {
  readonly halfTraceUm: number;
  readonly viaRadiusUm: number;
  readonly clearanceUm: number;
  readonly edgeUm: number;
}

/** Outside of the board and in its cutouts nothing is allowed. Every edge then marks the places around it. */
function markBoardEdge(g: RouteGrid, outline: ShieldBoardOutline, need: RouteNeeds): void {
  for (let gy = 0; gy < g.rows; gy++) {
    for (let gx = 0; gx < g.cols; gx++) {
      if (!pointInBoardUm(g.originXUm + gx * g.stepUm, g.originYUm + gy * g.stepUm, outline)) g.flags[gy * g.cols + gx] = BLOCKED;
    }
  }
  const traceMargin = need.edgeUm + need.halfTraceUm;
  const viaMargin = need.edgeUm + need.viaRadiusUm;
  for (const ring of [outline.polygon, ...outline.cutouts.map((c) => c.polygon)]) {
    ring.forEach((b, i) => {
      const a = ring[(i || ring.length) - 1];
      forCellsAround(g, spanRect(a, b), Math.max(traceMargin, viaMargin), (cell, wx, wy) => {
        const d = pointToSegmentDistUm(wx, wy, a.xUm, a.yUm, b.xUm, b.yUm);
        if (d < traceMargin) g.flags[cell] = BLOCKED;
        else if (d < viaMargin) g.flags[cell] |= NO_VIA;
      });
    });
  }
}

function markCopperKeepOuts(g: RouteGrid, board: BoardProfile, need: RouteNeeds): void {
  for (const ko of getCopperKeepOutRectsUm(board)) {
    const layers = LAYERS.reduce((acc, l) => acc | (keepOutAppliesToLayer(ko, l) ? layerBit(l) : 0), 0);
    forCellsAround(g, ko, Math.max(need.halfTraceUm, need.viaRadiusUm), (cell, wx, wy) => {
      if (insideRect(wx, wy, ko, need.viaRadiusUm)) g.flags[cell] |= NO_VIA;
      if (layers && insideRect(wx, wy, ko, need.halfTraceUm)) g.flags[cell] |= layers | NO_VIA;
    });
  }
}

/** Marks `bits` where a point is closer than `copperUm` to the pad, and "no via" where it is closer than `viaUm`. */
function markPad(g: RouteGrid, p: ResolvedPad, bits: number, copperUm: number, viaUm: number): void {
  const padHalf = Math.ceil(Math.max(p.widthUm, p.heightUm) / 2);
  forCellsAround(g, pointRect(p), padHalf + Math.max(copperUm, viaUm), (cell, wx, wy) => {
    const d = distPointToPadCopperUm(wx, wy, p);
    if (d < copperUm) g.flags[cell] |= bits;
    if (d < viaUm) g.flags[cell] |= NO_VIA;
  });
}

function markPads(g: RouteGrid, doc: ShieldDocument, netId: string, need: RouteNeeds): void {
  for (const p of resolveAllPads(doc)) {
    const bits = p.layers.reduce((acc, l) => acc | layerBit(l), 0);
    if (p.kind === 'npth') {
      markPad(g, p, bits, need.edgeUm + need.halfTraceUm, need.edgeUm + need.viaRadiusUm);
    } else if (p.netId !== netId) {
      markPad(g, p, bits, need.clearanceUm + need.halfTraceUm, need.clearanceUm + need.viaRadiusUm);
    } else {
      // Own pads are free for copper, but a via keeps off their holes and their solder
      markPad(g, p, 0, 0, need.viaRadiusUm);
    }
  }
}

function markTracesAndVias(g: RouteGrid, doc: ShieldDocument, netId: string, need: RouteNeeds): void {
  for (const t of doc.traces) {
    if (t.netId === netId) continue;
    const copperUm = t.widthUm / 2 + need.clearanceUm + need.halfTraceUm;
    const viaUm = t.widthUm / 2 + need.clearanceUm + need.viaRadiusUm;
    const rect = spanRect({ xUm: t.x1Um, yUm: t.y1Um }, { xUm: t.x2Um, yUm: t.y2Um });
    forCellsAround(g, rect, Math.max(copperUm, viaUm), (cell, wx, wy) => {
      const d = pointToSegmentDistUm(wx, wy, t.x1Um, t.y1Um, t.x2Um, t.y2Um);
      if (d < copperUm) g.flags[cell] |= layerBit(t.layer) | NO_VIA;
      if (d < viaUm) g.flags[cell] |= NO_VIA;
    });
  }
  for (const v of doc.vias) {
    const own = v.netId === netId;
    const copperUm = own ? 0 : v.diameterUm / 2 + need.clearanceUm + need.halfTraceUm;
    const viaUm = v.diameterUm / 2 + need.viaRadiusUm + (own ? 0 : need.clearanceUm);
    forCellsAround(g, pointRect(v), Math.max(copperUm, viaUm), (cell, wx, wy) => {
      const d = Math.hypot(wx - v.xUm, wy - v.yUm);
      if (d < copperUm) g.flags[cell] |= BLOCKED;
      if (d < viaUm) g.flags[cell] |= NO_VIA;
    });
  }
}

/**
 * On a board without plated holes a via is a wire, soldered on both sides: it needs a place where nothing sits on the
 * Shield, and where no tall part of the base board is right below.
 */
function markWireViaKeepOuts(g: RouteGrid, doc: ShieldDocument, board: BoardProfile, viaRadiusUm: number): void {
  const mark = (rects: ReadonlyArray<ShieldOutlineRectUm>, marginUm: number): void => {
    for (const r of rects) {
      forCellsAround(g, r, marginUm, (cell, wx, wy) => {
        if (insideRect(wx, wy, r, marginUm)) g.flags[cell] |= NO_VIA;
      });
    }
  };
  mark(getStandingBodyRectsUm(doc), viaRadiusUm);
  mark(getTallBaseRectsUm(board, doc), (SOLDER_FILLET_MM.diameter * 1000) / 2 + JOINT_AIR_UM);
}

/** Grid over the Shield with every place marked that a trace or a via of `netId` has to keep off. */
export function buildRouteGrid(
  doc: ShieldDocument,
  board: BoardProfile,
  netId: string,
  traceWidthUm: IntUm,
  stepUm: IntUm
): RouteGrid {
  const need: RouteNeeds = {
    halfTraceUm: traceWidthUm / 2,
    viaRadiusUm: createRuleVia(doc, netId, 0, 0).diameterUm / 2,
    clearanceUm: doc.rules.minClearanceUm,
    edgeUm: doc.rules.minEdgeClearanceUm
  };
  // With the cutouts and the outline that the user has drawn, and with rounded corners, as in the design rule check
  const { outline } = resolveEffectiveOutline(doc);
  const ob = getOutlineBoundsUm(outline.polygon);
  const originXUm = Math.floor(ob.minX / stepUm) * stepUm;
  const originYUm = Math.floor(ob.minY / stepUm) * stepUm;
  const cols = Math.min(340, Math.max(4, Math.ceil((ob.maxX - originXUm) / stepUm) + 1));
  const rows = Math.min(340, Math.max(4, Math.ceil((ob.maxY - originYUm) / stepUm) + 1));
  const g: RouteGrid = { stepUm, cols, rows, originXUm, originYUm, flags: new Uint8Array(cols * rows) };

  markBoardEdge(g, outline, need);
  markCopperKeepOuts(g, board, need);
  markPads(g, doc, netId, need);
  markTracesAndVias(g, doc, netId, need);
  if (isUnplatedBoard(doc.rules)) markWireViaKeepOuts(g, doc, board, need.viaRadiusUm);
  return g;
}
