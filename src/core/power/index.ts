// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Public barrel of the supply calculation: always loaded, small, knows neither the circuit editor nor the Shield
export { adcLimitV, findMonitorDivider, listAdcPins, listMonitorTaps } from './battery-monitor';
export { findSourceConnector, isInCable, isShieldConnector, SHIELD_CONNECTORS, type ShieldConnector } from './connectors';
export { CELL_MODELS, cellPackLabel, getCellModel } from './cells';
export { FUSE_MODELS, FUSE_PART_ID, getFuseModel, pickFuse } from './fuse';
export {
  ADAPTER_PART_ID,
  ADAPTER_VOLTS,
  BATTERY_PART_ID,
  CELL_COUNTS,
  isSourcePart,
  readAdapterParams,
  readBatteryParams,
  readSupplySource
} from './source';
export { listLeadNets, type LeadNet } from './lead-nets';
export { hasSwitch } from './lead-wire';
export { boardCurrentOf, canUseSupplyNet, listModuleLoads, listSupplyPins, type ModuleInstance, type ModuleLookup, type SupplyPinSpec } from './module-loads';
export { endOfMinusWire, followSupplyNets, loadAt, pickOwnSupply, PROPOSED_SOURCE, type SupplyChoice, type SupplyNetMove } from './own-supply';
export { computeSupplyReport, computeSupplyStatuses, MOTOR_PACK } from './supply-report';
export { listBoardLoads, traceSupplyLead } from './supply-path';
export type { SupplySetup } from './supply-report';
