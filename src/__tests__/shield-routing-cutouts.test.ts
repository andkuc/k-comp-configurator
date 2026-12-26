// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #160: The Routing Assist & the Live Check of a Route Know the Same Board Edge as the Design Rule Check (Drawn Cutouts, Own Outline, Round Corners)
import { afterEach, describe, expect, it } from 'vitest';
import {
  convertOutlineToCustomEdgeCuts,
  createShieldFromBoard,
  evaluateLiveRouteClearance,
  getOutlineBoundsUm,
  resolveEffectiveOutline,
  routeSingleNetAStar,
  runShieldDrc,
  type AStarRouteResult
} from '../core/shield';
import { NO_VIA, buildRouteGrid } from '../core/shield/routing/astar-grid';
import { distPointToBoardEdgeUm, getCopperKeepOutRectsUm, keepOutAppliesToLayer, pointInBoardUm } from '../core/shield/routing/geom';
import { state } from '../core/state';
import type { BoardProfile, PointUm, ShieldDocument, ShieldGraphicItem, ShieldTraceSegment } from '../types';
import { ShieldSessionStore } from '../workspaces/views/shield/session-store';
import { makeRandom } from './helpers/section-oracle';
import { ESP32, KCOMP, stationDoc } from './helpers/section-scenes';

const p = (xUm: number, yUm: number): PointUm => ({ xUm, yUm });
const rect = (x0: number, y0: number, x1: number, y1: number): PointUm[] => [p(x0, y0), p(x1, y0), p(x1, y1), p(x0, y1)];
const edge = (id: string, more: Partial<ShieldGraphicItem> & Pick<ShieldGraphicItem, 'kind'>, at: PointUm): ShieldGraphicItem =>
  ({ id, layer: 'Edge.Cuts', strokeWidthUm: 150, ...at, ...more }) as ShieldGraphicItem;
const circle = (id: string, at: PointUm, radiusUm: number): ShieldGraphicItem => edge(id, { kind: 'circle', radiusUm }, at);
const loop = (id: string, points: PointUm[]): ShieldGraphicItem => edge(id, { kind: 'polygon', closed: true, points }, points[0]);
const wire = (id: string, a: PointUm, b: PointUm): ShieldGraphicItem => edge(id, { kind: 'wire', points: [a, b] }, a);
const draw = (doc: ShieldDocument, ...items: ShieldGraphicItem[]): ShieldDocument => ({ ...doc, graphics: [...doc.graphics, ...items] });

/** From the pin D9 at the top straight down, 38 mm over an empty Shield. */
const [START, END] = [p(38_100, 9_910), p(38_100, 48_000)];
const plain = (): ShieldDocument => createShieldFromBoard(KCOMP);
const routeTo = (doc: ShieldDocument, end = END): AStarRouteResult =>
  routeSingleNetAStar(doc, KCOMP, { netId: 'NET_D9', fromXUm: START.xUm, fromYUm: START.yUm, toXUm: end.xUm, toYUm: end.yUm });
const segment = (a: PointUm, b: PointUm, widthUm = 300): ShieldTraceSegment => ({
  id: 'seg', netId: 'NET_X', layer: 'F.Cu', x1Um: a.xUm, y1Um: a.yUm, x2Um: b.xUm, y2Um: b.yUm, widthUm
});
const xReach = (r: AStarRouteResult): number[] => r.traces.flatMap((t) => [t.x1Um, t.x2Um]);

/** Traces and vias that the design rule check finds too close to the board edge, for this copper alone. */
function edgeErrors(doc: ShieldDocument, copper: Partial<Pick<ShieldDocument, 'traces' | 'vias'>>, board: BoardProfile = KCOMP): string[] {
  const alone = { ...doc, parts: [], zones: [], traces: [], vias: [], ...copper };
  return runShieldDrc(alone, board).filter((i) => i.code === 'DRC_EDGE_CLEARANCE').map((i) => i.traceId ?? i.viaId ?? '');
}
/** The same from the live check. */
function liveEdge(doc: ShieldDocument, t: ShieldTraceSegment, via: { xUm: number; yUm: number; diameterUm: number; drillUm: number } | null = null, board: BoardProfile = KCOMP): string[] {
  return evaluateLiveRouteClearance(doc, board, [t], t.netId, via, []).violations.map((v) => v.reason).filter((r) => /outline|board edge/.test(r));
}

