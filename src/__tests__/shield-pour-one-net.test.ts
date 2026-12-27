// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #202: Zones of one net that meet are one piece of copper: counted once, the same in the Gerber file, alive as soon as one of
// them reaches a pad, and inside each other with the settings of the zone that comes first.
import { describe, expect, it } from 'vitest';
import { FillRule, difference, intersect } from 'clipper2-ts';
import { BOARDS } from '../boards';
import {
  computeShieldCopperPours,
  createDefaultGndZone,
  createFabFrame,
  createShieldFromBoard,
  generateShieldGerbers,
  resolveAllPads,
  toFabPolygon,
  type ComputedPourIsland
} from '../core/shield';
import type { IntUm, PointUm, ShieldCopperZone, ShieldDocument } from '../types';
import { closerThanMm2, copperOf, gerberRegions, mm2, pathOf, sharedMm2 } from './helpers/copper-area';

const KCOMP = BOARDS['kcomp-v2'];
const DOC = createShieldFromBoard(KCOMP);
const rect = (x0: IntUm, y0: IntUm, x1: IntUm, y1: IntUm): PointUm[] =>
  [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([xUm, yUm]) => ({ xUm, yUm }));
const zone = (id: string, netId: string, polygon: PointUm[], more: Partial<ShieldCopperZone> = {}): ShieldCopperZone =>
  ({ ...createDefaultGndZone(DOC, 'B.Cu'), id, netId, polygon, ...more });
const withZones = (...zones: ShieldCopperZone[]): ShieldDocument => ({ ...DOC, zones });
const poursOf = (...zones: ShieldCopperZone[]) => computeShieldCopperPours(withZones(...zones), KCOMP);
const idsOf = (islands: ReadonlyArray<ComputedPourIsland>): string[] => islands.map((i) => i.zoneId).sort();

const PAD_5V = resolveAllPads(DOC).find((p) => p.netId === 'NET_5V' && p.layers.includes('B.Cu'))!;
const [PX, PY] = [PAD_5V.xUm, PAD_5V.yUm];
/** AT_PAD holds the 5V pad, NEXT overlaps it and reaches into the free middle, THIRD only meets NEXT. */
const AT_PAD = rect(PX - 4_000, PY - 9_000, PX + 4_000, PY + 2_000);
const NEXT = rect(PX - 12_000, PY - 22_000, PX + 14_000, PY - 7_000);
const THIRD = rect(PX + 12_000, PY - 34_000, PX + 20_000, PY - 20_000);
const pourOf = (more: Partial<ShieldCopperZone> = {}): ShieldCopperZone => ({ ...createDefaultGndZone(DOC, 'B.Cu'), ...more });
/** Around some GND pads at the edge of the board, and inside the pour. */
const GND_PADS = resolveAllPads(DOC).filter((p) => p.netId === 'NET_GND' && p.layers.includes('B.Cu'));
const AT_GND = rect(GND_PADS[0].xUm - 6_000, GND_PADS[0].yUm - 4_000, GND_PADS[0].xUm + 6_000, GND_PADS[0].yUm + 4_000);

describe('#202 zones of one net that overlap', () => {
  it('are one piece of copper that counts once', () => {
    const { islands, totalAreaMm2 } = poursOf(zone('a', 'NET_5V', AT_PAD), zone('b', 'NET_5V', NEXT));
    expect(islands).toHaveLength(1);
    expect(totalAreaMm2).toBeCloseTo(mm2(copperOf(islands)), 1);
    const [a, b] = [AT_PAD, NEXT].map((polygon, i) => mm2(copperOf(poursOf(zone(`z${i}`, 'NET_5V', polygon, { removeDeadCopper: false })).islands)));
    expect(totalAreaMm2).toBeGreaterThan(Math.max(a, b));
    // 8 mm x 2 mm lie in both
    expect(totalAreaMm2).toBeCloseTo(a + b - 16, 0);
  });

  it('are the same in the Gerber file, also when only one of them has thermal reliefs or more clearance', () => {
    const frame = createFabFrame(DOC);
    for (const more of [{ thermalRelief: false }, { clearanceUm: 900 }, {}]) {
      for (const [first, second] of [[{}, more], [more, {}]]) {
        const doc = withZones(zone('a', 'NET_GND', rect(20_000, 2_000, 50_000, 20_000), first), zone('b', 'NET_GND', rect(20_000, 2_000, 66_000, 24_000), second));
        const { islands } = computeShieldCopperPours(doc, KCOMP);
        const picture = copperOf(islands.map((i) => ({ ...i, outer: toFabPolygon(i.outer, frame), holes: i.holes.map((h) => toFabPolygon(h, frame)) })));
        const made = gerberRegions(generateShieldGerbers(doc, KCOMP).bCu);
        expect(mm2(difference(picture, made, FillRule.NonZero)), JSON.stringify([first, second])).toBeCloseTo(0, 2);
        expect(mm2(made)).toBeCloseTo(mm2(picture), 2);
      }
    }
  });

  it('live as soon as one of them reaches a pad, in every order and over several zones', () => {
    const chain = [zone('a', 'NET_5V', AT_PAD), zone('b', 'NET_5V', NEXT), zone('c', 'NET_5V', THIRD)];
    for (const priorities of [[0, 0, 0], [2, 1, 0], [0, 1, 2], [1, 2, 0]]) {
      const { islands, removedDeadIslands, displaced } = poursOf(...chain.map((z, i) => ({ ...z, priority: priorities[i] })));
      expect(islands, priorities.join()).toHaveLength(1);
      expect(islands[0].areaMm2).toBeGreaterThan(500);
      expect([removedDeadIslands, displaced.length]).toEqual([0, 0]);
    }
    // Without the zone at the pad nothing connects the other two
    expect(poursOf(chain[1], chain[2])).toMatchObject({ islands: [], removedDeadIslands: 2 });
    expect(poursOf(chain[0], chain[2]).islands.map((i) => i.zoneId)).toEqual(['a']);
  });

  it('a slanted joint leaves no crack', () => {
    const slanted = [{ xUm: PX - 3_333, yUm: PY - 6_101 }, { xUm: PX + 9_777, yUm: PY - 4_017 }, { xUm: PX + 7_013, yUm: PY - 25_555 }, { xUm: PX - 9_991, yUm: PY - 19_333 }];
    const { islands } = poursOf(zone('a', 'NET_5V', AT_PAD), zone('b', 'NET_5V', slanted));
    expect(islands).toHaveLength(1);
    for (const hole of islands[0].holes) expect(mm2([pathOf(hole)])).toBeGreaterThan(0.5);
  });

  it('zones that do not touch keep their own copper, and so do zones of other nets', () => {
    const far = rect(PX - 4_000, PY - 34_000, PX + 4_000, PY - 26_000);
    const zones = [zone('a', 'NET_5V', AT_PAD), zone('b', 'NET_5V', far, { removeDeadCopper: false }), zone('c', 'NET_3V3', NEXT, { removeDeadCopper: false })];
    const { islands } = poursOf(...zones);
    expect(idsOf(islands)).toEqual(['a', 'b', 'c']);
    expect(sharedMm2(copperOf(islands.filter((i) => i.netId === 'NET_5V')), copperOf(islands.filter((i) => i.netId === 'NET_3V3')))).toBe(0);
    for (const z of [zones[0], zones[1]]) {
      const before = poursOf(z).islands;
      expect(mm2(difference(copperOf(islands.filter((i) => i.zoneId === z.id)), copperOf(before), FillRule.NonZero))).toBe(0);
    }
  });
});

