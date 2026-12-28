// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #165 A battery holder on the Shield: 3D board, section, paper template, the checks HOL-01 to HOL-03 and measuring it there
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getBoardById, setActiveBoard } from '../boards';
import { CATALOG } from '../catalog';
import { addDiscretePart, connectToJack, createEmptyCircuit, removeCircuitPart, syncHardwareAndCircuitToShield, updateDiscretePartMeta } from '../core/circuit';
import { buildMechanicalAssemblyIR, parseHolderFootprintId, renderAutoSchematicSvg, resolveAllPads, runShieldPreflightCheck, solveShieldDcOperatingPoint, type ShieldDiagnosticIssue } from '../core/shield';
import { buildAutoSilkscreenLabels, getAutoSilkscreenLabelBoundsUm } from '../core/shield/auto-silkscreen';
import { generateShieldExcellon } from '../core/shield/export/excellon';
import { generateShieldPaperTemplateSvg } from '../core/shield/export/paper-template';
import { buildShieldSolids } from '../core/shield/section/solids';
import { setLocale, setLocaleAsync } from '../i18n/index';
import type { CircuitDocument, CircuitPartInstance, PlacedShieldPart, ShieldDocument } from '../types';
import { ShieldSessionStore } from '../workspaces/views/shield/session-store';
import { state } from './helpers/project-state';

type Params = CircuitPartInstance['params'];
const board = getBoardById('kcomp-v2')!;
const RAPID: Params = { cellType: '9V', holderPreset: 'rapid-18-0590', holderMount: 'screwed' };
const RS: Params = { cellType: 'AA', cells: 3, holderPreset: 'rs-pro-1854646', holderMount: 'screwed' };

const circuitWith = (params: Params): CircuitDocument =>
  addDiscretePart(createEmptyCircuit('kcomp-v2'), 'battery', { params, pinNets: { '+': 'NET_VIN', '-': 'NET_GND' } }).doc;

/** A Shield with the pack of `params`; `patch` moves or turns the holder. */
function shieldWith(params: Params, patch: Partial<PlacedShieldPart> = {}): ShieldDocument {
  const { doc } = syncHardwareAndCircuitToShield({ board, catalog: CATALOG, activeModules: [], circuit: circuitWith(params) });
  return { ...doc, parts: doc.parts.map((p) => (p.partDefId === 'battery' ? { ...p, ...patch } : p)) };
}
const holderOf = (doc: ShieldDocument): PlacedShieldPart => doc.parts.find((p) => p.partDefId === 'battery')!;
const holesOf = (doc: ShieldDocument): Array<{ xUm: number; yUm: number; drillUm: number }> =>
  resolveAllPads(doc).filter((p) => p.partId === holderOf(doc).id && p.kind === 'npth').map(({ xUm, yUm, drillUm }) => ({ xUm, yUm, drillUm }));
const issues = (doc: ShieldDocument, code: string): ShieldDiagnosticIssue[] => runShieldPreflightCheck(doc, board).issues.filter((i) => i.code === code);

afterEach(() => { setLocale('en'); });

