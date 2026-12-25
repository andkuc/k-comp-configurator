// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Bounding Boxes of 3D Body Primitives (Boxes & Upright or Lying Cylinders, 100% DOM-Free)
import type { Aabb3dUm, Body3dPrimitive, ShieldOutlineRectUm } from '../../types';

/** True when two bodies lie above each other. Parts of one component on the base board do. */
export function plansOverlap(a: ShieldOutlineRectUm, b: ShieldOutlineRectUm): boolean {
  return a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY;
}

/** Bounding box of a primitive in its own frame. A lying cylinder has its axis at half its diameter above `zUm`. */
export function primitiveAabbUm(p: Body3dPrimitive): Aabb3dUm {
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
