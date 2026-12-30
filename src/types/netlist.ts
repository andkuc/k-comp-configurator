// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The netlist of a design: which pins of modules and circuit parts hang on which net

export type ElectricalNetKind = 'power' | 'gnd' | 'i2c' | 'uart' | 'reset' | 'signal';

/** A pin of a circuit part. */
export interface PartEndpoint {
  partId: string;
  refDes: string;
  pinId: string;
}

/** A pin of a module. */
export interface NetlistEndpoint {
  instanceId: string;
  compId: string;
  compName: string;
  compPinId: string;
  compPinRole: string;
  /** `null` for a pin with a supply of its own: it hangs on a net of the circuit. */
  boardPinId: string | null;
}

export interface ElectricalNet {
  id: string;
  label: string;
  kind: ElectricalNetKind;
  scope: 'board' | 'circuit-internal';
  boardPinIds: string[];
  endpoints: NetlistEndpoint[];
  partEndpoints: PartEndpoint[];
  uartKind?: 'hw' | 'sw';
  uartChannel?: number;
  maxCurrentMa?: number;
  nominalVoltageV?: number;
}

export interface UnconnectedPinRef {
  instanceId: string;
  compId: string;
  compPinId: string;
  allowedTypes: string[];
}

export interface ElectricalNetlist {
  boardId: string;
  logicVoltage: 5 | 3.3 | 1.8;
  carrierEnabled: boolean;
  nets: ElectricalNet[];
  unconnectedPins: UnconnectedPinRef[];
  stats: {
    totalNets: number;
    totalConnections: number;
    powerNets: number;
    i2cDevices: number;
    uartChannels: number;
  };
}
