// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The Shield in a project file (`kcomp-shield/1`), field by field
import {
  SHIELD_SCHEMA_ID,
  type CircuitPatternInstance,
  type PlacedShieldPart,
  type PointUm,
  type ShieldBoardOutline,
  type ShieldCopperZone,
  type ShieldDesignRules,
  type ShieldDocument,
  type ShieldGraphicItem,
  type ShieldNetDef,
  type ShieldOutlineRectUm,
  type ShieldSilkscreenOptions,
  type ShieldStandoffParams,
  type ShieldTraceSegment,
  type ShieldVectorSubpath,
  type ShieldVia
} from '../../types';
import { NET_KIND } from './circuit-format';
import { COPPER_LAYER, MOUNT_MODE } from './part-format';
import { choice, exactly, flag, id, list, number, numberChoice, object, optional, record, text, value, type Shape } from './shape';

const POLYGON = list(object<PointUm>({ xUm: number(), yUm: number() }));

const RULES = object<ShieldDesignRules>({
  profileId: choice({ 'fab-standard-2layer': true, 'lab-cnc-mill': true, custom: true }),
  minTraceWidthUm: number(),
  defaultTraceWidthUm: number(),
  powerTraceWidthUm: number(),
  minClearanceUm: number(),
  minEdgeClearanceUm: number(),
  minViaDrillUm: number(),
  minViaDiameterUm: number(),
  defaultViaDrillUm: optional(number()),
  defaultViaDiameterUm: optional(number()),
  minAnnularRingUm: number(),
  minDrillToDrillUm: number(),
  copperWeightOz: numberChoice({ 1: true, 2: true })
});

const OUTLINE = object<ShieldBoardOutline>({
  presetId: id(),
  mode: optional(choice({ parametric: true, 'custom-edge-cuts': true })),
  topology: choice({ 'top-shield': true, 'carrier-baseboard': true, 'wing-carrier': true }),
  thicknessUm: number(),
  cornerRadiusUm: number(),
  polygon: POLYGON,
  cutouts: list(object<ShieldBoardOutline['cutouts'][number]>({ id: id(), reason: optional(text()), polygon: POLYGON })),
  baseRectUm: optional(object<ShieldOutlineRectUm>({ minX: number(), minY: number(), maxX: number(), maxY: number() })),
  ignoredCutoutZoneIds: optional(list(id())),
  autoCutoutKeepOuts: optional(flag())
});

const NET = object<ShieldNetDef>({
  id: id(),
  label: text(),
  kind: NET_KIND,
  scope: choice({ board: true, 'shield-internal': true }),
  boardPinIds: list(id()),
  maxCurrentMa: optional(number()),
  nominalVoltageV: optional(number()),
  ownSupply: optional(choice({ source: true, lead: true })),
  traceWidthOverrideUm: optional(number())
});

const STANDOFF = object<ShieldStandoffParams>({
  thread: choice({ M2: true, 'M2.5': true, M3: true, M4: true, M5: true }),
  form: choice({ hex: true, round: true }),
  gender: choice({ ff: true, mf: true, mm: true, through: true }),
  lengthMm: number(),
  material: choice({ brass: true, 'nylon-black': true, 'nylon-white': true, steel: true }),
  flipStud: optional(flag()),
  includeFasteners: optional(flag())
});

const PART = object<PlacedShieldPart>({
  id: id(),
  refDes: text(),
  footprintId: id(),
  valueLabel: text(),
  xUm: number(),
  yUm: number(),
  rotationDeg: number(),
  side: choice({ top: true, bottom: true }),
  locked: optional(flag()),
  role: optional(choice({
    'base-header': true, 'mounting-hole': true, standoff: true, jumper: true, 'module-bridge': true, discrete: true, testpoint: true
  })),
  baseHeaderId: optional(id()),
  sourceModuleCompId: optional(id()),
  sourceModuleInstanceId: optional(id()),
  moduleBridgeMode: optional(MOUNT_MODE),
  sourceCircuitPartId: optional(id()),
  partDefId: optional(id()),
  patternInstanceId: optional(id()),
  padNets: record(id()),
  electricalParams: optional(record(value())),
  standoff: optional(STANDOFF)
});

const PATTERN = object<CircuitPatternInstance>({
  id: id(),
  patternId: id(),
  label: text(),
  boundBoardPins: record(id()),
  params: record(value()),
  partIds: list(id())
});

const TRACE = object<ShieldTraceSegment>({
  id: id(),
  netId: id(),
  layer: COPPER_LAYER,
  x1Um: number(),
  y1Um: number(),
  x2Um: number(),
  y2Um: number(),
  widthUm: number()
});

const VIA = object<ShieldVia>({ id: id(), netId: id(), xUm: number(), yUm: number(), drillUm: number(), diameterUm: number() });

const ZONE = object<ShieldCopperZone>({
  id: id(),
  netId: id(),
  layer: COPPER_LAYER,
  priority: number(),
  clearanceUm: number(),
  thermalRelief: flag(),
  thermalSpokeWidthUm: number(),
  thermalGapUm: number(),
  removeDeadCopper: flag(),
  poured: optional(flag()),
  polygon: optional(POLYGON)
});

const GRAPHIC = object<ShieldGraphicItem>({
  id: id(),
  layer: choice({ 'F.Cu': true, 'B.Cu': true, 'F.SilkS': true, 'B.SilkS': true, 'Edge.Cuts': true }),
  kind: choice({
    wire: true, arc: true, circle: true, polygon: true, text: true, 'svg-vector': true, 'qr-project': true, line: true, rect: true
  }),
  xUm: number(),
  yUm: number(),
  rotationDeg: optional(number()),
  strokeWidthUm: optional(number()),
  filled: optional(flag()),
  closed: optional(flag()),
  netId: optional(id()),
  points: optional(POLYGON),
  radiusUm: optional(number()),
  startAngleDeg: optional(number()),
  endAngleDeg: optional(number()),
  ccw: optional(flag()),
  text: optional(text()),
  heightUm: optional(number()),
  align: optional(choice({ left: true, center: true, right: true })),
  mirror: optional(flag()),
  sizeUm: optional(number()),
  widthUm: optional(number()),
  presetId: optional(id()),
  label: optional(text()),
  paths: optional(list(object<ShieldVectorSubpath>({ points: POLYGON, closed: flag(), filled: flag(), strokeWidthUm: optional(number()) })))
});

export const SHIELD_FORMAT: Shape<ShieldDocument> = object<ShieldDocument>({
  schema: exactly(SHIELD_SCHEMA_ID),
  boardId: id(),
  rules: RULES,
  outline: OUTLINE,
  nets: list(NET),
  parts: list(PART),
  patterns: list(PATTERN),
  traces: list(TRACE),
  vias: list(VIA),
  zones: list(ZONE),
  graphics: list(GRAPHIC),
  silkscreenOptions: optional(object<ShieldSilkscreenOptions>({
    showNames: optional(flag()),
    showValues: optional(flag()),
    showPinLabels: optional(flag())
  }))
});
