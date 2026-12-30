// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #96 Shield canvas with fingers: pan, pinch, select-then-drag, aiming, nudge steps; every drag can be taken back, and the
// mouse keeps its handlers.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getEditableBaseRectUm } from '../core/shield';
import { projectStore } from '../store';
import { bindDraft } from '../ui/draft';
import { GESTURE_DEFAULTS } from '../ui/input/gestures';
import { closeSheet } from '../ui/layout/sheet';
import { createNudge, nextNudgePosUm } from '../workspaces/views/shield/nudge';
import { bindNudgeButtons } from '../workspaces/views/shield/nudge-pad';
import { AIM_OFFSET_PX } from '../workspaces/views/shield/touch-aim';
import { TOUCH_REACH_PX, getMovableSelection, hitTestTouch, type CanvasPoint } from '../workspaces/views/shield/touch-hits';
import { selectedItemActions, type ShieldTargetHost } from '../workspaces/views/shield/touch-targets';
import { CANVAS, createShieldTouchEnv, pointer, type ShieldTouchEnv } from './helpers/shield-touch-env';
import { state } from './helpers/project-state';
import { setAutoSaveEnabled } from '../ui/chrome-prefs';

const AUTOSAVE_KEY = 'kcomp_autosave_v1';
const FAR: CanvasPoint = { x: 8, y: 8 };

let env: ShieldTouchEnv;
let partId: string;
let graphicId: string;

const part = () => env.store.doc!.parts.find((p) => p.id === partId)!;
const partPx = (): CanvasPoint => env.px(part().xUm, part().yUm);
const undoSteps = (): number => {
  let n = 0;
  while (env.store.undo()) n++;
  return n;
};
const dragging = (): boolean => {
  const { select, tools, draw } = env.interaction.transient;
  return Boolean(select.partDrag || select.outlineDrag || tools.groupBox || tools.groupDrag || tools.rulerDrag || draw.graphicDrag);
};
const sheetLabels = (): string[] => [...document.querySelectorAll('.sheet-item-lbl')].map((e) => e.textContent ?? '');

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '';
  localStorage.clear();
  state.shield = null;
  setAutoSaveEnabled(true); // otherwise no draft is written at all
  projectStore.reset(); // forgets the listeners of the test before
  bindDraft();
  env = createShieldTouchEnv();
  const { store } = env;
  const placed = store.placeNewPart('Jumper_Wire_RM10.16mm', 30_480, 30_480)!;
  partId = placed.id;
  store.setToolMode('wire');
  store.commitWireTool([{ xUm: 20_320, yUm: 40_640 }, { xUm: 27_940, yUm: 40_640 }]);
  graphicId = store.doc!.graphics[store.doc!.graphics.length - 1].id;
  store.setToolMode('select');
  store.clearSelection();
  store.commands.clear();
  vi.advanceTimersByTime(5000);
  localStorage.removeItem(AUTOSAVE_KEY);
});
afterEach(() => {
  closeSheet();
  state.shield = null;
  setAutoSaveEnabled(false);
  vi.useRealTimers();
});

/** The five drags of the canvas; `ready` brings a finger into the state where it may start. */
const DRAGS: Array<{ name: string; ready: () => void; from: () => CanvasPoint; mouse?: boolean }> = [
  { name: 'part', ready: () => { env.store.selectedPartId = partId; }, from: partPx, mouse: true },
  { name: 'graphic', ready: () => { env.store.selectedGraphicId = graphicId; }, from: () => env.px(24_130, 40_640), mouse: true },
  {
    name: 'outline',
    ready: () => env.tap(outlineRight()),
    from: () => outlineRight(),
    mouse: true
  },
  {
    name: 'group',
    ready: () => {
      env.store.setToolMode('group');
      env.store.groupSelection = { partIds: [partId], traceIds: [], viaIds: [], graphicIds: [graphicId] };
    },
    from: partPx,
    mouse: true
  },
  { name: 'group box', ready: () => env.store.setToolMode('group'), from: () => env.px(35_000, 25_000), mouse: true },
  { name: 'ruler', ready: () => env.store.setToolMode('ruler'), from: () => env.px(40_640, 40_640), mouse: true }
];

