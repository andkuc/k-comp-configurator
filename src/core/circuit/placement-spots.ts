// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Where a Part Can Lie on the Shield: Keep-Outs, Occupied Courtyards & PCB Material, Tried on a Grid and Between Its Steps (100% DOM-Free)
import type { BoardProfile, FootprintDef, IntUm, PlacedShieldPart, PointUm, ShieldBoardOutline, ShieldDocument } from '../../types';
import { buildShieldMaterialPaths, createMaterialRectTest, getOutlineBoundsUm, getPartCourtyardBoundsUm, materialAreaInRectUm2, snapUm } from '../shield';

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
  /** Of the outline and its cutouts. */
  readonly corners: ReadonlyArray<PointUm>;
  /** Of the outline alone. */
  readonly outer: ReadonlyArray<PointUm>;
  readonly fitsMaterial: (rect: PlacementBoxUm) => boolean;
  /** PCB material anywhere inside, not only everywhere. */
  readonly hasMaterial: (rect: PlacementBoxUm) => boolean;
}

/** The Shield that new parts are placed on. */
export interface PlacedOn {
  readonly board: BoardProfile;
  readonly doc: ShieldDocument;
  readonly area: PlacementArea;
}

export const BOUNDS_MARGIN_UM: IntUm = 3500; // courtyard to the outline bounding box
export const CUTOUT_CLEARANCE_UM: IntUm = 1000; // courtyard to notches, cutout windows & the outer edge
const KEEPOUT_PAD_UM: IntUm = 400;
const OCCUPIED_PAD_UM: IntUm = 600;
export const GRID_UM: IntUm = 2540;
/** Beside copper and along an edge it is enough to look this closely between the steps of the grid. */
export const FINE_STEP_UM: IntUm = 500;

export type Courtyard = FootprintDef['courtyardUm'];
/** What a place needs besides room: `true` when a part may have its origin there. */
export type SpotTest = (xUm: IntUm, yUm: IntUm) => boolean;

export function boxesOverlap(a: PlacementBoxUm, b: PlacementBoxUm, padUm: IntUm): boolean {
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
  const cutouts = outline.cutouts.map((c) => c.polygon);
  const material = buildShieldMaterialPaths(outline.polygon, cutouts);
  return {
    bounds: { minX: b.minX, minY: b.minY, maxX: b.maxX, maxY: b.maxY },
    keepOuts,
    corners: [...outline.polygon, ...cutouts.flat()],
    outer: outline.polygon,
    fitsMaterial: createMaterialRectTest(outline.polygon, cutouts),
    hasMaterial: (rect) => materialAreaInRectUm2(material, rect) > 0
  };
}

/** Grid spots in scan order up to the first free one, and whether a courtyard may lie at a place at all. */
export function scanGrid(
  area: PlacementArea,
  c: Courtyard,
  occupied: ReadonlyArray<PlacementBoxUm>,
  { gridUm = GRID_UM, accepts }: { readonly gridUm?: IntUm; readonly accepts?: SpotTest } = {}
) {
  const { bounds } = area;
  const { isFree, fitsBoard } = makeSpotTests(area, c, occupied);
  const startX = snapUm(bounds.minX + BOUNDS_MARGIN_UM - c.xUm, gridUm);
  const endX = bounds.maxX - BOUNDS_MARGIN_UM - (c.xUm + c.widthUm);
  const startY = snapUm(bounds.minY + BOUNDS_MARGIN_UM - c.yUm, gridUm);
  const endY = bounds.maxY - BOUNDS_MARGIN_UM - (c.yUm + c.heightUm);
  const grid: PointUm[] = [];

  for (let y = startY; y <= endY; y += gridUm) {
    for (let x = startX; x <= endX; x += gridUm) {
      grid.push({ xUm: x, yUm: y });
      if (isFree(x, y) && fitsBoard(x, y) && (!accepts || accepts(x, y))) return { free: { xUm: x, yUm: y }, grid, fitsBoard };
    }
  }
  return { free: null, grid, fitsBoard };
}

