// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #199: Copper zones of different nets on one layer leave room for each other, in the picture and in every file for the
// fab. #200: The KiCad file holds the fill as it is, with its holes and without a wider edge.
import { beforeEach, describe, expect, it } from 'vitest';
import { FillRule, union } from 'clipper2-ts';
import { BOARDS } from '../boards';
import {
  buildShieldManufacturingFiles,
  checkPourOverlaps,
  computeShieldCopperPours,
  createDefaultGndZone,
  createFabFrame,
  createShieldFromBoard,
  generateShieldCncIsolationSvg,
  generateShieldGerbers,
  generateShieldKicadPcb,
  getDesignRulesPreset,
  orderZonesForFill,
  resolveAllPads,
  runShieldPreflightCheck,
  toFabPolygon,
  type ComputedPourIsland
} from '../core/shield';
import { fractureIslandUm } from '../core/shield/export/fracture';
import { setLocale } from '../i18n';
import type { CopperLayerId, FabProfileId, IntUm, PointUm, ShieldCopperZone, ShieldDocument } from '../types';
import { ShieldSessionStore } from '../workspaces/views/shield/session-store';
import { closerThanMm2, copperOf, gerberRegions, mm2, pathOf, sharedMm2 } from './helpers/copper-area';
import { state } from './helpers/project-state';

const KCOMP = BOARDS['kcomp-v2'];
const rect = (x0: IntUm, y0: IntUm, x1: IntUm, y1: IntUm): PointUm[] =>
  [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([xUm, yUm]) => ({ xUm, yUm }));
/** In the free middle of the board; LARGE lies around it, BESIDE overlaps a part of it. */
const SMALL = rect(20_000, 24_000, 34_000, 36_000);
const LARGE = rect(10_000, 16_000, 50_000, 44_000);
const BESIDE = rect(28_000, 30_000, 46_000, 42_000);

function boardWith(profile: FabProfileId = 'fab-standard-2layer'): ShieldDocument {
  const doc = createShieldFromBoard(KCOMP);
  // A signal goes through SMALL and LARGE on both layers, so their copper has more than one contour
  const trace = (layer: CopperLayerId) => ({ id: `tr_${layer}`, netId: 'NET_D9', layer, x1Um: 24_000, y1Um: 28_000, x2Um: 30_000, y2Um: 31_000, widthUm: 600 });
  return { ...doc, rules: getDesignRulesPreset(profile), traces: [trace('F.Cu'), trace('B.Cu')] };
}

function drawn(doc: ShieldDocument, netId: string, polygon: PointUm[], more: Partial<ShieldCopperZone> = {}): ShieldCopperZone {
  return { ...createDefaultGndZone(doc, more.layer ?? 'B.Cu'), id: `zone_${netId}`, netId, polygon, removeDeadCopper: false, ...more };
}
const withZones = (doc: ShieldDocument, ...zones: ShieldCopperZone[]): ShieldDocument => ({ ...doc, zones });
const poursOf = (doc: ShieldDocument) => computeShieldCopperPours(doc, KCOMP);
const copperOfNet = (islands: ReadonlyArray<ComputedPourIsland>, netId: string) => copperOf(islands.filter((i) => i.netId === netId));

beforeEach(() => setLocale('en'));