describe('#202 a zone drawn by hand inside the pour of its net', () => {
  const foreignPads = resolveAllPads(DOC).filter((p) => p.netId !== 'NET_GND' && p.layers.includes('B.Cu') && p.xUm > AT_GND[0].xUm + 1_500 && p.xUm < AT_GND[1].xUm - 1_500 && p.yUm > AT_GND[0].yUm && p.yUm < AT_GND[2].yUm);
  const discsOf = foreignPads.map((p) => [{ x: p.xUm, y: p.yUm }]);
  const around = (radiusUm: number) => discsOf.map(([c]) => Array.from({ length: 180 }, (_, i) => ({ x: Math.round(c.x + radiusUm * Math.cos((i * Math.PI) / 90)), y: Math.round(c.y + radiusUm * Math.sin((i * Math.PI) / 90)) })));

  it('keeps its own clearance there', () => {
    expect(foreignPads.length).toBeGreaterThan(0);
    const pour = pourOf();
    const wide = poursOf(zone('h', 'NET_GND', AT_GND, { clearanceUm: 900 }), pour).islands;
    const pads = around(Math.min(...foreignPads.map((p) => Math.min(p.widthUm, p.heightUm))) / 2);
    expect(closerThanMm2(pads, copperOf(poursOf(pour).islands), 880)).toBeGreaterThan(0.1);
    expect(closerThanMm2(pads, copperOf(wide), 880)).toBe(0);
    expect(new Set(idsOf(wide))).toEqual(new Set([pour.id]));
  });

  it('keeps its own way to join pads there, and the pour keeps its own around it', () => {
    const inside = [pathOf(AT_GND)];
    const near = (doc: ReturnType<typeof poursOf>): number => mm2(intersect(copperOf(doc.islands), inside, FillRule.NonZero));
    const [solid, thermal] = [false, true].map((thermalRelief) => near(poursOf(pourOf({ thermalRelief }))));
    expect(solid).toBeGreaterThan(thermal + 0.5);
    expect(near(poursOf(zone('h', 'NET_GND', AT_GND, { thermalRelief: false }), pourOf()))).toBeCloseTo(solid, 1);
    expect(near(poursOf(zone('h', 'NET_GND', AT_GND), pourOf({ thermalRelief: false })))).toBeCloseTo(thermal, 1);
  });

  it('is dead when a zone of another net cuts it off from the pour', () => {
    const inner = rect(PX - 2_000, 30_000, PX + 2_000, 34_000);
    const ring = rect(PX - 8_000, 24_000, PX + 8_000, 40_000);
    const zones = [zone('g', 'NET_GND', inner, { priority: 5 }), zone('v', 'NET_3V3', ring, { priority: 3, removeDeadCopper: false }), pourOf()];
    const { islands } = poursOf(...zones);
    expect(idsOf(islands).filter((id) => id === 'g')).toEqual([]);
    expect(sharedMm2(copperOf(islands.filter((i) => i.netId === 'NET_GND')), [pathOf(inner)])).toBe(0);
    expect(idsOf(poursOf(zones[0], pourOf()).islands)).not.toContain('g');
    expect(sharedMm2(copperOf(poursOf(zones[0], pourOf()).islands), [pathOf(inner)])).toBeCloseTo(16, 1);
  });
});
