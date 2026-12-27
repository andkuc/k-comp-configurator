// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #201: A pour keeps its clearance everywhere, also at corners and at the ends of traces, and the mill does not cut into
// the copper there. The shapes to compare with are built here, much finer than in the app.
import { describe, expect, it } from 'vitest';
import { EndType, FillRule, JoinType, difference, inflatePaths, union, type Path64, type Paths64 } from 'clipper2-ts';
import { BOARDS } from '../boards';
import {
  computeShieldCopperPours,
  createDefaultGndZone,
  createFabFrame,
  createRuleVia,
  createShieldFromBoard,
  generateShieldCncIsolationSvg,
  getDesignRulesPreset,
  resolveAllPads,
  type ResolvedPad
} from '../core/shield';
import type { FabProfileId, IntUm, ShieldDocument, ShieldGraphicItem } from '../types';
import { closerThanMm2, copperOf, pathOf } from './helpers/copper-area';

const KCOMP = BOARDS['kcomp-v2'];
const ESP32 = BOARDS['esp32-s3-devkit'];
const PROFILES: FabProfileId[] = ['fab-standard-2layer', 'lab-cnc-mill'];

const disc = (x: IntUm, y: IntUm, radius: number): Paths64 =>
  [Array.from({ length: 360 }, (_, i) => ({ x: Math.round(x + radius * Math.cos((i * Math.PI) / 180)), y: Math.round(y + radius * Math.sin((i * Math.PI) / 180)) }))];
const stroke = (l: { x1Um: IntUm; y1Um: IntUm; x2Um: IntUm; y2Um: IntUm; widthUm: IntUm }): Paths64 =>
  inflatePaths([[{ x: l.x1Um, y: l.y1Um }, { x: l.x2Um, y: l.y2Um }]], l.widthUm / 2, JoinType.Round, EndType.Round, 2, 0.5);

function padShape(p: ResolvedPad): Paths64 {
  if (p.shape === 'circle' || p.shape === 'oval') return disc(p.xUm, p.yUm, Math.max(p.widthUm, p.heightUm) / 2);
  const [c, s] = [Math.cos((p.rotationDeg * Math.PI) / 180), Math.sin((p.rotationDeg * Math.PI) / 180)];
  return [[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [(a * p.widthUm) / 2, (b * p.heightUm) / 2]).map(([x, y]) => ({ x: Math.round(p.xUm + x * c - y * s), y: Math.round(p.yUm + x * s + y * c) }))];
}

/** Traces in several directions, a via, a stroke and a filled shape of copper, with room around them. */
function crowded(profile: FabProfileId): { doc: ShieldDocument; shapes: Record<string, Paths64> } {
  const base = createShieldFromBoard(KCOMP);
  const start: ShieldDocument = { ...base, rules: getDesignRulesPreset(profile) };
  const widthUm = start.rules.defaultTraceWidthUm;
  const trace = (id: string, x1Um: IntUm, y1Um: IntUm, x2Um: IntUm, y2Um: IntUm) => ({ id, netId: 'NET_D9', layer: 'B.Cu' as const, x1Um, y1Um, x2Um, y2Um, widthUm });
  const traces = [trace('flat', 17_000, 20_000, 23_000, 20_000), trace('steep', 26_000, 18_000, 29_000, 27_000), trace('diagonal', 34_000, 18_000, 40_000, 24_000)];
  const via = createRuleVia(start, 'NET_D9', 19_000, 30_000);
  const corners = [{ xUm: 30_000, yUm: 34_000 }, { xUm: 38_000, yUm: 33_000 }, { xUm: 33_000, yUm: 40_000 }];
  const filled = { id: 'g1', layer: 'B.Cu', kind: 'polygon', xUm: 33_000, yUm: 36_000, strokeWidthUm: 200, filled: true, closed: true, points: corners } as unknown as ShieldGraphicItem;
  const doc = { ...start, traces, vias: [via], graphics: [filled], zones: [createDefaultGndZone(start, 'B.Cu')] };
  return {
    doc,
    shapes: {
      ...Object.fromEntries(traces.map((t) => [`trace ${t.id}`, stroke(t)])),
      via: disc(via.xUm, via.yUm, via.diameterUm / 2),
      'filled shape': [pathOf(corners)]
    }
  };
}

