// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #178: "Fit" & the Place of the QR Code Follow the Real Board Edge (Own Outline, Cutouts, Notches of a Preset)
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import {
  convertOutlineToCustomEdgeCuts,
  createMaterialRectTest,
  createShieldFromBoard,
  findQrPlaceUm,
  getAutoSilkscreenLabelBoundsUm,
  getAutoSilkscreenLabels,
  getGraphicBoundsUm,
  getOutlineBoundsUm,
  getPartCourtyardBoundsUm,
  padBoundsUm,
  plansOverlap,
  resolveAllPads,
  resolveEffectiveOutline
} from '../core/shield';
import { state } from '../core/state';
import type { BoardProfile, PointUm, ShieldDocument, ShieldGraphicItem } from '../types';
import { ShieldSessionStore } from '../workspaces/views/shield/session-store';
import { computeFitViewport, worldToScreenPx } from '../workspaces/views/shield/session-viewport';
import { KCOMP, stationDoc, withPart } from './helpers/section-scenes';

const QR = 9_000;
const PRESETS = Object.values(BOARDS).flatMap((board) =>
  (board.mechanical?.shieldPresets ?? []).map((preset): [string, BoardProfile, string] => [`${board.id} ${preset.id}`, board, preset.id])
);
const p = (xUm: number, yUm: number): PointUm => ({ xUm, yUm });
const rect = (x0: number, y0: number, x1: number, y1: number): PointUm[] => [p(x0, y0), p(x1, y0), p(x1, y1), p(x0, y1)];
const edge = (id: string, more: Partial<ShieldGraphicItem> & Pick<ShieldGraphicItem, 'kind'>, at: PointUm): ShieldGraphicItem =>
  ({ id, layer: 'Edge.Cuts', strokeWidthUm: 150, ...at, ...more }) as ShieldGraphicItem;
const loop = (id: string, points: PointUm[]): ShieldGraphicItem => edge(id, { kind: 'polygon', closed: true, points }, points[0]);

const plain = (presetId?: string): ShieldDocument => createShieldFromBoard(KCOMP, presetId);
/** A board whose outer edge is drawn by hand; the outline of the preset stays in the document. */
const custom = (outer: ShieldGraphicItem, doc = plain()): ShieldDocument => {
  const own = { ...convertOutlineToCustomEdgeCuts(doc), graphics: [outer] };
  expect(resolveEffectiveOutline(own).outline.polygon).not.toEqual(doc.outline.polygon);
  return own;
};
const bounds = (doc: ShieldDocument) => getOutlineBoundsUm(resolveEffectiveOutline(doc).outline.polygon);

function materialTest(doc: ShieldDocument): (at: PointUm, sizeUm?: number) => boolean {
  const { polygon, cutouts } = resolveEffectiveOutline(doc).outline;
  const isMaterial = createMaterialRectTest(polygon, cutouts.map((c) => c.polygon));
  return (at, sizeUm = QR) => isMaterial({ minX: at.xUm, minY: at.yUm, maxX: at.xUm + sizeUm, maxY: at.yUm + sizeUm });
}
/** What the code would cover or be covered by. */
function hitsAt(doc: ShieldDocument, board: BoardProfile, at: PointUm): string[] {
  const code = { minX: at.xUm, minY: at.yUm, maxX: at.xUm + QR, maxY: at.yUm + QR };
  return [
    ...resolveAllPads(doc).filter((x) => plansOverlap(code, padBoundsUm(x))).map((x) => `pad ${x.key}`),
    ...doc.parts.filter((x) => x.side !== 'bottom' && plansOverlap(code, getPartCourtyardBoundsUm(x))).map((x) => `part ${x.refDes}`),
    ...getAutoSilkscreenLabels(doc, board).filter((x) => x.layer === 'F.SilkS' && plansOverlap(code, getAutoSilkscreenLabelBoundsUm(x))).map((x) => `label ${x.text}`),
    ...doc.graphics.filter((x) => x.layer === 'F.SilkS' && plansOverlap(code, getGraphicBoundsUm(x))).map((x) => `graphic ${x.id}`)
  ];
}

