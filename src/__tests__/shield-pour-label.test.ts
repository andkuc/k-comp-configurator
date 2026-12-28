// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #205: Every copper area shows the name of its net, inside its copper and clear of pads, traces and vias.
import { afterEach, describe, expect, it } from 'vitest';
import { FillRule, difference } from 'clipper2-ts';
import { BOARDS } from '../boards';
import { CATALOG } from '../catalog';
import { syncHardwareAndCircuitToShield } from '../core/circuit';
import {
  cmdUpsertCopperZone,
  computeShieldCopperPours,
  createDefaultGndZone,
  createShieldFromBoard,
  distPointToPadCopperUm,
  generateShieldKicadPcb,
  placePourLabels,
  pointToSegmentDistUm,
  resolveAllPads,
  type PourLabel
} from '../core/shield';
import { state } from '../core/state';
import type { ActiveComponentInstance, IntUm, PointUm, ShieldCopperZone, ShieldDocument, ShieldTraceSegment } from '../types';
import { renderShieldCanvas2D } from '../workspaces/views/shield/canvas-renderer';
import { ShieldSessionStore } from '../workspaces/views/shield/session-store';
import { copperOf, mm2, pathOf } from './helpers/copper-area';

const KCOMP = BOARDS['kcomp-v2'];
const rect = (x0: IntUm, y0: IntUm, x1: IntUm, y1: IntUm): PointUm[] =>
  [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([xUm, yUm]) => ({ xUm, yUm }));
const AHT10: ActiveComponentInstance = {
  instanceId: 'a1', compId: 'aht10', i2cHeader: null, attachments: {}, customPos: null, rotation: 0,
  pinMap: { VIN: 'PWR_5V', GND: 'PWR_GND1', SCL: 'A5', SDA: 'A4' }
};
const DOC: ShieldDocument = syncHardwareAndCircuitToShield({
  board: KCOMP, catalog: CATALOG, activeModules: [AHT10], circuit: null, existingShield: createShieldFromBoard(KCOMP)
}).doc;
const FREE = rect(20_000, 25_000, 32_000, 37_000);
const area = (id: string, polygon: PointUm[], more: Partial<ShieldCopperZone> = {}): ShieldCopperZone =>
  ({ ...createDefaultGndZone(DOC, 'F.Cu'), id, netId: 'NET_5V', removeDeadCopper: false, polygon, ...more });
const withZones = (zones: ShieldCopperZone[], more: Partial<ShieldDocument> = {}): ShieldDocument => ({ ...DOC, zones, ...more });
const boxOf = (l: PourLabel): PointUm[] => rect(l.xUm - l.widthUm / 2, l.yUm - l.heightUm / 2, l.xUm + l.widthUm / 2, l.yUm + l.heightUm / 2);
const isApart = (a: PourLabel, b: PourLabel): boolean =>
  Math.abs(a.xUm - b.xUm) >= (a.widthUm + b.widthUm) / 2 - 1 || Math.abs(a.yUm - b.yUm) >= (a.heightUm + b.heightUm) / 2 - 1;

describe('#205 the place of a label', () => {
  const traces: ShieldTraceSegment[] = [
    { id: 't1', netId: 'NET_5V', layer: 'F.Cu', x1Um: 20_000, y1Um: 31_000, x2Um: 32_000, y2Um: 31_000, widthUm: 800 },
    { id: 't2', netId: 'NET_D9', layer: 'B.Cu', x1Um: 10_000, y1Um: 45_000, x2Um: 50_000, y2Um: 45_000, widthUm: 400 }
  ];
  const vias = [{ id: 'v1', netId: 'NET_5V', xUm: 26_000, yUm: 28_000, drillUm: 400, diameterUm: 800 }];
  const doc = withZones([createDefaultGndZone(DOC, 'F.Cu'), createDefaultGndZone(DOC, 'B.Cu'), area('z5', FREE)], { traces, vias });
  const pours = computeShieldCopperPours(doc, KCOMP);
  const { islands } = pours;
  const labels = placePourLabels(doc, KCOMP, pours);

  it('one for every piece of copper, with the name that the nets have everywhere', () => {
    expect(labels.map((l) => `${l.text} ${l.layer}`).sort()).toEqual(['+5V F.Cu', 'GND B.Cu', 'GND F.Cu']);
  });

  it('all of it lies on copper of its net', () => {
    for (const label of labels) {
      const net = label.text === 'GND' ? 'NET_GND' : 'NET_5V';
      const copper = copperOf(islands.filter((i) => i.layer === label.layer && i.netId === net));
      expect(mm2(difference([pathOf(boxOf(label))], copper, FillRule.NonZero))).toBeLessThan(0.01);
    }
  });

  it('clear of pads, traces, vias and the other labels, also those of the layer below', () => {
    for (const label of labels) {
      for (let i = 0; i <= 20; i++) {
        for (const dy of [-0.5, 0, 0.5]) {
          const [x, y] = [label.xUm + (i / 20 - 0.5) * label.widthUm, label.yUm + dy * label.heightUm];
          expect(Math.min(...resolveAllPads(doc).map((p) => distPointToPadCopperUm(x, y, p)))).toBeGreaterThan(0);
          for (const tr of traces) expect(pointToSegmentDistUm(x, y, tr.x1Um, tr.y1Um, tr.x2Um, tr.y2Um)).toBeGreaterThanOrEqual(tr.widthUm / 2);
          for (const v of vias) expect(Math.hypot(x - v.xUm, y - v.yUm)).toBeGreaterThanOrEqual(v.diameterUm / 2);
        }
      }
      expect(labels.every((other) => other === label || isApart(label, other))).toBe(true);
    }
  });

  it('beside parts where there is room, and below one where there is none', () => {
    const module = DOC.parts.find((p) => p.role === 'module-bridge')!;
    const below = area('m', rect(module.xUm - 4_000, module.yUm + 2_000, module.xUm + 4_000, module.yUm + 9_000));
    const only = withZones([below]);
    expect(placePourLabels(only, KCOMP, computeShieldCopperPours(only, KCOMP))).toHaveLength(1);
  });

  it('none on a strip where no letter fits', () => {
    const strip = withZones([area('s', rect(20_000, 30_000, 32_000, 30_500))]);
    const thin = computeShieldCopperPours(strip, KCOMP);
    expect(thin.islands).toHaveLength(1);
    expect(placePourLabels(strip, KCOMP, thin)).toEqual([]);
  });

  it('not inside the outline of an area without copper: there it would look like the name of that one', () => {
    const bare = withZones([createDefaultGndZone(DOC, 'F.Cu')], { parts: createShieldFromBoard(KCOMP).parts });
    const [first] = placePourLabels(bare, KCOMP, computeShieldCopperPours(bare, KCOMP));
    const empty = area('dead', rect(first.xUm - 6_000, first.yUm - 6_000, first.xUm + 6_000, first.yUm + 6_000), { removeDeadCopper: true });
    const doc2 = { ...bare, zones: [...bare.zones, empty] };
    const report = computeShieldCopperPours(doc2, KCOMP);
    expect(report.emptyZoneIds).toEqual(['dead']);
    const [moved] = placePourLabels(doc2, KCOMP, report);
    expect(isApart(moved, { ...first, widthUm: 12_000, heightUm: 12_000 })).toBe(true);
  });
});

