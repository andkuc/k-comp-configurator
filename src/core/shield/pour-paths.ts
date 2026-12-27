// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Clipper2 paths of pads, vias and thermal spokes for the copper pours (100% DOM-Free)
import { ellipse, pointInPolygon, PointInPolygonResult, type Path64, type Paths64 } from 'clipper2-ts';
import type { IntUm, PointUm } from '../../types';
import type { ResolvedPad } from './routing/geom';

export function toPath64(pts: ReadonlyArray<PointUm>): Path64 {
  return pts.map((p) => ({ x: Math.round(p.xUm), y: Math.round(p.yUm) }));
}

export function fromPath64(path: Path64): PointUm[] {
  return path.map((p) => ({ xUm: Math.round(p.x), yUm: Math.round(p.y) }));
}

export function makeCirclePath64(cx: IntUm, cy: IntUm, radiusUm: IntUm, steps = 16): Path64 {
  const r = Math.max(50, Math.round(radiusUm));
  return ellipse({ x: Math.round(cx), y: Math.round(cy) }, r, r, steps);
}

function makeRotatedRectPath64(
  cx: IntUm,
  cy: IntUm,
  widthUm: IntUm,
  heightUm: IntUm,
  rotDeg = 0
): Path64 {
  const hw = widthUm / 2;
  const hh = heightUm / 2;
  const rad = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const corners: ReadonlyArray<readonly [number, number]> = [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh]
  ];
  return corners.map(([lx, ly]) => ({
    x: Math.round(cx + lx * cos - ly * sin),
    y: Math.round(cy + lx * sin + ly * cos)
  }));
}

export function makePadShapePath64(pad: ResolvedPad): Path64 {
  if (pad.shape === 'circle' || pad.shape === 'oval') {
    return makeCirclePath64(pad.xUm, pad.yUm, Math.round(Math.max(pad.widthUm, pad.heightUm) / 2), 16);
  }
  return makeRotatedRectPath64(pad.xUm, pad.yUm, pad.widthUm, pad.heightUm, pad.rotationDeg);
}

export function makeThermalSpokesPaths64(pad: ResolvedPad, spokeWidthUm: IntUm, gapUm: IntUm): Paths64 {
  const spanX = pad.widthUm + 2 * (gapUm + 450);
  const spanY = pad.heightUm + 2 * (gapUm + 450);
  const w = Math.max(150, Math.round(spokeWidthUm));
  const rot = pad.shape === 'rect' || pad.shape === 'roundrect' ? pad.rotationDeg : 0;
  return [
    makeRotatedRectPath64(pad.xUm, pad.yUm, spanX, w, rot),
    makeRotatedRectPath64(pad.xUm, pad.yUm, w, spanY, rot)
  ];
}

export function pointInsidePoly64(x: number, y: number, outer: Path64, holes: ReadonlyArray<Path64>): boolean {
  const pt = { x: Math.round(x), y: Math.round(y) };
  if (pointInPolygon(pt, outer) === PointInPolygonResult.IsOutside) return false;
  for (const h of holes) {
    if (pointInPolygon(pt, h) === PointInPolygonResult.IsInside) return false;
  }
  return true;
}
