// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Touch Hit Areas in Screen Pixels (#86, #95): rewire handles, wires and board pins never drop below 24 px on screen
// below the desktop width and on touch devices, at any zoom. Desktop with a mouse keeps its SVG-unit sizes. No store/state
// import: callers pass the size class, the view box and the board scale in.

/** WCAG 2.2 SC 2.5.8 minimum target size, in CSS pixels. */
export const MIN_HIT_PX = 24;

/** Base hit sizes in master SVG units, the floor at every zoom (unchanged since before #86). */
export const HANDLE_HIT_R = { desktop: 9, mobile: 15 } as const;
export const SEGMENT_HIT_W = { desktop: 11, mobile: 15 } as const;

export interface HitScale {
  /** Sized for a finger (`usesTouchSizes()`, ui/layout/viewport.ts). */
  mobile: boolean;
  /** Screen pixels per master SVG unit; 0 on desktop or while the canvas has no size (base sizes apply). */
  pxPerUnit: number;
}

/** Screen pixels per master unit for view box `vb` in an SVG box `rect` (`preserveAspectRatio="xMidYMid meet"`). */
export function screenPxPerUnit(rect: { width: number; height: number }, vb: { w: number; h: number }): number {
  if (!(rect.width > 0) || !(rect.height > 0) || !(vb.w > 0) || !(vb.h > 0)) return 0;
  return Math.min(rect.width / vb.w, rect.height / vb.h);
}

/** Reads the hit scale of `#masterSvg`; desktop never measures the canvas (no extra layout read). */
export function readHitScale(mobile: boolean, vb: { w: number; h: number }): HitScale {
  if (!mobile) return { mobile, pxPerUnit: 0 };
  const svg = document.getElementById('masterSvg');
  return { mobile, pxPerUnit: svg ? screenPxPerUnit(svg.getBoundingClientRect(), vb) : 0 };
}

/** Smallest extent in local units that covers `px` screen pixels, rounded up to 0.1; never below `base`. */
function atLeast(base: number, px: number, pxPerLocalUnit: number): number {
  if (!(pxPerLocalUnit > 0)) return base;
  const need = Math.ceil((px / pxPerLocalUnit) * 10) / 10;
  return need > base ? need : base;
}

/** Radius for a round hit area (diameter ≥ 24 px on screen). */
export function hitRadius(baseR: number, pxPerLocalUnit: number): number {
  return atLeast(baseR, MIN_HIT_PX / 2, pxPerLocalUnit);
}

/** Stroke width for a line hit area (≥ 24 px across on screen). */
export function hitStrokeWidth(baseW: number, pxPerLocalUnit: number): number {
  return atLeast(baseW, MIN_HIT_PX, pxPerLocalUnit);
}

export function handleHitRadius(scale: HitScale): string {
  return String(hitRadius(scale.mobile ? HANDLE_HIT_R.mobile : HANDLE_HIT_R.desktop, scale.pxPerUnit));
}

export function segmentHitWidth(scale: HitScale): string {
  return String(hitStrokeWidth(scale.mobile ? SEGMENT_HIT_W.mobile : SEGMENT_HIT_W.desktop, scale.pxPerUnit));
}

/** Whole-wire hit area (curved wires, feeders): `base` units, which render in `data-hit-w`, or as wide as a segment. */
export function pathHitWidth(scale: HitScale, base: string): string {
  return scale.mobile ? segmentHitWidth(scale) : base;
}

function setIfChanged(el: Element, name: string, value: string): void {
  if (el.getAttribute(name) !== value) el.setAttribute(name, value);
}

/**
 * Re-sizes the hit areas under `root` in place (zoom end, viewport resize or class change), without a re-render.
 * Board pins live inside `#boardMount`, scaled by `boardScale`; their original radius is kept in `data-hit-r`
 * while they are enlarged and restored exactly once the base size suffices again (desktop, zoomed in).
 */
export function syncHitSizes(root: ParentNode, scale: HitScale, boardScale: number): void {
  const handleR = handleHitRadius(scale);
  root.querySelectorAll('.wire-handle-hit').forEach((el) => setIfChanged(el, 'r', handleR));
  const segW = segmentHitWidth(scale);
  root.querySelectorAll('.wire-seg-hit').forEach((el) => setIfChanged(el, 'stroke-width', segW));
  root.querySelectorAll('.wire-hit-path').forEach((el) => {
    setIfChanged(el, 'stroke-width', pathHitWidth(scale, el.getAttribute('data-hit-w') ?? segW));
  });

  const pinPxPerUnit = scale.pxPerUnit * (boardScale > 0 ? boardScale : 1);
  root.querySelectorAll('#boardMount circle.kcomp-pin-hit').forEach((el) => {
    const orig = el.getAttribute('data-hit-r') ?? el.getAttribute('r');
    const base = Number(orig);
    if (orig === null || !Number.isFinite(base) || base <= 0) return;
    const r = hitRadius(base, pinPxPerUnit);
    if (r === base) {
      if (el.hasAttribute('data-hit-r')) {
        el.setAttribute('r', orig);
        el.removeAttribute('data-hit-r');
      }
      return;
    }
    setIfChanged(el, 'data-hit-r', orig);
    setIfChanged(el, 'r', String(r));
  });
}
