// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure, Headless Electrical Netlist Derivation Engine (zero DOM dependencies)
import type {
  ActiveComponentInstance,
  BoardProfile,
  CatalogData,
  CircuitDocument,
  ElectricalNet,
  ElectricalNetKind,
  ElectricalNetlist,
  PlacedShieldPart,
  ShieldDocument,
  UartAssignment,
  UnconnectedPinRef
} from '../types';
import { resolveBoardNet } from './board-nets';
import { isPinOpen } from './pin-tiers';
import { mergeLogicalSignals, summarizeCircuitDocument } from './circuit-summary';
import { summarizeShieldDocument } from './shield-summary';

export interface DeriveNetlistInput {
  board: BoardProfile;
  catalog: CatalogData;
  active: ReadonlyArray<ActiveComponentInstance>;
  onboard?: Readonly<Record<string, boolean>>;
  carrierEnabled?: boolean;
  uartAssignments?: Record<string, UartAssignment>;
  circuit?: CircuitDocument | null;
  shield?: ShieldDocument | null;
}

/** Roles without connections of their own: the headers of the board, screws and bridges on the board. */
const ROLES_WITHOUT_CONNECTIONS: ReadonlySet<PlacedShieldPart['role']> = new Set<PlacedShieldPart['role']>([
  'base-header', 'mounting-hole', 'standoff', 'jumper'
]);

/**
 * Whether a Shield part brings connections that are not in the list yet. The socket of a module and the footprint of a
 * circuit part do not: they are the same wires, counted with the module and with the circuit.
 */
function addsConnections(part: PlacedShieldPart, moduleIds: ReadonlySet<string>, circuitPartIds: ReadonlySet<string>): boolean {
  if (ROLES_WITHOUT_CONNECTIONS.has(part.role)) return false;
  if (part.sourceModuleInstanceId && moduleIds.has(part.sourceModuleInstanceId)) return false;
  if (part.sourceCircuitPartId && circuitPartIds.has(part.sourceCircuitPartId)) return false;
  return !circuitPartIds.has(part.id);
}

