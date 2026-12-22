// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Auto-Placement of Newly Synced Shield Parts (keep-outs, occupied courtyards & real PCB material)
import type { FootprintDef, IntUm, ShieldBoardOutline } from '../../types';
import { createMaterialRectTest, getOutlineBoundsUm, snapUm } from '../shield';

export interface PlacementBoxUm {
  readonly minX: IntUm;
  readonly minY: IntUm;
  readonly maxX: IntUm;
  readonly maxY: IntUm;
}

/** Placement context of one sync run: outline bounds, keep-out boxes and a material test built once. */
export interface PlacementArea {
  readonly bounds: PlacementBoxUm;
  readonly keepOuts: ReadonlyArray<PlacementBoxUm>;
  readonly fitsMaterial: (rect: PlacementBoxUm) => boolean;
}

const BOUNDS_MARGIN_UM: IntUm = 3500; // courtyard to the outline bounding box
const CUTOUT_CLEARANCE_UM: IntUm = 1000; // courtyard to notches, cutout windows & the outer edge
const KEEPOUT_PAD_UM: IntUm = 400;
const OCCUPIED_PAD_UM: IntUm = 600;
const GRID_UM: IntUm = 2540;
const DEFAULT_COURTYARD = { xUm: -3000, yUm: -2000, widthUm: 6000, heightUm: 4000 } as const;

function boxesOverlap(a: PlacementBoxUm, b: PlacementBoxUm, padUm: IntUm): boolean {
  return !(
    a.maxX + padUm <= b.minX ||
    a.minX - padUm >= b.maxX ||
    a.maxY + padUm <= b.minY ||
    a.minY - padUm >= b.maxY
  );
}

function grow(b: PlacementBoxUm, padUm: IntUm): PlacementBoxUm {
  return { minX: b.minX - padUm, minY: b.minY - padUm, maxX: b.maxX + padUm, maxY: b.maxY + padUm };
}

export function createPlacementArea(
  outline: Pick<ShieldBoardOutline, 'polygon' | 'cutouts'>,
  keepOuts: ReadonlyArray<PlacementBoxUm>
): PlacementArea {
  const b = getOutlineBoundsUm(outline.polygon);
  return {
    bounds: { minX: b.minX, minY: b.minY, maxX: b.maxX, maxY: b.maxY },
    keepOuts,
    fitsMaterial: createMaterialRectTest(outline.polygon, outline.cutouts.map((c) => c.polygon))
  };
}

/**
 * Scans a 2.54 mm grid row by row for the first spot whose courtyard avoids keep-outs and occupied
 * courtyards and lies completely on PCB material (+1 mm to notches and cutout windows). Without a free
 * spot it falls back to an offset near the board centre, moved to the nearest grid spot on material.
 */
export function findCollisionFreeSpot(
  area: PlacementArea,
  fp: FootprintDef | undefined,
  occupied: ReadonlyArray<PlacementBoxUm>,
  fallbackIdx: number
): { readonly xUm: IntUm; readonly yUm: IntUm } {
  const c = fp?.courtyardUm || DEFAULT_COURTYARD;
  const { bounds } = area;
  const courtyardAt = (x: IntUm, y: IntUm): PlacementBoxUm => ({
    minX: x + c.xUm,
    minY: y + c.yUm,
    maxX: x + c.xUm + c.widthUm,
    maxY: y + c.yUm + c.heightUm
  });
  const fitsBoard = (cand: PlacementBoxUm): boolean =>
    !area.keepOuts.some((ko) => boxesOverlap(cand, ko, KEEPOUT_PAD_UM)) && area.fitsMaterial(grow(cand, CUTOUT_CLEARANCE_UM));

  const startX = snapUm(bounds.minX + BOUNDS_MARGIN_UM - c.xUm, GRID_UM);
  const endX = bounds.maxX - BOUNDS_MARGIN_UM - (c.xUm + c.widthUm);
  const startY = snapUm(bounds.minY + BOUNDS_MARGIN_UM - c.yUm, GRID_UM);
  const endY = bounds.maxY - BOUNDS_MARGIN_UM - (c.yUm + c.heightUm);
  const grid: Array<{ readonly xUm: IntUm; readonly yUm: IntUm }> = [];

  for (let y = startY; y <= endY; y += GRID_UM) {
    for (let x = startX; x <= endX; x += GRID_UM) {
      grid.push({ xUm: x, yUm: y });
      const cand = courtyardAt(x, y);
      if (occupied.some((ob) => boxesOverlap(cand, ob, OCCUPIED_PAD_UM))) continue;
      if (!fitsBoard(cand)) continue;
      return { xUm: x, yUm: y };
    }
  }

  // Fallback neatly offset near the board centre (overlaps stay visible in DRC), but never off the PCB material
  const cx = snapUm(Math.round((bounds.minX + bounds.maxX) / 2) + ((fallbackIdx % 4) - 1) * 5080, 1270);
  const cy = snapUm(Math.round((bounds.minY + bounds.maxY) / 2) + Math.floor(fallbackIdx / 4) * 5080, 1270);
  if (fitsBoard(courtyardAt(cx, cy))) return { xUm: cx, yUm: cy };
  const byDistance = grid
    .map((p, idx) => ({ ...p, idx, d: (p.xUm - cx) ** 2 + (p.yUm - cy) ** 2 }))
    .sort((a, b) => a.d - b.d || a.idx - b.idx);
  for (const p of byDistance) {
    if (fitsBoard(courtyardAt(p.xUm, p.yUm))) return { xUm: p.xUm, yUm: p.yUm };
  }
  return { xUm: cx, yUm: cy };
}
