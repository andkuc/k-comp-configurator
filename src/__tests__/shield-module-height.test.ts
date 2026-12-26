// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #174: The Height of a Module Without a Pin Table: the Same in Section, Side View, 3D View & Coach, on a Socket and Soldered In
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CATALOG } from '../catalog';
import { syncHardwareAndCircuitToShield } from '../core/circuit';
import {
  computeGapAlongCut,
  computeSection,
  computeSideView,
  createShieldFromBoard,
  findHeadroomSpots,
  getFootprintDef,
  getPartCourtyardBoundsUm,
  makeCutLine,
  modulePcbBottomMm,
  moduleTopBlockUm,
  unionBoundsUm,
  type ShieldSolid
} from '../core/shield';
import type { AssemblyCollisionIssue, BoardProfile, ModulePhysicalGeometrySpec, PlacedShieldPart, PointUm, ShieldDocument, ShieldModuleMountMode } from '../types';
import { buildSyncedModule3D } from '../workspaces/views/shield/viewer3d/module-meshes';
import { ANY_MODE_CATALOG, ESP32, KCOMP, stackOf, type TestStack } from './helpers/section-scenes';

const SERVO = 'sg90-180';
const [WING, COMPACT] = ['wing-carrier-70x76', 'compact-carrier-35x72'];
const SOCKET = 'socket-on-shield';
const SOLDER = 'solder-on-shield';
/** 29 mm on the socket of 8.5 mm. */
const HEIGHT_UM = { [SOCKET]: 29_000, [SOLDER]: 20_500 } as const;
type Mounted = keyof typeof HEIGHT_UM;
/** Room below the DevKit on a carrier, and below a plug-in Shield. */
const ROOM_UM = 11_000;
const DEVKIT = { maxX: 25_400 };

const moduleOf = (doc: ShieldDocument): PlacedShieldPart => doc.parts.find((p) => p.role === 'module-bridge')!;
const change = (doc: ShieldDocument, extra: Partial<PlacedShieldPart>): ShieldDocument => ({
  ...doc,
  parts: doc.parts.map((p) => (p.role === 'module-bridge' ? { ...p, ...extra } : p))
});

/** The module in another mount mode, as the button in the inspector does it. */
function inMode(board: BoardProfile, doc: ShieldDocument, id: string, moduleBridgeMode?: ShieldModuleMountMode): ShieldDocument {
  const activeModules = [{ instanceId: 'm0', compId: id, i2cHeader: null, pinMap: {}, customPos: null, rotation: 0 }];
  const existingShield = moduleBridgeMode ? change(doc, { moduleBridgeMode }) : doc;
  return syncHardwareAndCircuitToShield({ board, catalog: ANY_MODE_CATALOG, activeModules, circuit: null, existingShield }).doc;
}

/** One module in this mode with the middle of its courtyard at this place. */
function mounted(board: BoardProfile, preset: string | undefined, id: string, mode: ShieldModuleMountMode, at: PointUm, rotationDeg = 0, side: PlacedShieldPart['side'] = 'top'): ShieldDocument {
  const doc = inMode(board, inMode(board, createShieldFromBoard(board, preset), id), id, mode);
  const b = getPartCourtyardBoundsUm({ ...moduleOf(doc), xUm: 0, yUm: 0, rotationDeg, side });
  return change(doc, { xUm: at.xUm - Math.round((b.minX + b.maxX) / 2), yUm: at.yUm - Math.round((b.minY + b.maxY) / 2), rotationDeg, side });
}

const ownSolids = ({ doc, scene }: TestStack): ShieldSolid[] =>
  scene.solids.filter((o) => o.ownerId === moduleOf(doc).id && !['copper', 'plating', 'fill'].includes(o.kind));
const issuesOf = ({ doc, assembly }: TestStack): AssemblyCollisionIssue[] => assembly.collisions.filter((c) => c.bodyAId === moduleOf(doc).id);

/** How far the module reaches away from its side of the Shield in each view (µm). */
function heightsOf(stack: TestStack): Record<'section' | 'sideView' | 'view3d' | 'assembly', number> {
  const { doc, scene, assembly } = stack;
  const part = moduleOf(doc);
  const [bottom, top] = [scene.upperBottomUm, scene.upperTopUm];
  const reach = (z0: number, z1: number): number => Math.round(part.side === 'top' ? z1 - top : bottom - z0);
  const reachOf = (list: ReadonlyArray<{ readonly z0Um: number; readonly z1Um: number }>): number => reach(Math.min(...list.map((o) => o.z0Um)), Math.max(...list.map((o) => o.z1Um)));
  const group = buildSyncedModule3D(part, getFootprintDef(part.footprintId)!, CATALOG.components.find((c) => c.id === part.sourceModuleCompId), null, top / 1000, bottom / 1000, 0, 0, false);
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group);
  const { minZ, maxZ } = assembly.bodies.find((b) => b.id === part.id)!.aabbUm;
  return {
    section: reachOf(ownSolids(stack)),
    sideView: reachOf(computeSideView(scene.solids, 'x', [-1e9, 1e9]).filter((s) => s.solid.ownerId === part.id && s.solid.kind !== 'joint' && s.solid.kind !== 'contact')),
    view3d: reach(box.min.y * 1000, box.max.y * 1000),
    assembly: reach(minZ, maxZ)
  };
}

