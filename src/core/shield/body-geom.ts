// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Bounding Boxes of 3D Body Primitives (Boxes & Upright or Lying Cylinders, Also Turned, 100% DOM-Free)
import type { Aabb3dUm, Body3dPrimitive, PlacedBody3d, PointUm, ShieldOutlineRectUm } from '../../types';

/** True when two bodies lie above each other. Parts of one component on the base board do. */
export function plansOverlap(a: ShieldOutlineRectUm, b: ShieldOutlineRectUm): boolean {
  return a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY;
}

/** Rest of a turn after its quarters, which only swap the sides of a body: `isSwapped`, and between 0 and 90 degrees. */
export function splitTurn(rotationDeg: number): { readonly isSwapped: boolean; readonly turnDeg: number } {
  const half = Math.round((((rotationDeg % 180) + 180) % 180) * 1e6) / 1e6;
  const isSwapped = half >= 90 && half < 180;
  return { isSwapped, turnDeg: half % 90 };
}

/** Bounding box of a primitive in the frame it is given in. A lying cylinder has its axis at half its diameter above `zUm`. */
export function primitiveAabbUm(p: PlacedBody3d): Aabb3dUm {
  const box = straightAabbUm(p);
  if (!p.turnDeg || (p.shape === 'cylinder' && (p.axis ?? 'z') === 'z')) return box;
  const rad = (p.turnDeg * Math.PI) / 180;
  const [cos, sin] = [Math.cos(rad), Math.sin(rad)];
  const [x, y] = [(box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2];
  const [hx, hy] = [(box.maxX - box.minX) / 2, (box.maxY - box.minY) / 2];
  const [wx, wy] = [hx * cos + hy * sin, hx * sin + hy * cos];
  return { ...box, minX: Math.round(x - wx), minY: Math.round(y - wy), maxX: Math.round(x + wx), maxY: Math.round(y + wy) };
}

/** Bounding box of a primitive as it was before the last part of its turn. */
function straightAabbUm(p: Body3dPrimitive): Aabb3dUm {
  if (p.shape === 'box') {
    return {
      minX: p.xUm,
      minY: p.yUm,
      minZ: p.zUm,
      maxX: p.xUm + p.widthUm,
      maxY: p.yUm + p.depthUm,
      maxZ: p.zUm + p.heightUm
    };
  }
  const r = Math.round(p.diameterUm / 2);
  if (p.axis === 'x') {
    const halfLen = Math.round(p.heightUm / 2);
    return {
      minX: p.xUm - halfLen,
      minY: p.yUm - r,
      minZ: p.zUm,
      maxX: p.xUm + halfLen,
      maxY: p.yUm + r,
      maxZ: p.zUm + p.diameterUm
    };
  }
  if (p.axis === 'y') {
    const halfLen = Math.round(p.heightUm / 2);
    return {
      minX: p.xUm - r,
      minY: p.yUm - halfLen,
      minZ: p.zUm,
      maxX: p.xUm + r,
      maxY: p.yUm + halfLen,
      maxZ: p.zUm + p.diameterUm
    };
  }
  return {
    minX: p.xUm - r,
    minY: p.yUm - r,
    minZ: p.zUm,
    maxX: p.xUm + r,
    maxY: p.yUm + r,
    maxZ: p.zUm + p.heightUm
  };
}

/** The place of a body, seen from above, that is closest to a point. An upright cylinder counts as the square around it. */
export function nearestOnBody(p: PlacedBody3d, at: PointUm): PointUm {
  const box = straightAabbUm(p);
  const [x, y] = [(box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2];
  const clamp = (v: number, half: number): number => Math.min(Math.max(v, -half), half);
  const isTurned = p.turnDeg && !(p.shape === 'cylinder' && (p.axis ?? 'z') === 'z');
  if (!isTurned) return { xUm: x + clamp(at.xUm - x, x - box.minX), yUm: y + clamp(at.yUm - y, y - box.minY) };
  const rad = (p.turnDeg! * Math.PI) / 180;
  const [cos, sin] = [Math.cos(rad), Math.sin(rad)];
  const [dx, dy] = [at.xUm - x, at.yUm - y];
  const [way, aside] = [clamp(dx * cos + dy * sin, x - box.minX), clamp(dy * cos - dx * sin, y - box.minY)];
  return { xUm: x + way * cos - aside * sin, yUm: y + way * sin + aside * cos };
}
