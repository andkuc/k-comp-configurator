// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Deterministic Tests for #189: Parts That Lie on a Wire Via of a Milled Board & the Button That Leads the Net Around
import { describe, expect, it } from 'vitest';
import {
  FAB_STANDARD_RULES,
  LAB_CNC_RULES,
  buildMechanicalAssemblyIR,
  buildShieldSolids,
  checkWireViaRoom,
  computeShieldConnectivity,
  computeShieldCopperPours,
  createDefaultGndZone,
  createRuleVia,
  createShieldFromBoard,
  rerouteVia,
  runShieldPreflightCheck,
  type PreflightCoachReport,
  type ShieldDiagnosticIssue
} from '../core/shield';
import { state } from '../core/state';
import type { CopperLayerId, PlacedShieldPart, PointUm, ShieldDocument, ShieldTraceSegment, ShieldVia } from '../types';
import { renderPreflightCoachHtml } from '../workspaces/views/shield/coach-panel';
import { ShieldSessionStore } from '../workspaces/views/shield/session-store';
import { withPlainBmp280 } from './helpers/plain-module';
import { commonDepthUm, makeRandom } from './helpers/section-oracle';
import { KCOMP, autoRoute, padOf, stationDoc, withPart } from './helpers/section-scenes';

/** K-Comp V2 Shield for the mill with a BMP280 in a socket: M1.VCC, GND, SCL and SDA from x = 36.83 mm at y = 36.83 mm. */
const MILLED = withPlainBmp280({ ...createShieldFromBoard(KCOMP), rules: { ...LAB_CNC_RULES } }, KCOMP, 'bmp', 36_830, 36_830);
const VIA_AT: PointUm = { xUm: 38_100, yUm: 46_000 };

const viaAt = (id: string, at: PointUm, netId = 'NET_5V'): ShieldVia => ({ ...createRuleVia(MILLED, netId, at.xUm, at.yUm), id });

let traceSeq = 0;
/** Straight trace through named pads and places. */
function trace(doc: ShieldDocument, netId: string, layer: CopperLayerId, ...points: ReadonlyArray<string | PointUm>): ShieldTraceSegment[] {
  const at = points.map((p): PointUm => (typeof p === 'string' ? padOf(doc, p) : p));
  return at.slice(1).map((b, i) => ({ id: `t${traceSeq++}`, netId, layer, x1Um: at[i].xUm, y1Um: at[i].yUm, x2Um: b.xUm, y2Um: b.yUm, widthUm: 800 }));
}

/** 5 V from the header on the top copper, through the via `v1`, and on the bottom copper to the socket. */
const SUPPLY: ShieldDocument = {
  ...MILLED,
  vias: [viaAt('v1', VIA_AT)],
  traces: [...trace(MILLED, 'NET_5V', 'F.Cu', 'HDR_POWER.PWR_5V', VIA_AT), ...trace(MILLED, 'NET_5V', 'B.Cu', VIA_AT, 'M1.VCC')]
};

const over = (doc: ShieldDocument, footprintId: string, at: PointUm = VIA_AT, extra: Partial<PlacedShieldPart> = {}): ShieldDocument =>
  withPart(doc, footprintId, at, { id: 'u9', refDes: 'U9', ...extra });
const reportOf = (doc: ShieldDocument): PreflightCoachReport => runShieldPreflightCheck(doc, KCOMP);
const findingsIn = (report: PreflightCoachReport): ShieldDiagnosticIssue[] => report.issues.filter((i) => i.code === 'DRC_VIA_NO_ROOM');
const findingsOf = (doc: ShieldDocument): ShieldDiagnosticIssue[] => findingsIn(reportOf(doc));
const openIn = (doc: ShieldDocument, netId: string): number =>
  computeShieldConnectivity(doc, computeShieldCopperPours(doc, KCOMP).islands).airwires.filter((a) => a.netId === netId).length;
const errorsOf = (report: PreflightCoachReport): string[] => report.issues.filter((i) => i.severity === 'error').map((i) => i.title).sort();
/** Copper by its content, because undo brings traces back at the end of the list. */
const copperOf = ({ traces, vias }: ShieldDocument): string[] => [...traces, ...vias].map((c) => JSON.stringify(c)).sort();

