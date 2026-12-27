// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #187 & #188: Parts at Odd Angles Keep Their Own Shape, and Leads & Solder Joints Count Against the Other Parts of the Shield
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CATALOG } from '../catalog';
import {
  collidingBodyIds,
  createShieldFromBoard,
  getFootprintDef,
  runShieldPreflightCheck,
  solidBoundsUm,
  solidOverlap,
  solidsByPart,
  type SectionSolid,
  type ShieldSolid
} from '../core/shield';
import { nearestOnBody, primitiveAabbUm, splitTurn } from '../core/shield/body-geom';
import { groupOf, largestOverlap, overlapBodyOf, type OverlapGroup } from '../core/shield/body-overlap';
import { bodySolid } from '../core/shield/section/solids';
import type { AssemblyCollisionIssue, PlacedBody3d, PlacedShieldPart, ShieldDocument, ShieldModuleMountMode } from '../types';
import { buildSyncedModule3D } from '../workspaces/views/shield/viewer3d/module-meshes';
import { commonDepthUm, depthInside, makeRandom } from './helpers/section-oracle';
import { KCOMP, stackOf, withModules, withPart, type TestStack } from './helpers/section-scenes';

const [SOCKET, SOLDER, CABLE] = ['socket-on-shield', 'solder-on-shield', 'cable-breakout'] as const;
type Place = readonly [xUm: number, yUm: number, rotationDeg?: number, side?: PlacedShieldPart['side']];
const bare = (): ShieldDocument => createShieldFromBoard(KCOMP, 'compact-header');
const mod = (id: string, mode: ShieldModuleMountMode, [xUm, yUm, rotationDeg = 0, side = 'top']: Place) => ({ id, pinMap: {}, mode, at: { xUm, yUm }, rotationDeg, side });
const modules = (...list: ReadonlyArray<ReturnType<typeof mod>>): ShieldDocument => withModules(KCOMP, bare(), list);
const add = (doc: ShieldDocument, footprintId: string, refDes: string, [xUm, yUm, rotationDeg = 0, side = 'top']: Place): ShieldDocument =>
  withPart(doc, footprintId, { xUm, yUm }, { id: refDes.toLowerCase(), refDes, valueLabel: refDes, rotationDeg, side });

/** Findings between two parts of the Shield. */
const BETWEEN = /overlaps 3D envelope|^(Pins|Leads) of|^A solder joint of/;
const between = ({ assembly }: TestStack): AssemblyCollisionIssue[] => assembly.collisions.filter((c) => BETWEEN.test(c.message));
const said = (doc: ShieldDocument): string[] => between(stackOf(KCOMP, doc)).map((c) => `${c.severity}: ${c.message}`);

