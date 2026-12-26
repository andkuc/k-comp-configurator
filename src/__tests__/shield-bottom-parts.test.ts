// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #173: Parts on the Bottom Side of a Plug-In Shield Measured With the Solids of the Section: Socketed Modules, the Missing Height & Advice That Works
import { describe, expect, it } from 'vitest';
import { CATALOG } from '../catalog';
import { syncHardwareAndCircuitToShield } from '../core/circuit';
import {
  createShieldFromBoard,
  getFootprintDef,
  planWay,
  registerDynamicFootprint,
  reportMisses,
  runShieldPreflightCheck,
  solidBoundsUm,
  type NearMiss,
  type ShieldSolid
} from '../core/shield';
import type { AssemblyCollisionIssue, Body3dPrimitive, PlacedShieldPart, PointUm, ShieldDocument, ShieldModuleMountMode } from '../types';
import { depthInside, makeRandom } from './helpers/section-oracle';
import { C11, KCOMP, moduleBelow, stackOf, withPart, type TestStack } from './helpers/section-scenes';

const COMPACT = 'compact-header';
const PRESETS = [COMPACT, 'full-cutout'];
/** Right below the Shield there is room for 11 mm. */
const ROOM_UM = 11_000;

const bare = (preset: string = COMPACT): ShieldDocument => createShieldFromBoard(KCOMP, preset);
const below = (footprintId: string, at: PointUm, extra: Partial<PlacedShieldPart> = {}, preset?: string): ShieldDocument =>
  withPart(bare(preset), footprintId, at, { id: 'x1', refDes: 'X1', side: 'bottom', ...extra });
const idOf = (doc: ShieldDocument): string => doc.parts.find((p) => p.side === 'bottom' && p.role !== 'base-header')!.id;
/** All findings about the part on the bottom side, and those of them with a gap to the base board. */
const all = (stack: TestStack): AssemblyCollisionIssue[] => stack.assembly.collisions.filter((c) => c.bodyAId === idOf(stack.doc));
const gaps = (doc: ShieldDocument): AssemblyCollisionIssue[] => all(stackOf(KCOMP, doc)).filter((c) => c.gapUm !== undefined);
const ownSolids = (stack: TestStack): ShieldSolid[] =>
  stack.scene.solids.filter((o) => o.ownerId === idOf(stack.doc) && !['copper', 'plating', 'fill'].includes(o.kind));
const baseSolids = (stack: TestStack): ShieldSolid[] => stack.scene.solids.filter((o) => o.board === 'base' && !o.mating);

/** A module where the ticket has it: `at` is its first pin. */
function moduleAt(id: string, mode: ShieldModuleMountMode, at: PointUm, preset?: string): ShieldDocument {
  const doc = moduleBelow(bare(preset), id, mode, at);
  return { ...doc, parts: doc.parts.map((p) => (p.role === 'module-bridge' ? { ...p, ...at } : p)) };
}

/** The same module soldered in, as the button in the inspector does it. */
function solderedIn(doc: ShieldDocument, id: string): ShieldDocument {
  const activeModules = [{ instanceId: 'm0', compId: id, i2cHeader: null, pinMap: {}, customPos: null, rotation: 0 }];
  const existingShield = { ...doc, parts: doc.parts.map((p) => (p.role === 'module-bridge' ? { ...p, moduleBridgeMode: 'solder-on-shield' as const } : p)) };
  return syncHardwareAndCircuitToShield({ board: KCOMP, catalog: CATALOG, activeModules, circuit: null, existingShield }).doc;
}

/** A part of plain blocks below the Shield; places are measured from its middle, heights from the Shield down. */
function blocks(at: PointUm, ...boxes: Array<{ x?: number; w: number; d: number; from?: number; h: number }>): ShieldDocument {
  const body3d = boxes.map(({ x = 0, w, d, from = 0, h }): Body3dPrimitive => ({ shape: 'box', xUm: x - w / 2, yUm: -d / 2, zUm: from, widthUm: w, depthUm: d, heightUm: h }));
  const id = `Test_Blocks173_${JSON.stringify(boxes)}`;
  registerDynamicFootprint({ ...getFootprintDef('Relay_SPDT_SRD05V')!, id, pads: [], body3d });
  return below(id, at, { valueLabel: 'Block' });
}