describe('#199 zones of different nets', () => {
  const profiles: FabProfileId[] = ['fab-standard-2layer', 'lab-cnc-mill'];
  const layers: CopperLayerId[] = ['B.Cu', 'F.Cu'];
  it.each(profiles.flatMap((p) => layers.map((l) => [p, l] as const)))('the GND pour keeps its clearance to a 5V zone drawn by hand (%s, %s)', (profile, layer) => {
    const doc = boardWith(profile);
    const five = drawn(doc, 'NET_5V', SMALL, { layer });
    const alone = copperOf(poursOf(withZones(doc, five)).islands);
    for (const zones of [[five, createDefaultGndZone(doc, layer)], [createDefaultGndZone(doc, layer), five]]) {
      const { islands, displaced } = poursOf(withZones(doc, ...zones));
      const [v5, gnd] = [copperOfNet(islands, 'NET_5V'), copperOfNet(islands, 'NET_GND')];
      expect(mm2(v5)).toBeCloseTo(mm2(alone), 3);
      expect(mm2(gnd)).toBeGreaterThan(1_000);
      expect(closerThanMm2(v5, gnd, five.clearanceUm - 1)).toBe(0);
      // and it does not give away more room than that
      expect(closerThanMm2(v5, gnd, five.clearanceUm + 20)).toBeGreaterThan(0);
      expect(displaced).toEqual([]);
    }
  });

  it('keep the larger of their two clearances, also at the corners', () => {
    const doc = boardWith();
    for (const [mine, other] of [[250, 900], [900, 250]]) {
      const { islands } = poursOf(withZones(doc, drawn(doc, 'NET_5V', SMALL, { clearanceUm: mine }), drawn(doc, 'NET_3V3', LARGE, { clearanceUm: other })));
      expect(closerThanMm2(copperOfNet(islands, 'NET_5V'), copperOfNet(islands, 'NET_3V3'), 899)).toBe(0);
    }
  });

  it('zones on different layers, zones of one net and a zone that was cleared do not push each other away', () => {
    const doc = boardWith();
    const areaOf = (...zones: ShieldCopperZone[]): number => mm2(copperOf(poursOf(withZones(doc, ...zones)).islands.filter((i) => i.netId === 'NET_GND')));
    const pour = createDefaultGndZone(doc, 'B.Cu');
    const free = areaOf(pour);
    expect(areaOf(pour, drawn(doc, 'NET_5V', SMALL, { layer: 'F.Cu' }))).toBeCloseTo(free, 3);
    expect(areaOf(pour, drawn(doc, 'NET_5V', SMALL, { poured: false }))).toBeCloseTo(free, 3);
    expect(areaOf(pour, drawn(doc, 'NET_GND', SMALL))).toBeCloseTo(free, 0);
    expect(areaOf(pour, drawn(doc, 'NET_5V', SMALL))).toBeLessThan(free - 150);
  });

  it('come in this order: drawn by hand, higher priority, smaller zone', () => {
    const doc = boardWith();
    const pour = { ...createDefaultGndZone(doc, 'B.Cu'), priority: 9 };
    const large = drawn(doc, 'NET_3V3', LARGE);
    const small = drawn(doc, 'NET_5V', SMALL);
    const ids = (...zones: ShieldCopperZone[]): string[] => orderZonesForFill(zones).map((z) => z.id);
    for (const zones of [[pour, large, small], [small, large, pour], [large, pour, small]]) {
      expect(ids(...zones)).toEqual([small.id, large.id, pour.id]);
    }
    expect(ids(pour, small, { ...large, priority: 1 })).toEqual([large.id, small.id, pour.id]);
  });

  it('with overlapping zones the higher priority keeps its whole shape', () => {
    const doc = boardWith();
    for (const first of ['NET_5V', 'NET_3V3']) {
      const zones = [drawn(doc, 'NET_5V', SMALL), drawn(doc, 'NET_3V3', BESIDE)].map((z) => ({ ...z, priority: z.netId === first ? 3 : 2 }));
      const { islands } = poursOf(withZones(doc, ...zones));
      const own = copperOf(poursOf(withZones(doc, zones.find((z) => z.netId === first)!)).islands);
      expect(mm2(copperOfNet(islands, first))).toBeCloseTo(mm2(own), 3);
      expect(sharedMm2(copperOfNet(islands, 'NET_5V'), copperOfNet(islands, 'NET_3V3'))).toBe(0);
    }
  });

  it('an old project keeps its 5V zone: there the GND pour has the shape of the board and counts as drawn', () => {
    const doc = boardWith();
    const oldPour = { ...createDefaultGndZone(doc, 'B.Cu'), polygon: doc.outline.polygon };
    const { islands } = poursOf(withZones(doc, oldPour, drawn(doc, 'NET_5V', SMALL)));
    expect(mm2(copperOfNet(islands, 'NET_5V'))).toBeGreaterThan(130);
    expect(sharedMm2(copperOfNet(islands, 'NET_5V'), copperOfNet(islands, 'NET_GND'))).toBe(0);
  });
});