describe('#188 the shape that two solids share at any angle', () => {
  it('700 random pairs, turned, lying, tapered and upright: exact against a search for the deepest common point', () => {
    const rnd = makeRandom(188);
    const size = (from = 1_000): number => from + Math.round(rnd() * 8_000);
    const place = (): number => Math.round((rnd() - 0.5) * 9_000);
    const any = (): SectionSolid => {
      const [z0Um, xUm, yUm, turnDeg] = [place(), place(), place(), 1 + Math.floor(rnd() * 88)];
      const kind = Math.floor(rnd() * 5);
      const base = { id: 0, z0Um, z1Um: z0Um + size() } as const;
      if (kind === 0) {
        const [w, h, a] = [size() / 2, size() / 2, (turnDeg * Math.PI) / 180];
        const corner = (x: number, y: number) => ({ xUm: xUm + x * Math.cos(a) - y * Math.sin(a), yUm: yUm + x * Math.sin(a) + y * Math.cos(a) });
        return { ...base, shape: 'plate', rings: [[corner(-w, -h), corner(w, -h), corner(w, h), corner(-w, h)]] };
      }
      if (kind === 1) return { ...base, shape: 'box', minX: xUm, minY: yUm, maxX: xUm + size(), maxY: yUm + size() };
      if (kind === 2) return { ...base, shape: 'post', xUm, yUm, radiusUm: size() / 2 };
      const radiusUm = size() / 2;
      if (kind === 3) return { ...base, shape: 'cone', xUm, yUm, radiusUm, tipRadiusUm: radiusUm * rnd(), narrow: rnd() < 0.5 ? 'up' : 'down' };
      const taper = rnd() < 0.3 ? { taper: { tipRadiusUm: radiusUm * rnd(), towards: rnd() < 0.5 ? 1 : -1 } as const } : {};
      return { id: 0, z0Um, z1Um: z0Um + 2 * radiusUm, shape: 'log', axis: rnd() < 0.5 ? 'x' : 'y', turnDeg, xUm, yUm, halfLengthUm: size() / 2, radiusUm, ...taper };
    };
    const seen = { found: 0, free: 0, freeButBoxes: 0 };
    for (let i = 0; i < 700; i++) {
      const [a, b] = [any(), any()];
      const depth = commonDepthUm(a, b);
      const [found, other] = [solidOverlap(a, b, 100), solidOverlap(b, a, 100)];
      const label = `${i}: ${JSON.stringify([a, b])}`;
      expect(Boolean(other), label).toBe(Boolean(found));
      // Half of the 0.1 mm that count as a touch, so in between both answers are right
      if (depth > 52) expect(found, label).not.toBeNull();
      if (depth <= 0) expect(found, label).toBeNull();
      if (!found) {
        seen.free++;
        if (depth !== -1) seen.freeButBoxes++;
        continue;
      }
      seen.found++;
      const middle = Array.from({ length: 41 }, (_, k) => found.z0Um + ((found.z1Um - found.z0Um) * k) / 40);
      expect(Math.max(...middle.map((z) => Math.min(depthInside(a, found.xUm, found.yUm, z), depthInside(b, found.xUm, found.yUm, z)))), label).toBeGreaterThan(-15);
    }
    expect(Math.min(seen.found, seen.free, seen.freeButBoxes), JSON.stringify(seen)).toBeGreaterThan(50);
  });

  it('a turn is quarters, which swap the sides, and a rest that stays with the body', () => {
    expect([0, 90, 180, 270, 360, -90].map((d) => splitTurn(d))).toEqual([false, true, false, true, false, true].map((isSwapped) => ({ isSwapped, turnDeg: 0 })));
    expect([45, 135, 225, -45, 100].map((d) => splitTurn(d))).toEqual([
      { isSwapped: false, turnDeg: 45 }, { isSwapped: true, turnDeg: 45 }, { isSwapped: false, turnDeg: 45 }, { isSwapped: true, turnDeg: 45 }, { isSwapped: true, turnDeg: 10 }
    ]);
    const bar: PlacedBody3d = { shape: 'box', xUm: -5_000, yUm: -1_000, zUm: 0, widthUm: 10_000, depthUm: 2_000, heightUm: 500, turnDeg: 45 };
    expect(primitiveAabbUm(bar)).toEqual({ minX: -4_243, minY: -4_243, maxX: 4_243, maxY: 4_243, minZ: 0, maxZ: 500 });
    const { xUm, yUm } = nearestOnBody(bar, { xUm: 9_000, yUm: 9_000 });
    expect([Math.round(xUm), Math.round(yUm)]).toEqual([3_536, 3_536]);
  });
});