describe('#201 the clearance of a pour', () => {
  it.each(PROFILES)('is kept around traces, vias and drawn copper, and hardly more than that (%s)', (profile) => {
    const { doc, shapes } = crowded(profile);
    const pour = copperOf(computeShieldCopperPours(doc, KCOMP).islands);
    const [{ clearanceUm }] = doc.zones;
    for (const [name, shape] of Object.entries(shapes)) {
      expect(closerThanMm2(shape, pour, clearanceUm - 1), name).toBe(0);
      // The filled shape has a line of 0.2 mm around it
      expect(closerThanMm2(shape, pour, clearanceUm + (name === 'filled shape' ? 115 : 15)), name).toBeGreaterThan(0);
    }
  });

  it.each(PROFILES)('is kept around every pad and every hole of both boards (%s)', (profile) => {
    for (const board of [KCOMP, ESP32]) {
      const start = createShieldFromBoard(board);
      const doc: ShieldDocument = { ...start, rules: getDesignRulesPreset(profile) };
      for (const layer of ['B.Cu', 'F.Cu'] as const) {
        const zone = createDefaultGndZone(doc, layer);
        const pour = copperOf(computeShieldCopperPours({ ...doc, zones: [zone] }, board).islands);
        const foreign = resolveAllPads(doc).filter((p) => p.layers.includes(layer) && (p.kind === 'npth' || p.netId !== 'NET_GND'));
        expect(new Set(foreign.map((p) => p.shape)).size).toBeGreaterThan(1);
        for (const p of foreign) {
          const gap = p.kind === 'npth' ? doc.rules.minEdgeClearanceUm : zone.clearanceUm;
          expect(closerThanMm2(padShape(p), pour, gap - 1), `${board.id} ${layer} ${p.key}`).toBe(0);
        }
      }
    }
  });

  it('the gap of a thermal relief is only crossed by its spokes', () => {
    const doc = createShieldFromBoard(KCOMP);
    const zone = createDefaultGndZone(doc, 'B.Cu');
    const pour = copperOf(computeShieldCopperPours({ ...doc, zones: [zone] }, KCOMP).islands);
    for (const p of resolveAllPads(doc).filter((x) => x.netId === 'NET_GND' && x.layers.includes('B.Cu'))) {
      const half = zone.thermalSpokeWidthUm / 2 + 1;
      const reach = Math.max(p.widthUm, p.heightUm);
      const bar = (hw: number, hh: number): Path64 => [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => ({ x: p.xUm + x, y: p.yUm + y }));
      const near = closerThanMm2(padShape(p), pour, zone.thermalGapUm - 1);
      const spokes = union([bar(half, reach), bar(reach, half)], FillRule.NonZero);
      expect(near, p.key).toBeGreaterThan(0);
      expect(closerThanMm2(padShape(p), difference(pour, spokes, FillRule.NonZero), zone.thermalGapUm - 1), p.key).toBe(0);
    }
  });
});

describe('#201 the path of the mill', () => {
  it('the tool never cuts into a pad, a trace, a via or the pour', () => {
    const { doc, shapes } = crowded('lab-cnc-mill');
    const toolDiameterUm = 380;
    const { bounds } = createFabFrame(doc);
    const file = generateShieldCncIsolationSvg(doc, KCOMP, 'B.Cu', { mirrorX: false, toolDiameterUm });
    // Coordinates in mm with a margin of 5 mm; each path is a closed line without width
    const paths = [...file.split('id="layer-isolation-toolpaths"')[1].split('</g>')[0].matchAll(/ d="([^"]+)"/g)].map((d) =>
      [...d[1].matchAll(/[ML]([\d.-]+) ([\d.-]+)/g)].map((m) => ({ x: Math.round((Number(m[1]) - 5) * 1000) + bounds.minX, y: Math.round((Number(m[2]) - 5) * 1000) + bounds.minY }))
    );
    expect(paths.length).toBeGreaterThan(30);
    const lines = inflatePaths(paths, 0.5, JoinType.Miter, EndType.Joined);
    const pads = resolveAllPads(doc).filter((p) => p.kind !== 'npth' && p.netId !== 'NET_GND' && p.layers.includes('B.Cu'));
    const copper = { ...shapes, ...Object.fromEntries(pads.map((p) => [p.key, padShape(p)])), pour: copperOf(computeShieldCopperPours(doc, KCOMP).islands) };
    for (const [name, shape] of Object.entries(copper)) {
      expect(closerThanMm2(shape, lines, toolDiameterUm / 2 - 3), name).toBe(0);
    }
  });
});
