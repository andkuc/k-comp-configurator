// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Shield Stacks for the Section Tests (#161): the Project of the Section Concept, a Milled Board & a Carrier With Every Mount Mode
import { BOARDS } from '../../boards';
import { CATALOG } from '../../catalog';
import { addDiscretePart, createEmptyCircuit, syncHardwareAndCircuitToShield } from '../../core/circuit';
import {
  LAB_CNC_RULES,
  buildMechanicalAssemblyIR,
  buildShieldSolids,
  computeShieldConnectivity,
  computeShieldCopperPours,
  createDefaultGndZone,
  createPlacedPart,
  createRuleVia,
  createShieldFromBoard,
  getPartCourtyardBoundsUm,
  resolveAllPads,
  routeAirwire,
  type ResolvedPad,
  type ShieldSectionScene
} from '../../core/shield';
import type {
  BoardProfile,
  CatalogData,
  CircuitDocument,
  CopperLayerId,
  MechanicalAssemblyIR,
  PlacedShieldPart,
  PointUm,
  ShieldDocument,
  ShieldModuleMountMode,
  ShieldTraceSegment
} from '../../types';

export const KCOMP = BOARDS['kcomp-v2'];
export const ESP32 = BOARDS['esp32-s3-devkit'];
/** The tallest capacitor of the K-Comp V2: its metal top ends right where the Shield begins. */
export const C11: PointUm = { xUm: 20_003, yUm: 17_212 };

/**
 * The catalog with every mount mode for every module, also where a module does not have it (#175). The geometry has to be
 * right for any module data, and only these modules have no pin table or are as tall as a servo.
 */
export const ANY_MODE_CATALOG: CatalogData = {
  ...CATALOG,
  components: CATALOG.components.map((c) => ({
    ...c,
    shieldBridge: { defaultMode: 'cable-breakout', ...c.shieldBridge, mountModes: ['socket-on-shield', 'solder-on-shield', 'cable-breakout'] }
  }))
};

export interface TestStack {
  readonly board: BoardProfile;
  readonly doc: ShieldDocument;
  readonly assembly: MechanicalAssemblyIR;
  readonly scene: ShieldSectionScene;
}

export function stackOf(board: BoardProfile, doc: ShieldDocument): TestStack {
  const assembly = buildMechanicalAssemblyIR(board, doc);
  const pours = computeShieldCopperPours(doc, board).islands;
  return { board, doc, assembly, scene: buildShieldSolids({ assembly, doc, pours }) };
}

/**
 * Puts a part on the Shield without a circuit. That is enough for everything that only looks at a Shield; the app takes such a
 * part off again when it syncs, unless it is a mechanical one (#222). For the app itself: `circuitOf()` and `placedAt()`.
 */
export function withPart(doc: ShieldDocument, footprintId: string, at: PointUm, extra: Partial<PlacedShieldPart> = {}): ShieldDocument {
  const part = createPlacedPart(doc, footprintId, at.xUm, at.yUm);
  if (!part) throw new Error(`no footprint ${footprintId}`);
  return { ...doc, parts: [...doc.parts, { ...part, ...extra }] };
}

type PartOptions = Parameters<typeof addDiscretePart>[2];
/** A circuit of these parts, each under a short ID that is its name, too: `r1` is R1. */
export function circuitOf(board: BoardProfile, parts: Readonly<Record<string, readonly [partDefId: string, options?: PartOptions]>>, nets: CircuitDocument['nets'] = []): CircuitDocument {
  const doc = Object.entries(parts).reduce((before, [id, [partDefId, options]]) => {
    const { doc: after, part } = addDiscretePart(before, partDefId, { refDes: id.toUpperCase(), ...options });
    return { ...after, parts: after.parts.map((p) => (p === part ? { ...p, id } : p)) };
  }, createEmptyCircuit(board.id));
  return { ...doc, nets };
}

/** The same Shield with these parts moved, turned or put on the other side. */
export function placedAt(doc: ShieldDocument, places: Readonly<Record<string, Partial<PlacedShieldPart>>>): ShieldDocument {
  return { ...doc, parts: doc.parts.map((p) => ({ ...p, ...places[p.id] })) };
}