describe('#188 parts at odd angles', () => {
  it('turned bodies may touch by 0.1 mm, just as straight ones', () => {
    const found = [0, 30, 45].map((turnDeg) => {
      const a = (turnDeg * Math.PI) / 180;
      const bar = (aside: number): OverlapGroup => {
        const [x, y] = [-aside * Math.sin(a), aside * Math.cos(a)];
        const [extent, shape] = bodySolid({ shape: 'box', xUm: x - 5_000, yUm: y - 1_000, zUm: 0, widthUm: 10_000, depthUm: 2_000, heightUm: 1_000, turnDeg });
        return groupOf([overlapBodyOf({ id: 0, ...extent, ...shape })]);
      };
      return [1_850, 1_920, 2_050].map((aside) => largestOverlap(bar(0), bar(aside))?.overlapVolumeUm3 ?? null);
    });
    const volume = 150 * 10_000 * 1_000;
    for (const [inside, ...touching] of found) {
      expect(Math.abs(inside! / volume - 1)).toBeLessThan(0.001);
      expect(touching).toEqual([null, null]);
    }
  });

  it('two modules beside each other at 45° have air between them, and closer they do not', () => {
    // 27 mm along the diagonal; the boxes around them share a corner of several millimetres
    const pair = (way: number): string[] => said(modules(mod('bmp280', SOLDER, [30_000, 30_000, 45]), mod('ina219', SOLDER, [30_000 + way, 30_000 + way, 45])));
    const stack = stackOf(KCOMP, modules(mod('bmp280', SOLDER, [30_000, 30_000, 45]), mod('ina219', SOLDER, [46_000, 46_000, 45])));
    const [p, q] = ['mod_m0', 'mod_m1'].map((id) => stack.assembly.bodies.find((b) => b.id === id)!.aabbUm);
    expect(Math.min(p.maxX - q.minX, p.maxY - q.minY)).toBeGreaterThan(2_000);
    expect(pair(16_000)).toEqual([]);
    expect(pair(10_000)).toEqual([expect.stringMatching(/^error: M1 .* overlaps 3D envelope of M2/)]);
  });

  it('the same against the base board, and in the coach', () => {
    const REGULATOR = /LM7805 TO-220/;
    const seen = { inside: 0, onlyBoxes: 0 };
    for (let xUm = 6_000; xUm <= 26_000; xUm += 2_500) for (let yUm = 32_000; yUm <= 47_000; yUm += 3_000) {
      const doc = modules(mod('potentiometer', SOLDER, [xUm, yUm, 45]));
      const { scene } = stackOf(KCOMP, doc);
      const own = solidsByPart(scene).get('mod_m0')!.filter((o) => ['body', 'module-board', 'housing'].includes(o.kind));
      const depths = scene.solids.filter((o) => REGULATOR.test(o.label ?? '')).flatMap((o) => own.map((m) => commonDepthUm({ ...m, holes: undefined }, o)));
      const found = runShieldPreflightCheck(doc, KCOMP).issues.filter((i) => i.code === 'MECH_3D_COLLISION' && REGULATOR.test(i.explanation));
      const depth = Math.max(...depths);
      if (depth > 52) expect(found.map((i) => i.severity), `${xUm}, ${yUm}: ${depth} µm`).toEqual(['error']);
      else if (depth <= 0) expect(found, `${xUm}, ${yUm}`).toEqual([]);
      if (depth > 52) seen.inside++;
      else if (depth <= 0 && depths.some((d) => d !== -1)) seen.onlyBoxes++;
    }
    expect(Math.min(seen.inside, seen.onlyBoxes), JSON.stringify(seen)).toBeGreaterThan(8);
  });

  it('a battery holder keeps the whole room of its tray, and nothing beyond it', () => {
    // Two layers of two cells each, 58 x 32 mm. Below the plate in the middle there is room beside the round cells
    const holder = 'BatteryHolder_AAx4_2x2x1_58000x32000x30000_Wr';
    const at = (aside: number, rotationDeg: number): string[] => {
      const a = (rotationDeg * Math.PI) / 180;
      const place = [Math.round(60_000 - aside * Math.sin(a)), Math.round(60_000 + aside * Math.cos(a)), rotationDeg] as const;
      return said(add(add(bare(), holder, 'BT1', [60_000, 60_000, rotationDeg]), 'LED_SMD_0805', 'D1', place));
    };
    for (const rotationDeg of [0, 45, 110]) {
      expect(at(0, rotationDeg), `${rotationDeg}°, between the cells`).toEqual([expect.stringMatching(/^error: BT1 .* overlaps 3D envelope of D1/)]);
      expect(at(15_000, rotationDeg), `${rotationDeg}°, at the edge of the tray`).toHaveLength(1);
      expect(at(19_000, rotationDeg), `${rotationDeg}°, beside it`).toEqual([]);
    }
  });

  it('lying round bodies point the same way in section and 3D view, and the joints of an upright module away from its PCB', () => {
    for (const rotationDeg of [20, 45, 110, 200, 315]) for (const side of ['top', 'bottom'] as const) {
      const label = `${rotationDeg}°, ${side}`;
      const { doc, scene } = stackOf(KCOMP, modules(mod('ir-tx', SOLDER, [40_000, 34_000, rotationDeg, side]), mod('hc-sr04', SOLDER, [70_000, 34_000, rotationDeg, side])));
      const part = doc.parts.find((p) => p.id === 'mod_m0')!;
      const group = buildSyncedModule3D(part, getFootprintDef(part.footprintId)!, CATALOG.components.find((c) => c.id === 'ir-tx'), null, scene.upperTopUm / 1000, scene.upperBottomUm / 1000, 0, 0, false);
      group.updateMatrixWorld(true);
      const lying = solidsByPart(scene).get('mod_m0')!.filter((o) => o.kind === 'body' && o.shape === 'log');
      expect(lying.length, label).toBeGreaterThan(1);
      const meshes = group.children.filter((c): c is THREE.Mesh => (c as THREE.Mesh).isMesh && !(c as THREE.InstancedMesh).isInstancedMesh);
      for (const o of lying) {
        const { minX, maxX, minY, maxY } = solidBoundsUm(o);
        const off = meshes.map((m) => {
          const { min, max } = new THREE.Box3().setFromObject(m, true);
          return Math.max(Math.abs(min.x * 1000 - minX), Math.abs(max.x * 1000 - maxX), Math.abs(min.z * 1000 - minY), Math.abs(max.z * 1000 - maxY));
        });
        expect(Math.min(...off), `${label}: ${o.label}`).toBeLessThan(60);
      }

      const upright = solidsByPart(scene).get('mod_m1')!;
      const pcb = upright.find((o) => o.kind === 'module-board')!;
      const joints = upright.filter((o): o is Extract<ShieldSolid, { shape: 'log' }> => o.kind === 'joint' && o.shape === 'log');
      expect(joints.length, label).toBe(4);
      for (const o of joints) {
        const a = (((o.axis === 'x' ? 0 : 90) + (o.turnDeg ?? 0)) * Math.PI) / 180;
        const end = (way: number): number => depthInside({ ...pcb, holes: undefined }, o.xUm + way * Math.cos(a), o.yUm + way * Math.sin(a), (o.z0Um + o.z1Um) / 2);
        const tip = o.taper!.towards * o.halfLengthUm;
        expect(Math.abs(end(-tip)), `${label}: the wide end is on the PCB`).toBeLessThan(5);
        expect(end(tip), `${label}: the narrow one is away from it`).toBeCloseTo(-2 * o.halfLengthUm, -1);
      }
    }
  });
});

