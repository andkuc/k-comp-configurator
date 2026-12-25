// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Breakpoint Single Source (#88, size classes #92): every viewport threshold the UI scripts use, and the media query
// behind it. breakpoints-contract.test.ts pins the CSS `@media` sizes to these values; viewport.ts evaluates them.

/** Size classes (docs/MOBILE_UI_CONCEPT.md §8.2): phone in portrait · tablet in portrait, phone in landscape · desktop. */
export type SizeClass = 'compact' | 'medium' | 'expanded';

/** `compact` up to this width. CSS: `@media (max-width: 599px)`. */
export const COMPACT_MAX_PX = 599;

/** `medium` up to this width; up to here the mobile shell replaces the desktop columns. CSS: `@media (max-width: 1023px)`. */
export const MEDIUM_MAX_PX = 1023;

/** First `medium` width. CSS: `@media (min-width: 600px) and (max-width: 1023px)`. */
export const MEDIUM_MIN_PX = COMPACT_MAX_PX + 1;

/** First desktop width. CSS: `@media (min-width: 1024px)`. */
export const EXPANDED_MIN_PX = MEDIUM_MAX_PX + 1;

/** `short` (phone in landscape) up to this height, below the desktop width only: a low desktop window keeps its layout. */
export const SHORT_MAX_HEIGHT_PX = 500;

/** Without a stored layout preference, the pin legend starts collapsed up to this width (JS only, no CSS rule). */
export const PIN_LEGEND_COMPACT_MAX_PX = 1280;

export interface ViewportQuerySpec {
  /** The media query string handed to `matchMedia()`. */
  readonly media: string;
  /** Size queries: the limits compared with `window.innerWidth` / `innerHeight` where `matchMedia` is missing (jsdom). */
  readonly maxWidthPx?: number;
  readonly maxHeightPx?: number;
  /** Other queries: the answer where `matchMedia` is missing. */
  readonly fallback?: boolean;
}

export const VIEWPORT_QUERIES = {
  compact: { media: `(max-width: ${COMPACT_MAX_PX}px)`, maxWidthPx: COMPACT_MAX_PX },
  mobileShell: { media: `(max-width: ${MEDIUM_MAX_PX}px)`, maxWidthPx: MEDIUM_MAX_PX },
  short: {
    media: `(max-width: ${MEDIUM_MAX_PX}px) and (max-height: ${SHORT_MAX_HEIGHT_PX}px)`,
    maxWidthPx: MEDIUM_MAX_PX,
    maxHeightPx: SHORT_MAX_HEIGHT_PX
  },
  pinLegendCompact: { media: `(max-width: ${PIN_LEGEND_COMPACT_MAX_PX}px)`, maxWidthPx: PIN_LEGEND_COMPACT_MAX_PX },
  // Placement input kind (#72): without matchMedia every device counts as having a fine pointer.
  finePointer: { media: '(any-pointer: fine)', fallback: true },
  // Touch hit sizes at every width (#95): the main pointer is a finger. Same query as the CSS touch blocks.
  coarsePointer: { media: '(pointer: coarse)', fallback: false },
  // Touch help (#95): a finger is possible at all, also on a laptop with a mouse.
  touchPointer: { media: '(any-pointer: coarse)', fallback: false },
  // Motion (#163): where nothing can be asked, everything jumps to its place at once.
  reducedMotion: { media: '(prefers-reduced-motion: reduce)', fallback: true }
} as const satisfies Record<string, ViewportQuerySpec>;

export type ViewportQueryId = keyof typeof VIEWPORT_QUERIES;
