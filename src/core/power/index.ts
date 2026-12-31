// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Public barrel of the supply calculation: always loaded, small, knows neither the circuit editor nor the Shield
export { adcLimitV, findMonitorDivider, listAdcPins, listMonitorTaps } from './battery-monitor';
export { canSwitchOff, isFedFrom, listPoleWays, LOAD_CONNECTORS, LOAD_FIELD, loadMaOf } from './connector-loads';
export { findSourceConnector, isShieldConnector, SHIELD_CONNECTORS, type ShieldConnector } from './connectors';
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
export { boardCurrentOf, canUseSupplyNet, listModuleLoads, listSupplyPins, type ModuleInstance, type ModuleLookup, type SupplyPinSpec } from './module-loads';
export { endOfMinusWire, followSupplyNets, loadAt, pickOwnSupply, PROPOSED_SOURCE, type SupplyChoice, type SupplyNetMove } from './own-supply';
export { listOwnSupplyNets, type OwnSupplyNet } from './own-supply-nets';
export { computeSupplyReport, computeSupplyStatuses, MOTOR_PACK, nominalVoltage } from './supply-report';
export { listLoadsOnRails, traceSupplyLead } from './supply-path';
export type { SupplySetup } from './supply-report';
