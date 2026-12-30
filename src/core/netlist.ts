// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The netlist of a design: which pins hang on which net. It has two sources, the modules and the parts of the circuit.
// The Shield is not one of them: it is a layout of just these modules and parts, and what it has besides (headers, screws, wire
// jumpers, test points) connects nothing that was not connected before (#231).
import type {
  ActiveComponentInstance,
  BoardProfile,
  CatalogData,
  CircuitDocument,
  ComponentDef,
  ComponentPinSpec,
  ElectricalNet,
  ElectricalNetlist,
  NetlistEndpoint,
  UartAssignment,
  UnconnectedPinRef
} from '../types';
import { resolveBoardNet } from './board-nets';
import { isPinOpen } from './pin-tiers';

export interface DeriveNetlistInput {
  board: BoardProfile;
  catalog: CatalogData;
  active: ReadonlyArray<ActiveComponentInstance>;
  onboard?: Readonly<Record<string, boolean>>;
  carrierEnabled?: boolean;
  uartAssignments?: Record<string, UartAssignment>;
  circuit?: CircuitDocument | null;
}

/** A pin of a module that is in the design. */
interface ModulePin {
  readonly inst: ActiveComponentInstance;
  readonly def: ComponentDef;
  readonly pin: ComponentPinSpec;
}

type NetMap = Map<string, ElectricalNet>;

/** The net with this ID. The first connection brings it in, as `first` describes it. */
function netOf(nets: NetMap, id: string, first: () => Omit<ElectricalNet, 'id' | 'endpoints' | 'partEndpoints'>): ElectricalNet {
  const known = nets.get(id);
  if (known) return known;
  const net: ElectricalNet = { id, ...first(), endpoints: [], partEndpoints: [] };
  nets.set(id, net);
  return net;
}

const endpointOf = ({ inst, def, pin }: ModulePin, boardPinId: string | null): NetlistEndpoint => ({
  instanceId: inst.instanceId,
  compId: inst.compId,
  compName: def.name,
  compPinId: pin.id,
  compPinRole: pin.role || 'SIGNAL',
  boardPinId
});

function addBoardWire(nets: NetMap, board: BoardProfile, modulePin: ModulePin, boardPinId: string, uart: UartAssignment | undefined): void {
  const { id, label, kind } = resolveBoardNet(board, boardPinId);
  const isUart = modulePin.pin.role === 'UART_RX' || modulePin.pin.role === 'UART_TX';
  const net = netOf(nets, id, () => ({ label, kind: isUart ? 'uart' : kind, scope: 'board', boardPinIds: [] }));
  if (!net.boardPinIds.includes(boardPinId)) net.boardPinIds.push(boardPinId);
  if (isUart && uart) {
    net.kind = 'uart';
    net.uartKind = uart.kind;
    net.uartChannel = uart.channel;
  }
  net.endpoints.push(endpointOf(modulePin, boardPinId));
}

/** The parts of the circuit, and the servos and motors that hang on one of its nets with a supply of their own. */
function addCircuit(nets: NetMap, circuit: CircuitDocument, modulePins: ReadonlyArray<ModulePin>): void {
  const defs = new Map(circuit.nets.map((n) => [n.id, n]));
  const circuitNet = (id: string): ElectricalNet => netOf(nets, id, () => {
    const def = defs.get(id);
    return {
      label: def?.label || id,
      kind: def?.kind ?? 'signal',
      scope: def?.scope ?? 'circuit-internal',
      boardPinIds: [...(def?.boardPinIds ?? [])],
      maxCurrentMa: def?.maxCurrentMa,
      nominalVoltageV: def?.nominalVoltageV
    };
  });
  for (const part of circuit.parts) {
    for (const [pinId, netId] of Object.entries(part.pinNets)) {
      if (netId) circuitNet(netId).partEndpoints.push({ partId: part.id, refDes: part.refDes, pinId });
    }
  }
  for (const modulePin of modulePins) {
    const netId = modulePin.inst.supplyNets?.[modulePin.pin.id];
    if (netId && defs.has(netId)) circuitNet(netId).endpoints.push(endpointOf(modulePin, null));
  }
}

function countI2cDevices({ board, onboard }: DeriveNetlistInput, defs: ReadonlyArray<ComponentDef>): number {
  return board.onboardPeripherals.filter((ob) => ob.i2cAddr && onboard?.[ob.id]).length + defs.filter((def) => def.interface === 'I2C').length;
}

export function deriveElectricalNetlist(input: DeriveNetlistInput): ElectricalNetlist {
  const { board, catalog, active, circuit, uartAssignments = {} } = input;
  const compById = new Map(catalog.components.map((c) => [c.id, c]));
  const modules = active.flatMap((inst) => {
    const def = compById.get(inst.compId);
    return def ? [{ inst, def }] : [];
  });
  const modulePins: ModulePin[] = modules.flatMap(({ inst, def }) => def.pins.map((pin) => ({ inst, def, pin })));

  const netMap: NetMap = new Map();
  const unconnectedPins: UnconnectedPinRef[] = [];
  for (const modulePin of modulePins) {
    const { inst, pin } = modulePin;
    const boardPinId = inst.pinMap[pin.id];
    if (boardPinId) {
      addBoardWire(netMap, board, modulePin, boardPinId, uartAssignments[inst.instanceId]);
    } else if (isPinOpen(inst, pin)) {
      unconnectedPins.push({ instanceId: inst.instanceId, compId: inst.compId, compPinId: pin.id, allowedTypes: [...(pin.allowedTypes ?? [])] });
    }
  }
  if (circuit?.boardId === board.id) addCircuit(netMap, circuit, modulePins);

  const nets = [...netMap.values()].sort((a, b) => a.id.localeCompare(b.id));
  return {
    boardId: board.id,
    logicVoltage: board.electrical.logicVoltage,
    carrierEnabled: Boolean(input.carrierEnabled && board.carrier),
    nets,
    unconnectedPins,
    stats: {
      totalNets: nets.length,
      totalConnections: nets.reduce((sum, n) => sum + n.endpoints.length + n.partEndpoints.length, 0),
      powerNets: nets.filter((n) => n.kind === 'power' || n.kind === 'gnd').length,
      i2cDevices: countI2cDevices(input, modules.map(({ def }) => def)),
      uartChannels: Object.keys(uartAssignments).length
    }
  };
}
