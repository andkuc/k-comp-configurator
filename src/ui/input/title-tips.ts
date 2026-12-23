// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// `title` Tooltips for Fingers (#97, concept §8.3): the browser shows them on hover only. Holding a finger on a control
// shows its text without triggering it; on something that does nothing (a badge, a locked button) a tap is enough.
// Mouse, pen, keyboard and screen readers keep the native tooltip and the accessible description.
import { getVisibleArea } from '../layout/viewport';
import { GESTURE_DEFAULTS, pointerDistance, type ClientPoint } from './gestures';

/** A tap here has an effect of its own, so only holding shows the text. */
const CONTROL = 'button, a[href], input, select, textarea, label, summary, [tabindex="0"]:not(.dialog-body), [contenteditable], .is-clickable';
/** Long presses that belong to somebody else: text selection, native pickers, sliders, repeating arrows, the canvases. */
const OWN_HOLD = 'input:not([type="checkbox"], [type="radio"], [type="button"]), select, textarea, [contenteditable], [data-nudge], svg#masterSvg, canvas';
/** Room between the element and the text, and to the edges of the visible area (px). */
const GAP_PX = 8;

function isLocked(control: Element | null): boolean {
  return control?.matches(':disabled') ?? false;
}

function show(tip: HTMLElement, el: Element): void {
  tip.textContent = el.getAttribute('title');
  tip.style.left = '0px';
  tip.style.top = '0px';
  tip.classList.remove('hidden');
  const at = el.getBoundingClientRect();
  const box = tip.getBoundingClientRect();
  const { top, bottom, width } = getVisibleArea();
  const above = at.top - box.height - GAP_PX;
  const y = above >= top + GAP_PX ? above : Math.min(at.bottom + GAP_PX, bottom - box.height - GAP_PX);
  tip.style.top = `${Math.max(top + GAP_PX, y)}px`;
  tip.style.left = `${Math.max(GAP_PX, Math.min(width - box.width - GAP_PX, at.left + at.width / 2 - box.width / 2))}px`;
}

/** Binds the whole page (once, from main.ts). Returns the unsubscribe function. */
export function bindTitleTips(): () => void {
  const tip = document.createElement('div');
  tip.className = 'title-tip hidden';
  tip.setAttribute('aria-hidden', 'true'); // screen readers already read the title
  document.body.appendChild(tip);

  let press: (ClientPoint & { pointerId: number; el: Element; tap: boolean; timer: ReturnType<typeof setTimeout> | null }) | null = null;
  /** The press showed its text: neither its click nor its context menu means anything. */
  let consumed = false;
  const abort = new AbortController();
  const listen = <K extends keyof DocumentEventMap>(type: K, fn: (e: DocumentEventMap[K]) => void): void =>
    document.addEventListener(type, fn, { capture: true, signal: abort.signal });

  const hide = (): void => tip.classList.add('hidden');
  const drop = (): void => {
    if (press?.timer) clearTimeout(press.timer);
    press = null;
  };

  listen('pointerdown', (e) => {
    drop();
    hide();
    consumed = false;
    if (e.pointerType !== 'touch' || !e.isPrimary) return;
    const target = e.target as Element | null;
    const el = target?.closest('[title]');
    if (!target || !el?.getAttribute('title') || target.closest(OWN_HOLD)) return;
    const control = target.closest(CONTROL);
    const timer = setTimeout(() => {
      if (!press) return;
      press = null;
      if (!el.isConnected) return;
      consumed = true;
      show(tip, el);
    }, GESTURE_DEFAULTS.longPressMs);
    press = { pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY, el, tap: !control || isLocked(control), timer };
  });
  listen('pointermove', (e) => {
    if (e.pointerId === press?.pointerId && pointerDistance(press, e) > GESTURE_DEFAULTS.longPressSlopPx) drop();
  });
  listen('pointercancel', drop); // the page scrolls
  listen('pointerup', (e) => {
    if (e.pointerId !== press?.pointerId) return;
    const { el, tap } = press;
    drop();
    if (tap) show(tip, el);
  });
  listen('click', (e) => {
    if (!consumed || e.detail === 0) return; // keys and scripts click without a pointer
    consumed = false;
    e.preventDefault();
    e.stopImmediatePropagation();
  });
  listen('contextmenu', (e) => {
    if (consumed) e.preventDefault();
  });
  listen('scroll', hide);
  listen('keydown', hide);
  window.addEventListener('resize', hide, { signal: abort.signal });

  return () => {
    abort.abort();
    drop();
    tip.remove();
  };
}
