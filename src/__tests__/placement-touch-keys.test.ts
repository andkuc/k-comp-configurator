// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #72 Click-to-Place with touch and keyboard: start positions, one-finger drag vs. pan vs. pinch, ✓ / ✕ hint bar,
// arrow-key nudging, Enter (repeat: next grid position), focus hand-over, aria-live texts and the mobile board view.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBoardGeometry, setActiveBoard } from '../boards';
import { CATALOG } from '../catalog';
import { GRID_SNAP } from '../core/constants';
import { pushUndoState } from '../core/persistence';
import { getActiveOnboardDefs, state } from '../core/state';
import { getCompDef, getDisplayLabel } from '../core/hardware';
import { initI18n, t } from '../i18n';
import { deriveWorkspace, projectStore, settingsStore } from '../store';
import { appBus } from '../store/bus';
import { syncHardwareCircuitUi } from '../ui/circuit-bridge';
import { isLayerOpen, openDialog } from '../ui/layout/dialog';
import { bindGlobalShortcuts } from '../ui/shortcuts';
import { bindViewportAndDragEvents } from '../ui/workbench/events';
import { getVisibleCanvasCentre } from '../ui/workbench/layout';
import { boundsIntersect, freeStartPoint, nextRepeatPoint, rotatedRectBounds, stepOffBoard } from '../ui/workbench/placement/geometry';
import { placementInputFor, trackPlacementInput } from '../ui/workbench/placement/input';
import {
  beginPlacementDrag,
  bindPlacementSession,
  cancelPlacement,
  dragPlacement,
  endPlacementDrag,
  getPlacementSnapshot,
  hitsPlacementGhost,
  isPlacementActive,
  movePlacement,
  requestPlacement
} from '../ui/workbench/placement/session';

const BOARD = { minX: 400, minY: 150, maxX: 900, maxY: 550 };

describe('#72 start and repeat positions without a pointer', () => {
  it('keeps a free view centre and moves a centre on the board to the nearer side', () => {
    const size = { w: 80, h: 40 };
    expect(freeStartPoint({ x: 1200, y: 300 }, size, 0, BOARD)).toEqual({ x: 1200, y: 300 });
    const left = freeStartPoint({ x: 600, y: 300 }, size, 0, BOARD);
    expect(left).toEqual({ x: 400 - 24 - 40, y: 300 });
    const right = freeStartPoint({ x: 760, y: 300 }, size, 0, BOARD);
    expect(right).toEqual({ x: 900 + 24 + 40, y: 300 });
    // Rotated by 90° the footprint is 40 wide.
    expect(freeStartPoint({ x: 600, y: 300 }, size, 90, BOARD).x).toBe(400 - 24 - 20);
    const box = { x: left.x - 40, y: 280, w: 80, h: 40 };
    expect(boundsIntersect(rotatedRectBounds(box, 0), BOARD)).toBe(false);
  });

  it('advances one footprint plus a grid step across the narrow side, or the other way when it would touch the board', () => {
    const box = { x: 1200, y: 120, w: 60, h: 30 };
    // Lying: one row down, 30 high + 12 → 48 (whole steps).
    expect(nextRepeatPoint(box, 0, 12, BOARD)).toEqual({ x: 1230, y: 135 + 48 });
    // Standing (rotated): sideways, away from the board (right of it → right), 30 wide + 12 → 48.
    expect(nextRepeatPoint(box, 90, 12, BOARD)).toEqual({ x: 1230 + 48, y: 135 });
    // Standing left of the board: further left.
    expect(nextRepeatPoint({ ...box, x: 200 }, 90, 12, BOARD)).toEqual({ x: 230 - 48, y: 135 });
    // Above the left half of the board, the next row down would touch it: step left (away from the board centre).
    const nearBoard = { x: 420, y: 80, w: 60, h: 30 };
    expect(nextRepeatPoint(nearBoard, 0, 12, BOARD)).toEqual({ x: 450 - 72, y: 95 });
    expect(nextRepeatPoint({ ...nearBoard, x: 820 }, 0, 12, BOARD)).toEqual({ x: 850 + 72, y: 95 });
  });
});

