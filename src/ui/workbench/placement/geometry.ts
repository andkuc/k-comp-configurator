// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Click-to-Place Ghost Geometry (#70): suggested-slot snap, grid snap, blocked board zone and card overlap;
// start and repeat positions without a pointer (touch, keyboard, #72).
// Pure functions over SVG master coordinates, so the session logic stays unit-testable.

export interface PlacementPoint {
  x: number;
  y: number;
}

export interface PlacementRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PlacementBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Distance (SVG units) between ghost centre and suggested-slot centre within which the ghost snaps into the slot. */
export const SLOT_SNAP_RADIUS = 40;

export interface GhostPlacementInput {
  /** Pointer in SVG master coordinates; `null` puts the ghost into the suggested slot. */
  pointer: PlacementPoint | null;
  /** Unrotated ghost card size. */
  size: { w: number; h: number };
  rotation: number;
  /** Suggested auto-dock slot (`null` when the target has none). */
  slot: PlacementRect | null;
  /** Board outline: a ghost that touches it cannot be placed. */
  board: PlacementBounds;
  /** Bounds of cards already on the canvas (overlap is allowed, but flagged). */
  others: readonly PlacementBounds[];
  /** Grid step for free positions, `null` for none (grid off or `Alt` held). */
  gridSnap: number | null;
  snapRadius?: number;
}

export interface GhostPlacement {
  /** Unrotated card box (top-left + size); the card rotates around its centre. */
  box: PlacementRect;
  /** In the suggested slot: committed with `customPos: null`, so it stays auto-docked. */
  snapped: boolean;
  /** Touches the board outline outside the suggested slot: a click there does nothing. */
  blocked: boolean;
  /** Overlaps another card (allowed, shown with an amber outline). */
  overlaps: boolean;
  /** Position to persist: `null` in the suggested slot, otherwise the free (grid-snapped) box. */
  customPos: PlacementRect | null;
}

export function rotatedRectBounds(rect: PlacementRect, rotation: number): PlacementBounds {
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const norm = ((rotation % 360) + 360) % 360;
  const rad = (norm * Math.PI) / 180;
  // Exact for the 90° steps of `R`, so a card edge never overlaps by a rounding error.
  const cos = norm % 90 === 0 ? (norm % 180 === 0 ? 1 : 0) : Math.abs(Math.cos(rad));
  const sin = norm % 90 === 0 ? (norm % 180 === 0 ? 0 : 1) : Math.abs(Math.sin(rad));
  const halfW = (rect.w * cos + rect.h * sin) / 2;
  const halfH = (rect.w * sin + rect.h * cos) / 2;
  return { minX: cx - halfW, minY: cy - halfH, maxX: cx + halfW, maxY: cy + halfH };
}

export function boundsIntersect(a: PlacementBounds, b: PlacementBounds): boolean {
  return a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;
}

function snapToGrid(value: number, grid: number | null): number {
  return grid ? Math.round(value / grid) * grid : Math.round(value);
}

/** Resolves where a ghost of `size` would be placed for the given pointer and what that position means. */
export function resolveGhostPlacement(input: GhostPlacementInput): GhostPlacement {
  const { pointer, size, rotation, slot } = input;
  const radius = input.snapRadius ?? SLOT_SNAP_RADIUS;
  const inSlot = Boolean(slot) && (
    !pointer ||
    Math.hypot(pointer.x - (slot!.x + slot!.w / 2), pointer.y - (slot!.y + slot!.h / 2)) <= radius
  );

  let box: PlacementRect;
  if (inSlot && slot) {
    box = { x: slot.x, y: slot.y, w: slot.w, h: slot.h };
  } else {
    const centre = pointer || { x: input.board.minX - size.w, y: input.board.minY };
    box = {
      x: snapToGrid(centre.x - size.w / 2, input.gridSnap),
      y: snapToGrid(centre.y - size.h / 2, input.gridSnap),
      w: size.w,
      h: size.h
    };
  }

  const bounds = rotatedRectBounds(box, rotation);
  // The suggested slot is where today's immediate add puts the card, so it is never blocked.
  const blocked = !inSlot && boundsIntersect(bounds, input.board);
  const overlaps = !inSlot && input.others.some((other) => boundsIntersect(bounds, other));
  return { box, snapped: inSlot, blocked, overlaps, customPos: inSlot ? null : { ...box } };
}

/** How far from its neighbour a part may land at most. */
const SPOT_REACH = 900;

/** Gap (SVG units) between the board outline and a ghost moved beside it (covers the grid-snap rounding). */
export const BESIDE_BOARD_GAP = 24;

function centredRect(centre: PlacementPoint, size: { w: number; h: number }): PlacementRect {
  return { x: centre.x - size.w / 2, y: centre.y - size.h / 2, w: size.w, h: size.h };
}

