// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #203: A pin is connected with an area when its copper really gets there, for the airwires and for the filter for dead copper.
// The coach says why an area drawn over a pin does not reach it, and what helps.
import { beforeEach, describe, expect, it } from 'vitest';
import { EndType, FillRule, JoinType, inflatePaths, intersect } from 'clipper2-ts';
import { BOARDS } from '../boards';
import { CATALOG } from '../catalog';
import { syncHardwareAndCircuitToShield } from '../core/circuit';
import {
  computeShieldConnectivity,
  computeShieldCopperPours,
  createDefaultGndZone,
  createShieldFromBoard,
  generateShieldKicadPcb,
  getDesignRulesPreset,
  resolveAllPads,
  runShieldPreflightCheck,
  type ResolvedPad,
  type ShieldDiagnosticIssue
} from '../core/shield';
import { state } from '../core/state';
import { loadLocale, setLocale } from '../i18n';
import type { ActiveComponentInstance, IntUm, PointUm, ShieldCopperZone, ShieldDocument, ShieldTraceSegment } from '../types';
import { ShieldSessionStore } from '../workspaces/views/shield/session-store';
import { copperOf } from './helpers/copper-area';

const KCOMP = BOARDS['kcomp-v2'];
const mil = (n: number): IntUm => Math.round(n * 25.4);
const rect = (x0: IntUm, y0: IntUm, x1: IntUm, y1: IntUm): PointUm[] =>
  [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([xUm, yUm]) => ({ xUm, yUm }));

const AHT10: ActiveComponentInstance = {
  instanceId: 'a1', compId: 'aht10', i2cHeader: null, attachments: {}, customPos: null, rotation: 0,
  pinMap: { VIN: 'PWR_5V', GND: 'PWR_GND1', SCL: 'A5', SDA: 'A4' }
};
/** The scene of the ticket: an `aht10` that needs 5V from the header, where 3V3 and GND are 100 mil beside it. */
const DOC: ShieldDocument = syncHardwareAndCircuitToShield({
  board: KCOMP, catalog: CATALOG, activeModules: [AHT10], circuit: null, existingShield: createShieldFromBoard(KCOMP)
}).doc;
const padNamed = (partRole: string): ResolvedPad => resolveAllPads(DOC).find((p) => p.netId === 'NET_5V' && p.partRole === partRole)!;
const PIN = padNamed('base-header');
const VIN = padNamed('module-bridge');
const OVER_BOTH = rect(PIN.xUm - 3_000, VIN.yUm - 3_000, VIN.xUm + 3_000, PIN.yUm + 3_000);
/** Along VIN and down to a corner that lies this far right of and below the pin. */
const cornerAt = (offUm: IntUm): PointUm[] => [
  { xUm: PIN.xUm + offUm, yUm: PIN.yUm + offUm },
  { xUm: PIN.xUm - 8_000, yUm: VIN.yUm - 3_000 },
  { xUm: VIN.xUm + 4_000, yUm: VIN.yUm - 3_000 },
  { xUm: VIN.xUm + 4_000, yUm: VIN.yUm + 3_000 }
];

const area = (polygon: PointUm[], more: Partial<ShieldCopperZone> = {}): ShieldCopperZone =>
  ({ ...createDefaultGndZone(DOC, 'F.Cu'), id: 'z5', netId: 'NET_5V', polygon, ...more });
const boardWith = (zone: ShieldCopperZone, more: Partial<ShieldDocument> = {}): ShieldDocument =>
  ({ ...DOC, zones: [createDefaultGndZone(DOC, 'F.Cu'), zone], ...more });