describe('#178 "Fit"', () => {
  const [W, H] = [900, 600];
  const corners = (doc: ShieldDocument) => {
    const vp = computeFitViewport(KCOMP, doc, W, H)!;
    const b = bounds(doc);
    return [worldToScreenPx(vp, b.minX, b.minY), worldToScreenPx(vp, b.maxX, b.maxY)];
  };

  it('shows all of an own outline that is larger than the base board', () => {
    for (const outer of [loop('o', rect(-40_000, -30_000, 160_000, 60_000)), edge('c', { kind: 'circle', radiusUm: 95_000 }, p(60_000, 50_000))]) {
      const [from, to] = corners(custom(outer));
      for (const at of [from.x, from.y]) expect(at, outer.id).toBeGreaterThanOrEqual(43);
      expect(to.x, outer.id).toBeLessThanOrEqual(W - 43);
      expect(to.y, outer.id).toBeLessThanOrEqual(H - 43);
    }
  });

  it('stays as it was for every preset, and for an own outline inside of the base board', () => {
    const vp = computeFitViewport(KCOMP, plain('full-cutout'), W, H);
    expect(computeFitViewport(KCOMP, custom(loop('o', rect(20_000, 20_000, 60_000, 60_000))), W, H)).toEqual(vp);
    for (const [name, board, id] of PRESETS) {
      const doc = createShieldFromBoard(board, id);
      const [real, preset] = [bounds(doc), getOutlineBoundsUm(doc.outline.polygon)];
      expect(real, name).toEqual(preset);
    }
  });
});

