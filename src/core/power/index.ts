// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Public barrel of the supply calculation: always loaded, small, knows neither the circuit editor nor the Shield
export { adcLimitV, findMonitorDivider, listAdcPins, listMonitorTaps } from './battery-monitor';
export { canSwitchOff, dropSpare, listLoadCircuits, listWaysHome, listWaysTo, LOAD_FIELD, loadAtConnector, loadMaOf, loadOfModule, type Load, type LoadCircuit } from './connector-loads';
export { findSourceConnector, isConnector, isShieldConnector, LOAD_CONNECTORS, SHIELD_CONNECTORS, type ShieldConnector } from './connectors';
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
export { listHomes, listSourceCircuits, listSupplies, loadOfBoard, type LoadSupplies, type LoadSupply } from './load-supplies';
export { boardCurrentOf, canUseSupplyNet, listModuleLoads, listSupplyPins, type ModuleInstance, type ModuleLookup, type SupplyPinSpec } from './module-loads';
export { endOfMinusWire, followSupplyNets, loadAt, pickOwnSupply, PROPOSED_SOURCE, type SupplyChoice, type SupplyNetMove } from './own-supply';
export { listOwnSupplyNets, type OwnSupplyNet } from './own-supply-nets';
export { currentMaOf, solveNetwork, type CurrentPath, type Solution } from './network';
export { gateVoltageOf, isWired, kindOfPart, pathsThrough, resistanceOf, sourcePath, wiredPart, type WiredPart } from './part-paths';
export { peakMaOf, type Draw } from './load-peak';
export { listPinLoads, type PinLoad } from './pin-loads';
export { listPinVoltages, pinLimitV, type PinVoltage } from './pin-voltages';
export { listRailShorts, type RailShort } from './rail-shorts';
export { listRaisedRails } from './rail-voltages';
export { computeSupplyReport, computeSupplyStatuses, MOTOR_PACK, nominalVoltage } from './supply-report';
export { listBoardLoads, traceSupplyLead } from './supply-path';
export type { SupplySetup } from './supply-report';
export type { Positions } from './ways';