const check = (doc: ShieldDocument) => runShieldPreflightCheck(doc, KCOMP);
const airwiresOf = (doc: ShieldDocument, netId = 'NET_5V'): number => check(doc).connectivity.airwires.filter((a) => a.netId === netId).length;
const findings = (doc: ShieldDocument): ShieldDiagnosticIssue[] => check(doc).issues.filter((i) => i.code === 'DRC_POUR_REACH');
/** Copper of the area this close to a pad, straight from the picture. */
const hasCopperNear = (doc: ShieldDocument, pad: ResolvedPad, withinUm: IntUm): boolean => {
  const copper = copperOf(computeShieldCopperPours(doc, KCOMP).islands.filter((i) => i.netId === pad.netId));
  const disc = inflatePaths([[{ x: pad.xUm, y: pad.yUm }]], pad.widthUm / 2 + withinUm, JoinType.Round, EndType.Round, 2, 1);
  return intersect(disc, copper, FillRule.NonZero).length > 0;
};
/** Foreign traces all around a pin. */
const fence = (pad: ResolvedPad, atUm: IntUm): ShieldTraceSegment[] => {
  const pts = rect(pad.xUm - atUm, pad.yUm - atUm, pad.xUm + atUm, pad.yUm + atUm);
  return pts.map((a, i) => ({ id: `f${i}`, netId: 'NET_D9', layer: 'F.Cu', x1Um: a.xUm, y1Um: a.yUm, x2Um: pts[(i + 1) % 4].xUm, y2Um: pts[(i + 1) % 4].yUm, widthUm: 300 }));
};

beforeEach(() => setLocale('en'));

