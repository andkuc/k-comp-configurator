// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Lazy-Loaded Headless Shield PCB Domain Core Barrel (100% DOM-Free)
export * from './design-rules';
export * from './grid';
export * from './footprints-data';
export * from './footprints';
export * from './standoffs';
export {
  CELL_SHAPES,
  checkBatteryHolder,
  formatHolderPoints,
  formatLayout,
  holderLayoutsFor,
  MAX_HOLDER_HOLES,
  parseHolderPoints,
  readHolderEntries,
  resolveBatteryHolder,
  ruleOutlineMm,
  type HolderEntries,
  type HolderKey,
  type HolderProblem
} from './battery-holder';
export { holderGeometry, parseHolderFootprintId, screwForHoleUm, type HolderGeometry } from './holder-footprint';
export {
  buildCableBreakoutFootprint,
  buildCustomMountingHoleFootprintId,
  buildJumperFootprintId,
  clampCustomHoleDiameterMm,
  JUMPER_PITCH_PRESETS_MM,
  parseJumperPitchMm
} from './parametric-footprints';
export * from './model';
export * from './outline-editor';
export * from './outline-fillet';
export * from './vector-font';
export * from './graphics-geom';
export * from './auto-silkscreen-text';
export * from './auto-silkscreen';
export * from './svg-importer';
export * from './svg-presets';
export * from './edge-cuts';
export * from './commands';
export * from './commands-routing';
export * from './commands-graphics';
export * from './commands-edit';
export * from './cli-parse';
export * from './cli';
export * from './spatial-grid';
export * from './body-geom';
export * from './underside-clearance';
export * from './carrier-clearance';
export * from './header-clearance';
export * from './bottom-parts-clearance';
export * from './assembly-ir';
export * from './port-room';
export * from './section/intervals';
export * from './section/shapes';
export * from './section/section';
export * from './section/side-view';
export * from './section/plan';
export * from './section/lying-round';
export * from './section/convex-rings';
export * from './section/solid-overlap';
export * from './section/solids';
export * from './section/air-gap';
export * from './section/headroom';
export * from './section/socket-hit';
export * from './section/stops';
export * from './shield-material';
export * from './qr-place';
export * from './patterns/e24';
export * from './patterns/defs';
export * from './mount-modes';
export * from './pin-headers';
export * from './header-stack';
export * from './module-footprint';
export * from './solder-access';
export * from './routing/geom';
export * from './routing/net-graph';
export * from './routing/connectivity';
export * from './routing/router45';
export * from './routing/astar-assist';
export * from './copper-pour';
export * from './pour-order';
export * from './zone-hit';
export { placePourLabels, type PourLabel } from './pour-label';
export * from './drc/types';
export * from './drc/ipc2221';
export * from './drc/erc';
export * from './drc/drc';
export * from './drc/part-pads';
export * from './drc/pour-checks';
export { checkZoneReach } from './drc/pour-reach';
export { netText } from './drc/names';
export * from './drc/silkscreen';
export * from './drc/unplated';
export * from './drc/via-room';
export * from './preflight-coach';
export * from './via-reroute';
export * from './export/coords';
export * from './export/gerber';
export * from './export/excellon';
export * from './export/bom-cpl';
export * from './export/ibom';
export * from './export/cnc-svg';
export * from './export/paper-template';
export * from './export/zip';
export * from './export/qr-silkscreen';
export * from './export/kicad-pcb';
export * from './dc-controls';
export * from './dc-solver';
export * from './auto-schematic';
