// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #183 & #184: Bodies Are Compared One by One and Round Ones as Round, Pins Count Against the Bodies of Other Parts
import { describe, expect, it } from 'vitest';
import { CATALOG } from '../catalog';
import {
  createShieldFromBoard,
  getFootprintDef,
  runShieldDrc,
  runShieldPreflightCheck,
  solidBoundsUm,
  solidsByPart,
  type ShieldSolid
} from '../core/shield';
import { primitiveAabbUm } from '../core/shield/body-geom';
import { groupOf, largestOverlap, overlapBodyOf } from '../core/shield/body-overlap';
import type { AssemblyCollisionIssue, Body3dPrimitive, PlacedShieldPart, ShieldDocument, ShieldModuleMountMode } from '../types';
import { buildSyncedModule3D } from '../workspaces/views/shield/viewer3d/module-meshes';
import { depthInside, makeRandom } from './helpers/section-oracle';
import { KCOMP, stackOf, withModules, withPart, type TestStack } from './helpers/section-scenes';

const [SOCKET, SOLDER, CABLE] = ['socket-on-shield', 'solder-on-shield', 'cable-breakout'] as const;
const bare = (preset = 'compact-header'): ShieldDocument => createShieldFromBoard(KCOMP, preset);
type Place = readonly [xUm: number, yUm: number, rotationDeg?: number, side?: PlacedShieldPart['side']];
const mod = (id: string, mode: ShieldModuleMountMode, [xUm, yUm, rotationDeg = 0, side = 'top']: Place) => ({ id, pinMap: {}, mode, at: { xUm, yUm }, rotationDeg, side });
const modules = (list: ReadonlyArray<ReturnType<typeof mod>>, doc = bare()): ShieldDocument => withModules(KCOMP, doc, list);
const add = (doc: ShieldDocument, footprintId: string, [xUm, yUm, rotationDeg = 0, side = 'top']: Place): ShieldDocument =>
  withPart(doc, footprintId, { xUm, yUm }, { id: 'x1', refDes: 'X1', rotationDeg, side });

/** Findings that two parts of the Shield are in each other, and those of a part with a body of the base board. */
const between = ({ assembly }: TestStack): AssemblyCollisionIssue[] => assembly.collisions.filter((c) => /overlaps 3D envelope|^Pins of/.test(c.message));
const withBase = ({ assembly }: TestStack, label: RegExp): AssemblyCollisionIssue[] =>
  assembly.collisions.filter((c) => c.message.includes('collides mechanically') && label.test(assembly.bodies.find((b) => b.id === c.bodyBId)?.label ?? ''));

const kindOf = (o: ShieldSolid): string => (o.kind === 'module-board' ? 'body' : o.kind);
/** How deep two convex solids are in each other: a grid over what their boxes share, made finer around its best point. */
function commonDepthUm(a: Parameters<typeof depthInside>[0], b: Parameters<typeof depthInside>[0]): number {
  const [p, q] = [solidBoundsUm(a), solidBoundsUm(b)];
  const from = [Math.max(p.minX, q.minX), Math.max(p.minY, q.minY), Math.max(a.z0Um, b.z0Um)];
  const to = [Math.min(p.maxX, q.maxX), Math.min(p.maxY, q.maxY), Math.min(a.z1Um, b.z1Um)];
  if (from.some((v, d) => to[d] <= v)) return -1;
  let [low, high, best, at] = [from, to, -Infinity, from];
  for (let round = 0; round < 7 && best < 60; round++) {
    const n = round === 0 ? 8 : 4;
    const step = high.map((v, d) => (v - low[d]) / n);
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) for (let k = 0; k <= n; k++) {
      const point = [low[0] + i * step[0], low[1] + j * step[1], low[2] + k * step[2]] as const;
      const depth = Math.min(depthInside(a, ...point), depthInside(b, ...point));
      if (depth > best) [best, at] = [depth, [...point]];
    }
    low = at.map((v, d) => Math.max(from[d], v - 1.2 * step[d]));
    high = at.map((v, d) => Math.min(to[d], v + 1.2 * step[d]));
  }
  return best;
}
/** Deepest overlap of these kinds of solids of two parts, from the solids that the section draws. */
function drawnDepthUm({ scene }: TestStack, [one, other]: readonly [string, string], kinds: ReadonlyArray<readonly [string, string]>): number {
  const parts = solidsByPart(scene);
  const noHoles = (id: string): ShieldSolid[] => parts.get(id)!.map((o) => ({ ...o, holes: undefined }));
  let deepest = -1;
  for (const a of noHoles(one)) for (const b of noHoles(other)) {
    if (!kinds.some(([x, y]) => (kindOf(a) === x && kindOf(b) === y) || (kindOf(a) === y && kindOf(b) === x))) continue;
    deepest = Math.max(deepest, commonDepthUm(a, b));
    if (deepest > 60) return deepest;
  }
  return deepest;
}
const SOLID = [['body', 'body'], ['body', 'housing'], ['housing', 'housing']] as const;
const PINS = [['body', 'contact']] as const;

