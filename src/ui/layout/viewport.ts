// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Viewport Service (#88): the only module that reads the window size or media queries. Answers come live from
// matchMedia() (the same evaluation as the CSS `@media` rules); without it (jsdom) from window.innerWidth.
import { VIEWPORT_QUERIES, type ViewportQueryId, type ViewportQuerySpec } from './breakpoints';

function mediaList(id: ViewportQueryId): MediaQueryList | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null;
  return window.matchMedia(VIEWPORT_QUERIES[id].media);
}

/** Current answer to a registered query, read on every call (no cache). */
export function matchesViewport(id: ViewportQueryId): boolean {
  const mql = mediaList(id);
  if (mql) return mql.matches;
  const spec: ViewportQuerySpec = VIEWPORT_QUERIES[id];
  if (spec.maxWidthPx !== undefined) return typeof window !== 'undefined' && window.innerWidth <= spec.maxWidthPx;
  return spec.fallback ?? false;
}

/** Compact layout (≤ 960 px): single-panel Hardware view with the bottom nav. */
export function isCompactViewport(): boolean {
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

/** Layout viewport width in CSS pixels (panel resizers clamp against it). */
export function getViewportWidth(): number {
  return typeof window === 'undefined' ? 0 : window.innerWidth;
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