/** Where a vertical line enters and leaves a solid, found with the formula of the oracle only. */
function columnOf(o: ShieldSolid, x: number, y: number): [number, number] | null {
  const inside = [0.5, 0.001, 0.999].map((k) => o.z0Um + k * (o.z1Um - o.z0Um)).find((z) => depthInside(o, x, y, z) > 0);
  if (inside === undefined) return null;
  const edge = (outer: number): number => {
    let [a, b] = [inside, outer];
    for (let i = 0; i < 24; i++) {
      const middle = (a + b) / 2;
      if (depthInside(o, x, y, middle) > 0) a = middle;
      else b = middle;
    }
    return a;
  };
  return [edge(o.z0Um), edge(o.z1Um)];
}

/** Lowest point of the part and highest one of the base solids in one column. */
function gapInColumn(own: ReadonlyArray<ShieldSolid>, base: ReadonlyArray<ShieldSolid>, x: number, y: number): number {
  const columns = (list: ReadonlyArray<ShieldSolid>): Array<[number, number]> => list.flatMap((o) => {
    const c = columnOf(o, x, y);
    return c ? [c] : [];
  });
  return Math.min(Infinity, ...columns(own).map((c) => c[0])) - Math.max(-Infinity, ...columns(base).map((c) => c[1]));
}

describe('#173 a socketed module without a pin table on the bottom side', () => {
  const TICKET: Array<[string, PointUm, string]> = [
    // Soldered in, the DS18B20 would be on the pin header beside it
    ['ds18b20', { xUm: 61_000, yUm: 54_000 }, 'Place J1 on top.'],
    ['push-button', { xUm: 37_000, yUm: 30_000 }, 'Solder J1 directly without the socket or place it on top.']
  ];

  it.each(PRESETS.flatMap((preset) => TICKET.map((row) => [preset, ...row] as const)))('%s: %s goes through the base board, one error with place, height and advice', (preset, id, at, advice) => {
    const stack = stackOf(KCOMP, moduleAt(id, 'socket-on-shield', at, preset));
    const [issue, ...rest] = all(stack);
    expect(rest).toEqual([]);
    expect(issue).toMatchObject({ severity: 'error', bodyBId: 'base-board', gapUm: -3_340 });
    expect(issue.message).toBe(`J1 on the bottom side needs 3.34 mm more room above the board below. ${advice} Heights are model values.`);
    // The section shows the same gap at this place
    const board = baseSolids(stack).filter((o) => o.kind === 'board');
    expect(gapInColumn(ownSolids(stack), board, issue.xUm!, issue.yUm!)).toBeCloseTo(-3_340, 0);
  });

  it('the same goes for the third one, a single LED, whose envelope ends 2 mm above the base board', () => {
    const [issue, ...rest] = gaps(moduleAt('led-single', 'socket-on-shield', { xUm: 48_000, yUm: 54_000 }));
    expect(rest).toEqual([]);
    expect(issue).toMatchObject({ severity: 'error', bodyBId: 'base-board', gapUm: -3_340 });
  });

  it('is in the coach with its place, so that "Show in section" can lead there', () => {
    const { issues, status } = runShieldPreflightCheck(moduleAt('ds18b20', 'socket-on-shield', { xUm: 61_000, yUm: 54_000 }), KCOMP);
    expect(status).toBe('blocked');
    expect(issues.filter((i) => i.category === 'mechanics')).toEqual([
      expect.objectContaining({ code: 'MECH_LEAD_CLEARANCE', severity: 'error', title: 'No room below the Shield', partId: 'mod_m0', xUm: 58_460, yUm: 54_000 })
    ]);
  });

  it('keeps the height of the module data where it is more than the PCB on its header', () => {
    const [servo, ...rest] = gaps(moduleBelow(bare(), 'sg90-180', 'socket-on-shield', { xUm: 40_000, yUm: 34_000 }));
    expect(rest).toEqual([]);
    expect([servo.gapUm, CATALOG.components.find((c) => c.id === 'sg90-180')!.shieldBridge!.physicalMm!.maxHeightMm]).toEqual([-18_000, 29]);
  });

  it('says nothing about the same modules on top', () => {
    for (const [id, at] of TICKET) {
      const doc = moduleAt(id, 'socket-on-shield', at);
      const onTop = { ...doc, parts: doc.parts.map((p) => ({ ...p, side: 'top' as const })) };
      expect(stackOf(KCOMP, onTop).assembly.collisions.filter((c) => c.bodyBId === 'base-board'), id).toEqual([]);
    }
  });
});

