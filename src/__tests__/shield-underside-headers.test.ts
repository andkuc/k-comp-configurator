// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #172: Parts on the Bottom Side of a Plug-In Shield That Go Through Its Own Pin Headers: the Finding, Its Place & Advice That Works
import { describe, expect, it } from 'vitest';
import { CATALOG } from '../catalog';
import { syncHardwareAndCircuitToShield } from '../core/circuit';
import {
  collidingBodyIds,
  createShieldFromBoard,
  getFootprintDef,
  getPartCourtyardBoundsUm,
  listPlaceableFootprints,
  registerDynamicFootprint,
  runShieldPreflightCheck,
  solidBoundsUm,
  type ShieldSolid
} from '../core/shield';
import type { AssemblyCollisionIssue, Body3dPrimitive, PlacedShieldPart, PointUm, ShieldDocument, ShieldModuleMountMode, ShieldOutlineRectUm } from '../types';
import { depthInside, makeRandom } from './helpers/section-oracle';
import { ESP32, KCOMP, padOf, stackOf, withPart, type TestStack } from './helpers/section-scenes';

const COMPACT = 'compact-header';
const PRESETS = [COMPACT, 'full-cutout'];
/** Middle of the two rows of headers, and a free place between them, above low resistors. */
const [IO_Y, POWER_Y] = [9_910, 58_170];
const FREE: PointUm = { xUm: 48_000, yUm: 54_000 };

const bare = (preset: string = COMPACT): ShieldDocument => createShieldFromBoard(KCOMP, preset);
const all = (doc: ShieldDocument, board = KCOMP): ReadonlyArray<AssemblyCollisionIssue> => stackOf(board, doc).assembly.collisions;
const isHeader = (c: AssemblyCollisionIssue): boolean => c.bodyBId.startsWith('basehdr_');
const ownSolids = ({ scene }: TestStack, id: string): ShieldSolid[] =>
  scene.solids.filter((o) => o.ownerId === id && !['copper', 'plating', 'fill'].includes(o.kind));
const headerSolids = ({ scene }: TestStack): ShieldSolid[] => scene.solids.filter((o) => o.mating && o.kind === 'housing');

const below = (footprintId: string, at: PointUm, extra: Partial<PlacedShieldPart> = {}, preset?: string): ShieldDocument =>
  withPart(bare(preset), footprintId, at, { id: 'x1', refDes: 'X1', side: 'bottom', ...extra });

/** A part of one plain block below the Shield. */
function block(at: PointUm, widthUm: number, depthUm: number, heightUm: number): ShieldDocument {
  const body3d: Body3dPrimitive[] = [{ shape: 'box', xUm: -widthUm / 2, yUm: -depthUm / 2, zUm: 0, widthUm, depthUm, heightUm }];
  registerDynamicFootprint({ ...getFootprintDef('Relay_SPDT_SRD05V')!, id: 'Test_Block172', pads: [], body3d });
  return below('Test_Block172', at, { valueLabel: 'Block' });
}

/** One module on the bottom side in this mount mode, with the middle of its courtyard at this place. */
function withModule(id: string, mode: ShieldModuleMountMode, at: PointUm): ShieldDocument {
  const activeModules = [{ instanceId: 'm0', compId: id, i2cHeader: null, pinMap: {}, customPos: null, rotation: 0 }];
  const sync = (existingShield: ShieldDocument): ShieldDocument => syncHardwareAndCircuitToShield({ board: KCOMP, catalog: CATALOG, activeModules, circuit: null, existingShield }).doc;
  const change = (doc: ShieldDocument, patch: (p: PlacedShieldPart) => Partial<PlacedShieldPart>): ShieldDocument => ({
    ...doc,
    parts: doc.parts.map((p) => (p.role === 'module-bridge' ? { ...p, ...patch(p) } : p))
  });
  const mounted = sync(change(sync(bare()), () => ({ moduleBridgeMode: mode })));
  return change(mounted, (p) => {
    const b = getPartCourtyardBoundsUm({ ...p, xUm: 0, yUm: 0, rotationDeg: 0, side: 'bottom' });
    return { xUm: at.xUm - Math.round((b.minX + b.maxX) / 2), yUm: at.yUm - Math.round((b.minY + b.maxY) / 2), rotationDeg: 0, side: 'bottom' };
  });
}

