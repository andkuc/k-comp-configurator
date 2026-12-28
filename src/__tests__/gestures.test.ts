// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #89 Gesture helper (src/ui/input/gestures.ts): thresholds, tap, drag threshold, pinch priority with hand-off,
// long-press and double-tap, plus a guard that the Hardware canvas (events.ts) keeps its pre-#89 pan threshold.
// jsdom has no PointerEvent, so the samples are MouseEvents carrying pointerId / pointerType (as in workbench-touch).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setActiveBoard } from '../boards';
import { initI18n } from '../i18n';
import {
  GESTURE_DEFAULTS, createGestureMachine, pointerKind, resolveGestureThresholds,
  type ClientPoint, type LongPress
} from '../ui/input/gestures';
import { bindViewportAndDragEvents } from '../ui/workbench/events';
import { state } from './helpers/project-state';

/** A synthetic pointer event (MouseEvent + pointerId / pointerType). */
function ptr(type: string, pointerId: number, x: number, y: number, pointerType = 'touch'): PointerEvent {
  const ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
  Object.defineProperty(ev, 'pointerId', { value: pointerId });
  Object.defineProperty(ev, 'pointerType', { value: pointerType });
  return ev as PointerEvent;
}
const down = (id: number, x: number, y: number, type = 'touch') => ptr('pointerdown', id, x, y, type);
const move = (id: number, x: number, y: number, type = 'touch') => ptr('pointermove', id, x, y, type);
const up = (id: number, x: number, y: number, type = 'touch') => ptr('pointerup', id, x, y, type);

afterEach(() => {
  vi.useRealTimers();
});

describe('#89 gesture thresholds', () => {
  it('defaults follow concept §8.3 and the Hardware pinch values', () => {
    expect(GESTURE_DEFAULTS).toEqual({
      tapSlopPx: 8,
      dragThresholdPx: { mouse: 4, touch: 8, pen: 8 },
      longPressMs: 500,
      longPressSlopPx: 8,
      doubleTapMs: 300,
      doubleTapSlopPx: 24,
      pinchStartFloorPx: 10,
      pinchMinDistancePx: 4
    });
    expect(Object.isFrozen(GESTURE_DEFAULTS)).toBe(true);
    expect(Object.isFrozen(GESTURE_DEFAULTS.dragThresholdPx)).toBe(true);
  });

  it('takes one drag threshold for every pointer kind or per kind, and leaves the defaults alone', () => {
    expect(resolveGestureThresholds({ dragThresholdPx: 4 }).dragThresholdPx).toEqual({ mouse: 4, touch: 4, pen: 4 });
    const t = resolveGestureThresholds({ dragThresholdPx: { touch: 12 }, longPressMs: 650 });
    expect(t.dragThresholdPx).toEqual({ mouse: 4, touch: 12, pen: 8 });
    expect(t.longPressMs).toBe(650);
    expect(t.tapSlopPx).toBe(8);
    expect(resolveGestureThresholds()).toEqual(GESTURE_DEFAULTS);
    expect(GESTURE_DEFAULTS.dragThresholdPx.touch).toBe(8);
  });

  it('reads touch and pen as reported and everything else as mouse', () => {
    expect(pointerKind('touch')).toBe('touch');
    expect(pointerKind('pen')).toBe('pen');
    expect(pointerKind('mouse')).toBe('mouse');
    expect(pointerKind('')).toBe('mouse');
    expect(pointerKind('stylus-x')).toBe('mouse');
  });
});

