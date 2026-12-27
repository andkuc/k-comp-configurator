// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Auto-Placement of Newly Synced Shield Parts (free room, room below the base board, connectors at the edge & places beside the copper)
import type { FootprintDef, IntUm, PlacedShieldPart, PointUm } from '../../types';
import { buildMechanicalAssemblyIR, createPortTest, getFootprintDef, getPartCourtyardBoundsUm, getPortDirection, mmToUm, snapUm } from '../shield';
import { createCopperTest, type PartTest } from './placement-copper';
import { findEdgeRoom } from './placement-edge';
import {
  BOUNDS_MARGIN_UM,
  boxesOverlap,
  courtyardTurned,
  CUTOUT_CLEARANCE_UM,
  findTightSpot,
  scanGrid,
  type PlacedOn,
  type PlacementArea,
  type PlacementBoxUm,
  type SpotTest
} from './placement-spots';

export { createPlacementArea, type PlacedOn, type PlacementArea, type PlacementBoxUm } from './placement-spots';

/** Beside the base board of a carrier there is little width to spare, so half a step counts. */
const FINE_GRID_UM: IntUm = 1270;
const DEFAULT_COURTYARD = { xUm: -3000, yUm: -2000, widthUm: 6000, heightUm: 4000 } as const;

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
  on: PlacedOn
): PlacedShieldPart {
  return isTooTallBelowBase(part, on) ? findRoomBesideBase(part, occupied, on) ?? part : part;
}

/** Only on a carrier, where the base board stands above the parts. */
function isTooTallBelowBase(part: PlacedShieldPart, on: PlacedOn): boolean {
  return baseBelowParts(on) !== null &&
    buildMechanicalAssemblyIR(on.board, { ...on.doc, parts: [part] }).collisions.some((c) => c.bodyAId === part.id && c.gapUm !== undefined);
}

function findRoomBesideBase(part: PlacedShieldPart, occupied: ReadonlyArray<PlacementBoxUm>, on: PlacedOn, accepts?: PartTest): PlacedShieldPart | null {
  const { area } = on;
  const base = baseBelowParts(on);
  if (!base) return null;
  const { minX, minY, maxX, maxY } = area.bounds;
  // The front of a footprint is north. Turned by 270° it looks west, so it belongs to the left of the base board
  const ways = [
    { rotationDeg: 0, without: base },
    { rotationDeg: 270, without: { minX: base.minX, minY, maxX, maxY } },
    { rotationDeg: 90, without: { minX, minY, maxX: base.maxX, maxY } }
  ];
  for (const { rotationDeg, without } of ways) {
    const { free } = scanGrid({ ...area, keepOuts: [...area.keepOuts, without] }, courtyardTurned(part, rotationDeg), occupied, {
      gridUm: FINE_GRID_UM,
      accepts: spotTestOf(part, rotationDeg, accepts)
    });
    if (free) return { ...part, ...free, rotationDeg };
  }
  return null;
}

function spotTestOf(part: PlacedShieldPart, rotationDeg: number, accepts?: PartTest): SpotTest | undefined {
  return accepts && ((xUm, yUm) => accepts({ ...part, xUm, yUm, rotationDeg }));
}

/** The base board of a carrier from above; `null` on a plug-in Shield, which lies on top of it. */
function baseBelowParts({ board, doc }: PlacedOn): PlacementBoxUm | null {
  const mech = board.mechanical;
  return mech && doc.outline.topology !== 'top-shield' ? { minX: 0, minY: 0, maxX: mmToUm(mech.widthMm), maxY: mmToUm(mech.heightMm) } : null;
}

/**
 * The last room there is for a new part that would cover another one (#166): between the steps of the grid, turned by a
 * quarter only if it does not fit straight, and closer to the edge only if there is no other room. `null` on a full board.
 * With `accepts` it is the first of these places that passes, also on the grid (#195).
 */
export function findLastRoom(
  part: PlacedShieldPart,
  occupied: ReadonlyArray<PlacementBoxUm>,
  on: PlacedOn,
  accepts?: PartTest
): PlacedShieldPart | null {
  const { area } = on;
  const onGrid = (rotationDeg: number): PointUm | null =>
    scanGrid(area, courtyardTurned(part, rotationDeg), occupied, { accepts: spotTestOf(part, rotationDeg, accepts) }).free;
  const between = (rotationDeg: number, marginUm: IntUm): PointUm | null =>
    findTightSpot(area, courtyardTurned(part, rotationDeg), occupied, marginUm, spotTestOf(part, rotationDeg, accepts));
  const at = (rotationDeg: number, spot: PointUm | null): PlacedShieldPart | null => spot && { ...part, ...spot, rotationDeg };
  const found =
    at(0, onGrid(0) ?? between(0, BOUNDS_MARGIN_UM)) ??
    at(90, onGrid(90) ?? between(90, BOUNDS_MARGIN_UM)) ??
    at(0, between(0, CUTOUT_CLEARANCE_UM)) ??
    at(90, between(90, CUTOUT_CLEARANCE_UM));
  const base = baseBelowParts(on);
  if (!found || !base || found.rotationDeg === 0) return found;
  // To the left of the base board of a carrier the front looks to the left, as in `keepClearOfBase`, at the same place
  const box = getPartCourtyardBoundsUm(found);
  if (box.maxX > base.minX) return found;
  const c = courtyardTurned(part, 270);
  const west = { ...found, xUm: box.minX - c.xUm, yUm: box.minY - c.yUm, rotationDeg: 270 };
  return !accepts || accepts(west) ? west : found;
}