/** Middle of the right edge of the frame. */
function outlineRight(): CanvasPoint {
  const r = getEditableBaseRectUm(env.store.doc!.outline);
  return env.px(r.maxX, (r.minY + r.maxY) / 2);
}

describe('#96 every drag of the Shield canvas can be taken back', () => {
  for (const d of DRAGS) {
    it(`${d.name}: pointercancel leaves no change, undo step or draft, although pointerleave follows it`, () => {
      for (const type of ['touch', 'mouse', 'pen']) {
        env.store.setToolMode('select');
        env.store.clearSelection();
        d.ready();
        vi.advanceTimersByTime(1000);
        const before = env.store.doc;
        const from = d.from();
        env.drag(from, { x: from.x + 40, y: from.y + 30 }, { type, hold: true });
        expect(dragging() || d.name === 'ruler', `${d.name}, ${type}`).toBe(true);
        env.end({ x: from.x + 40, y: from.y + 30 }, 'pointercancel', type);
        vi.advanceTimersByTime(5000);
        expect(dragging(), type).toBe(false);
        expect(env.store.doc, type).toBe(before);
        expect(env.store.commands.canUndo(), type).toBe(false);
        expect(localStorage.getItem(AUTOSAVE_KEY), type).toBeNull();
      }
    });

    it(`${d.name}: a second finger restores it, and what the fingers do then changes nothing`, () => {
      d.ready();
      const before = env.store.doc;
      const ruler = env.store.lastRuler;
      const from = d.from();
      env.drag(from, { x: from.x + 40, y: from.y + 30 }, { hold: true });
      pointer(env.cv, 'pointerdown', FAR, 'touch', 2);
      expect(dragging()).toBe(false);
      expect(env.store.doc).toBe(before);
      pointer(env.cv, 'pointermove', { x: from.x - 30, y: from.y }, 'touch', 1);
      env.end(from);
      env.end(FAR, 'pointerup', 'touch', 2);
      vi.advanceTimersByTime(5000);
      expect(env.store.doc).toBe(before);
      expect(env.store.lastRuler).toBe(ruler);
      expect(env.store.commands.canUndo()).toBe(false);
      expect(localStorage.getItem(AUTOSAVE_KEY)).toBeNull();
    });
  }

  it('a drag that ends normally is one undo step and is saved', () => {
    env.store.selectedPartId = partId;
    const from = partPx();
    env.drag(from, { x: from.x + 40, y: from.y + 30 });
    expect(part().xUm).toBeGreaterThan(30_480);
    vi.advanceTimersByTime(5000);
    expect(localStorage.getItem(AUTOSAVE_KEY)).not.toBeNull();
    expect(undoSteps()).toBe(1);
    expect([part().xUm, part().yUm]).toEqual([30_480, 30_480]);
  });
});