describe('#89 gesture machine: tap and drag threshold', () => {
  it('a press released in place is a tap', () => {
    const g = createGestureMachine();
    expect(g.phase).toBe('idle');
    expect(g.press(down(1, 100, 100))).toBe(true);
    expect(g.phase).toBe('pending');
    expect(g.movePress(move(1, 103, 104))).toEqual({ pointerId: 1, dx: 3, dy: 4, dragging: false, dragStarted: false });
    expect(g.releasePress(up(1, 103, 104))).toEqual({
      kind: 'tap', count: 1, pointerId: 1, pointerType: 'touch', clientX: 103, clientY: 104
    });
    expect(g.phase).toBe('idle');
    expect(g.releasePress(up(1, 103, 104))).toBeNull();
  });

  it('mouse drags after more than 4 px, touch and pen after more than 8 px', () => {
    for (const [type, limit] of [['mouse', 4], ['touch', 8], ['pen', 8]] as const) {
      const g = createGestureMachine();
      g.press(down(1, 0, 0, type));
      expect(g.movePress(move(1, limit, 0, type))!.dragging).toBe(false);
      expect(g.phase).toBe('pending');
      const step = g.movePress(move(1, limit, 1, type))!;
      expect(step.dragStarted).toBe(true);
      expect(step.dragging).toBe(true);
      expect(g.phase).toBe('dragging');
    }
  });

  it('reports the drag start exactly once, and a drag never ends as a tap, even back at its start', () => {
    const g = createGestureMachine({ thresholds: { dragThresholdPx: 4 } });
    g.press(down(1, 50, 50));
    const steps = [move(1, 52, 50), move(1, 56, 50), move(1, 70, 60), move(1, 50, 50)].map((e) => g.movePress(e)!);
    expect(steps.map((s) => s.dragStarted)).toEqual([false, true, false, false]);
    expect(steps.map((s) => s.dragging)).toEqual([false, true, true, true]);
    expect(steps[2]).toMatchObject({ dx: 20, dy: 10 });
    expect(g.releasePress(up(1, 50, 50))!.kind).toBe('drag');
  });

  it('a press released beyond the tap slop without crossing the drag threshold is no tap', () => {
    const g = createGestureMachine({ thresholds: { dragThresholdPx: 20 } });
    g.press(down(1, 0, 0));
    expect(g.movePress(move(1, 12, 0))!.dragging).toBe(false);
    expect(g.releasePress(up(1, 12, 0))!.kind).toBe('none');
    g.press(down(2, 0, 0));
    expect(g.releasePress(up(2, 8, 0))!.kind).toBe('tap'); // the slop is inclusive
  });

  it('ignores moves and releases of other pointers; a new press replaces the old one', () => {
    const g = createGestureMachine();
    g.press(down(1, 0, 0, 'mouse'));
    expect(g.movePress(move(2, 40, 0, 'mouse'))).toBeNull();
    expect(g.releasePress(up(2, 40, 0, 'mouse'))).toBeNull();
    expect(g.phase).toBe('pending');
    g.press(down(3, 10, 10, 'pen'));
    expect(g.movePress(move(1, 40, 0, 'mouse'))).toBeNull();
    expect(g.releasePress(up(3, 10, 10, 'pen'))).toMatchObject({ kind: 'tap', pointerId: 3, pointerType: 'pen' });
  });
});

