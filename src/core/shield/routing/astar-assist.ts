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
import { isUnplatedBoard } from '../solder-access';
import { LAYERS, NO_VIA, buildRouteGrid, layerBit, toGridX, toGridY, type RouteGrid } from './astar-grid';
import { collectNetCopper, type RatsnestAirwire } from './connectivity';
import { distPointsUm, nearestPointOnSegmentUm } from './geom';
import { buildNetGraph, pointInsideIsland, type NetCopper, type PourIslandConnectivityRef } from './net-graph';
import {
  createRuleVia,
  evaluateLiveRouteClearance,
  getDefaultTraceWidthForNet,
  polylineToTraceSegments,
  type LiveClearanceHit
} from './router45';

export interface AStarRouteRequest {
  readonly netId: string;
  readonly fromXUm: IntUm;
  readonly fromYUm: IntUm;
  readonly toXUm: IntUm;
  readonly toYUm: IntUm;
  /** Layers on which copper gets a joint at the start and at the end (default: both). */
  readonly fromLayers?: ReadonlyArray<CopperLayerId>;
  readonly toLayers?: ReadonlyArray<CopperLayerId>;
  /** The route ends where it first meets this copper, `toXUm` / `toYUm` do not count then. */
  readonly target?: NetCopper;
  readonly preferredLayer?: CopperLayerId;
  readonly gridUm?: IntUm;
  readonly traceWidthUm?: IntUm;
  readonly allowVias?: boolean;
  readonly maxExpansions?: number;
}

export interface AStarRouteResult {
  readonly ok: boolean;
  /** False when the route comes closer to other copper than the rules allow, because no better one was found. */
  readonly clear: boolean;
  /** The places where it does; empty for a clear route. */
  readonly tight: ReadonlyArray<LiveClearanceHit>;
  readonly traces: ReadonlyArray<ShieldTraceSegment>;
  readonly vias: ReadonlyArray<ShieldVia>;
  readonly expandedNodes: number;
  readonly reason?: string;
}

/** One place on the way of a route. */
interface PathPoint extends PointUm {
  readonly layer: CopperLayerId;
}

function otherLayer(layer: CopperLayerId): CopperLayerId {
  return layer === 'F.Cu' ? 'B.Cu' : 'F.Cu';
}

/** Cost of one via in thousandths of a grid step. On a board without plated holes every via is a wire to solder twice. */
const VIA_COST = 9500;
const WIRE_VIA_COST = 20000;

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

/** Where a route may end. */
interface RouteGoal {
  /** Lower bound of the cost from a grid cell to the end. */
  readonly remaining: (gx: number, gy: number) => number;
  /** The exact end of a route that arrives at this grid point, null when it has to go on. */
  readonly endAt: (p: PathPoint) => PointUm | null;
}

/** One given point, reached on one of `layers`. */
function pointGoal(g: RouteGrid, end: PointUm, layers: ReadonlyArray<CopperLayerId>): RouteGoal {
  const ex = toGridX(g, end.xUm);
  const ey = toGridY(g, end.yUm);
  return {
    remaining: (gx, gy) => octileHeuristic(gx, gy, ex, ey),
    endAt: (p) => (toGridX(g, p.xUm) === ex && toGridY(g, p.yUm) === ey && layers.includes(p.layer) ? end : null)
  };
}

/** Any place of the copper: inside a pour, or on the center line of a trace, or a via, or a pad on its solder side. */
function copperGoal(g: RouteGrid, copper: NetCopper): RouteGoal {
  const linesOn = (layer: CopperLayerId): Array<readonly [PointUm, PointUm]> => [
    ...copper.traces
      .filter((t) => t.layer === layer)
      .map((t) => [{ xUm: t.x1Um, yUm: t.y1Um }, { xUm: t.x2Um, yUm: t.y2Um }] as const),
    ...[...copper.vias, ...copper.pads.filter((p) => p.solderLayers.includes(layer))].map((p) => [p, p] as const)
  ];
  const lines = { 'F.Cu': linesOn('F.Cu'), 'B.Cu': linesOn('B.Cu') };
  // No place is farther from the next grid point than half a diagonal
  const reachUm = g.stepUm * 0.71;
  return {
    remaining: () => 0,
    endAt: (p) => {
      if (copper.islands.some((isl) => isl.layer === p.layer && pointInsideIsland(p.xUm, p.yUm, isl))) return p;
      let best: PointUm | null = null;
      let bestDist = reachUm;
      for (const [a, b] of lines[p.layer]) {
        const near = nearestPointOnSegmentUm(p.xUm, p.yUm, a, b);
        const dist = distPointsUm(p.xUm, p.yUm, near.xUm, near.yUm);
        if (dist > bestDist) continue;
        bestDist = dist;
        best = near;
      }
      return best;
    }
  };
}