function openStore(doc: ShieldDocument): ShieldSessionStore {
  state.shield = null;
  state.active = [];
  const store = new ShieldSessionStore();
  store.hydrateForBoard(KCOMP);
  store.doc = doc;
  store.preflight = reportOf(doc);
  return store;
}

describe('#189 a part on a wire via', () => {
  it.each([
    ['an IC socket', 'DIP8_Socket', {}],
    ['an axial resistor', 'R_Axial_RM10.16', {}],
    ['an axial resistor at 45°', 'R_Axial_RM10.16', { rotationDeg: 45 }]
  ])('%s: an error that names the via and the part', (_, footprintId, extra) => {
    expect(findingsOf(SUPPLY)).toEqual([]);
    const report = reportOf(over(SUPPLY, footprintId, VIA_AT, extra));
    const [issue, ...more] = findingsIn(report);
    expect(more).toEqual([]);
    expect(issue).toMatchObject({ severity: 'error', category: 'drc', title: 'Via (+5V) lies under U9', viaId: 'v1', partId: 'u9', netId: 'NET_5V', ...VIA_AT });
    expect(issue.explanation).toContain('On the top side U9 lies on it. Lead the net around, or move U9.');
    expect(report.status).toBe('blocked');
  });

  it('with plated holes there is no wire, so a via may lie under a part', () => {
    const doc = over(SUPPLY, 'DIP8_Socket');
    expect(findingsOf({ ...doc, rules: { ...FAB_STANDARD_RULES } })).toEqual([]);
    expect(findingsOf(doc)).toHaveLength(1);
  });

  it('names the side, and all parts when there is one on each side', () => {
    const below = over(SUPPLY, 'DIP8_Socket', VIA_AT, { side: 'bottom' });
    expect(findingsOf(below)[0].explanation).toContain('On the bottom side U9 lies on it.');
    const [both] = findingsOf(withPart(below, 'R_Axial_RM10.16', VIA_AT, { id: 'r7', refDes: 'R7' }));
    expect(both.title).toMatch(/^Via \(\+5V\) lies under (U9, R7|R7, U9)$/);
    expect(both.explanation).toContain('On the top side R7 lies on it. On the bottom side U9 lies on it.');
  });

  it('names only the part on the wire when another one reaches the edge of the joint', () => {
    const [issue] = findingsOf(withPart(over(SUPPLY, 'R_Axial_RM10.16'), 'R_Axial_RM10.16', { xUm: VIA_AT.xUm, yUm: VIA_AT.yUm + 1_700 }, { id: 'r7', refDes: 'R7', side: 'bottom' }));
    expect(issue).toMatchObject({ severity: 'error', title: 'Via (+5V) lies under U9' });
    expect(issue.explanation).not.toContain('R7');
  });

  it('from the middle of a resistor outwards: error, then a warning for the edge of the joint, then nothing', () => {
    // Half the body is 1.2 mm wide, so the wire (radius 0.3 mm) is clear of it from 1.5 mm on, its joint (0.86 mm) from 2.06 mm on
    const levelAt = (awayUm: number): string =>
      findingsOf(over(SUPPLY, 'R_Axial_RM10.16', { xUm: VIA_AT.xUm, yUm: VIA_AT.yUm + awayUm }))[0]?.severity ?? 'nothing';
    const levels = Array.from({ length: 13 }, (_, i) => levelAt(i * 200));
    expect(levels.filter((l, i) => l !== levels[i - 1])).toEqual(['error', 'warning', 'nothing']);
    expect(levelAt(1_300)).toBe('error');
    expect(levelAt(1_600)).toBe('warning');
    expect(levelAt(2_100)).toBe('nothing');
    const [issue] = findingsOf(over(SUPPLY, 'R_Axial_RM10.16', { xUm: VIA_AT.xUm, yUm: VIA_AT.yUm + 1_600 }));
    expect(issue).toMatchObject({ title: 'Via (+5V) is close to U9' });
    expect(issue.explanation).toContain('On the top side U9 stands on the edge of the joint.');
  });

  it('the plastic of a module socket is in the way, the module board high above it is not', () => {
    const at = (xUm: number, yUm: number): string[] => findingsOf({ ...MILLED, vias: [viaAt('v1', { xUm, yUm })] }).map((i) => `${i.severity} ${i.title}`);
    expect(at(35_700, 36_830)).toEqual(['error Via (+5V) lies under M1']);
    expect(at(35_000, 36_830)).toEqual(['warning Via (+5V) is close to M1']);
    const { solids } = buildShieldSolids({ assembly: buildMechanicalAssemblyIR(KCOMP, MILLED), doc: MILLED, pours: [] });
    const under: PointUm = { xUm: 40_640, yUm: 40_000 };
    expect(solids.some((o) => o.kind === 'module-board' && commonDepthUm({ ...o, holes: undefined }, { id: 0, shape: 'post', ...under, radiusUm: 300, z0Um: 0, z1Um: 40_000 }) > 0)).toBe(true);
    expect(at(under.xUm, under.yUm)).toEqual([]);
  });

  it('agrees with an independent look at the solids for vias at random places', () => {
    const rnd = makeRandom(189);
    let doc = withPart(MILLED, 'DIP8_Socket', { xUm: 50_000, yUm: 47_000 }, { id: 'u1', refDes: 'U1', rotationDeg: 30 });
    doc = withPart(doc, 'R_Axial_RM10.16', { xUm: 27_000, yUm: 30_000 }, { id: 'r1', refDes: 'R1', rotationDeg: 45 });
    doc = withPart(doc, 'C_Elec_D5_RM2.0', { xUm: 25_000, yUm: 47_000 }, { id: 'c1', refDes: 'C1', side: 'bottom' });
    doc = withPart(doc, 'Relay_SPDT_SRD05V', { xUm: 54_000, yUm: 24_000 }, { id: 'k1', refDes: 'K1', side: 'bottom' });
    const parts = doc.parts.slice(-4);
    const near = (p: PlacedShieldPart): PointUm => ({ xUm: p.xUm + Math.round((rnd() - 0.5) * 16_000), yUm: p.yUm + Math.round((rnd() - 0.5) * 16_000) });
    doc = { ...doc, vias: Array.from({ length: 240 }, (_, i) => viaAt(`v${i}`, near(parts[i % parts.length]))) };
    const assembly = buildMechanicalAssemblyIR(KCOMP, doc);
    const found = new Map(checkWireViaRoom(doc, assembly).map((i) => [i.viaId, i.severity]));
    const { solids } = buildShieldSolids({ assembly, doc, pours: [] });
    const bodies = solids.filter((o) => o.board === 'shield' && ['body', 'module-board', 'housing'].includes(o.kind));

    const seen = { error: 0, warning: 0, nothing: 0 };
    for (const { id } of doc.vias) {
      const depthOf = (kind: string): number =>
        Math.max(0, ...solids.filter((o) => o.ownerId === id && o.kind === kind).flatMap((o) => bodies.map((b) => commonDepthUm(o, { ...b, holes: undefined }))));
      const [wireUm, jointUm] = [depthOf('lead'), depthOf('joint')];
      // Up to 0.1 mm into each other counts as a touch, and there both answers are right
      if ([wireUm, jointUm].some((d) => d > 0 && d < 60)) continue;
      const expected = wireUm > 0 ? 'error' : jointUm > 0 ? 'warning' : 'nothing';
      expect(found.get(id) ?? 'nothing', id).toBe(expected);
      seen[expected]++;
    }
    expect(Math.min(seen.error, seen.nothing)).toBeGreaterThan(40);
    expect(seen.warning).toBeGreaterThan(5);
  });

  it('the vias of the routing assist always have room', () => {
    const doc = autoRoute(KCOMP, { ...stationDoc(), rules: { ...LAB_CNC_RULES } });
    expect(doc.vias.length).toBeGreaterThan(3);
    expect(findingsOf(doc)).toEqual([]);
  });

  it('the panel has a button that leads the net around and one that shows the place in the section', () => {
    const store = openStore(over(SUPPLY, 'DIP8_Socket'));
    const [issue] = findingsIn(store.preflight!);
    const panel = document.createElement('div');
    panel.innerHTML = renderPreflightCoachHtml(store, (key) => key);
    expect(panel.querySelector(`[data-coach-fix="${issue.id}"]`)?.textContent).toBe('Lead +5V around');
    expect(panel.querySelector(`[data-coach-section="${issue.id}"]`)).not.toBeNull();
    store.dispose();
  });
});