describe('#174 one height in every view', () => {
  it.each([SOCKET, SOLDER] as Mounted[])('the servo, %s, on both sides of the Shield', (mode) => {
    const h = HEIGHT_UM[mode];
    for (const side of ['top', 'bottom'] as const) {
      expect(heightsOf(stackOf(KCOMP, mounted(KCOMP, undefined, SERVO, mode, { xUm: 40_000, yUm: 34_000 }, 0, side))), side).toEqual({ section: h, sideView: h, view3d: h, assembly: h });
    }
  });

  it('its case is one block on the PCB, with the same outline', () => {
    const own = ownSolids(stackOf(KCOMP, mounted(KCOMP, undefined, SERVO, SOCKET, { xUm: 40_000, yUm: 34_000 }, 90)));
    const [pcb, ...pcbs] = own.filter((o) => o.kind === 'module-board');
    const [block, ...blocks] = own.filter((o) => o.kind === 'body');
    expect([pcbs, blocks]).toEqual([[], []]);
    expect(pcb.z1Um - pcb.z0Um).toBe(1_600);
    expect(block.z0Um).toBe(pcb.z1Um);
    const outline = unionBoundsUm([block]);
    expect(outline).toEqual(unionBoundsUm([pcb]));
    expect([outline.maxX - outline.minX, outline.maxY - outline.minY], 'turned with its part').toEqual([12_200, 23_000]);
  });

  it('no other module has more height in its data than the section draws', () => {
    const drawn = CATALOG.components.flatMap((c) => {
      if (c.pins.length === 0 || c.onboardWirelessSlot) return [];
      const stack = stackOf(KCOMP, mounted(KCOMP, undefined, c.id, SOCKET, { xUm: 40_000, yUm: 34_000 }));
      const phys = c.shieldBridge?.physicalMm;
      // A pin table comes with measured bodies, their sum is up to 0.3 mm below the data (#116)
      expect(heightsOf(stack).section, c.id).toBeGreaterThanOrEqual(1000 * (phys?.maxHeightMm ?? 0) - 300);
      return moduleTopBlockUm(phys) > 0 ? [c.id] : [];
    });
    expect(drawn).toEqual([SERVO]);
  });

  it('the block is what the data has above the PCB; without one the body of a module ends with its PCB (#176)', () => {
    const phys = (extra: Partial<ModulePhysicalGeometrySpec>): ModulePhysicalGeometrySpec => ({ widthMm: 20, heightMm: 10, thicknessMm: 1.6, maxHeightMm: 20, ...extra });
    expect(modulePcbBottomMm(phys({}), false) + 1.6).toBeCloseTo(12.64, 6);
    expect(moduleTopBlockUm(phys({}))).toBe(7_360);
    expect(moduleTopBlockUm(phys({ thicknessMm: 1 }))).toBe(7_960);
    expect(moduleTopBlockUm(phys({ standoffHeightMm: 5 }))).toBe(10_860);
    for (const none of [undefined, phys({ maxHeightMm: 12.64 }), phys({ maxHeightMm: 8 }), phys({ pins: [{ id: 'A', xMm: 0, yMm: 0 }] })]) expect(moduleTopBlockUm(none)).toBe(0);
    for (const id of ['ds18b20', 'led-single', 'push-button', 'soil-moisture', 'sg90-360']) {
      const heightIn = (mode: Mounted): number => heightsOf(stackOf(KCOMP, mounted(KCOMP, undefined, id, mode, { xUm: 40_000, yUm: 34_000 }))).assembly;
      expect([heightIn(SOCKET), heightIn(SOLDER)], id).toEqual([12_640, 4_140]);
    }
  });
});