interface GridSearch {
  readonly startCell: number;
  /** Layers on which the route may begin; every one after the first costs a little. */
  readonly startLayers: ReadonlyArray<CopperLayerId>;
  readonly goal: RouteGoal;
  /** Null: the route stays on one layer. */
  readonly viaCost: number | null;
  readonly maxExpansions: number;
}

/** Grid points of the cheapest way from the start cell to the goal, and the exact place where it ends. */
function searchGrid(g: RouteGrid, s: GridSearch): { path: PathPoint[]; end: PointUm | null; expanded: number } {
  const { cols, rows, flags } = g;
  const planeSize = cols * rows;
  const gScore = new Int32Array(planeSize * 2).fill(0x3fffffff);
  const cameFrom = new Int32Array(planeSize * 2).fill(-1);
  const cameDir = new Int8Array(planeSize * 2).fill(-1);
  const closed = new Uint8Array(planeSize * 2);
  const open = new MinHeap();

  const visit = (layer: number, gx: number, gy: number, cost: number, from: number, dir: number): void => {
    const state = layer * planeSize + gy * cols + gx;
    if (closed[state] || cost >= gScore[state]) return;
    gScore[state] = cost;
    cameFrom[state] = from;
    cameDir[state] = dir;
    open.push({ idx: state, f: cost + s.goal.remaining(gx, gy) });
  };
  const pointOf = (state: number): PathPoint => {
    const cell = state % planeSize;
    return {
      layer: LAYERS[state >= planeSize ? 1 : 0],
      xUm: g.originXUm + (cell % cols) * g.stepUm,
      yUm: g.originYUm + Math.floor(cell / cols) * g.stepUm
    };
  };
  s.startLayers.forEach((layer, i) => {
    visit(LAYERS.indexOf(layer), s.startCell % cols, Math.floor(s.startCell / cols), i * 600, -1, -1);
  });

  let expanded = 0;
  while (open.size > 0 && expanded < s.maxExpansions) {
    const cur = open.pop()!.idx;
    if (closed[cur]) continue;
    closed[cur] = 1;
    expanded++;

    const end = s.goal.endAt(pointOf(cur));
    if (end) {
      const path: PathPoint[] = [];
      for (let state = cur; state >= 0; state = cameFrom[state]) path.push(pointOf(state));
      return { path: path.reverse(), end, expanded };
    }

    const layer = cur >= planeSize ? 1 : 0;
    const cell = cur - layer * planeSize;
    const gx = cell % cols;
    const gy = Math.floor(cell / cols);
    const bit = layerBit(LAYERS[layer]);
    for (let d = 0; d < DIRS.length; d++) {
      const [dx, dy, moveCost] = DIRS[d];
      const nx = gx + dx;
      const ny = gy + dy;
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows || flags[ny * cols + nx] & bit) continue;
      // Prevent diagonal corner-cutting across blocked adjacent cells
      if (dx !== 0 && dy !== 0 && (flags[gy * cols + nx] | flags[ny * cols + gx]) & bit) continue;
      const bendPenalty = cameDir[cur] >= 0 && cameDir[cur] !== d ? 320 : 0;
      visit(layer, nx, ny, gScore[cur] + moveCost + bendPenalty, cur, d);
    }

    // Optional via layer switch
    if (s.viaCost !== null && !(flags[cell] & (NO_VIA | layerBit(LAYERS[1 - layer])))) {
      visit(1 - layer, gx, gy, gScore[cur] + s.viaCost, cur, -1);
    }
  }
  return { path: [], end: null, expanded };
}

/** Collapses the points between two corners. */
function keepCorners(pts: ReadonlyArray<PathPoint>): PathPoint[] {
  const out = pts.slice(0, 1);
  for (let i = 1; i < pts.length; i++) {
    const a = out[out.length - 1];
    const b = pts[i];
    const c = pts[i + 1];
    if (!c || (b.xUm - a.xUm) * (c.yUm - b.yUm) !== (b.yUm - a.yUm) * (c.xUm - b.xUm)) out.push(b);
  }
  return out;
}

/** One polyline for every stretch on one layer, and a via at every change of the layer. */
function pathToCopper(
  doc: ShieldDocument,
  netId: string,
  widthUm: IntUm,
  path: ReadonlyArray<PathPoint>
): Pick<AStarRouteResult, 'traces' | 'vias'> {
  const traces: ShieldTraceSegment[] = [];
  const vias: ShieldVia[] = [];
  let run: PathPoint[] = [];
  const endRun = (): void => {
    traces.push(...polylineToTraceSegments(keepCorners(run), netId, run[0].layer, widthUm, `astar_${vias.length}`));
  };
  for (const p of path) {
    if (run.length > 0 && run[0].layer !== p.layer) {
      endRun();
      vias.push(createRuleVia(doc, netId, p.xUm, p.yUm));
      run = [];
    }
    run.push(p);
  }
  endRun();
  return { traces, vias };
}

