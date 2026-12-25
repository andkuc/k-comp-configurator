// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #165 Battery holders: rule against real holders, measured > data sheet > rule, holes are never guessed, the footprint ID
// rebuilds the holder, the drill file has the entered holes, batteries beside the board stay off the Shield
import { describe, expect, it } from 'vitest';
import { getBoardById } from '../boards';
import { CATALOG } from '../catalog';
import { HOLDER_PRESETS, holderPresetsFor } from '../catalog/holder-catalog';
import { validateHolderPreset } from '../catalog/holder-validator';
import {
  addDiscretePart, connectToJack, createEmptyCircuit, isOffBoardPart, resolvePartPackageId, syncHardwareAndCircuitToShield, updateDiscretePartParams
} from '../core/circuit';
import {
  checkBatteryHolder, getFootprintDef, holderGeometry, holderLayoutsFor, parseHolderFootprintId, resolveAllPads, resolveBatteryHolder, ruleOutlineMm, screwForHoleUm
} from '../core/shield';
import { primitiveAabbUm } from '../core/shield/body-geom';
import { generateShieldExcellon } from '../core/shield/export/excellon';
import type { CircuitPartInstance, FootprintDef, HolderLayout, ShieldDocument } from '../types';

type Params = CircuitPartInstance['params'];
const flat = (columns: number, layers = 1): HolderLayout => ({ columns, layers, inLine: 1 });
const AA3: Params = { cellType: 'AA', cells: 3 };
const RS: Params = { ...AA3, holderPreset: 'rs-pro-1854646' };
const board = getBoardById('kcomp-v2')!;

function footprintOf(params: Params): FootprintDef {
  return getFootprintDef(resolvePartPackageId({ partDefId: 'battery', params }))!;
}

/** The pack of a circuit on a Shield, wired to VIN. */
function shieldWith(params: Params): ShieldDocument {
  const { doc } = addDiscretePart(createEmptyCircuit('kcomp-v2'), 'battery', { params, pinNets: { '+': 'NET_VIN', '-': 'NET_GND' } });
  return syncHardwareAndCircuitToShield({ board, catalog: CATALOG, activeModules: [], circuit: doc }).doc;
}

const at = (params: Params): Array<[number, number]> => resolveBatteryHolder(params).holes!.at.map((p) => [p.xUm / 1000, p.yUm / 1000]);

describe('the rule', () => {
  // docs/BATTERY_POWER_CONCEPT.md §2.3, without the outlier SBH361A
  it.each([
    ['AA', flat(1), 16.9], ['AA', flat(2), 32.9], ['AA', flat(3), 48.3], ['AA', flat(4), 63], ['AA', flat(4), 61], ['AA', flat(4), 61.7],
    ['AA', flat(3, 2), 45], ['AA', flat(3, 2), 48], ['AAA', flat(1), 13], ['AAA', flat(2), 25], ['AAA', flat(3), 37.5], ['AAA', flat(4), 50.3],
    ['9V', flat(1), 30], ['9V', flat(1), 29.6]
  ] as const)('%s %o: %f mm wide within 3 mm', (cell, layout, widthMm) => {
    expect(Math.abs(ruleOutlineMm(cell, layout).width - widthMm)).toBeLessThanOrEqual(3);
  });

  it.each([['AA', [57, 59.5, 57.9, 58]], ['AAA', [50, 53, 52.6]], ['9V', [54, 53.9]]] as const)('%s: length within 3 mm', (cell, lengths) => {
    for (const mm of lengths) expect(Math.abs(ruleOutlineMm(cell, flat(1)).length - mm)).toBeLessThanOrEqual(3);
  });

  it('arranges packs as shops sell them, and offers the other ways', () => {
    const layouts = (cells: number): string[] => holderLayoutsFor('AA', cells).map((l) => `${l.columns}x${l.layers}x${l.inLine}`);
    expect(layouts(1)).toEqual(['1x1x1']);
    expect(layouts(4)[0]).toBe('4x1x1');
    expect(layouts(6)).toEqual(['3x2x1', '6x1x1', '2x2x2', '3x1x2']);
    expect(layouts(5)[0], 'one place stays empty').toBe('3x2x1');
    expect(holderLayoutsFor('9V', 6)).toHaveLength(1);
  });
});