describe('#96 one finger in the select tool', () => {
  it('pans on empty space and on anything that is not selected', () => {
    for (const from of [FAR, partPx()]) {
      const { panXUm, panYUm, pxPerMm } = env.store.viewport;
      env.drag(from, { x: from.x + 50, y: from.y + 20 });
      expect(env.store.viewport.panXUm).toBeCloseTo(panXUm - (50 / pxPerMm) * 1000, 3);
      expect(env.store.viewport.panYUm).toBeCloseTo(panYUm - (20 / pxPerMm) * 1000, 3);
      env.store.viewport.panXUm = panXUm;
      env.store.viewport.panYUm = panYUm;
    }
    expect(env.store.selectedPartId).toBeNull();
    expect(env.store.commands.canUndo()).toBe(false);
  });

  it('selects with a tap, also up to 12 px beside the part, and drags the part from then on', () => {
    const at = partPx();
    const edge = env.px(getBox().maxX, part().yUm);
    expect(hitTestTouch(env.store, { x: edge.x + TOUCH_REACH_PX - 2, y: edge.y })?.kind).toBe('part');
    expect(hitTestTouch(env.store, { x: edge.x + TOUCH_REACH_PX + 4, y: edge.y })).toBeNull();
    env.tap(at);
    expect(env.store.selectedPartId).toBe(partId);
    env.drag(at, { x: at.x + 40, y: at.y });
    expect(part().xUm).toBeGreaterThan(30_480);
    expect(undoSteps()).toBe(1);
  });

  it('opens the actions on the second tap and on a hold; a tap beside clears the selection', () => {
    const at = partPx();
    env.tap(at);
    expect(document.querySelector('.sheet')).toBeNull();
    vi.advanceTimersByTime(1000);
    env.tap(at);
    expect(sheetLabels()).toEqual(['action.rotate', 'shield.actFlip', 'shield.zoomToSelection', 'action.properties', 'action.remove']);
    closeSheet();
    env.tap(FAR);
    expect(env.store.selectedPartId).toBeNull();

    pointer(env.cv, 'pointerdown', at);
    vi.advanceTimersByTime(GESTURE_DEFAULTS.longPressMs + 10);
    expect(env.store.selectedPartId).toBe(partId);
    expect(sheetLabels()).toHaveLength(5);
    env.end(at);
    expect(document.querySelector('.sheet')).not.toBeNull();
    expect(env.store.commands.canUndo()).toBe(false);
  });

  it('drags an edge of the outline only after a tap armed the frame', () => {
    const at = outlineRight();
    env.drag(at, { x: at.x + 30, y: at.y });
    expect(env.store.commands.canUndo()).toBe(false);
    env.store.viewport.panXUm += (30 / env.store.viewport.pxPerMm) * 1000; // the drag above panned
    const before = outlineRight();
    env.tap(before);
    env.drag(before, { x: before.x + 30, y: before.y });
    expect(outlineRight().x).toBeGreaterThan(before.x + 20);
    expect(undoSteps()).toBe(1);
  });

  it('removes copper from the actions of a trace, which a finger can hit', () => {
    const { store } = env;
    store.startOrAdvanceRoute(...padWithNet());
    const start = store.routeDraft!;
    store.startOrAdvanceRoute(start.anchorXUm + 2540, start.anchorYUm + 10_160);
    store.cancelDrafts();
    const trace = store.doc!.traces[0];
    env.tap(env.px((trace.x1Um + trace.x2Um) / 2, (trace.y1Um + trace.y2Um) / 2));
    const host: ShieldTargetHost = {
      store, t: (key) => key, refreshPanels() {}, drawCanvas() {}, zoomTo() {}, openSheet() {}, isOutlineArmed: () => false, armOutline() {}
    };
    const spec = selectedItemActions(host)!;
    expect(spec.title).toContain('shield.trace');
    const count = store.doc!.traces.length;
    spec.actions[0].run();
    expect(store.doc!.traces).toHaveLength(count - 1);
    expect(store.selectedTraceId).toBeNull();
  });
});

function getBox(): { maxX: number } {
  env.store.selectedPartId = partId;
  const { box } = getMovableSelection(env.store)!;
  env.store.selectedPartId = null;
  return box;
}

/** A pad on the active layer that carries a net, as the arguments of a route click. */
function padWithNet(): [number, number] {
  const { store } = env;
  const pad = store.cachedPads.find((p) => p.netId && p.kind !== 'npth' && p.layers.includes(store.activeLayer))!;
  return [pad.xUm, pad.yUm];
}

