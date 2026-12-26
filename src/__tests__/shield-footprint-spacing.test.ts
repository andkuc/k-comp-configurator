// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #120 Pads inside one footprint: every placeable footprint against both presets, and one finding for each part that breaks a rule
import { afterEach, describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { CATALOG } from '../catalog';
import { HOLDER_PRESETS } from '../catalog/holder-catalog';
import { CORE_DISCRETE_PARTS, addDiscretePart, createEmptyCircuit, syncHardwareAndCircuitToShield } from '../core/circuit';
import {
  DESIGN_RULE_PRESETS,
  FAB_STANDARD_RULES,
  FOOTPRINT_BUILDERS,
  JUMPER_PITCH_PRESETS_MM,
  LAB_CNC_RULES,
  METRIC_THREAD_SIZES,
  SHIELD_PAD_2_00_MM,
  buildCustomMountingHoleFootprintId,
  buildJumperFootprintId,
  createPlacedPart,
  createShieldFromBoard,
  ensureBaseHeaderFootprint,
  ensureMountingHoleFootprint,
  ensurePhysicalModuleFootprint,
  findTightPads,
  getFootprintDef,
  listPlaceableFootprints,
  mmToUm,
  registerDynamicFootprint,
  runShieldDrc,
  runShieldPreflightCheck,
  transformLocalToWorldUm,
  type ShieldDiagnosticIssue
} from '../core/shield';
import { batteryPackageId } from '../core/shield/holder-footprint';
import { setLocale, setLocaleAsync } from '../i18n/index';
import type { CircuitPartInstance, FootprintDef, FootprintPadDef, PlacedShieldPart, ShieldDesignRules, ShieldDocument } from '../types';

const board = BOARDS['kcomp-v2'];

/**
 * Library footprints that the mill cannot make, with the reason. Only for `lab-cnc-mill`: a footprint that breaks the
 * rules of the PCB manufacturer is wrong. An entry needs a pin pitch that leaves no room for smaller pads.
 */
const NOT_MILLABLE: Readonly<Record<string, string>> = {};

/**
 * The annular ring of 0.45 mm on a milled board is a rule for vias, where a wire is soldered on both sides. Pads around
 * the pins of a part stay below it: at 2.0 mm pitch the ring leaves no room for the pin (decided in #118). This is the
 * smallest ring accepted there.
 */
const MILLED_PAD_RING_UM = mmToUm((SHIELD_PAD_2_00_MM.size - SHIELD_PAD_2_00_MM.drill) / 2);

const range = (from: number, to: number, step = 1): number[] => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

/** IDs that carry their own measures. Every builder in `FOOTPRINT_BUILDERS` has to find at least one of its own here. */
function parametricIds(): string[] {
  const holders = [
    ...HOLDER_PRESETS.map((p) => ({ cellType: p.cell, cells: p.cells, holderPreset: p.id })),
    ...['AA', 'AAA', '9V'].flatMap((cellType) => [1, 2, 4, 6, 10].map((cells) => ({ cellType, cells, holderHoles: 'row', holderHoleMm: 3.2, holderHoleDistMm: 30 })))
  ].flatMap((holder) =>
    ['screwed', 'taped', 'soldered'].flatMap((holderMount) =>
      ['wires', 'pins'].flatMap((holderConnection) =>
        ['left', 'right', 'top', 'bottom'].map((holderExit) => batteryPackageId({ ...holder, holderMount, holderConnection, holderExit }))
      )
    )
  );
  return [
    ...range(2, 16).flatMap((n) => ['PinHeader', 'PinSocket'].flatMap((kind) => ['Vertical', 'Horizontal'].map((dir) => `${kind}_1x${n}_P2.54mm_${dir}`))),
    ...range(2, 6).map((n) => `Terminal_5.08mm_${n}P`),
    ...range(8, 24, 2).map((n) => `DIP_${n}_W7.62mm`),
    ...[2.54, ...JUMPER_PITCH_PRESETS_MM, 30.48].map(buildJumperFootprintId),
    ...[1, 2, 3.5, 6, 15].map(buildCustomMountingHoleFootprintId),
    ...METRIC_THREAD_SIZES.flatMap((thread) => [`MountingHole_${thread}`, `Standoff_Hex_FF_${thread}_L11mm`, `Spacer_Round_${thread}_L11mm`]),
    ...['ModCable_x', 'ModSock_x', 'ModSolder_x', 'BaseHeader_x'].flatMap((family) => [2, 8, 20].map((n) => `${family}_${n}p`)),
    'MountingHole_D3200_K6200_NPTH',
    ...holders.filter((id): id is string => id !== undefined)
  ];
}

/** Everything that can end up on a Shield without a footprint of the user's own. */
function everyFootprint(): Map<string, FootprintDef> {
  const byId = (id: string): FootprintDef => {
    const fp = getFootprintDef(id);
    if (!fp) throw new Error(`No footprint for ${id}`);
    return fp;
  };
  const boards = Object.values(BOARDS);
  const all = [
    ...listPlaceableFootprints(),
    ...CORE_DISCRETE_PARTS.flatMap((p) => p.supportedPackages.map(byId)),
    ...parametricIds().map(byId),
    ...boards.flatMap((b) => (b.mechanical?.headers ?? []).map((h) => ensureBaseHeaderFootprint(b.id, h))),
    ...boards.flatMap((b) => (b.mechanical?.mountingHoles ?? []).map(ensureMountingHoleFootprint)),
    ...CATALOG.components.flatMap((c) => {
      const phys = c.shieldBridge?.physicalMm;
      const socket = c.shieldBridge?.socketFootprintId;
      return [...(phys?.pins?.length ? [false, true].map((soldered) => ensurePhysicalModuleFootprint(c, phys, soldered)) : []), ...(socket ? [byId(socket)] : [])];
    })
  ];
  return new Map(all.map((fp) => [fp.id, fp]));
}

/** Without a circuit nobody knows which pads belong together, so all of them have to stay apart. */
const allApart = (pad: FootprintPadDef): string => pad.id;

const ringUm = (pad: FootprintPadDef): number => (Math.min(pad.widthUm, pad.heightUm) - (pad.drillUm ?? 0)) / 2;

/** What is wrong with a footprint under a preset, in words. */
function violations(fp: FootprintDef, rules: Readonly<ShieldDesignRules>): string[] {
  const minRingUm = rules.profileId === 'lab-cnc-mill' ? MILLED_PAD_RING_UM : rules.minAnnularRingUm;
  return [
    ...findTightPads(fp.pads, rules, allApart).map((p) => `${fp.id} (${rules.profileId}) ${p.rule} ${p.a.id}–${p.b.id}: ${p.gapUm} < ${p.minUm} µm`),
    ...fp.pads.filter((p) => p.kind === 'tht' && ringUm(p) < minRingUm).map((p) => `${fp.id} (${rules.profileId}) ring ${p.id}: ${ringUm(p)} < ${minRingUm} µm`)
  ];
}

/** Violations that nobody has explained, and explanations that nobody needs any more. */
function sweep(footprints: Iterable<FootprintDef>, notMillable: Readonly<Record<string, string>>): string[] {
  const unused = new Set(Object.keys(notMillable));
  const found = [...footprints].flatMap((fp) => {
    return Object.values(DESIGN_RULE_PRESETS).flatMap((rules) => {
      const wrong = violations(fp, rules);
      if (rules.profileId !== 'lab-cnc-mill' || wrong.length === 0 || !notMillable[fp.id]) return wrong;
      unused.delete(fp.id);
      return [];
    });
  });
  return [...found, ...[...unused].map((id) => `${id}: not needed in the list`)];
}

const base = (id: string): FootprintDef => getFootprintDef(id)!;
/** A footprint of the user's own, as a project brings it along. */
const own = (id: string, pads: ReadonlyArray<Partial<FootprintPadDef>>): FootprintDef =>
  registerDynamicFootprint({ ...base('R_SMD_0805'), id, name: id, pads: pads.map((p, i) => ({ ...base('R_SMD_0805').pads[0], id: String(i + 1), ...p })) });
const row = (count: number, pitchUm: number, pad: Partial<FootprintPadDef>): Array<Partial<FootprintPadDef>> =>
  range(0, count - 1).map((i) => ({ xUm: Math.round((i - (count - 1) / 2) * pitchUm), yUm: 0, ...pad }));
const THT = { kind: 'tht', shape: 'circle', layers: ['F.Cu', 'B.Cu'] } as const;

/** 0.65 mm pitch: no trouble for a manufacturer, too narrow for the mill (0.25 mm between the pads). */
const TSSOP = own('Own_TSSOP_P0.65', row(4, 650, { widthUm: 400, heightUm: 1500 }));
const OLD_CAPACITOR: FootprintDef = registerDynamicFootprint({
  ...base('C_Elec_D5_RM2.0'),
  id: 'Own_C_Elec_before_120',
  pads: base('C_Elec_D5_RM2.0').pads.map((p) => ({ ...p, widthUm: 1700, heightUm: 1700 }))
});

afterEach(() => { setLocale('en'); });

describe('every placeable footprint', () => {
  const all = everyFootprint();

  it('keeps its own pads apart under both presets, or stands in the list with a reason', () => {
    expect(all.size).toBeGreaterThan(300);
    expect(sweep(all.values(), NOT_MILLABLE)).toEqual([]);
    expect(Object.values(NOT_MILLABLE).filter((reason) => reason.trim().length < 20)).toEqual([]);
  });

  it('covers every family of IDs that carry their measures', () => {
    const ids = parametricIds();
    expect(FOOTPRINT_BUILDERS.map((build) => ids.some((id) => build(id) !== null))).toEqual(FOOTPRINT_BUILDERS.map(() => true));
    expect(ids.filter((id) => /^BatteryHolder_.*_S\d/.test(id)).length, 'holders with pins').toBeGreaterThan(0);
    expect(ids.filter((id) => /^BatteryHolder_.*_W[lrtb]/.test(id)).length, 'holders with leads').toBeGreaterThan(0);
  });

  it('fails for a new footprint that is too tight, and for an entry without need', () => {
    expect(sweep([OLD_CAPACITOR], {})).toEqual(['Own_C_Elec_before_120 (lab-cnc-mill) copper 1–2: 300 < 450 µm']);
    expect(sweep([TSSOP], {})).toEqual(['Own_TSSOP_P0.65 (lab-cnc-mill) copper 1–2: 250 < 450 µm']);
    expect(sweep([TSSOP], { [TSSOP.id]: 'Pins every 0.65 mm' })).toEqual([]);
    const wrong = own('Own_wrong_everywhere', row(2, 500, { widthUm: 400, heightUm: 1500 }));
    expect(sweep([wrong], { [wrong.id]: 'No excuse for the manufacturer' }), 'no exception for the other preset').toEqual(['Own_wrong_everywhere (fab-standard-2layer) copper 1–2: 100 < 200 µm']);
    const thin = own('Own_thin_ring', [{ ...THT, xUm: 0, yUm: 0, widthUm: 1300, heightUm: 1300, drillUm: 900 }]);
    expect(sweep([thin], {})).toEqual(['Own_thin_ring (lab-cnc-mill) ring 1: 200 < 300 µm']);
    expect(sweep([base('LED_D5mm')], { LED_D5mm: 'Has room enough' })).toEqual(['LED_D5mm: not needed in the list']);
  });

  it('the 5 mm capacitor has the pads for its 0.55 mm leads and 0.50 mm between them', () => {
    const pads = base('C_Elec_D5_RM2.0').pads;
    expect(pads.map((p) => [p.xUm, p.widthUm, p.heightUm, p.drillUm])).toEqual([[-1000, 1500, 1500, 800], [1000, 1500, 1500, 800]]);
    expect(findTightPads(pads, { ...LAB_CNC_RULES, minClearanceUm: 503 }, allApart)[0].gapUm).toBe(500);
  });
});

describe('the distance between two pads', () => {
  const gapOf = (a: Partial<FootprintPadDef>, b: Partial<FootprintPadDef>, net = allApart): number | undefined =>
    findTightPads(own('Own_pair', [a, b]).pads, { minClearanceUm: 5000, minEdgeClearanceUm: 5000, minDrillToDrillUm: 0 }, net)[0]?.gapUm;
  const size = (widthUm: number, heightUm = widthUm): Partial<FootprintPadDef> => ({ widthUm, heightUm });

  it('is exact for long, round and diagonal pads', () => {
    // SOIC: pads much longer than wide, side by side. A circle around them would overlap
    expect(gapOf({ xUm: 0, yUm: 0, ...size(600, 1950) }, { xUm: 1270, yUm: 0, ...size(600, 1950) })).toBe(670);
    const [rect, circle] = [{ shape: 'rect' }, { shape: 'circle' }] as const;
    expect(gapOf({ xUm: 0, yUm: 0, ...size(1000), ...rect }, { xUm: 1300, yUm: 1400, ...size(1000), ...rect })).toBe(500);
    expect(gapOf({ xUm: 0, yUm: 0, ...size(1000), ...circle }, { xUm: 3000, yUm: 4000, ...size(1000), ...circle })).toBe(4000);
    expect(gapOf({ xUm: 0, yUm: 0, ...size(1000), ...rect }, { xUm: 3500, yUm: 4500, ...size(1000), ...circle })).toBe(4500);
    expect(gapOf({ xUm: 0, yUm: 0, ...size(3000, 1000), shape: 'oval' }, { xUm: 0, yUm: 1700, ...size(1000), ...circle })).toBe(700);
  });

  it('does not count for one net, for pads that overlap on purpose and for pads on different sides', () => {
    const near = { xUm: 900, yUm: 0, ...size(800) };
    const at = { xUm: 0, yUm: 0, ...size(800) };
    expect(gapOf(at, near)).toBe(100);
    expect(gapOf(at, near, () => 'NET_GND')).toBeUndefined();
    expect(gapOf(at, near, () => ''), 'without a net they still need the gap').toBe(100);
    expect(gapOf(at, { ...near, layers: ['B.Cu'] })).toBeUndefined();
    const over = { ...near, xUm: 500 };
    expect(gapOf(at, over, () => '')).toBeUndefined();
    expect(gapOf(at, over), 'two nets that touch are a short circuit').toBe(0);
  });

  it('knows holes: from hole to hole on any net, and from a hole without copper to a pad', () => {
    const rules = { minClearanceUm: 0, minEdgeClearanceUm: 500, minDrillToDrillUm: 500 };
    const pad = (xUm: number, more: Partial<FootprintPadDef> = {}): Partial<FootprintPadDef> => ({ ...THT, xUm, yUm: 0, ...size(1400), drillUm: 1000, ...more });
    const find = (...pads: Array<Partial<FootprintPadDef>>) =>
      findTightPads(own('Own_holes', pads).pads, rules, () => 'NET_GND').map((p) => [p.rule, p.gapUm]);
    expect(find(pad(0), pad(1400))).toEqual([['holes', 400]]);
    expect(find(pad(0), pad(1500))).toEqual([]);
    // The room for the screw head is no copper: only the hole counts
    const screw = { kind: 'npth', ...size(6000), drillUm: 3000 } as const;
    expect(find(pad(0), pad(2600, screw))).toEqual([['hole-to-copper', 400]]);
    expect(find(pad(0), pad(2700, screw))).toEqual([]);
    expect(find(pad(0, screw), pad(4000, screw))).toEqual([]);
  });
});

describe('the finding in the coach', () => {
  const withRules = (doc: ShieldDocument, rules: Readonly<ShieldDesignRules>): ShieldDocument => ({ ...doc, rules: { ...rules } });
  const tightIn = (doc: ShieldDocument, rules: Readonly<ShieldDesignRules>): ShieldDiagnosticIssue[] =>
    runShieldPreflightCheck(withRules(doc, rules), board).issues.filter((i) => i.code === 'DRC_PART_PADS');

  /** Parts side by side in the free middle of the Shield, every pad on a net of its own. */
  function shieldWith(ids: ReadonlyArray<string>, patch: Partial<PlacedShieldPart> = {}): ShieldDocument {
    const empty = createShieldFromBoard(board);
    const parts = ids.map((id, i): PlacedShieldPart => {
      const part = createPlacedPart(empty, id, 25_000 + i * 12_000, 30_000)!;
      const padNets = Object.fromEntries(base(id).pads.map((p) => [p.id, `NET_${i}_${p.id}`]));
      return { ...part, id: `own_${i}`, refDes: `X${i + 1}`, padNets, ...patch };
    });
    return { ...empty, parts: [...empty.parts, ...parts] };
  }

  it('comes for every footprint that the mill cannot make, and never for the manufacturer', () => {
    for (const id of [TSSOP.id, OLD_CAPACITOR.id, ...Object.keys(NOT_MILLABLE)]) {
      const doc = shieldWith([id]);
      expect([tightIn(doc, LAB_CNC_RULES).length, tightIn(doc, FAB_STANDARD_RULES).length], id).toEqual([1, 0]);
    }
  });

  it('comes once for each part, names it and says what to do', () => {
    const doc = shieldWith([TSSOP.id, 'LED_D5mm', OLD_CAPACITOR.id, 'C_Elec_D5_RM2.0']);
    const issues = tightIn(doc, LAB_CNC_RULES);
    expect(issues.map((i) => i.title)).toEqual(['X1: pads too close together', 'X3: pads too close together']);
    expect(new Set(issues.map((i) => i.severity))).toEqual(new Set(['error']));
    expect(issues[0].explanation).toBe(
      'Between the pads 1 and 2 of Own_TSSOP_P0.65 only 0.25 mm are free of copper. This board needs 0.45 mm. The mill cannot cut such a narrow gap, so the pads stay joined. ' +
        'Take the part in a package with more room between its pins. Or have the board made by a PCB manufacturer, with the rules “Fab 2-Layer (0.20 mm)”.'
    );
    expect(issues[1].explanation).toContain('Between the pads + and - of Electrolytic Capacitor Ø5 mm only 0.30 mm');
    expect(tightIn(doc, { ...LAB_CNC_RULES, profileId: 'custom' })).toEqual([]);
    // Nothing else reports the same pads a second time
    const second = runShieldDrc(withRules(shieldWith([TSSOP.id]), LAB_CNC_RULES), board).filter((i) => i.code === 'DRC_CLEARANCE' || i.code === 'DRC_DRILL_TO_DRILL');
    expect(second).toEqual([]);
  });

  it('points at the tight place, also when the part is turned or on the bottom side', () => {
    for (const patch of [{}, { rotationDeg: 90 }, { side: 'bottom', rotationDeg: 180 }] as const) {
      const doc = shieldWith([TSSOP.id], patch);
      const part = doc.parts.at(-1)!;
      const [issue] = tightIn(doc, LAB_CNC_RULES);
      expect({ xUm: issue.xUm, yUm: issue.yUm }).toEqual(transformLocalToWorldUm(-650, 0, part));
      expect(issue.partId).toBe(part.id);
    }
  });

  it('does not send anybody to a manufacturer who cannot make it either', () => {
    const wrong = own('Own_too_narrow_for_all', row(2, 500, { widthUm: 400, heightUm: 1500 }));
    const [issue] = tightIn(shieldWith([wrong.id]), LAB_CNC_RULES);
    expect(issue.explanation).toContain('only 0.10 mm');
    expect(issue.explanation).not.toContain('PCB manufacturer');
  });

  it('names holes as well, still in one finding', () => {
    const holes = own('Own_narrow_holes', row(2, 1700, { ...THT, widthUm: 1500, heightUm: 1500, drillUm: 1300 }));
    const issues = tightIn(shieldWith([holes.id]), LAB_CNC_RULES);
    expect(issues).toHaveLength(1);
    expect(issues[0].explanation).toMatch(/only 0\.20 mm are free of copper.*Between the holes of 1 and 2 .* only 0\.40 mm of the board remain\. It needs 0\.50 mm\./);
  });

  it('leads from the measured pins of a battery holder to the card where they are entered', () => {
    const holderWith = (pinPoints: string): ShieldDocument => {
      const params: CircuitPartInstance['params'] = { cellType: 'AA', cells: 1, holderMount: 'soldered', holderPinPoints: pinPoints, holderPinDrillMm: 2 };
      const circuit = addDiscretePart(createEmptyCircuit(board.id), 'battery', { params, pinNets: { '+': 'NET_VIN', '-': 'NET_GND' } }).doc;
      return syncHardwareAndCircuitToShield({ board, catalog: CATALOG, activeModules: [], circuit }).doc;
    };
    // 3.7 mm apart with pads of 3.4 mm
    const [issue, ...more] = tightIn(holderWith('10,8;13.7,8'), LAB_CNC_RULES);
    expect(more).toEqual([]);
    expect(issue.fix).toMatchObject({ kind: 'measure-holder', partId: issue.partId });
    expect(issue.explanation).toContain('Check the positions and the holes of the pins.');
    expect(tightIn(holderWith('10,8;13.7,8'), FAB_STANDARD_RULES)).toEqual([]);
    expect(tightIn(holderWith('10,8;14,8'), LAB_CNC_RULES)).toEqual([]);
  });

  it('is written in every language, with the numbers of that language', async () => {
    const doc = shieldWith([TSSOP.id]);
    await setLocaleAsync('de');
    const [de] = tightIn(doc, LAB_CNC_RULES);
    expect(de.title).toBe('X1: Lötaugen zu eng beieinander');
    expect(de.explanation).toContain('nur 0,25 mm frei von Kupfer. Diese Platine braucht 0,45 mm.');
    await setLocaleAsync('sq');
    const [sq] = tightIn(doc, LAB_CNC_RULES);
    expect(`${sq.title} ${sq.explanation}`).not.toMatch(/shield\.|\{|too close/);
  });
});