/** Puts the exact ends in the place of the first and the last grid point, unless a via sits on the last one. */
function anchorEnds(req: AStarRouteRequest, path: ReadonlyArray<PathPoint>, end: PointUm): PathPoint[] {
  const last = path[path.length - 1];
  const viaAtEnd = path.length > 1 && path[path.length - 2].layer !== last.layer;
  return [
    { ...path[0], xUm: req.fromXUm, yUm: req.fromYUm },
    ...path.slice(1, viaAtEnd ? undefined : -1),
    { ...last, xUm: end.xUm, yUm: end.yUm }
  ];
}

function runGridPass(
  doc: ShieldDocument,
  board: BoardProfile,
  req: AStarRouteRequest,
  stepUm: IntUm
): AStarRouteResult {
  const { fromLayers = LAYERS, toLayers = LAYERS, preferredLayer = 'F.Cu', allowVias = true } = req;
  const widthUm = req.traceWidthUm ?? getDefaultTraceWidthForNet(doc, req.netId);
  const grid = buildRouteGrid(doc, board, req.netId, widthUm, stepUm);

  // The centers of both ends are always free for copper, but no place for a via
  const cellOf = (xUm: IntUm, yUm: IntUm): number => toGridY(grid, yUm) * grid.cols + toGridX(grid, xUm);
  const startCell = cellOf(req.fromXUm, req.fromYUm);
  grid.flags[startCell] = NO_VIA;
  if (!req.target) grid.flags[cellOf(req.toXUm, req.toYUm)] = NO_VIA;

  const { path, end, expanded } = searchGrid(grid, {
    startCell,
    startLayers: [preferredLayer, otherLayer(preferredLayer)].filter(
      (l) => fromLayers.includes(l) && (allowVias || l === preferredLayer)
    ),
    goal: req.target
      ? copperGoal(grid, req.target)
      : pointGoal(grid, { xUm: req.toXUm, yUm: req.toYUm }, toLayers),
    viaCost: allowVias ? (isUnplatedBoard(doc.rules) ? WIRE_VIA_COST : VIA_COST) : null,
    maxExpansions: req.maxExpansions ?? 24000
  });
  if (!end) {
    const reason = 'No clear route found within clearance rules';
    return { ok: false, clear: false, tight: [], traces: [], vias: [], expandedNodes: expanded, reason };
  }
  const { traces, vias } = pathToCopper(doc, req.netId, widthUm, anchorEnds(req, path, end));
  // A step between two free grid points can still cut the corner of a pad
  const { ok: clear, violations: tight } = evaluateLiveRouteClearance(doc, board, traces, req.netId);
  return { ok: traces.length > 0, clear, tight, traces, vias, expandedNodes: expanded };
}

/**
 * Single-Net A* Assist Router: tries a fast 0.635 mm grid first and falls back to 0.3175 mm
 * (318 µm) if congested or too tight, returning clean 45°-smoothed segments + optional vias.
 */
export function routeSingleNetAStar(
  doc: ShieldDocument,
  board: BoardProfile,
  req: AStarRouteRequest
): AStarRouteResult {
  const firstStep = req.gridUm ?? 635;
  const first = runGridPass(doc, board, req, firstStep);
  if ((first.ok && first.clear) || req.gridUm !== undefined) return first;
  const fine = runGridPass(doc, board, req, 318);
  return fine.clear || !first.ok ? fine : first;
}

/**
 * Route that closes an airwire of the ratsnest. It leaves and reaches copper only on layers where it gets a joint. For a
 * pad whose copper arrives on the covered side it leads from the solder side of the pad to that copper.
 */
export function routeAirwire(
  doc: ShieldDocument,
  board: BoardProfile,
  airwire: RatsnestAirwire,
  pourIslands: ReadonlyArray<PourIslandConnectivityRef>,
  preferredLayer?: CopperLayerId
): AStarRouteResult {
  const { netId, fromXUm, fromYUm, toXUm, toYUm, fromLayers, toLayers, coveredPadKey } = airwire;
  const req: AStarRouteRequest = { netId, fromXUm, fromYUm, toXUm, toYUm, fromLayers, toLayers, preferredLayer };
  if (!coveredPadKey) return routeSingleNetAStar(doc, board, req);

  const net = collectNetCopper(doc, pourIslands, netId);
  const graph = buildNetGraph(net);
  const cluster = graph.coveredRings[net.pads.findIndex((p) => p.key === coveredPadKey)];
  const target: NetCopper = {
    pads: net.pads.filter((_, i) => graph.leads[i] === cluster),
    traces: net.traces.filter((_, i) => graph.traces[i] === cluster),
    vias: net.vias.filter((_, i) => graph.vias[i] === cluster),
    islands: net.islands.filter((_, i) => graph.islands[i] === cluster)
  };
  return routeSingleNetAStar(doc, board, { ...req, target });
}
