// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Public barrel of the supply calculation: always loaded, small, knows neither the circuit editor nor the Shield
export { adcLimitV, findMonitorDivider, listAdcPins, listMonitorTaps } from './battery-monitor';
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
  readSupplySource,
  sourceNetVoltages
} from './source';
export { computeSupplyReport, computeSupplyStatuses } from './supply-report';
export { traceSupplyLead } from './supply-path';
export type { SupplySetup } from './supply-report';