describe('views of the same holes', () => {
  // Turned and on the bottom: every view has to follow the part
  const PLACES: ReadonlyArray<Partial<PlacedShieldPart>> = [{}, { rotationDeg: 90 }, { side: 'bottom', rotationDeg: 180 }];

  it.each(PLACES)('3D board, section and drill file agree for %o', (place) => {
    const doc = shieldWith(RAPID, place);
    const holes = holesOf(doc);
    expect(holes).toHaveLength(3);
    const assembly = buildMechanicalAssemblyIR(board, doc);
    const inBoard = assembly.layers.find((l) => l.id === 'shield-pcb')!.mountingHoles.filter((h) => h.id.startsWith('BT1.'));
    expect(inBoard.map(({ xUm, yUm, drillUm }) => ({ xUm, yUm, drillUm }))).toEqual(holes);

    const { solids } = buildShieldSolids({ assembly, doc, pours: [] });
    const plate = solids.find((s) => s.kind === 'board' && s.board === 'shield')!;
    for (const h of holes) expect(plate.holes).toContainEqual({ xUm: h.xUm, yUm: h.yUm, radiusUm: h.drillUm / 2 });
    expect(solids.some((s) => s.ownerId === holderOf(doc).id && s.kind === 'body' && s.shape === 'box')).toBe(true);
    expect(generateShieldExcellon(doc).npthHoleCount).toBe(generateShieldExcellon(shieldWith({ ...RAPID, holderMount: 'taped' }, place)).npthHoleCount + 3);
  });

  it('a standoff keeps its one hole', () => {
    const bare = syncHardwareAndCircuitToShield({ board, catalog: CATALOG, activeModules: [] }).doc;
    const holes = buildMechanicalAssemblyIR(board, bare).layers.find((l) => l.id === 'shield-pcb')!.mountingHoles;
    expect(holes.map((h) => h.id)).toEqual(bare.parts.filter((p) => p.role === 'mounting-hole').map((p) => p.refDes));
  });

  it('the paper template shows the exact outline at 1:1 and the drill marks', () => {
    for (const place of PLACES) {
      const doc = shieldWith({ ...RS, holderLengthMm: 61.3, holderWidthMm: 47.7 }, place);
      const svg = generateShieldPaperTemplateSvg(doc, board);
      const points = /<polygon data-holder="BT1" points="([^"]+)"/.exec(svg)![1].split(' ').map((p) => p.split(',').map(Number));
      const side = (a: number[], b: number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
      expect(side(points[0], points[1])).toBeCloseTo(61.3, 2);
      expect(side(points[1], points[2])).toBeCloseTo(47.7, 2);
      expect(svg.match(/r="1\.750"/g)).toHaveLength(2);
    }
    expect(generateShieldPaperTemplateSvg(shieldWith({ cells: 6 }), board)).not.toContain('data-holder');
  });

  it('name and value of a holder as wide as the board stand side by side, not across its outline', () => {
    const doc = shieldWith({ cells: 6, holderMount: 'taped' });
    const part = holderOf(doc);
    const body = parseHolderFootprintId(part.footprintId)!;
    const [name, value] = buildAutoSilkscreenLabels(doc, board).filter((l) => l.partId === part.id && l.kind !== 'pin').map(getAutoSilkscreenLabelBoundsUm);
    const top = part.yUm - body.widthUm / 2;
    expect(Math.max(name.maxY, value.maxY), 'above the outline').toBeLessThan(top);
    expect(value.minX > name.maxX || value.maxX < name.minX).toBe(true);
    expect(Math.abs(value.minY + value.maxY - name.minY - name.maxY)).toBeLessThan(300);
  });
});

describe('HOL-01 a holder nobody measured', () => {
  it('names what is missing and leads to the measuring card, until it is there', () => {
    const [issue, ...more] = issues(shieldWith({ cells: 3, holderMount: 'screwed', holderHoles: 'rect', holderHoleMm: 3.2 }), 'HOL_NOT_MEASURED');
    expect(more).toEqual([]);
    expect(issue).toMatchObject({ severity: 'warning', category: 'mechanics', fix: { kind: 'measure-holder' } });
    expect(issue.explanation).toMatch(/gets no holes.*D · Hole to hole, G · Hole to hole across\.$/);
    expect(issues(shieldWith({ cells: 3, holderMount: 'screwed', holderHoles: 'row', holderHoleMm: 3.2, holderHoleDistMm: 30 }), 'HOL_NOT_MEASURED')).toEqual([]);
  });

  it('a data sheet counts, one without positions does not', () => {
    expect(issues(shieldWith(RS), 'HOL_NOT_MEASURED')).toEqual([]);
    expect(issues(shieldWith({ ...RS, holderPreset: 'keystone-2465' }), 'HOL_NOT_MEASURED')).toHaveLength(1);
  });

  it('asks for pins of a soldered holder, and for nothing with tape or beside the board', () => {
    expect(issues(shieldWith({ cells: 3, holderMount: 'soldered' }), 'HOL_NOT_MEASURED')[0].explanation).toMatch(/gets no pads.*positions of the pins/);
    expect(issues(shieldWith({ cells: 3, holderMount: 'taped' }), 'HOL_NOT_MEASURED')).toEqual([]);
    expect(runShieldPreflightCheck(shieldWith({ cells: 3 }), board).issues.filter((i) => i.code.startsWith('HOL_'))).toEqual([]);
  });
});

