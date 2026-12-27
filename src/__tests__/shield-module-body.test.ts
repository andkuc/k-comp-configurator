// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #176 & #177: One Body for a Module Without a Pin Table in 2D, Section, 3D View & Coach, and the Room Below Its PCB
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CATALOG } from '../catalog';
import {
  createShieldFromBoard,
  getFootprintDef,
  getStandingBodyRectsUm,
  moduleMountModes,
  resolveAllPads,
  sharedPlace,
  solidBoundsUm,
  solidsByPart,
  transformLocalToWorldUm,
  unionBoundsUm,
  type ShieldSolid
} from '../core/shield';
import type { AssemblyCollisionIssue, PlacedShieldPart, PointUm, ShieldDocument, ShieldModuleMountMode } from '../types';
import { buildSyncedModule3D } from '../workspaces/views/shield/viewer3d/module-meshes';
import { makeRandom } from './helpers/section-oracle';
import { KCOMP, stackOf, withModules, withPart, type TestStack } from './helpers/section-scenes';

const [SOCKET, SOLDER] = ['socket-on-shield', 'solder-on-shield'] as const;
const MODES = [SOCKET, SOLDER] as const;
const SIDES = ['top', 'bottom'] as const;
const AT = { xUm: 40_000, yUm: 34_000 };
const RESISTOR = 'R_Axial_RM10.16';
/** Height of the PCB above the Shield, and the room below it that is left beside the header. */
const PCB_UM = { [SOCKET]: [11_040, 12_640], [SOLDER]: [2_540, 4_140] } as const;

/** Every module that can be on a Shield (#175); `withModules` gives each of them all mount modes. */
const usable = CATALOG.components.filter((c) => moduleMountModes(c).length > 0);
/** Some of them have no `shieldBridge` at all, so the pins decide. */
const WITHOUT_PIN_TABLE = usable.filter((c) => !c.shieldBridge?.physicalMm?.pins?.length).map((c) => c.id);

const bare = (): ShieldDocument => createShieldFromBoard(KCOMP, 'compact-header');
const moduleOf = (doc: ShieldDocument): PlacedShieldPart => doc.parts.find((p) => p.role === 'module-bridge')!;
const onShield = (id: string, mode: ShieldModuleMountMode, at: PointUm = AT, rotationDeg = 0, side: PlacedShieldPart['side'] = 'top'): ShieldDocument =>
  withModules(KCOMP, bare(), [{ id, pinMap: {}, mode, at, rotationDeg, side }]);
const change = (doc: ShieldDocument, extra: Partial<PlacedShieldPart>): ShieldDocument => ({
  ...doc,
  parts: doc.parts.map((p) => (p.role === 'module-bridge' ? { ...p, ...extra } : p))
});

const bothSides = (doc: ShieldDocument): Array<[PlacedShieldPart['side'], ShieldDocument]> => SIDES.map((side) => [side, change(doc, { side })]);

type Box = readonly [minX: number, maxX: number, minY: number, maxY: number, minZ: number, maxZ: number];
const rounded = (b: ReadonlyArray<number>): number[] => b.map((v) => Math.round(v) + 0);

function boxOfMesh(mesh: THREE.Object3D): Box {
  const { min, max } = new THREE.Box3().setFromObject(mesh);
  return [min.x * 1000, max.x * 1000, min.z * 1000, max.z * 1000, min.y * 1000, max.y * 1000];
}
function boxOfSolids(list: ReadonlyArray<ShieldSolid>): Box {
  const { minX, maxX, minY, maxY } = unionBoundsUm(list);
  return [minX, maxX, minY, maxY, Math.min(...list.map((o) => o.z0Um)), Math.max(...list.map((o) => o.z1Um))];
}

/** Bodies (PCB first) and pins of the module as the 3D view draws them. */
function in3D({ doc, scene }: TestStack): { readonly bodies: Box[]; readonly pinsAt: PointUm[] } {
  const part = moduleOf(doc);
  const def = CATALOG.components.find((c) => c.id === part.sourceModuleCompId);
  const group = buildSyncedModule3D(part, getFootprintDef(part.footprintId)!, def, null, scene.upperTopUm / 1000, scene.upperBottomUm / 1000, 0, 0, false);
  group.updateMatrixWorld(true);
  const pinsAt = new Map<string, PointUm>();
  const matrix = new THREE.Matrix4();
  for (const mesh of group.children.filter((c): c is THREE.InstancedMesh => (c as THREE.InstancedMesh).isInstancedMesh)) {
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix);
      const p = new THREE.Vector3().setFromMatrixPosition(matrix).applyMatrix4(mesh.matrixWorld);
      const at = { xUm: Math.round(p.x * 1000) + 0, yUm: Math.round(p.z * 1000) + 0 };
      pinsAt.set(`${at.xUm},${at.yUm}`, at);
    }
  }
  return { bodies: group.children.filter((c) => !(c as THREE.InstancedMesh).isInstancedMesh).map(boxOfMesh), pinsAt: [...pinsAt.values()] };
}

