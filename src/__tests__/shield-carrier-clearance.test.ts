// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #159: Parts Too Tall for the Room Below the DevKit on a Carrier: the Finding, the Same Gap in the Section View & Auto-Placement
import { describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { CATALOG } from '../catalog';
import { syncHardwareAndCircuitToShield } from '../core/circuit';
import {
  buildAirGapMap,
  collidingBodyIds,
  computeGapAlongCut,
  computeSection,
  createPlacedPart,
  createShieldFromBoard,
  findCarrierIssues,
  findHeadroomSpots,
  gapAtCellUm,
  getFootprintDef,
  getPartCourtyardBoundsUm,
  makeCutLine,
  registerDynamicFootprint,
  resolveAllPads,
  runShieldPreflightCheck,
  solidBoundsUm,
  type AirGap,
  type ShieldSolid
} from '../core/shield';
import type { ActiveComponentInstance, AssemblyCollisionIssue, Body3dPrimitive, PlacedShieldPart, PointUm, ShieldDocument, ShieldModuleMountMode } from '../types';
import { buildCutModel } from '../workspaces/views/shield/section/model';
import { depthInside, makeRandom } from './helpers/section-oracle';
import { ESP32, KCOMP, stackOf, withPart, type TestStack } from './helpers/section-scenes';

const CARRIERS = ['wing-carrier-70x76', 'compact-carrier-35x72'] as const;
/** The DevKit from above, its underside and its top. */
const DEVKIT = { minX: 0, minY: 0, maxX: 25_400, maxY: 69_000 };
const [UNDERSIDE, TOP] = [11_000, 12_600];
const MIDDLE: PointUm = { xUm: 12_700, yUm: 34_500 };
/** Below the metal can of the radio module. */
const UNDER_CAN: PointUm = { xUm: 12_700, yUm: 16_500 };

const carrier = (preset: string = CARRIERS[0]): ShieldDocument => createShieldFromBoard(ESP32, preset);
const RELAY = 'Relay_SPDT_SRD05V';
const withRelay = (at: PointUm, preset?: string): ShieldDocument => withPart(carrier(preset), RELAY, at, { id: 'k1', refDes: 'K1' });
/** A part of plain solids, for heights and shapes that no real part has. */
function withBlock(doc: ShieldDocument, id: string, at: PointUm, ...body3d: Body3dPrimitive[]): ShieldDocument {
  registerDynamicFootprint({ ...getFootprintDef(RELAY)!, id: `Test_${id}`, body3d });
  return withPart(doc, `Test_${id}`, at, { id: id.toLowerCase(), refDes: id, valueLabel: 'Block' });
}
const cube = (heightUm: number): Body3dPrimitive => ({ shape: 'box', xUm: -4_000, yUm: -4_000, zUm: 0, widthUm: 8_000, depthUm: 8_000, heightUm });
const findingsOf = (stack: Pick<TestStack, 'assembly'>): AssemblyCollisionIssue[] => stack.assembly.collisions.filter((c) => c.gapUm !== undefined);
const under = (doc: ShieldDocument): AssemblyCollisionIssue[] => findingsOf(stackOf(ESP32, doc));

const instances = (ids: ReadonlyArray<string>): ActiveComponentInstance[] =>
  ids.map((compId, i) => ({ instanceId: `m${i}_${compId}`, compId, i2cHeader: null, pinMap: {}, customPos: null, rotation: 0 }));
const sync = (ids: ReadonlyArray<string>, existingShield: ShieldDocument, board = ESP32): ShieldDocument =>
  syncHardwareAndCircuitToShield({ board, catalog: CATALOG, activeModules: instances(ids), circuit: null, existingShield }).doc;
const moduleOf = (doc: ShieldDocument, id: string): PlacedShieldPart => doc.parts.find((p) => p.sourceModuleCompId === id)!;

/** One module in this mount mode at this place. */
function withModule(id: string, mode: ShieldModuleMountMode, at: PointUm, rotationDeg = 0, start = carrier()): ShieldDocument {
  const change = (doc: ShieldDocument, extra: Partial<PlacedShieldPart>): ShieldDocument => ({
    ...doc,
    parts: doc.parts.map((p) => (p.sourceModuleCompId === id ? { ...p, ...extra } : p))
  });
  return change(sync([id], change(sync([id], start), { moduleBridgeMode: mode })), { ...at, rotationDeg });
}

/** What the section view reads at a place, along both directions of the cut. */
function readSection({ scene }: TestStack, p: PointUm): Array<AirGap | null> {
  const { minX, minY, maxX, maxY } = scene.shieldBoundsUm;
  const across = makeCutLine({ xUm: minX - 9_000, yUm: p.yUm }, { xUm: maxX + 9_000, yUm: p.yUm });
  const lengthwise = makeCutLine({ xUm: p.xUm, yUm: minY - 9_000 }, { xUm: p.xUm, yUm: maxY + 9_000 });
  return [
    computeGapAlongCut(computeSection(scene.solids, across), scene, p.xUm - (minX - 9_000)),
    computeGapAlongCut(computeSection(scene.solids, lengthwise), scene, p.yUm - (minY - 9_000))
  ];
}

describe('#159 a part below the DevKit', () => {
  it.each(CARRIERS)('%s: a relay in the middle is an error with the missing height, a flat part at the same place is none', (preset) => {
    const [issue, ...rest] = under(withRelay(MIDDLE, preset));
    expect(rest).toEqual([]);
    expect(issue).toMatchObject({ severity: 'error', bodyAId: 'k1', bodyBId: 'base-board', gapUm: -4_200, ...MIDDLE });
    const advice = preset === CARRIERS[0] ? 'Move K1 beside that board.' : 'This carrier is too narrow to place K1 beside that board.';
    expect(issue.message).toBe(`K1 (SRD-05V) needs 4.20 mm more room below the ESP32-S3 DevKit. ${advice}`);
    for (const flat of ['R_Axial_RM10.16', 'DIP8_Socket', 'LED_SMD_0805']) {
      expect(stackOf(ESP32, withPart(carrier(preset), flat, MIDDLE)).assembly.collisions, flat).toEqual([]);
    }
  });

  it('is one finding, also where it reaches through the DevKit into the parts on top of it', () => {
    const { collisions } = stackOf(ESP32, withRelay(UNDER_CAN)).assembly;
    expect(collisions.map((c) => [c.bodyAId, c.bodyBId, c.gapUm])).toEqual([['k1', 'base-board', -4_200]]);
    expect(collidingBodyIds({ collisions }).has('k1')).toBe(true);
    // Beside the DevKit there is room for any height
    expect(stackOf(ESP32, withRelay({ xUm: 40_000, yUm: 30_000 })).assembly.collisions).toEqual([]);
  });

  it('below 0 mm it is an error, below 0.5 mm a warning, and what only touches is called so', () => {
    const at = (heightUm: number): Array<string | undefined> => {
      const [c] = under(withBlock(carrier(), 'B1', MIDDLE, cube(heightUm)));
      return [c?.severity, c?.message.replace(' Move B1 beside that board.', '')];
    };
    expect(at(10_500)).toEqual([undefined, undefined]);
    expect(at(10_501)).toEqual(['warning', 'B1 (Block) has only 0.50 mm of air below the ESP32-S3 DevKit.']);
    expect(at(10_700)).toEqual(['warning', 'B1 (Block) has only 0.30 mm of air below the ESP32-S3 DevKit.']);
    expect(at(11_000)).toEqual(['warning', 'B1 (Block) touches the ESP32-S3 DevKit above it.']);
    expect(at(11_010)).toEqual(['error', 'B1 (Block) touches the ESP32-S3 DevKit above it.']);
    expect(at(11_100)).toEqual(['error', 'B1 (Block) needs 0.10 mm more room below the ESP32-S3 DevKit.']);
  });

  it('counts only what lies below the DevKit: the middle of the part of it that does is the place', () => {
    const { minX, maxX } = getPartCourtyardBoundsUm(createPlacedPart(carrier(), RELAY, 0, 0)!);
    const body = getFootprintDef(RELAY)!.body3d[0];
    expect(body.shape).toBe('box');
    const half = body.shape === 'box' ? body.xUm + body.widthUm : 0;
    expect([minX < 0, maxX > 0]).toEqual([true, true]);
    // 0.2 mm of it below the edge, less than the grid of the gap map can see
    const [issue] = under(withRelay({ xUm: DEVKIT.maxX + half - 200, yUm: 30_000 }));
    expect(issue).toMatchObject({ severity: 'error', gapUm: -4_200, xUm: DEVKIT.maxX - 100 });
    expect(under(withRelay({ xUm: DEVKIT.maxX + half, yUm: 30_000 }))).toEqual([]);
  });

  it('measures a lying round part at its axis, and at the edge of the DevKit where the axis is beside it', () => {
    // Radius 3 mm, axis 9 mm above the carrier, so its highest line is at 12 mm
    const log: Body3dPrimitive = { shape: 'cylinder', axis: 'y', xUm: 0, yUm: 0, zUm: 6_000, diameterUm: 6_000, heightUm: 10_000 };
    const at = (xUm: number, ...more: Body3dPrimitive[]): AssemblyCollisionIssue => {
      const doc = withBlock(carrier(), 'B1', { xUm, yUm: 30_000 }, log, ...more);
      const [solid] = stackOf(ESP32, doc).scene.solids.filter((o) => o.ownerId === 'b1' && o.kind === 'body');
      expect(solid).toMatchObject({ shape: 'log', axis: 'y', xUm, z1Um: 12_000 });
      return under(doc)[0];
    };
    expect(at(DEVKIT.maxX - 500)).toMatchObject({ gapUm: -1_000, xUm: DEVKIT.maxX - 500 });
    const beside = at(DEVKIT.maxX + 1_000);
    expect(beside.xUm).toBeGreaterThanOrEqual(DEVKIT.maxX - 3);
    expect(Math.abs(beside.gapUm! - Math.round(2_000 - Math.sqrt(3_000 ** 2 - 1_000 ** 2)))).toBeLessThanOrEqual(2);
    // A lower block that lies further in is the higher one there
    const block: Body3dPrimitive = { shape: 'box', xUm: -6_000, yUm: -1_000, zUm: 0, widthUm: 2_000, depthUm: 2_000, heightUm: 11_900 };
    expect(at(DEVKIT.maxX + 1_000, block)).toMatchObject({ gapUm: -900, xUm: DEVKIT.maxX - 4_000, yUm: 30_000 });
  });

  it('finds the edge of a part whose middle lies below a hole of the DevKit', () => {
    const hole = { id: 'TEST', xUm: MIDDLE.xUm, yUm: MIDDLE.yUm, drillUm: 3_200, keepOutDiamUm: 6_200 };
    const doc = withBlock(carrier(), 'B1', MIDDLE, cube(12_000));
    const { assembly } = stackOf(ESP32, doc);
    const layers = assembly.layers.map((l) => (l.id === 'base-board' ? { ...l, mountingHoles: [hole] } : l));
    const [issue] = findCarrierIssues({ doc, assembly: { ...assembly, layers }, boardName: 'DevKit' });
    expect(issue.gapUm).toBe(-1_000);
    expect(Math.hypot(issue.xUm! - MIDDLE.xUm, issue.yUm! - MIDDLE.yUm)).toBeGreaterThan(1_600);
  });

  it('says nothing about what belongs there: sockets and pins of the DevKit, standoffs, holes, the bottom side', () => {
    for (const preset of CARRIERS) {
      let doc = carrier(preset);
      expect(stackOf(ESP32, doc).assembly.collisions, preset).toEqual([]);
      doc = withPart(doc, 'Standoff_Hex_FF_M3_L11mm', MIDDLE, { id: 's1', side: 'top' });
      doc = withPart(doc, 'MountingHole_M3', { xUm: 12_700, yUm: 50_000 });
      doc = withPart(doc, RELAY, UNDER_CAN, { side: 'bottom' });
      const stack = stackOf(ESP32, doc);
      expect(Math.max(...stack.scene.solids.filter((o) => o.ownerId === 's1').map((o) => o.z1Um)), 'the standoff carries the DevKit').toBe(UNDERSIDE);
      expect(findingsOf(stack), preset).toEqual([]);
    }
  });

  it('counts a body on the underside of the DevKit as well', () => {
    const chip = { shape: 'box', xUm: 8_000, yUm: 30_000, zUm: -3_600, widthUm: 9_000, depthUm: 9_000, heightUm: 2_000, label: 'Chip below' } as const;
    const mechanical = { ...ESP32.mechanical!, baseBoardBody3d: [...ESP32.mechanical!.baseBoardBody3d!, chip] };
    const board = { ...ESP32, mechanical };
    // Below the PCB alone there would be room for it
    const doc = withPart(carrier(), 'Terminal_5.08mm_2P', MIDDLE, { id: 'j9', refDes: 'J9' });
    const height = Math.max(...stackOf(ESP32, doc).scene.solids.filter((o) => o.ownerId === 'j9').map((o) => o.z1Um));
    expect([height > 9_000, height < 10_500], String(height)).toEqual([true, true]);
    expect(under(doc)).toEqual([]);
    expect(findingsOf(stackOf(board, doc))).toEqual([expect.objectContaining({ severity: 'error', bodyBId: 'base_body_2', gapUm: 9_000 - height })]);
  });
});

describe('#159 breakout modules below the DevKit', () => {
  it('measures up to the pins that stick out of the module board, and says when soldering it in would do', () => {
    const [issue, ...rest] = under(withModule('bmp280', 'socket-on-shield', MIDDLE));
    expect(rest).toEqual([]);
    // Socket 8.5 + plastic 2.54 + pin 3.3 mm
    expect(issue).toMatchObject({ severity: 'error', gapUm: -3_340 });
    expect(issue.message).toBe(
      'M1 (BMP280) needs 3.34 mm more room below the ESP32-S3 DevKit. Move M1 beside that board or solder it directly without the socket.'
    );
    expect(under(withModule('bmp280', 'solder-on-shield', MIDDLE))).toEqual([]);
    expect(under(withModule('ld2450', 'socket-on-shield', MIDDLE, 90)), 'the 2 mm header is low enough').toEqual([]);
  });

  it('suggests only what works: soldering not where it is still too tall or on the sockets of the DevKit, and no place that is too narrow', () => {
    const advice = (id: string, mode: ShieldModuleMountMode, at: PointUm, preset: string = CARRIERS[0]): string =>
      under(withModule(id, mode, at, 0, carrier(preset)))[0].message.split('DevKit. ')[1];
    expect(advice('mq135', 'socket-on-shield', MIDDLE)).toBe('Move M1 beside that board.');
    expect(advice('gy302', 'socket-on-shield', { xUm: 17_780, yUm: 40_640 }), 'across a socket strip').toBe('Move M1 beside that board.');
    expect(advice('gy302', 'socket-on-shield', MIDDLE)).toBe('Move M1 beside that board or solder it directly without the socket.');
    expect(advice('bmp280', 'cable-breakout', MIDDLE)).toBe('Move M1 beside that board.');
    // 27.3 × 27.8 mm, and there are 22.3 mm beside the DevKit
    expect(advice('oled-ssd1306', 'socket-on-shield', MIDDLE)).toBe('Connect M1 by cable beside that board.');
    // The compact carrier has 4.8 mm there
    expect(advice('gy302', 'socket-on-shield', MIDDLE, CARRIERS[1])).toBe('Solder M1 directly without the socket or connect it by cable beside that board.');
    expect(advice('bmp280', 'cable-breakout', MIDDLE, CARRIERS[1])).toBe('Move M1 beside that board.');
  });

  it('a sensor that reaches over the DevKit from beside does not go through it, in the check and in the section', () => {
    // Upright, turned to look over the DevKit: its board stands beside, the two cans begin above the DevKit
    const beside = withModule('hc-sr04', 'socket-on-shield', { xUm: -5_000, yUm: 45_000 }, 90);
    const stack = stackOf(ESP32, beside);
    const id = moduleOf(beside, 'hc-sr04').id;
    const over = stack.scene.solids.filter((o) => o.ownerId === id && solidBoundsUm(o).maxX > DEVKIT.minX + 500);
    expect(over.length).toBeGreaterThan(0);
    expect(Math.min(...over.map((o) => o.z0Um))).toBeGreaterThan(TOP);
    expect(findingsOf(stack)).toEqual([]);
    expect(findHeadroomSpots(stack.scene, 2_500)).toEqual([]);
    const map = buildAirGapMap(stack.scene);
    const gaps = Array.from({ length: map.rows * map.columns }, (_, i) => gapAtCellUm(map, i % map.columns, Math.floor(i / map.columns)));
    expect(Math.min(...gaps)).toBeGreaterThan(0);
    // Through one of the cans
    const can = over.map(solidBoundsUm)[0];
    const place = { xUm: Math.round((DEVKIT.minX + can.maxX) / 2), yUm: Math.round((can.minY + can.maxY) / 2) };
    for (const gap of readSection(stack, place)) expect(gap!.gapUm).toBeGreaterThan(0);
    // Further in, its board goes through the DevKit, and then everything on it counts
    const [issue] = under(withModule('hc-sr04', 'socket-on-shield', { xUm: 9_000, yUm: 45_000 }, 90));
    expect(issue.gapUm).toBe(-20_140);
  });
});

describe('#159 coach and section name the same gap', () => {
  const MODULES = CATALOG.components.filter((c) => c.shieldBridge?.physicalMm).map((c) => c.id);
  const PARTS = [RELAY, 'Relay_SPDT_HK4100F', 'C_Elec_D5_RM2.0', 'TO220_Regulator_Vert', 'R_Axial_RM10.16', 'DIP8_Socket', 'Diode_DO41', 'LED_D5mm'];
  const MODES: ShieldModuleMountMode[] = ['socket-on-shield', 'solder-on-shield', 'cable-breakout'];

  /** A single part anywhere on the carrier, modules in every mount mode, at right and at odd angles. */
  function randomDoc(rnd: () => number): ShieldDocument {
    const pick = <T,>(list: ReadonlyArray<T>): T => list[Math.floor(rnd() * list.length)];
    const at = { xUm: Math.round(-14_000 + rnd() * 54_000), yUm: Math.round(-1_000 + rnd() * 72_000) };
    const rotationDeg = rnd() < 0.8 ? pick([0, 90, 180, 270]) : Math.round(rnd() * 360);
    if (rnd() < 0.3) return withPart(carrier(pick(CARRIERS)), pick(PARTS), at, { id: 'x1', rotationDeg });
    return withModule(pick(MODULES), pick(MODES), at, rotationDeg, carrier(pick(CARRIERS)));
  }

  /** Room above a part from formulas of its own: columns through the points of a grid, down from the DevKit. */
  function sampleGap(own: ReadonlyArray<ShieldSolid>, stepUm: number): number {
    const b = own.map(solidBoundsUm).reduce((p, q) => ({ minX: Math.min(p.minX, q.minX), minY: Math.min(p.minY, q.minY), maxX: Math.max(p.maxX, q.maxX), maxY: Math.max(p.maxY, q.maxY) }));
    let worst = Infinity;
    // The corners of the DevKit are round (1.5 mm), so the samples keep away from them
    const inCorner = (x: number, y: number): boolean => Math.min(x, DEVKIT.maxX - x) < 1_500 && Math.min(y, DEVKIT.maxY - y) < 1_500;
    for (let x = Math.max(b.minX, DEVKIT.minX) + 10; x < Math.min(b.maxX, DEVKIT.maxX); x += stepUm) {
      for (let y = Math.max(b.minY, DEVKIT.minY) + 10; y < Math.min(b.maxY, DEVKIT.maxY); y += stepUm) {
        if (inCorner(x, y)) continue;
        const here = own.filter((o) => {
          const p = solidBoundsUm(o);
          return x > p.minX && x < p.maxX && y > p.minY && y < p.maxY && [0.02, 0.5, 0.98].some((k) => depthInside(o, x, y, o.z0Um + k * (o.z1Um - o.z0Um)) > 0);
        });
        if (!here.some((o) => o.z0Um < TOP)) continue;
        for (const o of here) {
          // The top of a round part at this place, by halving
          let [lo, hi] = [(o.z0Um + o.z1Um) / 2, o.z1Um];
          if (depthInside(o, x, y, lo) <= 0) lo = o.z0Um;
          for (let i = 0; i < 12; i++) {
            const z = (lo + hi) / 2;
            if (depthInside(o, x, y, z) > 0) lo = z;
            else hi = z;
          }
          worst = Math.min(worst, UNDERSIDE - hi);
        }
      }
    }
    return worst;
  }

  it('250 random parts: the finding, the list, both cuts through its place and columns of points agree', { timeout: 30_000 }, () => {
    const rnd = makeRandom(159);
    const seen = { found: 0, free: 0, nearTheEdge: 0 };
    for (let i = 0; i < 250; i++) {
      const doc = randomDoc(rnd);
      const stack = stackOf(ESP32, doc);
      const part = doc.parts.find((p) => p.id === 'x1' || p.role === 'module-bridge')!;
      const label = `${i}: ${part.footprintId} at ${part.xUm}, ${part.yUm}, ${part.rotationDeg}°`;
      const issues = findingsOf(stack);
      const own = stack.scene.solids.filter((o) => o.ownerId === part.id && o.kind !== 'copper' && o.kind !== 'plating' && o.kind !== 'fill');
      const sampled = sampleGap(own, 400);
      // On a socket strip only that is reported, unless the part goes through the DevKit as well (#167)
      if (issues.length === 0 && stack.assembly.collisions.some((c) => c.bodyBId.startsWith('basehdr_'))) {
        expect(sampled, label).toBeGreaterThanOrEqual(0);
        continue;
      }
      if (issues.length === 0) {
        expect(sampled, label).toBeGreaterThanOrEqual(499);
        seen.free++;
        continue;
      }
      seen.found++;
      expect(issues.length, label).toBe(1);
      const [issue] = issues;
      const place = { xUm: issue.xUm!, yUm: issue.yUm! };
      // Nothing that the samples see is higher
      expect(issue.gapUm!, label).toBeLessThanOrEqual(sampled + 1);
      if (sampled > issue.gapUm! + 1) seen.nearTheEdge++;
      const [spot] = findHeadroomSpots(stack.scene, 2_500);
      expect([spot.lower.ownerId, Math.round(spot.gapUm), spot.xUm, spot.yUm], label).toEqual([part.id, issue.gapUm, place.xUm, place.yUm]);
      for (const gap of readSection(stack, place)) {
        expect(gap?.lower.ownerId, label).toBe(part.id);
        expect(Math.abs(gap!.gapUm - issue.gapUm!), `${label}: coach ${issue.gapUm}, section ${gap!.gapUm}`).toBeLessThanOrEqual(10);
      }
    }
    expect(seen.found).toBeGreaterThan(60);
    expect(seen.free).toBeGreaterThan(60);
  });

  it('two parts at the same place are both in the list, and the coach names both', () => {
    const doc = withBlock(withBlock(carrier(), 'B1', MIDDLE, cube(12_000)), 'B2', MIDDLE, cube(13_000));
    const stack = stackOf(ESP32, doc);
    // As the view lists them
    const { spots } = buildCutModel({ board: ESP32, doc, assembly: stack.assembly, pours: [], pads: resolveAllPads(doc) });
    const listed = spots.map((s) => [s.lower.ownerId, Math.round(s.gapUm)]);
    expect(listed).toEqual([['b2', -2_000], ['b1', -1_000]]);
    expect(findingsOf(stack).map((c) => [c.bodyAId, c.gapUm]).sort()).toEqual([...listed].sort());
  });

  it('the coach names the board, and leaves the words for a plug-in Shield as they were', () => {
    const titles = (doc: ShieldDocument, board = ESP32): string[][] =>
      runShieldPreflightCheck(doc, board).issues.filter((i) => i.category === 'mechanics').map((i) => [i.code, i.severity, i.title]);
    expect(titles(withRelay(MIDDLE))).toEqual([['MECH_HEADROOM', 'error', 'No room below the ESP32-S3 DevKit']]);
    expect(titles(withPart(carrier(), 'C_Elec_D5_RM2.0', MIDDLE))).toEqual([['MECH_HEADROOM', 'warning', 'Little air below the ESP32-S3 DevKit']]);
    const onKcomp = withPart(createShieldFromBoard(KCOMP), RELAY, { xUm: 45_000, yUm: 35_000 }, { side: 'bottom' });
    expect(titles(onKcomp, KCOMP)).toContainEqual(['MECH_LEAD_CLEARANCE', 'error', 'No room below the Shield']);
  });
});

describe('#159 automatic placement', () => {
  const boundsOf = (p: PlacedShieldPart) => getPartCourtyardBoundsUm(p, getFootprintDef(p.footprintId));
  const isBeside = (p: PlacedShieldPart): boolean => boundsOf(p).maxX < DEVKIT.minX || boundsOf(p).minX > DEVKIT.maxX;

  it('puts a new module that is too tall beside the DevKit, turned when it only fits that way, looking outwards', () => {
    const doc = sync(['hc-sr04', 'rf433-tx'], carrier());
    expect(under(doc)).toEqual([]);
    const [sonar, radio] = [moduleOf(doc, 'hc-sr04'), moduleOf(doc, 'rf433-tx')];
    expect([isBeside(sonar), isBeside(radio)]).toEqual([true, true]);
    for (const p of [sonar, radio]) expect(p.rotationDeg, p.valueLabel).toBe(boundsOf(p).maxX < 0 ? 270 : 90);
    const [a, b] = [boundsOf(sonar), boundsOf(radio)];
    expect(a.maxX < b.minX || b.maxX < a.minX || a.maxY < b.minY || b.maxY < a.minY, 'not over each other').toBe(true);
  });

  it('leaves low modules below the DevKit, and what does not fit beside it stays with its finding', () => {
    // Straight it would lie across the socket strips, so it is turned (#166)
    const narrow = sync(['ld2450'], carrier(CARRIERS[1]));
    const low = moduleOf(narrow, 'ld2450');
    expect([low.rotationDeg, isBeside(low), under(narrow)]).toEqual([90, false, []]);
    const wide = sync(['oled-ssd1306'], carrier());
    expect(under(wide).map((c) => c.bodyAId)).toEqual([moduleOf(wide, 'oled-ssd1306').id]);
    // The compact carrier has 4.8 mm beside the DevKit
    const compact = sync(['bmp280'], carrier(CARRIERS[1]));
    expect(under(compact).map((c) => c.severity)).toEqual(['error']);
  });

  it('never moves what is placed already, however tall it is', () => {
    const before = withModule('hc-sr04', 'socket-on-shield', MIDDLE, 90);
    const after = sync(['hc-sr04', 'bmp280', 'gy302'], before);
    expect(moduleOf(after, 'hc-sr04')).toMatchObject({ ...MIDDLE, rotationDeg: 90 });
    expect(sync(['hc-sr04', 'bmp280', 'gy302'], after).parts).toEqual(after.parts);
  });

  it('changes nothing on the K-Comp V2, where the Shield lies on top', () => {
    const doc = sync(['hc-sr04', 'oled-ssd1306', 'mq135'], createShieldFromBoard(KCOMP), KCOMP);
    expect(doc.parts.filter((p) => p.role === 'module-bridge').map((p) => p.rotationDeg)).toEqual([0, 0, 0]);
    expect(BOARDS['kcomp-v2']).toBe(KCOMP);
  });
});
