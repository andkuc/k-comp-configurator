// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Electrical Rules Check (ERC) Engine for 2-Layer Plug-In Shields
import type { FootprintDef, PlacedShieldPart, ShieldDocument } from '../../../types';
import { isSupplyNetId } from '../../board-nets';
import { findGndBoardPour } from '../copper-pour';
import { getFootprintDef } from '../footprints';
import type { ConnectivityReport } from '../routing/connectivity';
import { resolveAllPads } from '../routing/geom';
import type { ShieldDiagnosticIssue } from './types';

function isPositivePowerNet(doc: ShieldDocument, netId: string): boolean {
  if (!netId || netId === 'NET_GND') return false;
  if (isSupplyNetId(netId)) return true;
  const n = doc.nets.find((x) => x.id === netId);
  return Boolean(n && n.kind === 'power' && (n.nominalVoltageV ?? 1) > 0);
}

/** LED, diode and electrolytic capacitor: the right way round, and an LED not without a resistor. */
function checkPolarity(doc: ShieldDocument, part: PlacedShieldPart, fp: FootprintDef, resistorNets: ReadonlySet<string>): ShieldDiagnosticIssue[] {
  if (!fp.electrical.polarized) return [];
  const issues: ShieldDiagnosticIssue[] = [];
  const anodePad = fp.pads.find((pd) => pd.electricalRole === 'anode');
  const cathodePad = fp.pads.find((pd) => pd.electricalRole === 'cathode');
  const anodeNet = anodePad ? part.padNets[anodePad.id] : '';
  const cathodeNet = cathodePad ? part.padNets[cathodePad.id] : '';

  if (anodeNet === 'NET_GND' && isPositivePowerNet(doc, cathodeNet)) {
    // Note: flyback diode across inductive load intentionally puts cathode on +V and anode on MOSFET drain (not GND)
    issues.push({
      id: `erc_pol_${part.id}`,
      code: 'ERC_REVERSED_POLARITY',
      category: 'erc',
      severity: 'error',
      title: `Reversed polarity on ${part.refDes} (${part.valueLabel})`,
      explanation: `Anode (+) of ${part.refDes} is wired to GND while Cathode (−) is wired to positive rail ${cathodeNet}.`,
      xUm: part.xUm,
      yUm: part.yUm,
      partId: part.id
    });
  }

  // LED connected straight between a positive power rail and GND without any resistor on either leg
  if (
    fp.electrical.modelKind === 'led' &&
    isPositivePowerNet(doc, anodeNet) &&
    cathodeNet === 'NET_GND' &&
    !resistorNets.has(anodeNet)
  ) {
    issues.push({
      id: `erc_led_no_r_${part.id}`,
      code: 'ERC_LED_MISSING_RESISTOR',
      category: 'erc',
      severity: 'error',
      title: `${part.refDes} has no series current-limiting resistor`,
      explanation: `LED ${part.refDes} sits directly between ${anodeNet} and GND. Add a series resistor to avoid burning out the LED.`,
      xUm: part.xUm,
      yUm: part.yUm,
      partId: part.id
    });
  }
  return issues;
}

/** One part on its own: shorted, the wrong way round, too much voltage. */
function checkPart(doc: ShieldDocument, part: PlacedShieldPart, fp: FootprintDef, resistorNets: ReadonlySet<string>): ShieldDiagnosticIssue[] {
  const issues: ShieldDiagnosticIssue[] = [];
  const assignedNets = Object.values(part.padNets).filter(Boolean);
  // 2-pin part with both pads tied to the identical net -> shorted component
  if (fp.pads.length === 2 && assignedNets.length === 2 && assignedNets[0] === assignedNets[1]) {
    issues.push({
      id: `erc_short_part_${part.id}`,
      code: 'ERC_SHORTED_PART',
      category: 'erc',
      severity: 'warning',
      title: `${part.refDes} has both pins on ${assignedNets[0]}`,
      explanation: `Both terminals of ${part.refDes} (${part.valueLabel}) connect to the same net, bypassing the component completely.`,
      xUm: part.xUm,
      yUm: part.yUm,
      partId: part.id,
      netId: assignedNets[0]
    });
  }

  issues.push(...checkPolarity(doc, part, fp, resistorNets));

  // Voltage rating check (e.g. electrolytic capacitor maxVoltageV)
  const maxV = Number(part.electricalParams?.maxVoltageV ?? fp.electrical.defaults?.maxVoltageV);
  if (Number.isFinite(maxV) && maxV > 0) {
    for (const nid of assignedNets) {
      const net = doc.nets.find((n) => n.id === nid);
      if (net?.nominalVoltageV && net.nominalVoltageV > maxV) {
        issues.push({
          id: `erc_overv_${part.id}_${nid}`,
          code: 'ERC_OVERVOLTAGE',
          category: 'erc',
          severity: 'error',
          title: `${part.refDes} voltage rating (${maxV} V) exceeded by ${net.label} (${net.nominalVoltageV} V)`,
          explanation: `Component ${part.refDes} is rated up to ${maxV} V, but net ${net.label} operates at ${net.nominalVoltageV} V.`,
          xUm: part.xUm,
          yUm: part.yUm,
          partId: part.id,
          netId: nid
        });
      }
    }
  }
  return issues;
}

/**
 * Runs pure electrical checks on the single-graph ShieldDocument:
 * floating pads, unrouted nets, reversed polarized parts, shorted 2-pin parts,
 * LEDs without current limiting, capacitor overvoltage, and orphan trace/via nets.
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
    if (p.partRole === 'base-header' || p.partRole === 'mounting-hole' || p.partRole === 'standoff' || p.partRole === 'jumper') continue;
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

  // 3. Each part on its own
  const resistorNets = new Set<string>();
  for (const part of doc.parts) {
    if (getFootprintDef(part.footprintId)?.electrical.modelKind !== 'resistor') continue;
    for (const nid of Object.values(part.padNets)) {
      if (nid) resistorNets.add(nid);
    }
  }
  for (const part of doc.parts) {
    if (part.role === 'base-header' || part.role === 'mounting-hole' || part.role === 'standoff' || part.role === 'jumper') continue;
    const fp = getFootprintDef(part.footprintId);
    if (fp) issues.push(...checkPart(doc, part, fp, resistorNets));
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