/**
 * Where a ghost without a pointer starts (touch, keyboard, #72): at `centre` (the middle of the visible area),
 * moved beside the board — to the nearer side — when it would touch the board there.
 */
export function freeStartPoint(
  centre: PlacementPoint,
  size: { w: number; h: number },
  rotation: number,
  board: PlacementBounds
): PlacementPoint {
  const bounds = rotatedRectBounds(centredRect(centre, size), rotation);
  if (!boundsIntersect(bounds, board)) return { ...centre };
  const halfW = (bounds.maxX - bounds.minX) / 2;
  const left = board.minX - BESIDE_BOARD_GAP - halfW;
  const right = board.maxX + BESIDE_BOARD_GAP + halfW;
  return { x: centre.x - left <= right - centre.x ? left : right, y: centre.y };
}

/** Shortest way off the board for a ghost that a turn pushed onto it (touch ↻, #95): its new centre beside, above or below. */
export function stepOffBoard(box: PlacementRect, rotation: number, board: PlacementBounds): PlacementPoint {
  const b = rotatedRectBounds(box, rotation);
  const centre = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
  if (!boundsIntersect(b, board)) return centre;
  const ways = [
    { dx: board.minX - BESIDE_BOARD_GAP - b.maxX, dy: 0 },
    { dx: board.maxX + BESIDE_BOARD_GAP - b.minX, dy: 0 },
    { dx: 0, dy: board.minY - BESIDE_BOARD_GAP - b.maxY },
    { dx: 0, dy: board.maxY + BESIDE_BOARD_GAP - b.minY }
  ];
  const way = ways.reduce((a, w) => (Math.abs(w.dx + w.dy) < Math.abs(a.dx + a.dy) ? w : a));
  return { x: centre.x + way.dx, y: centre.y + way.dy };
}

/**
 * The nearest grid position to `near` where a part of `size` touches neither the board nor another part. `below`: room it
 * should also have underneath, for parts that follow; given up when there is no such place.
 */
export function findFreeSpot(
  near: PlacementBounds, size: { w: number; h: number }, board: PlacementBounds, others: readonly PlacementBounds[], step: number, below = 0
): PlacementPoint | null {
  const grown = [board, ...others].map((b) => ({ minX: b.minX - BESIDE_BOARD_GAP, minY: b.minY - BESIDE_BOARD_GAP, maxX: b.maxX + BESIDE_BOARD_GAP, maxY: b.maxY + BESIDE_BOARD_GAP }));
  const cx = (near.minX + near.maxX) / 2;
  const cy = (near.minY + near.maxY) / 2;
  const reach = Math.ceil(SPOT_REACH / step);
  let best: { x: number; y: number; dist: number } | null = null;
  for (let i = -reach; i <= reach; i++) {
    for (let k = -reach; k <= reach; k++) {
      const x = Math.round((cx - size.w / 2) / step + i) * step;
      const y = Math.round((cy - size.h / 2) / step + k) * step;
      const dist = Math.hypot(x + size.w / 2 - cx, y + size.h / 2 - cy);
      if (best && dist >= best.dist) continue;
      const box = { minX: x, minY: y, maxX: x + size.w, maxY: y + size.h + below };
      if (!grown.some((b) => boundsIntersect(box, b))) best = { x, y, dist };
    }
  }
  if (best) return { x: best.x, y: best.y };
  return below > 0 ? findFreeSpot(near, size, board, others, step) : null;
}

function shifted(b: PlacementBounds, dx: number, dy: number): PlacementBounds {
  return { minX: b.minX + dx, minY: b.minY + dy, maxX: b.maxX + dx, maxY: b.maxY + dy };
}

/**
 * The next grid position after placing at `box` in repeat mode without a pointer (touch ✓, keyboard `Enter`, #72):
 * one footprint (rounded up to whole grid steps, plus one step) across the narrow side — a standing part goes
 * sideways (away from the board), a lying part one row down — or the other way when that would touch the board.
 */
export function nextRepeatPoint(box: PlacementRect, rotation: number, step: number, board: PlacementBounds): PlacementPoint {
  const bounds = rotatedRectBounds(box, rotation);
  const advance = (len: number): number => Math.ceil((len + step) / step) * step;
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const w = bounds.maxX - bounds.minX;
  const h = bounds.maxY - bounds.minY;
  const dx = (cx < (board.minX + board.maxX) / 2 ? -1 : 1) * advance(w);
  const dy = advance(h);
  const sideways = { x: cx + dx, y: cy };
  const down = { x: cx, y: cy + dy };
  const [first, second] = w < h ? [sideways, down] : [down, sideways];
  return boundsIntersect(shifted(bounds, first.x - cx, first.y - cy), board) ? second : first;
}
