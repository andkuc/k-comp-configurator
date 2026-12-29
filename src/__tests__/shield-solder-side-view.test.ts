// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Solder-Side View (#73): Mirrored Viewport Round Trip, Hit-Testing, Screen-Clockwise Rotation, Layer Emphasis & Export Invariance
import { describe, expect, it } from 'vitest';
import { getBoardById } from '../boards';
import {
  cmdAddRoute,
  generateShieldBomCsv,
  generateShieldCplCsv,
  generateShieldExcellon,
  generateShieldGerbers
} from '../core/shield';
import { renderShieldCanvas2D } from '../workspaces/views/shield/canvas-renderer';
import { dispatchShieldKeyDown, type ShieldKeyHandlerContext } from '../workspaces/views/shield/interaction-keys';
import { hitTestOutlineHandle } from '../workspaces/views/shield/outline-handles';
import { ShieldSessionStore } from '../workspaces/views/shield/session-store';
import { renderCanvasHudHtml } from '../workspaces/views/shield/toolbar-template';
import {
  FRONT_LAYER_DIM_ALPHA,
  copperLayerDrawOrder,
  graphicLayerDrawOrder,
  partSideDrawRank,
  viewSideLayerAlpha
} from '../workspaces/views/shield/view-side';

const W = 900;
const H = 600;
const tMock = (key: string): string => key;

function makeStore(): ShieldSessionStore {
  const board = getBoardById('kcomp-v2');
  if (!board) throw new Error('kcomp-v2 missing');
  const store = new ShieldSessionStore();
  store.hydrateForBoard(board);
  store.fitToCanvas(W, H);
  return store;
}

function boardAxisUm(store: ShieldSessionStore): number {
  return (store.board!.mechanical!.widthMm * 1000) / 2;
}

describe('#73 solder-side view — viewport transform', () => {
  it('round-trips screen → world → screen in both the normal and the mirrored view', () => {
    const store = makeStore();
    for (const mirrored of [false, true]) {
      store.setViewFromBelow(mirrored, W, H);
      expect(store.viewFromBelow).toBe(mirrored);
      for (const [sx, sy] of [[0, 0], [123, 456], [W, H], [W / 2, H / 2], [777, 31]]) {
        const w = store.screenToWorldUm(sx, sy);
        const back = store.worldToScreenPx(w.xUm, w.yUm);
        // world coordinates are integer µm; the round trip is exact to well below one pixel
        expect(Math.abs(back.x - sx)).toBeLessThan(0.05);
        expect(Math.abs(back.y - sy)).toBeLessThan(0.05);
      }
    }
  });

  it('mirrors around the board centre line: left and right swap on screen, y and the scale stay', () => {
    const store = makeStore();
    const axis = boardAxisUm(store);
    const leftTop = store.worldToScreenPx(axis - 10000, 5000);
    const rightTop = store.worldToScreenPx(axis + 10000, 5000);
    expect(leftTop.x).toBeLessThan(rightTop.x);
    store.setViewFromBelow(true, W, H);
    const l2 = store.worldToScreenPx(axis - 10000, 5000);
    const r2 = store.worldToScreenPx(axis + 10000, 5000);
    expect(l2.x).toBeGreaterThan(r2.x);
    expect(l2.y).toBeCloseTo(leftTop.y, 6);
    expect(Math.abs(l2.x - r2.x)).toBeCloseTo(Math.abs(leftTop.x - rightTop.x), 6);
  });

  it('keeps the world point at the canvas centre when toggling, and after fit / zoom / pan', () => {
    const store = makeStore();
    store.panToWorldUm(12000, 9000, W, H);
    store.setViewFromBelow(true, W, H);
    const c = store.screenToWorldUm(W / 2, H / 2);
    expect(Math.abs(c.xUm - 12000)).toBeLessThanOrEqual(1);
    expect(Math.abs(c.yUm - 9000)).toBeLessThanOrEqual(1);

    // zoom at the cursor keeps the world point under the cursor
    const before = store.screenToWorldUm(200, 150);
    store.zoomAt(200, 150, 1.6);
    const after = store.screenToWorldUm(200, 150);
    expect(Math.abs(after.xUm - before.xUm)).toBeLessThanOrEqual(2);
    expect(Math.abs(after.yUm - before.yUm)).toBeLessThanOrEqual(2);

    // fit keeps the mirror on; switching off again restores the normal orientation
    store.fitToCanvas(W, H);
    expect(store.viewFromBelow).toBe(true);
    store.setViewFromBelow(false, W, H);
    expect(store.viewFromBelow).toBe(false);
    const axis = boardAxisUm(store);
    expect(store.worldToScreenPx(axis - 1000, 0).x).toBeLessThan(store.worldToScreenPx(axis + 1000, 0).x);
  });

  it('normalizes world rectangles to positive screen sizes in the mirrored view', () => {
    const store = makeStore();
    store.setViewFromBelow(true, W, H);
    const r = store.worldRectToScreenPx(5000, 5000, 15000, 9000);
    expect(r.w).toBeGreaterThan(0);
    expect(r.h).toBeGreaterThan(0);
    expect(r.w).toBeCloseTo(10 * store.viewport.pxPerMm, 6);
    expect(store.worldToScreenPx(15000, 5000).x).toBeCloseTo(r.x, 6);
  });
});