describe('#178 the QR code', () => {
  it.each(PRESETS)('%s: lies free on the board, near the upper right corner', (_name, board, id) => {
    const doc = createShieldFromBoard(board, id);
    const at = findQrPlaceUm(doc, board, QR);
    expect(materialTest(doc)(at)).toBe(true);
    expect(hitsAt(doc, board, at)).toEqual([]);
    const b = bounds(doc);
    expect(at.xUm + QR / 2).toBeGreaterThan((b.minX + b.maxX) / 2);
    expect(at.yUm + QR / 2).toBeLessThan((b.minY + b.maxY) / 2);
  });

  it('keeps its usual distance to the corner where nothing is in the way', () => {
    const doc = { ...plain(), parts: [] };
    const b = bounds(doc);
    expect(findQrPlaceUm(doc, KCOMP, QR)).toEqual(p(b.maxX - QR - 2_500, b.minY + 2_500));
  });

  it.each([
    ['smaller than the preset', loop('o', rect(30_000, 20_000, 55_000, 45_000))],
    ['larger than the preset', loop('o', rect(-10_000, -10_000, 120_000, 90_000))],
    ['round', edge('c', { kind: 'circle', radiusUm: 24_000 }, p(41_000, 34_000))],
    ['a triangle', loop('o', [p(15_000, 5_000), p(68_000, 60_000), p(15_000, 60_000)])]
  ])('own outline, %s: on the board', (_name, outer) => {
    const doc = { ...custom(outer), parts: [] };
    const at = findQrPlaceUm(doc, KCOMP, QR);
    expect(materialTest(doc)(at)).toBe(true);
    // No free place that is clearly closer to the usual one
    const b = bounds(doc);
    const usual = p(b.maxX - QR - 2_500, b.minY + 2_500);
    const farUm = (x: PointUm): number => Math.hypot(x.xUm - usual.xUm, x.yUm - usual.yUm);
    const fits = materialTest(doc);
    for (let x = b.minX; x + QR <= b.maxX; x += 700) for (let y = b.minY; y + QR <= b.maxY; y += 700) {
      if (farUm(p(x, y)) < farUm(at) - 1_500) expect(fits(p(x - 500, y - 500), QR + 1_000), `${x},${y}`).toBe(false);
    }
  });

  it('goes around a drawn cutout, a part, a via and a text', () => {
    const bare = { ...plain(), parts: [] };
    const usual = findQrPlaceUm(bare, KCOMP, QR);
    const mid = p(usual.xUm + QR / 2, usual.yUm + QR / 2);
    const via = { id: 'v', netId: 'NET_GND', ...mid, diameterUm: 800, drillUm: 400 } as ShieldDocument['vias'][number];
    const title = { id: 't', layer: 'F.SilkS', kind: 'text', text: 'Station', heightUm: 1_500, strokeWidthUm: 200, ...mid } as ShieldGraphicItem;
    const inTheWay: [string, ShieldDocument][] = [
      ['cutout', { ...bare, graphics: [edge('c', { kind: 'circle', radiusUm: 2_000 }, mid)] }],
      ['part', withPart(bare, 'C_SMD_0805', mid)],
      ['pins of a part on the bottom side', withPart(bare, 'R_Axial_RM10.16', mid, { side: 'bottom' })],
      ['via', { ...bare, vias: [via] }],
      ['text', { ...bare, graphics: [title] }]
    ];
    for (const [name, doc] of inTheWay) {
      const at = findQrPlaceUm(doc, KCOMP, QR);
      expect(at, name).not.toEqual(usual);
      expect(materialTest(doc)(at), name).toBe(true);
      expect(hitsAt(doc, KCOMP, at), name).toEqual([]);
      expect(doc.vias.every((v) => !plansOverlap({ minX: at.xUm, minY: at.yUm, maxX: at.xUm + QR, maxY: at.yUm + QR }, { minX: v.xUm - 400, minY: v.yUm - 400, maxX: v.xUm + 400, maxY: v.yUm + 400 })), name).toBe(true);
    }
    // A part or a text on the bottom side is not in the way
    expect(findQrPlaceUm(withPart(bare, 'C_SMD_0805', mid, { side: 'bottom' }), KCOMP, QR)).toEqual(usual);
    expect(findQrPlaceUm({ ...bare, graphics: [{ ...title, layer: 'B.SilkS' }] }, KCOMP, QR)).toEqual(usual);
  });

  it('on a full board it covers a text before it covers a hole', () => {
    // Room for one code beside the other, with a via in the upper place and a text in the lower one
    const via = { id: 'v', netId: 'NET_GND', ...p(35_250, 25_250), diameterUm: 800, drillUm: 400 } as ShieldDocument['vias'][number];
    const title = { id: 't', layer: 'F.SilkS', kind: 'text', text: 'Text', heightUm: 1_500, strokeWidthUm: 200, ...p(35_250, 35_750) } as ShieldGraphicItem;
    const strip = custom(loop('o', rect(30_000, 20_000, 40_500, 41_000)));
    const full = { ...strip, parts: [], vias: [via], graphics: [...strip.graphics, title] };
    const at = findQrPlaceUm(full, KCOMP, QR);
    expect(materialTest(full)(at)).toBe(true);
    expect(at.yUm).toBeGreaterThan(via.yUm + 400);
    expect(hitsAt(full, KCOMP, at)).toEqual(['graphic t']);
  });

  it('covers a hole before it leaves the board, and stays near the corner of a board that is too small', () => {
    const only = custom(loop('o', rect(30_000, 20_000, 40_500, 30_500)));
    const via = { id: 'v', netId: 'NET_GND', ...p(35_250, 25_250), diameterUm: 800, drillUm: 400 } as ShieldDocument['vias'][number];
    const full = { ...only, parts: [], vias: [via] };
    expect(materialTest(full)(findQrPlaceUm(full, KCOMP, QR))).toBe(true);
    const small = { ...custom(loop('o', rect(30_000, 20_000, 38_000, 28_000))), parts: [] };
    expect(findQrPlaceUm(small, KCOMP, QR)).toEqual(p(32_000, 22_500));
  });
});

describe('#178 in the Shield workspace', () => {
  beforeEach(() => {
    state.shield = null;
    state.active = [];
  });
  afterEach(() => {
    state.shield = null;
  });

  it('the button adds the code on the board of the project and takes it away again', () => {
    const store = new ShieldSessionStore();
    store.hydrateForBoard(KCOMP);
    store.execute({ label: 'Station', apply: () => ({ ...stationDoc(), graphics: [] }), undo: (d) => d });
    store.toggleSilkscreenQr('https://example.org/#shield=station');
    const code = store.doc!.graphics.find((g) => g.kind === 'qr-project')!;
    expect(code).toMatchObject({ layer: 'F.SilkS', sizeUm: QR, text: 'https://example.org/#shield=station' });
    expect(materialTest(store.doc!)(p(code.xUm, code.yUm))).toBe(true);
    expect(hitsAt({ ...store.doc!, graphics: [] }, KCOMP, p(code.xUm, code.yUm))).toEqual([]);
    store.toggleSilkscreenQr('https://example.org/#shield=station');
    expect(store.doc!.graphics).toEqual([]);
    store.dispose();
  });
});