export function padOf(doc: ShieldDocument, name: string): ResolvedPad {
  const pad = resolveAllPads(doc).find((p) => `${p.refDes}.${p.padName}` === name);
  if (!pad) throw new Error(`no pad ${name}`);
  return pad;
}

export function traceBetween(doc: ShieldDocument, layer: CopperLayerId, from: string, to: string): ShieldTraceSegment {
  const [a, b] = [padOf(doc, from), padOf(doc, to)];
  return { id: `${from}-${to}`, netId: a.netId, layer, x1Um: a.xUm, y1Um: a.yUm, x2Um: b.xUm, y2Um: b.yUm, widthUm: 600 };
}

interface ModuleSpec {
  readonly id: string;
  readonly pinMap: Record<string, string>;
  readonly mode?: ShieldModuleMountMode;
  readonly at?: PointUm;
  readonly rotationDeg?: number;
  readonly side?: PlacedShieldPart['side'];
}

/** Modules and the parts of a circuit as the app places them; a second pass gives each module the wanted mount mode and place. */
export function withModules(board: BoardProfile, existingShield: ShieldDocument, modules: ReadonlyArray<ModuleSpec>, circuit: CircuitDocument | null = null): ShieldDocument {
  const activeModules = modules.map((m, i) => ({
    instanceId: `m${i}`,
    compId: m.id,
    i2cHeader: null,
    pinMap: m.pinMap,
    customPos: null,
    rotation: 0
  }));
  const input = { board, catalog: ANY_MODE_CATALOG, activeModules, circuit };
  const { doc } = syncHardwareAndCircuitToShield({ ...input, existingShield });
  const wanted = (p: PlacedShieldPart): ModuleSpec | undefined => modules[activeModules.findIndex((m) => m.instanceId === p.sourceModuleInstanceId)];
  const patched = { ...doc, parts: doc.parts.map((p) => (wanted(p)?.mode ? { ...p, moduleBridgeMode: wanted(p)!.mode } : p)) };
  const placed = syncHardwareAndCircuitToShield({ ...input, existingShield: patched }).doc;
  return {
    ...placed,
    parts: placed.parts.map((p) => {
      const m = wanted(p);
      return m ? { ...p, ...(m.at ?? {}), rotationDeg: m.rotationDeg ?? p.rotationDeg, side: m.side ?? p.side } : p;
    })
  };
}

/** One module on the bottom side in this mount mode, with the middle of its courtyard at this place. */
export function moduleBelow(start: ShieldDocument, id: string, mode: ShieldModuleMountMode, at: PointUm, rotationDeg = 0): ShieldDocument {
  const doc = withModules(KCOMP, start, [{ id, pinMap: {}, mode }]);
  const move = (p: PlacedShieldPart): PlacedShieldPart => {
    const b = getPartCourtyardBoundsUm({ ...p, xUm: 0, yUm: 0, rotationDeg, side: 'bottom' });
    return { ...p, xUm: at.xUm - Math.round((b.minX + b.maxX) / 2), yUm: at.yUm - Math.round((b.minY + b.maxY) / 2), rotationDeg, side: 'bottom' };
  };
  return { ...doc, parts: doc.parts.map((p) => (p.role === 'module-bridge' ? move(p) : p)) };
}

const I2C = { VCC: '5V', GND: 'GND', SCL: 'A5', SDA: 'A4' };

/** What is on D9 of the weather station: an LED with its resistor. */
export const STATION_CIRCUIT = circuitOf(
  KCOMP,
  {
    r1: ['resistor', { preferredPackageId: 'R_Axial_RM10.16', pinNets: { '1': 'NET_D9', '2': 'net_led' } }],
    d1: ['led', { preferredPackageId: 'LED_SMD_0805', pinNets: { A: 'net_led', K: 'NET_GND' } }]
  },
  [{ id: 'net_led', label: 'LED1', kind: 'signal', scope: 'circuit-internal', boardPinIds: [] }]
);

