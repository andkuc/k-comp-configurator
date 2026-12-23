// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Gesture Helper (#89, concept §8.3): pointer tracking and the tap, drag, long-press, double-tap and two-finger pinch
// state machine for the canvases. DOM-free and viewport-free: a host feeds PointerEvent-like samples in its own
// listener order and acts on the results; the view math (viewBox, pan offsets) stays with the host.

export type PointerKind = 'mouse' | 'touch' | 'pen';

export interface ClientPoint {
  clientX: number;
  clientY: number;
}

/** The fields of a PointerEvent the machine reads (a real PointerEvent fits). */
export interface PointerSample extends ClientPoint {
  pointerId: number;
  pointerType: string;
}

export interface GestureThresholds {
  /** A press released within this distance (px) of its start, without having become a drag, is a tap. */
  tapSlopPx: number;
  /** A press becomes a drag once it moves more than this (px), per pointer kind. */
  dragThresholdPx: Readonly<Record<PointerKind, number>>;
  /** A press held this long (ms) without dragging is a long-press (only with an `onLongPress` handler). */
  longPressMs: number;
  /** Moving more than this (px) before `longPressMs` cancels the long-press. */
  longPressSlopPx: number;
  /** A second tap within this time (ms) ... */
  doubleTapMs: number;
  /** ... and this distance (px) of the first one, with the same pointer type, is a double-tap. */
  doubleTapSlopPx: number;
  /** The pinch start distance never counts as less than this (px), so touching fingertips cannot explode the zoom. */
  pinchStartFloorPx: number;
  /** Pinch frames with the fingers closer than this (px) are skipped. */
  pinchMinDistancePx: number;
}

export type GestureThresholdOverrides = Partial<Omit<GestureThresholds, 'dragThresholdPx'>> & {
  /** One value for every pointer kind, or per kind. */
  dragThresholdPx?: number | Partial<Record<PointerKind, number>>;
};

/** Concept §8.3 values; pinch floor and minimum are the Hardware canvas values since #86. */
export const GESTURE_DEFAULTS: Readonly<GestureThresholds> = Object.freeze({
  tapSlopPx: 8,
  dragThresholdPx: Object.freeze({ mouse: 4, touch: 8, pen: 8 }),
  longPressMs: 500,
  longPressSlopPx: 8,
  doubleTapMs: 300,
  doubleTapSlopPx: 24,
  pinchStartFloorPx: 10,
  pinchMinDistancePx: 4
});

export function resolveGestureThresholds(overrides: GestureThresholdOverrides = {}): GestureThresholds {
  const { dragThresholdPx: drag, ...rest } = overrides;
  const perKind = typeof drag === 'number' ? { mouse: drag, touch: drag, pen: drag } : (drag ?? {});
  return { ...GESTURE_DEFAULTS, ...rest, dragThresholdPx: { ...GESTURE_DEFAULTS.dragThresholdPx, ...perKind } };
}

/** `touch` and `pen` as reported; mouse and anything else (`''`, unknown types) count as `mouse`. */
export function pointerKind(pointerType: string): PointerKind {
  return pointerType === 'touch' || pointerType === 'pen' ? pointerType : 'mouse';
}

export function pointerDistance(a: ClientPoint, b: ClientPoint): number {
  return Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
}

/** `idle`: no claimed gesture (contacts are tracked independently); `held`: a long-press consumed the press. */
export type GesturePhase = 'idle' | 'pending' | 'dragging' | 'held' | 'pinching';

export interface PinchStart {
  /** Finger distance at the start (px, at least `pinchStartFloorPx`). */
  startDist: number;
  midX: number;
  midY: number;
  /** Phase of the single-pointer press the pinch cancelled, or `null` when there was none. */
  cancelled: 'pending' | 'dragging' | 'held' | null;
}

export interface PinchFrame {
  dist: number;
  midX: number;
  midY: number;
  /** `startDist / dist`: below 1 the fingers spread (zoom in), above 1 they close. */
  scale: number;
}

export interface PinchEnd {
  /** The finger still down: it continues as a press that is already dragging, or `null` when none is left. */
  handoff: (ClientPoint & { pointerId: number }) | null;
}

export interface PressMove {
  pointerId: number;
  dx: number;
  dy: number;
  dragging: boolean;
  /** True exactly on the move that crossed the drag threshold. */
  dragStarted: boolean;
}