describe('HOL-02 a heavy pack on pin headers', () => {
  const heavy = (params: Params): number => issues(shieldWith({ holderMount: 'taped', ...params }), 'HOL_HEAVY_PACK').length;

  it('counts the cells: from 100 g on', () => {
    expect([heavy({ cells: 4 }), heavy({ cells: 5 }), heavy({ cells: 6 })], '92, 115 and 138 g').toEqual([0, 1, 1]);
    expect(heavy({ cells: 4, chemistry: 'nimh' }), 'NiMH cells are heavier: 108 g').toBe(1);
    expect([heavy({ cells: 8, cellType: 'AAA' }), heavy({ cellType: '9V' })]).toEqual([0, 0]);
  });

  it('standoffs solve it with one click where the board has holes for them', () => {
    setActiveBoard('kcomp-v2');
    Object.assign(state, { catalog: CATALOG, active: [], circuit: circuitWith({ cells: 6, holderMount: 'taped' }), shield: null, onboard: {} });
    const store = new ShieldSessionStore();
    store.hydrateForBoard(board);
    const find = (): ShieldDiagnosticIssue | undefined => store.preflight!.issues.find((i) => i.code === 'HOL_HEAVY_PACK');
    expect(find()!.title).toContain('138 g');
    expect(find()!.fix, 'the compact outline covers no hole of the board').toBeUndefined();
    store.fitOutlineToBaseboard();
    expect(find()!.fix?.kind).toBe('equip-standoffs');
    store.applyCoachFix(find()!.fix!);
    expect(find()).toBeUndefined();
    store.undo();
    expect(find()).toBeDefined();
    Object.assign(state, { circuit: null, shield: null });
  });
});

describe('HOL-03 cells nobody gets out', () => {
  it('two layers have half of their cells below', () => {
    const [issue] = issues(shieldWith({ cells: 6, holderMount: 'taped' }), 'HOL_CELLS_LOCKED');
    expect(issue).toMatchObject({ severity: 'info', title: 'BT1: cells cannot be taken out' });
    expect(issues(shieldWith({ cells: 6, holderLayout: '6x1', holderMount: 'taped' }), 'HOL_CELLS_LOCKED')).toEqual([]);
  });

  it('the base board lies over cells on the side that faces it', () => {
    // Without cells above 10 mm the holder fits between the boards; then only taking the Shield off helps
    const flat = { cellType: 'AAA', cells: 2, holderMount: 'taped', holderHeightMm: 8 };
    const below = shieldWith(flat, { side: 'bottom', xUm: 60_000, yUm: 60_000 });
    const [issue] = issues(below, 'HOL_CELLS_LOCKED');
    expect(issue.explanation).toMatch(/lies over the cells/);
    expect(issues(shieldWith(flat), 'HOL_CELLS_LOCKED')).toEqual([]);
  });

  it('speaks the language of the app', async () => {
    const doc = shieldWith({ cells: 6, holderMount: 'screwed' });
    const texts = (): string => runShieldPreflightCheck(doc, board).issues.filter((i) => i.code.startsWith('HOL_')).map((i) => `${i.title} ${i.explanation}`).join('\n');
    const seen = new Set<string>();
    for (const [locale, words] of [['en', /not measured[^]*138 g of[^]*taken out/], ['de', /nicht gemessen[^]*138 g Batterien[^]*herausnehmen/], ['sq', /pamatur[^]*138 g bateri[^]*hiqen/]] as const) {
      await setLocaleAsync(locale);
      expect(texts()).toMatch(words);
      expect(texts()).not.toMatch(/holder\.\w|\{\w+\}/);
      seen.add(texts());
    }
    expect(seen.size).toBe(3);
  });

  it('is a hint and does not change the export status', () => {
    const doc = shieldWith({ cells: 4, holderLayout: '2x2', holderMount: 'taped' });
    const report = runShieldPreflightCheck(doc, board);
    expect(report.issues.filter((i) => i.code === 'HOL_CELLS_LOCKED' && i.severity === 'info')).toHaveLength(1);
  });
});

