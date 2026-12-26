// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #167: Parts on a Carrier That Go Through the Socket Strips of the DevKit: the Finding, Its Place & Advice That Works
import { describe, expect, it } from 'vitest';
import { CATALOG } from '../catalog';
import { syncHardwareAndCircuitToShield } from '../core/circuit';
import { collidingBodyIds, createShieldFromBoard, getFootprintDef, getPartCourtyardBoundsUm, registerDynamicFootprint, runShieldPreflightCheck, solidBoundsUm, type ShieldSolid } from '../core/shield';
import { sharedPlace } from '../core/shield/section/headroom';
import type { AssemblyCollisionIssue, Body3dPrimitive, PlacedShieldPart, PointUm, ShieldDocument, ShieldModuleMountMode } from '../types';
import { depthInside, makeRandom } from './helpers/section-oracle';
import { ESP32, KCOMP, stackOf, withPart, type TestStack } from './helpers/section-scenes';

const WING = 'wing-carrier-70x76';
const COMPACT = 'compact-carrier-35x72';
/** Middle of the strip on the left and on the right, and of the room between them. */
const [J1_X, MIDDLE_X, J3_X] = [1_270, 12_700, 24_130];
const MIDDLE_Y = 38_100;
const MODES = ['solder-on-shield', 'socket-on-shield'] as const;

const carrier = (preset: string = WING): ShieldDocument => createShieldFromBoard(ESP32, preset);
const all = (doc: ShieldDocument, board = ESP32): ReadonlyArray<AssemblyCollisionIssue> => stackOf(board, doc).assembly.collisions;
const isStrip = (c: AssemblyCollisionIssue): boolean => c.bodyBId.startsWith('basehdr_');
const socketsOf = ({ scene }: TestStack): ShieldSolid[] => scene.solids.filter((o) => o.mating && o.kind === 'housing');

/** One module in this mount mode, with its middle at this place. */
function withModule(id: string, mode: ShieldModuleMountMode, at: PointUm, rotationDeg = 0, preset: string = WING): ShieldDocument {
  const activeModules = [{ instanceId: 'm0', compId: id, i2cHeader: null, pinMap: {}, customPos: null, rotation: 0 }];
  const sync = (existingShield: ShieldDocument): ShieldDocument => syncHardwareAndCircuitToShield({ board: ESP32, catalog: CATALOG, activeModules, circuit: null, existingShield }).doc;
  const change = (doc: ShieldDocument, patch: (p: PlacedShieldPart) => Partial<PlacedShieldPart>): ShieldDocument => ({
    ...doc,
    parts: doc.parts.map((p) => (p.role === 'module-bridge' ? { ...p, ...patch(p) } : p))
  });
  const mounted = sync(change(sync(carrier(preset)), () => ({ moduleBridgeMode: mode })));
  return change(mounted, (p) => {
    const b = getPartCourtyardBoundsUm({ ...p, xUm: 0, yUm: 0, rotationDeg });
    return { xUm: at.xUm - Math.round((b.minX + b.maxX) / 2), yUm: at.yUm - Math.round((b.minY + b.maxY) / 2), rotationDeg };
  });
}

/** A part of plain solids. */
function withBlock(doc: ShieldDocument, id: string, at: PointUm, ...body3d: Body3dPrimitive[]): ShieldDocument {
  registerDynamicFootprint({ ...getFootprintDef('Relay_SPDT_SRD05V')!, id: `Test_${id}`, pads: [], body3d });
  return withPart(doc, `Test_${id}`, at, { id: id.toLowerCase(), refDes: id, valueLabel: 'Block' });
}
const cube = (heightUm: number, more: Partial<{ xUm: number; yUm: number; zUm: number }> = {}): Body3dPrimitive => ({
  shape: 'box', xUm: -4_000, yUm: -4_000, zUm: 0, widthUm: 8_000, depthUm: 8_000, heightUm, ...more
});