describe('#187 leads and solder joints in the body of another part', () => {
  /** An 0805 on the bottom side, this far from the lead of a resistor on top. */
  const below = (dx: number, dy = 0): ShieldDocument => add(add(bare(), 'R_Axial_RM10.16', 'R1', [40_000, 34_000]), 'C_SMD_0805', 'C1', [40_000 - 5_080 + dx, 34_000 + dy, 0, 'bottom']);

  it('a lead is an error, its joint alone a warning, and beside both there is nothing', () => {
    expect(said(below(0))).toEqual(['error: Leads of R1 (R1) go into C1 (C1)']);
    // The capacitor is 1.25 mm deep, the lead has a radius of 0.3 mm and the joint one of 0.86 mm
    expect(said(below(0, 1_200))).toEqual(['warning: A solder joint of R1 (R1) reaches into C1 (C1)']);
    expect(said(below(0, 1_700))).toEqual([]);
    const [hit] = between(stackOf(KCOMP, below(0)));
    expect(hit).toMatchObject({ bodyAId: 'r1', bodyBId: 'c1' });
    expect(Math.hypot(hit.xUm! - 34_920, hit.yUm! - 34_000)).toBeLessThan(20);
    expect(collidingBodyIds({ collisions: between(stackOf(KCOMP, below(0, 1_200))) })).toEqual(new Set(['r1', 'c1']));
  });

  it('whichever part comes first, and also in the coach', () => {
    const doc = below(0);
    const turned = { ...doc, parts: [...doc.parts].reverse() };
    expect(said(turned)).toEqual(said(doc));
    const inCoach = (d: ShieldDocument): string[] => runShieldPreflightCheck(d, KCOMP).issues.filter((i) => i.code === 'MECH_3D_COLLISION').map((i) => i.severity);
    expect([inCoach(doc), inCoach(below(0, 1_200)), inCoach(below(0, 1_700))]).toEqual([['error'], ['warning'], []]);
  });

  it('a module says "pins", and its joints count too, below its header and on its own PCB', () => {
    const module = modules(mod('bmp280', SOLDER, [40_000, 34_000]));
    const pin = getFootprintDef(module.parts.find((p) => p.id === 'mod_m0')!.footprintId)!.pads[0];
    const found = Array.from({ length: 14 }, (_, i) => said(add(module, 'C_SMD_0805', 'C1', [40_000 + pin.xUm + i * 200, 34_000 + pin.yUm, 0, 'bottom'])).join());
    const kinds = found.map((m) => (m.startsWith('error: Pins of M1') ? 'pins' : m.startsWith('warning: A solder joint of M1') ? 'joint' : m || 'free'));
    expect([...new Set(kinds)]).toEqual(['pins', 'joint', 'free']);
  });

  it('on its own side a part fits below a lead that goes over to its body, unless it is too high', () => {
    const doc = add(bare(), 'R_Axial_RM10.16', 'R1', [40_000, 34_000]);
    const over = solidsByPart(stackOf(KCOMP, doc).scene).get('r1')!.find((o) => o.kind === 'lead' && o.shape === 'log')!;
    const { minX, maxX } = solidBoundsUm(over);
    const at = [Math.round((minX + maxX) / 2), 34_000, 90] as const;
    const heightOf = (id: string): number => Math.max(...getFootprintDef(id)!.body3d.map((b) => primitiveAabbUm(b).maxZ));
    const room = over.z0Um - stackOf(KCOMP, doc).scene.upperTopUm;
    expect([heightOf('R_SMD_0805') < room, heightOf('LED_D3mm') > room]).toEqual([true, true]);
    expect(said(add(doc, 'R_SMD_0805', 'R2', at))).toEqual([]);
    expect(said(add(doc, 'LED_D3mm', 'D1', at))).toHaveLength(1);
  });
});

