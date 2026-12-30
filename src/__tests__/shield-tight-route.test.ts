// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #179: The Routing Assist Says When Its Route Has Too Little Room (Status Line, Banner, Touch Bar, Preview on the Canvas & Quick Fix of the Coach)
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createShieldFromBoard, routeSingleNetAStar, runShieldDrc } from '../core/shield';
import { settingsStore } from '../store';
import type { ShieldDocument } from '../types';
import type { WorkspaceModule } from '../workspaces/types';
import { createShieldWorkspaceModule } from '../workspaces/views/shield/index';
import { getOverlayPalette } from '../workspaces/views/shield/overlay-palette';
import { drawLiveRouteAndAStar } from '../workspaces/views/shield/overlay-renderer';
import { ShieldSessionStore } from '../workspaces/views/shield/session-store';
import { circuitOf, KCOMP, padOf, placedAt, withModules, withPart } from './helpers/section-scenes';
import { derive, state } from './helpers/project-state';

/** A resistor whose first pad is on +5V. Right below the pin header the way out of that pad passes the pin D13 too closely. */
const R1 = circuitOf(KCOMP, { r1: ['resistor', { pinNets: { '1': 'NET_5V' } }] });
const withResistor = (at: { xUm: number; yUm: number }): ShieldDocument =>
  placedAt(withModules(KCOMP, createShieldFromBoard(KCOMP), [], R1), { r1: { ...at, rotationDeg: 0 } });
const tightDoc = (): ShieldDocument => withResistor({ xUm: 33_500, yUm: 11_000 });
const roomyDoc = (): ShieldDocument => withResistor({ xUm: 40_000, yUm: 30_000 });

const clearanceErrors = (doc: ShieldDocument): number => runShieldDrc(doc, KCOMP).filter((i) => i.code === 'DRC_CLEARANCE').length;

beforeEach(() => {
  Object.assign(state, { active: [], circuit: null, shield: null });
});
afterEach(() => {
  Object.assign(state, { circuit: null, shield: null });
});

describe('#179 the route itself', () => {
  const route = (doc: ShieldDocument, to: string) => {
    const [a, b] = [padOf(doc, 'R1.1'), padOf(doc, to)];
    return routeSingleNetAStar(doc, KCOMP, { netId: 'NET_5V', fromXUm: a.xUm, fromYUm: a.yUm, toXUm: b.xUm, toYUm: b.yUm });
  };

  it('names the places without enough room, and none for a route that is clear or was not found', () => {
    const tight = route(tightDoc(), 'HDR_POWER.PWR_5V');
    expect(tight).toMatchObject({ ok: true, clear: false });
    expect(tight.tight.map((h) => h.reason)).toContain('Clearance to HDR_IO_H.D13');
    for (const h of tight.tight) expect(h.actualUm).toBeLessThan(h.requiredUm);

    expect(route(roomyDoc(), 'HDR_POWER.PWR_5V')).toMatchObject({ ok: true, clear: true, tight: [] });

    const doc = roomyDoc();
    const walled = { netId: 'NET_5V', fromXUm: padOf(doc, 'R1.1').xUm, fromYUm: padOf(doc, 'R1.1').yUm, toXUm: 0, toYUm: 0, maxExpansions: 5 };
    expect(routeSingleNetAStar(doc, KCOMP, walled)).toMatchObject({ ok: false, clear: false, tight: [] });
  });
});