const middleOf = (values: ReadonlyArray<number>): number => (Math.min(...values) + Math.max(...values)) / 2;
/** The same places in both lists, up to the rounding to whole micrometres. */
function expectSamePlaces(some: ReadonlyArray<PointUm>, others: ReadonlyArray<PointUm>, label: string): void {
  for (const [from, to] of [[some, others], [others, some]]) {
    for (const p of from) expect(Math.min(...to.map((q) => Math.hypot(p.xUm - q.xUm, p.yUm - q.yUm))), label).toBeLessThan(2);
  }
}

describe('#177 PCB, block and pins are at one place in every view', () => {
  it('there are 13 such modules, only 4 of them have measures', () => {
    expect(WITHOUT_PIN_TABLE).toHaveLength(13);
    expect(WITHOUT_PIN_TABLE.filter((id) => CATALOG.components.find((c) => c.id === id)!.shieldBridge?.physicalMm).sort()).toEqual(['ds18b20', 'led-single', 'push-button', 'sg90-180']);
  });

  it.each(WITHOUT_PIN_TABLE)('%s: 2D, section and 3D, turned and on both sides', (id) => {
    for (const mode of MODES) {
      const start = onShield(id, mode);
      for (const side of SIDES) for (const rotationDeg of [0, 90, 180, 270, 37]) {
        const label = `${mode}, ${side}, ${rotationDeg}°`;
        const stack = stackOf(KCOMP, change(start, { side, rotationDeg }));
        const part = moduleOf(stack.doc);
        const own = solidsByPart(stack.scene).get(part.id)!;
        const bodies = own.filter((o) => o.kind === 'module-board' || o.kind === 'body');
        const view = in3D(stack);

        // 2D: the outline in the silkscreen is the PCB, and its middle the middle of the pads
        const [rect] = getFootprintDef(part.footprintId)!.silkscreen;
        if (rect.kind !== 'rect') throw new Error(label);
        const corners = [0, 1].flatMap((i) => [0, 1].map((j) => transformLocalToWorldUm(rect.xUm + i * rect.widthUm, rect.yUm + j * rect.heightUm, part)));
        const [xs, ys] = [corners.map((c) => c.xUm), corners.map((c) => c.yUm)];
        const pads = resolveAllPads(stack.doc).filter((p) => p.partId === part.id);
        expect(Math.hypot(middleOf(xs) - middleOf(pads.map((p) => p.xUm)), middleOf(ys) - middleOf(pads.map((p) => p.yUm))), label).toBeLessThan(2);

        // Section: PCB and block have this outline, turned with the module (#188), and stand on each other
        for (const o of bodies) {
          if (rotationDeg % 90) expectSamePlaces(o.shape === 'plate' ? o.rings[0] : [], corners, label);
          else expect(rounded(boxOfSolids([o]).slice(0, 4)), label).toEqual([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]);
        }
        const face = side === 'top' ? stack.scene.upperTopUm : stack.scene.upperBottomUm;
        const heights = [bodies[0].z0Um, bodies[0].z1Um].map((z) => Math.abs(z - face)).sort((a, b) => a - b);
        expect(heights, label).toEqual(PCB_UM[mode]);

        // 3D: the same bodies in the same order, and in both views the header on the pads
        expect(view.bodies.length, label).toBe(bodies.length);
        view.bodies.forEach((box, i) => boxOfSolids([bodies[i]]).forEach((v, k) => expect(Math.abs(box[k] - v), `${label}, body ${i}, side ${k}`).toBeLessThan(2)));
        expectSamePlaces(view.pinsAt, pads, label);
        const plastic = own.filter((o) => o.kind === 'housing').map(solidBoundsUm);
        expectSamePlaces(plastic.map((b) => ({ xUm: (b.minX + b.maxX) / 2, yUm: (b.minY + b.maxY) / 2 })), pads, label);
      }
    }
  });

  it('all pins of a module with measures are on its PCB', () => {
    for (const id of ['ds18b20', 'led-single', 'push-button', 'sg90-180']) {
      const { bodies, pinsAt } = in3D(stackOf(KCOMP, onShield(id, SOCKET)));
      for (const p of pinsAt) expect(p.xUm > bodies[0][0] && p.xUm < bodies[0][1] && p.yUm > bodies[0][2] && p.yUm < bodies[0][3], id).toBe(true);
    }
  });
});