describe('#205 on the canvas', () => {
  let store: ShieldSessionStore;
  /** Texts with the font size, and the strokes, each with its colour and dashes. */
  function draw(): { texts: string[]; dashed: number; colors: Set<string> } {
    const out = { texts: [] as string[], dashed: 0, colors: new Set<string>() };
    const set: Record<string, unknown> = {};
    let dash: number[] = [];
    const ctx = new Proxy(set, {
      get(_t, prop) {
        if (prop === 'measureText') return () => ({ width: 20 });
        if (prop === 'setLineDash') return (d: number[]) => { dash = d; };
        if (prop === 'fillText') return (s: string) => { out.texts.push(`${s} ${/([\d.]+)px/.exec(String(set.font))?.[1]}`); };
        if (prop === 'stroke') return () => { if (dash.join() === '6,4' && set.lineWidth === 1.6) out.dashed++; out.colors.add(`${String(set.strokeStyle)} ${String(set.lineWidth)}`); };
        return prop in set ? set[prop as string] : () => undefined;
      }
    });
    renderShieldCanvas2D({ clientWidth: 900, clientHeight: 700, width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement, store, { lightTheme: false });
    return out;
  }
  const names = (): string[] => draw().texts.filter((s) => /^(GND|\+5V) /.test(s)).map((s) => s.split(' ')[0]).sort();

  function open(...zones: ShieldCopperZone[]): void {
    state.shield = null;
    store = new ShieldSessionStore();
    store.hydrateForBoard(KCOMP);
    store.fitToCanvas(900, 700);
    for (const z of zones) store.execute(cmdUpsertCopperZone(null, z));
  }
  afterEach(() => {
    store.dispose();
    state.shield = null;
  });

  it('shows the net of every area, but not in the preview, nor without the pours or their layer', () => {
    open(createDefaultGndZone(DOC, 'F.Cu'), createDefaultGndZone(DOC, 'B.Cu'), area('z5', FREE));
    const bare = (): number => { store.showCopperPours = false; const n = names().length; store.showCopperPours = true; return n; };
    const others = bare();
    expect(names().length - others).toBe(3);
    store.setLayerVisible('B.Cu', false);
    expect(names().length - others).toBe(2);
    store.setLayerVisible('B.Cu', true);
    store.canvasStyle = 'preview';
    const inPreview = names().length;
    store.execute(cmdUpsertCopperZone(area('z5', FREE), null));
    expect(names()).toHaveLength(inPreview);
  });

  it('gets no larger than the other texts, and is left out where the area is too small on the screen', () => {
    open(area('z5', FREE));
    const size = (): number | undefined => draw().texts.filter((s) => s.startsWith('+5V ')).map((s) => Number(s.split(' ')[1])).sort((a, b) => b - a)[0];
    const at = (pxPerMm: number): number | undefined => { store.viewport.pxPerMm = pxPerMm; return size(); };
    expect(at(40)).toBe(12);
    expect(at(1)).toBeUndefined();
  });

  it('is in no export', () => {
    const doc = withZones([area('z5', FREE)]);
    expect(generateShieldKicadPcb(doc, KCOMP)).not.toMatch(/gr_text "\+5V"/);
  });

  it('outlines the selected area, and with dashes those without copper (#204)', () => {
    open(createDefaultGndZone(DOC, 'F.Cu'), area('dead', FREE, { removeDeadCopper: true }), area('off', rect(8_000, 40_000, 20_000, 50_000), { poured: false }), area('ok', rect(22_000, 40_000, 30_000, 50_000)));
    const plain = draw();
    expect(plain.dashed).toBe(2);
    expect(plain.colors.has('#38bdf8 2')).toBe(false);
    for (const id of ['ok', 'dead', 'zone_gnd_top']) {
      store.selectedZoneId = id;
      expect(draw().colors.has('#38bdf8 2')).toBe(true);
    }
    store.canvasStyle = 'preview';
    const preview = draw();
    expect([preview.dashed, preview.colors.has('#38bdf8 2')]).toEqual([0, false]);
  });
});
