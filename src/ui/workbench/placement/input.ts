// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Click-to-Place Input Kind (#72): which input started a placement — mouse / pen, touch or keyboard — so the
// session can show the ghost at the pointer, at the suggested slot with ✓ / ✕, or at the slot with arrow keys.

export type PlacementInput = 'pointer' | 'touch' | 'keyboard';

/** A click this long after `Enter` / `Space` (Space clicks on key-up) still counts as produced by the key. */
const KEY_CLICK_WINDOW_MS = 1000;

let lastPointerType = '';
let lastPointerAt = 0;
let lastKeyAt = 0;
let tracking = false;

/** Remembers the latest pointer type and activation key press (capture phase, idempotent). */
export function trackPlacementInput(): void {
  if (tracking || typeof document === 'undefined') return;
  tracking = true;
  document.addEventListener('pointerdown', (e: PointerEvent) => {
    lastPointerType = e.pointerType || '';
    lastPointerAt = performance.now();
  }, true);
  document.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') lastKeyAt = performance.now();
  }, true);
}

function consumeKeyClick(): boolean {
  const now = performance.now();
  const byKey = lastKeyAt > lastPointerAt && now - lastKeyAt <= KEY_CLICK_WINDOW_MS;
  lastKeyAt = 0;
  return byKey;
}

function hasFinePointer(): boolean {
  return typeof window.matchMedia !== 'function' || window.matchMedia('(any-pointer: fine)').matches;
}

/**
 * The input kind behind a catalog / palette activation: a key event, or a click a key press produced
 * (`detail === 0` after the latest key press), is `keyboard`; a click after a touch, or on a device without a
 * fine pointer, is `touch`; everything else `pointer`.
 */
export function placementInputFor(e: Event): PlacementInput {
  if (typeof KeyboardEvent !== 'undefined' && e instanceof KeyboardEvent) return 'keyboard';
  if ((e as MouseEvent).detail === 0 && consumeKeyClick()) return 'keyboard';
  const type = (e as PointerEvent).pointerType || lastPointerType;
  if (type === 'touch') return 'touch';
  if (!type && !hasFinePointer()) return 'touch';
  return 'pointer';
}
