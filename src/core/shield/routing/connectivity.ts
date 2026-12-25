// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Net Connectivity Report & Minimum Spanning Tree (MST) Ratsnest Engine
import type { CopperLayerId, IntUm, ShieldDocument } from '../../../types';
import { distPointsUm, resolveAllPads, type ResolvedPad } from './geom';
import { DisjointSet, buildNetGraph, type NetCopper, type NetGraph, type PourIslandConnectivityRef } from './net-graph';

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
  /** All layers on which copper joins this end (`fromLayer` / `toLayer` is the first of them). */
  readonly fromLayers: ReadonlyArray<CopperLayerId>;
  readonly toLayers: ReadonlyArray<CopperLayerId>;
  /**
   * The pad whose copper arrives on the side its part covers (see `CoveredJoint`). Such an airwire has no length: it
   * leads from the lead on its solder side to that copper.
   */
  readonly coveredPadKey?: string;
  readonly lengthUm: IntUm;
}

/**
 * Copper that arrives at a pad only on the side its part covers, on a board without plated holes: nobody can solder it
 * there, so the net is open. Listed only for open nets, one entry for each repair.
 */
export interface CoveredJoint {
  readonly netId: string;
  readonly netLabel: string;
  /** The covered layer. */
  readonly layer: CopperLayerId;
  /** One pad, or every pad on the way of a trace that has no joint at any end. */
  readonly pads: ReadonlyArray<ResolvedPad>;
  /** The airwires that stand for it. */
  readonly airwireIds: ReadonlyArray<string>;
  /** The traces that arrive there, with everything they are connected with. */
  readonly traceIds: ReadonlyArray<string>;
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
  readonly coveredJoints: ReadonlyArray<CoveredJoint>;
}

interface AnchorPoint {
  readonly xUm: IntUm;
  readonly yUm: IntUm;
  readonly layers: ReadonlyArray<CopperLayerId>;
}

const BOTH_LAYERS: ReadonlyArray<CopperLayerId> = ['F.Cu', 'B.Cu'];

function groupByNet<T extends { readonly netId: string }>(items: ReadonlyArray<T>): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const it of items) {
    const list = out.get(it.netId);
    if (list) list.push(it);
    else out.set(it.netId, [it]);
  }
  return out;
}

/** Copper of one net (pads that take part in the connectivity, traces, vias, pour islands). */
export function collectNetCopper(
  doc: ShieldDocument,
  pourIslands: ReadonlyArray<PourIslandConnectivityRef>,
  netId: string
): NetCopper {
  return {
    pads: resolveAllPads(doc).filter((p) => p.netId === netId && p.kind !== 'npth'),
    traces: doc.traces.filter((t) => t.netId === netId),
    vias: doc.vias.filter((v) => v.netId === netId),
    islands: pourIslands.filter((i) => i.netId === netId)
  };
}

function toAirwire(
  net: { readonly id: string; readonly label: string },
  seq: number,
  a: AnchorPoint,
  b: AnchorPoint,
  lengthUm: number,
  coveredPadKey?: string
): RatsnestAirwire {
  return {
    id: `air_${net.id}_${seq}`,
    netId: net.id,
    netLabel: net.label,
    fromXUm: a.xUm,
    fromYUm: a.yUm,
    toXUm: b.xUm,
    toYUm: b.yUm,
    fromLayer: a.layers[0] ?? 'F.Cu',
    toLayer: b.layers[0] ?? 'F.Cu',
    fromLayers: a.layers,
    toLayers: b.layers,
    ...(coveredPadKey ? { coveredPadKey } : {}),
    lengthUm: Math.round(lengthUm)
  };
}