describe('#183 the shape that two bodies share', () => {
  const box = (xUm: number, yUm: number, zUm: number, widthUm: number, depthUm: number, heightUm: number): Body3dPrimitive => ({ shape: 'box', xUm, yUm, zUm, widthUm, depthUm, heightUm });
  const round = (axis: 'x' | 'y' | 'z', xUm: number, yUm: number, zUm: number, diameterUm: number, heightUm: number): Body3dPrimitive => ({ shape: 'cylinder', axis, xUm, yUm, zUm, diameterUm, heightUm });
  const overlap = (a: Body3dPrimitive, b: Body3dPrimitive) => largestOverlap(groupOf([overlapBodyOf(a)]), groupOf([overlapBodyOf(b)]));
  const cap = round('z', 0, 0, 0, 24_000, 4_500);

  it('the corner of a box beside a round body is free, and so are two round ones side by side', () => {
    expect(overlap(cap, box(8_600, 8_600, 0, 5_000, 5_000, 4_500))).toBeNull();
    expect(overlap(cap, box(8_000, 8_000, 0, 5_000, 5_000, 4_500))).toMatchObject({ xUm: 8_472, yUm: 8_472 });
    expect(overlap(cap, round('z', 14_300, 14_300, 0, 16_000, 4_500))).toBeNull();
    expect(overlap(cap, round('z', 13_900, 13_900, 0, 16_000, 4_500))).not.toBeNull();
    // An upright and a lying one that pass each other, and one inside the other
    expect(overlap(round('z', 0, 0, 0, 10_000, 5_500), round('y', 9_400, 0, 5_000, 10_000, 20_000))).toBeNull();
    expect(overlap(round('z', 0, 0, 0, 10_000, 8_000), round('y', 9_400, 0, 5_000, 10_000, 20_000))).not.toBeNull();
    expect(overlap(cap, round('z', 2_000, 1_000, 0, 4_000, 4_500))).toMatchObject({ xUm: 2_000, yUm: 1_000, overlapVolumeUm3: 4_000 * 4_000 * 4_500 });
  });

  it('700 random pairs in every position: exact against a fine grid of points', () => {
    const rnd = makeRandom(183);
    const size = (): number => 1_000 + Math.round(rnd() * 9_000);
    const place = (): number => Math.round((rnd() - 0.5) * 9_000);
    const any = (): Body3dPrimitive => {
      const kind = Math.floor(rnd() * 5);
      return kind > 2 ? box(place(), place(), place(), size(), size(), size()) : round((['x', 'y', 'z'] as const)[kind], place(), place(), place(), size(), size());
    };
    const solidOf = (p: Body3dPrimitive): Parameters<typeof depthInside>[0] => {
      const { minX, minY, maxX, maxY, minZ, maxZ } = primitiveAabbUm(p);
      const base = { id: 0, z0Um: minZ, z1Um: maxZ };
      if (p.shape === 'box') return { ...base, shape: 'box', minX, minY, maxX, maxY };
      const at = { xUm: p.xUm, yUm: p.yUm, radiusUm: p.diameterUm / 2 };
      return p.axis === 'z' ? { ...base, shape: 'post', ...at } : { ...base, shape: 'log', axis: p.axis!, halfLengthUm: p.heightUm / 2, ...at };
    };
    const seen = { found: 0, free: 0, freeButBoxes: 0 };
    for (let i = 0; i < 700; i++) {
      const [a, b] = [any(), any()];
      const [p, q] = [solidOf(a), solidOf(b)];
      const depth = commonDepthUm(p, q);
      const found = overlap(a, b);
      const label = JSON.stringify([a, b]);
      // Half of the 0.1 mm that count as a touch, so in between both answers are right
      if (depth > 50) expect(found, label).not.toBeNull();
      if (depth <= 0) expect(found, label).toBeNull();
      if (!found) {
        seen.free++;
        if (depth > -Infinity && depth !== -1) seen.freeButBoxes++;
        continue;
      }
      seen.found++;
      // The box around the common part: from the points of a grid that lie in both
      const [m, n] = [solidBoundsUm(p), solidBoundsUm(q)];
      const [x0, x1, y0, y1] = [Math.max(m.minX, n.minX), Math.min(m.maxX, n.maxX), Math.max(m.minY, n.minY), Math.min(m.maxY, n.maxY)];
      const [z0, z1] = [Math.max(p.z0Um, q.z0Um), Math.min(p.z1Um, q.z1Um)];
      const N = 20;
      const [xs, ys]: [number[], number[]] = [[], []];
      for (let ix = 0; ix <= N; ix++) for (let iy = 0; iy <= N; iy++) for (let iz = 0; iz <= N; iz++) {
        const [x, y, z] = [x0 + (ix * (x1 - x0)) / N, y0 + (iy * (y1 - y0)) / N, z0 + (iz * (z1 - z0)) / N];
        if (depthInside(p, x, y, z) >= 0 && depthInside(q, x, y, z) >= 0) { xs.push(x); ys.push(y); }
      }
      if (xs.length < 50) continue;
      expect(Math.abs(found.xUm - (Math.min(...xs) + Math.max(...xs)) / 2), label).toBeLessThanOrEqual((x1 - x0) / N + 1);
      expect(Math.abs(found.yUm - (Math.min(...ys) + Math.max(...ys)) / 2), label).toBeLessThanOrEqual((y1 - y0) / N + 1);
    }
    expect(Math.min(seen.found, seen.free, seen.freeButBoxes), JSON.stringify(seen)).toBeGreaterThan(12);
  });
});