describe('#172 a part on the bottom side, on the pin headers of the Shield', () => {
  it.each(PRESETS)('%s: an LED and a lying resistor on the first pad of every header are one error each, with their place', (preset) => {
    const doc = bare(preset);
    const headers = doc.parts.filter((p) => p.role === 'base-header');
    expect(headers).toHaveLength(4);
    for (const header of headers) {
      const { xUm, yUm } = padOf(doc, `${header.refDes}.${getFootprintDef(header.footprintId)!.pads[0].name}`);
      for (const footprintId of ['LED_SMD_0805', 'R_Axial_RM10.16']) {
        const label = `${footprintId} on ${header.refDes}`;
        const placed = below(footprintId, { xUm, yUm }, { valueLabel: 'Test' }, preset);
        const stack = stackOf(KCOMP, placed);
        const [issue, ...rest] = stack.assembly.collisions.filter((c) => c.bodyAId === 'x1');
        expect(rest, label).toEqual([]);
        expect(issue.severity, label).toBe('error');
        expect(issue.gapUm, label).toBeUndefined();
        const named = issue.message.match(/^X1 \(Test\) on the bottom side goes through the pin headers of the Shield \((.+)\)\. Move X1 clear of the headers, on this side or on top\.$/)?.[1].split(', ');
        // The resistor is long enough to reach the end of the header beside this one
        expect(named, label).toContain(header.refDes);
        if (footprintId === 'LED_SMD_0805') expect(named, label).toEqual([header.refDes]);
        const first = headers.find((p) => p.id === issue.bodyBId)!;
        expect(named, label).toContain(first.refDes);
        const covers = (o: ShieldSolid): boolean => {
          const b = solidBoundsUm(o);
          return issue.xUm! >= b.minX && issue.xUm! <= b.maxX && issue.yUm! >= b.minY && issue.yUm! <= b.maxY;
        };
        expect([ownSolids(stack, 'x1').some(covers), headerSolids(stack).some((o) => o.ownerId === first.id && covers(o))], label).toEqual([true, true]);
        expect(collidingBodyIds({ collisions: [issue] })).toEqual(new Set(['x1', first.id]));
      }
    }
  });

  it('says nothing about the same parts on top, between the headers, and about a Shield without parts', () => {
    for (const preset of PRESETS) expect(all(bare(preset)), preset).toEqual([]);
    for (const footprintId of ['LED_SMD_0805', 'R_Axial_RM10.16', 'DIP8_Socket']) {
      expect(all(below(footprintId, { xUm: 30_000, yUm: IO_Y }, { side: 'top' })).filter(isHeader), footprintId).toEqual([]);
    }
    expect(all(below('LED_SMD_0805', FREE))).toEqual([]);
  });

  it('names both headers for a part across two of them, still as one finding', () => {
    const hits = all(block({ xUm: 43_180, yUm: IO_Y }, 6_000, 2_000, 2_000));
    expect(hits).toHaveLength(1);
    expect(hits[0].message).toContain('goes through the pin headers of the Shield (HDR_IO_H, HDR_IO_L).');
  });

  it('starts at more than 0.1 mm, and the place lies in both', () => {
    const edge = Math.max(...headerSolids(stackOf(KCOMP, bare())).filter((o) => o.ownerId === 'basehdr_HDR_IO_L').map((o) => solidBoundsUm(o).maxY));
    const at = (overlapUm: number): ReadonlyArray<AssemblyCollisionIssue> => all(block({ xUm: 50_000, yUm: edge + 2_000 - overlapUm }, 4_000, 4_000, 2_000));
    expect(at(100)).toEqual([]);
    expect(at(102)).toEqual([expect.objectContaining({ severity: 'error', bodyBId: 'basehdr_HDR_IO_L', yUm: edge - 51 })]);
  });

  it('a part with an error against the base board keeps that one, little air gives way to the headers', () => {
    // Right through the PCB of the base board
    const relay = all(below('Relay_SPDT_SRD05V', { xUm: 50_000, yUm: POWER_Y }));
    expect(relay.some((c) => c.bodyBId === 'base-board' && c.gapUm === -4_200)).toBe(true);
    expect(relay.filter(isHeader)).toEqual([]);
    // Into the capacitor C11 beside the header
    const wide = all(block({ xUm: 20_000, yUm: 13_500 }, 3_000, 8_000, 3_000));
    expect(wide.some((c) => c.severity === 'error' && c.message.includes('C11_S'))).toBe(true);
    expect(wide.filter(isHeader)).toEqual([]);
    // 0.3 mm above the PCB of the base board
    const tight = (yUm: number): unknown[] => all(block({ xUm: 60_000, yUm }, 3_000, 3_000, 10_700)).map((c) => [c.severity, c.bodyBId, c.gapUm]);
    expect(tight(12_800)).toEqual([['warning', 'base-board', 300]]);
    expect(tight(IO_Y)).toEqual([['error', 'basehdr_HDR_IO_L', undefined]]);
  });

  it('does not touch the findings of other parts', () => {
    // R1 on top has little air above C11, X1 below is on a header
    const doc = withPart(below('LED_SMD_0805', { xUm: 50_000, yUm: IO_Y }), 'R_Axial_RM10.16', { xUm: 23_600, yUm: 22_292 }, { id: 'r1', refDes: 'R1', rotationDeg: 90 });
    const hits = all(doc);
    expect(hits.filter((c) => c.bodyAId === 'r1').some((c) => c.severity === 'warning' && c.gapUm === 85)).toBe(true);
    expect(hits.filter((c) => c.bodyAId === 'x1').map((c) => c.bodyBId)).toEqual(['basehdr_HDR_IO_L']);
  });

  it('a standoff on a header is in the way as well, without the advice to put it on top', () => {
    const standoff = (at: PointUm): ReadonlyArray<AssemblyCollisionIssue> => all(below('Standoff_Hex_FF_M3_L11mm', at));
    expect(standoff({ xUm: 45_000, yUm: 32_000 }).filter(isHeader)).toEqual([]);
    const [issue, ...rest] = standoff({ xUm: 57_000, yUm: POWER_Y });
    expect(rest).toEqual([]);
    expect(issue.bodyBId).toBe('basehdr_HDR_ANALOG');
    expect(issue.message).toMatch(/\. Move X1 clear of the headers\.$/);
  });

  it('is in the coach with its place, so that "Show in section" can lead there', () => {
    const { issues, status } = runShieldPreflightCheck(below('LED_SMD_0805', { xUm: 50_800, yUm: IO_Y }), KCOMP);
    expect(status).toBe('blocked');
    expect(issues.filter((i) => i.category === 'mechanics')).toEqual([
      expect.objectContaining({ code: 'MECH_3D_COLLISION', severity: 'error', partId: 'x1', xUm: 50_800, yUm: IO_Y })
    ]);
  });

  it('changes nothing on a carrier, whose bottom side has no headers between the boards', () => {
    for (const preset of ESP32.mechanical!.shieldPresets!.map((p) => p.id)) {
      const doc = withPart(createShieldFromBoard(ESP32, preset), 'DIP8_Socket', { xUm: 1_270, yUm: 38_100 }, { side: 'bottom' });
      expect(all(doc, ESP32), preset).toEqual([]);
    }
  });
});

