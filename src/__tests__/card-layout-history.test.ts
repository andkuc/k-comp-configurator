// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Moving, turning and resetting a module card: one undo step each (#126), and the draft of the autosave follows (#127).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getCompDef } from '../core/hardware';
import { settingsStore } from '../store';
import { appBus } from '../store/bus';
import { addComponent, getHistoryDepth, performRedo, performUndo } from '../store/project';
import { resetHistory } from '../store/project/history';
import { bindUIEvents, type AppEventDeps } from '../ui/app-events';
import { bindDraft, clearDraft } from '../ui/draft';
import { canvasDrags } from '../ui/workbench/canvas-drag';
import { quickRotateComponent, renderDockedComponentsAndWires } from '../ui/workbench/component-cards';
import { resetViewFit } from '../ui/workbench/layout';
import { moduleTouch } from '../ui/workbench/module-actions';
import { createCanvasEnv, DESKTOP, type CanvasEnv, type Pt } from './helpers/canvas-env';
import { captureSnapshot, state } from './helpers/project-state';

const DRAFT_KEY = 'kcomp_autosave_v1';
const AUTOSAVE_MS = 380;
const START: Pt = { x: 200, y: 200 };

let env: CanvasEnv;
let recompute: ReturnType<typeof vi.fn<() => void>>;
let toast: ReturnType<typeof vi.fn<(msg: string) => void>>;

const inst = () => state.active[0]; // undo and redo create new instances
const def = () => getCompDef(inst().compId)!;
const card = (): SVGElement => document.querySelector(`#componentsLayer .comp-card-svg[data-inst-id="${inst().instanceId}"]`)!;
const knob = (): SVGElement => card().querySelector('.comp-rotate-handle')!;

type Layout = { position: { x: number; y: number } | null; rotation: number; wireWaypoints?: unknown };
const layoutOf = (json: string): Layout[] =>
  JSON.parse(json).nodes[0].modules.map((m: Layout) => ({ position: m.position, rotation: m.rotation, wireWaypoints: m.wireWaypoints ?? null }));
const layout = (): Layout[] => layoutOf(captureSnapshot());
const draft = (): Layout[] | null => {
  const raw = localStorage.getItem(DRAFT_KEY);
  return raw ? layoutOf(raw) : null;
};
/** Lets a scheduled draft be written, then forgets it. */
const settleDraft = (): void => {
  vi.advanceTimersByTime(AUTOSAVE_MS * 3);
  localStorage.removeItem(DRAFT_KEY);
  recompute.mockClear();
};

const move = (target: Element, by: Pt, type = 'mouse'): void => {
  env.pointer('pointerdown', target, 1, START, type);
  for (const part of [0.5, 0.8, 1]) env.pointer('pointermove', window, 1, { x: START.x + by.x * part, y: START.y + by.y * part }, type);
};
const lift = (type = 'mouse'): void => {
  env.pointer('pointerup', window, 1, START, type);
  vi.advanceTimersByTime(100); // the click after a drag is ignored for a moment
};
const dragCard = (by: Pt = { x: 60, y: 40 }): void => { move(card(), by); lift(); };
const dragKnob = (): void => { move(knob(), { x: 60, y: 90 }); lift(); };
const mouseEvent = (target: Element, type: string): boolean =>
  target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
const setWirePath = (): void => {
  inst().wireWaypoints = { [Object.keys(inst().pinMap)[0]]: [{ x: 300, y: 200 }, { x: 300, y: 260 }] };
};
/** Moved, turned and with a wire path drawn by hand: everything a reset can take back. */
const placeByHand = (): void => {
  dragCard();
  dragKnob();
  setWirePath();
  appBus.emit('workspace:recompute');
};

beforeAll(() => {
  env = createCanvasEnv();
  const deps: Partial<AppEventDeps> = { quickRotateComponent, renderDockedComponentsAndWires };
  bindUIEvents(new Proxy(deps, { get: (own, key) => Reflect.get(own, key) ?? vi.fn() }) as AppEventDeps);
});
afterAll(() => env.restoreWindow());

beforeEach(async () => {
  recompute = vi.fn();
  toast = vi.fn();
  env.reset(recompute);
  bindDraft();
  appBus.on('ui:toast', ({ msg }) => toast(msg));
  env.setViewport(DESKTOP);
  settingsStore.applyPreset('professional');
  await addComponent('joystick-2axis');
  await addComponent('bmp280');
  resetViewFit();
  vi.useFakeTimers();
  state.autoSaveEnabled = true;
  appBus.emit('workspace:recompute');
  settleDraft();
  resetHistory();
  toast.mockClear();
});
afterEach(() => {
  clearDraft();
  state.autoSaveEnabled = false;
  vi.useRealTimers();
  env.release();
  settingsStore.applyPreset('beginner');
});

