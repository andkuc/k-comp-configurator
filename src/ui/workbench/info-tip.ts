// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Canvas Info (#95): the one way an element of the Hardware canvas explains itself. Mouse and pen get a tooltip on hover,
// a finger gets the same content pinned next to it (touch-model.ts). Hover ignores touch: its enter/leave come with a tap.
import { appBus } from '../../store/bus';
import { setTouchTarget, type TouchInfo, type TouchTarget } from '../input/touch-model';
import { canvasDrags } from './canvas-drag';
import { setHoveredNet } from './wires/net-highlight';

/** What there is to say right now; `null`: nothing. `touch`: the hints name taps instead of clicks. */
export type CanvasInfo = (touch: boolean) => TouchInfo | null;

const isTouch = (e: Event): boolean => (e as PointerEvent).pointerType === 'touch';

/** Hover side only: tooltip and net highlight. `follow: false` leaves the tooltip where the pointer came in. */
export function bindHoverTip(el: Element, info: CanvasInfo, follow = true): void {
  let netShown = false;
  el.addEventListener('pointerenter', (ev) => {
    if (isTouch(ev) || canvasDrags.active) return;
    const tip = info(false);
    if (!tip) return;
    netShown = Boolean(tip.netId);
    if (tip.netId) setHoveredNet(tip.netId);
    appBus.emit('tooltip:showCustom', { html: tip.html, ev });
  });
  if (follow) {
    el.addEventListener('pointermove', (ev) => {
      if (!isTouch(ev) && !canvasDrags.active) appBus.emit('tooltip:move', { ev });
    });
  }
  el.addEventListener('pointerleave', (ev) => {
    if (isTouch(ev)) return;
    if (netShown && !canvasDrags.active) setHoveredNet(null);
    appBus.emit('tooltip:hide');
  });
}

/** Hover tooltip and touch target in one; both say the same. */
export function bindCanvasInfo(el: Element, info: CanvasInfo, target: Omit<TouchTarget, 'info'>): void {
  bindHoverTip(el, info);
  setTouchTarget(el, { ...target, info: () => info(true) });
}