describe('#95 a turn next to the board', () => {
  it('steps off by the shortest way, and stays where it is free', () => {
    const off = (x: number, y: number): { x: number; y: number } => stepOffBoard({ x: x - 40, y: y - 20, w: 80, h: 40 }, 0, BOARD);
    expect(off(910, 300)).toEqual({ x: 900 + 24 + 40, y: 300 });
    expect(off(390, 300)).toEqual({ x: 400 - 24 - 40, y: 300 });
    expect(off(650, 140)).toEqual({ x: 650, y: 150 - 24 - 20 });
    expect(off(650, 560)).toEqual({ x: 650, y: 550 + 24 + 20 });
    expect(off(1200, 300)).toEqual({ x: 1200, y: 300 });
  });
});

describe('#72 input kind of an activation', () => {
  beforeAll(() => trackPlacementInput());

  const pointerDown = (pointerType: string): void => {
    const ev = new MouseEvent('pointerdown', { bubbles: true });
    Object.defineProperty(ev, 'pointerType', { value: pointerType });
    document.body.dispatchEvent(ev);
  };

  it('tells keyboard, touch and mouse apart', () => {
    expect(placementInputFor(new KeyboardEvent('keydown', { key: 'Enter' }))).toBe('keyboard');
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(placementInputFor(new MouseEvent('click', { detail: 0 }))).toBe('keyboard');
    // The key press is used up: a later scripted click is no keyboard activation.
    expect(placementInputFor(new MouseEvent('click', { detail: 0 }))).toBe('pointer');
    // Other keys (Esc, R, arrows) never turn a click into a keyboard one.
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(placementInputFor(new MouseEvent('click', { detail: 0 }))).toBe('pointer');
    pointerDown('touch');
    expect(placementInputFor(new MouseEvent('click', { detail: 1 }))).toBe('touch');
    pointerDown('mouse');
    expect(placementInputFor(new MouseEvent('click', { detail: 1 }))).toBe('pointer');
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
  state.circuit = null;
  state.shield = null;
  state.powerRailMode = 'smart';
  state.focusedId = null;
  state.nextInst = 1;
  state.snapToGrid = true;
  state.undoStack = [];
  state.redoStack = [];
  state.onboardVariants = {};
  state.onboard = {};
  state.vb = { x: 0, y: 0, w: 1600, h: 900 };
  state.touchPointers.clear();
  state.pinch = null;
  state.panning = null;
  for (const ob of getActiveOnboardDefs()) state.onboard[ob.id] = false;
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

const hint = (): HTMLElement => document.getElementById('placementHint')!;
const hintText = (): string => hint().querySelector('.placement-hint-text')!.textContent || '';
const confirmBtn = (): HTMLButtonElement => document.getElementById('btnPlacementConfirm') as HTMLButtonElement;
const rotateBtn = (): HTMLButtonElement => document.getElementById('btnPlacementRotate') as HTMLButtonElement;
const cancelBtn = (): HTMLButtonElement => document.getElementById('btnPlacementCancel') as HTMLButtonElement;
const key = (k: string, extra: KeyboardEventInit = {}): void => {
  (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...extra }));
};
const centreOf = (box: { x: number; y: number; w: number; h: number }) => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 });

/** A free canvas spot right of the board, away from the docked columns. */
function freeSpot(): { x: number; y: number } {
  const g = getBoardGeometry();
  return { x: g.right + 400, y: g.top + 120 };
}

function boardCentre(): { x: number; y: number } {
  const g = getBoardGeometry();
  return { x: (g.left + g.right) / 2, y: (g.top + g.bottom) / 2 };
}

let shortcutsBound = false;
function bindShortcutsOnce(): void {
  if (shortcutsBound) return;
  shortcutsBound = true;
  bindGlobalShortcuts({
    closeInfoModal: () => {}, closeSettingsModal: () => {}, setHoveredNet: () => {}, setHwHover: () => {},
    recomputeAndRender: () => {}, quickRotateComponent: () => {}
  });
}