/** Prim's MST across disconnected clusters using closest anchor pair between clusters. */
function connectClusters(clusterList: ReadonlyArray<ReadonlyArray<AnchorPoint>>): Array<{ a: AnchorPoint; b: AnchorPoint; dist: number }> {
  const edges: Array<{ a: AnchorPoint; b: AnchorPoint; dist: number }> = [];
  const visited = new Set<number>([0]);
  while (visited.size < clusterList.length) {
    let best: { a: AnchorPoint; b: AnchorPoint; dist: number } | null = null;
    let bestNext = -1;
    for (const u of visited) {
      for (let v = 0; v < clusterList.length; v++) {
        if (visited.has(v)) continue;
        for (const a of clusterList[u]) {
          for (const b of clusterList[v]) {
            const dist = distPointsUm(a.xUm, a.yUm, b.xUm, b.yUm);
            if (dist < (best?.dist ?? Infinity)) {
              best = { a, b, dist };
              bestNext = v;
            }
          }
        }
      }
    }
    if (!best) break;
    visited.add(bestNext);
    edges.push(best);
  }
  return edges;
}

/** Pads, trace ends and vias of each cluster, so that the ratsnest takes the shortest jump. */
function collectAnchors(net: NetCopper, graph: NetGraph, groupOf: (cluster: number) => number | undefined): AnchorPoint[][] {
  const groups = new Map<number, AnchorPoint[]>();
  net.pads.forEach((p, i) => {
    const key = groupOf(graph.leads[i])!;
    const anchor: AnchorPoint = { xUm: p.xUm, yUm: p.yUm, layers: p.solderLayers };
    const list = groups.get(key);
    if (list) list.push(anchor);
    else groups.set(key, [anchor]);
  });
  // Trace ends & vias only where a pad is connected: copper without any joint is no target
  const add = (cluster: number, ...anchors: AnchorPoint[]): void => {
    const key = groupOf(cluster);
    if (key !== undefined) groups.get(key)!.push(...anchors);
  };
  net.traces.forEach((t, i) => {
    add(graph.traces[i], { xUm: t.x1Um, yUm: t.y1Um, layers: [t.layer] }, { xUm: t.x2Um, yUm: t.y2Um, layers: [t.layer] });
  });
  net.vias.forEach((v, i) => add(graph.vias[i], { xUm: v.xUm, yUm: v.yUm, layers: BOTH_LAYERS }));
  return Array.from(groups.values());
}

function coveredLayer(pad: ResolvedPad): CopperLayerId {
  return pad.layers.find((l) => !pad.solderLayers.includes(l)) ?? 'F.Cu';
}

/** Covered pads by the cluster of the copper that arrives there, without the clusters that have a joint elsewhere. */
function findJointlessCopper(net: NetCopper, graph: NetGraph, hasLead: (cluster: number) => boolean): Map<number, ResolvedPad[]> {
  const padsByCluster = new Map<number, ResolvedPad[]>();
  net.pads.forEach((p, i) => {
    const ring = graph.coveredRings[i];
    if (ring === null || hasLead(ring)) return;
    const list = padsByCluster.get(ring);
    if (list) list.push(p);
    else padsByCluster.set(ring, [p]);
  });
  return padsByCluster;
}

