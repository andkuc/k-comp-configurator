// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Deterministic Tests for #156: Solder Access on Boards Without Plated Holes (Connectivity, Coach, Repairs) & the A* Assist
import { describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { CATALOG } from '../catalog';
import {
  FAB_STANDARD_RULES,
  LAB_CNC_RULES,
  buildMechanicalAssemblyIR,
  buildModuleGraduationCommand,
  computeShieldConnectivity,
  computeShieldCopperPours,
  createDefaultGndZone,
  createPlacedPart,
  createRuleVia,
  createShieldFromBoard,
  getStandingBodyRectsUm,
  resolveAllPads,
  routeAirwire,
  routeSingleNetAStar,
  runShieldDrc,
  runShieldPreflightCheck,
  type AStarRouteResult,
  type ShieldDiagnosticIssue
} from '../core/shield';
import { state } from '../core/state';
import type { CopperLayerId, PlacedShieldPart, ShieldDocument, ShieldTraceSegment } from '../types';
import { renderPreflightCoachHtml } from '../workspaces/views/shield/coach-panel';
import { ShieldSessionStore } from '../workspaces/views/shield/session-store';

const KCOMP = BOARDS['kcomp-v2'];

function addSocket(doc: ShieldDocument, instanceId: string, xUm: number, yUm: number): ShieldDocument {
  const bmp = CATALOG.components.find((c) => c.id === 'bmp280')!;
  const pinMap = { VCC: 'PWR_5V', GND: 'PWR_GND1', SCL: 'TOP_SCL', SDA: 'TOP_SDA' };
  const inst = { instanceId, compId: 'bmp280', i2cHeader: null, pinMap, customPos: null, rotation: 0 };
  return buildModuleGraduationCommand(doc, KCOMP, inst, bmp, 'socket-on-shield', xUm, yUm)!.apply(doc);
}

/** K-Comp V2 Shield with a BMP280 in a socket: M1.VCC, GND, SCL and SDA from x = 36.83 mm at y = 36.83 mm. */
function milledSample(): ShieldDocument {
  return addSocket({ ...createShieldFromBoard(KCOMP), rules: { ...LAB_CNC_RULES } }, 'bmp', 36_830, 36_830);
}

function addPart(doc: ShieldDocument, footprintId: string, xUm: number, yUm: number, extra: Partial<PlacedShieldPart>): ShieldDocument {
  return { ...doc, parts: [...doc.parts, { ...createPlacedPart(doc, footprintId, xUm, yUm)!, ...extra }] };
}

function withPlating(doc: ShieldDocument): ShieldDocument {
  return { ...doc, rules: { ...FAB_STANDARD_RULES } };
}

const padAt = (doc: ShieldDocument, name: string) => {
  const pad = resolveAllPads(doc).find((p) => `${p.refDes}.${p.padName}` === name);
  if (!pad) throw new Error(`no pad ${name}`);
  return pad;
};

let traceSeq = 0;
/** Straight trace through the named pads or coordinates. */
function trace(doc: ShieldDocument, netId: string, layer: CopperLayerId, ...points: ReadonlyArray<string | readonly [number, number]>): ShieldTraceSegment[] {
  const at = points.map((p) => (typeof p === 'string' ? ([padAt(doc, p).xUm, padAt(doc, p).yUm] as const) : p));
  return at.slice(1).map(([x2Um, y2Um], i) => ({ id: `t${traceSeq++}`, netId, layer, x1Um: at[i][0], y1Um: at[i][1], x2Um, y2Um, widthUm: 800 }));
}

function withRoute(doc: ShieldDocument, r: Pick<AStarRouteResult, 'traces' | 'vias'>): ShieldDocument {
  return { ...doc, traces: [...doc.traces, ...r.traces], vias: [...doc.vias, ...r.vias] };
}

const islandsOf = (doc: ShieldDocument) => computeShieldCopperPours(doc, KCOMP).islands;
const jointsOf = (doc: ShieldDocument) =>
  computeShieldConnectivity(doc, islandsOf(doc)).coveredJoints.map((j) => `${j.pads.map((p) => `${p.refDes}.${p.padName}`).join('+')} ${j.layer}`);
const openIn = (doc: ShieldDocument, netId: string): number =>
  computeShieldConnectivity(doc, islandsOf(doc)).airwires.filter((a) => a.netId === netId).length;
const drcErrors = (doc: ShieldDocument): string[] => runShieldDrc(doc, KCOMP).filter((i) => i.severity === 'error').map((i) => i.title);
const issuesOf = (doc: ShieldDocument, ...codes: string[]): ShieldDiagnosticIssue[] =>
  runShieldPreflightCheck(doc, KCOMP).issues.filter((i) => codes.includes(i.code));

function openStore(doc: ShieldDocument): ShieldSessionStore {
  state.shield = null;
  state.active = [];
  const store = new ShieldSessionStore();
  store.hydrateForBoard(KCOMP);
  store.doc = doc;
  store.preflight = runShieldPreflightCheck(doc, KCOMP);
  return store;
}

describe('#156 where a joint can be soldered', () => {
  it('a part covers its pads on its own side, bare leads and plated holes join both sides', () => {
    let doc = milledSample();
    doc = addPart(doc, 'R_Axial_RM10.16', 50_800, 30_480, { refDes: 'R1' });
    doc = addPart(doc, 'LED_SMD_0805', 20_320, 45_720, { refDes: 'D1' });
    doc = addPart(doc, 'Pot_Trimmer_RM2.54', 55_880, 45_720, { refDes: 'RV1', side: 'bottom' });
    const sides = (d: ShieldDocument, refDes: string): string[] => [
      ...new Set(resolveAllPads(d).filter((p) => p.refDes === refDes).map((p) => p.solderLayers.join('+')))
    ];
    // The header plugs in from below, the socket stands on top, the trimmer hangs on the bottom
    expect(sides(doc, 'HDR_POWER')).toEqual(['F.Cu']);
    expect(sides(doc, 'M1')).toEqual(['B.Cu']);
    expect(sides(doc, 'RV1')).toEqual(['F.Cu']);
    expect(sides(doc, 'R1')).toEqual(['F.Cu+B.Cu']);
    expect(sides(doc, 'D1')).toEqual(['F.Cu']);
    for (const ref of ['HDR_POWER', 'M1', 'RV1', 'R1']) expect(sides(withPlating(doc), ref), ref).toEqual(['F.Cu+B.Cu']);
  });

  it('on the ESP32-S3 carrier the sockets of the base board stand on top, so they are soldered on the bottom', () => {
    const esp = BOARDS['esp32-s3-devkit'];
    const doc = { ...createShieldFromBoard(esp), rules: { ...LAB_CNC_RULES } };
    const headerPads = resolveAllPads(doc).filter((p) => p.partRole === 'base-header');
    expect(headerPads.length).toBeGreaterThan(0);
    expect([...new Set(headerPads.map((p) => p.solderLayers.join('+')))]).toEqual(['B.Cu']);
  });
});

describe('#156 connectivity without plated holes', () => {
  it('a trace on the covered side leaves the net open right at the pad; with plated holes it is closed', () => {
    const base = milledSample();
    const doc = { ...base, traces: trace(base, 'NET_5V', 'B.Cu', 'HDR_POWER.PWR_5V', 'M1.VCC') };
    const { airwires, coveredJoints } = computeShieldConnectivity(doc);
    const open = airwires.filter((a) => a.netId === 'NET_5V');
    const pad = padAt(doc, 'HDR_POWER.PWR_5V');
    expect(open).toEqual([
      expect.objectContaining({ lengthUm: 0, fromXUm: pad.xUm, fromYUm: pad.yUm, fromLayers: ['F.Cu'], toLayers: ['B.Cu'], coveredPadKey: pad.key })
    ]);
    expect(coveredJoints).toEqual([
      expect.objectContaining({ netId: 'NET_5V', layer: 'B.Cu', pads: [expect.objectContaining({ key: pad.key })], airwireIds: [open[0].id], traceIds: [doc.traces[0].id] })
    ]);

    const plated = computeShieldConnectivity(withPlating(doc));
    expect(plated.airwires.some((a) => a.netId === 'NET_5V')).toBe(false);
    expect(plated.coveredJoints).toEqual([]);
  });

  it('header on top, via, socket on the bottom is closed; the same way round on the wrong sides is not', () => {
    const base = milledSample();
    const via = createRuleVia(base, 'NET_5V', 38_100, 48_260);
    const route = (atHeader: CopperLayerId, atSocket: CopperLayerId): ShieldDocument => ({
      ...base,
      traces: [
        ...trace(base, 'NET_5V', atHeader, 'HDR_POWER.PWR_5V', [38_100, 48_260]),
        ...trace(base, 'NET_5V', atSocket, [38_100, 48_260], 'M1.VCC')
      ],
      vias: [via]
    });
    expect(openIn(route('F.Cu', 'B.Cu'), 'NET_5V')).toBe(0);
    expect(jointsOf(route('F.Cu', 'B.Cu'))).toEqual([]);
    // Copper that is soldered nowhere: one entry with both pads, and the airwire between them stands for it
    const wrong = route('B.Cu', 'F.Cu');
    const joints = computeShieldConnectivity(wrong).coveredJoints;
    expect(jointsOf(wrong)).toEqual(['HDR_POWER.PWR_5V+M1.VCC B.Cu']);
    expect(joints[0].airwireIds).toHaveLength(1);
    expect(joints[0].traceIds).toEqual(wrong.traces.map((t) => t.id));
  });

  it('a GND pour on the bottom reaches the socket, but not the header', () => {
    const base = milledSample();
    const doc = { ...base, zones: [createDefaultGndZone(base, 'B.Cu')] };
    expect(jointsOf(doc)).toEqual(['HDR_IO_H.TOP_GND B.Cu']);
    expect(openIn(doc, 'NET_GND')).toBe(1);
    expect(openIn(withPlating(doc), 'NET_GND')).toBe(0);
  });
});

describe('#156 the coach', () => {
  it('reports a covered joint once, as an error at the pad with a repair', () => {
    const base = milledSample();
    const doc = { ...base, traces: trace(base, 'NET_5V', 'B.Cu', 'HDR_POWER.PWR_5V', 'M1.VCC') };
    const pad = padAt(doc, 'HDR_POWER.PWR_5V');
    const issues = issuesOf(doc, 'DRC_COVERED_JOINT');
    expect(issues).toEqual([
      expect.objectContaining({
        category: 'drc',
        severity: 'error',
        title: 'HDR_POWER.PWR_5V cannot be soldered on the bottom side',
        layer: 'B.Cu',
        xUm: pad.xUm,
        yUm: pad.yUm,
        fix: expect.objectContaining({ kind: 'route-airwire', label: 'Connect on F.Cu' })
      })
    ]);
    expect(issues[0].explanation).toContain('Net +5V arrives on B.Cu, where HDR_POWER covers the pad.');
    expect(issues[0].explanation).toContain('a wire, soldered on both sides');
    expect(issuesOf(doc, 'ERC_UNROUTED_NET').some((i) => i.netId === 'NET_5V')).toBe(false);
    expect(issuesOf(withPlating(doc), 'DRC_COVERED_JOINT', 'DRC_VIA_NEEDS_WIRE', 'DRC_SOLDER_BOTH_SIDES')).toEqual([]);
  });

  it('adds the via with one click, without a new rule violation, and undo takes it back', () => {
    const base = milledSample();
    const store = openStore({ ...base, traces: trace(base, 'NET_5V', 'B.Cu', 'HDR_POWER.PWR_5V', 'M1.VCC') });
    const before = drcErrors(store.doc!);
    store.applyCoachFix(store.preflight!.issues.find((i) => i.code === 'DRC_COVERED_JOINT')!.fix!);
    expect(store.doc!.vias.map((v) => v.netId)).toEqual(['NET_5V']);
    expect(openIn(store.doc!, 'NET_5V')).toBe(0);
    expect(store.preflight!.issues.filter((i) => i.code === 'DRC_COVERED_JOINT')).toEqual([]);
    expect(drcErrors(store.doc!)).toEqual(before);
    store.undo();
    expect(store.doc!.vias).toEqual([]);
    expect(store.doc!.traces).toHaveLength(1);
    store.dispose();
  });

  it('moves a trace to the other side where that is enough, no via needed', () => {
    let base = addPart(milledSample(), 'R_Axial_RM10.16', 50_800, 44_450, { refDes: 'R1', padNets: { '1': 'NET_I2C_SDA', '2': 'NET_5V' } });
    base = { ...base, traces: trace(base, 'NET_I2C_SDA', 'F.Cu', 'R1.1', 'M1.SDA') };
    const store = openStore(base);
    const [issue] = store.preflight!.issues.filter((i) => i.code === 'DRC_COVERED_JOINT');
    expect(issue.title).toBe('M1.SDA cannot be soldered on the top side');
    expect(issue.fix).toEqual({ kind: 'swap-trace-layers', traceIds: [base.traces[0].id], label: 'Move trace to B.Cu' });
    store.applyCoachFix(issue.fix!);
    expect(store.doc!.traces.map((t) => t.layer)).toEqual(['B.Cu']);
    expect(store.doc!.vias).toEqual([]);
    expect(store.preflight!.connectivity.coveredJoints).toEqual([]);
    store.undo();
    expect(store.doc!.traces.map((t) => t.layer)).toEqual(['F.Cu']);
    store.dispose();

    // Not where other copper lies in the way: then the way leads around it
    const blocked = { ...base, traces: [...base.traces, ...trace(base, 'NET_D7', 'B.Cu', [44_000, 40_640], [48_000, 40_640])] };
    expect(issuesOf(blocked, 'DRC_COVERED_JOINT')[0].fix).toMatchObject({ kind: 'route-airwire', label: 'Connect on B.Cu' });
  });

  it('names a trace between two sockets that has no joint at either end', () => {
    let doc = addSocket(milledSample(), 'bmp2', 36_830, 24_130);
    doc = { ...doc, traces: trace(doc, 'NET_I2C_SDA', 'F.Cu', 'M1.SDA', 'M2.SDA') };
    const [issue, ...rest] = issuesOf(doc, 'DRC_COVERED_JOINT');
    expect(rest).toEqual([]);
    expect(issue.title).toBe('M1.SDA, M2.SDA cannot be soldered on the top side');
    expect(issue.explanation).toContain('where M1, M2 cover the pads');
    expect(issue.fix).toMatchObject({ kind: 'swap-trace-layers', label: 'Move trace to B.Cu' });
  });

  it('the panel says how many findings it does not show', () => {
    const t = (key: string, params?: Record<string, unknown> | null): string => (params ? `${key} ${params.count}` : key);
    const store = openStore(milledSample());
    const [issue] = store.preflight!.issues;
    const panelWith = (n: number): HTMLElement => {
      const issues = Array.from({ length: n }, (_, i) => ({ ...issue, id: `i${i}`, title: `Finding ${i}` }));
      store.preflight = { ...store.preflight!, issues };
      const el = document.createElement('div');
      el.innerHTML = renderPreflightCoachHtml(store, t);
      return el;
    };
    const shown = (el: HTMLElement) => [el.querySelectorAll('.shield-coach-card').length, el.querySelector('.shield-muted')?.textContent];
    expect(shown(panelWith(12))).toEqual([12, undefined]);
    expect(shown(panelWith(17))).toEqual([12, 'shield.coachMore 5']);
    store.dispose();
  });

  it('lists the vias that need a wire and the leads that are soldered on both sides', () => {
    let doc = addPart(milledSample(), 'R_Axial_RM10.16', 50_800, 48_260, { refDes: 'R1', padNets: { '1': 'NET_5V', '2': '' } });
    doc = {
      ...doc,
      traces: [
        ...trace(doc, 'NET_5V', 'F.Cu', 'HDR_POWER.PWR_5V', 'R1.1'),
        ...trace(doc, 'NET_5V', 'B.Cu', 'R1.1', 'M1.VCC')
      ],
      vias: [createRuleVia(doc, 'NET_GND', 20_000, 45_000), createRuleVia(doc, 'NET_GND', 20_000, 50_000), createRuleVia(doc, 'NET_5V', 60_000, 30_000)]
    };
    expect(openIn(doc, 'NET_5V')).toBe(0);
    const [wires] = issuesOf(doc, 'DRC_VIA_NEEDS_WIRE');
    expect(wires).toMatchObject({ severity: 'info', title: '3 via(s) need a wire' });
    expect(wires.explanation).toContain('GND (2), +5V.');
    const [leads] = issuesOf(doc, 'DRC_SOLDER_BOTH_SIDES');
    expect(leads).toMatchObject({ severity: 'info', title: 'Solder 1 lead(s) on both sides' });
    expect(leads.explanation).toContain('R1.1');
  });
});

describe('#156 the A* assist', () => {
  /** Lets the assist close one airwire after the other, the shortest first, as the button does. */
  function autoRoute(start: ShieldDocument): ShieldDocument {
    let doc = start;
    for (let i = 0; i < 30; i++) {
      const islands = islandsOf(doc);
      const [next] = [...computeShieldConnectivity(doc, islands).airwires].sort((a, b) => a.lengthUm - b.lengthUm);
      if (!next) break;
      const route = routeAirwire(doc, KCOMP, next, islands, 'F.Cu');
      expect(route.ok, next.id).toBe(true);
      doc = withRoute(doc, route);
    }
    return doc;
  }

  it.each([['without a pour', false], ['with a GND pour', true]])('routes a milled board so that every joint can be soldered, %s', (_name, pour) => {
    let base = addSocket(milledSample(), 'bmp2', 36_830, 24_130);
    base = addPart(base, 'R_Axial_RM10.16', 50_800, 48_260, { refDes: 'R1', padNets: { '1': 'NET_D9', '2': 'NET_I2C_SDA' } });
    if (pour) base = { ...base, zones: [createDefaultGndZone(base, 'B.Cu')] };
    const doc = autoRoute(base);
    const { airwires, coveredJoints, routedNetCount } = computeShieldConnectivity(doc, islandsOf(doc));
    expect([airwires, coveredJoints]).toEqual([[], []]);
    expect(routedNetCount).toBe(5);
    expect(drcErrors(doc)).toEqual([]);
    expect(doc.vias.length).toBeGreaterThan(0);
    // Room for the wire: nothing stands on the via, and nothing below is too tall
    for (const v of doc.vias) {
      const r = v.diameterUm / 2;
      const under = getStandingBodyRectsUm(doc).filter((b) => v.xUm > b.minX - r && v.xUm < b.maxX + r && v.yUm > b.minY - r && v.yUm < b.maxY + r);
      expect(under, `via at ${v.xUm}, ${v.yUm}`).toEqual([]);
    }
    expect(buildMechanicalAssemblyIR(KCOMP, doc).collisions.filter((c) => doc.vias.some((v) => v.id === c.bodyAId))).toEqual([]);
  });

  it.each([['fab', false], ['milled', true]])('attaches to a trace end on the layer of the trace, %s board', (_name, milled) => {
    const sample = milled ? milledSample() : withPlating(milledSample());
    const end = [50_800, 45_720] as const;
    const doc = {
      ...sample,
      traces: [...trace(sample, 'NET_I2C_SDA', 'F.Cu', 'HDR_ANALOG.A4', end), ...trace(sample, 'NET_I2C_SDA', 'B.Cu', end, 'M1.SDA')]
    };
    const [gap, ...more] = computeShieldConnectivity(doc).airwires.filter((a) => a.netId === 'NET_I2C_SDA');
    expect(more).toEqual([]);
    expect(gap).toMatchObject({ lengthUm: 0, fromLayers: ['F.Cu'], toLayers: ['B.Cu'] });
    const route = routeAirwire(doc, KCOMP, gap, []);
    expect(route.vias).toHaveLength(1);
    expect(openIn(withRoute(doc, route), 'NET_I2C_SDA')).toBe(0);
  });

  it('begins and ends on the given layers only', () => {
    const doc = milledSample();
    const [from, to] = [padAt(doc, 'HDR_POWER.PWR_5V'), padAt(doc, 'M1.VCC')];
    const ends = { netId: 'NET_5V', fromXUm: from.xUm, fromYUm: from.yUm, toXUm: to.xUm, toYUm: to.yUm };
    const free = routeSingleNetAStar(doc, KCOMP, { ...ends, preferredLayer: 'B.Cu' });
    expect([free.vias.length, new Set(free.traces.map((t) => t.layer))]).toEqual([0, new Set(['B.Cu'])]);
    const bound = routeSingleNetAStar(doc, KCOMP, { ...ends, preferredLayer: 'B.Cu', fromLayers: ['F.Cu'], toLayers: ['B.Cu'] });
    expect(bound.vias).toHaveLength(1);
    expect(bound.traces[0]).toMatchObject({ layer: 'F.Cu', x1Um: from.xUm, y1Um: from.yUm });
    expect(bound.traces.at(-1)).toMatchObject({ layer: 'B.Cu', x2Um: to.xUm, y2Um: to.yUm });
    expect(routeSingleNetAStar(doc, KCOMP, { ...ends, fromLayers: ['F.Cu'], toLayers: ['B.Cu'], allowVias: false }).ok).toBe(false);
  });

  it('does not squeeze between two pads that leave 0.79 mm, but takes the way around', () => {
    // The pad row lies between two lines of the grid: the grid points above and below a gap are free, the step between
    // them is not. Copper on both layers leaves only these gaps and one opening far to the right
    const sample = withPlating(milledSample());
    const base = { ...sample, parts: sample.parts.map((p) => (p.refDes === 'M1' ? { ...p, yUm: 36_580 } : p)) };
    const wall = (from: number, to: number) => (['F.Cu', 'B.Cu'] as const).flatMap((layer) => trace(base, 'NET_D7', layer, [from, 36_580], [to, 36_580]));
    const route = (walls: ShieldTraceSegment[]) => {
      const doc = { ...base, traces: walls };
      const result = routeSingleNetAStar(doc, KCOMP, { netId: 'NET_D9', fromXUm: 38_100, fromYUm: 9_910, toXUm: 38_100, toYUm: 43_180 });
      return { ...result, errors: drcErrors(withRoute(doc, result)) };
    };
    const open = route([...wall(15_500, 35_000), ...wall(46_300, 58_000), ...wall(64_000, 67_500)]);
    expect([open.ok, open.clear, open.errors]).toEqual([true, true, []]);
    // Without the opening it still draws the shortest way and says that it is too tight, as the design rule check does
    const closed = route([...wall(15_500, 35_000), ...wall(46_300, 67_500)]);
    expect([closed.ok, closed.clear]).toEqual([true, false]);
    expect(closed.errors.length).toBeGreaterThan(0);
  });

  it('proposes only what the design rules accept, also between two foreign traces', () => {
    // A fence on each layer over the full width: the route has to change the layer in the gap between them
    const sample = withPlating(milledSample());
    let vias = 0;
    for (let gapUm = 1_500; gapUm <= 3_000; gapUm += 125) {
      const fence = (layer: CopperLayerId, y: number) => trace(sample, 'NET_D7', layer, [15_300, y], [67_700, y]).map((t) => ({ ...t, widthUm: 406 }));
      const doc = { ...sample, traces: [...fence('F.Cu', 46_000), ...fence('B.Cu', 46_000 + gapUm)] };
      expect(drcErrors(doc)).toEqual([]);
      for (const net of ['NET_5V', 'NET_I2C_SDA']) {
        const air = computeShieldConnectivity(doc).airwires.find((a) => a.netId === net)!;
        const route = routeAirwire(doc, KCOMP, air, [], 'F.Cu');
        if (!route.ok) continue;
        vias += route.vias.length;
        expect(route.clear).toBe(true);
        expect(drcErrors(withRoute(doc, route)), `${net} with ${gapUm} µm`).toEqual([]);
      }
    }
    expect(vias).toBeGreaterThan(10);
  });
});