describe('#172 the advice', () => {
  /** Looks on a grid of 0.5 mm for a place without a finding, solid by solid against the bodies of the base board. */
  function searchBelow(doc: ShieldDocument, id: string): PlacedShieldPart | null {
    const part = doc.parts.find((p) => p.id === id)!;
    for (const rotationDeg of [0, 90]) {
      const turned = { ...part, xUm: 0, yUm: 0, rotationDeg };
      const stack = stackOf(KCOMP, { ...doc, parts: doc.parts.map((p) => (p === part ? turned : p)) });
      const own = ownSolids(stack, id).map((o) => ({ ...solidBoundsUm(o), z0: o.z0Um }));
      const air = 500;
      const tall = [
        ...stack.assembly.bodies.filter((b) => b.owner === 'base-board').map((b) => ({ ...b.aabbUm, z1: b.aabbUm.maxZ })),
        ...headerSolids(stack).map((o) => ({ ...solidBoundsUm(o), z1: o.z1Um })),
        { minX: 0, minY: 0, maxX: 135_000, maxY: 100_000, z1: 0 }
      ];
      const { minX, minY, maxX, maxY } = stack.scene.shieldBoundsUm;
      const outer: ShieldOutlineRectUm = {
        minX: Math.min(...own.map((o) => o.minX)), minY: Math.min(...own.map((o) => o.minY)),
        maxX: Math.max(...own.map((o) => o.maxX)), maxY: Math.max(...own.map((o) => o.maxY))
      };
      // For each solid only what is high enough to be in its way
      const pairs = own.flatMap((o) => tall.filter((t) => t.z1 > o.z0 - air).map((t) => ({ o, t })));
      for (let y = Math.ceil(minY - outer.minY); y + outer.maxY <= maxY; y += 500) {
        for (let x = Math.ceil(minX - outer.minX); x + outer.maxX <= maxX; x += 500) {
          const hit = pairs.some(({ o, t }) => x + o.minX < t.maxX + air && x + o.maxX > t.minX - air && y + o.minY < t.maxY + air && y + o.maxY > t.minY - air);
          if (!hit) return { ...turned, xUm: x, yUm: y };
        }
      }
    }
    return null;
  }

  it('names the bottom side exactly for the parts and modules that find a place there', { timeout: 60_000 }, () => {
    // Several places on each row: at some of them a part meets a component of the base board first
    const places = [IO_Y, POWER_Y].flatMap((yUm) => [55_000, 34_000, 28_000, 61_000].map((xUm) => ({ xUm, yUm })));
    const parts: Array<[string, (at: PointUm) => ShieldDocument]> = listPlaceableFootprints().map((f) => [f.id, (at) => below(f.id, at)]);
    for (const c of CATALOG.components.filter((q) => q.shieldBridge)) {
      for (const mode of ['solder-on-shield', 'socket-on-shield'] as const) parts.push([`${c.id} ${mode}`, (at) => withModule(c.id, mode, at)]);
    }
    const seen = { here: [] as string[], onlyTop: [] as string[] };
    for (const [name, build] of parts) {
      const doc = places.map(build).find((d) => all(d).some(isHeader));
      const issue = doc && all(doc).find(isHeader);
      const part = doc?.parts.find((p) => p.id === issue?.bodyAId);
      if (!doc || !issue || !part || part.standoff) continue;
      const here = issue.message.includes('on this side');
      const place = searchBelow(doc, part.id);
      expect(place !== null, `${name}: ${issue.message}`).toBe(here);
      if (place) expect(all({ ...doc, parts: doc.parts.map((p) => (p === part ? place : p)) }), `${name} at ${place.xUm}, ${place.yUm}`).toEqual([]);
      else expect(issue.message, name).toMatch(/\)\. Place \w+ on top, clear of the headers\.$/);
      seen[here ? 'here' : 'onlyTop'].push(name);
    }
    expect(Math.min(seen.here.length, seen.onlyTop.length), JSON.stringify(seen)).toBeGreaterThan(3);
    // 9.5 mm high, so it fits below the Shield, but nowhere between the components of the base board
    expect(seen.onlyTop).toContain('Buzzer_12mm');
  });

  it('a cutout is no place for a part, and a place that needs a quarter turn counts', () => {
    const { minX, maxX } = stackOf(KCOMP, bare()).scene.shieldBoundsUm;
    /** Advice for a block on the upper row, when a cutout from this height on takes the room between the headers. */
    const advice = (widthUm: number, depthUm: number, fromUm: number): string => {
      const doc = block({ xUm: 50_000, yUm: IO_Y }, widthUm, depthUm, 2_000);
      const [x0, x1, toUm] = [minX + 1_000, maxX - 1_000, 56_800];
      const polygon = [{ xUm: x0, yUm: fromUm }, { xUm: x1, yUm: fromUm }, { xUm: x1, yUm: toUm }, { xUm: x0, yUm: toUm }];
      const cut = { ...doc, outline: { ...doc.outline, cutouts: [{ id: 'w', polygon }] } };
      return all(cut).find(isHeader)!.message.replace(/^.*\)\. /, '');
    };
    const [here, onlyTop] = ['Move X1 clear of the headers, on this side or on top.', 'Place X1 on top, clear of the headers.'];
    // Only narrow edges around the headers are left, then a strip of 5.3 mm below the upper row as well
    expect(advice(5_000, 5_000, 11_300)).toBe(onlyTop);
    expect(advice(5_000, 5_000, 17_000)).toBe(here);
    expect([advice(12_000, 5_000, 17_000), advice(5_000, 12_000, 17_000)]).toEqual([here, here]);
    expect(advice(6_000, 12_000, 17_000)).toBe(onlyTop);
  });
});

