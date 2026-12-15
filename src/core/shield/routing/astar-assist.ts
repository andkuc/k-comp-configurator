// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Optional Single-Net 2-Layer A* Assist Router (0.635 mm / 0.3175 mm Grid, 45° Smoothing, Negative-Coord Safe)
import type {
  BoardProfile,
  CopperLayerId,
  IntUm,
  PointUm,
  ShieldDocument,
  ShieldTraceSegment,
  ShieldVia
} from '../../../types';
import { getOutlineBoundsUm } from '../model';
import {
  distPointToBoardEdgeUm,
  distPointToPadCopperUm,
  getCopperKeepOutRectsUm,
  keepOutAppliesToLayer,
  pointInBoardUm,
  pointToSegmentDistUm,
  resolveAllPads
} from './geom';
import { createRuleVia, getDefaultTraceWidthForNet } from './router45';

export interface AStarRouteRequest {
  readonly netId: string;
  readonly fromXUm: IntUm;
  readonly fromYUm: IntUm;
  readonly toXUm: IntUm;
  readonly toYUm: IntUm;
  readonly preferredLayer?: CopperLayerId;
  readonly gridUm?: IntUm;
  readonly traceWidthUm?: IntUm;
  readonly allowVias?: boolean;
  readonly maxExpansions?: number;
}

export interface AStarRouteResult {
  readonly ok: boolean;
  readonly traces: ReadonlyArray<ShieldTraceSegment>;
  readonly vias: ReadonlyArray<ShieldVia>;
  readonly expandedNodes: number;
  readonly reason?: string;
}

const DIRS: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 1000],
  [-1, 0, 1000],
  [0, 1, 1000],
  [0, -1, 1000],
  [1, 1, 1414],
  [1, -1, 1414],
  [-1, 1, 1414],
  [-1, -1, 1414]
];

interface HeapNode {
  readonly idx: number;
  readonly f: number;
}

class MinHeap {
  private readonly items: HeapNode[] = [];
  get size(): number {
    return this.items.length;
  }
  push(node: HeapNode): void {
    this.items.push(node);
    let i = this.items.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.items[p].f <= this.items[i].f) break;
      const tmp = this.items[p];
      this.items[p] = this.items[i];
      this.items[i] = tmp;
      i = p;
    }
  }
  pop(): HeapNode | undefined {
    if (this.items.length === 0) return undefined;
    const top = this.items[0];
    const last = this.items.pop()!;
    if (this.items.length > 0) {
      this.items[0] = last;
      let i = 0;
      const n = this.items.length;
      while (true) {
        let best = i;
        const l = i * 2 + 1;
        const r = l + 1;
        if (l < n && this.items[l].f < this.items[best].f) best = l;
        if (r < n && this.items[r].f < this.items[best].f) best = r;
        if (best === i) break;
        const tmp = this.items[i];
        this.items[i] = this.items[best];
        this.items[best] = tmp;
        i = best;
      }
    }
    return top;
  }
}

function octileHeuristic(x0: number, y0: number, x1: number, y1: number): number {
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  return Math.max(dx, dy) * 1000 + Math.min(dx, dy) * 414;
}