/**
 * The project in which the two faults of the section concept came up: the weather station on the compact Shield with a
 * resistor and an LED on D9, everything where it was in the app. Pin 1 of R1 stands right above C11.
 */
export function stationDoc(): ShieldDocument {
  const doc = withModules(KCOMP, createShieldFromBoard(KCOMP), [
    { id: 'bmp280', pinMap: I2C, at: { xUm: 38_500, yUm: 22_000 } },
    { id: 'aht10', pinMap: { VIN: '5V', GND: 'GND', SCL: 'A5', SDA: 'A4' }, at: { xUm: 37_800, yUm: 42_500 } },
    { id: 'mq135', pinMap: { VCC: '5V', GND: 'GND', AO: 'A3' }, at: { xUm: 57_200, yUm: 36_200 } },
    { id: 'ds18b20', pinMap: { '5V': '5V', GND: 'GND', DQ: 'D8' }, at: { xUm: 51_000, yUm: 14_600 } }
  ], STATION_CIRCUIT);
  return placedAt(doc, { r1: { xUm: 20_000, yUm: 22_290, rotationDeg: 90 }, d1: { xUm: 20_000, yUm: 37_000, rotationDeg: 90 } });
}

/** Lets the routing assist close one open connection after the other, the shortest first, as the button does. */
export function autoRoute(board: BoardProfile, start: ShieldDocument, limit = 40): ShieldDocument {
  let doc = start;
  for (let i = 0; i < limit; i++) {
    const { islands } = computeShieldCopperPours(doc, board);
    const [next] = [...computeShieldConnectivity(doc, islands).airwires].sort((a, b) => a.lengthUm - b.lengthUm);
    if (!next) break;
    const route = routeAirwire(doc, board, next, islands, 'F.Cu');
    if (!route.ok) break;
    doc = { ...doc, traces: [...doc.traces, ...route.traces], vias: [...doc.vias, ...route.vias] };
  }
  return doc;
}

export function routedStation(): TestStack {
  const doc = stationDoc();
  return stackOf(KCOMP, autoRoute(KCOMP, { ...doc, zones: [createDefaultGndZone(doc, 'B.Cu')] }));
}

/** Milled board: a trace on the covered side, a wire via, a lead with copper on both sides and a part on the bottom. */
export function milledStack(): TestStack {
  let doc: ShieldDocument = { ...stationDoc(), rules: { ...LAB_CNC_RULES } };
  doc = withPart(doc, 'R_Axial_RM10.16', { xUm: 55_000, yUm: 45_500 }, { id: 'r2', refDes: 'R2', rotationDeg: 30, side: 'bottom' });
  doc = withPart(doc, 'Transistor_TO92', { xUm: 60_000, yUm: 20_000 }, { id: 'q1', refDes: 'Q1', rotationDeg: 180 });
  doc = {
    ...doc,
    traces: [
      traceBetween(doc, 'B.Cu', 'HDR_POWER.PWR_5V', 'M1.VCC'),
      traceBetween(doc, 'F.Cu', 'R1.2', 'D1.A'),
      traceBetween(doc, 'B.Cu', 'R1.2', 'D1.A')
    ],
    vias: [createRuleVia(doc, 'NET_GND', 40_000, 30_000), createRuleVia(doc, 'NET_5V', 30_000, 55_000)]
  };
  return stackOf(KCOMP, doc);
}