describe('#160 a cutout drawn by hand', () => {
  const HOLE = p(38_100, 30_000);
  const [a, b, c] = [p(33_000, 26_000), p(43_000, 26_000), p(38_100, 35_000)];

  it.each([
    ['a circle', [circle('c', HOLE, 5_000)]],
    ['a closed polygon', [loop('l', rect(33_000, 25_000, 43_000, 35_000))]],
    ['three single lines that meet', [wire('w1', a, b), wire('w2', b, c), wire('w3', c, a)]]
  ])('%s: the assist goes around it, and the live check stops a trace through it', (_name, items) => {
    const doc = draw(plain(), ...items);
    const free = routeTo(plain());
    expect([free.clear, free.traces.length, new Set(xReach(free))]).toEqual([true, 1, new Set([START.xUm])]);

    const around = routeTo(doc);
    expect([around.ok, around.clear]).toEqual([true, true]);
    expect(Math.max(...xReach(around).map((x) => Math.abs(x - START.xUm)))).toBeGreaterThan(3_000);
    expect(edgeErrors(doc, around)).toEqual([]);
    expect(edgeErrors(doc, free)).toHaveLength(1);

    const through = segment(START, END);
    expect(liveEdge(plain(), through)).toEqual([]);
    expect(liveEdge(doc, through)).toHaveLength(1);
    // Beside the cutout: too close, and with enough room
    expect(liveEdge(doc, segment(p(43_350, 20_000), p(43_350, 40_000)))).toHaveLength(1);
    expect(liveEdge(doc, segment(p(44_000, 20_000), p(44_000, 40_000)))).toEqual([]);
  });

  it('a via keeps off the cutout too', () => {
    const doc = draw(plain(), circle('c', HOLE, 5_000));
    const far = segment(p(25_000, 20_000), p(25_000, 40_000));
    const viaAt = (xUm: number) => liveEdge(doc, far, { xUm, yUm: HOLE.yUm, diameterUm: 800, drillUm: 400 });
    expect(viaAt(HOLE.xUm)).toEqual(['Via too close to board edge']);
    expect(viaAt(HOLE.xUm + 5_600)).toEqual(['Via too close to board edge']);
    expect(viaAt(HOLE.xUm + 5_800)).toEqual([]);
  });

  it('a contour that is not closed is no cutout yet', () => {
    const doc = draw(plain(), wire('w1', a, b), wire('w2', b, c));
    expect(routeTo(doc).traces).toHaveLength(1);
    expect(liveEdge(doc, segment(START, END))).toEqual([]);
    expect(runShieldDrc(doc, KCOMP).map((i) => i.code)).toContain('DRC_EDGE_CUTS_OPEN');
  });

  it('a slot over the whole width leaves no way, an opening at one end does', () => {
    const { minX, maxX } = getOutlineBoundsUm(plain().outline.polygon);
    const none = routeTo(draw(plain(), loop('l', rect(minX + 400, 30_000, maxX - 400, 31_000))));
    expect([none.ok, none.traces, none.reason]).toEqual([false, [], 'No clear route found within clearance rules']);
    const doc = draw(plain(), loop('l', rect(minX + 400, 30_000, maxX - 3_000, 31_000)));
    const open = routeTo(doc);
    expect([open.ok, open.clear, edgeErrors(doc, open)]).toEqual([true, true, []]);
    expect(Math.max(...xReach(open))).toBeGreaterThan(maxX - 3_000);
  });
});

describe('#160 an outline drawn by hand', () => {
  const custom = (points: PointUm[]): ShieldDocument => {
    const doc = plain();
    return draw({ ...doc, outline: { ...doc.outline, mode: 'custom-edge-cuts' } }, loop('outer', points));
  };

  it('counts instead of the preset, where it is larger and where it is smaller', () => {
    const { minX, minY, maxX, maxY } = getOutlineBoundsUm(plain().outline.polygon);
    // 30 mm wider to the right, with a cutout in the new part that has to be passed
    const wide = draw(custom(rect(minX, minY, maxX + 30_000, maxY)), circle('c', p(maxX + 14_000, 30_480), 5_000));
    const far = p(maxX + 25_000, 30_480);
    const out = routeTo(wide, far);
    expect([out.ok, out.clear, edgeErrors(wide, out)]).toEqual([true, true, []]);
    expect(out.traces.at(-1)).toMatchObject({ x2Um: far.xUm, y2Um: far.yUm });
    expect(routeTo(plain(), far).ok && routeTo(plain(), far).clear).toBe(false);

    // A notch from the left, over the straight way down
    const notched = custom([p(minX, minY), p(maxX, minY), p(maxX, maxY), p(minX, maxY), p(minX, 34_000), p(45_000, 34_000), p(45_000, 26_000), p(minX, 26_000)]);
    const around = routeTo(notched);
    expect([around.ok, around.clear, edgeErrors(notched, around)]).toEqual([true, true, []]);
    expect(Math.max(...xReach(around))).toBeGreaterThan(45_000);
    expect(liveEdge(notched, segment(START, END))).toHaveLength(1);
  });

  it('a window of the preset that was deleted is board again', () => {
    const frozen = convertOutlineToCustomEdgeCuts(createShieldFromBoard(KCOMP, 'full-cutout'));
    const window = frozen.graphics.find((g) => g.id.startsWith('edge_auto_cutout_'))!;
    const box = getOutlineBoundsUm(window.points!);
    const across = segment(p(box.minX + 3_000, (box.minY + box.maxY) / 2), p(box.maxX - 3_000, (box.minY + box.maxY) / 2));
    const filled = { ...frozen, graphics: frozen.graphics.filter((g) => g !== window) };
    for (const [doc, count] of [[frozen, 1], [filled, 0]] as const) {
      expect(liveEdge(doc, across)).toHaveLength(count);
      expect(edgeErrors(doc, { traces: [across] })).toHaveLength(count);
    }
  });

  it('round corners count as they are milled', () => {
    const base = createShieldFromBoard(ESP32, 'wing-carrier-70x76');
    const { maxX, maxY } = getOutlineBoundsUm(base.outline.polygon);
    const corner = segment(p(maxX - 1_500, maxY - 8_000), p(maxX - 1_500, maxY - 1_500));
    for (const [cornerRadiusUm, count] of [[0, 0], [6_000, 1]]) {
      const doc = { ...base, outline: { ...base.outline, cornerRadiusUm } };
      expect(liveEdge(doc, corner, null, ESP32), `${cornerRadiusUm}`).toHaveLength(count);
      expect(edgeErrors(doc, { traces: [corner] }, ESP32), `${cornerRadiusUm}`).toHaveLength(count);
    }
  });
});

