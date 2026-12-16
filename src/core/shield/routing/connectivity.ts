// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Net Connectivity Graph (Union-Find) & Minimum Spanning Tree (MST) Ratsnest Engine
import type { CopperLayerId, IntUm, PointUm, ShieldDocument, ShieldTraceSegment, ShieldVia } from '../../../types';
import {
  distPointToPadCopperUm,
  distPointsUm,
  distSegmentToPadCopperUm,
  pointInPolygonUm,
  pointToSegmentDistUm,
  resolveAllPads,
  segmentToSegmentDistUm,
  type ResolvedPad
} from './geom';

export interface PourIslandConnectivityRef {
  readonly id: string;
  readonly netId: string;
  readonly layer: CopperLayerId;
  readonly outer: ReadonlyArray<PointUm>;
  readonly holes: ReadonlyArray<ReadonlyArray<PointUm>>;
}

export interface RatsnestAirwire {
  readonly id: string;
  readonly netId: string;
  readonly netLabel: string;
  readonly fromXUm: IntUm;
  readonly fromYUm: IntUm;
  readonly toXUm: IntUm;
  readonly toYUm: IntUm;
  readonly fromLayer: CopperLayerId;
  readonly toLayer: CopperLayerId;
  readonly lengthUm: IntUm;
}

export interface NetConnectivityStat {
  readonly netId: string;
  readonly netLabel: string;
  readonly padCount: number;
  readonly clusterCount: number;
  readonly unroutedCount: number;
}

export interface ConnectivityReport {
  readonly airwires: ReadonlyArray<RatsnestAirwire>;
  readonly totalAirwires: number;
  readonly routedNetCount: number;
  readonly unroutedNetCount: number;
  readonly totalRoutableNets: number;
  readonly netStats: ReadonlyArray<NetConnectivityStat>;
}

interface AnchorPoint {
  readonly xUm: IntUm;
  readonly yUm: IntUm;
  readonly layer: CopperLayerId;
}

class DisjointSet {
  private readonly parent: number[];
  constructor(size: number) {
    this.parent = Array.from({ length: size }, (_, i) => i);
  }
  find(i: number): number {
    let r = i;
    while (this.parent[r] !== r) r = this.parent[r];
    let cur = i;
    while (this.parent[cur] !== r) {
      const nxt = this.parent[cur];
      this.parent[cur] = r;
      cur = nxt;
    }
    return r;
  }
  union(a: number, b: number): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent[ra] = rb;
  }
}

function pointInsideIsland(xUm: number, yUm: number, island: PourIslandConnectivityRef): boolean {
  if (!pointInPolygonUm(xUm, yUm, island.outer)) return false;
  for (const h of island.holes) {
    if (pointInPolygonUm(xUm, yUm, h)) return false;
  }
  return true;
}

function padTouchesIsland(pad: ResolvedPad, island: PourIslandConnectivityRef): boolean {
  if (!pad.layers.includes(island.layer)) return false;
  if (pointInsideIsland(pad.xUm, pad.yUm, island)) return true;
  // Also check thermal spoke radial probes (4 cardinal + 4 diagonal at pad edge + 600 µm)
  const probeR = Math.round(Math.max(pad.widthUm, pad.heightUm) / 2 + 650);
  const probes: ReadonlyArray<readonly [number, number]> = [
    [probeR, 0],
    [-probeR, 0],
    [0, probeR],
    [0, -probeR],
    [Math.round(probeR * 0.7), Math.round(probeR * 0.7)],
    [-Math.round(probeR * 0.7), Math.round(probeR * 0.7)],
    [Math.round(probeR * 0.7), -Math.round(probeR * 0.7)],
    [-Math.round(probeR * 0.7), -Math.round(probeR * 0.7)]
  ];
  for (const [dx, dy] of probes) {
    if (pointInsideIsland(pad.xUm + dx, pad.yUm + dy, island)) return true;
  }
  return false;
}

function traceTouchesTrace(a: ShieldTraceSegment, b: ShieldTraceSegment): boolean {
  if (a.layer !== b.layer) return false;
  const tol = (a.widthUm + b.widthUm) / 2 + 40;
  return segmentToSegmentDistUm(a.x1Um, a.y1Um, a.x2Um, a.y2Um, b.x1Um, b.y1Um, b.x2Um, b.y2Um) <= tol;
}

function traceTouchesVia(t: ShieldTraceSegment, v: ShieldVia): boolean {
  const tol = t.widthUm / 2 + v.diameterUm / 2 + 40;
  return pointToSegmentDistUm(v.xUm, v.yUm, t.x1Um, t.y1Um, t.x2Um, t.y2Um) <= tol;
}