describe('#96 two fingers', () => {
  it('zoom around the point between them, in every tool, without a change', () => {
    for (const tool of ['select', 'route', 'polygon'] as const) {
      env.store.setToolMode(tool);
      env.store.fitToCanvas(CANVAS.width, CANVAS.height);
      const { pxPerMm } = env.store.viewport;
      const mid = env.store.screenToWorldUm(200, 300);
      pointer(env.cv, 'pointerdown', { x: 160, y: 300 }, 'touch', 1);
      pointer(env.cv, 'pointerdown', { x: 240, y: 300 }, 'touch', 2);
      pointer(env.cv, 'pointermove', { x: 120, y: 340 }, 'touch', 1);
      pointer(env.cv, 'pointermove', { x: 280, y: 340 }, 'touch', 2);
      expect(env.store.viewport.pxPerMm, tool).toBeCloseTo(pxPerMm * 2, 1);
      const after = env.px(mid.xUm, mid.yUm);
      expect(after.x, tool).toBeCloseTo(200, 0);
      expect(after.y, tool).toBeCloseTo(340, 0);
      env.end({ x: 280, y: 340 }, 'pointerup', 'touch', 2);
      env.end({ x: 120, y: 340 });
      expect(env.store.commands.canUndo(), tool).toBe(false);
      expect(env.interaction.transient.draw.draft, tool).toBeNull();
    }
  });
});

describe('#96 aiming with the crosshair', () => {
  it('sets the point above the finger on lifting, on the pad in reach, and takes points back one by one', () => {
    const { store } = env;
    store.setToolMode('route');
    const pad = env.px(...padWithNet());
    const finger = { x: pad.x + 2, y: pad.y + AIM_OFFSET_PX + 2 };
    env.drag({ x: finger.x + 60, y: finger.y + 40 }, finger, { hold: true });
    expect(store.routeDraft).toBeNull();
    expect(env.host.aims.at(-1)).toEqual({ x: finger.x, y: finger.y - AIM_OFFSET_PX });
    env.end(finger);
    expect(env.host.aims.at(-1)).toBeNull();
    expect([store.routeDraft!.anchorXUm, store.routeDraft!.anchorYUm]).toEqual(padWithNet());

    const target = { x: pad.x + 30, y: pad.y + 60 + AIM_OFFSET_PX };
    env.drag({ x: target.x + 50, y: target.y }, target, { hold: true });
    pointer(env.cv, 'pointerdown', FAR, 'touch', 2); // second finger: this point is not set, the route stays open
    env.end(target);
    env.end(FAR, 'pointerup', 'touch', 2);
    expect(store.doc!.traces).toHaveLength(0);
    expect(store.routeDraft).not.toBeNull();

    env.drag({ x: target.x + 50, y: target.y }, target);
    expect(store.doc!.traces.length).toBeGreaterThan(0);
    expect(store.removeLastRoutePoint()).toBe(true);
    expect(store.doc!.traces).toHaveLength(0);
    expect([store.routeDraft!.anchorXUm, store.routeDraft!.anchorYUm]).toEqual(padWithNet());
    store.removeLastRoutePoint();
    expect(store.routeDraft).toBeNull();
    expect(store.commands.canUndo()).toBe(false);
  });

  it('does not undo a foreign step when the last route point goes', () => {
    const { store } = env;
    store.setToolMode('route');
    store.startOrAdvanceRoute(...padWithNet());
    store.startOrAdvanceRoute(store.routeDraft!.anchorXUm + 2540, store.routeDraft!.anchorYUm + 7620);
    store.placeNewPart('Jumper_Wire_RM10.16mm', 45_720, 45_720);
    const parts = store.doc!.parts.length;
    expect(store.removeLastRoutePoint()).toBe(true);
    expect(store.routeDraft).toBeNull();
    expect(store.doc!.parts).toHaveLength(parts);
    expect(store.doc!.traces.length).toBeGreaterThan(0);
  });

  it('places a part where it was aimed and leaves it selected; the ruler takes two taps', () => {
    const { store } = env;
    store.placingFootprintId = 'MountingHole_M3';
    const at = env.px(45_720, 30_480);
    env.drag({ x: at.x + 40, y: at.y + AIM_OFFSET_PX }, { x: at.x, y: at.y + AIM_OFFSET_PX });
    const hole = store.getSelectedPart()!;
    expect(hole.footprintId).toBe('MountingHole_M3');
    expect(Math.abs(hole.xUm - 45_720)).toBeLessThanOrEqual(store.gridUm);
    expect(store.placingFootprintId).toBeNull();

    store.setToolMode('ruler');
    env.tap(env.px(20_320, 20_320));
    env.tap(env.px(30_480, 20_320));
    const { x1Um, x2Um, y1Um, y2Um } = store.lastRuler!;
    expect(Math.abs(x2Um - x1Um - 10_160)).toBeLessThanOrEqual(2 * store.gridUm);
    expect(Math.abs(y2Um - y1Um)).toBeLessThanOrEqual(store.gridUm);
  });
});

