// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure, DOM-free Electrical Netlist Schema (shared foundation for Workbench, Codegen, Blockly & 2-Layer Shield PCB Editor)

import type { ShieldLogicalSignal } from './shield';

export type ElectricalNetKind = 'power' | 'gnd' | 'i2c' | 'uart' | 'reset' | 'signal';
export type ElectricalNetScope = 'board' | 'shield-internal';

export interface ShieldNetEndpoint {
  partId: string;
  refDes: string;
  footprintId: string;
  padId: string;
  electricalRole?: string;
  patternInstanceId?: string;
}

export interface NetlistEndpoint {
  instanceId: string;
  compId: string;
  compName: string;
  compPinId: string;
  compPinRole: string;
  /** `null` for a pin with a supply of its own: it hangs on a net of the circuit. */
  boardPinId: string | null;
  carrierHoleLabel?: string;
}

export interface ElectricalNet {
  id: string;
  label: string;
  kind: ElectricalNetKind;
  scope?: ElectricalNetScope;
  boardPinIds: string[];
  endpoints: NetlistEndpoint[];
  shieldEndpoints?: ShieldNetEndpoint[];
  usesBreadboard: boolean;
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
  shieldSignals?: ReadonlyArray<ShieldLogicalSignal>;
  shieldCurrentMa?: number;
  stats: {
    totalNets: number;
    totalConnections: number;
    powerNets: number;
    i2cDevices: number;
    uartChannels: number;
  };
}