describe('#174 the servo on a carrier', () => {
  const middle = { xUm: 12_700, yUm: 34_500 };
  /** Half below the DevKit: only the PCB and the case are there, no pin. */
  const atTheEdge = { xUm: 30_000, yUm: 34_500 };

  it.each([WING, COMPACT].flatMap((preset) => ([SOCKET, SOLDER] as Mounted[]).flatMap((mode) => [middle, atTheEdge].map((at) => [preset, mode, at] as const))))(
    '%s, %s at %o: coach, list of tight spots and both cuts name the same missing height',
    (preset, mode, at) => {
      const stack = stackOf(ESP32, mounted(ESP32, preset, SERVO, mode, at));
      const [issue, ...rest] = issuesOf(stack);
      expect(rest).toEqual([]);
      const missing = HEIGHT_UM[mode] - ROOM_UM;
      expect(issue).toMatchObject({ severity: 'error', bodyBId: 'base-board', gapUm: -missing });
      const advice = preset === WING ? 'Move J4 beside that board.' : 'Connect J4 by cable beside that board.';
      expect(issue.message).toBe(`J4 (Servo SG90 (180°)) needs ${(missing / 1000).toFixed(2)} mm more room below the ESP32-S3 DevKit. ${advice}`);
      const { scene } = stack;
      expect(findHeadroomSpots(scene, 2_500).map((s) => [s.lower.ownerId, s.gapUm])).toEqual([[issue.bodyAId, -missing]]);
      const place = { xUm: issue.xUm!, yUm: issue.yUm! };
      const { minX, minY, maxX, maxY } = scene.shieldBoundsUm;
      const cuts = [
        [makeCutLine({ xUm: minX, yUm: place.yUm }, { xUm: maxX, yUm: place.yUm }), place.xUm - minX],
        [makeCutLine({ xUm: place.xUm, yUm: minY }, { xUm: place.xUm, yUm: maxY }), place.yUm - minY]
      ] as const;
      for (const [line, sUm] of cuts) expect(computeGapAlongCut(computeSection(scene.solids, line), scene, sUm)?.gapUm).toBe(-missing);
    }
  );

  /** True when the module, straight or turned, has no finding in the middle of the room between the DevKit and the edge of the carrier. */
  function hasPlaceBeside(doc: ShieldDocument): boolean {
    return [0, 90].some((rotationDeg) => {
      const from = DEVKIT.maxX;
      const to = stackOf(ESP32, doc).scene.shieldBoundsUm.maxX;
      const own = unionBoundsUm(ownSolids(stackOf(ESP32, change(doc, { xUm: 0, yUm: 34_500, rotationDeg }))));
      if (own.maxX - own.minX > to - from) return false;
      const stack = stackOf(ESP32, change(doc, { xUm: Math.round((from + to - own.minX - own.maxX) / 2), yUm: 34_500, rotationDeg }));
      expect(unionBoundsUm(ownSolids(stack)).minX).toBeGreaterThanOrEqual(from);
      return issuesOf(stack).length === 0;
    });
  }

  it('the advice works: beside the DevKit on the wide carrier, by cable on the narrow one, and nothing else would', () => {
    for (const mode of [SOCKET, SOLDER] as Mounted[]) {
      expect(hasPlaceBeside(mounted(ESP32, WING, SERVO, mode, middle)), `${WING}, ${mode}`).toBe(true);
      expect(hasPlaceBeside(mounted(ESP32, COMPACT, SERVO, mode, middle)), `${COMPACT}, ${mode}`).toBe(false);
    }
    const byCable = inMode(ESP32, mounted(ESP32, COMPACT, SERVO, SOCKET, middle), SERVO, 'cable-breakout');
    expect(moduleOf(byCable).moduleBridgeMode).toBe('cable-breakout');
    expect(hasPlaceBeside(byCable)).toBe(true);
  });
});

describe('#174 the servo on the bottom side of a plug-in Shield', () => {
  it.each([SOCKET, SOLDER] as Mounted[])('%s: coach and section name the same missing height, and on top there is room', (mode) => {
    for (const at of [{ xUm: 40_000, yUm: 34_000 }, { xUm: 28_000, yUm: 44_790 }, { xUm: 61_000, yUm: 45_000 }]) {
      const doc = mounted(KCOMP, 'compact-header', SERVO, mode, at, 0, 'bottom');
      const stack = stackOf(KCOMP, doc);
      const missing = HEIGHT_UM[mode] - ROOM_UM;
      // Heights count from the top of the base board
      expect(Math.min(...ownSolids(stack).map((o) => o.z0Um))).toBe(-missing);
      const found = issuesOf(stack).filter((c) => c.gapUm !== undefined);
      expect(found.map((c) => [c.severity, c.bodyBId, c.gapUm])).toEqual([['error', 'base-board', -missing]]);
      expect(found[0].message).toBe(`J1 on the bottom side needs ${(missing / 1000).toFixed(2)} mm more room above the board below. Place J1 on top. Heights are model values.`);
      expect(issuesOf(stackOf(KCOMP, change(doc, { side: 'top' })))).toEqual([]);
    }
  });

  it('a soldered module without a height in its data counts with the PCB that the section draws (#176)', () => {
    // Beside the PCB of the joystick, and a little lower than the PCB of the module
    const stack = stackOf(KCOMP, mounted(KCOMP, 'full-cutout', 'cardkb', SOLDER, { xUm: 11_250, yUm: 70_000 }, 270, 'bottom'));
    const pcb = ownSolids(stack).find((o) => o.kind === 'module-board')!;
    expect(stack.scene.upperBottomUm - pcb.z0Um).toBe(4_140);
    expect(issuesOf(stack).filter((c) => c.message.includes('Joystick')).map((c) => [c.severity, c.gapUm])).toEqual([['warning', 494]]);
  });
});
