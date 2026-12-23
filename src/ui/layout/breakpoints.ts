// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Breakpoint Single Source (#88): every viewport threshold the UI scripts use, and the media query behind it.
// breakpoints-contract.test.ts pins the CSS `@media` widths to these values; src/ui/layout/viewport.ts evaluates them.

/** Compact (phone / small tablet) layout up to this width. CSS: `@media (max-width: 960px)`. */
export const COMPACT_MAX_PX = 960;

/** First desktop width. CSS: `@media (min-width: 961px)`. */
export const EXPANDED_MIN_PX = COMPACT_MAX_PX + 1;

/** Without a stored layout preference, the pin legend starts collapsed up to this width (JS only, no CSS rule). */
export const PIN_LEGEND_COMPACT_MAX_PX = 1280;

/**
 * Up to this width the topbar has no room for the project name next to the workspace button (JS only, no CSS rule:
 * compact-topbar.ts sets `.is-narrow`). #92 replaces it with the `compact` size class.
 */
export const TOPBAR_NARROW_MAX_PX = 559;

export interface ViewportQuerySpec {
  /** The media query string handed to `matchMedia()`. */
  readonly media: string;
  /** Width queries: the answer from `window.innerWidth` where `matchMedia` is missing (jsdom). */
  readonly maxWidthPx?: number;
  /** Non-width queries: the answer where `matchMedia` is missing. */
  readonly fallback?: boolean;
}

export const VIEWPORT_QUERIES = {
  compact: { media: `(max-width: ${COMPACT_MAX_PX}px)`, maxWidthPx: COMPACT_MAX_PX },
  pinLegendCompact: { media: `(max-width: ${PIN_LEGEND_COMPACT_MAX_PX}px)`, maxWidthPx: PIN_LEGEND_COMPACT_MAX_PX },
  topbarNarrow: { media: `(max-width: ${TOPBAR_NARROW_MAX_PX}px)`, maxWidthPx: TOPBAR_NARROW_MAX_PX },
  // Placement input kind (#72): without matchMedia every device counts as having a fine pointer.
  finePointer: { media: '(any-pointer: fine)', fallback: true }
} as const satisfies Record<string, ViewportQuerySpec>;

export type ViewportQueryId = keyof typeof VIEWPORT_QUERIES;