function traceTouchesPad(t: ShieldTraceSegment, p: ResolvedPad): boolean {
  if (!p.layers.includes(t.layer)) return false;
  const tol = t.widthUm / 2 + 40;
  return distSegmentToPadCopperUm(t.x1Um, t.y1Um, t.x2Um, t.y2Um, p) <= tol;
}

function viaTouchesPad(v: ShieldVia, p: ResolvedPad): boolean {
  const tol = v.diameterUm / 2 + 40;
  return distPointToPadCopperUm(v.xUm, v.yUm, p) <= tol;
}

/**
 * Computes exact per-net electrical connectivity across pads, traces, vias and active copper pour islands,
 * then builds a Prim Minimum Spanning Tree (MST) Ratsnest across disconnected clusters.
 */
export function computeShieldConnectivity(
  doc: ShieldDocument,
  pourIslands: ReadonlyArray<PourIslandConnectivityRef> = []
): ConnectivityReport {
  const allPads = resolveAllPads(doc);
  const netLabels = new Map(doc.nets.map((n) => [n.id, n.label]));

  const padsByNet = new Map<string, ResolvedPad[]>();
  for (const p of allPads) {
    if (!p.netId || p.kind === 'npth') continue;
    let arr = padsByNet.get(p.netId);
    if (!arr) {
      arr = [];
      padsByNet.set(p.netId, arr);
    }
    arr.push(p);
  }

  const tracesByNet = new Map<string, ShieldTraceSegment[]>();
  for (const t of doc.traces) {
    let arr = tracesByNet.get(t.netId);
    if (!arr) {
      arr = [];
      tracesByNet.set(t.netId, arr);
    }
    arr.push(t);
  }

  const viasByNet = new Map<string, ShieldVia[]>();
  for (const v of doc.vias) {
    let arr = viasByNet.get(v.netId);
    if (!arr) {
      arr = [];
      viasByNet.set(v.netId, arr);
    }
    arr.push(v);
  }

  const islandsByNet = new Map<string, PourIslandConnectivityRef[]>();
  for (const isl of pourIslands) {
    let arr = islandsByNet.get(isl.netId);
    if (!arr) {
      arr = [];
      islandsByNet.set(isl.netId, arr);
    }
    arr.push(isl);
  }

  const airwires: RatsnestAirwire[] = [];
  const netStats: NetConnectivityStat[] = [];
  let routedNetCount = 0;
  let unroutedNetCount = 0;

  const sortedNetIds = Array.from(padsByNet.keys()).sort();

  for (const netId of sortedNetIds) {
    const pads = padsByNet.get(netId) || [];
    // Ignore nets that only appear on base-board headers with no user/shield parts connected
    const hasNonHeaderPad = pads.some((p) => p.partRole !== 'base-header');
    if (pads.length < 2 || !hasNonHeaderPad) continue;

    const traces = tracesByNet.get(netId) || [];
    const vias = viasByNet.get(netId) || [];
    const islands = islandsByNet.get(netId) || [];

    const padOffset = 0;
    const traceOffset = pads.length;
    const viaOffset = traceOffset + traces.length;
    const islandOffset = viaOffset + vias.length;
    const totalNodes = islandOffset + islands.length;
    const dsu = new DisjointSet(totalNodes);

    // Base-header pads sharing the exact same board net (e.g., TOP_GND, PWR_GND1, PWR_GND2) are
    // already electrically joined on the mated base board underneath!
    const baseHeaderPadIndices: number[] = [];
    pads.forEach((p, idx) => {
      if (p.partRole === 'base-header') baseHeaderPadIndices.push(idx);
    });
    for (let i = 1; i < baseHeaderPadIndices.length; i++) {
      dsu.union(baseHeaderPadIndices[0], baseHeaderPadIndices[i]);
    }

    // Wire-jumper (0 Ohm bridge) pads on the same jumper are physically shorted by the top wire bridge
    const jumperFirstPad = new Map<string, number>();
    pads.forEach((p, idx) => {
      if (p.partRole !== 'jumper') return;
      const prev = jumperFirstPad.get(p.partId);
      if (prev === undefined) jumperFirstPad.set(p.partId, idx);
      else dsu.union(prev, idx);
    });

    // Trace <-> Trace
    for (let i = 0; i < traces.length; i++) {
      for (let j = i + 1; j < traces.length; j++) {
        if (traceTouchesTrace(traces[i], traces[j])) {
          dsu.union(traceOffset + i, traceOffset + j);
        }
      }
    }

    // Trace <-> Pad
    for (let ti = 0; ti < traces.length; ti++) {
      for (let pi = 0; pi < pads.length; pi++) {
        if (traceTouchesPad(traces[ti], pads[pi])) {
          dsu.union(traceOffset + ti, padOffset + pi);
        }
      }
    }

    // Via <-> Pad / Trace / Via
    for (let vi = 0; vi < vias.length; vi++) {
      const v = vias[vi];
      for (let pi = 0; pi < pads.length; pi++) {
        if (viaTouchesPad(v, pads[pi])) dsu.union(viaOffset + vi, padOffset + pi);
      }
      for (let ti = 0; ti < traces.length; ti++) {
        if (traceTouchesVia(traces[ti], v)) dsu.union(viaOffset + vi, traceOffset + ti);
      }
      for (let vj = vi + 1; vj < vias.length; vj++) {
        const vb = vias[vj];
        if (distPointsUm(v.xUm, v.yUm, vb.xUm, vb.yUm) <= (v.diameterUm + vb.diameterUm) / 2 + 40) {
          dsu.union(viaOffset + vi, viaOffset + vj);
        }
      }
    }

    // Copper Pour Islands <-> Pads / Vias / Traces
    for (let ii = 0; ii < islands.length; ii++) {
      const isl = islands[ii];
      for (let pi = 0; pi < pads.length; pi++) {
        if (padTouchesIsland(pads[pi], isl)) dsu.union(islandOffset + ii, padOffset + pi);
      }
      for (let vi = 0; vi < vias.length; vi++) {
        if (pointInsideIsland(vias[vi].xUm, vias[vi].yUm, isl)) dsu.union(islandOffset + ii, viaOffset + vi);
      }
      for (let ti = 0; ti < traces.length; ti++) {
        const tr = traces[ti];
        if (
          tr.layer === isl.layer &&
          (pointInsideIsland(tr.x1Um, tr.y1Um, isl) || pointInsideIsland(tr.x2Um, tr.y2Um, isl))
        ) {
          dsu.union(islandOffset + ii, traceOffset + ti);
        }
      }
    }

    // Group pad-bearing connected components (clusters)
    const clusters = new Map<number, AnchorPoint[]>();
    for (let pi = 0; pi < pads.length; pi++) {
      const root = dsu.find(padOffset + pi);
      let list = clusters.get(root);
      if (!list) {
        list = [];
        clusters.set(root, list);
      }
      const p = pads[pi];
      list.push({ xUm: p.xUm, yUm: p.yUm, layer: p.layers[0] || 'F.Cu' });
    }
    // Also add trace endpoints & vias into their existing pad clusters for shortest ratsnest jumps
    for (let ti = 0; ti < traces.length; ti++) {
      const root = dsu.find(traceOffset + ti);
      const list = clusters.get(root);
      if (list) {
        const tr = traces[ti];
        list.push({ xUm: tr.x1Um, yUm: tr.y1Um, layer: tr.layer });
        list.push({ xUm: tr.x2Um, yUm: tr.y2Um, layer: tr.layer });
      }
    }
    for (let vi = 0; vi < vias.length; vi++) {
      const root = dsu.find(viaOffset + vi);
      const list = clusters.get(root);
      if (list) {
        list.push({ xUm: vias[vi].xUm, yUm: vias[vi].yUm, layer: 'F.Cu' });
      }
    }

    const clusterList = Array.from(clusters.values());
    const netLabel = netLabels.get(netId) || netId;
    const unroutedCount = Math.max(0, clusterList.length - 1);
    netStats.push({
      netId,
      netLabel,
      padCount: pads.length,
      clusterCount: clusterList.length,
      unroutedCount
    });

    if (unroutedCount === 0) {
      routedNetCount++;
      continue;
    }
    unroutedNetCount++;

    // Prim's MST across disconnected clusters using closest anchor pair between clusters
    const visited = new Set<number>([0]);
    let edgeSeq = 0;
    while (visited.size < clusterList.length) {
      let bestDist = Infinity;
      let bestNext = -1;
      let bestA: AnchorPoint | null = null;
      let bestB: AnchorPoint | null = null;

      for (const u of visited) {
        for (let v = 0; v < clusterList.length; v++) {
          if (visited.has(v)) continue;
          for (const pa of clusterList[u]) {
            for (const pb of clusterList[v]) {
              const d = distPointsUm(pa.xUm, pa.yUm, pb.xUm, pb.yUm);
              if (d < bestDist) {
                bestDist = d;
                bestNext = v;
                bestA = pa;
                bestB = pb;
              }
            }
          }
        }
      }
      if (bestNext < 0 || !bestA || !bestB) break;
      visited.add(bestNext);
      airwires.push({
        id: `air_${netId}_${edgeSeq++}`,
        netId,
        netLabel,
        fromXUm: bestA.xUm,
        fromYUm: bestA.yUm,
        toXUm: bestB.xUm,
        toYUm: bestB.yUm,
        fromLayer: bestA.layer,
        toLayer: bestB.layer,
        lengthUm: Math.round(bestDist)
      });
    }
  }

  return {
    airwires,
    totalAirwires: airwires.length,
    routedNetCount,
    unroutedNetCount,
    totalRoutableNets: routedNetCount + unroutedNetCount,
    netStats
  };
}
