// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Viewport Service (#88): the only module that reads the window size or media queries. Answers come live from
// matchMedia() (the same evaluation as the CSS `@media` rules); without it (jsdom) from window.innerWidth.
import { VIEWPORT_QUERIES, type SizeClass, type ViewportQueryId, type ViewportQuerySpec } from './breakpoints';

function mediaList(id: ViewportQueryId): MediaQueryList | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null;
  return window.matchMedia(VIEWPORT_QUERIES[id].media);
}

/** Current answer to a registered query, read on every call (no cache). */
export function matchesViewport(id: ViewportQueryId): boolean {
  const mql = mediaList(id);
  if (mql) return mql.matches;
  const spec: ViewportQuerySpec = VIEWPORT_QUERIES[id];
  if (spec.maxWidthPx === undefined) return spec.fallback ?? false;
  if (typeof window === 'undefined') return false;
  return window.innerWidth <= spec.maxWidthPx && window.innerHeight <= (spec.maxHeightPx ?? Infinity);
}

/** Size class of the window: `compact` < 600 px, `medium` < 1024 px, else `expanded` (the desktop layout). */
export function getSizeClass(): SizeClass {
  if (matchesViewport('compact')) return 'compact';
  return matchesViewport('mobileShell') ? 'medium' : 'expanded';
}

/** Compact and medium: section nav, ⋯ menu and touch-sized canvas chrome instead of the desktop columns. */
export function isMobileShell(): boolean {
  return matchesViewport('mobileShell');
}

/** Compact: Hardware shows one panel at a time, so whatever happens on the board needs a switch to it first. */
export function isSinglePanel(): boolean {
  return matchesViewport('compact');
}

/** Pin legend default without a stored preference (≤ 1280 px: collapsed). */
export function isPinLegendCompactViewport(): boolean {
  return matchesViewport('pinLegendCompact');
}

/** Any fine pointer (mouse, pen, trackpad) attached; true where matchMedia is missing. */
export function hasFinePointer(): boolean {
  return matchesViewport('finePointer');
}

/** Canvas hit areas are sized for a finger: below the desktop width always, above it where touch is the main input. */
export function usesTouchSizes(): boolean {
  return isMobileShell() || matchesViewport('coarsePointer');
}

/** Any touch screen attached; false where matchMedia is missing. */
export function hasTouchPointer(): boolean {
  return matchesViewport('touchPointer');
}

/** The user wants no movement, so things jump to their place; true where matchMedia is missing. */
export function prefersReducedMotion(): boolean {
  return matchesViewport('reducedMotion');
}

/** Layout viewport width in CSS pixels (panel resizers clamp against it). */
export function getViewportWidth(): number {
  return typeof window === 'undefined' ? 0 : window.innerWidth;
}

/** Browser bars and rounding move the visible area by a few pixels; an on-screen keyboard takes far more (px). */
const MIN_COVERED_PX = 60;

/** The on-screen keyboard is open (#97). Counts the page zoom out, so a zoomed page is no keyboard. False without `visualViewport`. */
export function isKeyboardOpen(): boolean {
  const vv = typeof window === 'undefined' ? null : window.visualViewport;
  return !!vv && window.innerHeight - vv.height * vv.scale >= MIN_COVERED_PX;
}

/** Above this page zoom the visible area is small because of the zoom, not because of a keyboard. */
const MAX_UNZOOMED_SCALE = 1.02;

/**
 * How much of the page above `bottom` (client px, e.g. from `getBoundingClientRect()`) the on-screen keyboard covers.
 * Engines shrink only the visual viewport for it, never the layout. 0 without `visualViewport` and while page-zoomed.
 */
export function getCoveredHeightBelow(bottom: number): number {
  const vv = typeof window === 'undefined' ? null : window.visualViewport;
  if (!vv || vv.scale > MAX_UNZOOMED_SCALE) return 0;
  if (window.innerHeight - vv.offsetTop - vv.height < MIN_COVERED_PX) return 0;
  return Math.max(0, Math.ceil(bottom - (vv.offsetTop + vv.height)));
}

/** Height of the on-screen keyboard over the lower end of the page (px); 0 without one. */
export function getKeyboardHeight(): number {
  return typeof window === 'undefined' ? 0 : getCoveredHeightBelow(window.innerHeight);
}

/** The part of the page that is on the screen, above the keyboard (client px), for something placed next to a finger. */
export function getVisibleArea(): { top: number; bottom: number; width: number } {
  const vv = typeof window === 'undefined' ? null : window.visualViewport;
  const top = vv?.offsetTop ?? 0;
  return { top, bottom: top + (vv?.height ?? window.innerHeight), width: getViewportWidth() };
}

/** Calls `listener` when the visible part of the page changes: keyboard, page zoom, panning. Returns the unsubscribe function. */
export function onVisualViewportChange(listener: () => void): () => void {
  const vv = typeof window === 'undefined' ? null : window.visualViewport;
  if (!vv) return () => {};
  vv.addEventListener('resize', listener);
  vv.addEventListener('scroll', listener);
  return () => {
    vv.removeEventListener('resize', listener);
    vv.removeEventListener('scroll', listener);
  };
}

/**
 * Calls `listener` whenever the answer to query `id` flips (matchMedia `change`; without matchMedia a `resize` that
 * crosses the threshold). Returns the unsubscribe function.
 */
export function onViewportChange(id: ViewportQueryId, listener: (matches: boolean) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const mql = mediaList(id);
  if (mql) {
    const onChange = (e: MediaQueryListEvent): void => listener(e.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }
  let last = matchesViewport(id);
  const onResize = (): void => {
    const now = matchesViewport(id);
    if (now === last) return;
    last = now;
    listener(now);
  };
  window.addEventListener('resize', onResize);
  return () => window.removeEventListener('resize', onResize);
}

/** Calls `listener` once per change of the size class, also when the window skips one (rotation, split screen). */
export function onSizeClassChange(listener: (size: SizeClass, previous: SizeClass) => void): () => void {
  let last = getSizeClass();
  const check = (): void => {
    const now = getSizeClass();
    if (now === last) return;
    const previous = last;
    last = now;
    listener(now, previous);
  };
  const offs = [onViewportChange('compact', check), onViewportChange('mobileShell', check)];
  return () => offs.forEach((off) => off());
}

/**
 * Calls `listener` when the canvas has to be fitted anew (#97, MF-18): the size class changed or the device was turned.
 * An orientation that flips at the same width is only a window (or a keyboard) that takes height, not a turned device.
 */
export function onLayoutChange(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const read = () => ({ width: window.innerWidth, portrait: window.innerHeight >= window.innerWidth, size: getSizeClass() });
  let last = read();
  // One event for every step, so the width before the turn is always the real one.
  const onResize = (): void => {
    const now = read();
    const changed = now.size !== last.size || (now.portrait !== last.portrait && now.width !== last.width);
    last = now;
    if (changed) listener();
  };
  window.addEventListener('resize', onResize);
  return () => window.removeEventListener('resize', onResize);
}