describe('#89 gesture machine: pinch priority', () => {
  it('the second contact starts the pinch and cancels a pending press; the cancelled finger never taps', () => {
    const g = createGestureMachine();
    g.addContact(down(1, 100, 100));
    g.press(down(1, 100, 100));
    expect(g.beginPinch()).toBeNull(); // one contact: no pinch
    expect(g.addContact(down(2, 200, 100))).toBe(2);
    expect(g.beginPinch()).toEqual({ startDist: 100, midX: 150, midY: 100, cancelled: 'pending' });
    expect(g.phase).toBe('pinching');
    expect(g.beginPinch()).toBeNull(); // only once
    expect(g.movePress(move(1, 90, 100))).toBeNull();
    expect(g.releasePress(up(1, 90, 100))).toBeNull();
    expect(g.press(down(3, 10, 10, 'mouse'))).toBe(false); // no new single-pointer gesture during a pinch
  });

  it('cancels a running drag, and the finger left after the pinch continues as a drag (hand-off)', () => {
    const g = createGestureMachine();
    g.addContact(down(1, 0, 0));
    g.press(down(1, 0, 0));
    g.moveContact(move(1, 30, 0));
    g.movePress(move(1, 30, 0));
    expect(g.phase).toBe('dragging');
    g.addContact(down(2, 130, 0));
    expect(g.beginPinch()!.cancelled).toBe('dragging');
    g.moveContact(move(1, 20, 5));
    expect(g.liftContact(up(2, 130, 0))).toEqual({ handoff: { pointerId: 1, clientX: 20, clientY: 5 } });
    expect(g.phase).toBe('dragging');
    expect(g.contactCount).toBe(1);
    const step = g.movePress(move(1, 30, 5))!;
    expect(step).toEqual({ pointerId: 1, dx: 10, dy: 0, dragging: true, dragStarted: false });
    expect(g.releasePress(up(1, 30, 5))!.kind).toBe('drag');
    expect(g.liftContact(up(1, 30, 5))).toBeNull();
    expect(g.phase).toBe('idle');
  });

  it('frames scale from the start distance around the midpoint; close fingers are skipped, the start has a floor', () => {
    const g = createGestureMachine();
    expect(g.pinchFrame()).toBeNull();
    g.addContact(down(1, 100, 100));
    g.addContact(down(2, 104, 100));
    expect(g.beginPinch()!.startDist).toBe(10); // 4 px apart → floor 10
    expect(g.pinchFrame()).toEqual({ dist: 4, midX: 102, midY: 100, scale: 2.5 });
    g.moveContact(move(2, 103, 100));
    expect(g.pinchFrame()).toBeNull(); // 3 px < 4 px
    g.moveContact(move(1, 80, 100));
    g.moveContact(move(2, 120, 100));
    expect(g.pinchFrame()).toEqual({ dist: 40, midX: 100, midY: 100, scale: 0.25 });
  });

  it('uses the first two contacts; a third contact neither restarts nor ends the pinch', () => {
    const g = createGestureMachine();
    g.addContact(down(1, 0, 0));
    g.addContact(down(2, 100, 0));
    g.addContact(down(3, 500, 500));
    expect(g.beginPinch()).toBeNull(); // the pinch starts with the second contact, never with a third
    const h = createGestureMachine();
    h.addContact(down(1, 0, 0));
    h.addContact(down(2, 100, 0));
    h.beginPinch();
    expect(h.addContact(down(3, 500, 500))).toBe(3);
    expect(h.beginPinch()).toBeNull();
    expect(h.pinchFrame()).toMatchObject({ dist: 100, midX: 50 });
    expect(h.liftContact(up(3, 500, 500))).toBeNull(); // two fingers left: still pinching
    expect(h.phase).toBe('pinching');
    expect(h.liftContact(up(1, 0, 0))).toEqual({ handoff: { pointerId: 2, clientX: 100, clientY: 0 } });
  });

  it('a pinch whose contacts are gone ends on the next lift of any pointer, without a hand-off', () => {
    const shared = new Map<number, ClientPoint>();
    const g = createGestureMachine({ contacts: shared });
    g.addContact(down(1, 0, 0));
    g.addContact(down(2, 100, 0));
    g.beginPinch();
    shared.clear(); // the host forgot the fingers (as the tests' state reset does)
    expect(g.pinchFrame()).toBeNull();
    expect(g.liftContact(up(7, 0, 0, 'mouse'))).toEqual({ handoff: null });
    expect(g.phase).toBe('idle');
  });

  it('counts only touch contacts by default, shares the contact map and can widen the contact types', () => {
    const shared = new Map<number, ClientPoint>();
    const g = createGestureMachine({ contacts: shared });
    expect(g.addContact(down(1, 0, 0, 'mouse'))).toBe(0);
    expect(g.addContact(down(2, 0, 0, 'pen'))).toBe(0);
    expect(g.addContact(down(3, 5, 6))).toBe(1);
    expect(shared.get(3)).toEqual({ clientX: 5, clientY: 6 });
    g.moveContact(move(3, 7, 8));
    g.moveContact(move(4, 1, 1)); // unknown pointer: not added
    g.moveContact(move(3, 99, 99, 'mouse')); // same id, other type: ignored
    expect([...shared]).toEqual([[3, { clientX: 7, clientY: 8 }]]);
    const pens = createGestureMachine({ contactTypes: ['touch', 'pen'] });
    pens.addContact(down(1, 0, 0, 'pen'));
    expect(pens.addContact(down(2, 60, 80))).toBe(2);
    expect(pens.beginPinch()!.startDist).toBe(100);
    expect(pens.liftContact(up(2, 60, 80))).toEqual({ handoff: { pointerId: 1, clientX: 0, clientY: 0 } });
    expect(pens.releasePress(up(1, 0, 0))).toMatchObject({ kind: 'drag', pointerType: 'pen' });
  });
});