describe('#176 one height for coach, section and 3D view', () => {
  it.each(MODES)('%s: the body that the coach takes is what the other two draw, for every module of the catalog', (mode) => {
    for (const { id } of usable) for (const [side, doc] of bothSides(onShield(id, mode))) {
      const stack = stackOf(KCOMP, doc);
      const { minX, maxX, minY, maxY, minZ, maxZ } = stack.assembly.bodies.find((b) => b.id === moduleOf(stack.doc).id)!.aabbUm;
      const drawn = solidsByPart(stack.scene).get(moduleOf(stack.doc).id)!.filter((o) => o.kind === 'module-board' || o.kind === 'body');
      const label = `${id}, ${side}`;
      expect(rounded(boxOfSolids(drawn)), label).toEqual([minX, maxX, minY, maxY, minZ, maxZ]);
      const view = in3D(stack).bodies;
      const [lowest, highest] = [Math.min(...view.map((b) => b[4])), Math.max(...view.map((b) => b[5]))];
      // Bodies thinner than 0.3 mm are drawn with 0.3 mm in the 3D view
      expect(Math.max(Math.abs(lowest - minZ), Math.abs(highest - maxZ)), label).toBeLessThan(300);
    }
  });
});

/** The finding that two parts of the Shield are in each other. */
const overlapsOf = ({ assembly }: TestStack): AssemblyCollisionIssue[] => assembly.collisions.filter((c) => c.message.includes('overlaps 3D envelope'));

describe('#176 the room below the PCB of a module', () => {
  it.each((['cardkb', 'ds18b20', 'oled-ssd1306'] as const).flatMap((id) => MODES.flatMap((mode) => SIDES.map((side) => [id, mode, side] as const))))(
    '%s, %s, %s: a flat part beside the header is no overlap, one in the header is',
    (id, mode, side) => {
      const doc = onShield(id, mode, AT, 0, side);
      const own = solidsByPart(stackOf(KCOMP, doc).scene).get('mod_m0')!;
      const header = unionBoundsUm(own.filter((o) => o.kind === 'housing').slice(0, 1));
      const pcb = unionBoundsUm(own.filter((o) => o.kind === 'module-board'));
      // An SMD resistor, 2.0 x 1.2 mm and 0.6 mm high
      const at = (yUm: number): AssemblyCollisionIssue[] => overlapsOf(stackOf(KCOMP, withPart(doc, 'R_SMD_0805', { xUm: Math.round((header.minX + header.maxX) / 2), yUm }, { id: 'r1', refDes: 'R1', side })));
      const free = Math.round(header.maxY) + 640;
      expect(free, 'below the PCB').toBeLessThan(pcb.maxY);
      expect(at(free)).toEqual([]);
      const [hit, ...rest] = at(Math.round(header.maxY) - 300);
      expect(rest).toEqual([]);
      expect(hit).toMatchObject({ severity: 'error', bodyAId: 'mod_m0', bodyBId: 'r1' });
      expect(hit.yUm! < header.maxY && hit.yUm! > header.maxY - 1_300, 'the place is in the header').toBe(true);
      expect(hit.overlapVolumeUm3).toBeGreaterThan(0);
    }
  );

  it('a part that is too high for this room still overlaps the PCB', () => {
    // Below a DS18B20, beside its header: there are 11.04 mm on a socket and 2.54 mm soldered in
    const below = (footprintId: string, mode: ShieldModuleMountMode): number =>
      overlapsOf(stackOf(KCOMP, withPart(onShield('ds18b20', mode), footprintId, { xUm: 42_540, yUm: 38_800 }, { id: 'x1', refDes: 'X1' }))).length;
    // 0.6, 4.8 and 15.2 mm high
    expect(['R_SMD_0805', 'Transistor_TO92', 'Relay_SPDT_SRD05V'].map((fp) => [below(fp, SOCKET), below(fp, SOLDER)])).toEqual([[0, 0], [0, 1], [1, 1]]);
  });

  it('two modules: the header of one in the other is an overlap, whichever comes first', () => {
    for (const [socketed, soldered] of [['cardkb', 'ds18b20'], ['ds18b20', 'cardkb'], ['bmp280', 'cardkb'], ['cardkb', 'bmp280']]) {
      // The PCB of the soldered one is in the socket of the other, far below the PCB of that
      const two = [
        { id: socketed, pinMap: {}, mode: SOCKET, at: AT },
        { id: soldered, pinMap: {}, mode: SOLDER, at: { xUm: AT.xUm, yUm: AT.yUm + 2_800 } }
      ];
      for (const modules of [two, [...two].reverse()]) {
        const found = overlapsOf(stackOf(KCOMP, withModules(KCOMP, bare(), modules)));
        expect(found.map((c) => [c.bodyAId, c.bodyBId]), modules.map((m) => m.id).join()).toEqual([['mod_m0', 'mod_m1']]);
      }
    }
  });

  it('160 random pairs: no body in the header or the PCB of a module goes unnoticed, and nothing else is reported', () => {
    const rnd = makeRandom(176);
    const pick = <T,>(list: ReadonlyArray<T>): T => list[Math.floor(rnd() * list.length)];
    const near = (): PointUm => ({ xUm: Math.round(AT.xUm - 8_000 + rnd() * 24_000), yUm: Math.round(AT.yUm - 11_000 + rnd() * 22_000) });
    const seen = { onlyHeader: 0, overlap: 0, free: 0 };
    const modules = ['cardkb', 'sps30', 'ds18b20', 'sg90-180', 'bmp280', 'hc-sr04'].flatMap((id) => MODES.map((mode) => [id, mode, onShield(id, mode)] as const));
    for (let i = 0; i < 160; i++) {
      const [[id, mode, start], side] = [pick(modules), pick(SIDES)];
      const doc = withPart(change(start, { side, rotationDeg: pick([0, 90, 180, 270]) }), pick([RESISTOR, 'R_SMD_0805', 'DIP8_Socket', 'SW_Tactile_6x6mm', 'Pot_Trimmer_RM2.54']), near(), {
        id: 'x1', refDes: 'X1', side, rotationDeg: pick([0, 90, 180, 270])
      });
      const stack = stackOf(KCOMP, doc);
      const solids = solidsByPart(stack.scene);
      const other = solids.get('x1')!.filter((o) => o.kind === 'body');
      const hits = (kinds: ReadonlyArray<string>): boolean => solids.get('mod_m0')!.some((o) => kinds.includes(o.kind) && other.some((b) => sharedPlace(o, b)));
      const [inHeader, inBody] = [hits(['housing']), hits(['module-board', 'body'])];
      const found = overlapsOf(stack).length > 0;
      const label = `${i}: ${id} ${mode} ${side}`;
      if (inHeader || inBody) expect(found, label).toBe(true);
      if (!found) seen.free++;
      else if (inHeader && !inBody) seen.onlyHeader++;
      else seen.overlap++;
      // Between the bodies of an upright module there is room that its envelope does not know
      if (found && id !== 'hc-sr04') expect(inHeader || inBody, label).toBe(true);
    }
    expect(Math.min(seen.onlyHeader, seen.overlap, seen.free), JSON.stringify(seen)).toBeGreaterThan(12);
  });
});

