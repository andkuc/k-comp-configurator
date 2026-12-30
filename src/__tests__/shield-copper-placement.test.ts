// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #195: a New Part Stays Off the Traces & Wire Vias of a Routed Shield as Long as There Is Another Free Place
import { describe, expect, it } from 'vitest';
import { CATALOG } from '../catalog';
import { syncHardwareAndCircuitToShield } from '../core/circuit';
import { createCopperTest } from '../core/circuit/placement-copper';
import { createPlacementArea, placeNewParts } from '../core/circuit/shield-placement';
import {
  createDefaultGndZone,
  createShieldFromBoard,
  FAB_STANDARD_RULES,
  getPartCourtyardBoundsUm,
  LAB_CNC_RULES,
  runShieldDrc,
  runShieldPreflightCheck
} from '../core/shield';
import type { ActiveComponentInstance, PlacedShieldPart, PointUm, ShieldDocument, ShieldTraceSegment, ShieldVia } from '../types';
import { autoRoute, KCOMP, STATION_CIRCUIT, stationDoc, withPart } from './helpers/section-scenes';

const I2C = { VCC: '5V', GND: 'GND', SCL: 'A5', SDA: 'A4' };
const STATION: ReadonlyArray<readonly [compId: string, pinMap: Record<string, string>]> = [
  ['bmp280', I2C],
  ['aht10', { VIN: '5V', GND: 'GND', SCL: 'A5', SDA: 'A4' }],
  ['mq135', { VCC: '5V', GND: 'GND', AO: 'A3' }],
  ['ds18b20', { '5V': '5V', GND: 'GND', DQ: 'D8' }]
];
const MORE: Record<string, Record<string, string>> = {
  bmp280: I2C,
  aht10: { VIN: '5V', GND: 'GND', SCL: 'A5', SDA: 'A4' },
  ds18b20: { '5V': '5V', GND: 'GND', DQ: 'D2' },
  'hc-sr04': { VCC: '5V', TRIG: 'D2', ECHO: 'D3', GND: 'GND' }
};
/** The weather station with one more module, the way the app does it. */
function withOneMore(existingShield: ShieldDocument, compId: string): { readonly doc: ShieldDocument; readonly part: PlacedShieldPart } {
  const activeModules = [...STATION, [compId, MORE[compId]] as const].map(([id, pinMap], i): ActiveComponentInstance => ({ instanceId: `m${i}`, compId: id, i2cHeader: null, pinMap, customPos: null, rotation: 0 }));
  const { doc } = syncHardwareAndCircuitToShield({ board: KCOMP, catalog: CATALOG, activeModules, circuit: STATION_CIRCUIT, existingShield });
  return { doc, part: doc.parts.find((p) => p.sourceModuleInstanceId === `m${STATION.length}`)! };
}
const withRules = (rules: ShieldDocument['rules'], hasPour: boolean): ShieldDocument => {
  const doc = { ...stationDoc(), rules: { ...rules } };
  return hasPour ? { ...doc, zones: [createDefaultGndZone(doc, 'B.Cu')] } : doc;
};
const placeOf = (p: PlacedShieldPart): string => `${p.xUm},${p.yUm},${p.rotationDeg}`;

describe.each([
  ['made by a PCB manufacturer', FAB_STANDARD_RULES, false],
  ['milled, with a GND pour', LAB_CNC_RULES, true]
] as const)('#195 one more module on the routed weather station, %s', (_, rules, hasPour) => {
  const routed = autoRoute(KCOMP, withRules(rules, hasPour));
  const errors = (doc: ShieldDocument, code: string): number => runShieldPreflightCheck(doc, KCOMP).issues.filter((i) => i.code === code).length;

  it.each(['bmp280', 'aht10', 'ds18b20'])('%s lands on free board, without an error that was not there before', (compId) => {
    const { doc, part } = withOneMore(routed, compId);
    for (const code of ['DRC_CLEARANCE', 'DRC_COVERED_JOINT', 'DRC_DRILL_TO_DRILL', 'DRC_VIA_NO_ROOM', 'MECH_3D_COLLISION']) expect(errors(doc, code), code).toBe(errors(routed, code));
    expect(createCopperTest(doc)(part)).toBe(true);
  });

  it('what is there already stays: every part and every trace', () => {
    const { doc } = withOneMore(routed, 'bmp280');
    expect(doc.traces).toEqual(routed.traces);
    expect(doc.vias).toEqual(routed.vias);
    const places = new Set(doc.parts.map((p) => `${p.refDes} ${placeOf(p)}`));
    expect(routed.parts.filter((p) => p.sourceModuleInstanceId).every((p) => places.has(`${p.refDes} ${placeOf(p)}`))).toBe(true);
  });

  it('a module that fits nowhere gets the same place as without traces', () => {
    expect(placeOf(withOneMore(routed, 'hc-sr04').part)).toBe('40640,50800,0');
  });
});

