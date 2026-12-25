// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Mouse, Finger, Wheel & Keyboard on the Section View (#163, concept §4.2): Turns Events Into Steps, Knows No Geometry

/** Distance at which the line catches a stop (px). */
const SNAP_PX = { mouse: 5, touch: 9 } as const;
/** One notch of a wheel is 100 px: half a millimetre for the line, one height for the plan. */
const WHEEL_UM_PER_PX = 5;
const WHEEL_LEVEL_PX = 100;
const LINE_HEIGHT_PX = 33;

const KEY_STEP_UM = 100;
const KEY_BIG_STEP_UM = 1_000;
/** Up and right are up on the screen, for both grips. */
const KEY_DIRECTION: Readonly<Record<string, 1 | -1>> = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 };

export type CutGrip = 'a' | 'b';

export interface CutActions {
  /** Top edge of the grip's line in its picture (px). */
  gripY(grip: CutGrip): number;
  /** Moves a line to a height in its picture (px), to a stop if one is near. */
  dragTo(grip: CutGrip, yPx: number, snapPx: number): void;
  /** Up on the screen is positive. */
  nudge(grip: CutGrip, um: number): void;
  /** To the next stop: 1 up, -1 down on the screen. */
  step(grip: CutGrip, direction: 1 | -1): void;
  toEnd(grip: CutGrip, end: 1 | -1): void;
  /** The wheel over the section; stops at the places worth a look. */
  leaf(um: number): void;
  hover(view: 'section' | 'plan', at: readonly [number, number] | null): void;
  /** Click or tap in the section. */
  pick(at: readonly [number, number]): void;
  /** Tap in the plan. */
  tapPlan(at: readonly [number, number], snapPx: number): void;
}

export interface CutHandsTarget {
  readonly root: HTMLElement;
  /** Scrolls when the pictures do not fit. The wheel belongs to it then. */
  readonly scroller: HTMLElement;
  /** The height of the plan can be changed. */
  readonly hasHeight: boolean;
}

function placeIn(svg: Element, e: MouseEvent): readonly [number, number] {
  const r = svg.getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
}

export function bindCutHands({ root, scroller, hasHeight }: CutHandsTarget, act: CutActions): void {
  const section = root.querySelector<SVGElement>('[data-cut-svg="section"]')!;
  const plan = root.querySelector<SVGElement>('[data-cut-svg="plan"]')!;
  const gripA = root.querySelector<HTMLElement>('[data-cut-grip="a"]')!;
  /** A click does not tell everywhere what made it. */
  let isTouch = false;

  /** Follows the pointer from here on; `offset` keeps the grip under the finger where it was taken. */
  const drag = (el: HTMLElement | SVGElement, grip: CutGrip, down: PointerEvent, picture: Element, offset: number): void => {
    const snap = SNAP_PX[down.pointerType === 'mouse' ? 'mouse' : 'touch'];
    el.setPointerCapture?.(down.pointerId);
    const move = (e: Event): void => {
      if ((e as PointerEvent).pointerId === down.pointerId) act.dragTo(grip, placeIn(picture, e as PointerEvent)[1] - offset, snap);
    };
    const end = (e: Event): void => {
      if ((e as PointerEvent).pointerId !== down.pointerId) return;
      el.removeEventListener('pointermove', move);
      for (const type of ['pointerup', 'pointercancel']) el.removeEventListener(type, end);
    };
    el.addEventListener('pointermove', move);
    for (const type of ['pointerup', 'pointercancel']) el.addEventListener(type, end);
  };

  for (const el of root.querySelectorAll<HTMLElement>('[data-cut-grip]')) {
    const grip = el.dataset.cutGrip as CutGrip;
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const picture = grip === 'a' ? plan : section;
      el.focus({ preventScroll: true });
      drag(el, grip, e, picture, placeIn(picture, e)[1] - act.gripY(grip));
      e.preventDefault(); // no text selection; the focus is set already
    });
    el.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const direction = KEY_DIRECTION[e.key];
      if (direction) act.nudge(grip, direction * (e.shiftKey ? KEY_BIG_STEP_UM : KEY_STEP_UM));
      else if (e.key === 'PageUp') act.step(grip, 1);
      else if (e.key === 'PageDown') act.step(grip, -1);
      else if (e.key === 'Home') act.toEnd(grip, -1);
      else if (e.key === 'End') act.toEnd(grip, 1);
      else return;
      e.preventDefault();
      e.stopPropagation(); // the arrows would move the selected part as well
    });
  }

  // The mouse drags the line from anywhere in the plan. A finger scrolls the page there, and a tap sets the line.
  plan.addEventListener('pointerdown', (e) => {
    isTouch = e.pointerType !== 'mouse';
    if (isTouch || e.button !== 0) return;
    gripA.focus({ preventScroll: true });
    act.dragTo('a', placeIn(plan, e)[1], SNAP_PX.mouse);
    drag(plan, 'a', e, plan, 0);
    e.preventDefault();
  });
  plan.addEventListener('click', (e) => { if (isTouch) act.tapPlan(placeIn(plan, e), SNAP_PX.touch); });
  section.addEventListener('pointerdown', (e) => { isTouch = e.pointerType !== 'mouse'; });
  section.addEventListener('click', (e) => act.pick(placeIn(section, e)));
  for (const [view, svg] of [['section', section], ['plan', plan]] as const) {
    svg.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && !e.buttons) act.hover(view, placeIn(svg, e)); });
    svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') act.hover(view, null); });
  }

  let turned = 0;
  const onWheel = (svg: SVGElement, leaf: (deltaPx: number) => void): void => {
    svg.addEventListener('wheel', (e) => {
      if (e.ctrlKey || !e.deltaY || scroller.scrollHeight > scroller.clientHeight + 1) return;
      e.preventDefault();
      leaf(e.deltaMode ? e.deltaY * LINE_HEIGHT_PX : e.deltaY);
    }, { passive: false });
  };
  onWheel(section, (px) => act.leaf(px * WHEEL_UM_PER_PX));
  onWheel(plan, (px) => {
    if (!hasHeight) return act.leaf(px * WHEEL_UM_PER_PX);
    turned = turned * px < 0 ? px : turned + px;
    if (Math.abs(turned) < WHEEL_LEVEL_PX) return;
    act.step('b', turned > 0 ? -1 : 1);
    turned = 0;
  });
}
