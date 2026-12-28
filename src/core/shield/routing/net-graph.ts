// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Which Copper of One Net Is Connected: Pads, Traces, Vias & Pour Islands in a Union-Find (100% DOM-Free)
import type { CopperLayerId, IntUm, PointUm, ShieldTraceSegment, ShieldVia } from '../../../types';
import { reachesShape, toPourCopper, type PourCopper } from '../pour-contact';
import { makeCirclePath64, makePadShapePath64, makeStrokePaths64, toPath64 } from '../pour-paths';
import {
  distPointToPadCopperUm,
  distPointsUm,
  distSegmentToPadCopperUm,
  pointInPolygonUm,
  pointToSegmentDistUm,
  segmentToSegmentDistUm,
  type ResolvedPad
} from './geom';

export interface PourIslandConnectivityRef {
  readonly id: string;
  readonly netId: string;
  readonly layer: CopperLayerId;
  readonly outer: ReadonlyArray<PointUm>;
  readonly holes: ReadonlyArray<ReadonlyArray<PointUm>>;
  /** A pad, via or trace is connected from this width on (`contactWidthUm`, #203). */
  readonly contactUm: IntUm;
}

/** Copper of one net. */
export interface NetCopper {
  readonly pads: ReadonlyArray<ResolvedPad>;
  readonly traces: ReadonlyArray<ShieldTraceSegment>;
  readonly vias: ReadonlyArray<ShieldVia>;
  readonly islands: ReadonlyArray<PourIslandConnectivityRef>;
}

/** Cluster number of every element of a `NetCopper` (same index); equal numbers are connected. */
export interface NetGraph {
  /** The lead of each pad, with the copper on the side(s) where it is soldered. */
  readonly leads: ReadonlyArray<number>;
  /**
   * The copper of a pad on the side its part covers (boards without plated holes): connected with what arrives there, but
   * not with the lead. Null without such a side, or when nothing arrives there.
   */
  readonly coveredRings: ReadonlyArray<number | null>;
  readonly traces: ReadonlyArray<number>;
  readonly vias: ReadonlyArray<number>;
  readonly islands: ReadonlyArray<number>;
}

export class DisjointSet {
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

export function pointInsideIsland(xUm: number, yUm: number, island: PourIslandConnectivityRef): boolean {
  if (!pointInPolygonUm(xUm, yUm, island.outer)) return false;
  for (const h of island.holes) {
    if (pointInPolygonUm(xUm, yUm, h)) return false;
  }
  return true;
}

/** Every pad of a net asks the same islands, and they never change. */
const copperOfIsland = new WeakMap<PourIslandConnectivityRef, PourCopper>();

function islandCopper(island: PourIslandConnectivityRef): PourCopper {
  const known = copperOfIsland.get(island);
  if (known) return known;
  const copper = toPourCopper([island.outer, ...island.holes].map(toPath64), island.contactUm);
  copperOfIsland.set(island, copper);
  return copper;
}

/** Whether the copper of a pour island gets to a pad of its net. */
export function islandReachesPad(island: PourIslandConnectivityRef, pad: ResolvedPad): boolean {
  return pad.layers.includes(island.layer) && reachesShape(islandCopper(island), [makePadShapePath64(pad)]);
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

/** Layers of a pad on which copper of its own net arrives (traces and pour islands). */
export function layersReachingPad(pad: ResolvedPad, net: Pick<NetCopper, 'traces' | 'islands'>): CopperLayerId[] {
  return pad.layers.filter(
    (layer) =>
      net.traces.some((t) => t.layer === layer && traceTouchesPad(t, pad)) ||
      net.islands.some((isl) => isl.layer === layer && islandReachesPad(isl, pad))
  );
}

/** Joins everything of one net that touches. A via counts as connected on both sides (plated, or with a wire in it). */
export function buildNetGraph(net: NetCopper): NetGraph {
  const { pads, traces, vias, islands } = net;
  const traceOffset = pads.length;
  const viaOffset = traceOffset + traces.length;
  const islandOffset = viaOffset + vias.length;
  const ringOffset = islandOffset + islands.length;
  const dsu = new DisjointSet(ringOffset + pads.length);
  const ringUsed = new Set<number>();

  /** Copper that arrives at a pad on `layer` gets the lead, or only the ring around it on the side the part covers. */
  const joinPad = (node: number, padIdx: number, layer: CopperLayerId): void => {
    if (pads[padIdx].solderLayers.includes(layer)) {
      dsu.union(node, padIdx);
    } else {
      ringUsed.add(padIdx);
      dsu.union(node, ringOffset + padIdx);
    }
  };

  // Base-header pads sharing the exact same board net (e.g., TOP_GND, PWR_GND1, PWR_GND2) are
  // already electrically joined on the mated base board underneath!
  const baseHeaderPads = pads.flatMap((p, idx) => (p.partRole === 'base-header' ? [idx] : []));
  for (const idx of baseHeaderPads.slice(1)) dsu.union(baseHeaderPads[0], idx);

  // Wire-jumper (0 Ohm bridge) pads on the same jumper are physically shorted by the top wire bridge
  const jumperFirstPad = new Map<string, number>();
  pads.forEach((p, idx) => {
    if (p.partRole !== 'jumper') return;
    const prev = jumperFirstPad.get(p.partId);
    if (prev === undefined) jumperFirstPad.set(p.partId, idx);
    else dsu.union(prev, idx);
  });

  traces.forEach((t, ti) => {
    for (let tj = ti + 1; tj < traces.length; tj++) {
      if (traceTouchesTrace(t, traces[tj])) dsu.union(traceOffset + ti, traceOffset + tj);
    }
  });
  traces.forEach((t, ti) => {
    pads.forEach((p, pi) => {
      if (traceTouchesPad(t, p)) joinPad(traceOffset + ti, pi, t.layer);
    });
  });

  vias.forEach((v, vi) => {
    pads.forEach((p, pi) => {
      if (viaTouchesPad(v, p)) for (const layer of p.layers) joinPad(viaOffset + vi, pi, layer);
    });
    traces.forEach((t, ti) => {
      if (traceTouchesVia(t, v)) dsu.union(viaOffset + vi, traceOffset + ti);
    });
    for (let vj = vi + 1; vj < vias.length; vj++) {
      const vb = vias[vj];
      if (distPointsUm(v.xUm, v.yUm, vb.xUm, vb.yUm) <= (v.diameterUm + vb.diameterUm) / 2 + 40) {
        dsu.union(viaOffset + vi, viaOffset + vj);
      }
    }
  });

  islands.forEach((isl, ii) => {
    pads.forEach((p, pi) => {
      if (islandReachesPad(isl, p)) joinPad(islandOffset + ii, pi, isl.layer);
    });
    vias.forEach((v, vi) => {
      if (reachesShape(islandCopper(isl), [makeCirclePath64(v.xUm, v.yUm, v.diameterUm / 2)])) dsu.union(islandOffset + ii, viaOffset + vi);
    });
    traces.forEach((t, ti) => {
      if (t.layer === isl.layer && reachesShape(islandCopper(isl), makeStrokePaths64(t))) dsu.union(islandOffset + ii, traceOffset + ti);
    });
  });

  return {
    leads: pads.map((_, i) => dsu.find(i)),
    coveredRings: pads.map((_, i) => (ringUsed.has(i) ? dsu.find(ringOffset + i) : null)),
    traces: traces.map((_, i) => dsu.find(traceOffset + i)),
    vias: vias.map((_, i) => dsu.find(viaOffset + i)),
    islands: islands.map((_, i) => dsu.find(islandOffset + i))
  };
}