describe('#96 mouse and pen keep their handlers', () => {
  it('the mouse drags an unselected part right away, without a threshold, and commits on pointerleave', () => {
    const from = partPx();
    pointer(env.cv, 'pointerdown', from, 'mouse');
    expect(env.interaction.transient.select.partDrag).not.toBeNull();
    pointer(env.cv, 'pointermove', { x: from.x + 40, y: from.y }, 'mouse');
    pointer(env.cv, 'pointerleave', { x: from.x + 40, y: from.y }, 'mouse');
    expect(part().xUm).toBeGreaterThan(30_480);
    expect(env.touch.fingerActive).toBe(false);
    expect(undoSteps()).toBe(1);
  });

  it('a finger never reaches the mouse handlers, and its click is not the double click of the canvas', () => {
    const seen: string[] = [];
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'pointerleave', 'dblclick']) {
      env.cv.addEventListener(type, () => seen.push(type)); // after both controllers
    }
    env.tap(FAR);
    env.cv.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(seen).toEqual([]);
    expect(env.touch.fingerActive).toBe(true);
    pointer(env.cv, 'pointerdown', FAR, 'mouse');
    env.end(FAR, 'pointerup', 'mouse');
    env.cv.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(seen).toEqual(['pointerdown', 'pointerup', 'dblclick']);
    expect(env.touch.fingerActive).toBe(false);
  });

  it('a pen that trembles selects without moving, and holding it opens the actions', () => {
    const at = partPx();
    env.drag(at, { x: at.x + 5, y: at.y + 3 }, { type: 'pen' });
    expect(env.store.selectedPartId).toBe(partId);
    expect(env.store.commands.canUndo()).toBe(false);
    pointer(env.cv, 'pointerdown', at, 'pen');
    vi.advanceTimersByTime(GESTURE_DEFAULTS.longPressMs + 10);
    expect(sheetLabels()).toContain('action.rotate');
    env.end(at, 'pointerup', 'pen');
    expect(env.store.commands.canUndo()).toBe(false);
  });

  it('does not capture the pointer on a press: Chrome would send the double click elsewhere (#128)', () => {
    const capture = vi.fn();
    env.cv.setPointerCapture = capture;
    env.tap(partPx());
    pointer(env.cv, 'pointerdown', partPx(), 'mouse');
    env.end(partPx(), 'pointerup', 'mouse');
    expect(capture).not.toHaveBeenCalled();
  });
});