describe('#187 & #188 every overlap that the section draws, and no other', () => {
  it('260 random pairs at any angle, on one side and on both', { timeout: 60_000 }, () => {
    const rnd = makeRandom(1_188);
    const pick = <T,>(list: ReadonlyArray<T>): T => list[Math.floor(rnd() * list.length)];
    const plain = ['R_Axial_RM10.16', 'C_Elec_D5_RM2.0', 'LED_D5mm', 'C_SMD_0805', 'MOSFET_TO220_Vert', 'DIP8_Socket'].map((id) => ({ name: id, part: add(bare(), id, 'X1', [0, 0]).parts.at(-1)! }));
    const boards = ['hc-sr04', 'ir-tx', 'rf433-tx', 'bmp280', 'joystick-2axis', 'as7343'].flatMap((id) =>
      [SOCKET, SOLDER, CABLE].map((mode) => ({ name: `${id} ${mode}`, part: modules(mod(id, mode, [0, 0])).parts.find((p) => p.role === 'module-bridge')! }))
    );
    const kindOf = (o: ShieldSolid): string => (o.kind === 'module-board' ? 'body' : o.kind === 'contact' ? 'lead' : o.kind);
    const seen = { solid: 0, lead: 0, joint: 0, free: 0, freeButBoxes: 0 };
    for (let i = 0; i < 260; i++) {
      const [one, other] = [pick(i % 2 ? plain : boards), pick(i % 3 ? plain : boards)];
      const side = pick(['top', 'bottom'] as const);
      const turn = (): number => (rnd() < 0.5 ? 45 * Math.floor(rnd() * 8) : Math.floor(rnd() * 360));
      const near = (): number => Math.round((rnd() - 0.5) * (i % 2 ? 22_000 : 40_000));
      const a: PlacedShieldPart = { ...one.part, id: 'a', side, rotationDeg: turn(), xUm: 40_000, yUm: 34_000 };
      const b: PlacedShieldPart = { ...other.part, id: 'b', side: rnd() < 0.5 ? side : side === 'top' ? 'bottom' : 'top', rotationDeg: turn(), xUm: 40_000 + near(), yUm: 34_000 + near() };
      const start = bare();
      const stack = stackOf(KCOMP, { ...start, parts: [...start.parts, a, b] });
      const parts = solidsByPart(stack.scene);
      const deepest = (kinds: ReadonlyArray<string>): number => {
        let depth = -1;
        for (const p of parts.get('a')!) for (const q of parts.get('b')!) {
          if (depth > 60 || !kinds.includes([kindOf(p), kindOf(q)].sort().join('+'))) continue;
          depth = Math.max(depth, commonDepthUm({ ...p, holes: undefined }, { ...q, holes: undefined }));
        }
        return depth;
      };
      const [solid, lead, joint] = [deepest(['body+body', 'body+housing', 'housing+housing']), deepest(['body+lead']), deepest(['body+joint'])];
      const found = between(stack);
      const label = `${i}: ${one.name} | ${other.name}, ${JSON.stringify([a.rotationDeg, a.side, b.rotationDeg, b.side, b.xUm - a.xUm, b.yUm - a.yUm])}: ${found[0]?.message}`;
      expect(found.length, label).toBeLessThanOrEqual(1);
      if (Math.max(solid, lead) > 52) expect(found[0]?.severity, label).toBe('error');
      else if (Math.max(solid, lead) <= 0 && joint > 52) expect(found[0]?.severity, label).toBe('warning');
      else if (Math.max(solid, lead, joint) <= 0) expect(found, label).toEqual([]);
      if (solid > 52) seen.solid++;
      else if (lead > 52) seen.lead++;
      else if (joint > 52) seen.joint++;
      else if (Math.max(solid, lead, joint) <= 0) {
        seen.free++;
        const [p, q] = ['a', 'b'].map((id) => stack.assembly.bodies.find((o) => o.id === id)!.aabbUm);
        if ((['X', 'Y', 'Z'] as const).every((d) => Math.min(p[`max${d}`], q[`max${d}`]) - Math.max(p[`min${d}`], q[`min${d}`]) > 100)) seen.freeButBoxes++;
      }
    }
    expect(Math.min(seen.solid, seen.free) > 40 && seen.lead > 8 && seen.joint > 1 && seen.freeButBoxes > 8, JSON.stringify(seen)).toBe(true);
  });
});