describe('#183 no collision where there is air', () => {
  it('cause 1: the room between the bodies of a part is free, against the base board and against another part', () => {
    // A soldered-in potentiometer 6 mm beside the LM7805; closer to it they do collide
    const pot = (xUm: number, yUm: number): AssemblyCollisionIssue[] => withBase(stackOf(KCOMP, modules([mod('potentiometer', SOLDER, [xUm, yUm, 270])])), /^LM7805 TO-220/);
    expect(pot(28_000, 47_000)).toEqual([]);
    expect(pot(10_000, 39_500)).toHaveLength(1);
    // A capacitor between the two transducers of an HC-SR04, and one in a transducer
    const beside = (xUm: number): AssemblyCollisionIssue[] => between(stackOf(KCOMP, add(modules([mod('hc-sr04', SOLDER, [40_000, 40_000])]), 'C_Elec_D5_RM2.0', [xUm, 31_000])));
    expect(beside(39_000)).toEqual([]);
    expect(beside(52_000)).toHaveLength(1);
  });

  it('cause 2: a round body has no corners, like the cap of the joystick', () => {
    const at = (xUm: number, yUm: number): TestStack => stackOf(KCOMP, modules([mod('aht10', SOCKET, [xUm, yUm, 180])]));
    expect(withBase(at(38_800, 57_781), /Thumb Cap/)).toEqual([]);
    expect(withBase(at(33_000, 60_000), /Thumb Cap/)).toHaveLength(1);
  });

  it('the coach shows the same', () => {
    const codes = (xUm: number, yUm: number): number => runShieldPreflightCheck(modules([mod('potentiometer', SOLDER, [xUm, yUm, 270])]), KCOMP).issues.filter((i) => i.code === 'MECH_3D_COLLISION' && /LM7805 TO-220/.test(i.explanation)).length;
    expect([codes(28_000, 47_000), codes(10_000, 39_500)]).toEqual([0, 1]);
  });
});

