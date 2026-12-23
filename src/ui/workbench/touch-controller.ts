// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Hardware Canvas Touch (#95, concept §8.3): one finger on #masterSvg. It pans, or drags what is already selected; taps
// and long-presses go to the touch model (ui/input/touch-model.ts). events.ts feeds the pointer events in and owns pan and
// pinch. The kind of pointer decides, not the device: mouse handlers never see a finger, and touch laptops keep both.
import { t } from '../../i18n/index';
import { appBus } from '../../store/bus';
import { openActionSheet } from '../input/action-sheet';
import type { ClientPoint, PointerSample, PressEnd } from '../input/gestures';
import { createTouchModel, touchTargetsOf, type TouchTarget } from '../input/touch-model';
import { canvasDrags } from './canvas-drag';
import { clearCanvasSelection, getPendingLink } from './canvas-selection';
import { setHoveredNet } from './wires/net-highlight';

/** A tap counts for the nearest pin up to this far away (px); pin hit areas overlap when the board is small. */
const PIN_REACH_PX = 12;

export interface CanvasTouchHost {
  startPan(e: PointerEvent): void;
  /** Ends a pan or drag that runs for the current press (the long-press takes over). */
  stopPress(): void;
  fit(): void;
}

export interface CanvasTouch {
  /** First finger down: starts a drag of the selection or a pan. */
  down(e: PointerEvent): void;
  /** Pen contact: the pen works like the mouse, but can hold for the action sheet. */
  penDown(e: PointerEvent): void;
  /** End of the press as the gesture machine saw it. */
  up(end: PressEnd | null): void;
  /** Whether holding this press opens something. */
  holds(press: PointerSample): boolean;
  longPress(at: ClientPoint): void;
  /** Hides the pinned info: the view moves, another tool takes over. */
  dismiss(): void;
}

interface Press {
  pointerId: number;
  stack: Element[];
}

/** Distance to the centre of a round target, to the centre line of a long one. */
function pinDistance(el: Element, at: ClientPoint): number {
  const r = el.getBoundingClientRect();
  const inset = Math.min(r.width, r.height) / 2;
  const off = (v: number, lo: number, hi: number): number => Math.max(lo + inset - v, 0, v - (hi - inset));
  return Math.hypot(off(at.clientX, r.left, r.right), off(at.clientY, r.top, r.bottom));
}

export function bindCanvasTouch(svg: SVGSVGElement, host: CanvasTouchHost): CanvasTouch {
  let press: Press | null = null;
  /** The last contact was a finger, or a pen that held: its click, double click and context menu are not for the canvas. */
  let claimed = false;
  let penContact = false;

  const tip = (): HTMLElement | null => document.getElementById('boardTooltip');
  const isInfoShown = (): boolean => Boolean(tip()?.classList.contains('is-pinned') && !tip()?.classList.contains('hidden'));
  const hideInfo = (): void => {
    if (!isInfoShown()) return;
    setHoveredNet(null);
    appBus.emit('tooltip:hide');
  };

  const model = createTouchModel({
    showInfo(info, at) {
      if (info.netId) setHoveredNet(info.netId);
      appBus.emit('tooltip:pin', { html: info.html, at });
    },
    hideInfo,
    isInfoShown,
    openActions: (spec) => openActionSheet(spec, t('modal.close')),
    clearSelection: clearCanvasSelection,
    fit: host.fit
  });

  const stackAt = (e: PointerEvent): Element[] => {
    const stack = document.elementsFromPoint?.(e.clientX, e.clientY).filter((el) => svg.contains(el) && el !== svg) ?? [];
    return stack.length || !(e.target instanceof Element) ? stack : [e.target];
  };

  /** What the finger means: the nearest pin in reach that nothing covers, otherwise the topmost element. */
  const chainAt = (stack: Element[], at: ClientPoint, linking: boolean): TouchTarget[] => {
    let best: { chain: TouchTarget[]; dist: number } | null = null;
    for (const el of stack) {
      const chain = touchTargetsOf(el, svg);
      const target = chain[0];
      if (target?.pin && (!linking || target.link)) {
        const dist = pinDistance(el, at);
        if (dist <= PIN_REACH_PX && (!best || dist < best.dist - 1)) best = { chain, dist };
      }
      if (target?.solid || target?.direct) break;
    }
    return best?.chain ?? (stack[0] ? touchTargetsOf(stack[0], svg) : []);
  };

  /** A selected element wins over what lies above it; of several the nearest pin, then the topmost. */
  const dragTarget = (stack: Element[], at: ClientPoint): TouchTarget | null => {
    let best: { target: TouchTarget; dist: number } | null = null;
    for (const el of stack) {
      const target = touchTargetsOf(el, svg).find((x) => !x.direct);
      if (!target?.drag || !target.isSelected?.()) continue;
      const dist = target.pin ? pinDistance(el, at) : PIN_REACH_PX;
      if (!best || dist < best.dist) best = { target, dist };
    }
    return best?.target ?? null;
  };

  svg.addEventListener('pointerdown', (e) => { claimed = e.pointerType === 'touch'; penContact = false; }, true);
  svg.addEventListener('click', (e) => {
    if (!claimed) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    // Popovers close on a click elsewhere: they still get one, just not from a canvas element
    svg.parentElement?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  }, true);
  svg.addEventListener('dblclick', (e) => {
    if (claimed) e.stopImmediatePropagation();
  }, true);
  // Android opens the context menu on a long-press by itself; the action sheet is the only answer to that
  svg.addEventListener('contextmenu', (e) => {
    if (!claimed && !penContact) return;
    e.stopImmediatePropagation();
    e.preventDefault();
  }, true);
  document.addEventListener('pointerdown', (e) => {
    if (!(e.target instanceof Node) || !svg.contains(e.target)) hideInfo();
  }, true);

  return {
    down(e) {
      e.stopImmediatePropagation();
      e.preventDefault();
      const stack = stackAt(e);
      press = { pointerId: e.pointerId, stack };
      const target = dragTarget(stack, e);
      const dragging = canvasDrags.begin(e, () => {
        const handlers = target?.drag?.(e) ?? null;
        // A finger that lifts in place is a tap; the model decides what it does.
        return handlers && { ...handlers, release: undefined, move(ev) { hideInfo(); handlers.move(ev); } };
      });
      if (!dragging) host.startPan(e);
    },

    penDown(e) {
      penContact = e.button === 0;
      press = penContact ? { pointerId: e.pointerId, stack: stackAt(e) } : null;
    },

    up(end) {
      const stack = press?.pointerId === end?.pointerId ? press?.stack : null;
      press = null;
      if (!claimed || !stack || end?.kind !== 'tap') return;
      const link = getPendingLink();
      const chain = chainAt(stack, end, Boolean(link));
      if (!link) {
        model.tap(chain, end, end.count);
        return;
      }
      model.dismiss();
      const pin = chain.find((x) => x.link);
      if (pin) pin.link?.();
      else link.cancel();
    },

    holds: (p) => press?.pointerId === p.pointerId && !getPendingLink() && chainAt(press.stack, p, false).some((x) => x.actions),

    longPress(at) {
      if (!press) return;
      const { stack } = press;
      press = null;
      claimed = true;
      host.stopPress();
      appBus.emit('tooltip:hide');
      model.longPress(chainAt(stack, at, false));
    },

    dismiss: () => model.dismiss()
  };
}
