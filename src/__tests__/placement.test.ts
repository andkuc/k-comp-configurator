// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #70 Click-to-Place for modules: ghost geometry, session state machine, commit / cancel / undo semantics.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBoardGeometry, setActiveBoard } from '../boards';
import { CATALOG } from '../catalog';
import { state, getActiveOnboardDefs } from '../core/state';
import { GRID_SNAP } from '../core/constants';
import { projectStore } from '../store';
import { appBus } from '../store/bus';
import { initI18n } from '../i18n';
import { addComponent, getCompDef, getDisplayLabel, planModulePlacement } from '../core/hardware';
import { resolveGhostPlacement, rotatedRectBounds } from '../ui/workbench/placement/geometry';
import {
  bindPlacementSession,
  cancelPlacement,
  getPlacementSnapshot,
  isPlacementActive,
  movePlacement,
  placeGhost,
  requestPlacement,
  rotatePlacement
} from '../ui/workbench/placement/session';
import { bindGlobalShortcuts } from '../ui/shortcuts';

const BOARD = { minX: 400, minY: 150, maxX: 900, maxY: 550 };
const SLOT = { x: 18, y: 18, w: 278, h: 193 };

describe('#70 resolveGhostPlacement()', () => {
  const base = { size: { w: SLOT.w, h: SLOT.h }, rotation: 0, slot: SLOT, board: BOARD, others: [], gridSnap: 12 };

  it('snaps into the suggested slot within 40 units and keeps it auto-docked (customPos null)', () => {
    const near = resolveGhostPlacement({ ...base, pointer: { x: SLOT.x + SLOT.w / 2 + 30, y: SLOT.y + SLOT.h / 2 - 20 } });
    expect(near.snapped).toBe(true);
    expect(near.customPos).toBeNull();
    expect(near.box).toEqual(SLOT);
    expect(resolveGhostPlacement({ ...base, pointer: null }).snapped).toBe(true);
  });

  it('places freely on the 12-unit grid outside the slot, exactly with Alt (no grid)', () => {
    const free = resolveGhostPlacement({ ...base, pointer: { x: 1100, y: 420 } });
    expect(free.snapped).toBe(false);
    expect(free.customPos).toEqual({ x: Math.round((1100 - 139) / 12) * 12, y: Math.round((420 - 96.5) / 12) * 12, w: 278, h: 193 });
    const exact = resolveGhostPlacement({ ...base, gridSnap: null, pointer: { x: 1100, y: 420 } });
    expect(exact.customPos).toEqual({ x: 961, y: 324, w: 278, h: 193 });
  });

  it('blocks the board outline (also with a rotated card edge) but never the suggested slot', () => {
    expect(resolveGhostPlacement({ ...base, pointer: { x: 650, y: 350 } }).blocked).toBe(true);
    // Unrotated, the card ends left of the board; rotated by 90° its 193-wide footprint still fits, by 0° it touches.
    const edge = { ...base, gridSnap: null, pointer: { x: 400 - 120, y: 350 } };
    expect(resolveGhostPlacement(edge).blocked).toBe(true);
    expect(resolveGhostPlacement({ ...edge, rotation: 90 }).blocked).toBe(false);
    const slotOnBoard = { ...SLOT, x: 390 };
    expect(resolveGhostPlacement({ ...base, slot: slotOnBoard, pointer: null }).blocked).toBe(false);
  });

  it('flags overlapping cards (allowed) outside the slot only', () => {
    const others = [{ minX: 1000, minY: 300, maxX: 1278, maxY: 493 }];
    expect(resolveGhostPlacement({ ...base, others, pointer: { x: 1100, y: 420 } }).overlaps).toBe(true);
    expect(resolveGhostPlacement({ ...base, others, pointer: { x: 1100, y: 900 } }).overlaps).toBe(false);
  });

  it('computes rotated bounds around the card centre', () => {
    expect(rotatedRectBounds({ x: 0, y: 0, w: 200, h: 100 }, 90)).toEqual({ minX: 50, minY: -50, maxX: 150, maxY: 150 });
  });
});