it('#195 on a Shield without traces the places are the ones from before', () => {
  const doc = withRules(FAB_STANDARD_RULES, false);
  expect(Object.keys(MORE).map((id) => `${id} ${placeOf(withOneMore(doc, id).part)}`)).toEqual([
    'bmp280 24150,47400,0', 'aht10 23650,47400,0', 'ds18b20 22860,43180,0', 'hc-sr04 40640,50800,0'
  ]);
});

const NET = 'NET_D9';
const trace = (netId: string, [x1Um, y1Um]: readonly [number, number], [x2Um, y2Um]: readonly [number, number], layer: ShieldTraceSegment['layer'] = 'B.Cu'): ShieldTraceSegment =>
  ({ id: `t_${x1Um}_${y1Um}_${layer}`, netId, layer, x1Um, y1Um, x2Um, y2Um, widthUm: 600 });
const via = (netId: string, at: PointUm): ShieldVia => ({ id: `v_${at.xUm}`, netId, ...at, drillUm: 800, diameterUm: 1600 });
/** An empty board of this size, and a resistor that is new on it. */
function emptyBoard(widthUm: number, heightUm: number, copper: Partial<ShieldDocument>) {
  const doc: ShieldDocument = { ...createShieldFromBoard(KCOMP), parts: [], ...copper };
  const polygon = [{ xUm: 0, yUm: 0 }, { xUm: widthUm, yUm: 0 }, { xUm: widthUm, yUm: heightUm }, { xUm: 0, yUm: heightUm }];
  const area = createPlacementArea({ polygon, cutouts: [] }, []);
  const place = (footprintId = 'R_Axial_RM10.16', padNets: PlacedShieldPart['padNets'] = { '1': NET, '2': 'NET_GND' }): PlacedShieldPart => {
    const part = withPart(doc, footprintId, { xUm: 0, yUm: 0 }, { id: 'new', padNets }).parts[0];
    return placeNewParts([part], new Set([part]), { board: KCOMP, doc, area })[0];
  };
  return { doc, place };
}