describe('#173 the missing height', () => {
  it.each([
    // Its PCB is 1.6 mm thick and lies in the one below: 1.56 mm would take it out downwards
    ['aht10', 3_340],
    ['mq2', 15_640],
    ['hc-sr04', 20_140]
  ])('%s on its socket needs as much room as it reaches below the top of the base board', (id, missing) => {
    const stack = stackOf(KCOMP, moduleBelow(bare(), id, 'socket-on-shield', { xUm: 40_000, yUm: 34_000 }));
    const lowest = Math.min(...ownSolids(stack).map((o) => o.z0Um));
    expect(lowest).toBeCloseTo(-missing, 0);
    expect(all(stack).filter((c) => c.gapUm !== undefined).map((c) => [c.bodyBId, c.gapUm])).toEqual([['base-board', -missing]]);
  });

  it('counts straight up also where the part is only a little over a component', () => {
    // The ATmega328P is 4.8 mm high and begins at 43.81 mm: this block reaches 0.05 mm over it, and 2 mm too low
    const [issue, ...rest] = gaps(blocks({ xUm: 42_860, yUm: 34_000 }, { w: 2_000, d: 2_000, h: ROOM_UM - 2_800 }));
    expect(rest).toEqual([]);
    expect([issue.severity, issue.gapUm]).toEqual(['error', -2_000]);
    expect(issue.message).toBe('X1 on the bottom side needs 2.00 mm more room above ATmega328P DIP-28 on the board below. Move X1 or place it on top. Heights are model values.');
  });

  it('beside a component the air to its side counts, with a place between the two', () => {
    const beside = (airUm: number) => gaps(blocks({ xUm: 42_810 - airUm, yUm: 34_000 }, { w: 2_000, d: 2_000, h: ROOM_UM - 2_800 })).map((c) => [c.severity, c.gapUm, c.xUm]);
    expect(beside(300)).toEqual([['warning', 300, 43_660]]);
    expect(beside(500)).toEqual([]);
  });

  it('the way between two solids is the same from both sides, whichever of them has the nearest corner', () => {
    const solid = (shape: Partial<ShieldSolid>): ShieldSolid => ({ id: 0, z0Um: 0, z1Um: 1, kind: 'body', board: 'shield', ownerId: 'x', ...shape }) as ShieldSolid;
    const box = solid({ shape: 'box', minX: 0, minY: 0, maxX: 10_000, maxY: 1_000 });
    // A square on its corner, 0.4 mm below the middle of the long side
    const rings = [[[5_000, 1_400], [6_000, 2_400], [5_000, 3_400], [4_000, 2_400]].map(([xUm, yUm]) => ({ xUm, yUm }))];
    const diamond = solid({ shape: 'plate', rings });
    for (const way of [planWay(box, diamond), planWay(diamond, box)]) expect(way).toEqual({ isShared: false, wayUm: 400, at: { xUm: 5_000, yUm: 1_200 } });
    expect(planWay(box, solid({ shape: 'box', minX: 9_000, minY: 500, maxX: 12_000, maxY: 3_000 }))).toEqual({ isShared: true, wayUm: 0, at: { xUm: 9_500, yUm: 750 } });
  });

  it('a lead beside its body counts as well, as in the section', () => {
    // The diode lies 8.3 mm above the base board, its lead goes up from there to the pad right above C11
    const doc = below('Diode_DO41', { xUm: C11.xUm, yUm: C11.yUm + 5_080 }, { rotationDeg: 90 });
    const onC11 = all(stackOf(KCOMP, doc)).filter((c) => c.message.includes('C11_S'));
    expect(onC11).toEqual([expect.objectContaining({ severity: 'error', bodyBId: expect.stringMatching(/^base_body_/) })]);
  });

  it('what lies wholly below something that sticks out has air to it, not an overlap', () => {
    // The PCB of the display is 10 to 11.6 mm above the base board. The Shield has a cutout there
    const oled = { xUm: 95_000, yUm: 53_000 };
    const at = (from: number, h: number): unknown[] => {
      const { assembly } = stackOf(KCOMP, blocks(oled, { w: 2_000, d: 2_000, from, h }));
      return assembly.collisions.filter((c) => c.bodyAId === 'x1' && c.message.includes('OLED 0.96" PCB')).map((c) => [c.severity, c.gapUm]);
    };
    expect(at(1_200, 1_000)).toEqual([['warning', 200]]);
    expect(at(2_000, 1_000)).toEqual([]);
    // 0.08 mm into it, which the check of the bodies lets pass
    expect(at(920, 1_000)).toEqual([['error', -2_520]]);
    // Reported as an overlap of the bodies
    expect(at(0, 1_000)).toEqual([['error', undefined]]);
  });
});