describe('#96 nudge steps', () => {
  const nudge = () => createNudge({
    store: env.store, transient: env.interaction.transient, dropDrag: env.interaction.dropDrag, cancelDrag: env.interaction.cancelDrag,
    drawCanvas: () => {}
  });

  it('ends the first grid step on the next grid line, then goes on in full steps', () => {
    expect(nextNudgePosUm(1000, 1, 635, 635)).toBe(1270);
    expect(nextNudgePosUm(1000, -1, 635, 635)).toBe(635);
    expect(nextNudgePosUm(1270, 1, 635, 635)).toBe(1905);
    expect(nextNudgePosUm(1000, 1, 3175, 635)).toBe(1270 + 4 * 635);
    expect(nextNudgePosUm(1000, 1, 100, null)).toBe(1100);
    expect(nextNudgePosUm(1000, 0, 635, 635)).toBe(1000);
  });

  it('puts a part on any grid point, one undo step per release, and 0.1 mm beside the grid', () => {
    const { store } = env;
    store.selectedPartId = partId;
    const n = nudge();
    for (let i = 0; i < 3; i++) { n.move(1, 0, 'grid'); n.commit(); }
    n.move(0, -1, 'grid');
    n.move(0, -1, 'grid'); // held
    n.commit();
    expect([part().xUm, part().yUm]).toEqual([30_480 + 3 * store.gridUm, 30_480 - 2 * store.gridUm]);
    n.move(1, 0, 'fine');
    n.commit();
    expect(part().xUm).toBe(30_480 + 3 * store.gridUm + 100);
    expect(undoSteps()).toBe(5);
  });

  it('moves groups and graphics too, follows the screen from below, and takes a cancelled step back', () => {
    const { store } = env;
    const graphic = () => store.doc!.graphics.find((g) => g.id === graphicId)!;
    const startX = graphic().points![0].xUm;
    const n = nudge();
    expect(n.move(1, 0, 'grid')).toBe(false);

    store.selectedGraphicId = graphicId;
    n.move(1, 0, 'grid');
    n.commit();
    expect(graphic().points![0].xUm).toBe(startX + store.gridUm);

    store.setToolMode('group');
    store.groupSelection = { partIds: [partId], traceIds: [], viaIds: [], graphicIds: [graphicId] };
    store.setViewFromBelow(true, CANVAS.width, CANVAS.height);
    n.move(1, 0, 'grid5');
    n.commit();
    expect(part().xUm).toBe(30_480 - 5 * store.gridUm);
    expect(graphic().points![0].xUm).toBe(startX - 4 * store.gridUm);

    const before = store.doc;
    n.move(0, 1, 'grid');
    n.cancel();
    expect(store.doc).toBe(before);
    expect(undoSteps()).toBe(2);
  });

  it('repeats while an arrow is held; pointercancel and letting go from outside take the move back', () => {
    const root = document.createElement('div');
    root.innerHTML = '<button data-nudge="1,0">▶</button>';
    const button = root.firstElementChild!;
    const calls: string[] = [];
    const letGo = bindNudgeButtons(root, {
      move: (dx, dy) => { calls.push(`${dx},${dy}`); return true; }, commit: () => calls.push('commit'), cancel: () => calls.push('cancel')
    });
    const click = (detail: number) => button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail }));

    pointer(button, 'pointerdown', FAR);
    pointer(button, 'pointerup', FAR);
    click(1);
    expect(calls.splice(0), 'a tap: the click after it adds nothing').toEqual(['1,0', 'commit']);
    pointer(button, 'pointerdown', FAR);
    vi.advanceTimersByTime(400 + 2 * 90 + 10);
    pointer(button, 'pointerup', FAR);
    click(1);
    expect(calls.splice(0)).toEqual(['1,0', '1,0', '1,0', '1,0', 'commit']);
    pointer(button, 'pointerdown', FAR);
    pointer(button, 'pointercancel', FAR);
    expect(calls.splice(0)).toEqual(['1,0', 'cancel']);
    pointer(button, 'pointerdown', FAR);
    letGo();
    vi.advanceTimersByTime(2000);
    expect(calls.splice(0)).toEqual(['1,0', 'cancel']);
    click(0);
    expect(calls, 'keyboard and screen reader').toEqual(['1,0', 'commit']);
  });
});