describe('#184 pins in the body of another part', () => {
  it.each([['as7343', SOCKET, 0, 7_600, 0], ['paj7620u2', SOCKET, 6_000, 6_000, 180], ['mq135', SOCKET, 0, 14_800, 0]] as const)(
    'an HC-SR04 on a socket has its pins in the PCB of the %s behind it, whichever comes first',
    (id, mode, dx, dy, rotationDeg) => {
      const pair = [mod('hc-sr04', SOCKET, [40_000, 34_000]), mod(id, mode, [40_000 + dx, 34_000 + dy, rotationDeg])];
      for (const list of [pair, [...pair].reverse()]) {
        const stack = stackOf(KCOMP, modules(list));
        expect(drawnDepthUm(stack, ['mod_m0', 'mod_m1'], SOLID), 'bodies and plastic at most touch').toBeLessThan(50);
        const [hit, ...rest] = between(stack);
        expect(rest).toEqual([]);
        expect(hit).toMatchObject({ severity: 'error', bodyAId: 'mod_m0', bodyBId: 'mod_m1' });
        expect(hit.message).toMatch(/^Pins of M\d \(HC-SR04/);
        expect(hit.overlapVolumeUm3).toBeGreaterThan(0);
      }
      const away = [pair[0], mod(id, mode, [40_000 + dx, 34_000 + dy + 2_000, rotationDeg])];
      expect(between(stackOf(KCOMP, modules(away)))).toEqual([]);
    }
  );

  it('pins that come out on the other side count as well', () => {
    const below = (yUm: number): string[] => between(stackOf(KCOMP, add(modules([mod('bmp280', CABLE, [40_000, 34_000])]), 'MOSFET_TO220_Vert', [40_000, yUm, 0, 'bottom']))).map((c) => c.message);
    expect(below(35_400)).toEqual([expect.stringMatching(/^Pins of M1 \(BMP280\) go into X1 /)]);
    expect(below(38_000)).toEqual([]);
  });

  it('pins in pins or in the plastic around them are left to the design rule check', () => {
    // Two headers at the same place on both sides of the Shield
    const doc = modules([mod('cardkb', SOLDER, [40_000, 34_000]), mod('ds18b20', SOLDER, [40_000, 34_000, 0, 'bottom'])]);
    const stack = stackOf(KCOMP, doc);
    expect(drawnDepthUm(stack, ['mod_m0', 'mod_m1'], [['contact', 'contact'], ['contact', 'housing']])).toBeGreaterThan(50);
    expect(between(stack)).toEqual([]);
    expect(runShieldDrc(doc, KCOMP).filter((i) => i.severity === 'error').map((i) => i.code)).toEqual(expect.arrayContaining(['DRC_CLEARANCE', 'DRC_DRILL_TO_DRILL']));
  });
});

describe('#183 room that is only free in the model', () => {
  it('the glass of the OLED is in its hollow frame: coach and section have it, the 3D view shows the artwork instead', () => {
    // Below the Shield, with the slide switch (6 mm high) inside the frame: it reaches the glass, but neither frame nor PCB
    const stack = stackOf(KCOMP, modules([mod('oled-ssd1306', SOLDER, [7_000, 28_330, 90, 'bottom'])], bare('full-cutout')));
    const own = solidsByPart(stack.scene).get('mod_m0')!;
    const shell = stack.scene.solids.find((o) => o.label === 'SS12D11 Switch Metal Shell')!;
    expect(own.filter((o) => commonDepthUm({ ...o, holes: undefined }, shell) > 50).map((o) => o.label)).toEqual(['OLED Display Glass']);
    expect(withBase(stack, /^SS12D11 Switch Metal Shell/)).toHaveLength(1);

    const part = stack.doc.parts.find((p) => p.id === 'mod_m0')!;
    const fp = getFootprintDef(part.footprintId)!;
    const view = buildSyncedModule3D(part, fp, CATALOG.components.find((c) => c.id === 'oled-ssd1306'), null, 0, 0, 0, 0, false);
    expect(view.children.filter((c) => !('isInstancedMesh' in c))).toHaveLength(fp.body3d.length - 1);
  });

  it('nothing fits into the tray of a battery holder beside its cells, or onto lying pins, where the plug goes', () => {
    const holder = 'BatteryHolder_AAx1_1x1x1_58000x17100x16000_Wr';
    const inTray = stackOf(KCOMP, add(modules([mod('hc-sr04', SOCKET, [40_000, 34_000])]), holder, [40_000, 11_000]));
    expect(drawnDepthUm(inTray, ['mod_m0', 'x1'], SOLID)).toBeLessThanOrEqual(0);
    expect(between(inTray)).toHaveLength(1);
    const underPins = (id: string): number => between(stackOf(KCOMP, withPart(add(bare(), id, [40_000, 34_000]), 'R_SMD_0805', { xUm: 40_000, yUm: 39_000 }, { id: 'r1', refDes: 'R1' }))).length;
    expect(underPins('PinHeader_1x4_P2.54mm_Horizontal')).toBe(1);
    expect(underPins('PinHeader_1x4_P2.54mm_Vertical')).toBe(0);
  });
});

describe('#183 & #184 every overlap that the section draws, and no other', () => {
  it('220 random pairs of modules and parts, on one side and on both', () => {
    const rnd = makeRandom(1_184);
    const pick = <T,>(list: ReadonlyArray<T>): T => list[Math.floor(rnd() * list.length)];
    const starts = ['hc-sr04', 'potentiometer', 'rf433-tx', 'mq135', 'ina219', 'joystick-2axis', 'as7343', 'oled-ssd1306', 'buzzer-passive'].flatMap((id) =>
      [SOCKET, SOLDER, CABLE].map((mode) => ({ name: `${id} ${mode}`, part: modules([mod(id, mode, [40_000, 34_000])]).parts.find((p) => p.role === 'module-bridge')! }))
    );
    const plain = ['C_Elec_D5_RM2.0', 'Buzzer_12mm', 'LED_D5mm', 'R_SMD_0805', 'MOSFET_TO220_Vert'].map((id) => ({ name: id, part: add(bare(), id, [0, 0]).parts.at(-1)! }));
    const seen = { solid: 0, pins: 0, free: 0, freeButEnvelope: 0 };
    for (let i = 0; i < 220; i++) {
      const [one, other] = [pick(starts), pick(i % 3 === 0 ? plain : starts)];
      const side = pick(['top', 'bottom'] as const);
      const a: PlacedShieldPart = { ...one.part, id: 'a', side, rotationDeg: pick([0, 90, 180, 270]) };
      const near = (middle: number): number => Math.round(middle + (rnd() - 0.5) * 44_000);
      const b: PlacedShieldPart = { ...other.part, id: 'b', side: i % 4 ? side : pick(['top', 'bottom'] as const), rotationDeg: pick([0, 90, 180, 270]), xUm: near(a.xUm), yUm: near(a.yUm) };
      const base = bare();
      const stack = stackOf(KCOMP, { ...base, parts: [...base.parts, a, b] });
      const [solid, pins] = [drawnDepthUm(stack, ['a', 'b'], SOLID), drawnDepthUm(stack, ['a', 'b'], PINS)];
      const found = between(stack);
      const label = `${i}: ${one.name} | ${other.name}, ${JSON.stringify([a.rotationDeg, a.side, b.rotationDeg, b.side, b.xUm - a.xUm, b.yUm - a.yUm])}`;
      if (solid > 50 || pins > 50) expect(found, label).toHaveLength(1);
      if (solid <= 0 && pins <= 0) expect(found, label).toEqual([]);
      if (solid > 50) seen.solid++;
      else if (pins > 50) seen.pins++;
      else if (solid <= 0 && pins <= 0) {
        seen.free++;
        const [p, q] = ['a', 'b'].map((id) => stack.assembly.bodies.find((o) => o.id === id)!.aabbUm);
        if ((['X', 'Y', 'Z'] as const).every((d) => Math.min(p[`max${d}`], q[`max${d}`]) - Math.max(p[`min${d}`], q[`min${d}`]) > 100)) seen.freeButEnvelope++;
      }
    }
    expect(Math.min(seen.solid, seen.free) > 40 && seen.pins > 2 && seen.freeButEnvelope > 5, JSON.stringify(seen)).toBe(true);
  });
});