describe('#89 gesture machine: long-press (fake timers)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('fires after 500 ms within the 8 px slop and consumes the press', () => {
    const fired: LongPress[] = [];
    const g = createGestureMachine({ onLongPress: (p) => fired.push(p) });
    g.press(down(1, 100, 100));
    g.movePress(move(1, 105, 106)); // 7.8 px: within the slop and below the touch drag threshold
    vi.advanceTimersByTime(499);
    expect(fired).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(fired).toEqual([{ pointerId: 1, pointerType: 'touch', clientX: 105, clientY: 106 }]);
    expect(g.phase).toBe('held');
    expect(g.movePress(move(1, 160, 100))).toBeNull(); // no drag after a long-press
    expect(g.releasePress(up(1, 160, 100))!.kind).toBe('long-press');
    expect(g.phase).toBe('idle');
  });

  it('moving beyond the slop, dragging, releasing, a new press or a pinch cancels it', () => {
    const fired: LongPress[] = [];
    const g = createGestureMachine({ onLongPress: (p) => fired.push(p), thresholds: { dragThresholdPx: 20 } });
    g.press(down(1, 0, 0));
    g.movePress(move(1, 9, 0)); // beyond 8 px, still pending (drag threshold 20)
    vi.advanceTimersByTime(600);
    expect(g.phase).toBe('pending');
    g.releasePress(up(1, 9, 0));

    g.press(down(2, 0, 0));
    g.movePress(move(2, 25, 0));
    vi.advanceTimersByTime(600);
    expect(g.phase).toBe('dragging');
    g.releasePress(up(2, 25, 0));

    g.press(down(3, 0, 0));
    vi.advanceTimersByTime(300);
    expect(g.releasePress(up(3, 0, 0))!.kind).toBe('tap');
    g.press(down(4, 0, 0));
    vi.advanceTimersByTime(300);
    g.press(down(5, 50, 50)); // replaces press 4 and restarts the clock
    vi.advanceTimersByTime(300);
    expect(fired).toEqual([]);
    vi.advanceTimersByTime(200);
    expect(fired.map((p) => p.pointerId)).toEqual([5]);
    g.releasePress(up(5, 50, 50));

    g.addContact(down(6, 0, 0));
    g.press(down(6, 0, 0));
    g.addContact(down(7, 80, 0));
    expect(g.beginPinch()!.cancelled).toBe('pending');
    vi.advanceTimersByTime(1000);
    expect(fired.map((p) => p.pointerId)).toEqual([5]);
  });

  it('`holds` decides which presses can become a long-press, `cancelPress` ends one without a result', () => {
    const fired: number[] = [];
    const g = createGestureMachine({ holds: (p) => p.pointerType !== 'mouse', onLongPress: (p) => fired.push(p.pointerId) });
    g.press(down(1, 0, 0, 'mouse'));
    expect(vi.getTimerCount()).toBe(0);
    expect(g.releasePress(up(1, 0, 0, 'mouse'))).toMatchObject({ kind: 'tap' });
    g.press(down(2, 0, 0));
    vi.advanceTimersByTime(499);
    g.cancelPress();
    vi.advanceTimersByTime(100);
    expect(fired).toEqual([]);
    expect(g.phase).toBe('idle');
    expect(g.releasePress(up(2, 0, 0))).toBeNull();
    // A cancelled press breaks a double tap
    g.press(down(3, 0, 0));
    expect(g.releasePress(up(3, 0, 0))).toMatchObject({ kind: 'tap', count: 1 });
    g.press(down(4, 0, 0));
    g.cancelPress();
    g.press(down(5, 0, 0));
    expect(g.releasePress(up(5, 0, 0))).toMatchObject({ kind: 'tap', count: 1 });
  });

  it('without a handler the machine starts no timer', () => {
    const g = createGestureMachine();
    g.press(down(1, 0, 0));
    expect(vi.getTimerCount()).toBe(0);
    const h = createGestureMachine({ onLongPress: () => {} });
    h.press(down(1, 0, 0));
    expect(vi.getTimerCount()).toBe(1);
    h.reset();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('#89 gesture machine: double-tap (fake timers)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-22T12:00:00Z'));
  });

  const tap = (g: ReturnType<typeof createGestureMachine>, id: number, x: number, y: number, type = 'touch') => {
    g.press(down(id, x, y, type));
    const end = g.releasePress(up(id, x, y, type))!;
    return end.kind === 'tap' ? end.count : end.kind;
  };

  it('two taps within 300 ms and 24 px are a double-tap; a third tap starts over', () => {
    const g = createGestureMachine();
    expect(tap(g, 1, 100, 100)).toBe(1);
    vi.advanceTimersByTime(300);
    expect(tap(g, 2, 116, 116)).toBe(2); // 22.6 px away, exactly 300 ms later
    vi.advanceTimersByTime(100);
    expect(tap(g, 3, 116, 116)).toBe(1);
  });

  it('too slow, too far, another pointer type, a drag or a pinch in between break the sequence', () => {
    const g = createGestureMachine();
    tap(g, 1, 0, 0);
    vi.advanceTimersByTime(301);
    expect(tap(g, 2, 0, 0)).toBe(1); // too slow; this one starts a new sequence
    vi.advanceTimersByTime(100);
    expect(tap(g, 3, 25, 0)).toBe(1); // too far
    vi.advanceTimersByTime(100);
    expect(tap(g, 4, 25, 0, 'mouse')).toBe(1); // another pointer type
    vi.advanceTimersByTime(50);
    g.press(down(5, 25, 0, 'mouse'));
    g.movePress(move(5, 40, 0, 'mouse'));
    expect(g.releasePress(up(5, 40, 0, 'mouse'))!.kind).toBe('drag');
    expect(tap(g, 6, 25, 0, 'mouse')).toBe(1); // the drag broke it
    g.addContact(down(7, 0, 0));
    g.addContact(down(8, 50, 0));
    g.beginPinch();
    g.liftContact(up(8, 50, 0));
    g.liftContact(up(7, 0, 0)); // the hand-off press is replaced by the next press, it never ends as a drag
    expect(tap(g, 9, 25, 0, 'mouse')).toBe(1); // the pinch broke it
  });
});