describe('#72 placement session (modules, touch & keyboard)', () => {
  let unbind: () => void = () => {};
  let events: Array<{ name: string; payload: unknown }> = [];

  beforeEach(() => {
    resetWorkbench();
    loadAppShell();
    bindShortcutsOnce();
    unbind = bindPlacementSession();
    events = [];
    const realEmit = appBus.emit.bind(appBus);
    vi.spyOn(appBus, 'emit').mockImplementation(((name: string, payload: unknown) => {
      events.push({ name, payload });
      return (realEmit as (n: string, p: unknown) => void)(name, payload);
    }) as never);
  });

  afterEach(() => {
    cancelPlacement();
    unbind();
    vi.restoreAllMocks();
  });

  const historyPushes = (): number => events.filter((e) => e.name === 'history:push').length;

  it('touch: ghost at the suggested slot with ✓ Place / ✕ Cancel and the touch hint; a tap elsewhere is no drag', async () => {
    await requestPlacement({ id: 'bmp280', input: 'touch' });
    const snap = getPlacementSnapshot()!;
    expect(snap.input).toBe('touch');
    expect(snap.placement.snapped).toBe(true);
    expect(confirmBtn().classList.contains('hidden')).toBe(false);
    expect(confirmBtn().textContent).toBe(`✓ ${t('placement.confirm')}`);
    expect(cancelBtn().textContent).toBe(`✕ ${t('placement.cancelShort')}`);
    expect(hint().classList.contains('is-touch')).toBe(true);
    expect(hintText()).toBe(t('placement.hintTouchSlot', { name: getDisplayLabel(getCompDef('bmp280')) }));
    // No pointer to follow back: the ghost never hides (pointer leave, window blur).
    movePlacement(null);
    expect(getPlacementSnapshot()!.visible).toBe(true);
    expect(beginPlacementDrag(freeSpot())).toBe(false);
    expect(state.active).toEqual([]);
  });

  it('touch: one-finger drag moves the ghost without a jump, ✓ commits once with the free position', async () => {
    await requestPlacement({ id: 'bmp280', input: 'touch' });
    const slot = getPlacementSnapshot()!.placement.box;
    const grabAt = { x: slot.x + 20, y: slot.y + 30 };
    expect(hitsPlacementGhost(grabAt)).toBe(true);
    expect(beginPlacementDrag(grabAt)).toBe(true);
    dragPlacement(grabAt);
    expect(getPlacementSnapshot()!.placement.box).toEqual(slot);
    const spot = freeSpot();
    dragPlacement({ x: spot.x + 20 - slot.w / 2, y: spot.y + 30 - slot.h / 2 });
    endPlacementDrag();
    const moved = getPlacementSnapshot()!.placement;
    expect(moved.snapped).toBe(false);
    expect(Math.abs(centreOf(moved.box).x - spot.x)).toBeLessThanOrEqual(GRID_SNAP / 2);

    confirmBtn().click();
    expect(isPlacementActive()).toBe(false);
    expect(state.active).toHaveLength(1);
    expect(state.active[0].customPos).toEqual(moved.customPos);
    expect(historyPushes()).toBe(1);
  });

  it('touch: ↻ turns the ghost by 90° per tap and keeps it open; mouse and keyboard have right-click and R (#95)', async () => {
    await requestPlacement({ id: 'bmp280', input: 'touch' });
    expect(rotateBtn().classList.contains('hidden')).toBe(false);
    expect(rotateBtn().getAttribute('aria-label')).toBe(t('placement.rotate'));
    const start = getPlacementSnapshot()!.rotation;
    rotateBtn().click();
    expect(getPlacementSnapshot()!.rotation).toBe((start + 90) % 360);
    expect(isPlacementActive()).toBe(true);
    expect(state.active).toEqual([]);
    confirmBtn().click();
    expect(state.active[0].rotation || 0).toBe((start + 90) % 360);
    expect(rotateBtn().classList.contains('hidden')).toBe(true);
    for (const input of ['pointer', 'keyboard'] as const) {
      await requestPlacement({ id: 'dht11', input });
      expect(rotateBtn().classList.contains('hidden'), input).toBe(true);
      cancelPlacement();
    }
  });

  it('touch: on the board ✓ is disabled and nothing is placed; ✕ cancels without a trace', async () => {
    await requestPlacement({ id: 'bmp280', input: 'touch' });
    const slot = getPlacementSnapshot()!.placement.box;
    beginPlacementDrag(centreOf(slot));
    dragPlacement(boardCentre());
    expect(getPlacementSnapshot()!.placement.blocked).toBe(true);
    expect(confirmBtn().disabled).toBe(true);
    confirmBtn().click();
    expect(isPlacementActive()).toBe(true);
    cancelBtn().click();
    expect(isPlacementActive()).toBe(false);
    expect(state.active).toEqual([]);
    expect(historyPushes()).toBe(0);
  });

  it('mobile: asks for the board before the ghost, then offers the jump to the inspector', async () => {
    await requestPlacement({ id: 'bmp280', input: 'touch', mobile: true });
    expect(isPlacementActive()).toBe(true);
    expect(events.filter((e) => e.name === 'ui:showBoard')).toHaveLength(1);
    expect(events.filter((e) => e.name === 'ui:setMobileView'), 'the layout decides whether that takes a switch (#92)').toEqual([]);
    confirmBtn().click();
    const toast = events.filter((e) => e.name === 'ui:toast').pop()?.payload as { msg: string; opts: { actionLabel: string; onAction: () => void } };
    expect(toast.msg).toBe(t('placement.placedMobile', { name: getDisplayLabel(getCompDef('bmp280')) }));
    expect(toast.opts.actionLabel).toBe(t('placement.openSettings'));
    toast.opts.onAction();
    expect(events.filter((e) => e.name === 'ui:setMobileView').pop()?.payload).toEqual({ view: 'wiring' });
  });

  it('keyboard: focus on the hint bar, arrows move by one grid step (Shift: 5), back onto the slot snaps exactly', async () => {
    await requestPlacement({ id: 'bmp280', input: 'keyboard' });
    expect(document.activeElement).toBe(hint());
    const slot = getPlacementSnapshot()!.placement.box;
    expect(hintText()).toBe(t('placement.hintKeysSlot', { name: getDisplayLabel(getCompDef('bmp280')) }));
    expect(confirmBtn().classList.contains('hidden')).toBe(true);

    key('ArrowRight');
    const one = getPlacementSnapshot()!.placement;
    expect(one.snapped).toBe(false);
    expect(Math.abs(one.box.x - slot.x - GRID_SNAP)).toBeLessThanOrEqual(GRID_SNAP / 2);
    key('ArrowLeft');
    expect(getPlacementSnapshot()!.placement.snapped).toBe(true);
    key('ArrowDown', { shiftKey: true });
    const five = getPlacementSnapshot()!.placement;
    expect(five.box.x).toBe(one.box.x - GRID_SNAP);
    expect(Math.abs(five.box.y - slot.y - 5 * GRID_SNAP)).toBeLessThanOrEqual(GRID_SNAP / 2);
    key('ArrowUp', { shiftKey: true });
    expect(getPlacementSnapshot()!.placement.snapped).toBe(true);
    expect(state.active).toEqual([]);
  });

  it('keyboard: Enter places and hands focus to the new inspector card; Esc hands it back to the catalog item', async () => {
    const item = document.createElement('div');
    item.className = 'cat-item';
    item.dataset.add = 'bmp280';
    item.tabIndex = 0;
    document.getElementById('catalogList')!.appendChild(item);
    item.focus();
    await requestPlacement({ id: 'bmp280', input: 'keyboard' });
    key('Escape');
    expect(isPlacementActive()).toBe(false);
    expect(document.activeElement).toBe(item);

    // The catalog re-rendered in between: focus finds the item again by its id.
    await requestPlacement({ id: 'bmp280', input: 'keyboard' });
    item.remove();
    const again = item.cloneNode() as HTMLElement;
    document.getElementById('catalogList')!.appendChild(again);
    cancelBtn().click();
    expect(document.activeElement).toBe(again);

    await requestPlacement({ id: 'bmp280', input: 'keyboard' });
    key('ArrowRight');
    key('Enter');
    expect(isPlacementActive()).toBe(false);
    expect(state.active).toHaveLength(1);
    expect(state.active[0].customPos).not.toBeNull();
    const card = document.createElement('div');
    card.className = 'comp-card';
    card.dataset.cardHover = state.active[0].instanceId;
    document.body.appendChild(card);
    await vi.waitFor(() => expect(document.activeElement).toBe(card));
  });

  it('keyboard: arrows, R and Enter leave the ghost behind an open dialog alone, Esc still ends the placement first (#133)', async () => {
    await requestPlacement({ id: 'bmp280', input: 'keyboard' });
    const before = JSON.stringify(getPlacementSnapshot());
    openDialog(document.getElementById('aboutModal'), document.getElementById('aboutModalBody'));
    for (const k of ['ArrowRight', 'ArrowDown', 'r', 'Enter']) key(k);
    expect(JSON.stringify(getPlacementSnapshot())).toBe(before);
    expect(state.active).toEqual([]);
    key('Escape');
    expect([isPlacementActive(), isLayerOpen()]).toEqual([false, true]);
    key('Escape');
    expect(isLayerOpen()).toBe(false);
  });
});