describe('#199 the files for the fab', () => {
  /** Three nets inside each other: a GND zone in a 5V zone in a 3V3 zone, and the pour around them. */
  const nested = (): ShieldDocument => {
    const doc = boardWith();
    return withZones(
      doc,
      drawn(doc, 'NET_GND', rect(21_000, 32_500, 26_000, 35_000)),
      drawn(doc, 'NET_5V', SMALL),
      drawn(doc, 'NET_3V3', LARGE),
      createDefaultGndZone(doc, 'B.Cu')
    );
  };

  it('the Gerber file holds exactly the copper of the picture, whatever the order of the islands', () => {
    const doc = nested();
    const { islands } = poursOf(doc);
    const frame = createFabFrame(doc);
    const expected = (netId: string) =>
      copperOf(islands.filter((i) => i.netId === netId).map((i) => ({ ...i, outer: toFabPolygon(i.outer, frame), holes: i.holes.map((h) => toFabPolygon(h, frame)) })));
    for (const order of [islands, [...islands].reverse()]) {
      const made = gerberRegions(generateShieldGerbers(doc, KCOMP, order).bCu);
      for (const netId of ['NET_5V', 'NET_3V3', 'NET_GND']) {
        expect(mm2(expected(netId)), netId).toBeGreaterThan(100);
        expect(sharedMm2(made, expected(netId)), netId).toBeCloseTo(mm2(expected(netId)), 2);
      }
      expect(mm2(made)).toBeCloseTo(islands.reduce((sum, i) => sum + mm2(copperOf([i])), 0), 2);
    }
  });

  it('the mill goes around a zone that lies inside the pour', () => {
    const doc = boardWith('lab-cnc-mill');
    const five = drawn(doc, 'NET_5V', SMALL);
    const loops = (zones: ShieldCopperZone[]): number =>
      generateShieldCncIsolationSvg(withZones(doc, ...zones), KCOMP, 'B.Cu', { mirrorX: false })
        .split('id="layer-isolation-toolpaths"')[1].split('</g>')[0]
        .split('<path').slice(1)
        .filter((path) => {
          const xs = [...path.matchAll(/[ML] ?(-?[\d.]+)[ ,]/g)].map((m) => Number(m[1]));
          const width = Math.max(...xs) - Math.min(...xs);
          return width > 14 && width < 15;
        }).length;
    const pour = createDefaultGndZone(doc, 'B.Cu');
    expect(loops([pour])).toBe(0);
    expect(loops([pour, five])).toBe(1);
  });

  it('KiCad gets the same order, and no two zones with the same priority', () => {
    const doc = nested();
    const inFile = [...generateShieldKicadPcb(doc, KCOMP).matchAll(/\(net_name "(\w+)"\)\s+\(layer "B.Cu"\)\s+\(priority (\d+)\)/g)].map((m) => [m[1], Number(m[2])]);
    expect(inFile).toEqual([['NET_GND', 3], ['NET_5V', 2], ['NET_3V3', 1], ['NET_GND', 0]]);
  });
});

