// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Deterministic Tests for #118: Shield Pad & Drill per Header Family, Module Pads Checked by the DRC, KiCad Export
import { describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { CATALOG } from '../catalog';
import { syncHardwareAndCircuitToShield } from '../core/circuit';
import {
  DESIGN_RULE_PRESETS,
  FAB_STANDARD_RULES,
  HEADER_SERIES_2_00,
  HEADER_SERIES_2_54,
  LAB_CNC_RULES,
  distPadToPadCopperUm,
  ensurePhysicalModuleFootprint,
  generateShieldKicadPcb,
  getFootprintDef,
  isModuleBreakoutFootprintId,
  mmToUm,
  moduleHeaderSeries,
  registerDynamicFootprint,
  runShieldDrc,
  type ResolvedPad
} from '../core/shield';
import type { FootprintDef, PlacedShieldPart, ShieldDesignRules, ShieldDocument } from '../types';

const EPS = 1e-9;

/** Footprint pads as the DRC resolves them for a part at the origin. Two pads share a net only when both are GND. */
function resolvedPads(fp: FootprintDef): ResolvedPad[] {
  return fp.pads.map((p) => ({
    key: `M1:${p.id}`,
    partId: 'M1',
    refDes: 'M1',
    partRole: 'module-bridge',
    padId: p.id,
    padName: p.name || p.id,
    netId: p.electricalRole === 'gnd' ? 'GND' : p.id,
    xUm: p.xUm,
    yUm: p.yUm,
    widthUm: p.widthUm,
    heightUm: p.heightUm,
    drillUm: p.drillUm ?? 0,
    kind: p.kind,
    shape: p.shape,
    layers: ['F.Cu', 'B.Cu'],
    solderLayers: ['F.Cu', 'B.Cu'],
    rotationDeg: 0,
    electricalRole: p.electricalRole
  }));
}

/** Tightest copper gap between two pads of different nets (same geometry as the DRC); null below two nets. */
function tightestCopperGapUm(fp: FootprintDef): { gapUm: number; pair: string } | null {
  const pads = resolvedPads(fp);
  let best: { gapUm: number; pair: string } | null = null;
  for (let i = 0; i < pads.length; i++) {
    for (let j = i + 1; j < pads.length; j++) {
      if (pads[i].netId === pads[j].netId) continue;
      const gapUm = distPadToPadCopperUm(pads[i], pads[j]);
      if (!best || gapUm < best.gapUm) best = { gapUm, pair: `${pads[i].padId}–${pads[j].padId}` };
    }
  }
  return best;
}

/** HLK-LD2450 synced onto a K-Comp V2 Shield in socket mode (default), with its placed part and footprint. */
function syncedLd2450(): { doc: ShieldDocument; part: PlacedShieldPart; fp: FootprintDef } {
  const doc = syncHardwareAndCircuitToShield({
    board: BOARDS['kcomp-v2'],
    catalog: CATALOG,
    activeModules: [
      { instanceId: 'inst_ld2450', compId: 'ld2450', i2cHeader: 'H1' as const, pinMap: { '5V': '5V', GND: 'GND', TX: 'D6', RX: 'D7' }, customPos: null, rotation: 0 }
    ],
    circuit: null
  }).doc;
  const part = doc.parts.find((p) => p.sourceModuleCompId === 'ld2450')!;
  return { doc, part, fp: getFootprintDef(part.footprintId)! };
}

function withRules(doc: ShieldDocument, rules: Readonly<ShieldDesignRules>): ShieldDocument {
  return { ...doc, rules: { ...rules } };
}

/** The LD2450 part swapped onto a copy of its footprint with other pad copper / drill under `footprintId`. */
function withPadVariant(doc: ShieldDocument, part: PlacedShieldPart, fp: FootprintDef, footprintId: string, padUm: number, drillUm: number): ShieldDocument {
  registerDynamicFootprint({ ...fp, id: footprintId, pads: fp.pads.map((p) => ({ ...p, widthUm: padUm, heightUm: padUm, drillUm })) });
  return { ...doc, parts: doc.parts.map((p) => (p.id === part.id ? { ...p, footprintId } : p)) };
}

describe('#118 Shield pads per header family', () => {
  it('derives pad copper and drill from the header family and keeps both presets apart from the documented ring exception', () => {
    expect(HEADER_SERIES_2_54.pad).toEqual({ size: 1.75, drill: 1.0 }); // unchanged since before #118
    expect(HEADER_SERIES_2_00.pad).toEqual({ size: 1.5, drill: 0.9 }); // Würth 62000821821 hole Ø0.90 mm
    for (const s of [HEADER_SERIES_2_54, HEADER_SERIES_2_00]) {
      const label = `${s.pitchMm} mm family`;
      for (const rules of Object.values(DESIGN_RULE_PRESETS)) {
        expect(s.pitchMm - s.pad.size + EPS, `${label}: copper gap for ${rules.profileId}`).toBeGreaterThanOrEqual(rules.minClearanceUm / 1000);
      }
      expect((s.pad.size - s.pad.drill) / 2 + EPS, `${label}: fab annular ring`).toBeGreaterThanOrEqual(FAB_STANDARD_RULES.minAnnularRingUm / 1000);
      // The square pin and the socket tail fit through the hole across their diagonal
      expect(s.pad.drill, `${label}: pin fits the hole`).toBeGreaterThan(Math.max(s.male.pin, s.socket.tail) * Math.SQRT2);
    }
    // Documented exception: with the Lab-CNC clearance the Lab-CNC ring (a via rule) needs a hole the pin cannot pass
    const maxPadMm = HEADER_SERIES_2_00.pitchMm - LAB_CNC_RULES.minClearanceUm / 1000;
    const maxDrillMm = maxPadMm - (2 * LAB_CNC_RULES.minAnnularRingUm) / 1000;
    expect(maxDrillMm).toBeCloseTo(0.65, 6);
    expect(maxDrillMm).toBeLessThan(HEADER_SERIES_2_00.male.pin * Math.SQRT2);
  });

  it('never puts two pads of one module footprint with different nets below the profile clearance (all modules, both modes, both presets)', () => {
    const failures: string[] = [];
    const checked: string[] = [];
    for (const def of CATALOG.components) {
      const pm = def.shieldBridge?.physicalMm;
      if (!pm?.pins?.length) continue;
      const pad = moduleHeaderSeries(pm).pad;
      for (const isDirectSolder of [false, true]) {
        const fp = ensurePhysicalModuleFootprint(def, pm, isDirectSolder);
        checked.push(fp.id);
        expect(isModuleBreakoutFootprintId(fp.id), fp.id).toBe(true);
        for (const p of fp.pads) {
          expect([p.widthUm, p.heightUm], `${fp.id}.${p.id} copper`).toEqual([mmToUm(pad.size), mmToUm(pad.size)]);
          const ringUm = (Math.min(p.widthUm, p.heightUm) - (p.drillUm ?? 0)) / 2;
          if (ringUm < FAB_STANDARD_RULES.minAnnularRingUm) failures.push(`${fp.id}.${p.id}: ring ${ringUm} µm`);
        }
        const tight = tightestCopperGapUm(fp);
        for (const rules of Object.values(DESIGN_RULE_PRESETS)) {
          if (tight && tight.gapUm < rules.minClearanceUm - 2) failures.push(`${fp.id} ${tight.pair}: ${tight.gapUm} µm < ${rules.minClearanceUm} µm (${rules.profileId})`);
        }
        const pads = fp.pads;
        for (let i = 0; i < pads.length; i++) {
          for (let j = i + 1; j < pads.length; j++) {
            const gapUm = Math.hypot(pads[i].xUm - pads[j].xUm, pads[i].yUm - pads[j].yUm) - ((pads[i].drillUm ?? 0) + (pads[j].drillUm ?? 0)) / 2;
            if (gapUm < LAB_CNC_RULES.minDrillToDrillUm - 2) failures.push(`${fp.id} ${pads[i].id}–${pads[j].id}: drill gap ${gapUm} µm`);
          }
        }
      }
    }
    expect(failures).toEqual([]);
    expect(checked).toContain('ModSock_ld2450_8p');
    expect(checked).toContain('ModSolder_ld2450_8p');
    expect(checked.length).toBeGreaterThanOrEqual(2 * 34);
    // The LD2450 gap itself: 2.0 mm pitch − 1.50 mm copper
    const ld = CATALOG.components.find((c) => c.id === 'ld2450')!;
    expect(tightestCopperGapUm(ensurePhysicalModuleFootprint(ld, ld.shieldBridge!.physicalMm!, false))!.gapUm).toBeCloseTo(500, 6);
  });

  it('measures 0.25 mm with the old 1.75 mm pads at 2.0 mm pitch (the check bites)', () => {
    const { fp } = syncedLd2450();
    const old: FootprintDef = { ...fp, id: 'KCompTest_ld2450-old-pads_8p', pads: fp.pads.map((p) => ({ ...p, widthUm: 1750, heightUm: 1750 })) };
    expect(tightestCopperGapUm(old)!.gapUm).toBeCloseTo(250, 6);
  });
});

describe('#118 DRC on breakout module pads', () => {
  it('keeps the synced LD2450 clean under both presets and flags it under a custom 0.60 mm clearance', () => {
    const { doc, fp } = syncedLd2450();
    expect(fp.id).toBe('ModSock_ld2450_8p');
    expect(fp.pads.every((p) => p.widthUm === 1500 && p.heightUm === 1500 && p.drillUm === 900)).toBe(true);
    const board = BOARDS['kcomp-v2'];
    for (const rules of Object.values(DESIGN_RULE_PRESETS)) {
      expect(runShieldDrc(withRules(doc, rules), board), rules.profileId).toEqual([]);
    }
    const custom: ShieldDesignRules = { ...LAB_CNC_RULES, profileId: 'custom', minClearanceUm: 600 };
    const clr = runShieldDrc(withRules(doc, custom), board);
    expect(clr.map((i) => i.code)).toEqual(['DRC_PART_PADS']);
    expect(clr[0].explanation).toMatch(/only 0\.50 mm are free of copper\. This board needs 0\.60 mm\. Set the mounting of the module to “Cable”\.$/);
  });

  it('checks copper and drill spacing inside ModSock_ / ModSolder_ footprints, with one finding for the module (#120)', () => {
    const { doc, part, fp } = syncedLd2450();
    const board = BOARDS['kcomp-v2'];
    const found = (d: ShieldDocument, rules: Readonly<ShieldDesignRules> = LAB_CNC_RULES) =>
      runShieldDrc(withRules(d, rules), board).filter((i) => i.category === 'drc' && i.severity === 'error');
    // Old 1.75 mm copper at 2.0 mm pitch: 0.25 mm between neighbours (silent before #118)
    for (const id of ['ModSock_ld2450-old-pads_8p', 'ModSolder_ld2450-old-pads_8p']) {
      const clr = found(withPadVariant(doc, part, fp, id, 1750, 1000));
      expect(clr.map((i) => [i.code, i.partId]), id).toEqual([['DRC_PART_PADS', part.id]]);
      expect(clr[0].explanation).toContain('only 0.25 mm are free of copper. This board needs 0.45 mm.');
    }
    // The advice is only a mode that the module has (#175)
    const noCable: FootprintDef = { ...fp, mountModes: ['socket-on-shield'] };
    const [fixed] = found(withPadVariant(doc, part, noCable, 'ModSock_ld2450-no-cable_8p', 1750, 1000));
    expect(fixed.explanation).not.toContain('“Cable”');
    expect(fixed.explanation).toContain('PCB manufacturer');
    // Ø1.60 mm holes at 2.0 mm pitch: 0.40 mm of material between the holes (< 0.50 mm)
    const drill = found(withPadVariant(doc, part, fp, 'ModSock_ld2450-big-drill_8p', 1500, 1600));
    expect(drill).toHaveLength(1);
    expect(drill[0].explanation).toContain('only 0.40 mm of the board remain. It needs 0.50 mm.');
    // Modules are checked for the manufacturer as well, because their pads come from catalog data
    const narrow = withPadVariant(doc, part, fp, 'ModSock_ld2450-wide-pads_8p', 1850, 1000);
    expect(found(narrow, FAB_STANDARD_RULES)[0].explanation).toContain('only 0.15 mm are free of copper. This board needs 0.20 mm.');
    // Everything else only where the mill makes the board (shield-footprint-spacing.test.ts)
    const other = withPadVariant(doc, part, fp, 'KCompTest_ld2450-wide-pads_8p', 1850, 1000);
    expect([found(other).length, found(other, FAB_STANDARD_RULES).length]).toEqual([1, 0]);
  });

  it('exports the LD2450 pads to KiCad at 1.50 mm copper / Ø0.90 mm drill with 0.50 mm between neighbours', () => {
    const { doc, part } = syncedLd2450();
    const pcb = generateShieldKicadPcb(withRules(doc, LAB_CNC_RULES), BOARDS['kcomp-v2']);
    const start = pcb.indexOf(`(footprint "KComp:${part.footprintId}"`);
    expect(start).toBeGreaterThan(0);
    const block = pcb.slice(start, pcb.indexOf('\n  )', start));
    const re = /\(pad "([^"]+)" thru_hole (rect|circle) \(at (-?[\d.]+) (-?[\d.]+)\) \(size ([\d.]+) ([\d.]+)\) \(drill ([\d.]+)\)/g;
    const pads = [...block.matchAll(re)].map((m) => ({ id: m[1], shape: m[2], x: Number(m[3]), y: Number(m[4]), w: m[5], h: m[6], drill: m[7] }));
    expect(pads.map((p) => p.id).sort()).toEqual(['3V3', '5V', 'DM', 'DP', 'GND', 'PA9', 'RX', 'TX']);
    expect(pads.find((p) => p.id === '5V')!.shape).toBe('rect');
    for (const p of pads) expect([p.w, p.h, p.drill], p.id).toEqual(['1.5000', '1.5000', '0.9000']);
    let minCenterMm = Infinity;
    for (let i = 0; i < pads.length; i++) {
      for (let j = i + 1; j < pads.length; j++) minCenterMm = Math.min(minCenterMm, Math.hypot(pads[i].x - pads[j].x, pads[i].y - pads[j].y));
    }
    expect(minCenterMm).toBeCloseTo(2.0, 6);
    expect(minCenterMm - 1.5 + EPS).toBeGreaterThanOrEqual(LAB_CNC_RULES.minClearanceUm / 1000);
    // Everything else keeps its pads: the 2.54 mm base-board headers stay 1.75 mm / Ø1.0 mm
    expect(pcb.slice(0, start) + pcb.slice(start + block.length)).toContain('(size 1.7500 1.7500) (drill 1.0000)');
  });
});