describe('#195 the place of a new part beside the copper', () => {
  const plain = emptyBoard(50_000, 50_000, {}).place();
  const left = plain.xUm - 5_080;

  it('is the usual one when only copper of its own net is there', () => {
    expect(emptyBoard(50_000, 50_000, { traces: [trace(NET, [left, 0], [left, 50_000])] }).place()).toEqual(plain);
  });

  it('is the next one on the grid when another net is in the way', () => {
    const { place } = emptyBoard(50_000, 50_000, { traces: [trace('NET_D8', [left, 0], [left, 50_000])] });
    expect(place()).toMatchObject({ xUm: plain.xUm + 2_540, yUm: plain.yUm, rotationDeg: 0 });
  });

  /** Thin upright traces of another net at these places. */
  const grille = (xs: ReadonlyArray<number>): ShieldTraceSegment[] => xs.map((x) => ({ ...trace('NET_D8', [x, 0], [x, 50_000]), widthUm: 200 }));

  it('lies between the steps of the grid when no place on it is free', () => {
    // The pads of the resistor are four steps apart, so on the grid both always meet one of these traces
    const { doc, place } = emptyBoard(50_000, 50_000, { traces: grille(Array.from({ length: 20 }, (_, i) => i * 2_540)), rules: { ...FAB_STANDARD_RULES } });
    const placed = place();
    expect(createCopperTest(doc)(placed)).toBe(true);
    expect(placed.rotationDeg).toBe(0);
    expect(placed.xUm % 2_540).not.toBe(0);
  });

  it('is turned by a quarter when the part has room only that way', () => {
    // Only between 20 and 24 mm there is room for a pad
    const { doc, place } = emptyBoard(50_000, 50_000, { traces: grille(Array.from({ length: 51 }, (_, i) => i * 1_000).filter((x) => x <= 20_000 || x >= 24_000)) });
    const placed = place();
    expect(createCopperTest(doc)(placed)).toBe(true);
    expect(placed.rotationDeg).toBe(90);
  });

  it('is the usual one when there is copper everywhere', () => {
    const traces = Array.from({ length: 50 }, (_, i) => trace('NET_D8', [i * 1_000, 0], [i * 1_000, 50_000]));
    expect(emptyBoard(50_000, 50_000, { traces }).place()).toEqual(plain);
  });

  it('is not over a wire via of a milled board, not even over one of its own net', () => {
    const vias = [via(NET, { xUm: plain.xUm, yUm: plain.yUm })];
    expect(emptyBoard(50_000, 50_000, { vias, rules: { ...FAB_STANDARD_RULES } }).place()).toEqual(plain);
    const placed = emptyBoard(50_000, 50_000, { vias, rules: { ...LAB_CNC_RULES } }).place();
    const box = getPartCourtyardBoundsUm(placed);
    expect(box.minX < vias[0].xUm && vias[0].xUm < box.maxX && box.minY < vias[0].yUm && vias[0].yUm < box.maxY).toBe(false);
  });

  it('keeps off a trace of its own net where the part covers the joint of a milled board', () => {
    const place = (rules: ShieldDocument['rules'], traces: ShieldTraceSegment[]): PlacedShieldPart =>
      emptyBoard(50_000, 50_000, { traces, rules: { ...rules } }).place('Buzzer_12mm', { '1': NET, '2': 'NET_GND' });
    const usual = place(LAB_CNC_RULES, []);
    const pad = usual.xUm - 3_810;
    const [above, below] = (['F.Cu', 'B.Cu'] as const).map((layer) => [trace(NET, [pad, 0], [pad, 50_000], layer)]);
    expect(place(FAB_STANDARD_RULES, above)).toEqual(usual);
    expect(place(LAB_CNC_RULES, below)).toEqual(usual);
    expect(place(LAB_CNC_RULES, above)).not.toEqual(usual);
  });
});

it('#195 the test for a place agrees with the design rule check, anywhere on the routed station', () => {
  for (const rules of [FAB_STANDARD_RULES, LAB_CNC_RULES]) {
    const routed = autoRoute(KCOMP, withRules(rules, false), 12);
    const isClear = createCopperTest(routed);
    const codes = ['DRC_CLEARANCE', 'DRC_DRILL_TO_DRILL'];
    const count = (doc: ShieldDocument): number => runShieldDrc(doc, KCOMP).filter((i) => codes.includes(i.code)).length;
    const others = routed.parts.map((p) => getPartCourtyardBoundsUm(p));
    const seen = { clear: 0, blocked: 0 };
    for (let yUm = 14_000; yUm <= 54_000; yUm += 1_700) {
      for (let xUm = 20_000; xUm <= 62_000; xUm += 1_900) {
        const doc = withPart(routed, 'C_Disc_RM2.54', { xUm, yUm }, { id: 'new', padNets: { '1': 'NET_5V', '2': 'NET_GND' } });
        const part = doc.parts.at(-1)!;
        const box = getPartCourtyardBoundsUm(part);
        if (others.some((o) => box.minX < o.maxX && o.minX < box.maxX && box.minY < o.maxY && o.minY < box.maxY)) continue;
        const adds = count(doc) > count(routed);
        seen[adds ? 'blocked' : 'clear']++;
        expect(isClear(part), `${rules.profileId} ${xUm},${yUm}`).toBe(!adds);
      }
    }
    expect(Math.min(seen.clear, seen.blocked)).toBeGreaterThan(5);
  }
});