describe('#173 one finding for each part and place', () => {
  it('a part that goes through the PCB has only this finding, also above components that nothing else reports', () => {
    // The pins of the push-button go through R4_A and R5_A as well, its envelope ends above them
    const stack = stackOf(KCOMP, moduleAt('push-button', 'socket-on-shield', { xUm: 37_000, yUm: 30_000 }));
    const { minX, minY, maxX, maxY } = solidBoundsUm(baseSolids(stack).find((o) => o.label === 'R4_A (10k) Resistor')!);
    expect(ownSolids(stack).some((o) => {
      const b = solidBoundsUm(o);
      return b.minX < maxX && b.maxX > minX && b.minY < maxY && b.maxY > minY && o.z0Um < 0;
    })).toBe(true);
    expect(all(stack)).toHaveLength(1);
  });

  it('never repeats a component whose overlap is reported, but names the others around it', () => {
    const nameOf = (c: AssemblyCollisionIssue, stack: TestStack): string => baseSolids(stack).find((o) => o.ownerId === c.bodyBId)!.label!.split(' ')[0];
    const seen = { both: 0, more: 0 };
    // Around the joystick, whose PCB, screws and spacers are bodies of their own, and where C4 stands beside them
    for (const id of ['gy-neo6m', 'as7343', 'gy302', 'paj7620u2', 'aht10']) {
      for (const [xUm, rotationDeg] of [[28_000, 90], [33_750, 0], [37_000, 180], [46_000, 270]]) {
        for (const yUm of [33_850, 50_000, 55_730]) {
          const stack = stackOf(KCOMP, moduleBelow(bare('full-cutout'), id, 'solder-on-shield', { xUm, yUm }, rotationDeg));
          const toBase = all(stack).filter((c) => c.bodyBId.startsWith('base_body_'));
          const overlaps = new Set(toBase.filter((c) => c.gapUm === undefined).map((c) => nameOf(c, stack)));
          const others = toBase.filter((c) => c.gapUm !== undefined).map((c) => nameOf(c, stack));
          const label = `${id} at ${xUm}, ${yUm}`;
          expect(others.filter((name) => overlaps.has(name)), label).toEqual([]);
          expect(new Set(others).size, label).toBe(others.length);
          if (overlaps.size > 0) seen[others.length > 0 ? 'more' : 'both']++;
        }
      }
    }
    expect(Math.min(seen.both, seen.more), JSON.stringify(seen)).toBeGreaterThan(3);
  });

  it('names a component of several bodies once, also where these only stand beside each other', () => {
    // The PCB of the distance sensor and its two transducers, above the cutout of the Shield
    const found = gaps(moduleBelow(bare('full-cutout'), 'bmi160', 'solder-on-shield', { xUm: 123_750, yUm: 10_000 }, 90));
    expect(found.filter((c) => c.message.includes('HC-SR04')).map((c) => c.message.replace(/^.* more room above (.*) on the board below.*$/, '$1'))).toEqual(['HC-SR04']);
  });

  it('but two joints above the same component are two places', () => {
    const miss = (what: NearMiss['what'], label: string, xUm: number): NearMiss => ({
      ownerId: 'r1', owner: 'R1', who: 'R1', what, gapUm: 100 + xUm, xUm, yUm: 0,
      body: { id: label, label, aabbUm: { minX: xUm, minY: 0, minZ: 0, maxX: xUm + 100, maxY: 100, maxZ: 100 } }
    });
    const count = (what: NearMiss['what']): number => reportMisses([miss(what, 'U1 Pin 1', 0), miss(what, 'U1 Pin 2', 200)], () => '').length;
    expect([count('joint'), count('body')]).toEqual([2, 1]);
  });

  it('the error against the base board replaces the one about the pin headers', () => {
    const onHeader = { xUm: 58_000, yUm: 58_170 };
    const kinds = (mode: ShieldModuleMountMode) => all(stackOf(KCOMP, moduleBelow(bare(), 'ds18b20', mode, onHeader))).map((c) => c.bodyBId);
    expect(kinds('solder-on-shield')).toEqual(['basehdr_HDR_ANALOG']);
    expect(kinds('socket-on-shield')).toEqual(['base-board']);
  });
});