describe('#200 the fill in the KiCad file', () => {
  /** Outlines of the fills as KiCad reads them, back on the coordinates of the board. */
  function fillsOf(doc: ShieldDocument): PointUm[][] {
    const file = generateShieldKicadPcb(doc, KCOMP);
    const [minX, minY] = [Math.min(...doc.outline.polygon.map((p) => p.xUm)), Math.min(...doc.outline.polygon.map((p) => p.yUm))];
    return [...file.matchAll(/\(filled_polygon \(layer "B.Cu"\) \(pts (.*)\)\)/g)].map((m) =>
      [...m[1].matchAll(/\(xy ([\d.-]+) ([\d.-]+)\)/g)].map((p) => ({ xUm: Math.round(Number(p[1]) * 1000) - 50_000 + minX, yUm: Math.round(Number(p[2]) * 1000) - 50_000 + minY }))
    );
  }

  it('has a hole around every pad of another net', () => {
    const doc = withZones(boardWith(), createDefaultGndZone(boardWith(), 'B.Cu'));
    const { islands } = poursOf(doc);
    expect(islands.reduce((n, i) => n + i.holes.length, 0)).toBeGreaterThan(30);
    const fills = union(fillsOf(doc).map(pathOf), FillRule.NonZero);
    expect(mm2(fills)).toBeCloseTo(mm2(copperOf(islands)), 1);
    const foreign = resolveAllPads(doc).filter((p) => p.netId !== 'NET_GND' && p.layers.includes('B.Cu'));
    expect(foreign.length).toBeGreaterThan(20);
    for (const p of foreign) {
      expect(sharedMm2(fills, [pathOf(rect(p.xUm - 300, p.yUm - 300, p.xUm + 300, p.yUm + 300))]), p.key).toBe(0);
    }
  });

  it('is no drawing with a pen, which KiCad would make wider', () => {
    const doc = withZones(boardWith(), drawn(boardWith(), 'NET_5V', SMALL), createDefaultGndZone(boardWith(), 'B.Cu'));
    const zones = generateShieldKicadPcb(doc, KCOMP).split('  (zone\n').slice(1);
    expect(zones).toHaveLength(2);
    for (const z of zones) expect(z).toContain('(filled_areas_thickness no)');
  });

  it('one outline describes copper with holes in any place and direction', () => {
    const outer = rect(0, 0, 10_000, 10_000);
    const holes = [
      rect(6_000, 1_000, 8_000, 3_000), rect(1_000, 1_000, 3_000, 3_000), // side by side at the same height
      [...rect(4_000, 4_000, 5_000, 9_000)].reverse(),
      [{ xUm: 7_000, yUm: 5_000 }, { xUm: 9_000, yUm: 6_333 }, { xUm: 6_000, yUm: 8_000 }],
      rect(0, 6_000, 1_000, 7_000) // on the edge
    ];
    const expected = 100 - 4 - 4 - 5 - mm2([pathOf(holes[3])]) - 1;
    for (const ring of [outer, [...outer].reverse()]) {
      const made = union([pathOf(fractureIslandUm(ring, holes))], FillRule.NonZero);
      expect(mm2(made)).toBeCloseTo(expected, 3);
      for (const hole of holes) expect(sharedMm2(made, union([pathOf(hole)], FillRule.NonZero))).toBeLessThan(0.001);
    }
    expect(fractureIslandUm(outer, [])).toEqual(outer);
  });
});