describe('#176 a module on top and the tall components of the base board', () => {
  it('no component in its header or its PCB goes unnoticed, and there is none where nothing is', () => {
    const seen = { onlyHeader: 0, inBody: 0 };
    for (const id of ['ds18b20', 'cardkb', 'bmp280']) for (const mode of MODES) {
      const start = onShield(id, mode);
      // All over the regulators, the joystick and the OLED, which are higher than the Shield
      for (let i = 0; i < 24; i++) {
        const at = { xUm: 14_000 + (i % 6) * 5_300, yUm: 36_000 + Math.floor(i / 6) * 6_700 };
        const stack = stackOf(KCOMP, change(start, { ...at, rotationDeg: (i % 4) * 90 }));
        const own = solidsByPart(stack.scene).get('mod_m0')!;
        const named = new Set(stack.assembly.collisions.filter((c) => c.bodyAId === 'mod_m0' && c.message.includes('collides mechanically')).map((c) => c.bodyBId));
        for (const base of stack.scene.solids.filter((o) => o.board === 'base' && o.kind === 'body')) {
          const hits = (kinds: ReadonlyArray<string>): boolean => own.some((o) => kinds.includes(o.kind) && sharedPlace(o, base));
          const [inHeader, inBody] = [hits(['housing']), hits(['module-board', 'body'])];
          const label = `${id} ${mode} @${at.xUm},${at.yUm}: ${base.ownerId}`;
          // The boxes that the check compares are a little larger than a round component
          if (inHeader || inBody || base.shape === 'box') expect(named.has(base.ownerId), label).toBe(inHeader || inBody);
          if (inHeader && !inBody) seen.onlyHeader++;
          if (inBody) seen.inBody++;
        }
      }
    }
    expect(Math.min(seen.onlyHeader, seen.inBody), JSON.stringify(seen)).toBeGreaterThan(12);
  });
});

describe('#176 a wire via on a milled board', () => {
  it('has room below the PCB of a module, only the header stands on the Shield', () => {
    for (const id of ['cardkb', 'ds18b20', 'bmp280']) for (const mode of MODES) {
      const doc = onShield(id, mode);
      const pads = resolveAllPads(doc).filter((p) => p.partId === 'mod_m0');
      expect(getStandingBodyRectsUm(doc).filter((r) => pads.some((p) => p.xUm > r.minX && p.xUm < r.maxX && p.yUm > r.minY && p.yUm < r.maxY)), `${id}, ${mode}`).toHaveLength(pads.length);
    }
  });
});
