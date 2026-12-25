// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Checks for Boards Without Plated Holes: Joints Nobody Can Reach, Vias That Need a Wire & Leads to Solder on Both Sides (100% DOM-Free)
import type { BoardProfile, CopperLayerId, ShieldDocument, ShieldTraceSegment } from '../../../types';
import { isUnplatedBoard } from '../solder-access';
import { collectNetCopper, type ConnectivityReport, type CoveredJoint } from '../routing/connectivity';
import { resolveAllPads, type ResolvedPad } from '../routing/geom';
import { buildNetGraph, layersReachingPad, type NetCopper, type PourIslandConnectivityRef } from '../routing/net-graph';
import { evaluateLiveRouteClearance } from '../routing/router45';
import type { ShieldCoachQuickFix, ShieldDiagnosticIssue } from './types';

const otherLayer = (layer: CopperLayerId): CopperLayerId => (layer === 'F.Cu' ? 'B.Cu' : 'F.Cu');
const sideOf = (layer: CopperLayerId): string => (layer === 'F.Cu' ? 'top' : 'bottom');
const padLabel = (p: ResolvedPad): string => `${p.refDes}.${p.padName}`;

function joinLabels(labels: ReadonlyArray<string>, max = 8): string {
  return labels.length > max ? `${labels.slice(0, max).join(', ')} and ${labels.length - max} more` : labels.join(', ');
}

/** How many parts of a net are not connected, and how many of its pads get their copper on the covered side only. */
function countOpenLinks(net: NetCopper): { clusters: number; covered: number } {
  const graph = buildNetGraph(net);
  return {
    clusters: new Set(graph.leads).size,
    covered: graph.coveredRings.filter((ring, i) => ring !== null && ring !== graph.leads[i]).length
  };
}

/** The same traces on the other side of the board, when that helps and there is room for them. */
function findLayerSwap(
  doc: ShieldDocument,
  board: BoardProfile,
  joint: CoveredJoint,
  pourIslands: ReadonlyArray<PourIslandConnectivityRef>
): ShieldTraceSegment[] {
  const ids = new Set(joint.traceIds);
  const swapped = doc.traces.filter((t) => ids.has(t.id)).map((t) => ({ ...t, layer: otherLayer(t.layer) }));
  if (swapped.length === 0) return [];
  const net = collectNetCopper(doc, pourIslands, joint.netId);
  const before = countOpenLinks(net);
  const after = countOpenLinks({ ...net, traces: [...net.traces.filter((t) => !ids.has(t.id)), ...swapped] });
  const helps = after.clusters < before.clusters || (after.clusters === before.clusters && after.covered < before.covered);
  return helps && evaluateLiveRouteClearance(doc, board, swapped, joint.netId).ok ? swapped : [];
}

function describeCoveredJoint(
  doc: ShieldDocument,
  board: BoardProfile,
  joint: CoveredJoint,
  pourIslands: ReadonlyArray<PourIslandConnectivityRef>
): ShieldDiagnosticIssue {
  const [pad] = joint.pads;
  const solderLayer = otherLayer(joint.layer);
  const names = joinLabels(joint.pads.map(padLabel));
  const parts = [...new Set(joint.pads.map((p) => p.refDes))];

  let repair = `Route it on ${solderLayer}.`;
  let fix: ShieldCoachQuickFix | undefined;
  const swapped = findLayerSwap(doc, board, joint, pourIslands);
  if (swapped.length > 0) {
    const oneLayer = swapped.every((t) => t.layer === swapped[0].layer);
    repair = 'On the other side of the board the same trace reaches the solder joint.';
    fix = {
      kind: 'swap-trace-layers',
      traceIds: joint.traceIds,
      label: oneLayer ? `Move trace to ${swapped[0].layer}` : 'Swap trace layers'
    };
  } else if (joint.airwireIds.length > 0) {
    repair = `Lead it to ${solderLayer} with a via (a wire, soldered on both sides).`;
    fix = { kind: 'route-airwire', airwireId: joint.airwireIds[0], label: `Connect on ${solderLayer}` };
  }

  return {
    id: `drc_covered_${joint.netId}_${pad.key}`,
    code: 'DRC_COVERED_JOINT',
    category: 'drc',
    severity: 'error',
    title: `${names} cannot be soldered on the ${sideOf(joint.layer)} side`,
    explanation:
      `Net ${joint.netLabel} arrives on ${joint.layer}, where ${joinLabels(parts)} ${parts.length > 1 ? 'cover' : 'covers'} ` +
      `the ${joint.pads.length > 1 ? 'pads' : 'pad'}. A milled board has no copper in its holes, so only ${solderLayer} can be soldered there. ${repair}`,
    xUm: pad.xUm,
    yUm: pad.yUm,
    layer: joint.layer,
    netId: joint.netId,
    partId: pad.partId,
    ...(fix ? { fix } : {})
  };
}

/** Vias with their nets, as "5V (2), GND (3)". */
function listViasByNet(doc: ShieldDocument): string {
  const counts = new Map<string, number>();
  for (const v of doc.vias) counts.set(v.netId, (counts.get(v.netId) ?? 0) + 1);
  return joinLabels(
    Array.from(counts, ([netId, n]) => {
      const label = doc.nets.find((net) => net.id === netId)?.label ?? netId;
      return n > 1 ? `${label} (${n})` : label;
    })
  );
}

/** Leads that carry the current from one side of the board to the other, because copper arrives on both. */
function findLeadsSolderedTwice(doc: ShieldDocument, pourIslands: ReadonlyArray<PourIslandConnectivityRef>): ResolvedPad[] {
  return resolveAllPads(doc).filter((pad) => {
    if (!pad.netId || pad.kind !== 'tht' || pad.solderLayers.length < 2) return false;
    const net = {
      traces: doc.traces.filter((t) => t.netId === pad.netId),
      islands: pourIslands.filter((isl) => isl.netId === pad.netId)
    };
    return layersReachingPad(pad, net).length > 1;
  });
}

/**
 * What a board without plated holes needs on top of the usual rules: every joint on a side that the iron can reach
 * (error), a wire in every via and some leads soldered on both sides (hints). Nothing for plated boards.
 */
export function checkUnplatedJoints(
  doc: ShieldDocument,
  board: BoardProfile,
  connectivity: Pick<ConnectivityReport, 'coveredJoints'>,
  pourIslands: ReadonlyArray<PourIslandConnectivityRef>
): ShieldDiagnosticIssue[] {
  if (!isUnplatedBoard(doc.rules)) return [];
  const issues = connectivity.coveredJoints.map((joint) => describeCoveredJoint(doc, board, joint, pourIslands));

  if (doc.vias.length > 0) {
    issues.push({
      id: 'drc_wire_vias',
      code: 'DRC_VIA_NEEDS_WIRE',
      category: 'drc',
      severity: 'info',
      title: `${doc.vias.length} via(s) need a wire`,
      explanation: `A milled board has no copper in its holes. Push a wire through each via, solder it on both sides and cut it short: ${listViasByNet(doc)}.`
    });
  }
  const twice = findLeadsSolderedTwice(doc, pourIslands);
  if (twice.length > 0) {
    issues.push({
      id: 'drc_solder_twice',
      code: 'DRC_SOLDER_BOTH_SIDES',
      category: 'drc',
      severity: 'info',
      title: `Solder ${twice.length} lead(s) on both sides`,
      explanation: `Traces arrive on the top and on the bottom, and only the lead joins them: ${joinLabels(twice.map(padLabel))}.`
    });
  }
  return issues;
}