describe('#72 placement session (discrete parts, touch & keyboard repeat)', () => {
  const offs: Array<() => void> = [];

  beforeEach(async () => {
    resetWorkbench();
    loadAppShell();
    bindShortcutsOnce();
    settingsStore.applyPreset('professional');
    offs.push(bindPlacementSession());
    offs.push(appBus.on('history:push', () => pushUndoState()));
    offs.push(appBus.on('workspace:recompute', () => { void syncHardwareCircuitUi(deriveWorkspace()); }));
    await syncHardwareCircuitUi(deriveWorkspace());
    document.querySelector<HTMLElement>('[data-cat-src="circuit"]')!.click();
  });

  afterEach(() => {
    cancelPlacement();
    while (offs.length) offs.pop()!();
    settingsStore.applyPreset('beginner');
    state.circuit = null;
    vi.restoreAllMocks();
  });

  const parts = () => state.circuit?.parts || [];

  it('keyboard: starts beside the board near the view centre; Enter places and puts the next (standing) ghost beside it', async () => {
    const paletteBtn = document.querySelector<HTMLElement>('#circuitCatalogPanel [data-hw-add-part="resistor"]')!;
    paletteBtn.focus();
    await requestPlacement({ kind: 'discrete', id: 'resistor', input: 'keyboard' });
    const start = getPlacementSnapshot()!;
    expect(start.placement.blocked).toBe(false);
    expect(Math.abs(centreOf(start.placement.box).y - getVisibleCanvasCentre().y)).toBeLessThanOrEqual(GRID_SNAP / 2);
    expect(document.activeElement).toBe(hint());
    expect(hintText()).toBe(t('placement.hintKeysRepeat', { name: 'R1', count: 0 }));

    key('Enter');
    key('Enter');
    expect(parts().map((p) => p.refDes)).toEqual(['R1', 'R2']);
    // Resistors start standing (90°): the next one goes sideways, one footprint (52) + a grid step → 72 units.
    const [r1, r2] = parts().map((p) => p.workbenchPos!);
    expect(r2.y).toBe(r1.y);
    expect(Math.abs(r2.x - r1.x)).toBe(72);
    expect(hintText()).toBe(t('placement.hintKeysRepeat', { name: 'R3', count: 2 }));
    const next = getPlacementSnapshot()!.placement.box;
    expect(next.x).toBe(r2.x + (r2.x - r1.x));

    key('Escape');
    expect(isPlacementActive()).toBe(false);
    expect(parts()).toHaveLength(2);
    expect(document.activeElement?.getAttribute('data-hw-add-part')).toBe('resistor');
  });

  it('touch: ↻ on the ghost beside the board never ends in a locked ✓ (#95)', async () => {
    await requestPlacement({ kind: 'discrete', id: 'resistor', input: 'touch' });
    const start = getPlacementSnapshot()!;
    expect([start.rotation, start.placement.blocked]).toEqual([90, false]); // standing next to the board
    for (const rotation of [180, 270, 0]) {
      rotateBtn().click();
      const turned = getPlacementSnapshot()!;
      expect([turned.rotation, turned.placement.blocked]).toEqual([rotation, false]);
      expect(confirmBtn().disabled).toBe(false);
    }
    confirmBtn().click();
    expect(parts().map((p) => p.rotation || 0)).toEqual([0]);
  });

  it('touch: ✓ places and keeps the mode open, ✕ Done ends it', async () => {
    await requestPlacement({ kind: 'discrete', id: 'resistor', input: 'touch' });
    expect(cancelBtn().textContent).toBe(`✕ ${t('placement.done')}`);
    confirmBtn().click();
    confirmBtn().click();
    expect(parts()).toHaveLength(2);
    expect(isPlacementActive()).toBe(true);
    expect(hintText()).toBe(t('placement.hintTouchRepeat', { name: 'R3', count: 2 }));
    cancelBtn().click();
    expect(isPlacementActive()).toBe(false);
    expect(parts()).toHaveLength(2);
  });
});