describe('#160 the assist, the live check and the design rule check agree', () => {
  const PRESETS = [KCOMP, ESP32].flatMap((board) => board.mechanical!.shieldPresets!.map((s) => [board, s.id] as const));
  /** Every preset with two cutouts at random places; every other one with its outline as drawn lines. */
  function randomShield(rnd: () => number, i: number): { board: BoardProfile; doc: ShieldDocument; at: () => PointUm } {
    const [board, preset] = PRESETS[i % PRESETS.length];
    const base = createShieldFromBoard(board, preset);
    const { minX, minY, maxX, maxY } = getOutlineBoundsUm(base.outline.polygon);
    const at = (): PointUm => p(Math.round(minX + rnd() * (maxX - minX)), Math.round(minY + rnd() * (maxY - minY)));
    const [q, w] = [at(), Math.round(1_500 + rnd() * 5_000)];
    const cut = draw(base, circle('c', at(), Math.round(1_000 + rnd() * 5_000)), loop('l', rect(q.xUm - w, q.yUm - 2_000, q.xUm + w, q.yUm + 2_000)));
    return { board, doc: i % 2 ? convertOutlineToCustomEdgeCuts(cut) : cut, at };
  }

  it('600 random traces and 600 vias: the live check says the same as the design rule check', { timeout: 60_000 }, () => {
    const rnd = makeRandom(160);
    const seen = { error: 0, fine: 0, via: 0 };
    for (let i = 0; i < 60; i++) {
      const { board, doc, at } = randomShield(rnd, i);
      const traces = Array.from({ length: 10 }, (_, k): ShieldTraceSegment => {
        const [from, to] = [at(), at()];
        const end = p(Math.round(from.xUm + (to.xUm - from.xUm) / 4), Math.round(from.yUm + (to.yUm - from.yUm) / 4));
        return { ...segment(from, end), id: `t${k}` };
      });
      const vias = traces.map((_, k) => ({ id: `v${k}`, netId: 'NET_X', ...at(), diameterUm: 800, drillUm: 400 }));
      const errors = edgeErrors(doc, { traces, vias }, board);
      traces.forEach((t, k) => {
        const [onTrace, onVia] = [errors.includes(t.id), errors.includes(vias[k].id)];
        const label = `${board.id} ${doc.outline.presetId} ${i}: ${JSON.stringify([t, vias[k]])}`;
        expect(liveEdge(doc, t, null, board).length > 0, label).toBe(onTrace);
        expect(liveEdge(doc, t, vias[k], board).includes('Via too close to board edge'), label).toBe(onVia);
        seen[onTrace ? 'error' : 'fine']++;
        if (onVia) seen.via++;
      });
    }
    expect(Math.min(seen.error, seen.fine, seen.via), JSON.stringify(seen)).toBeGreaterThan(80);
  });

  it('every place of the routing grid is free exactly when copper may be there', { timeout: 60_000 }, () => {
    const rnd = makeRandom(161);
    const seen = { free: 0, blocked: 0, noVia: 0 };
    for (let i = 0; i < PRESETS.length * 2; i++) {
      const { board, doc } = randomShield(rnd, i);
      const bare = { ...doc, parts: [] };
      const g = buildRouteGrid(bare, board, 'NET_X', 300, 635);
      const { outline } = resolveEffectiveOutline(bare);
      const need = bare.rules.minEdgeClearanceUm;
      const viaRadius = Math.max(bare.rules.minViaDiameterUm, bare.rules.defaultViaDiameterUm ?? 0, Math.max(bare.rules.minViaDrillUm, bare.rules.defaultViaDrillUm ?? 0) + 2 * bare.rules.minAnnularRingUm) / 2;
      const keepOuts = getCopperKeepOutRectsUm(board);
      g.flags.forEach((flags, cell) => {
        const [x, y] = [g.originXUm + (cell % g.cols) * 635, g.originYUm + Math.floor(cell / g.cols) * 635];
        const dist = pointInBoardUm(x, y, outline) ? distPointToBoardEdgeUm(x, y, outline) : -1;
        const inKeepOut = (margin: number, layer?: 'F.Cu' | 'B.Cu'): boolean =>
          keepOuts.some((k) => (!layer || keepOutAppliesToLayer(k, layer)) && x >= k.minX - margin && x <= k.maxX + margin && y >= k.minY - margin && y <= k.maxY + margin);
        const front = dist < need + 150 || inKeepOut(150, 'F.Cu');
        const back = dist < need + 150 || inKeepOut(150, 'B.Cu');
        const noVia = front || back || dist < need + viaRadius || inKeepOut(viaRadius);
        const expected = (front ? 1 : 0) | (back ? 2 : 0) | (noVia ? NO_VIA : 0);
        if (flags !== expected) throw new Error(`${board.id} ${doc.outline.presetId} ${i} at ${x}, ${y}: ${flags} instead of ${expected}`);
        seen[front ? 'blocked' : noVia ? 'noVia' : 'free']++;
      });
    }
    expect(Math.min(seen.free, seen.blocked, seen.noVia), JSON.stringify(seen)).toBeGreaterThan(500);
  });

  it('40 random routes: what the assist calls clear has no error at the board edge', { timeout: 60_000 }, () => {
    const rnd = makeRandom(162);
    let seen = 0;
    for (let i = 0; i < 40; i++) {
      const { board, doc, at } = randomShield(rnd, i);
      // Across the middle of the Shield, where one more cutout is in the way
      const { minX, minY, maxX, maxY } = getOutlineBoundsUm(resolveEffectiveOutline(doc).outline.polygon);
      const from = at();
      const to = p(minX + maxX - from.xUm, minY + maxY - from.yUm);
      const bare = draw({ ...doc, parts: [] }, circle('m', p(Math.round((minX + maxX) / 2), Math.round((minY + maxY) / 2)), 2_500));
      const r = routeSingleNetAStar(bare, board, { netId: 'NET_X', fromXUm: from.xUm, fromYUm: from.yUm, toXUm: to.xUm, toYUm: to.yUm });
      if (!r.clear) continue;
      // Only the straight line is in the cutout
      const errors = edgeErrors(bare, { traces: [...r.traces, segment(from, to)], vias: r.vias }, board);
      expect(errors, `${board.id} ${doc.outline.presetId} ${i}`).toEqual(['seg']);
      seen++;
    }
    expect(seen).toBeGreaterThan(15);
  });
});