function runGridPass(
  doc: ShieldDocument,
  board: BoardProfile,
  req: AStarRouteRequest,
  stepUm: IntUm
): AStarRouteResult {
  const r = doc.rules;
  const traceW = req.traceWidthUm ?? getDefaultTraceWidthForNet(doc, req.netId);
  const halfW = traceW / 2;
  const clearanceInflate = halfW + r.minClearanceUm;
  const viaRadius = Math.max(r.minViaDiameterUm, r.minViaDrillUm + 2 * r.minAnnularRingUm) / 2;
  const viaInflate = viaRadius + r.minClearanceUm;

  const ob = getOutlineBoundsUm(doc.outline.polygon);
  const originX = Math.floor(ob.minX / stepUm) * stepUm;
  const originY = Math.floor(ob.minY / stepUm) * stepUm;
  const cols = Math.min(340, Math.max(4, Math.ceil((ob.maxX - originX) / stepUm) + 1));
  const rows = Math.min(340, Math.max(4, Math.ceil((ob.maxY - originY) / stepUm) + 1));

  const toGX = (xUm: IntUm): number => Math.max(0, Math.min(cols - 1, Math.round((xUm - originX) / stepUm)));
  const toGY = (yUm: IntUm): number => Math.max(0, Math.min(rows - 1, Math.round((yUm - originY) / stepUm)));
  const toWorldX = (gx: number): IntUm => originX + gx * stepUm;
  const toWorldY = (gy: number): IntUm => originY + gy * stepUm;

  const sx = toGX(req.fromXUm);
  const sy = toGY(req.fromYUm);
  const ex = toGX(req.toXUm);
  const ey = toGY(req.toYUm);
  const startLayerIdx = req.preferredLayer === 'B.Cu' ? 1 : 0;

  // Obstacle flags: bit 0 = blocked F.Cu, bit 1 = blocked B.Cu, bit 2 = via forbidden
  const gridFlags = new Uint8Array(cols * rows);
  const pads = resolveAllPads(doc);
  const keepOuts = getCopperKeepOutRectsUm(board);

  const foreignPads = pads.filter((p) => p.kind === 'npth' || p.netId !== req.netId);
  const foreignTraces = doc.traces.filter((t) => t.netId !== req.netId);
  const foreignVias = doc.vias.filter((v) => v.netId !== req.netId);

  const edgeMargin = Math.max(0, r.minEdgeClearanceUm + halfW - Math.round(stepUm * 0.25));

  for (let gy = 0; gy < rows; gy++) {
    const wy = toWorldY(gy);
    for (let gx = 0; gx < cols; gx++) {
      const wx = toWorldX(gx);
      const cellIdx = gy * cols + gx;
      if (!pointInBoardUm(wx, wy, doc.outline) || distPointToBoardEdgeUm(wx, wy, doc.outline) < edgeMargin) {
        gridFlags[cellIdx] = 7;
        continue;
      }
      for (const ko of keepOuts) {
        if (wx >= ko.minX - halfW && wx <= ko.maxX + halfW && wy >= ko.minY - halfW && wy <= ko.maxY + halfW) {
          if (keepOutAppliesToLayer(ko, 'F.Cu')) gridFlags[cellIdx] |= 1 | 4;
          if (keepOutAppliesToLayer(ko, 'B.Cu')) gridFlags[cellIdx] |= 2 | 4;
        }
      }
    }
  }

  // Mark foreign pads
  for (const p of foreignPads) {
    const padHalf = Math.ceil(Math.max(p.widthUm, p.heightUm) / 2);
    const rad = padHalf + (p.kind === 'npth' ? r.minEdgeClearanceUm + halfW : clearanceInflate);
    const viaRad = padHalf + viaInflate;
    const maxR = Math.max(rad, viaRad);
    const x0 = toGX(p.xUm - maxR);
    const x1 = toGX(p.xUm + maxR);
    const y0 = toGY(p.yUm - maxR);
    const y1 = toGY(p.yUm + maxR);
    const hasTop = p.layers.includes('F.Cu');
    const hasBot = p.layers.includes('B.Cu');

    for (let gy = y0; gy <= y1; gy++) {
      const wy = toWorldY(gy);
      for (let gx = x0; gx <= x1; gx++) {
        const wx = toWorldX(gx);
        const d = distPointToPadCopperUm(wx, wy, p);
        const cellIdx = gy * cols + gx;
        if (d < (p.kind === 'npth' ? r.minEdgeClearanceUm + halfW : clearanceInflate)) {
          if (hasTop) gridFlags[cellIdx] |= 1;
          if (hasBot) gridFlags[cellIdx] |= 2;
        }
        if (d < viaInflate) {
          gridFlags[cellIdx] |= 4;
        }
      }
    }
  }

  // Mark foreign traces
  for (const tr of foreignTraces) {
    const rad = tr.widthUm / 2 + clearanceInflate;
    const x0 = toGX(Math.min(tr.x1Um, tr.x2Um) - rad);
    const x1 = toGX(Math.max(tr.x1Um, tr.x2Um) + rad);
    const y0 = toGY(Math.min(tr.y1Um, tr.y2Um) - rad);
    const y1 = toGY(Math.max(tr.y1Um, tr.y2Um) + rad);
    const bit = tr.layer === 'F.Cu' ? 1 : 2;
    for (let gy = y0; gy <= y1; gy++) {
      const wy = toWorldY(gy);
      for (let gx = x0; gx <= x1; gx++) {
        const wx = toWorldX(gx);
        const d = pointToSegmentDistUm(wx, wy, tr.x1Um, tr.y1Um, tr.x2Um, tr.y2Um);
        if (d < rad) gridFlags[gy * cols + gx] |= bit | 4;
      }
    }
  }

  // Mark foreign vias
  for (const v of foreignVias) {
    const rad = v.diameterUm / 2 + clearanceInflate;
    const x0 = toGX(v.xUm - rad);
    const x1 = toGX(v.xUm + rad);
    const y0 = toGY(v.yUm - rad);
    const y1 = toGY(v.yUm + rad);
    for (let gy = y0; gy <= y1; gy++) {
      const wy = toWorldY(gy);
      for (let gx = x0; gx <= x1; gx++) {
        const wx = toWorldX(gx);
        if (Math.hypot(wx - v.xUm, wy - v.yUm) < rad) {
          gridFlags[gy * cols + gx] |= 7;
        }
      }
    }
  }

  // Unblock exact start and goal cells so pad-center entry/exit is always legal
  gridFlags[sy * cols + sx] = 0;
  gridFlags[ey * cols + ex] = 0;

  const planeSize = cols * rows;
  const totalStates = planeSize * 2;
  const gScore = new Int32Array(totalStates).fill(0x3fffffff);
  const cameFrom = new Int32Array(totalStates).fill(-1);
  const cameDir = new Int8Array(totalStates).fill(-1);
  const closed = new Uint8Array(totalStates);

  const encode = (layer: number, gx: number, gy: number): number => layer * planeSize + gy * cols + gx;
  const open = new MinHeap();

  const startState = encode(startLayerIdx, sx, sy);
  gScore[startState] = 0;
  open.push({ idx: startState, f: octileHeuristic(sx, sy, ex, ey) });

  // Also allow starting on the opposite layer with small bias if THT/dual-layer
  if (req.allowVias !== false) {
    const altStart = encode(1 - startLayerIdx, sx, sy);
    gScore[altStart] = 600;
    open.push({ idx: altStart, f: 600 + octileHeuristic(sx, sy, ex, ey) });
  }

  const maxExpansions = req.maxExpansions ?? 24000;
  let expanded = 0;
  let goalState = -1;

  while (open.size > 0 && expanded < maxExpansions) {
    const cur = open.pop()!;
    if (closed[cur.idx]) continue;
    closed[cur.idx] = 1;
    expanded++;

    const layer = cur.idx >= planeSize ? 1 : 0;
    const rem = cur.idx - layer * planeSize;
    const gy = Math.floor(rem / cols);
    const gx = rem - gy * cols;

    if (gx === ex && gy === ey) {
      goalState = cur.idx;
      break;
    }

    const curG = gScore[cur.idx];
    const prevDir = cameDir[cur.idx];
    const layerBit = layer === 0 ? 1 : 2;

    for (let d = 0; d < DIRS.length; d++) {
      const [dx, dy, moveCost] = DIRS[d];
      const nx = gx + dx;
      const ny = gy + dy;
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
      const nCell = ny * cols + nx;
      if ((gridFlags[nCell] & layerBit) !== 0) continue;
      // Prevent diagonal corner-cutting across blocked adjacent cells
      if (dx !== 0 && dy !== 0) {
        if ((gridFlags[gy * cols + nx] & layerBit) !== 0 || (gridFlags[ny * cols + gx] & layerBit) !== 0) {
          continue;
        }
      }
      const nState = encode(layer, nx, ny);
      if (closed[nState]) continue;
      const bendPenalty = prevDir >= 0 && prevDir !== d ? 320 : 0;
      const tentativeG = curG + moveCost + bendPenalty;
      if (tentativeG < gScore[nState]) {
        gScore[nState] = tentativeG;
        cameFrom[nState] = cur.idx;
        cameDir[nState] = d;
        open.push({ idx: nState, f: tentativeG + octileHeuristic(nx, ny, ex, ey) });
      }
    }

    // Optional via layer switch
    if (req.allowVias !== false && (gridFlags[gy * cols + gx] & 4) === 0 && !(gx === sx && gy === sy)) {
      const otherLayer = 1 - layer;
      const otherBit = otherLayer === 0 ? 1 : 2;
      if ((gridFlags[gy * cols + gx] & otherBit) === 0) {
        const vState = encode(otherLayer, gx, gy);
        if (!closed[vState]) {
          const tentativeG = curG + 9500;
          if (tentativeG < gScore[vState]) {
            gScore[vState] = tentativeG;
            cameFrom[vState] = cur.idx;
            cameDir[vState] = -1;
            open.push({ idx: vState, f: tentativeG + octileHeuristic(gx, gy, ex, ey) });
          }
        }
      }
    }
  }

  if (goalState < 0) {
    return { ok: false, traces: [], vias: [], expandedNodes: expanded, reason: 'No clear route found within clearance rules' };
  }

  // Reconstruct raw grid path
  interface RawNode {
    layer: CopperLayerId;
    xUm: IntUm;
    yUm: IntUm;
  }
  const rev: RawNode[] = [];
  let cursor = goalState;
  while (cursor >= 0) {
    const layerIdx = cursor >= planeSize ? 1 : 0;
    const rem = cursor - layerIdx * planeSize;
    const gy = Math.floor(rem / cols);
    const gx = rem - gy * cols;
    rev.push({
      layer: layerIdx === 0 ? 'F.Cu' : 'B.Cu',
      xUm: toWorldX(gx),
      yUm: toWorldY(gy)
    });
    cursor = cameFrom[cursor];
  }
  rev.reverse();

  // Anchor exact pad/target endpoints
  if (rev.length > 0) {
    rev[0] = { ...rev[0], xUm: req.fromXUm, yUm: req.fromYUm };
    rev[rev.length - 1] = { ...rev[rev.length - 1], xUm: req.toXUm, yUm: req.toYUm };
  }

  // Split into per-layer runs + vias, then collapse collinear 45°/orthogonal points
  const traces: ShieldTraceSegment[] = [];
  const vias: ShieldVia[] = [];
  const stamp = Date.now().toString(36);
  let segSeq = 0;

  const flushRun = (layer: CopperLayerId, pts: PointUm[]): void => {
    if (pts.length < 2) return;
    const simplified: PointUm[] = [pts[0]];
    for (let i = 1; i + 1 < pts.length; i++) {
      const a = simplified[simplified.length - 1];
      const b = pts[i];
      const c = pts[i + 1];
      const cross = (b.xUm - a.xUm) * (c.yUm - b.yUm) - (b.yUm - a.yUm) * (c.xUm - b.xUm);
      if (cross !== 0) simplified.push(b);
    }
    simplified.push(pts[pts.length - 1]);

    for (let i = 0; i + 1 < simplified.length; i++) {
      const a = simplified[i];
      const b = simplified[i + 1];
      if (a.xUm === b.xUm && a.yUm === b.yUm) continue;
      traces.push({
        id: `astar_${stamp}_${segSeq++}_${Math.floor(Math.random() * 1000)}`,
        netId: req.netId,
        layer,
        x1Um: a.xUm,
        y1Um: a.yUm,
        x2Um: b.xUm,
        y2Um: b.yUm,
        widthUm: traceW
      });
    }
  };

  let curLayer: CopperLayerId = rev[0].layer;
  let curPts: PointUm[] = [{ xUm: rev[0].xUm, yUm: rev[0].yUm }];
  for (let i = 1; i < rev.length; i++) {
    const n = rev[i];
    if (n.layer !== curLayer) {
      flushRun(curLayer, curPts);
      vias.push(createRuleVia(doc, req.netId, n.xUm, n.yUm));
      curLayer = n.layer;
      curPts = [{ xUm: n.xUm, yUm: n.yUm }];
    } else {
      curPts.push({ xUm: n.xUm, yUm: n.yUm });
    }
  }
  flushRun(curLayer, curPts);

  return { ok: traces.length > 0, traces, vias, expandedNodes: expanded };
}

/**
 * Single-Net A* Assist Router: tries a fast 0.635 mm grid first and falls back to 0.3175 mm
 * (318 µm) if congested, returning clean 45°-smoothed segments + optional vias.
 */
export function routeSingleNetAStar(
  doc: ShieldDocument,
  board: BoardProfile,
  req: AStarRouteRequest
): AStarRouteResult {
  const firstStep = req.gridUm ?? 635;
  const first = runGridPass(doc, board, req, firstStep);
  if (first.ok || req.gridUm !== undefined) return first;
  return runGridPass(doc, board, req, 318);
}