describe('#172 the same solids, measured in another way', () => {
  it('300 random parts: a finding exactly where a point lies in the part and in a header', { timeout: 60_000 }, () => {
    const rnd = makeRandom(172);
    const pick = <T,>(list: ReadonlyArray<T>): T => list[Math.floor(rnd() * list.length)];
    const PARTS = ['DIP8_Socket', 'R_Axial_RM10.16', 'Transistor_TO92', 'LED_D5mm', 'Diode_DO41', 'LED_SMD_0805'];
    const seen = { hit: 0, free: 0, close: 0, other: 0 };
    for (let i = 0; i < 300; i++) {
      const at = { xUm: Math.round(18_000 + rnd() * 46_000), yUm: Math.round(pick([IO_Y, POWER_Y]) + (rnd() - 0.5) * 16_000) };
      const rotationDeg = rnd() < 0.5 ? pick([0, 90, 180, 270]) : Math.round(rnd() * 360);
      const doc = below(pick(PARTS), at, { rotationDeg });
      const label = `${i}: ${doc.parts.at(-1)!.footprintId} at ${at.xUm}, ${at.yUm}, ${rotationDeg}°`;
      const stack = stackOf(KCOMP, doc);
      const issue = stack.assembly.collisions.find(isHeader);
      if (stack.assembly.collisions.some((c) => c.severity === 'error' && !isHeader(c))) {
        expect(issue, label).toBeUndefined();
        seen.other++;
        continue;
      }
      const own = ownSolids(stack, 'x1');
      const headers = headerSolids(stack);
      /** How deep a point lies in the part and in a header at once. */
      const depthAt = (x: number, y: number): number => {
        let best = 0;
        for (const s of headers) {
          const b = solidBoundsUm(s);
          if (x <= b.minX || x >= b.maxX || y <= b.minY || y >= b.maxY) continue;
          for (const o of own) {
            for (const k of [0.1, 0.3, 0.5, 0.7, 0.9]) {
              const z = o.z0Um + k * (o.z1Um - o.z0Um);
              best = Math.max(best, Math.min(depthInside(s, x, y, z), depthInside(o, x, y, z)));
            }
          }
        }
        return best;
      };
      if (issue) {
        expect(depthAt(issue.xUm!, issue.yUm!), `${label}: the place`).toBeGreaterThan(0);
        seen.hit++;
        continue;
      }
      let deepest = 0;
      const reach = own.map(solidBoundsUm);
      const [minX, maxX] = [Math.min(...reach.map((b) => b.minX)), Math.max(...reach.map((b) => b.maxX))];
      const [minY, maxY] = [Math.min(...reach.map((b) => b.minY)), Math.max(...reach.map((b) => b.maxY))];
      for (const y0 of [IO_Y, POWER_Y]) {
        for (let y = y0 - 1_200; y <= y0 + 1_200; y += 150) {
          if (y < minY || y > maxY) continue;
          for (let x = minX + 50; x < maxX; x += 150) deepest = Math.max(deepest, depthAt(x, y));
        }
      }
      expect(deepest, label).toBeLessThanOrEqual(51);
      seen[deepest > 0 ? 'close' : 'free']++;
    }
    expect(Math.min(seen.hit, seen.free), JSON.stringify(seen)).toBeGreaterThan(50);
  });
});