describe('#89 gesture machine: reset and a DOM host', () => {
  it('reset forgets contacts, pinch, press and the last tap', () => {
    const shared = new Map<number, ClientPoint>();
    const g = createGestureMachine({ contacts: shared });
    g.press(down(9, 0, 0));
    g.releasePress(up(9, 0, 0)); // a first tap
    g.addContact(down(1, 0, 0));
    g.press(down(1, 0, 0));
    g.reset();
    expect(shared.size).toBe(0);
    expect(g.phase).toBe('idle');
    expect(g.releasePress(up(1, 0, 0))).toBeNull();
    g.press(down(3, 0, 0));
    expect(g.releasePress(up(3, 0, 0))).toMatchObject({ kind: 'tap', count: 1 }); // no double-tap across a reset
    g.addContact(down(1, 0, 0));
    g.addContact(down(2, 50, 0));
    g.beginPinch();
    g.reset();
    expect(g.phase).toBe('idle');
    expect(g.pinchFrame()).toBeNull();
  });

  it('a canvas host feeds dispatched pointer events in its own listener order', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const log: string[] = [];
    const g = createGestureMachine();
    const onDown = (e: PointerEvent): void => {
      if (g.addContact(e) >= 2) { if (g.beginPinch()) log.push('pinch'); return; }
      g.press(e);
    };
    const onMove = (e: PointerEvent): void => {
      g.moveContact(e);
      const f = g.pinchFrame();
      if (f) { log.push(`zoom ${f.scale}`); return; }
      if (g.movePress(e)?.dragStarted) log.push('drag');
    };
    const onUp = (e: PointerEvent): void => {
      if (g.liftContact(e)?.handoff) log.push('hand-off');
      const end = g.releasePress(e);
      if (end) log.push(end.kind === 'tap' ? `tap ${end.count}` : `end ${end.kind}`);
    };
    el.addEventListener('pointerdown', onDown as EventListener);
    window.addEventListener('pointermove', onMove as EventListener);
    window.addEventListener('pointerup', onUp as EventListener);
    try {
      el.dispatchEvent(down(1, 10, 10));
      window.dispatchEvent(up(1, 10, 10));
      el.dispatchEvent(down(2, 10, 10));
      window.dispatchEvent(move(2, 30, 10));
      window.dispatchEvent(up(2, 30, 10));
      el.dispatchEvent(down(3, 0, 0));
      el.dispatchEvent(down(4, 100, 0));
      window.dispatchEvent(move(4, 200, 0));
      window.dispatchEvent(up(4, 200, 0));
      window.dispatchEvent(move(3, 15, 0));
      window.dispatchEvent(up(3, 15, 0));
      expect(log).toEqual(['tap 1', 'drag', 'end drag', 'pinch', 'zoom 0.5', 'hand-off', 'end drag']);
    } finally {
      window.removeEventListener('pointermove', onMove as EventListener);
      window.removeEventListener('pointerup', onUp as EventListener);
      el.remove();
    }
  });
});