describe('#179 the session', () => {
  function open(doc: ShieldDocument): ShieldSessionStore {
    const store = new ShieldSessionStore();
    store.hydrateForBoard(KCOMP);
    store.execute({ label: 'Scene', apply: () => doc, undo: (d) => d });
    return store;
  }
  /** Colors and places that the live route and the preview are drawn with. */
  function drawn(store: ShieldSessionStore) {
    const lines: string[] = [];
    const circles: { x: number; y: number; color: string }[] = [];
    let at: { x: number; y: number } | null = null;
    const ctx = {
      strokeStyle: '',
      save() {}, restore() {}, setLineDash() {}, moveTo() {}, lineTo() {},
      beginPath() { at = null; },
      arc(x: number, y: number) { at = { x, y }; },
      stroke() { if (at) circles.push({ ...at, color: this.strokeStyle }); else lines.push(this.strokeStyle); }
    };
    const pal = getOverlayPalette(false);
    drawLiveRouteAndAStar(ctx as unknown as CanvasRenderingContext2D, store, pal);
    return { lines: [...new Set(lines)], circles, pal };
  }

  it('a proposal with too little room says so in the status line and is drawn in the error color, with circles', () => {
    const store = open(tightDoc());
    expect(store.runAStarAssist()).toBe(true);
    expect(store.statusMessage).toBe('A* proposed 3 seg + 0 via for +5V. Too little room: Clearance to HDR_IO_H.D13.');
    const { lines, circles, pal } = drawn(store);
    expect(lines).toEqual([pal.drcErr]);
    const pin = padOf(store.doc!, 'HDR_IO_H.D13');
    expect(circles).toContainEqual({ ...store.worldToScreenPx(pin.xUm, pin.yUm), color: pal.drcErr });

    // It is a proposal like any other, and the design rule check reports it as announced
    const before = clearanceErrors(store.doc!);
    expect(store.acceptAStarPreview()).toBe(true);
    expect(clearanceErrors(store.doc!)).toBeGreaterThan(before);
    expect(store.statusMessage).toBeNull();
  });

  it('names the tightest place of several', () => {
    const store = open(withPart(createShieldFromBoard(KCOMP), 'DIP8_Socket', { xUm: 58_500, yUm: 13_500 }, { padNets: { '1': 'NET_5V' } }));
    expect(store.runAStarAssist()).toBe(true);
    expect(store.astarPreview!.tight.map((h) => [h.reason, h.actualUm])).toEqual([['Clearance to HDR_IO_L.D4', 193], ['Clearance to HDR_IO_L.D3', 35]]);
    expect(store.statusMessage).toContain('Too little room: Clearance to HDR_IO_L.D3.');
  });

  it('a good proposal looks and reads as before', () => {
    const store = open(roomyDoc());
    expect(store.runAStarAssist()).toBe(true);
    expect(store.astarPreview!.tight).toEqual([]);
    expect(store.statusMessage).toMatch(/^A\* proposed \d+ seg \+ \d+ via for \+5V\.$/);
    const { lines, circles, pal } = drawn(store);
    expect(lines).toEqual([pal.astarGhost]);
    expect(circles.filter((c) => c.color !== pal.astarGhost)).toEqual([]);
  });

  it('a route drawn by hand keeps its circles', () => {
    const store = open(tightDoc());
    store.kneeMode = 'free';
    const [from, past] = [padOf(store.doc!, 'R1.1'), padOf(store.doc!, 'HDR_IO_H.D13')];
    expect(store.startOrAdvanceRoute(from.xUm, from.yUm)).toBe(true);
    store.updateRouteDraftCursor(past.xUm, past.yUm - 3_000, false);
    expect(store.routeDraft!.clearance!.ok).toBe(false);
    const { circles, pal } = drawn(store);
    expect(circles).toHaveLength(Math.min(6, store.routeDraft!.clearance!.violations.length));
    expect(circles.every((c) => c.color === pal.drcErr)).toBe(true);
  });

  it('the quick fix of the coach routes at once, and says it afterwards', () => {
    const connect = (doc: ShieldDocument): string | null => {
      const store = open(doc);
      const airwire = store.preflight!.connectivity.airwires.find((w) => w.netId === 'NET_5V')!;
      store.applyCoachFix({ kind: 'route-airwire', airwireId: airwire.id, label: 'Connect' });
      expect(store.doc!.traces.length).toBeGreaterThan(0);
      const message = store.statusMessage;
      return message;
    };
    expect(connect(tightDoc())).toBe('A* connected +5V. Too little room: Clearance to HDR_IO_H.D13.');
    expect(connect(roomyDoc())).toBeNull();
  });
});

describe('#179 the workspace', () => {
  const originalWidth = window.innerWidth;
  const setWidth = (value: number): void => { Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value }); };
  const q = (sel: string): HTMLElement | null => document.querySelector<HTMLElement>(sel);
  let mod: WorkspaceModule;

  function propose(doc: ShieldDocument, width: number): void {
    document.body.innerHTML = '<div id="host"></div>';
    settingsStore.applyPreset('professional');
    setWidth(width);
    Object.assign(state, { circuit: R1, shield: doc });
    mod = createShieldWorkspaceModule();
    mod.mount(q('#host')!, {
      getDerived: () => ({ ...derive(), board: KCOMP }),
      getActiveNodeId: () => 'main',
      switchWorkspace: async (id) => id,
      openHardwareCodeTab: vi.fn(),
      setSection: vi.fn(),
      t: (key) => key
    });
    mod.onViewportChange!({ size: width < 600 ? 'compact' : 'expanded' });
    if (width < 1024) mod.onSectionChange!('board');
    q('[data-shield-phase="route"]')!.click();
    if (width < 1024) q('[data-shield-sheet="options"]')!.click();
    q('[data-act="astar"]')!.click();
  }
  afterEach(() => {
    mod.unmount();
    settingsStore.applyPreset('beginner');
  });
  afterAll(() => setWidth(originalWidth));

  it('the banner warns above the buttons, only for a route with too little room', () => {
    propose(tightDoc(), 1440);
    const banner = q('.shield-astar-banner')!;
    expect(banner.classList.contains('is-tight')).toBe(true);
    expect(q('.shield-astar-tight')!.textContent).toBe('⚠ shield.astarTight');
    expect([...banner.children].map((c) => c.className)).toEqual(['shield-astar-text', 'shield-astar-tight', 'shield-prop-actions']);
    expect(q('[data-shield-hud-stats]')!.textContent).toContain('Too little room');
    mod.unmount();

    propose(roomyDoc(), 1440);
    expect(q('.shield-astar-banner')!.classList.contains('is-tight')).toBe(false);
    expect(q('.shield-astar-tight')).toBeNull();
  });

  it('the touch bar warns in the place of the numbers', () => {
    propose(tightDoc(), 390);
    expect(q('.shield-touch-text strong')!.textContent).toBe('A* · +5V');
    expect(q('.shield-touch-text span')!.textContent).toBe('⚠ shield.astarTight');
    mod.unmount();

    propose(roomyDoc(), 390);
    expect(q('.shield-touch-text span')!.textContent).toMatch(/^\d+ seg · \d+ via$/);
  });
});