describe('#173 the advice', () => {
  const adviceOf = (doc: ShieldDocument): string => gaps(doc).find((c) => c.severity === 'error')!.message.replace(/^.* on the board below\. |^.* the board below\. | Heights are model values\.$/g, '');

  it('names the bottom side only for a part that has a place there', () => {
    // Both reach 0.05 mm over the ATmega328P. The second one is too large for the room between the components
    expect(adviceOf(blocks({ xUm: 42_860, yUm: 34_000 }, { w: 2_000, d: 2_000, h: 8_200 }))).toBe('Move X1 or place it on top.');
    expect(adviceOf(blocks({ xUm: 42_860, yUm: 34_000 }, { w: 2_000, d: 2_000, h: 8_200 }, { x: 14_000, w: 26_000, d: 30_000, h: 8_200 }))).toBe('Place X1 on top.');
    expect(adviceOf(below('Relay_SPDT_SRD05V', { xUm: 45_000, yUm: 35_000 }))).toBe('Place X1 on top.');
  });

  it('advises to solder a module in exactly where that leaves no finding', { timeout: 30_000 }, () => {
    const seen = { solder: 0, not: 0 };
    // The data of the servo has 29 mm on a socket and only 5.2 mm soldered in, so it is left out: it does not shrink that much
    for (const { id } of CATALOG.components.filter((c) => c.shieldBridge && c.id !== 'sg90-180')) {
      for (const [xUm, yUm] of [[40_000, 34_000], [46_000, 53_000], [30_000, 52_000], [61_000, 45_000]]) {
        const doc = moduleBelow(bare(), id, 'socket-on-shield', { xUm, yUm });
        const error = gaps(doc).find((c) => c.severity === 'error');
        if (!error) continue;
        const isAdvised = error.message.includes('directly without the socket');
        const left = all(stackOf(KCOMP, solderedIn(doc, id)));
        expect(left.length === 0, `${id} at ${xUm}, ${yUm}: ${error.message} | ${left.map((c) => c.message).join(' | ')}`).toBe(isAdvised);
        seen[isAdvised ? 'solder' : 'not']++;
      }
    }
    expect(Math.min(seen.solder, seen.not), JSON.stringify(seen)).toBeGreaterThan(10);
  });
});