describe('#89 / #95 Hardware canvas pan and pinch (events.ts)', () => {
  let svg: SVGSVGElement;
  const send = (type: string, id: number, x: number, y: number, pointerType = 'touch'): void => {
    (type === 'pointerdown' ? svg : window).dispatchEvent(ptr(type, id, x, y, pointerType));
  };

  beforeAll(() => {
    initI18n();
    setActiveBoard('kcomp-v2');
    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf-8');
    document.body.innerHTML = html.slice(html.indexOf('<body'), html.lastIndexOf('</body>')).replace(/^<body[^>]*>/, '');
    svg = document.getElementById('masterSvg') as unknown as SVGSVGElement;
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, right: 1600, bottom: 900, width: 1600, height: 900, x: 0, y: 0, toJSON: () => ({}) });
    bindViewportAndDragEvents();
  });

  beforeEach(() => {
    vi.useFakeTimers();
    state.vb = { x: 0, y: 0, w: 1600, h: 900 };
    state.active = [];
    state.placedEntries = [];
    state.touchPointers.clear();
    state.pinch = null;
    state.panning = null;
    state.suppressClick = false;
  });

  it('a pan starts after more than 4 px with the mouse, 8 px with touch and pen', () => {
    for (const [i, [type, threshold]] of ([['touch', 8], ['mouse', 4], ['pen', 8]] as const).entries()) {
      const id = 10 + i;
      send('pointerdown', id, 500, 400, type);
      expect(state.panning?.pointerId).toBe(id);
      send('pointermove', id, 500 + threshold, 400, type);
      expect(state.panning.moved).toBe(false);
      // The mouse moves the view from the first pixel; a finger may wobble while it taps.
      expect(state.vb.x, type).toBeCloseTo(type === 'mouse' ? -threshold : 0, 6);
      send('pointerup', id, 500 + threshold, 400, type);
      expect(state.suppressClick).toBe(false); // still a click

      state.vb = { x: 0, y: 0, w: 1600, h: 900 };
      send('pointerdown', id, 500, 400, type);
      send('pointermove', id, 500 + threshold, 401, type);
      expect(state.panning.moved).toBe(true);
      expect(state.vb.x).toBe(-threshold);
      send('pointerup', id, 500 + threshold, 401, type);
      expect(state.panning).toBeNull();
      expect(state.suppressClick).toBe(true);
      vi.advanceTimersByTime(60);
      expect(state.suppressClick).toBe(false);
      state.vb = { x: 0, y: 0, w: 1600, h: 900 };
    }
  });

  it('after a pinch the finger left down keeps panning the view (hand-off)', () => {
    send('pointerdown', 1, 600, 400);
    send('pointerdown', 2, 800, 400);
    expect(state.touchPointers.size).toBe(2);
    expect(state.pinch).not.toBeNull();
    expect(state.panning).toBeNull();
    send('pointermove', 2, 1000, 400); // spread: zoom in
    const zoomedW = state.vb.w;
    expect(zoomedW).toBeLessThan(1600);
    send('pointerup', 2, 1000, 400);
    expect(state.pinch).toBeNull();
    expect(state.panning).toMatchObject({ pointerId: 1, startClientX: 600, startClientY: 400, moved: true });
    const x0 = state.vb.x;
    send('pointermove', 1, 550, 400);
    expect(state.vb.x).toBeCloseTo(x0 + 50 * (zoomedW / 1600), 6);
    expect(state.vb.w).toBe(zoomedW);
    send('pointerup', 1, 550, 400);
    expect(state.panning).toBeNull();
    expect(state.touchPointers.size).toBe(0);
  });

  it('a window blur forgets the fingers and the pinch', () => {
    send('pointerdown', 1, 600, 400);
    send('pointerdown', 2, 800, 400);
    expect(state.pinch).not.toBeNull();
    window.dispatchEvent(new Event('blur'));
    expect(state.touchPointers.size).toBe(0);
    expect(state.pinch).toBeNull();
    send('pointerdown', 3, 600, 400); // a fresh first finger pans again
    expect(state.pinch).toBeNull();
    expect(state.panning?.pointerId).toBe(3);
    send('pointerup', 3, 600, 400);
  });
});