describe('#167 a part on the socket strips of the DevKit', () => {
  it.each([WING, COMPACT])('%s: a module soldered across a strip is one error at the strip, between the strips it is none', (preset) => {
    const doc = withModule('gy302', 'solder-on-shield', { xUm: J3_X, yUm: MIDDLE_Y }, 0, preset);
    const [issue, ...rest] = all(doc);
    expect(rest).toEqual([]);
    expect(issue).toMatchObject({ severity: 'error', bodyAId: 'mod_m0', bodyBId: 'basehdr_J3', xUm: J3_X });
    expect(issue.gapUm).toBeUndefined();
    const advice = preset === WING ? 'Move M1 beside that board or between its sockets.' : 'Move M1 between its sockets or connect it by cable beside that board.';
    expect(issue.message).toBe(`M1 (GY-302 (BH1750)) goes through the sockets of the ESP32-S3 DevKit (J3). ${advice}`);
    expect(collidingBodyIds({ collisions: [issue] })).toEqual(new Set(['mod_m0', 'basehdr_J3']));
    expect(all(withModule('gy302', 'solder-on-shield', { xUm: MIDDLE_X, yUm: MIDDLE_Y }, 0, preset))).toEqual([]);
  });

  it('a module on a low socket is reported too, with both strips, and between them it is not', () => {
    const across = all(withModule('ld2450', 'socket-on-shield', { xUm: MIDDLE_X, yUm: MIDDLE_Y }));
    expect(across.map((c) => c.message)).toEqual([expect.stringContaining('goes through the sockets of the ESP32-S3 DevKit (J1, J3).')]);
    expect(all(withModule('ld2450', 'socket-on-shield', { xUm: MIDDLE_X, yUm: MIDDLE_Y }, 90))).toEqual([]);
  });

  it('a low part counts as well, and one that goes through the DevKit has only that finding', () => {
    const at = { xUm: J1_X, yUm: MIDDLE_Y };
    expect(all(withPart(carrier(), 'DIP8_Socket', at, { id: 'u1' })).map((c) => [c.bodyAId, c.bodyBId])).toEqual([['u1', 'basehdr_J1']]);
    expect(all(withPart(carrier(), 'Relay_SPDT_SRD05V', at, { id: 'k1' })).map((c) => [c.bodyBId, c.gapUm])).toEqual([['base-board', -4_200]]);
    // Little air below the DevKit is a warning, so here the strip is what counts
    const tight = all(withBlock(carrier(), 'B1', at, cube(10_700)));
    expect(tight.map((c) => [c.severity, c.bodyBId, c.gapUm])).toEqual([['error', 'basehdr_J1', undefined]]);
    // Between the strips it would still have too little air
    expect(tight[0].message).toContain('). Move B1 beside that board.');
  });

  it('starts at more than 0.1 mm, and the place lies in both', () => {
    const edge = Math.max(...socketsOf(stackOf(ESP32, carrier())).filter((o) => o.ownerId === 'basehdr_J1').map((o) => solidBoundsUm(o).maxX));
    const at = (overlapUm: number): ReadonlyArray<AssemblyCollisionIssue> => all(withBlock(carrier(), 'B1', { xUm: edge + 4_000 - overlapUm, yUm: MIDDLE_Y }, cube(3_000)));
    expect(at(100)).toEqual([]);
    expect(at(102)).toEqual([expect.objectContaining({ severity: 'error', xUm: edge - 51 })]);
  });

  it('says nothing about the DevKit itself, its standoffs and parts on the bottom side, but a standoff on a strip is in the way', () => {
    for (const preset of [WING, COMPACT]) expect(all(carrier(preset)), preset).toEqual([]);
    const at = { xUm: J1_X, yUm: MIDDLE_Y };
    expect(all(withPart(carrier(), 'DIP8_Socket', at, { side: 'bottom' })).filter(isStrip)).toEqual([]);
    const standoff = (place: PointUm): ReadonlyArray<AssemblyCollisionIssue> => all(withPart(carrier(), 'Standoff_Hex_FF_M3_L11mm', place, { id: 's1', side: 'top' }));
    expect(standoff({ xUm: MIDDLE_X, yUm: MIDDLE_Y })).toEqual([]);
    expect(standoff(at).map((c) => c.bodyBId)).toEqual(['basehdr_J1']);
  });

  it('does not hide what the same part hits on top of the DevKit', () => {
    // Low in the strip, and with an arm over the metal can of the radio module
    const doc = withBlock(carrier(), 'B1', { xUm: -2_000, yUm: 16_500 }, cube(5_000), cube(3_000, { xUm: 9_000, zUm: 13_000 }));
    const hits = all(doc);
    expect(hits.filter(isStrip)).toHaveLength(1);
    expect(hits.some((c) => c.bodyBId.startsWith('base_body_'))).toBe(true);
  });

  it('is in the coach with its place, so that "Show in section" can lead there', () => {
    const { issues } = runShieldPreflightCheck(withModule('gy302', 'solder-on-shield', { xUm: J3_X, yUm: MIDDLE_Y }), ESP32);
    const mechanics = issues.filter((i) => i.category === 'mechanics');
    expect(mechanics).toEqual([expect.objectContaining({ code: 'MECH_3D_COLLISION', severity: 'error', partId: 'mod_m0', xUm: J3_X, yUm: expect.any(Number) })]);
  });

  it('changes nothing on the K-Comp V2', () => {
    const doc = withPart(createShieldFromBoard(KCOMP), 'DIP8_Socket', { xUm: 30_000, yUm: 9_910 });
    expect(all(doc, KCOMP).filter(isStrip)).toEqual([]);
  });
});