describe('#189 the button leads the net around', () => {
  const press = (store: ShieldSessionStore): void => store.applyCoachFix(findingsIn(store.preflight!)[0].fix!);

  it.each([
    ['top', 'DIP8_Socket', 'top'],
    ['bottom', 'DIP8_Socket', 'bottom'],
    ['resistor', 'R_Axial_RM10.16', 'top']
  ] as const)('one click, one undo step, no new error (%s)', (_, footprintId, side) => {
    const store = openStore(over(SUPPLY, footprintId, VIA_AT, { side }));
    const [before, copper] = [errorsOf(store.preflight!), copperOf(store.doc!)];
    press(store);
    expect(findingsIn(store.preflight!)).toEqual([]);
    expect(errorsOf(store.preflight!)).toEqual(before.filter((e) => e !== 'Via (+5V) lies under U9'));
    expect(openIn(store.doc!, 'NET_5V')).toBe(0);
    expect(store.doc!.vias).toHaveLength(1);
    expect(store.doc!.vias[0]).not.toMatchObject(VIA_AT);
    const ends = store.doc!.traces.flatMap((t) => [{ xUm: t.x1Um, yUm: t.y1Um }, { xUm: t.x2Um, yUm: t.y2Um }]);
    expect(ends).not.toContainEqual(VIA_AT);
    expect(store.statusMessage).toBe('+5V now goes another way.');
    store.undo();
    expect(copperOf(store.doc!)).toEqual(copper);
    store.dispose();
  });

  it('a via that joins two pours gets a new place', () => {
    const pours = [createDefaultGndZone(MILLED, 'F.Cu'), createDefaultGndZone(MILLED, 'B.Cu')];
    const doc = over({ ...MILLED, zones: pours, vias: [viaAt('v1', VIA_AT, 'NET_GND')] }, 'DIP8_Socket');
    expect(openIn({ ...doc, vias: [] }, 'NET_GND')).toBeGreaterThan(openIn(doc, 'NET_GND'));
    const store = openStore(doc);
    press(store);
    expect(findingsIn(store.preflight!)).toEqual([]);
    expect(openIn(store.doc!, 'NET_GND')).toBe(openIn(doc, 'NET_GND'));
    expect(store.doc!.vias.length).toBeGreaterThan(0);
    store.dispose();
  });

  it('takes off a via that nothing needs, and says so', () => {
    const doc = over({ ...SUPPLY, vias: [...SUPPLY.vias, viaAt('v2', { xUm: 25_000, yUm: 46_000 })] }, 'DIP8_Socket', { xUm: 25_000, yUm: 46_000 });
    const store = openStore(doc);
    press(store);
    expect(store.doc!.vias.map((v) => v.id)).toEqual(['v1']);
    expect(store.doc!.traces).toEqual(doc.traces);
    expect(store.statusMessage).toBe('Via removed: +5V is connected without it.');
    store.dispose();
  });

  it('leaves no via behind that would be a wire for nothing', () => {
    // Top, bottom and top again to a bare lead that can be soldered on both sides: the short way needs no via at all
    const base = withPart(MILLED, 'R_Axial_RM10.16', { xUm: 25_000, yUm: 34_000 }, { id: 'r1', refDes: 'R1', rotationDeg: 90, padNets: { '1': 'NET_5V', '2': '' } });
    const first: PointUm = { xUm: 38_100, yUm: 51_000 };
    const second: PointUm = { xUm: 26_000, yUm: 46_000 };
    const doc = over(
      {
        ...base,
        vias: [viaAt('v1', first), viaAt('v2', second)],
        traces: [
          ...trace(base, 'NET_5V', 'F.Cu', 'HDR_POWER.PWR_5V', first),
          ...trace(base, 'NET_5V', 'B.Cu', first, second),
          ...trace(base, 'NET_5V', 'F.Cu', second, 'R1.1')
        ]
      },
      'DIP8_Socket',
      second,
      { rotationDeg: 90 }
    );
    const report = reportOf(doc);
    expect(findingsIn(report).map((i) => i.viaId)).toEqual(['v2']);
    const after = rerouteVia(doc, KCOMP, 'v2', report, 'x')!.command.apply(doc);
    expect(openIn(after, 'NET_5V')).toBeLessThanOrEqual(openIn(doc, 'NET_5V'));
    for (const v of after.vias) {
      const layers = after.traces.filter((t) => [[t.x1Um, t.y1Um], [t.x2Um, t.y2Um]].some(([x, y]) => Math.hypot(x - v.xUm, y - v.yUm) < 100)).map((t) => t.layer);
      expect(new Set(layers).size, v.id).toBe(2);
    }
    expect(after.vias.map((v) => v.id)).not.toContain('v1');
  });

  it('keeps the next via when it also joins a pour', () => {
    const next: PointUm = { xUm: 28_000, yUm: 46_000 };
    const base: ShieldDocument = {
      ...MILLED,
      zones: [createDefaultGndZone(MILLED, 'F.Cu'), createDefaultGndZone(MILLED, 'B.Cu')],
      vias: [viaAt('v1', VIA_AT, 'NET_GND'), viaAt('v2', next, 'NET_GND')],
      traces: trace(MILLED, 'NET_GND', 'B.Cu', VIA_AT, next)
    };
    const doc = over(base, 'DIP8_Socket');
    const after = rerouteVia(doc, KCOMP, 'v1', reportOf(doc), 'x')!.command.apply(doc);
    expect(after.vias.map((v) => v.id)).toEqual(['v2']);
    expect(openIn(after, 'NET_GND')).toBe(openIn(doc, 'NET_GND'));
  });

  it('changes nothing and says why when there is no other way', () => {
    // The top copper around the header pin is fenced in, and the socket covers every place in there that has room for a via
    const fence: ReadonlyArray<PointUm> = [
      { xUm: 36_850, yUm: 57_000 },
      { xUm: 36_850, yUm: 52_000 },
      { xUm: 32_000, yUm: 52_000 },
      { xUm: 32_000, yUm: 40_000 },
      { xUm: 44_200, yUm: 40_000 },
      { xUm: 44_200, yUm: 52_000 },
      { xUm: 39_350, yUm: 52_000 },
      { xUm: 39_350, yUm: 57_000 }
    ];
    const walls = trace(MILLED, 'NET_D9', 'F.Cu', ...fence).map((t) => ({ ...t, widthUm: 400 }));
    const store = openStore(over({ ...SUPPLY, traces: [...SUPPLY.traces, ...walls] }, 'DIP8_Socket'));
    const doc = store.doc;
    press(store);
    expect(store.doc).toBe(doc);
    expect(store.statusMessage).toBe('A* Assist found no other way for +5V without a new fault. Move the part, or lead the net by hand.');
    store.dispose();
  });

  it('is not content with a way that makes something else worse', () => {
    const doc = over(SUPPLY, 'DIP8_Socket');
    const before = reportOf(doc);
    const { connectivity, issues } = before;
    const tryWith = (report: PreflightCoachReport): boolean => rerouteVia(doc, KCOMP, 'v1', report, 'x') !== null;
    expect(tryWith(before)).toBe(true);
    // Compared with a board that had one open connection less, one error less or no such via at all
    expect(tryWith({ ...before, connectivity: { ...connectivity, totalAirwires: connectivity.totalAirwires - 1 } })).toBe(false);
    const oneError = issues.find((i) => i.severity === 'error' && i.code !== 'DRC_VIA_NO_ROOM')!;
    expect(tryWith({ ...before, issues: issues.filter((i) => i !== oneError) })).toBe(false);
    expect(tryWith({ ...before, issues: issues.filter((i) => i.code !== 'DRC_VIA_NO_ROOM') })).toBe(false);
  });
});