/** Wing carrier below the ESP32-S3 DevKit: every kind of header, odd angles, both sides, a drawn cutout and a standoff. */
export function carrierStack(): TestStack {
  const bare = createShieldFromBoard(ESP32);
  const window = [
    { xUm: 40_000, yUm: 60_000 },
    { xUm: 46_000, yUm: 60_000 },
    { xUm: 46_000, yUm: 64_000 },
    { xUm: 40_000, yUm: 64_000 }
  ];
  const overlapping = window.map((p) => ({ xUm: p.xUm + 3_000, yUm: p.yUm + 2_000 }));
  const start: ShieldDocument = {
    ...bare,
    outline: { ...bare.outline, cutouts: [...bare.outline.cutouts, { id: 'w1', polygon: window }, { id: 'w2', polygon: overlapping }] }
  };
  const i2c = { VCC: '5V', GND: 'GND', SCL: 'GPIO9', SDA: 'GPIO8' };
  let doc = withModules(ESP32, start, [
    { id: 'bmp280', pinMap: i2c, mode: 'solder-on-shield', at: { xUm: -8_000, yUm: 12_000 }, rotationDeg: 90 },
    { id: 'aht10', pinMap: { VIN: '5V', GND: 'GND', SCL: 'GPIO9', SDA: 'GPIO8' }, mode: 'solder-on-shield', at: { xUm: 12_000, yUm: 54_000 }, rotationDeg: 45 },
    { id: 'hc-sr04', pinMap: { VCC: '5V', GND: 'GND', TRIG: 'GPIO10', ECHO: 'GPIO11' }, at: { xUm: 42_000, yUm: 30_000 }, rotationDeg: 90 },
    { id: 'rf433-rx', pinMap: { VCC: '5V', GND: 'GND', DATA: 'GPIO12' }, mode: 'solder-on-shield', at: { xUm: 40_000, yUm: 52_000 }, rotationDeg: 180 },
    { id: 'potentiometer', pinMap: { VCC: '3V3', GND: 'GND', SIG: 'GPIO4' }, at: { xUm: 45_000, yUm: 68_000 }, rotationDeg: 270 },
    { id: 'ld2450', pinMap: { VCC: '5V', GND: 'GND', TX: 'GPIO17', RX: 'GPIO18' }, at: { xUm: -12_000, yUm: 42_000 } },
    { id: 'tft-gc9a01', pinMap: i2c, mode: 'socket-on-shield', at: { xUm: 8_000, yUm: 66_000 } },
    { id: 'oled-ssd1306', pinMap: i2c, mode: 'cable-breakout', at: { xUm: 12_000, yUm: 20_000 }, side: 'bottom' }
  ]);
  doc = withPart(doc, 'Diode_DO41', { xUm: 12_000, yUm: 40_000 }, { id: 'd9', refDes: 'D9', rotationDeg: 45 });
  doc = withPart(doc, 'DIP8_Socket', { xUm: 12_000, yUm: 30_000 }, { id: 'u1', refDes: 'U1', side: 'bottom', rotationDeg: 90 });
  doc = withPart(doc, 'Standoff_Hex_FF_M3_L11mm', { xUm: -12_000, yUm: 70_000 });
  return stackOf(ESP32, { ...doc, vias: [createRuleVia(doc, 'NET_GND', 12_000, 34_000)], zones: [createDefaultGndZone(doc, 'F.Cu')] });
}

/** Nothing stands straight: flat and upright modules with their joints, lying round bodies, leads that go over at an angle, both sides (#188). */
export function oddAnglesStack(): TestStack {
  let doc = withModules(KCOMP, createShieldFromBoard(KCOMP, 'full-cutout'), [
    { id: 'hc-sr04', pinMap: {}, mode: 'solder-on-shield', at: { xUm: 60_000, yUm: 40_000 }, rotationDeg: 30 },
    { id: 'ir-tx', pinMap: {}, mode: 'solder-on-shield', at: { xUm: 30_000, yUm: 44_000 }, rotationDeg: 45 },
    { id: 'rf433-rx', pinMap: {}, mode: 'socket-on-shield', at: { xUm: 28_000, yUm: 20_000 }, rotationDeg: 200 },
    { id: 'ir-rx', pinMap: {}, mode: 'solder-on-shield', at: { xUm: 72_000, yUm: 14_000 }, rotationDeg: 315, side: 'bottom' }
  ]);
  doc = withPart(doc, 'Diode_DO41', { xUm: 52_000, yUm: 20_000 }, { id: 'd9', refDes: 'D9', rotationDeg: 110 });
  doc = withPart(doc, 'R_Axial_RM10.16', { xUm: 44_000, yUm: 52_000 }, { id: 'r2', refDes: 'R2', rotationDeg: 75, side: 'bottom' });
  return stackOf(KCOMP, doc);
}
