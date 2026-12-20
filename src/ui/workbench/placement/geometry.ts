// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Click-to-Place Ghost Geometry (#70): suggested-slot snap, grid snap, blocked board zone and card overlap.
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