describe('#126 resetting a card is an undo step', () => {
  it('double-click on the card: position, angle and wire paths go, undo and redo bring both states back', async () => {
    placeByHand();
    const placed = layout();
    expect(placed[0]).toMatchObject({ position: { x: expect.any(Number) }, wireWaypoints: expect.any(Object) });
    expect(placed[0].rotation).not.toBe(0);
    const steps = getHistoryDepth().undo;

    mouseEvent(card(), 'dblclick');
    const reset = layout();
    expect(reset[0]).toEqual({ position: null, rotation: 0, wireWaypoints: null });
    expect(getHistoryDepth().undo).toBe(steps + 1);
    expect(toast).toHaveBeenCalledTimes(1);

    await performUndo();
    expect(layout()).toEqual(placed);
    await performRedo();
    expect(layout()).toEqual(reset);
    await performUndo();
    expect(layout()).toEqual(placed);
  });

  it('double-click on the knob: only the angle and the wire paths go', async () => {
    placeByHand();
    const placed = layout();
    const steps = getHistoryDepth().undo;

    mouseEvent(knob(), 'dblclick');
    expect(layout()[0]).toEqual({ position: placed[0].position, rotation: 0, wireWaypoints: null });
    expect(getHistoryDepth().undo).toBe(steps + 1);
    await performUndo();
    expect(layout()).toEqual(placed);
  });

  it('the action sheet does the same as the double click', async () => {
    placeByHand();
    const placed = layout();
    moduleTouch(inst(), def()).actions()!.actions.find((a) => a.icon === '↺')!.run();
    expect(layout()[0]).toEqual({ position: null, rotation: 0, wireWaypoints: null });
    await performUndo();
    expect(layout()).toEqual(placed);
  });

  it('a card that was only moved keeps its wire paths', () => {
    dragCard();
    setWirePath();
    mouseEvent(card(), 'dblclick');
    expect(layout()[0]).toMatchObject({ position: null, wireWaypoints: expect.any(Object) });
  });

  it('clears the redo stack', async () => {
    dragCard();
    dragCard({ x: -30, y: 80 });
    await performUndo();
    expect(getHistoryDepth().redo).toBe(1);
    mouseEvent(card(), 'dblclick');
    expect(getHistoryDepth().redo).toBe(0);
  });

  it('nothing to reset: no undo step, no toast, no draft', () => {
    mouseEvent(card(), 'dblclick');
    mouseEvent(knob(), 'dblclick');
    dragCard();
    settleDraft();
    mouseEvent(knob(), 'dblclick'); // moved, but not turned
    expect(getHistoryDepth().undo).toBe(1);
    expect(toast).not.toHaveBeenCalled();
    expect(recompute).not.toHaveBeenCalled();
    vi.advanceTimersByTime(AUTOSAVE_MS);
    expect(draft()).toBeNull();
  });

  // Chrome sends no click and no dblclick when the press moves the element in the DOM or captures the pointer.
  it('pressing the knob leaves the card and the pointer alone until it turns', () => {
    const capture = vi.fn();
    env.svg.setPointerCapture = capture;
    const layer = document.getElementById('componentsLayer')!;
    const order = Array.from(layer.children);
    expect(order.indexOf(card())).toBeLessThan(order.length - 1);

    env.pointer('pointerdown', knob(), 1, START, 'mouse');
    expect(state.rotateComp).not.toBeNull();
    expect(Array.from(layer.children)).toEqual(order);
    expect(capture).not.toHaveBeenCalled();

    // Lifted within the 4 px of a click: nothing turned, nothing rendered
    env.pointer('pointermove', window, 1, { x: START.x + 4, y: START.y }, 'mouse');
    env.pointer('pointerup', window, 1, { x: START.x + 4, y: START.y }, 'mouse');
    expect(Array.from(layer.children)).toEqual(order);
    expect(capture).not.toHaveBeenCalled();
    expect(inst().rotation || 0).toBe(0);
    expect(getHistoryDepth().undo).toBe(0);

    env.pointer('pointerdown', knob(), 1, START, 'mouse');
    env.pointer('pointermove', window, 1, { x: START.x + 60, y: START.y + 90 }, 'mouse');
    expect(layer.lastElementChild).toBe(card());
    expect(capture).toHaveBeenCalledWith(1);
    lift();
    Reflect.deleteProperty(env.svg, 'setPointerCapture');
  });
});