describe('#73 solder-side view — pointer input', () => {
  it('hit-tests parts and outline handles at their mirrored screen positions', () => {
    const store = makeStore();
    const part = store.placeNewPart('R_SMD_0805', 30000, 20000)!;
    expect(part).toBeTruthy();
    store.setViewFromBelow(true, W, H);

    const sp = store.worldToScreenPx(part.xUm, part.yUm);
    const w = store.screenToWorldUm(sp.x, sp.y);
    expect(store.hitTestPart(w.xUm, w.yUm)?.id).toBe(part.id);
    // the unmirrored screen position of the part now shows something else (left/right swapped)
    store.setViewFromBelow(false, W, H);
    const spTop = store.worldToScreenPx(part.xUm, part.yUm);
    store.setViewFromBelow(true, W, H);
    expect(Math.abs(spTop.x - store.worldToScreenPx(part.xUm, part.yUm).x)).toBeGreaterThan(1);

    store.phase = 'place';
    const out = store.doc!.outline.polygon;
    const minX = Math.min(...out.map((p) => p.xUm));
    const minY = Math.min(...out.map((p) => p.yUm));
    const nw = store.worldToScreenPx(minX, minY);
    // the world nw corner sits at the right on screen, but keeps its world meaning
    expect(hitTestOutlineHandle(store, nw.x, nw.y)).toBe('nw');
    expect(nw.x).toBeGreaterThan(store.worldToScreenPx(minX + 10000, minY).x);
    // the west edge (world minX) is found at its mirrored screen x, between the corners
    const maxY = Math.max(...out.map((p) => p.yUm));
    const wMid = store.worldToScreenPx(minX, (minY + maxY) / 2);
    expect(hitTestOutlineHandle(store, wMid.x, wMid.y)).toBe('w');
  });

  it('R rotates clockwise on screen in both views (world −90° when mirrored)', () => {
    const store = makeStore();
    const part = store.placeNewPart('R_SMD_0805', 30000, 20000)!;
    store.selectedPartId = part.id;
    const ctx: ShieldKeyHandlerContext = {
      store,
      drawSt: { draft: null } as unknown as ShieldKeyHandlerContext['drawSt'],
      getGhostRotationDeg: () => 0,
      setGhostRotationDeg: () => undefined,
      clearGhostWorld: () => undefined,
      drawCanvas: () => undefined,
      refreshPanels: () => undefined,
      refreshHeader: () => undefined,
      allowAltGrid: () => false,
      canUseTool: () => true,
      focusMetaInput: () => undefined
    };
    const press = (key: string, shiftKey = false): void =>
      dispatchShieldKeyDown(new KeyboardEvent('keydown', { key, shiftKey }), ctx);

    press('r');
    expect(store.doc!.parts.find((p) => p.id === part.id)?.rotationDeg).toBe(90);
    store.setViewFromBelow(true, W, H);
    press('r');
    press('r');
    const rot = store.doc!.parts.find((p) => p.id === part.id)?.rotationDeg ?? 0;
    expect(((rot % 360) + 360) % 360).toBe(270);
    expect(store.screenRotationDeg(90)).toBe(-90);

    // ghost rotation while placing follows the same rule
    let ghost = 0;
    store.placingFootprintId = 'R_SMD_0805';
    dispatchShieldKeyDown(new KeyboardEvent('keydown', { key: 'r' }), {
      ...ctx,
      getGhostRotationDeg: () => ghost,
      setGhostRotationDeg: (d) => { ghost = d; }
    });
    expect(ghost).toBe(270);
  });

  it('Shift+B toggles the view, plain B still selects the group tool', () => {
    const store = makeStore();
    let toggles = 0;
    const ctx: ShieldKeyHandlerContext = {
      store,
      drawSt: { draft: null } as unknown as ShieldKeyHandlerContext['drawSt'],
      getGhostRotationDeg: () => 0,
      setGhostRotationDeg: () => undefined,
      clearGhostWorld: () => undefined,
      drawCanvas: () => undefined,
      refreshPanels: () => undefined,
      refreshHeader: () => undefined,
      allowAltGrid: () => false,
      canUseTool: () => true,
      focusMetaInput: () => undefined,
      toggleViewFromBelow: () => { toggles++; }
    };
    dispatchShieldKeyDown(new KeyboardEvent('keydown', { key: 'B', shiftKey: true }), ctx);
    expect(toggles).toBe(1);
    expect(store.toolMode).not.toBe('group');
    dispatchShieldKeyDown(new KeyboardEvent('keydown', { key: 'b' }), ctx);
    expect(toggles).toBe(1);
    expect(store.toolMode).toBe('group');
  });
});