describe('#72 canvas touch routing (events.ts)', () => {
  let svg: SVGSVGElement;

  /** 1 CSS px = 1 SVG unit with the view box at 0,0, so client and SVG master coordinates coincide. */
  const touch = (type: string, id: number, pt: { x: number; y: number }): void => {
    const ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: pt.x, clientY: pt.y });
    Object.defineProperty(ev, 'pointerType', { value: 'touch' });
    Object.defineProperty(ev, 'pointerId', { value: id });
    (type === 'pointerdown' ? svg : window).dispatchEvent(ev);
  };

  beforeAll(() => {
    resetWorkbench();
    loadAppShell();
    svg = document.getElementById('masterSvg') as unknown as SVGSVGElement;
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, right: 1600, bottom: 900, width: 1600, height: 900, x: 0, y: 0, toJSON: () => ({}) });
    bindViewportAndDragEvents();
  });

  beforeEach(() => {
    state.vb = { x: 0, y: 0, w: 1600, h: 900 };
    state.active = [];
    state.placedEntries = [];
    state.touchPointers.clear();
  });

  afterEach(() => {
    cancelPlacement();
  });

  it('one finger on the ghost drags it, elsewhere pans the view; a tap does not place', async () => {
    await requestPlacement({ id: 'bmp280', input: 'touch' });
    const slot = getPlacementSnapshot()!.placement.box;
    const on = { x: slot.x + 30, y: slot.y + 30 };
    touch('pointerdown', 1, on);
    touch('pointermove', 1, { x: on.x + 300, y: on.y + 200 });
    touch('pointerup', 1, { x: on.x + 300, y: on.y + 200 });
    const dragged = getPlacementSnapshot()!.placement.box;
    expect(Math.abs(dragged.x - (slot.x + 300))).toBeLessThanOrEqual(GRID_SNAP / 2);
    expect(state.vb.x).toBe(0);
    expect(state.active).toEqual([]);

    const off = { x: 1500, y: 850 };
    touch('pointerdown', 2, off);
    touch('pointermove', 2, { x: off.x - 100, y: off.y });
    touch('pointerup', 2, { x: off.x - 100, y: off.y });
    expect(state.vb.x).toBe(100);
    expect(getPlacementSnapshot()!.placement.box).toEqual(dragged);
    expect(state.active).toEqual([]);
    expect(isPlacementActive()).toBe(true);
  });

  it('a second finger turns the ghost drag into a pinch zoom; the ghost stays', async () => {
    await requestPlacement({ id: 'bmp280', input: 'touch' });
    const slot = getPlacementSnapshot()!.placement.box;
    const on = { x: slot.x + 30, y: slot.y + 30 };
    touch('pointerdown', 1, on);
    touch('pointerdown', 2, { x: on.x + 200, y: on.y });
    expect(state.pinch).not.toBeNull();
    touch('pointermove', 2, { x: on.x + 400, y: on.y });
    expect(state.vb.w).toBeLessThan(1600);
    touch('pointerup', 2, { x: on.x + 400, y: on.y });
    touch('pointerup', 1, on);
    expect(state.pinch).toBeNull();
    expect(getPlacementSnapshot()!.placement.box).toEqual(slot);
    expect(isPlacementActive()).toBe(true);
  });
});
