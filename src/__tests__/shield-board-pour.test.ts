// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #180: The GND pour of the button always reaches to the edge of the board, also when the outline changes later. Zones drawn
// by hand keep their shape, and the button leaves them alone.
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import {
  computeShieldCopperPours,
  convertOutlineToCustomEdgeCuts,
  createShieldFromBoard,
  generateShieldGerbers,
  generateShieldKicadPcb,
  getOutlineBoundsUm,
  resolveEffectiveOutline,
  runShieldErc,
  computeShieldConnectivity
} from '../core/shield';
import type { IntUm, PointUm, ShieldDocument, ShieldGraphicItem } from '../types';
import { setHtml } from '../ui/markup';
import { renderPourControlsHtml } from '../workspaces/views/shield/coach-panel';
import { ShieldSessionStore } from '../workspaces/views/shield/session-store';
import { STATION_CIRCUIT, stationDoc } from './helpers/section-scenes';
import { reloadShield } from './helpers/project-file';
import { state } from './helpers/project-state';

const KCOMP = BOARDS['kcomp-v2'];
const rect = (x0: IntUm, y0: IntUm, x1: IntUm, y1: IntUm): PointUm[] =>
  [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([xUm, yUm]) => ({ xUm, yUm }));
const boundsOf = (points: ReadonlyArray<PointUm>) => getOutlineBoundsUm(points);
const boardBounds = (doc: ShieldDocument) => boundsOf(resolveEffectiveOutline(doc).outline.polygon);
/** Outer edge of the copper the button or a drawing made. */
const copperBounds = (doc: ShieldDocument, zoneId?: string) =>
  boundsOf(computeShieldCopperPours(doc, KCOMP).islands.filter((i) => !zoneId || i.zoneId === zoneId).flatMap((i) => i.outer));

/** How far the copper stays away from each side of the board; the same on all four when it fills the board. */
function gapsUm(doc: ShieldDocument): number[] {
  const [board, copper] = [boardBounds(doc), copperBounds(doc)];
  return [copper.minX - board.minX, copper.minY - board.minY, board.maxX - copper.maxX, board.maxY - copper.maxY];
}
const fillsBoard = (doc: ShieldDocument, label = ''): void => {
  for (const gap of gapsUm(doc)) expect(Math.abs(gap - doc.rules.minEdgeClearanceUm), label).toBeLessThanOrEqual(2);
};

/** The outline drawn by hand, 30 mm wider than the preset. */
function widened(doc: ShieldDocument, byUm = 30_000): ShieldDocument {
  const b = boardBounds(doc);
  const points = rect(b.minX, b.minY, b.maxX + byUm, b.maxY);
  const outer = { id: 'own', layer: 'Edge.Cuts', kind: 'polygon', closed: true, strokeWidthUm: 150, ...points[0], points } as unknown as ShieldGraphicItem;
  return { ...convertOutlineToCustomEdgeCuts(doc), graphics: [outer] };
}

let store: ShieldSessionStore;
const press = (): void => store.toggleGndPour('B.Cu');
const load = (doc: ShieldDocument): void => {
  state.shield = doc;
  store = new ShieldSessionStore();
  store.hydrateForBoard(KCOMP);
};
/** A small GND zone drawn by hand on the bottom. */
const HAND = rect(8_000, 20_000, 24_000, 34_000);
const drawByHand = (netId = 'NET_GND'): string => {
  Object.assign(store.drawConfig, { layer: 'B.Cu', zoneNetId: netId, zoneRemoveDeadCopper: false });
  return store.commitPolygonTool(HAND)!.id;
};
const buttonIsOn = (): boolean => {
  const host = document.createElement('div');
  setHtml(host, renderPourControlsHtml(store, (k) => k));
  return host.querySelector('[data-toggle-pour="B.Cu"]')!.classList.contains('btn-primary');
};

beforeEach(() => {
  Object.assign(state, { boardId: KCOMP.id, circuit: null });
  load(createShieldFromBoard(KCOMP));
});