describe('#173 the same solids, measured in another way', () => {
  it('240 random parts: the gap is there at the named place, and nowhere worse', { timeout: 60_000 }, () => {
    const rnd = makeRandom(173);
    const pick = <T,>(list: ReadonlyArray<T>): T => list[Math.floor(rnd() * list.length)];
    const PARTS = ['DIP8_Socket', 'R_Axial_RM10.16', 'Transistor_TO92', 'LED_D5mm', 'Diode_DO41', 'Buzzer_12mm', 'SW_Tactile_6x6mm'];
    const MODULES = ['bmp280', 'aht10', 'as7331', 'gy302', 'mq2', 'ld2450'];
    const seen = { board: 0, component: 0, free: 0 };
    for (let i = 0; i < 240; i++) {
      const at = { xUm: Math.round(18_000 + rnd() * 46_000), yUm: Math.round(14_000 + rnd() * 40_000) };
      const rotationDeg = pick([0, 90, 180, 270, 37]);
      const mode = pick(['socket-on-shield', 'solder-on-shield'] as const);
      const doc = i % 3 === 0 ? moduleBelow(bare(), pick(MODULES), mode, at, rotationDeg) : below(pick(PARTS), at, { rotationDeg });
      const stack = stackOf(KCOMP, doc);
      const own = ownSolids(stack);
      const label = `${i}: ${doc.parts.at(-1)!.footprintId} at ${at.xUm}, ${at.yUm}, ${rotationDeg}°`;
      const known = new Set(all(stack).filter((c) => c.gapUm === undefined).map((c) => c.bodyBId));
      const found = all(stack).filter((c) => c.gapUm !== undefined);
      const ofBody = (id: string): ShieldSolid[] => baseSolids(stack).filter((o) => o.ownerId === id);
      for (const c of found.filter((q) => q.gapUm! < 0)) {
        expect(Math.abs(gapInColumn(own, ofBody(c.bodyBId), c.xUm!, c.yUm!) - c.gapUm!), `${label}: ${c.message}`).toBeLessThan(5);
      }
      // Samples of everything that the part reaches over
      let worst = Infinity;
      for (const base of baseSolids(stack)) {
        if (known.has(base.ownerId)) continue;
        const b = solidBoundsUm(base);
        for (const o of own) {
          const a = solidBoundsUm(o);
          if (o.z0Um > base.z1Um || o.z1Um <= base.z0Um) continue;
          const [x0, x1, y0, y1] = [Math.max(a.minX, b.minX), Math.min(a.maxX, b.maxX), Math.max(a.minY, b.minY), Math.min(a.maxY, b.maxY)];
          if (x0 >= x1 || y0 >= y1) continue;
          for (let k = 0; k < 49; k++) worst = Math.min(worst, gapInColumn([o], [base], x0 + ((k % 7) + 0.5) * ((x1 - x0) / 7), y0 + (Math.floor(k / 7) + 0.5) * ((y1 - y0) / 7)));
        }
      }
      const isThrough = found.some((c) => c.bodyBId === 'base-board' && c.gapUm! < 0);
      const lowest = Math.min(...own.map((o) => o.z0Um));
      expect(isThrough, label).toBe(lowest < 0);
      if (isThrough) {
        expect(found.map((c) => c.gapUm), label).toEqual([Math.round(lowest)]);
        seen.board++;
        continue;
      }
      const named = Math.min(0, ...found.map((c) => c.gapUm!));
      const names = new Set([...known].map((id) => ofBody(id)[0]?.label?.split(' ')[0]));
      if (worst < 0 && names.size === 0) expect(named, `${label}: ${worst}`).toBeLessThanOrEqual(worst + 5);
      seen[named < 0 ? 'component' : 'free']++;
    }
    // Most components that a part goes through are reported as an overlap of the bodies already
    expect(Math.min(seen.board, seen.component, seen.free), JSON.stringify(seen)).toBeGreaterThan(5);
  });
});