/** Airwires & covered joints of one net; no airwire when it is closed. */
function analyzeNet(
  net: { readonly id: string; readonly label: string },
  copper: NetCopper
): { clusterCount: number; airwires: RatsnestAirwire[]; coveredJoints: CoveredJoint[] } {
  const graph = buildNetGraph(copper);
  // Clusters with at least one lead, in the order of their first pad
  const index = new Map([...new Set(graph.leads)].map((cluster, i) => [cluster, i]));
  const airwires: RatsnestAirwire[] = [];
  const coveredJoints: CoveredJoint[] = [];
  if (index.size < 2) return { clusterCount: index.size, airwires, coveredJoints };

  // First the pads whose copper already arrives, but on the covered side: the missing link is right at the pad
  const linked = new DisjointSet(index.size);
  const groupOf = (cluster: number): number | undefined => {
    const i = index.get(cluster);
    return i === undefined ? undefined : linked.find(i);
  };
  const addJoint = (cluster: number, pads: ReadonlyArray<ResolvedPad>, links: ReadonlyArray<RatsnestAirwire>): void => {
    coveredJoints.push({
      netId: net.id,
      netLabel: net.label,
      layer: coveredLayer(pads[0]),
      pads,
      airwireIds: links.map((a) => a.id),
      traceIds: copper.traces.filter((_, i) => graph.traces[i] === cluster).map((t) => t.id)
    });
  };
  copper.pads.forEach((pad, i) => {
    const ring = graph.coveredRings[i];
    const ringGroup = ring === null ? undefined : groupOf(ring);
    const leadGroup = groupOf(graph.leads[i])!;
    if (ring === null || ringGroup === undefined || ringGroup === leadGroup) return;
    linked.union(leadGroup, ringGroup);
    const at = { xUm: pad.xUm, yUm: pad.yUm };
    const lead: AnchorPoint = { ...at, layers: pad.solderLayers };
    const airwire = toAirwire(net, airwires.length, lead, { ...at, layers: [coveredLayer(pad)] }, 0, pad.key);
    airwires.push(airwire);
    addJoint(ring, [pad], [airwire]);
  });

  for (const e of connectClusters(collectAnchors(copper, graph, groupOf))) {
    airwires.push(toAirwire(net, airwires.length, e.a, e.b, e.dist));
  }
  for (const [cluster, pads] of findJointlessCopper(copper, graph, (c) => index.has(c))) {
    const isPad = (xUm: IntUm, yUm: IntUm): boolean => pads.some((p) => p.xUm === xUm && p.yUm === yUm);
    addJoint(cluster, pads, airwires.filter((a) => isPad(a.fromXUm, a.fromYUm) && isPad(a.toXUm, a.toYUm)));
  }
  return { clusterCount: index.size, airwires, coveredJoints };
}

/**
 * Computes exact per-net electrical connectivity across pads, traces, vias and active copper pour islands,
 * then builds a Prim Minimum Spanning Tree (MST) Ratsnest across disconnected clusters.
 */
export function computeShieldConnectivity(
  doc: ShieldDocument,
  pourIslands: ReadonlyArray<PourIslandConnectivityRef> = []
): ConnectivityReport {
  const netLabels = new Map(doc.nets.map((n) => [n.id, n.label]));
  const padsByNet = groupByNet(resolveAllPads(doc).filter((p) => p.netId && p.kind !== 'npth'));
  const tracesByNet = groupByNet(doc.traces);
  const viasByNet = groupByNet(doc.vias);
  const islandsByNet = groupByNet(pourIslands);

  const airwires: RatsnestAirwire[] = [];
  const coveredJoints: CoveredJoint[] = [];
  const netStats: NetConnectivityStat[] = [];

  for (const netId of Array.from(padsByNet.keys()).sort()) {
    const pads = padsByNet.get(netId) ?? [];
    // Ignore nets that only appear on base-board headers with no user/shield parts connected
    const hasNonHeaderPad = pads.some((p) => p.partRole !== 'base-header');
    if (pads.length < 2 || !hasNonHeaderPad) continue;

    const netLabel = netLabels.get(netId) || netId;
    const res = analyzeNet(
      { id: netId, label: netLabel },
      {
        pads,
        traces: tracesByNet.get(netId) ?? [],
        vias: viasByNet.get(netId) ?? [],
        islands: islandsByNet.get(netId) ?? []
      }
    );
    airwires.push(...res.airwires);
    coveredJoints.push(...res.coveredJoints);
    netStats.push({ netId, netLabel, padCount: pads.length, clusterCount: res.clusterCount, unroutedCount: res.clusterCount - 1 });
  }

  const unroutedNetCount = netStats.filter((s) => s.unroutedCount > 0).length;
  return {
    airwires,
    totalAirwires: airwires.length,
    routedNetCount: netStats.length - unroutedNetCount,
    unroutedNetCount,
    totalRoutableNets: netStats.length,
    netStats,
    coveredJoints
  };
}