describe('#203 a pin is connected when the copper gets there', () => {
  it.each([10, 40, 60, 66])('with a clearance of %i mil the area closes the airwire', (clearance) => {
    const doc = boardWith(area(OVER_BOTH, { clearanceUm: mil(clearance) }));
    expect(airwiresOf(doc)).toBe(0);
    expect(hasCopperNear(doc, PIN, 0)).toBe(true);
    expect(findings(doc)).toEqual([]);
  });

  it.each([72, 74, 78, 90, 120])('with %i mil the copper ends before the pin and the airwire stays', (clearance) => {
    for (const removeDeadCopper of [true, false]) {
      const doc = boardWith(area(OVER_BOTH, { clearanceUm: mil(clearance), removeDeadCopper }));
      expect(hasCopperNear(doc, PIN, 30)).toBe(false);
      expect(airwiresOf(doc)).toBe(1);
    }
  });

  it('a tip that is thinner than any trace is no connection, and neither are halved spokes', () => {
    // The neighbours leave 0.07 mm at the pin
    const tip = boardWith(area(OVER_BOTH, { clearanceUm: mil(70), removeDeadCopper: false }));
    expect(hasCopperNear(tip, PIN, 0)).toBe(true);
    expect(airwiresOf(tip)).toBe(1);
    // Two edges through the middle of the pin leave half of two spokes: 0.175 mm each
    const halves = boardWith(area([...rect(PIN.xUm, PIN.yUm, VIN.xUm + 3_000, VIN.yUm - 3_000)], { removeDeadCopper: false }));
    expect(hasCopperNear(halves, PIN, 0)).toBe(true);
    expect(airwiresOf(halves)).toBe(1);
  });

  it('dead copper is decided the same way', () => {
    const atPin = rect(PIN.xUm - 3_000, PIN.yUm - 4_000, PIN.xUm + 3_000, PIN.yUm + 2_500);
    const of5V = (clearance: number): number => computeShieldCopperPours(boardWith(area(atPin, { clearanceUm: mil(clearance) })), KCOMP).islands.filter((i) => i.netId === 'NET_5V').length;
    expect(of5V(60)).toBe(1);
    expect(of5V(76)).toBe(0);
  });

  it('a trace that crosses an area is connected with it, also when both its ends lie outside', () => {
    const above = rect(PIN.xUm - 3_000, 34_000, VIN.xUm + 3_000, 40_000);
    const trace: ShieldTraceSegment = { id: 't', netId: 'NET_5V', layer: 'F.Cu', x1Um: VIN.xUm, y1Um: VIN.yUm, x2Um: VIN.xUm, y2Um: 46_000, widthUm: 400 };
    const { islands } = computeShieldCopperPours(boardWith(area(above), { traces: [trace] }), KCOMP);
    expect(islands.filter((i) => i.netId === 'NET_5V')).toHaveLength(1);
    // and an area that only makes a trace wider stays as well
    const along = rect(VIN.xUm - 330, 30_000, VIN.xUm + 330, 44_000);
    expect(computeShieldCopperPours(boardWith(area(along), { traces: [trace] }), KCOMP).islands.filter((i) => i.netId === 'NET_5V')).toHaveLength(1);
  });

  it('spokes made for finer rules still count until the settings follow the rules', () => {
    const doc = { ...DOC, zones: [createDefaultGndZone(DOC, 'F.Cu')], rules: getDesignRulesPreset('lab-cnc-mill') };
    expect(doc.zones[0].thermalSpokeWidthUm).toBeLessThan(doc.rules.minTraceWidthUm);
    expect(computeShieldCopperPours(doc, KCOMP).totalAreaMm2).toBeGreaterThan(1_000);
  });

  it.each(Object.values(BOARDS).filter((b) => b.mechanical && b.id !== 'tinyarcbuddy').map((b) => [b.id, b] as const))('the normal GND pour still closes GND (%s)', (_, board) => {
    for (const profile of ['fab-standard-2layer', 'lab-cnc-mill'] as const) {
      const bare = { ...createShieldFromBoard(board), rules: getDesignRulesPreset(profile) };
      const doc = { ...bare, zones: [createDefaultGndZone(bare, 'F.Cu'), createDefaultGndZone(bare, 'B.Cu')] };
      const { islands } = computeShieldCopperPours(doc, board);
      expect(islands.map((i) => i.layer).sort()).toEqual(['B.Cu', 'F.Cu']);
      expect(computeShieldConnectivity(doc, islands).airwires.filter((a) => a.netId === 'NET_GND')).toEqual([]);
    }
  });

  it('KiCad gets the direction of our spokes, or it turns those of round pads by 45°', () => {
    const file = generateShieldKicadPcb(boardWith(area(OVER_BOTH)), KCOMP);
    const pads = file.split('\n').filter((l) => /^\s*\(pad /.test(l));
    const round = pads.filter((l) => l.includes(' thru_hole circle '));
    expect(round.length).toBeGreaterThan(20);
    expect(round.every((l) => l.includes('(thermal_bridge_angle 90)'))).toBe(true);
    expect(pads.filter((l) => !round.includes(l)).some((l) => l.includes('thermal_bridge_angle'))).toBe(false);
  });
});

describe('#203 the coach says why', () => {
  it('too much clearance: with a value that fits, and the button sets it in one step', () => {
    const doc = boardWith(area(OVER_BOTH, { clearanceUm: mil(78) }));
    const [found, ...more] = findings(doc);
    expect(more).toEqual([]);
    expect(found).toMatchObject({ severity: 'warning', netId: 'NET_5V', layer: 'F.Cu', xUm: PIN.xUm, yUm: PIN.yUm });
    expect(found.title).toBe('The copper area +5V does not reach HDR_POWER.PWR_5V');
    expect(found.explanation).toContain('clearance of 1.98 mm');
    expect(found.explanation).toContain('With 1.65 mm');
    expect(found.explanation).not.toContain('disappears'); // the module keeps the area alive

    const store = new ShieldSessionStore();
    store.board = KCOMP;
    store.doc = doc;
    state.shield = doc;
    store.applyCoachFix(found.fix!);
    expect(store.doc.zones.find((z) => z.id === 'z5')).toMatchObject({ clearanceUm: mil(65), polygon: OVER_BOTH });
    expect(findings(store.doc)).toEqual([]);
    expect(airwiresOf(store.doc)).toBe(0);
    store.undo();
    expect(store.doc.zones.find((z) => z.id === 'z5')?.clearanceUm).toBe(mil(78));
    store.dispose();
  });

  it('an area that reaches nothing disappears as dead copper, and the finding says so', () => {
    const atPin = rect(PIN.xUm - 3_000, PIN.yUm - 4_000, PIN.xUm + 3_000, PIN.yUm + 2_500);
    const doc = boardWith(area(atPin, { clearanceUm: mil(78) }));
    expect(computeShieldCopperPours(doc, KCOMP).islands.some((i) => i.netId === 'NET_5V')).toBe(false);
    const [found] = findings(doc);
    expect(found.explanation).toContain('With “No Dead Cu” an area without a connection disappears');
    expect(found.fix).toMatchObject({ kind: 'set-zone-clearance', clearanceUm: mil(65) });
  });

  it('the edge runs over the pin: draw around it, no button', () => {
    const atPin = rect(PIN.xUm, PIN.yUm, VIN.xUm + 3_000, VIN.yUm - 3_000);
    // People draw in both directions
    for (const zone of [area(cornerAt(500)), area(cornerAt(500), { clearanceUm: mil(78) }), area(atPin), area([...atPin].reverse())]) {
      const [found, ...more] = findings(boardWith(zone));
      expect(more).toEqual([]);
      expect(found.explanation).toContain('the edge of the area runs over the pin');
      expect(found.fix).toBeUndefined();
    }
    // Without thermal reliefs the copper covers its part of the pin and is connected
    expect(findings(boardWith(area(cornerAt(500), { thermalRelief: false })))).toEqual([]);
  });

  it('other copper all around the pin: only a trace or another place helps', () => {
    const atPin = rect(PIN.xUm - 3_000, PIN.yUm - 4_000, PIN.xUm + 3_000, PIN.yUm + 2_500);
    for (const removeDeadCopper of [true, false]) {
      const [found, ...more] = findings(boardWith(area(atPin, { removeDeadCopper }), { traces: fence(PIN, 1_300) }));
      expect(more).toEqual([]);
      expect(found.explanation).toContain('too close to the pin');
      expect(found.explanation.includes('disappears')).toBe(removeDeadCopper);
    }
  });

  it('an area far from every pin, trace and via of its net has no connection', () => {
    const far = rect(20_000, 24_000, 30_000, 34_000);
    const [found] = findings(boardWith(area(far)));
    expect(found.title).toBe('The copper area +5V is not connected');
    expect(found.explanation).toContain('disappears');
    // Whoever keeps dead copper wants it there
    expect(findings(boardWith(area(far, { removeDeadCopper: false })))).toEqual([]);
  });

  it('says nothing where the pin is connected another way, is not in the area, or the area is tiny', () => {
    const trace: ShieldTraceSegment = { id: 't', netId: 'NET_5V', layer: 'B.Cu', x1Um: PIN.xUm, y1Um: PIN.yUm, x2Um: VIN.xUm, y2Um: VIN.yUm, widthUm: 600 };
    expect(findings(boardWith(area(OVER_BOTH, { clearanceUm: mil(78) }), { traces: [trace] }))).toEqual([]);
    expect(findings(boardWith(area(rect(VIN.xUm - 3_000, VIN.yUm - 3_000, VIN.xUm + 3_000, VIN.yUm + 3_000))))).toEqual([]);
    expect(findings(boardWith(area(rect(PIN.xUm - 1_500, PIN.yUm - 1_500, PIN.xUm + 1_500, PIN.yUm + 1_500))))).toEqual([]);
    // The GND pins of the header are one piece on the board below
    const [gnd1] = resolveAllPads(DOC).filter((p) => p.netId === 'NET_GND' && p.partRole === 'base-header' && p.refDes === 'HDR_POWER');
    expect(findings(boardWith(area(rect(gnd1.xUm - 1_140, gnd1.yUm - 8_000, gnd1.xUm + 2_540, gnd1.yUm + 1_500), { netId: 'NET_GND' })))).toEqual([]);
  });

  it('is there in German and Albanian', async () => {
    const doc = boardWith(area(OVER_BOTH, { clearanceUm: mil(78) }));
    const titles: ShieldDiagnosticIssue[] = [];
    for (const loc of ['de', 'sq']) {
      await loadLocale(loc);
      setLocale(loc);
      titles.push(findings(doc)[0]);
    }
    expect(titles[0].title).toBe('Die Kupferfläche +5V erreicht HDR_POWER.PWR_5V nicht');
    expect(titles[0].fix?.label).toBe('Abstand auf 1.65 mm setzen');
    expect(titles[1].title).toContain('nuk arrin te');
  });
});