describe('#167 the advice', () => {
  const MODULES = CATALOG.components.filter((c) => c.shieldBridge && c.shieldBridge.defaultMode !== 'cable-breakout').map((c) => c.id);
  /** 20.5 mm between strips that are 20.36 mm apart: that is no finding yet, but nothing to advise. */
  const TIGHT = 'tcs34725';

  it('works for every module: at a place that it names there is no finding, and between the sockets is left out only when it does not work', { timeout: 60_000 }, () => {
    const seen = { between: 0, notBetween: 0, beside: 0, notBeside: 0 };
    for (const id of MODULES) {
      for (const mode of MODES) {
        const [issue] = all(withModule(id, mode, { xUm: J3_X, yUm: MIDDLE_Y })).filter(isStrip);
        if (!issue) continue;
        const isClean = (xUm: number, preset?: string): boolean =>
          [0, 90].some((turn) => all(withModule(id, mode, { xUm, yUm: MIDDLE_Y }, turn, preset)).length === 0);
        const between = issue.message.includes('between its sockets');
        if (id === TIGHT) expect(between, id).toBe(false);
        else expect(isClean(MIDDLE_X), `${id} ${mode} between the sockets`).toBe(between);
        seen[between ? 'between' : 'notBetween']++;
        const beside = issue.message.includes('Move M1 beside that board');
        // Middle of the room to the right of the DevKit
        if (beside) expect(isClean(36_550), `${id} ${mode} beside`).toBe(true);
        seen[beside ? 'beside' : 'notBeside']++;
      }
    }
    expect(Math.min(seen.between, seen.notBetween, seen.beside), JSON.stringify(seen)).toBeGreaterThan(0);
  });
});

describe('#167 the same solids, measured in another way', () => {
  it('a lead at an angle counts with its own outline, not with the box around it', () => {
    const base = { id: 0, ownerId: 'x', board: 'shield', z0Um: 0, z1Um: 1_000 } as const;
    const lead: ShieldSolid = { ...base, kind: 'lead', shape: 'bar', from: { xUm: 0, yUm: 0 }, to: { xUm: 3_000, yUm: 3_000 }, radiusUm: 300 };
    const socket = (minX: number, minY: number): ShieldSolid => ({ ...base, kind: 'housing', shape: 'box', minX, minY, maxX: minX + 1_000, maxY: minY + 1_000 });
    expect(sharedPlace(lead, socket(2_200, -200))).toBeNull();
    expect(sharedPlace(lead, socket(1_000, 1_000))).toEqual({ xUm: 1_500, yUm: 1_500 });
    expect(sharedPlace(lead, { ...socket(1_000, 1_000), z0Um: 900, z1Um: 2_000 })).toBeNull();
  });

  it('400 random parts: a finding exactly where a point lies in the part and in a strip', { timeout: 60_000 }, () => {
    const rnd = makeRandom(167);
    const pick = <T,>(list: ReadonlyArray<T>): T => list[Math.floor(rnd() * list.length)];
    const PARTS = ['DIP8_Socket', 'R_Axial_RM10.16', 'Transistor_TO92', 'LED_D5mm', 'Diode_DO41', 'C_Elec_D5_RM2.0', 'LED_SMD_0805'];
    const seen = { hit: 0, free: 0, close: 0, through: 0 };
    for (let i = 0; i < 400; i++) {
      const at = { xUm: Math.round(pick([J1_X, J3_X]) + (rnd() - 0.5) * 24_000), yUm: Math.round(6_000 + rnd() * 64_000) };
      const rotationDeg = rnd() < 0.5 ? pick([0, 90, 180, 270]) : Math.round(rnd() * 360);
      const doc = rnd() < 0.7
        ? withPart(carrier(), pick(PARTS), at, { id: 'x1', rotationDeg })
        : withModule(pick(['gy302', 'bmp280', 'ld2450']), pick(MODES), at, rotationDeg);
      const part = doc.parts.find((p) => p.id === 'x1' || p.role === 'module-bridge')!;
      const label = `${i}: ${part.footprintId} at ${part.xUm}, ${part.yUm}, ${rotationDeg}°`;
      const stack = stackOf(ESP32, doc);
      if (stack.assembly.collisions.some((c) => (c.gapUm ?? 0) < 0)) {
        expect(stack.assembly.collisions.filter(isStrip), label).toEqual([]);
        seen.through++;
        continue;
      }
      const own = stack.scene.solids.filter((o) => o.ownerId === part.id && !['copper', 'plating', 'fill'].includes(o.kind));
      const strips = socketsOf(stack);
      /** How deep a point lies in the part and in a strip at once. */
      const depthAt = (x: number, y: number): number => {
        let best = 0;
        for (const s of strips) {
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
      const issue = stack.assembly.collisions.find(isStrip);
      if (issue) {
        expect(depthAt(issue.xUm!, issue.yUm!), `${label}: the place`).toBeGreaterThan(0);
        seen.hit++;
        continue;
      }
      let deepest = 0;
      const reach = own.map(solidBoundsUm);
      const [minX, maxX] = [Math.min(...reach.map((b) => b.minX)), Math.max(...reach.map((b) => b.maxX))];
      const [minY, maxY] = [Math.min(...reach.map((b) => b.minY)), Math.max(...reach.map((b) => b.maxY))];
      for (const x0 of [J1_X, J3_X]) {
        for (let x = x0 - 1_200; x <= x0 + 1_200; x += 150) {
          if (x < minX || x > maxX) continue;
          for (let y = minY + 50; y < maxY; y += 150) deepest = Math.max(deepest, depthAt(x, y));
        }
      }
      expect(deepest, label).toBeLessThanOrEqual(51);
      seen[deepest > 0 ? 'close' : 'free']++;
    }
    expect(Math.min(seen.hit, seen.free), JSON.stringify(seen)).toBeGreaterThan(50);
  });
});