function coversAny(part: PlacedShieldPart, occupied: ReadonlyArray<PlacementBoxUm>): boolean {
  const box = getPartCourtyardBoundsUm(part);
  return occupied.some((o) => boxesOverlap(box, o, 0));
}

/** The place a part gets when only other parts, the PCB and the base board count. */
function placeBesideParts(part: PlacedShieldPart, idx: number, occupied: ReadonlyArray<PlacementBoxUm>, on: PlacedOn): PlacedShieldPart {
  const spot = findCollisionFreeSpot(on.area, getFootprintDef(part.footprintId) ?? undefined, occupied, idx);
  const first = keepClearOfBase({ ...part, ...spot }, occupied, on);
  return coversAny(first, occupied) ? findLastRoom(part, occupied, on) ?? first : first;
}

/** Any free place where the part passes, `null` when there is none. */
function findRoomBesideCopper(part: PlacedShieldPart, occupied: ReadonlyArray<PlacementBoxUm>, on: PlacedOn, isClear: PartTest): PlacedShieldPart | null {
  const found = findLastRoom(part, occupied, on, isClear);
  return found && isTooTallBelowBase(found, on) ? findRoomBesideBase(part, occupied, on, isClear) : found;
}

/**
 * A plug has to get into a DC jack, a wire into a screw terminal. So such a part goes to an edge, its opening outwards, and
 * that counts more than the copper below it (#192). On a carrier first to an edge beside the base board. `null` for other
 * parts, and where no edge has room.
 */
function placeAtEdge(part: PlacedShieldPart, occupied: ReadonlyArray<PlacementBoxUm>, on: PlacedOn, isClear: PartTest): PlacedShieldPart | null {
  if (!getPortDirection(part)) return null;
  const { area } = on;
  const base = baseBelowParts(on);
  const isOpen = createPortTest(on.board, on.doc);
  const onCopper: PlacedShieldPart[] = [];
  const tooTall: PlacedShieldPart[] = [];
  const accepts = (p: PlacedShieldPart): boolean => {
    if (!isOpen(p)) return false;
    const secondChoice = isTooTallBelowBase(p, on) ? tooTall : isClear(p) ? null : onCopper;
    secondChoice?.push(p);
    return !secondChoice;
  };
  for (const at of base ? [{ ...area, keepOuts: [...area.keepOuts, base] }, area] : [area]) {
    const found = findEdgeRoom(part, occupied, at, accepts);
    if (found) return found;
  }
  if (onCopper.length > 0) return onCopper[0];
  // Too tall for the room below the base board: further in, but beside that board, it can at least be mounted
  return tooTall.length > 0 && !findRoomBesideBase(part, occupied, on) ? tooTall.find(isClear) ?? tooTall[0] : null;
}

/** One new part after the other, those that `goesFirst` picks before the rest. Also counts the parts that found no free room. */
function placeInTurn(
  parts: ReadonlyArray<PlacedShieldPart>,
  newParts: ReadonlySet<PlacedShieldPart>,
  on: PlacedOn,
  goesFirst: (part: PlacedShieldPart) => boolean
): { readonly placed: PlacedShieldPart[]; readonly covering: number } {
  const occupied: PlacementBoxUm[] = parts.filter((p) => !newParts.has(p)).map((p) => getPartCourtyardBoundsUm(p));
  const isClear = createCopperTest(on.doc);
  const placed = [...parts];
  let covering = 0;
  const findPlace = (part: PlacedShieldPart, idx: number): PlacedShieldPart => {
    const atEdge = placeAtEdge(part, occupied, on, isClear);
    if (atEdge) return atEdge;
    const besideParts = placeBesideParts(part, idx, occupied, on);
    if (!coversAny(besideParts, occupied)) return isClear(besideParts) ? besideParts : findRoomBesideCopper(part, occupied, on, isClear) ?? besideParts;
    covering++;
    return besideParts;
  };
  const isNew = parts.map((part, idx) => ({ part, idx })).filter(({ part }) => newParts.has(part));
  for (const { part, idx } of [...isNew.filter((n) => goesFirst(n.part)), ...isNew.filter((n) => !goesFirst(n.part))]) {
    placed[idx] = findPlace(part, idx);
    occupied.push(getPartCourtyardBoundsUm(placed[idx]));
  }
  return { placed, covering };
}

/**
 * Gives every new part a place. The places of all other parts are taken from the start, wherever they are in the list (#166);
 * those parts are returned as they are. A new part stays off the traces and vias as long as there is another free place (#195).
 * Connectors come first, because only the edge is good for them (#192), then the rest in the order of the list. Where that
 * leaves too little room, the order of the list alone may still have a place for every part.
 */
export function placeNewParts(
  parts: ReadonlyArray<PlacedShieldPart>,
  newParts: ReadonlySet<PlacedShieldPart>,
  on: PlacedOn
): PlacedShieldPart[] {
  const needsEdge = (part: PlacedShieldPart): boolean => getPortDirection(part) !== null;
  const edgeFirst = placeInTurn(parts, newParts, on, needsEdge);
  if (edgeFirst.covering === 0 || ![...newParts].some(needsEdge)) return edgeFirst.placed;
  const asListed = placeInTurn(parts, newParts, on, () => false);
  return asListed.covering < edgeFirst.covering ? asListed.placed : edgeFirst.placed;
}