describe('#180 the GND pour of the button', () => {
  it('fills an outline drawn by hand that is wider than the preset', () => {
    load(widened(createShieldFromBoard(KCOMP)));
    press();
    fillsBoard(store.doc!);
  });

  it('follows when the board gets larger or smaller afterwards', () => {
    press();
    fillsBoard(store.doc!, 'preset');
    fillsBoard(widened(store.doc!), 'drawn, wider');
    fillsBoard(widened(store.doc!, -12_000), 'drawn, narrower');

    const b = store.doc!.outline.baseRectUm ?? boardBounds(store.doc!);
    const before = boardBounds(store.doc!);
    store.applyOutlineRect({ minX: b.minX, minY: b.minY, maxX: b.maxX + 20_000, maxY: b.maxY });
    expect(boardBounds(store.doc!).maxX).toBe(before.maxX + 20_000);
    fillsBoard(store.doc!, 'measures changed');
  });

  it('still follows after saving and loading', () => {
    press();
    fillsBoard(widened(reloadShield(store.doc!)));
  });

  it('a click on the new edge takes the copper out, and KiCad gets the new edge', () => {
    press();
    const wide = widened(store.doc!);
    const { maxX, minY, maxY } = boardBounds(wide);
    const zone = generateShieldKicadPcb(wide, KCOMP).split('(zone')[1].split('(polygon')[1].split('(filled_polygon')[0];
    const xs = [...zone.matchAll(/\(xy ([\d.-]+) /g)].map((m) => Number(m[1]));
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo((maxX - boardBounds(wide).minX) / 1000, 2);

    load(wide);
    expect(store.ripupAtPoint(maxX, Math.round((minY + maxY) / 2))).toBe(true);
    expect(store.doc!.zones.map((z) => z.poured)).toEqual([false]);
  });
});

describe('#180 zones drawn by hand', () => {
  it('keep their shape when the board changes', () => {
    const id = drawByHand();
    const before = copperBounds(store.doc!, id);
    expect(copperBounds(widened(store.doc!), id)).toEqual(before);
    expect(store.doc!.zones[0].polygon).toEqual(HAND);
  });

  it('the button switches its own pour on and off beside a zone drawn by hand', () => {
    drawByHand();
    const drawn = store.doc!.zones[0];
    expect(buttonIsOn()).toBe(false);

    press();
    expect(store.doc!.zones).toHaveLength(2);
    expect(store.doc!.zones).toContain(drawn);
    expect(buttonIsOn()).toBe(true);
    fillsBoard(store.doc!);

    press();
    expect(store.doc!.zones).toEqual([drawn]);
    expect(buttonIsOn()).toBe(false);
    store.undo();
    store.undo();
    expect(store.doc!.zones).toEqual([drawn]);
  });

  it('are one piece of copper with the pour: counted once, and no hole of one is cut out of the other', () => {
    press();
    const alone = computeShieldCopperPours(store.doc!, KCOMP);
    drawByHand();
    const both = computeShieldCopperPours(store.doc!, KCOMP);
    const hand = computeShieldCopperPours({ ...store.doc!, zones: store.doc!.zones.filter((z) => z.polygon) }, KCOMP);
    expect(hand.totalAreaMm2).toBeGreaterThan(50);
    expect(both.totalAreaMm2 - alone.totalAreaMm2).toBeGreaterThanOrEqual(-0.1);
    expect(both.totalAreaMm2 - alone.totalAreaMm2).toBeLessThan(hand.totalAreaMm2 / 10);
    expect(new Set(both.islands.map((i) => i.zoneId))).toEqual(new Set(['zone_gnd_bot']));
    // Same number of dark regions in the Gerber file as islands: nothing lies on top of each other.
    const dark = generateShieldGerbers(store.doc!, KCOMP).bCu.split('%LPC*%').length;
    expect(dark).toBeLessThanOrEqual(both.islands.length + 1);
  });

  it('the options of the pour do not change a zone drawn by hand, and are one undo step', () => {
    drawByHand();
    press();
    const drawn = store.doc!.zones.find((z) => z.polygon)!;
    store.updateGndPourOption('B.Cu', { thermalRelief: false });
    expect(store.doc!.zones.find((z) => z.polygon)).toBe(drawn);
    expect(store.doc!.zones.find((z) => !z.polygon)!.thermalRelief).toBe(false);
    store.undo();
    expect(store.doc!.zones.every((z) => z.thermalRelief)).toBe(true);
  });

  it('the coach still offers the pour when GND is open and only a small zone was drawn', () => {
    state.circuit = STATION_CIRCUIT;
    load(stationDoc());
    const open = (): boolean => runShieldErc(store.doc!, computeShieldConnectivity(store.doc!, computeShieldCopperPours(store.doc!, KCOMP).islands))
      .some((i) => i.fix?.kind === 'enable-gnd-pour');
    drawByHand();
    expect(open()).toBe(true);
    store.applyCoachFix({ kind: 'enable-gnd-pour', layer: 'B.Cu', label: '' });
    expect(store.doc!.zones).toHaveLength(2);
    expect(open()).toBe(false);
  });
});