describe('#127 the draft follows the cards', () => {
  const ACTIONS: Array<{ name: string; prepare?: () => void; run: () => void }> = [
    { name: 'dragging the card', run: () => dragCard() },
    { name: 'the rotation knob', run: dragKnob },
    { name: 'right-click', run: () => { mouseEvent(card(), 'contextmenu'); } },
    { name: '↻ on the card', run: () => { mouseEvent(card().querySelector('.comp-quick-rotate')!, 'click'); } },
    {
      name: 'the R key',
      prepare: () => { state.focusedId = inst().instanceId; },
      run: () => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true })); }
    },
    { name: '"Reset positions"', prepare: placeByHand, run: () => document.getElementById('btnResetPositions')!.click() },
    { name: 'double-click on the card', prepare: placeByHand, run: () => { mouseEvent(card(), 'dblclick'); } },
    { name: 'double-click on the knob', prepare: placeByHand, run: () => { mouseEvent(knob(), 'dblclick'); } }
  ];
  for (const { name, prepare, run } of ACTIONS) {
    it(`${name}: writes the draft, one recompute and one undo step`, async () => {
      prepare?.();
      settleDraft();
      const before = layout();
      const steps = getHistoryDepth().undo;

      run();
      const after = layout();
      expect(after).not.toEqual(before);
      expect(recompute).toHaveBeenCalledTimes(1);
      expect(getHistoryDepth().undo).toBe(steps + 1);
      vi.advanceTimersByTime(AUTOSAVE_MS);
      expect(draft()).toEqual(after);

      await performUndo();
      expect(layout()).toEqual(before);
      vi.advanceTimersByTime(AUTOSAVE_MS);
      expect(draft()).toEqual(before);
    });
  }

  it('recomputes at the end of a drag, never per move', () => {
    for (const target of [card, knob]) {
      settleDraft();
      move(target(), { x: 60, y: 90 });
      expect(recompute).not.toHaveBeenCalled();
      lift();
      expect(recompute).toHaveBeenCalledTimes(1);
    }
  });

  const CANCELS: Array<[string, string, () => void]> = [
    ['a second finger', 'touch', () => env.pointer('pointerdown', env.svg, 2, { x: 60, y: 60 })],
    ['pointercancel', 'touch', () => env.pointer('pointercancel', window, 1, START)],
    ['pointercancel', 'mouse', () => env.pointer('pointercancel', window, 1, START, 'mouse')]
  ];
  for (const [name, target] of [['card', card], ['knob', knob]] as const) {
    for (const [how, type, cancel] of CANCELS) {
      it(`${name} drag cancelled by ${how} (${type}): no undo step, no draft`, () => {
        state.focusedId = inst().instanceId; // a finger drags only what is selected
        appBus.emit('workspace:recompute');
        settleDraft();
        const before = layout();
        const looks = card().getAttribute('transform');
        move(target(), { x: 60, y: 90 }, type);
        expect(card().getAttribute('transform')).not.toBe(looks);
        cancel();
        expect(canvasDrags.active).toBe(false);
        expect([layout(), card().getAttribute('transform')]).toEqual([before, looks]);
        expect(getHistoryDepth().undo).toBe(0);
        expect(recompute).not.toHaveBeenCalled();
        vi.advanceTimersByTime(AUTOSAVE_MS * 3);
        expect(draft()).toBeNull();
      });
    }
  }

  // A drag only moves the picture, so whatever is written in the meantime is the design before it (#54).
  it('a draft that comes due during a drag has the card where it was, the drop brings the next one', () => {
    for (const target of [card, knob]) {
      quickRotateComponent(inst().instanceId, 90);
      const before = layout();
      move(target(), { x: 60, y: 90 });
      vi.advanceTimersByTime(AUTOSAVE_MS * 3);
      expect([layout(), draft()]).toEqual([before, before]);
      lift();
      expect(layout()).not.toEqual(before);
      vi.advanceTimersByTime(AUTOSAVE_MS);
      expect(draft()).toEqual(layout());
    }
  });

  it('a card dragged back to where it was is no step, and stays placed automatically', () => {
    state.snapToGrid = false; // the grid would move a card that is placed automatically
    move(card(), { x: 60, y: 40 });
    env.pointer('pointermove', window, 1, START, 'mouse');
    lift();
    expect([layout()[0].position, getHistoryDepth().undo]).toEqual([null, 0]);
  });

  it('wire style and grid snap are saved with the switch', () => {
    const prefs = () => JSON.parse(localStorage.getItem(DRAFT_KEY)!).uiPrefs;
    document.getElementById('btnWireMode')!.click();
    vi.advanceTimersByTime(AUTOSAVE_MS);
    expect(prefs()).toMatchObject({ wireMode: 'curved', snapToGrid: true });
    document.getElementById('btnSnapGrid')!.click();
    vi.advanceTimersByTime(AUTOSAVE_MS);
    expect(prefs()).toMatchObject({ wireMode: 'curved', snapToGrid: false });
    expect(getHistoryDepth().undo).toBe(0);
  });
});
