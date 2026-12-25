// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Auto-Placement of Newly Synced Shield Parts (keep-outs, occupied courtyards, real PCB material & room below the base board)
import type { BoardProfile, FootprintDef, IntUm, PlacedShieldPart, PointUm, ShieldBoardOutline, ShieldDocument } from '../../types';
import { buildMechanicalAssemblyIR, createMaterialRectTest, getOutlineBoundsUm, getPartCourtyardBoundsUm, mmToUm, snapUm } from '../shield';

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
/** Beside the base board of a carrier there is little width to spare, so half a step counts. */
const FINE_GRID_UM: IntUm = 1270;
const DEFAULT_COURTYARD = { xUm: -3000, yUm: -2000, widthUm: 6000, heightUm: 4000 } as const;

type Courtyard = FootprintDef['courtyardUm'];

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

/** Grid spots in scan order up to the first free one, and whether a courtyard may lie at a place at all. */
function scanGrid(area: PlacementArea, c: Courtyard, occupied: ReadonlyArray<PlacementBoxUm>, gridUm: IntUm = GRID_UM) {
  const { bounds } = area;
  const courtyardAt = (x: IntUm, y: IntUm): PlacementBoxUm => ({
    minX: x + c.xUm,
    minY: y + c.yUm,
    maxX: x + c.xUm + c.widthUm,
    maxY: y + c.yUm + c.heightUm
  });
  const fitsBoard = (x: IntUm, y: IntUm): boolean => {
    const cand = courtyardAt(x, y);
    return !area.keepOuts.some((ko) => boxesOverlap(cand, ko, KEEPOUT_PAD_UM)) && area.fitsMaterial(grow(cand, CUTOUT_CLEARANCE_UM));
  };

  const startX = snapUm(bounds.minX + BOUNDS_MARGIN_UM - c.xUm, gridUm);
  const endX = bounds.maxX - BOUNDS_MARGIN_UM - (c.xUm + c.widthUm);
  const startY = snapUm(bounds.minY + BOUNDS_MARGIN_UM - c.yUm, gridUm);
  const endY = bounds.maxY - BOUNDS_MARGIN_UM - (c.yUm + c.heightUm);
  const grid: PointUm[] = [];

  for (let y = startY; y <= endY; y += gridUm) {
    for (let x = startX; x <= endX; x += gridUm) {
      grid.push({ xUm: x, yUm: y });
      const cand = courtyardAt(x, y);
      if (occupied.some((ob) => boxesOverlap(cand, ob, OCCUPIED_PAD_UM))) continue;
      if (fitsBoard(x, y)) return { free: { xUm: x, yUm: y }, grid, fitsBoard };
    }
  }
  return { free: null, grid, fitsBoard };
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
): PointUm {
  const { bounds } = area;
  const { free, grid, fitsBoard } = scanGrid(area, fp?.courtyardUm || DEFAULT_COURTYARD, occupied);
  if (free) return free;

  // Fallback neatly offset near the board centre (overlaps stay visible in DRC), but never off the PCB material
  const cx = snapUm(Math.round((bounds.minX + bounds.maxX) / 2) + ((fallbackIdx % 4) - 1) * 5080, 1270);
  const cy = snapUm(Math.round((bounds.minY + bounds.maxY) / 2) + Math.floor(fallbackIdx / 4) * 5080, 1270);
  if (fitsBoard(cx, cy)) return { xUm: cx, yUm: cy };
  const byDistance = grid
    .map((p, idx) => ({ ...p, idx, d: (p.xUm - cx) ** 2 + (p.yUm - cy) ** 2 }))
    .sort((a, b) => a.d - b.d || a.idx - b.idx);
  for (const p of byDistance) {
    if (fitsBoard(p.xUm, p.yUm)) return { xUm: p.xUm, yUm: p.yUm };
  }
  return { xUm: cx, yUm: cy };
}

/**
 * Takes a new part out from under the base board of a carrier when it is too tall for the room there (#159): to the first
 * free spot beside that board, as it is, or else turned by a quarter so that its front looks away from the board. Where it
 * does not fit beside the board either it stays, and the coach reports it. On a plug-in Shield nothing changes.
 */
export function keepClearOfBase(
  part: PlacedShieldPart,
  occupied: ReadonlyArray<PlacementBoxUm>,
  on: { readonly board: BoardProfile; readonly doc: ShieldDocument; readonly area: PlacementArea }
): PlacedShieldPart {
  const { board, doc, area } = on;
  const mech = board.mechanical;
  if (!mech || doc.outline.topology === 'top-shield') return part;
  const isTooTall = buildMechanicalAssemblyIR(board, { ...doc, parts: [part] }).collisions.some((c) => c.bodyAId === part.id && c.gapUm !== undefined);
  if (!isTooTall) return part;

  const base: PlacementBoxUm = { minX: 0, minY: 0, maxX: mmToUm(mech.widthMm), maxY: mmToUm(mech.heightMm) };
  const { minX, minY, maxX, maxY } = area.bounds;
  // The front of a footprint is north. Turned by 270° it looks west, so it belongs to the left of the base board
  const ways = [
    { rotationDeg: 0, without: base },
    { rotationDeg: 270, without: { minX: base.minX, minY, maxX, maxY } },
    { rotationDeg: 90, without: { minX, minY, maxX: base.maxX, maxY } }
  ];
  for (const { rotationDeg, without } of ways) {
    const c = getPartCourtyardBoundsUm({ ...part, xUm: 0, yUm: 0, rotationDeg });
    const courtyard: Courtyard = { xUm: c.minX, yUm: c.minY, widthUm: c.maxX - c.minX, heightUm: c.maxY - c.minY };
    const { free } = scanGrid({ ...area, keepOuts: [...area.keepOuts, without] }, courtyard, occupied, FINE_GRID_UM);
    if (free) return { ...part, ...free, rotationDeg };
  }
  return part;
}