interface PressInfo extends ClientPoint {
  pointerId: number;
  pointerType: string;
}

export type PressEnd =
  | (PressInfo & { kind: 'tap'; count: 1 | 2 })
  | (PressInfo & { kind: 'drag' | 'long-press' | 'none' });

export type LongPress = PressInfo;

export interface GestureMachineOptions {
  thresholds?: GestureThresholdOverrides;
  /** Contact storage; pass a shared map when other code reads the tracked pointers. */
  contacts?: Map<number, ClientPoint>;
  /** Pointer types that count as pinch contacts (default: touch). */
  contactTypes?: readonly string[];
  /** Without it the machine never starts a long-press timer. */
  onLongPress?: (press: LongPress) => void;
  /** Which presses can become a long-press (default: all). A held press no longer drags, so rule out where that hurts. */
  holds?: (press: PointerSample) => boolean;
}

export interface GestureMachine {
  readonly phase: GesturePhase;
  readonly contactCount: number;
  readonly thresholds: Readonly<GestureThresholds>;
  /** Records a contact (only `contactTypes`) and returns the contact count. */
  addContact(e: PointerSample): number;
  moveContact(e: PointerSample): void;
  /** Removes a contact; ends a running pinch once fewer than two remain. */
  liftContact(e: PointerSample): PinchEnd | null;
  /** Pinch priority: the second contact starts the pinch and cancels any single-pointer press. */
  beginPinch(): PinchStart | null;
  pinchFrame(): PinchFrame | null;
  /** Claims `e` as the single-pointer gesture (replaces an earlier press; ignored while pinching). */
  press(e: PointerSample): boolean;
  movePress(e: PointerSample): PressMove | null;
  releasePress(e: PointerSample): PressEnd | null;
  /** `pointercancel`: the press ends without a result and breaks a tap sequence. */
  cancelPress(): void;
  /** Forgets contacts, pinch, press, timers and the last tap (window blur). */
  reset(): void;
}

interface PressState extends PressInfo {
  startX: number;
  startY: number;
  dragged: boolean;
  held: boolean;
}

interface Pinch {
  startDist: number;
}

interface LastTap extends ClientPoint {
  pointerType: string;
  time: number;
}