describe('#160 in the Shield workspace', () => {
  afterEach(() => {
    state.shield = null;
  });

  it('the halo turns red over a cutout just drawn, and the assist proposes a way around it', () => {
    state.shield = null;
    state.active = [];
    const store = new ShieldSessionStore();
    store.hydrateForBoard(KCOMP);
    store.execute({ label: 'Station', apply: () => stationDoc(), undo: (d) => d });
    const airwire = store.preflight!.connectivity.airwires.find((w) => w.lengthUm > 15_000)!;
    const middle = p(Math.round((airwire.fromXUm + airwire.toXUm) / 2), Math.round((airwire.fromYUm + airwire.toYUm) / 2));
    store.drawConfig.layer = 'Edge.Cuts';
    store.commitCircleTool(middle.xUm, middle.yUm, 1_500);
    expect(resolveEffectiveOutline(store.doc!).userCutoutPolygons).toHaveLength(1);

    store.kneeMode = 'free';
    expect(store.startOrAdvanceRoute(airwire.fromXUm, airwire.fromYUm)).toBe(true);
    store.updateRouteDraftCursor(airwire.toXUm, airwire.toYUm, false);
    expect(store.routeDraft!.clearance!.violations.some((v) => v.reason === 'Too close to board edge/cutout' || v.reason.startsWith('Outside shield outline'))).toBe(true);
    store.routeDraft = null;

    expect(store.runAStarAssist(airwire.id)).toBe(true);
    expect(edgeErrors(store.doc!, store.astarPreview!)).toEqual([]);
    store.dispose();
  });
});
