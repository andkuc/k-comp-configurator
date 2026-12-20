// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Part Body Geometry for Automatic Pin Labels (#76): Silkscreen Body Bounds & Pad-to-Body-Edge Distance
import type { FootprintDef, PlacedShieldPart } from '../../types';
import type { RectBoundsUm } from './model';
import type { ResolvedPad } from './routing/geom';

/** Default footprint silkscreen stroke, as drawn by the Gerber and KiCad exporters. */
const DEFAULT_SILK_STROKE_UM = 150;

/**
 * Footprint-local bounds of the part's own silkscreen body (every primitive, half stroke
 * included), or `null` if the footprint draws no silkscreen.
 */
export function footprintSilkBodyLocalUm(fp: FootprintDef): RectBoundsUm | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const add = (x0: number, y0: number, x1: number, y1: number, strokeUm: number): void => {
    const hs = strokeUm / 2;
    minX = Math.min(minX, x0 - hs, x1 - hs);
    minY = Math.min(minY, y0 - hs, y1 - hs);
    maxX = Math.max(maxX, x0 + hs, x1 + hs);
    maxY = Math.max(maxY, y0 + hs, y1 + hs);
  };
  for (const s of fp.silkscreen) {
    if (s.kind === 'line') add(s.x1Um, s.y1Um, s.x2Um, s.y2Um, s.widthUm ?? DEFAULT_SILK_STROKE_UM);
    else if (s.kind === 'rect') add(s.xUm, s.yUm, s.xUm + s.widthUm, s.yUm + s.heightUm, s.widthStrokeUm ?? DEFAULT_SILK_STROKE_UM);
    else add(s.cxUm - s.rUm, s.cyUm - s.rUm, s.cxUm + s.rUm, s.cyUm + s.rUm, s.widthStrokeUm ?? DEFAULT_SILK_STROKE_UM);
  }
  if (minX > maxX) return null;
  return { minX: Math.floor(minX), minY: Math.floor(minY), maxX: Math.ceil(maxX), maxY: Math.ceil(maxY) };
}

/**
 * Distance from the pad centre to the outer edge of the part's silkscreen body along the
 * world direction `dir` (unit vector). Rotation and the bottom-side mirror are undone first,
 * so the footprint-local body rectangle is exact for any part rotation. Returns 0 if the pad
 * centre is not inside the body.
 */
export function padToBodyEdgeUm(
  part: Pick<PlacedShieldPart, 'xUm' | 'yUm' | 'rotationDeg' | 'side'>,
  body: RectBoundsUm,
  pad: Pick<ResolvedPad, 'xUm' | 'yUm'>,
  dir: { readonly x: number; readonly y: number }
): number {
  const rad = (-part.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const m = part.side === 'bottom' ? -1 : 1;
  const dx = pad.xUm - part.xUm;
  const dy = pad.yUm - part.yUm;
  const origin = [m * (dx * cos - dy * sin), dx * sin + dy * cos];
  const local = [m * (dir.x * cos - dir.y * sin), dir.x * sin + dir.y * cos];
  const lo = [body.minX, body.minY];
  const hi = [body.maxX, body.maxY];
  let tExit = Infinity;
  for (let axis = 0; axis < 2; axis++) {
    if (origin[axis] < lo[axis] || origin[axis] > hi[axis]) return 0;
    if (Math.abs(local[axis]) < 1e-9) continue;
    tExit = Math.min(tExit, ((local[axis] > 0 ? hi[axis] : lo[axis]) - origin[axis]) / local[axis]);
  }
  return Number.isFinite(tExit) ? Math.ceil(tExit) : 0;
}