export function createGestureMachine(options: GestureMachineOptions = {}): GestureMachine {
  const thresholds = resolveGestureThresholds(options.thresholds);
  const contacts = options.contacts ?? new Map<number, ClientPoint>();
  const contactTypes = options.contactTypes ?? ['touch'];
  const contactTypeOf = new Map<number, string>();
  const onLongPress = options.onLongPress;
  const holds = options.holds;
  let press: PressState | null = null;
  let pinch: Pinch | null = null;
  let lastTap: LastTap | null = null;
  let longPressTimer: ReturnType<typeof setTimeout> | null = null;

  const clearLongPress = (): void => {
    if (longPressTimer !== null) clearTimeout(longPressTimer);
    longPressTimer = null;
  };
  const pressPhase = (p: PressState): 'pending' | 'dragging' | 'held' =>
    p.held ? 'held' : p.dragged ? 'dragging' : 'pending';
  const info = (p: PressState): PressInfo =>
    ({ pointerId: p.pointerId, pointerType: p.pointerType, clientX: p.clientX, clientY: p.clientY });
  const firstTwo = (): [ClientPoint, ClientPoint] | null => {
    if (contacts.size < 2) return null;
    const it = contacts.values();
    return [it.next().value as ClientPoint, it.next().value as ClientPoint];
  };
  const midpoint = (a: ClientPoint, b: ClientPoint) => ({ midX: (a.clientX + b.clientX) / 2, midY: (a.clientY + b.clientY) / 2 });

  return {
    get phase(): GesturePhase {
      if (pinch) return 'pinching';
      return press ? pressPhase(press) : 'idle';
    },
    get contactCount(): number {
      return contacts.size;
    },
    thresholds,

    addContact(e) {
      if (contactTypes.includes(e.pointerType)) {
        if (contacts.size === 0) contactTypeOf.clear(); // the shared map may have been cleared elsewhere
        contacts.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
        contactTypeOf.set(e.pointerId, e.pointerType);
      }
      return contacts.size;
    },

    moveContact(e) {
      if (contactTypes.includes(e.pointerType) && contacts.has(e.pointerId)) {
        contacts.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
      }
    },

    liftContact(e) {
      contacts.delete(e.pointerId);
      contactTypeOf.delete(e.pointerId);
      if (!pinch || contacts.size >= 2) return null;
      pinch = null;
      const rest = contacts.size === 1 ? contacts.entries().next().value as [number, ClientPoint] : null;
      if (!rest) return { handoff: null };
      const [pointerId, pt] = rest;
      press = {
        pointerId,
        pointerType: contactTypeOf.get(pointerId) ?? contactTypes[0] ?? 'touch',
        clientX: pt.clientX,
        clientY: pt.clientY,
        startX: pt.clientX,
        startY: pt.clientY,
        dragged: true,
        held: false
      };
      return { handoff: { pointerId, clientX: pt.clientX, clientY: pt.clientY } };
    },

    beginPinch() {
      if (pinch || contacts.size !== 2) return null;
      const [a, b] = firstTwo()!;
      const cancelled = press ? pressPhase(press) : null;
      clearLongPress();
      press = null;
      lastTap = null; // a pinch breaks a tap sequence
      pinch = { startDist: Math.max(pointerDistance(a, b), thresholds.pinchStartFloorPx) };
      return { startDist: pinch.startDist, ...midpoint(a, b), cancelled };
    },

    pinchFrame() {
      const pts = pinch ? firstTwo() : null;
      if (!pinch || !pts) return null;
      const dist = pointerDistance(pts[0], pts[1]);
      if (dist < thresholds.pinchMinDistancePx) return null;
      return { dist, ...midpoint(pts[0], pts[1]), scale: pinch.startDist / dist };
    },

    press(e) {
      if (pinch) return false;
      clearLongPress();
      const p: PressState = {
        pointerId: e.pointerId,
        pointerType: e.pointerType,
        clientX: e.clientX,
        clientY: e.clientY,
        startX: e.clientX,
        startY: e.clientY,
        dragged: false,
        held: false
      };
      press = p;
      if (onLongPress && (!holds || holds(e))) {
        longPressTimer = setTimeout(() => {
          longPressTimer = null;
          if (press !== p || p.dragged) return;
          p.held = true;
          onLongPress(info(p));
        }, thresholds.longPressMs);
      }
      return true;
    },

    movePress(e) {
      const p = press;
      if (!p || p.pointerId !== e.pointerId || p.held) return null;
      p.clientX = e.clientX;
      p.clientY = e.clientY;
      const dx = e.clientX - p.startX;
      const dy = e.clientY - p.startY;
      const dist = Math.hypot(dx, dy);
      let dragStarted = false;
      if (!p.dragged && dist > thresholds.dragThresholdPx[pointerKind(p.pointerType)]) {
        p.dragged = true;
        dragStarted = true;
      }
      if (p.dragged || dist > thresholds.longPressSlopPx) clearLongPress();
      return { pointerId: p.pointerId, dx, dy, dragging: p.dragged, dragStarted };
    },

    releasePress(e) {
      const p = press;
      if (!p || p.pointerId !== e.pointerId) return null;
      clearLongPress();
      press = null;
      const end: PressInfo = { pointerId: p.pointerId, pointerType: p.pointerType, clientX: e.clientX, clientY: e.clientY };
      const slipped = Math.hypot(e.clientX - p.startX, e.clientY - p.startY) > thresholds.tapSlopPx;
      if (p.held || p.dragged || slipped) {
        lastTap = null; // only taps chain into a double-tap
        return { ...end, kind: p.held ? 'long-press' : p.dragged ? 'drag' : 'none' };
      }
      const now = Date.now();
      const prev = lastTap;
      const double = !!prev && prev.pointerType === p.pointerType && now - prev.time <= thresholds.doubleTapMs &&
        pointerDistance(prev, e) <= thresholds.doubleTapSlopPx;
      lastTap = double ? null : { pointerType: p.pointerType, clientX: e.clientX, clientY: e.clientY, time: now };
      return { ...end, kind: 'tap', count: double ? 2 : 1 };
    },

    cancelPress() {
      clearLongPress();
      press = null;
      lastTap = null;
    },

    reset() {
      clearLongPress();
      contacts.clear();
      contactTypeOf.clear();
      press = null;
      pinch = null;
      lastTap = null;
    }
  };
}