describe('measuring on the Shield', () => {
  let store: ShieldSessionStore;
  const holder = (): PlacedShieldPart => holderOf(store.doc!);
  const battery = (): CircuitPartInstance => state.circuit!.parts.find((p) => p.partDefId === 'battery')!;

  beforeEach(() => {
    setActiveBoard('kcomp-v2');
    Object.assign(state, { catalog: CATALOG, active: [], circuit: circuitWith({ cells: 3, holderMount: 'screwed', holderLengthMm: 60 }), shield: null, onboard: {} });
    store = new ShieldSessionStore();
    store.hydrateForBoard(board);
  });
  afterEach(() => Object.assign(state, { active: [], circuit: null, shield: null }));

  it('writes to the battery of the circuit and to the footprint, and takes exactly that back', () => {
    const place = [holder().xUm, holder().yUm];
    store.updateBatteryHolder(holder().id, { holderHoles: 'row', holderHoleMm: 3.4, holderHoleDistMm: 31.7 });
    store.updateBatteryHolder(holder().id, { holderLengthMm: 58.2 });
    expect(battery().params).toMatchObject({ holderHoleDistMm: 31.7, holderLengthMm: 58.2 });
    const geometry = parseHolderFootprintId(holder().footprintId)!;
    expect(geometry.lengthUm).toBe(58_200);
    expect(geometry.holes!.at[1].xUm - geometry.holes!.at[0].xUm).toBe(31_700);
    expect([holder().xUm, holder().yUm]).toEqual(place);

    // What else changed in the circuit since then is not taken back
    state.circuit = updateDiscretePartMeta(state.circuit!, battery().id, { refDes: 'BT9' });
    store.undo();
    expect([battery().refDes, battery().params.holderLengthMm, battery().params.holderHoleDistMm]).toEqual(['BT9', 60, 31.7]);
    store.undo();
    expect(battery().params).not.toHaveProperty('holderHoleDistMm');
    expect(parseHolderFootprintId(holder().footprintId)).toMatchObject({ lengthUm: 60_000, holes: null });
    store.redo();
    expect(parseHolderFootprintId(holder().footprintId)!.holes!.at).toHaveLength(2);
  });

  it('does nothing without the battery in the circuit', () => {
    const { doc } = store;
    const id = holder().id;
    state.circuit = removeCircuitPart(state.circuit!, battery().id, false);
    store.updateBatteryHolder(id, { holderLengthMm: 70 });
    expect(store.doc).toBe(doc);
  });
});

describe('schematic and meter', () => {
  it.each([
    ['beside the board', {}],
    ['screwed, soldered wires', { holderMount: 'screwed' }],
    ['screwed, with a DC plug', { holderMount: 'screwed', holderConnection: 'plug' }],
    ['taped, press studs', { holderMount: 'taped', holderConnection: 'studs' }]
  ])('a battery %s is there once and feeds the jack', (_name, extra) => {
    const { doc: placed, part } = addDiscretePart(createEmptyCircuit(board.id), 'battery', { params: { cells: 8, ...extra } });
    const { doc } = syncHardwareAndCircuitToShield({ board, catalog: CATALOG, activeModules: [], circuit: connectToJack(placed, board, part.id), includeOffBoard: true });
    expect(doc.parts.filter((p) => p.partDefId === 'battery')).toHaveLength(1);
    const dcReport = solveShieldDcOperatingPoint(doc, board);
    expect([dcReport.nets.get('NET_DC_IN')?.voltageV, dcReport.nets.get('NET_5V')?.voltageV]).toEqual([12, 5]);
    const svg = renderAutoSchematicSvg(doc, board, { dcReport });
    expect(svg.match(/>BT1</g)).toHaveLength(1);
    expect(svg).toContain('8× AA');
  });
});