/** `isFree`: no other part there. `fitsBoard`: no keep-out, and PCB material below the whole courtyard. */
export function makeSpotTests(area: PlacementArea, c: Courtyard, occupied: ReadonlyArray<PlacementBoxUm>) {
  const courtyardAt = (x: IntUm, y: IntUm): PlacementBoxUm => ({
    minX: x + c.xUm,
    minY: y + c.yUm,
    maxX: x + c.xUm + c.widthUm,
    maxY: y + c.yUm + c.heightUm
  });
  return {
    isFree: (x: IntUm, y: IntUm): boolean => {
      const cand = courtyardAt(x, y);
      return !occupied.some((ob) => boxesOverlap(cand, ob, OCCUPIED_PAD_UM));
    },
    fitsBoard: (x: IntUm, y: IntUm): boolean => {
      const cand = courtyardAt(x, y);
      return !area.keepOuts.some((ko) => boxesOverlap(cand, ko, KEEPOUT_PAD_UM)) && area.fitsMaterial(grow(cand, CUTOUT_CLEARANCE_UM));
    }
  };
}

/**
 * The first free spot between the steps of the grid (#166). A part that fits somewhere can be pushed to the left and up
 * until it touches a part, a keep-out or an edge both ways, so only the places right beside those have to be tried. With
 * `accepts` that is not enough, and small steps are tried as well.
 */
export function findTightSpot(
  area: PlacementArea,
  c: Courtyard,
  occupied: ReadonlyArray<PlacementBoxUm>,
  marginUm: IntUm,
  accepts?: SpotTest
): PointUm | null {
  const { bounds, keepOuts, corners } = area;
  const { isFree, fitsBoard } = makeSpotTests(area, c, occupied);
  const inOrder = (starts: ReadonlyArray<IntUm>, first: IntUm, last: IntUm): IntUm[] => {
    const steps = accepts ? Array.from({ length: Math.max(0, Math.floor((last - first) / FINE_STEP_UM)) }, (_, i) => first + i * FINE_STEP_UM) : [];
    return [...new Set([first, ...starts, ...steps])].filter((v) => v >= first && v <= last).sort((a, b) => a - b);
  };
  const lefts = inOrder(
    [
      ...occupied.map((b) => b.maxX + OCCUPIED_PAD_UM),
      ...keepOuts.map((b) => b.maxX + KEEPOUT_PAD_UM),
      ...corners.map((p) => p.xUm + CUTOUT_CLEARANCE_UM)
    ],
    bounds.minX + marginUm,
    bounds.maxX - marginUm - c.widthUm
  );
  const tops = inOrder(
    [
      ...occupied.map((b) => b.maxY + OCCUPIED_PAD_UM),
      ...keepOuts.map((b) => b.maxY + KEEPOUT_PAD_UM),
      ...corners.map((p) => p.yUm + CUTOUT_CLEARANCE_UM)
    ],
    bounds.minY + marginUm,
    bounds.maxY - marginUm - c.heightUm
  );
  // A corner of the board inside the courtyard means no material there. That is much faster than the exact test
  const pad = CUTOUT_CLEARANCE_UM;
  const hasCornerInside = (left: IntUm, top: IntUm): boolean =>
    corners.some((p) => p.xUm > left - pad && p.xUm < left + c.widthUm + pad && p.yUm > top - pad && p.yUm < top + c.heightUm + pad);
  for (const top of tops) {
    for (const left of lefts) {
      const spot = { xUm: left - c.xUm, yUm: top - c.yUm };
      if (!isFree(spot.xUm, spot.yUm) || hasCornerInside(left, top) || !fitsBoard(spot.xUm, spot.yUm)) continue;
      if (!accepts || accepts(spot.xUm, spot.yUm)) return spot;
    }
  }
  return null;
}

/** The courtyard of a new part, measured from its position. */
export function courtyardTurned(part: PlacedShieldPart, rotationDeg: number): Courtyard {
  const c = getPartCourtyardBoundsUm({ ...part, xUm: 0, yUm: 0, rotationDeg });
  return { xUm: c.minX, yUm: c.minY, widthUm: c.maxX - c.minX, heightUm: c.maxY - c.minY };
}