function resetWorkbench(): void {
  initI18n();
  setActiveBoard('kcomp-v2');
  state.boardId = 'kcomp-v2';
  state.codeProfile = 'board-driver-cpp';
  state.catalog = CATALOG;
  state.active = [];
  state.placedEntries = [];
  state.breadboardRails = [];
  state.codeBlocks = [];
  state.powerRailMode = 'smart';
  state.focusedId = null;
  state.nextInst = 1;
  state.snapToGrid = true;
  state.onboardVariants = {};
  state.onboard = {};
  state.shield = null;
  for (const ob of getActiveOnboardDefs()) state.onboard[ob.id] = false;
  state.onboard.onboard_wireless = false;
  state.svgCache.clear();
  for (const comp of CATALOG.components) {
    state.svgCache.set(comp.svgFile, document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
  }
  projectStore.reset();
}

function loadAppShell(): void {
  const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf-8');
  document.body.innerHTML = html.slice(html.indexOf('<body'), html.lastIndexOf('</body>')).replace(/^<body[^>]*>/, '');
}

function boardCentre(): { x: number; y: number } {
  const g = getBoardGeometry();
  return { x: (g.left + g.right) / 2, y: (g.top + g.bottom) / 2 };
}

/** A free canvas spot right of the board, away from the docked columns. */
function freeSpot(): { x: number; y: number } {
  const g = getBoardGeometry();
  return { x: g.right + 400, y: g.top + 120 };
}

describe('#70 placement session (modules)', () => {
  let unbind: () => void = () => {};
  let events: string[] = [];

  beforeEach(() => {
    resetWorkbench();
    loadAppShell();
    unbind = bindPlacementSession();
    events = [];
    const realEmit = appBus.emit.bind(appBus);
    vi.spyOn(appBus, 'emit').mockImplementation(((name: string, payload: unknown) => {
      events.push(name);
      return (realEmit as (n: string, p: unknown) => void)(name, payload);
    }) as never);
  });

  afterEach(() => {
    cancelPlacement();
    unbind();
    vi.restoreAllMocks();
  });

  const historyPushes = (): number => events.filter((e) => e === 'history:push').length;
  const layer = (): Element => document.getElementById('placementLayer')!;
  const hint = (): HTMLElement => document.getElementById('placementHint')!;

  it('starts positioning without touching the design: ghost, suggested slot, preview wires and hint', async () => {
    await requestPlacement({ id: 'bmp280' });
    expect(isPlacementActive()).toBe(true);
    expect(state.active).toEqual([]);
    expect(state.nextInst).toBe(1);
    expect(historyPushes()).toBe(0);

    expect(layer().querySelector('[data-placement-kind] .comp-card-svg')).not.toBeNull();
    expect(layer().querySelector('[data-placement-kind] .comp-quick-btn, [data-placement-kind] .comp-rotate-handle')).toBeNull();
    expect(layer().querySelector('[data-ghost="slot"]')).not.toBeNull();
    const planned = planModulePlacement('bmp280');
    const wired = planned.draft ? Object.values(planned.draft.pinMap).filter(Boolean).length : 0;
    expect(layer().querySelectorAll('[data-ghost="wire"]').length).toBe(wired);
    expect(layer().querySelector('[data-placement-kind]')?.getAttribute('data-state')).toBe('slot');

    expect(hint().classList.contains('hidden')).toBe(false);
    expect(hint().textContent).toContain(getDisplayLabel(getCompDef('bmp280')));
    expect(document.body.classList.contains('is-placing')).toBe(true);
  });

  it('cancels without a trace (Esc via the global shortcuts, then ✕)', async () => {
    bindGlobalShortcuts({
      closeInfoModal: () => {}, closeSettingsModal: () => {}, setHoveredNet: () => {}, setHwHover: () => {},
      recomputeAndRender: () => {}, quickRotateComponent: () => {}
    });
    await requestPlacement({ id: 'bmp280' });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(isPlacementActive()).toBe(false);
    expect(layer().innerHTML).toBe('');
    expect(hint().classList.contains('hidden')).toBe(true);
    expect(document.body.classList.contains('is-placing')).toBe(false);

    await requestPlacement({ id: 'sg90-180' });
    (document.getElementById('btnPlacementCancel') as HTMLButtonElement).click();
    expect(isPlacementActive()).toBe(false);
    expect(state.active).toEqual([]);
    expect(historyPushes()).toBe(0);
  });

  it('commits in the suggested slot as auto-docked (customPos null) with one undo step and the planned pins', async () => {
    const planned = planModulePlacement('bmp280');
    await requestPlacement({ id: 'bmp280' });
    expect(placeGhost(null)).toBe('placed');
    expect(isPlacementActive()).toBe(false);
    expect(state.active).toHaveLength(1);
    const inst = state.active[0];
    expect(inst.customPos).toBeNull();
    expect(inst.rotation).toBe(0);
    expect(inst.pinMap).toEqual(planned.draft?.pinMap);
    expect(state.focusedId).toBe(inst.instanceId);
    expect(historyPushes()).toBe(1);
    expect(layer().innerHTML).toBe('');
  });

  it('commits a free grid position with the R rotation; Alt places exactly', async () => {
    await requestPlacement({ id: 'sg90-180' });
    rotatePlacement(90);
    const spot = freeSpot();
    movePlacement(spot);
    expect(getPlacementSnapshot()?.placement.snapped).toBe(false);
    expect(placeGhost(spot)).toBe('placed');
    const inst = state.active[0];
    expect(inst.rotation).toBe(90);
    expect(inst.customPos).not.toBeNull();
    expect(inst.customPos!.x % GRID_SNAP).toBe(0);
    expect(inst.customPos!.y % GRID_SNAP).toBe(0);

    await requestPlacement({ id: 'ir-rx' });
    expect(placeGhost({ x: spot.x + 5, y: spot.y + 333 }, true)).toBe('placed');
    const free = state.active[1].customPos!;
    expect(free.x).toBe(Math.round(spot.x + 5 - Number(free.w) / 2));
    expect(free.y).toBe(Math.round(spot.y + 333 - Number(free.h) / 2));
    expect(historyPushes()).toBe(2);
  });

  it('ignores a click on the board (red ghost) and keeps positioning', async () => {
    await requestPlacement({ id: 'bmp280' });
    expect(placeGhost(boardCentre())).toBe('blocked');
    expect(isPlacementActive()).toBe(true);
    expect(state.active).toEqual([]);
    expect(layer().querySelector('[data-placement-kind]')?.getAttribute('data-state')).toBe('blocked');
    expect(hint().dataset.tone).toBe('blocked');
    expect(historyPushes()).toBe(0);
  });

  it('toggles off on the same item, switches on another, and Enter (repeatConfirms) places', async () => {
    await requestPlacement({ id: 'bmp280' });
    await requestPlacement({ id: 'bmp280' });
    expect(isPlacementActive()).toBe(false);

    await requestPlacement({ id: 'bmp280' });
    await requestPlacement({ id: 'sg90-180' });
    expect(getPlacementSnapshot()?.id).toBe('sg90-180');
    await requestPlacement({ id: 'sg90-180', repeatConfirms: true });
    expect(isPlacementActive()).toBe(false);
    expect(state.active.map((a) => a.compId)).toEqual(['sg90-180']);
  });

  it('Shift+click (quick) adds immediately as before; a maxed module shows the toast instead of a ghost', async () => {
    await requestPlacement({ id: 'aht10', quick: true });
    expect(isPlacementActive()).toBe(false);
    expect(state.active.map((a) => a.compId)).toEqual(['aht10']);
    expect(state.active[0].customPos).toBeNull();

    events = [];
    await requestPlacement({ id: 'aht10' });
    expect(isPlacementActive()).toBe(false);
    expect(state.active).toHaveLength(1);
    expect(events).toContain('ui:toast');
  });

  it('starts through the bus, cancels on design:replaced and re-plans after a design change', async () => {
    appBus.emit('placement:request', { id: 'bmp280' });
    await vi.waitFor(() => expect(isPlacementActive()).toBe(true));
    const slotBefore = getPlacementSnapshot()!.placement.box;

    await addComponent('bmi160', { skipUndo: true });
    appBus.emit('workspace:recompute');
    expect(isPlacementActive()).toBe(true);
    expect(getPlacementSnapshot()!.placement.box).not.toEqual(slotBefore);

    appBus.emit('design:replaced');
    expect(isPlacementActive()).toBe(false);
  });
});