export function deriveElectricalNetlist(input: DeriveNetlistInput): ElectricalNetlist {
  const { board, catalog, active } = input;
  const carrierEnabled = Boolean(input.carrierEnabled && board.carrier);
  const uartMap = input.uartAssignments || {};
  const compById = new Map(catalog.components.map((c) => [c.id, c]));

  const netMap = new Map<string, ElectricalNet>();
  const unconnectedPins: UnconnectedPinRef[] = [];
  let totalConnections = 0;
  let i2cDevices = 0;

  for (const ob of board.onboardPeripherals) {
    if (ob.i2cAddr && input.onboard?.[ob.id]) i2cDevices++;
  }

  for (const inst of active) {
    const def = compById.get(inst.compId);
    if (!def) continue;
    if (def.interface === 'I2C') i2cDevices++;
    const uartInfo = uartMap[inst.instanceId];

    for (const p of def.pins) {
      const bpId = inst.pinMap[p.id];
      if (!bpId) {
        if (isPinOpen(inst, p)) {
          unconnectedPins.push({
            instanceId: inst.instanceId,
            compId: inst.compId,
            compPinId: p.id,
            allowedTypes: p.allowedTypes ? [...p.allowedTypes] : []
          });
        }
        continue;
      }

      const baseNet = resolveBoardNet(board, bpId);
      const isUartSignal = p.role === 'UART_RX' || p.role === 'UART_TX';
      const kind: ElectricalNetKind = isUartSignal ? 'uart' : baseNet.kind;

      let net = netMap.get(baseNet.id);
      if (!net) {
        net = {
          id: baseNet.id,
          label: baseNet.label,
          kind,
          boardPinIds: [],
          endpoints: []
        };
        netMap.set(baseNet.id, net);
      }

      if (!net.boardPinIds.includes(bpId)) {
        net.boardPinIds.push(bpId);
      }

      if (isUartSignal && uartInfo) {
        net.kind = 'uart';
        net.uartKind = uartInfo.kind;
        net.uartChannel = uartInfo.channel;
      }

      net.endpoints.push({
        instanceId: inst.instanceId,
        compId: inst.compId,
        compName: def.name,
        compPinId: p.id,
        compPinRole: p.role || 'SIGNAL',
        boardPinId: bpId
      });
      totalConnections++;
    }
  }

  // Merge discrete CircuitDocument & Shield PCB sub-nets, endpoints & synthesized logical signals
  const circuitDoc = input.circuit && input.circuit.boardId === board.id ? input.circuit : null;
  const circuitSummary = summarizeCircuitDocument(circuitDoc, board);
  const circuitPartIds = new Set<string>();
  if (circuitDoc) {
    const circuitNetDefs = new Map(circuitDoc.nets.map((n) => [n.id, n]));
    const netOf = (netId: string): ElectricalNet => {
      const known = netMap.get(netId);
      if (known) return known;
      const cDef = circuitNetDefs.get(netId);
      const net: ElectricalNet = {
        id: netId,
        label: cDef?.label || netId,
        kind: cDef?.kind || 'signal',
        scope: cDef?.scope === 'board' ? 'board' : 'shield-internal',
        boardPinIds: cDef ? [...cDef.boardPinIds] : [],
        endpoints: [],
        shieldEndpoints: [],
        ...(cDef?.maxCurrentMa !== undefined ? { maxCurrentMa: cDef.maxCurrentMa } : {}),
        ...(cDef?.nominalVoltageV !== undefined ? { nominalVoltageV: cDef.nominalVoltageV } : {})
      };
      netMap.set(netId, net);
      return net;
    };
    for (const part of circuitDoc.parts) {
      circuitPartIds.add(part.id);
      for (const [pinId, netId] of Object.entries(part.pinNets)) {
        if (!netId) continue;
        const net = netOf(netId);
        if (!net.shieldEndpoints) net.shieldEndpoints = [];
        net.shieldEndpoints.push({
          partId: part.id,
          refDes: part.refDes,
          footprintId: part.preferredPackageId || part.partDefId,
          padId: pinId,
          ...(part.patternInstanceId ? { patternInstanceId: part.patternInstanceId } : {})
        });
        totalConnections++;
      }
    }
    // Servos and motors with a supply of their own hang on nets of the circuit.
    for (const inst of active) {
      const def = compById.get(inst.compId);
      for (const p of def?.pins ?? []) {
        const netId = inst.supplyNets?.[p.id];
        if (!def || !netId || !circuitNetDefs.has(netId)) continue;
        netOf(netId).endpoints.push({
          instanceId: inst.instanceId,
          compId: inst.compId,
          compName: def.name,
          compPinId: p.id,
          compPinRole: p.role || 'SIGNAL',
          boardPinId: null
        });
        totalConnections++;
      }
    }
  }

  const shieldDoc = input.shield && input.shield.boardId === board.id ? input.shield : null;
  const shieldSummary = summarizeShieldDocument(shieldDoc, board);
  if (shieldDoc) {
    const shieldNetDefs = new Map(shieldDoc.nets.map((n) => [n.id, n]));
    const moduleIds = new Set(active.map((inst) => inst.instanceId));
    for (const part of shieldDoc.parts) {
      if (!addsConnections(part, moduleIds, circuitPartIds)) continue;
      for (const [padId, netId] of Object.entries(part.padNets)) {
        if (!netId) continue;
        let net = netMap.get(netId);
        if (!net) {
          const sDef = shieldNetDefs.get(netId);
          net = {
            id: netId,
            label: sDef?.label || netId,
            kind: sDef?.kind || 'signal',
            scope: sDef?.scope || 'shield-internal',
            boardPinIds: sDef ? [...sDef.boardPinIds] : [],
            endpoints: [],
            shieldEndpoints: [],
            ...(sDef?.maxCurrentMa !== undefined ? { maxCurrentMa: sDef.maxCurrentMa } : {}),
            ...(sDef?.nominalVoltageV !== undefined ? { nominalVoltageV: sDef.nominalVoltageV } : {})
          };
          netMap.set(netId, net);
        }
        if (!net.shieldEndpoints) net.shieldEndpoints = [];
        net.shieldEndpoints.push({
          partId: part.id,
          refDes: part.refDes,
          footprintId: part.footprintId,
          padId,
          ...(part.patternInstanceId ? { patternInstanceId: part.patternInstanceId } : {})
        });
        totalConnections++;
      }
    }
  }

  const mergedSignals = mergeLogicalSignals(
    circuitSummary?.logicalSignals || [],
    shieldSummary?.logicalSignals || []
  );
  const mergedCurrentMa = mergedSignals.reduce((sum, s) => sum + s.estimatedCurrentMa, 0);

  const nets = Array.from(netMap.values()).sort((a, b) => a.id.localeCompare(b.id));
  const powerNets = nets.filter((n) => n.kind === 'power' || n.kind === 'gnd').length;

  return {
    boardId: board.id,
    logicVoltage: board.electrical.logicVoltage,
    carrierEnabled,
    nets,
    unconnectedPins,
    ...(mergedSignals.length ? { shieldSignals: mergedSignals } : {}),
    ...(mergedCurrentMa > 0 ? { shieldCurrentMa: mergedCurrentMa } : {}),
    stats: {
      totalNets: nets.length,
      totalConnections,
      powerNets,
      i2cDevices,
      uartChannels: Object.keys(uartMap).length
    }
  };
}
