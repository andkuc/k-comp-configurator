// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Electrical Rules Check (ERC) Engine for 2-Layer Plug-In Shields
import type { ShieldDocument } from '../../../types';
import { findGndBoardPour } from '../copper-pour';
import { getFootprintDef } from '../footprints';
import { isMechanicalRole, listPartsFromHardware } from '../part-roles';
import type { ConnectivityReport } from '../routing/connectivity';
import { resolveAllPads } from '../routing/geom';
import type { ShieldDiagnosticIssue } from './types';

/**
 * Runs pure electrical checks on the single-graph ShieldDocument:
 * floating pads, unrouted nets, shorted 2-pin parts, and orphan trace/via nets.
 * They are about the board itself. Whether a circuit works nobody checks (#276): not the polarity of a part,
 * not its voltage rating, not the resistor of an LED.
 */
export function runShieldErc(
  doc: ShieldDocument,
  connectivity: ConnectivityReport
): ShieldDiagnosticIssue[] {
  const issues: ShieldDiagnosticIssue[] = [];
  const pads = resolveAllPads(doc);
  const netMap = new Map(doc.nets.map((n) => [n.id, n]));
  const hasGndPour = findGndBoardPour(doc) !== null;

  // 1. Unrouted nets (grouped cleanly per net from MST Ratsnest)
  const firstAirwireByNet = new Map<string, (typeof connectivity.airwires)[number]>();
  const airwireCountByNet = new Map<string, number>();
  for (const aw of connectivity.airwires) {
    if (!firstAirwireByNet.has(aw.netId)) firstAirwireByNet.set(aw.netId, aw);
    airwireCountByNet.set(aw.netId, (airwireCountByNet.get(aw.netId) ?? 0) + 1);
  }
  for (const [netId, aw] of firstAirwireByNet.entries()) {
    const cnt = airwireCountByNet.get(netId) ?? 1;
    issues.push({
      id: `erc_unrouted_${netId}`,
      code: 'ERC_UNROUTED_NET',
      category: 'connectivity',
      severity: 'error',
      title: `Unrouted net ${aw.netLabel} (${cnt} open airwire${cnt > 1 ? 's' : ''})`,
      explanation:
        netId === 'NET_GND' && !hasGndPour
          ? `GND has ${cnt} unconnected pad cluster(s). Enabling a Bottom GND Copper Pour with Thermal Reliefs connects GND automatically.`
          : `Net ${aw.netLabel} still has ${cnt} unconnected copper jump(s). Route with 45° snap or use single-net A* assist.`,
      xUm: Math.round((aw.fromXUm + aw.toXUm) / 2),
      yUm: Math.round((aw.fromYUm + aw.toYUm) / 2),
      layer: aw.fromLayer,
      netId,
      ...(netId === 'NET_GND' && !hasGndPour
        ? {
            fix: {
              kind: 'enable-gnd-pour',
              layer: 'B.Cu',
              label: 'Enable B.Cu GND Pour'
            }
          }
        : {})
    });
  }

  // 2. Floating / unassigned pads on discrete & module-bridge parts
  for (const p of pads) {
    if (isMechanicalRole(p.partRole)) continue;
    if (p.kind === 'npth' || p.electricalRole === 'mech' || p.electricalRole === 'nc') continue;
    if (!p.netId) {
      issues.push({
        id: `erc_float_${p.key}`,
        code: 'ERC_FLOATING_PAD',
        category: 'erc',
        severity: 'warning',
        title: `Unconnected pad ${p.refDes}.${p.padName}`,
        explanation: `Pad ${p.padName} of ${p.refDes} is not assigned to any electrical net yet.`,
        xUm: p.xUm,
        yUm: p.yUm,
        partId: p.partId
      });
    }
  }

  // 3. Parts with both pads on the same net
  for (const part of listPartsFromHardware(doc)) {
    const [netId, otherId, ...more] = Object.values(part.padNets).filter(Boolean);
    if (getFootprintDef(part.footprintId)?.pads.length !== 2 || more.length > 0 || !netId || netId !== otherId) continue;
    issues.push({
      id: `erc_short_part_${part.id}`,
      code: 'ERC_SHORTED_PART',
      category: 'erc',
      severity: 'warning',
      title: `${part.refDes} has both pins on ${netId}`,
      explanation: `Both terminals of ${part.refDes} (${part.valueLabel}) connect to the same net, bypassing the component completely.`,
      xUm: part.xUm,
      yUm: part.yUm,
      partId: part.id,
      netId
    });
  }

  // 4. Orphan trace or via net IDs
  for (const tr of doc.traces) {
    if (!netMap.has(tr.netId)) {
      issues.push({
        id: `erc_orphan_tr_${tr.id}`,
        code: 'ERC_ORPHAN_NET',
        category: 'erc',
        severity: 'warning',
        title: `Trace references unknown net "${tr.netId}"`,
        explanation: `Trace ${tr.id} belongs to net "${tr.netId}" which is no longer declared in the shield netlist.`,
        xUm: Math.round((tr.x1Um + tr.x2Um) / 2),
        yUm: Math.round((tr.y1Um + tr.y2Um) / 2),
        layer: tr.layer,
        traceId: tr.id
      });
    }
  }

  return issues;
}