describe('#199 what the coach says', () => {
  const issuesOf = (doc: ShieldDocument, code: string) => runShieldPreflightCheck(doc, KCOMP).issues.filter((i) => i.code === code);

  it('names two nets whose copper overlaps or touches, once for each layer', () => {
    const doc = boardWith();
    const alone = (zone: ShieldCopperZone): ReadonlyArray<ComputedPourIsland> => poursOf(withZones(doc, zone)).islands;
    const five = alone(drawn(doc, 'NET_5V', SMALL));
    const findings = checkPourOverlaps(doc, [...five, ...alone(drawn(doc, 'NET_3V3', BESIDE))]);
    expect(findings.map((i) => [i.code, i.severity, i.layer, i.title])).toEqual([
      ['DRC_POUR_OVERLAP', 'error', 'B.Cu', 'The copper areas of +3.3V and +5V touch']
    ]);
    // The mark sits in the shared piece
    expect(findings[0].xUm).toBeGreaterThan(28_000);
    expect(findings[0].xUm).toBeLessThan(34_000);
    expect(checkPourOverlaps(doc, [...five, ...alone(drawn(doc, 'NET_3V3', rect(34_000, 24_000, 40_000, 36_000)))])).toHaveLength(1);
    expect(checkPourOverlaps(doc, [...five, ...alone(drawn(doc, 'NET_3V3', rect(34_200, 24_000, 40_000, 36_000)))])).toEqual([]);
    expect(checkPourOverlaps(doc, [...five, ...alone(drawn(doc, 'NET_3V3', BESIDE, { layer: 'F.Cu' }))])).toEqual([]);
    expect(checkPourOverlaps(doc, [...five, ...alone(drawn(doc, 'NET_5V', BESIDE))])).toEqual([]);
  });

  it('has nothing to say about zones that keep apart', () => {
    const doc = boardWith();
    const zones = [drawn(doc, 'NET_5V', SMALL), drawn(doc, 'NET_3V3', BESIDE), createDefaultGndZone(doc, 'B.Cu')];
    expect(issuesOf(withZones(doc, ...zones), 'DRC_POUR_OVERLAP')).toEqual([]);
    expect(issuesOf(withZones(doc, ...zones), 'DRC_POUR_DISPLACED')).toEqual([]);
  });

  it('a zone without copper: one click puts it first, and one undo takes that back', () => {
    const doc = boardWith();
    state.boardId = KCOMP.id;
    state.shield = withZones(doc, drawn(doc, 'NET_3V3', LARGE, { priority: 2 }), drawn(doc, 'NET_5V', SMALL));
    const store = new ShieldSessionStore();
    store.hydrateForBoard(KCOMP);
    const found = () => store.preflight!.issues.filter((i) => i.code === 'DRC_POUR_DISPLACED');
    expect(found().map((i) => [i.severity, i.title, i.fix?.label])).toEqual([['warning', 'The copper area +5V has no copper', 'Put this area first']]);
    expect(found()[0].explanation).toContain('+3.3V');

    const before = store.doc!.zones;
    store.applyCoachFix(found()[0].fix!);
    expect(found()).toEqual([]);
    const { islands } = store.pours!;
    expect(mm2(copperOfNet(islands, 'NET_5V'))).toBeGreaterThan(130);
    expect(mm2(copperOfNet(islands, 'NET_3V3'))).toBeGreaterThan(500);
    expect(sharedMm2(copperOfNet(islands, 'NET_5V'), copperOfNet(islands, 'NET_3V3'))).toBe(0);
    store.undo();
    expect([...store.doc!.zones].sort((a, b) => a.id.localeCompare(b.id))).toEqual([...before].sort((a, b) => a.id.localeCompare(b.id)));
  });

  it('copper that only lies under a pad of the zone does not count', () => {
    const doc = boardWith();
    const pad = resolveAllPads(doc).find((p) => p.netId === 'NET_5V' && p.layers.includes('B.Cu'))!;
    const around = (um: IntUm): PointUm[] => rect(pad.xUm - um, pad.yUm - um, pad.xUm + um, pad.yUm + um);
    const zones = [drawn(doc, 'NET_5V', around(3_000)), drawn(doc, 'NET_3V3', around(5_000), { priority: 1 })];
    expect(poursOf(withZones(doc, zones[0])).islands.length).toBeGreaterThan(0);
    expect(issuesOf(withZones(doc, ...zones), 'DRC_POUR_DISPLACED').map((i) => i.netId)).toEqual(['NET_5V']);
  });

  it('a board pour below a zone over the whole board is named too, without a button that could not help', () => {
    const doc = boardWith();
    const all = drawn(doc, 'NET_5V', rect(-50_000, -50_000, 150_000, 150_000));
    const [issue, ...more] = issuesOf(withZones(doc, all, createDefaultGndZone(doc, 'B.Cu')), 'DRC_POUR_DISPLACED');
    expect(issue.title).toBe('The copper area GND has no copper');
    expect(issue.fix).toBeUndefined();
    expect(more).toEqual([]);
  });

  it('a zone without copper for another reason is not blamed on its neighbours', () => {
    const doc = boardWith();
    const dead = drawn(doc, 'NET_A3', rect(36_000, 20_000, 44_000, 28_000), { removeDeadCopper: true });
    expect(poursOf(withZones(doc, dead, drawn(doc, 'NET_5V', SMALL))).displaced).toEqual([]);
    expect(poursOf(withZones(doc, dead, { ...drawn(doc, 'NET_3V3', LARGE), priority: 5 })).displaced).toEqual([]);
  });

  it('the package for the fab counts the warning, also with copper that was computed before', () => {
    const doc = withZones(boardWith(), drawn(boardWith(), 'NET_3V3', LARGE, { priority: 2 }), drawn(boardWith(), 'NET_5V', SMALL));
    const preflightLine = (cached: boolean): string => {
      const { files } = buildShieldManufacturingFiles(doc, KCOMP, cached ? { cachedIslands: poursOf(doc).islands } : {});
      const readme = files.find((f) => /readme/i.test(f.path))!;
      const text = typeof readme.data === 'string' ? readme.data : new TextDecoder().decode(readme.data);
      return text.split('\n').find((l) => l.startsWith('Pre-Flight:'))!;
    };
    expect(preflightLine(true)).toBe(preflightLine(false));
    expect(preflightLine(true)).not.toContain(' 0 warnings');
  });
});