describe('presets', () => {
  it('every file is valid, named like its ID and has a source with a date', () => {
    const files = import.meta.glob('../../catalog/holders/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;
    expect(Object.keys(files).length).toBeGreaterThanOrEqual(7);
    for (const [path, raw] of Object.entries(files)) {
      expect(validateHolderPreset(raw, path.split('/').at(-1)!.replace('.json', '')), path).toEqual([]);
    }
    expect(HOLDER_PRESETS).toHaveLength(Object.keys(files).length);
  });

  it('are offered for exactly their pack', () => {
    expect(holderPresetsFor('AA', 3).map((p) => p.id)).toEqual(['keystone-2465', 'rs-pro-1854646']);
    expect(holderPresetsFor('9V', 1).map((p) => p.id)).toEqual(['keystone-1294', 'rapid-18-0590']);
    expect(holderPresetsFor('AA', 6)).toEqual([]);
    expect(resolveBatteryHolder({ cellType: 'AA', cells: 4, holderPreset: 'rs-pro-1854646' }).preset, 'made for three cells').toBeNull();
  });

  it('a broken file is refused with the reason', () => {
    const good = HOLDER_PRESETS.find((p) => p.id === 'rs-pro-1854646')!;
    const broken = (patch: object): string[] => validateHolderPreset({ ...good, ...patch });
    expect(broken({ source: undefined })).toEqual(['source: every preset names where its values come from']);
    expect(broken({ holes: { diameterMm: 3.5, distanceMm: 30 } })).toEqual([
      'holes: distanceMm without a pattern', 'holes.count: needed (1 to 6) as long as the positions are not known'
    ]);
    expect(broken({ holes: { diameterMm: 3.5, pattern: 'cross', distanceMm: 60, edgeMm: 29 } })).toEqual(['holes.distanceMm: larger than the holder']);
    expect(broken({ cells: 4 })).toEqual(['layout: has fewer places than cells']);
    expect(broken({ colour: 'black' })).toEqual(['colour: unknown field']);
  });
});

describe('measured beats data sheet beats rule', () => {
  it('names the source of every value', () => {
    const rule = resolveBatteryHolder(AA3);
    expect([rule.length, rule.width, rule.height]).toEqual([
      { mm: 58, source: 'computed' }, { mm: 47.9, source: 'computed' }, { mm: 16, source: 'computed' }
    ]);
    const sheet = resolveBatteryHolder(RS);
    expect([sheet.width, sheet.height, sheet.holes?.diameter]).toEqual([
      { mm: 48.3, source: 'datasheet' }, { mm: 17, source: 'datasheet' }, { mm: 3.5, source: 'datasheet' }
    ]);
    const own = resolveBatteryHolder({ ...RS, holderWidthMm: 47.85, holderHoleMm: 3.2 });
    expect([own.width, own.holes?.diameter, own.length.source]).toEqual([
      { mm: 47.85, source: 'measured' }, { mm: 3.2, source: 'measured' }, 'datasheet'
    ]);
  });

  it('counts cells that stand out of the tray', () => {
    // Keystone draws the empty tray 13.9 mm high; a cell alone has 14.5 mm
    const one = resolveBatteryHolder({ cellType: 'AA', cells: 1, holderPreset: 'keystone-2461' });
    expect(one.height).toEqual({ mm: 16, source: 'computed' });
  });

  it('stores only what was entered, and forgets what was emptied', () => {
    let { doc } = addDiscretePart(createEmptyCircuit('kcomp-v2'), 'battery', { params: AA3 });
    const params = (): Params => doc.parts[0].params;
    const plain = params();
    expect(Object.keys(plain).filter((k) => k.startsWith('holder'))).toEqual([]);
    const change = (patch: Params): void => { doc = updateDiscretePartParams(doc, doc.parts[0].id, patch); };
    change({ holderMount: 'screwed', holderWidthMm: 47.85, holderLengthMm: '', holderHoleMm: 'wide', holderHoles: 'star' });
    expect(params()).toEqual({ ...plain, holderMount: 'screwed', holderWidthMm: 47.85 });
    change({ holderMount: 'beside', holderWidthMm: '' });
    expect(params()).toEqual(plain);
  });
});

describe('holes', () => {
  it('are never suggested', () => {
    expect(resolveBatteryHolder({ ...AA3, holderMount: 'screwed' })).toMatchObject({ holes: null, gaps: ['pattern'] });
    // The data sheet of Keystone has the diameter, but not where the holes are
    expect(resolveBatteryHolder({ ...AA3, holderMount: 'screwed', holderPreset: 'keystone-2465' })).toMatchObject({ holes: null, gaps: ['pattern'] });
    const half = resolveBatteryHolder({ ...AA3, holderMount: 'screwed', holderHoles: 'rect', holderHoleDistMm: 22 });
    expect([half.gaps, half.holes?.at]).toEqual([['diameter', 'across'], []]);
    expect(footprintOf({ ...AA3, holderMount: 'screwed' }).pads.map((p) => p.id), 'only the solder pads').toEqual(['+', '-']);
  });

  it('come from the data sheet', () => {
    expect(at(RS)).toEqual([[29, 9.15], [29, 39.15]]);
    expect(at({ cellType: '9V', holderPreset: 'rapid-18-0590' })).toEqual([[12.5, 4], [40.5, 4], [26.5, 26]]);
    expect(at({ cellType: '9V', holderPreset: 'keystone-1294' })).toEqual([[15.2, 2.9], [15.2, 26.7], [37.4, 2.9], [37.4, 26.7]]);
  });

  it('follow what was measured, either way', () => {
    const row = { ...AA3, holderLengthMm: 58, holderWidthMm: 48.3, holderHoles: 'row', holderHoleMm: 3.3 };
    expect(at({ ...row, holderHoleDistMm: 30, holderHoleEdgeMm: 13.5 })).toEqual([[13.5, 24.15], [43.5, 24.15]]);
    expect(at({ ...row, holderHoleDistMm: 30 }), 'without F in the middle').toEqual([[14, 24.15], [44, 24.15]]);
    const inner = resolveBatteryHolder({ ...row, holderHoleDistMm: 26.7, holderHoleSpan: 'inner' });
    expect(inner.holes?.distance, 'inner edge to inner edge plus one diameter').toEqual({ mm: 30, source: 'measured' });
    const open = resolveBatteryHolder({ ...row, holderHoleMm: '', holderMount: 'screwed', holderHoleDistMm: 26.7, holderHoleSpan: 'inner' });
    expect(open.gaps, 'no sum without the diameter').toEqual(['diameter', 'distance']);
    expect(at({ ...AA3, holderHoles: 'free', holderHoleMm: 3, holderHolePoints: '1.25,2.5; 30,40' })).toEqual([[1.25, 2.5], [30, 40]]);
  });

  it('of another pattern than the one of the data sheet have to be measured', () => {
    expect(resolveBatteryHolder({ ...RS, holderMount: 'screwed', holderHoles: 'row' }).gaps).toEqual(['distance']);
    expect(resolveBatteryHolder({ ...RS, holderMount: 'screwed', holderHoles: 'none' }).gaps).toEqual(['pattern']);
  });

  it('end up in the drill file exactly where they were entered', () => {
    const doc = shieldWith({ ...AA3, holderMount: 'screwed', holderLengthMm: 58, holderWidthMm: 48.3, holderHoles: 'row', holderHoleMm: 3.35, holderHoleDistMm: 30.15, holderHoleEdgeMm: 13.5 });
    const holes = resolveAllPads(doc).filter((p) => p.refDes === 'BT1' && p.kind === 'npth');
    expect(holes).toHaveLength(2);
    expect(holes[1].xUm - holes[0].xUm).toBe(30150);
    const part = doc.parts.find((p) => p.refDes === 'BT1')!;
    expect(holes[0].xUm - (part.xUm - 29000)).toBe(13500);
    const { npth } = generateShieldExcellon(doc);
    const tool = /^(T\d+)C3\.350$/m.exec(npth)?.[1];
    const drilled = new RegExp(`^${tool}\\n((?:X.*\\n)+)`, 'm').exec(npth)![1].trim().split('\n').map((l) => /X(.+)Y(.+)/.exec(l)!.slice(1).map(Number));
    expect(drilled).toHaveLength(2);
    expect(drilled[1][0] - drilled[0][0]).toBeCloseTo(30.15, 6);
    expect(drilled[1][1]).toBe(drilled[0][1]);
  });
});

describe('checks while typing', () => {
  const problems = (params: Params): string[] => checkBatteryHolder(resolveBatteryHolder(params)).map((p) => `${p.kind}:${p.field}`);
  it('says what does not add up, and takes it anyway', () => {
    expect(problems(AA3)).toEqual([]);
    expect(problems(RS)).toEqual([]);
    expect(problems({ ...AA3, holderLengthMm: 48 })).toEqual(['cells-do-not-fit:length']);
    expect(problems({ ...AA3, holderWidthMm: 40, holderHeightMm: 12 })).toEqual(['cells-do-not-fit:width', 'cells-do-not-fit:height']);
    expect(problems({ ...AA3, holderLengthMm: 85 })).toEqual(['off-the-rule:length']);
    expect(problems({ ...AA3, holderHoles: 'free', holderHoleMm: 3, holderHolePoints: '10,10;57.5,20' })).toEqual(['hole-outside:holes']);
    expect(resolveBatteryHolder({ ...AA3, holderLengthMm: 85 }).length).toEqual({ mm: 85, source: 'measured' });
  });
});

describe('footprint', () => {
  const variants: Params[] = [
    { ...AA3, holderMount: 'taped' },
    { ...RS, holderMount: 'screwed' },
    { cellType: 'AAA', cells: 4, holderLayout: '2x2', holderMount: 'taped', holderExit: 'top' },
    { cellType: 'AA', cells: 8, holderLayout: '4x1x2', holderMount: 'taped', holderConnection: 'plug' },
    { cellType: '9V', holderPreset: 'rapid-18-0590', holderMount: 'screwed' },
    { cellType: '9V', holderPreset: 'keystone-1294', holderMount: 'soldered' },
    { cellType: 'AA', cells: 12, holderMount: 'taped', holderExit: 'left' }
  ];

  it.each(variants)('the ID alone rebuilds it: %o', (params) => {
    const holder = resolveBatteryHolder(params);
    const fp = footprintOf(params);
    expect(parseHolderFootprintId(fp.id)).toEqual(holderGeometry(holder));
    const boxes = fp.body3d.map(primitiveAabbUm);
    const span = (lo: 'minX' | 'minY' | 'minZ', hi: 'maxX' | 'maxY' | 'maxZ'): number => Math.max(...boxes.map((b) => b[hi])) - Math.min(...boxes.map((b) => b[lo]));
    expect([span('minX', 'maxX'), span('minY', 'maxY'), span('minZ', 'maxZ')].map((um) => um / 1000), 'the body is as large as the holder').toEqual([
      holder.length.mm, holder.width.mm, holder.height.mm
    ]);
    expect(fp.body3d.filter((b) => b.label !== 'Battery holder')).toHaveLength(holder.cell === '9V' ? 1 : holder.cells * 2);
  });

  it('has solder pads for leads, none for a plug, and pins where the data sheet puts them', () => {
    const pads = (params: Params): string[] => footprintOf(params).pads.map((p) => `${p.id}:${p.kind}`);
    expect(pads({ ...RS, holderMount: 'screwed' })).toEqual(['+:tht', '-:tht', 'H1:npth', 'H2:npth']);
    expect(pads({ ...RS, holderMount: 'screwed', holderConnection: 'plug' })).toEqual(['H1:npth', 'H2:npth']);
    expect(pads({ ...RS, holderMount: 'taped' })).toEqual(['+:tht', '-:tht']);
    const pins = footprintOf({ cellType: '9V', holderPreset: 'keystone-1294', holderMount: 'soldered' }).pads;
    expect(pins.map((p) => [p.id, p.xUm, p.yUm, p.drillUm])).toEqual([['+', -26950, -6350, 2000], ['-', -26950, 6350, 2000]]);
    expect(resolveBatteryHolder({ ...RS, holderMount: 'soldered' }).gaps).toEqual(['pins']);
  });

  it('refuses IDs that are no holder', () => {
    for (const id of ['BatteryHolder_AAx6_2x1x1_58000x48300x17000', 'BatteryHolder_CRx1_1x1x1_58000x48300x17000', 'BatteryHolder_AAx3_3x1x1', 'BatteryHolder_AAx0_1x1x1_58000x48300x17000']) {
      expect(getFootprintDef(id), id).toBeNull();
    }
  });

  it('picks a screw that passes through the hole', () => {
    expect([2.5, 2.9, 3, 3.3, 3.5, 4.3].map((d) => screwForHoleUm(d * 1000).thread)).toEqual(['M2', 'M2.5', 'M2.5', 'M3', 'M3', 'M4']);
  });
});

describe('on the Shield', () => {
  const battery = (doc: ShieldDocument): unknown => doc.parts.find((p) => p.refDes === 'BT1');

  it('only a mounted battery is there, old projects stay as they were', () => {
    expect(isOffBoardPart({ partDefId: 'battery', params: { cellType: 'AA', cells: 6, chemistry: 'alkaline' } })).toBe(true);
    expect(isOffBoardPart({ partDefId: 'dc-adapter', params: { holderMount: 'screwed' } })).toBe(true);
    expect(isOffBoardPart({ partDefId: 'battery', params: { ...AA3, holderMount: 'taped' } })).toBe(false);
    expect(battery(shieldWith(AA3))).toBeUndefined();
    expect(battery(shieldWith({ ...AA3, holderPreset: 'rs-pro-1854646', holderWidthMm: 48 }))).toBeUndefined();
    expect(battery(shieldWith({ ...RS, holderMount: 'screwed' }))).toMatchObject({
      footprintId: 'BatteryHolder_AAx3_3x1x1_58000x48300x17000_H3500C5000P29000x9150P29000x39150_Wr',
      padNets: { '+': 'NET_VIN', '-': 'NET_GND' }
    });
  });

  it('stays where it was moved when a measure changes', () => {
    const { doc: start } = addDiscretePart(createEmptyCircuit('kcomp-v2'), 'battery', { params: { ...RS, holderMount: 'screwed' } });
    const circuit = connectToJack(start, board, start.parts[0].id);
    const sync = (c: typeof circuit, existingShield?: ShieldDocument): ShieldDocument =>
      syncHardwareAndCircuitToShield({ board, catalog: CATALOG, activeModules: [], circuit: c, existingShield }).doc;
    const first = sync(circuit);
    const moved = { ...first, parts: first.parts.map((p) => (p.refDes === 'BT1' ? { ...p, xUm: 61_000, yUm: 47_000, rotationDeg: 90 } : p)) };
    const next = sync(updateDiscretePartParams(circuit, circuit.parts[0].id, { holderWidthMm: 48 }), moved);
    expect(battery(next)).toMatchObject({ xUm: 61_000, yUm: 47_000, rotationDeg: 90 });
    expect((battery(next) as { footprintId: string }).footprintId).toContain('58000x48000x17000');
  });
});