describe('#73 solder-side view — rendering', () => {
  it('draws bottom layers on top and dims F.* (except the active routing layer)', () => {
    const store = makeStore();
    expect(copperLayerDrawOrder(store)).toEqual(['B.Cu', 'F.Cu']);
    expect(viewSideLayerAlpha(store, 'F.SilkS')).toBe(1);
    store.setViewFromBelow(true, W, H);
    expect(copperLayerDrawOrder(store)).toEqual(['F.Cu', 'B.Cu']);
    expect(graphicLayerDrawOrder(store).slice(-3)).toEqual(['B.Cu', 'B.SilkS', 'Edge.Cuts']);
    expect(viewSideLayerAlpha(store, 'F.SilkS')).toBe(FRONT_LAYER_DIM_ALPHA);
    expect(viewSideLayerAlpha(store, 'F.Cu')).toBe(FRONT_LAYER_DIM_ALPHA);
    expect(viewSideLayerAlpha(store, 'B.Cu')).toBe(1);
    expect(partSideDrawRank(store, 'bottom')).toBeGreaterThan(partSideDrawRank(store, 'top'));
    store.phase = 'route';
    store.activeLayer = 'F.Cu';
    expect(viewSideLayerAlpha(store, 'F.Cu')).toBe(1);
    expect(viewSideLayerAlpha(store, 'F.SilkS')).toBe(FRONT_LAYER_DIM_ALPHA);
  });

  it('renders the mirrored canvas without ever mirroring glyphs, and shows the hint badge', () => {
    const store = makeStore();
    store.placeNewPart('R_SMD_0805', 30000, 20000);
    store.setViewFromBelow(true, W, H);
    const calls: string[] = [];
    const scaleArgs: number[][] = [];
    const texts: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get(target, prop: string) {
        if (prop in target) return target[prop];
        if (prop === 'measureText') return (s: string) => ({ width: s.length * 6 });
        if (prop === 'scale') return (...a: number[]) => { scaleArgs.push(a); };
        if (prop === 'fillText') return (s: string) => { texts.push(s); };
        return (..._a: unknown[]) => { calls.push(prop); };
      },
      set(target, prop: string, value) { target[prop] = value; return true; }
    });
    const canvas = { clientWidth: W, clientHeight: H, width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement;
    renderShieldCanvas2D(canvas, store, { lightTheme: false });
    expect(texts.length).toBeGreaterThan(0);
    expect(calls).not.toContain('setTransform');
    expect(calls).not.toContain('transform');
    for (const a of scaleArgs) expect(a.every((v) => v > 0)).toBe(true);

    const hud = String(renderCanvasHudHtml(store, tMock));
    expect(hud).toContain('data-shield-view-below');
    expect(hud).toContain('shield.viewFromBelowBadge');
    expect(hud).toMatch(/data-act="view-below" aria-pressed="true"/);
    store.setViewFromBelow(false, W, H);
    expect(String(renderCanvasHudHtml(store, tMock))).not.toContain('data-shield-view-below');
  });
});

describe('#73 solder-side view — view only', () => {
  it('leaves the document and every fabrication export byte-identical', () => {
    const store = makeStore();
    store.placeNewPart('R_SMD_0805', 30000, 20000);
    store.execute(
      cmdAddRoute(
        [{ id: 't1', netId: 'NET_5V', layer: 'B.Cu', x1Um: 10000, y1Um: 10000, x2Um: 20000, y2Um: 10000, widthUm: 400 }],
        [],
        'Seed'
      )
    );
    const board = store.board!;
    const snapshot = (): string =>
      JSON.stringify({
        doc: store.doc,
        gerbers: generateShieldGerbers(store.doc!, board),
        drill: generateShieldExcellon(store.doc!),
        bom: generateShieldBomCsv(store.doc!),
        cpl: generateShieldCplCsv(store.doc!)
      });
    const off = snapshot();
    store.setViewFromBelow(true, W, H);
    store.fitToCanvas(W, H);
    store.zoomAt(100, 100, 1.3);
    const on = snapshot();
    expect(on).toBe(off);
    expect(JSON.stringify(store.doc)).not.toContain('mirrorAxis');
  });
});
