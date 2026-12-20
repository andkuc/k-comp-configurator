// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Click-to-Place Target for Discrete Parts (#71): circuit palette parts in repeat mode (§4.1). The circuit UI is
// lazy-loaded and owns the circuit document, so it registers a host when it starts; this adapter stays 0 KB of it.
import type { GhostPlacement, PlacementBounds, PlacementPoint } from './geometry';
import type { PlacementBuildContext, PlacementTarget, PreparedPlacement } from './types';

/** The ghost of the next part: reference designator, size, graphic and the parts it may overlap. */
export interface DiscreteGhostPreview {
  /** Next reference designator, e.g. `R3`. */
  readonly refDes: string;
  readonly size: { w: number; h: number };
  /** Rotation the ghost starts with (upright parts with legs at the bottom start lying). */
  readonly startRotation?: number;
  readonly obstacles: readonly PlacementBounds[];
  /** Frameless part graphic (local coordinates, drawn rotated by `rotation`, labels upright). */
  renderGhost(rotation: number): SVGGElement;
}

/** Provided by the circuit UI controller (src/ui/circuit/placement-host.ts). */
export interface DiscretePlacementHost {
  /** Whether `defId` is a known part (core or custom). */
  has(defId: string): boolean;
  /** `partIds` that are still in the circuit (undo / redo may have removed them), in order. */
  existing(partIds: readonly string[]): string[];
  /** Preview of the next part; parameters are copied from `copyFrom` (the last placed part) when given. */
  preview(defId: string, copyFrom: string | null): DiscreteGhostPreview | null;
  /** Adds the part at `pos` (top-left, SVG master coordinates) with one undo step and selects it; returns its id. */
  place(defId: string, pos: PlacementPoint, rotation: number, copyFrom: string | null): string | null;
  /** Today's immediate add at the default grid position (`Shift` quick add). */
  addImmediately(defId: string): void;
  /** Selects the part in the circuit inspector. */
  select(partId: string): void;
}

let host: DiscretePlacementHost | null = null;

/** Registers (or with `null` removes) the circuit host; the last registration wins. */
export function registerDiscretePlacementHost(next: DiscretePlacementHost | null): void {
  host = next;
}

function lastExisting(h: DiscretePlacementHost, placed: readonly string[]): string | null {
  const alive = h.existing(placed);
  return alive.length ? alive[alive.length - 1] : null;
}

function buildDiscretePlacement(defId: string, ctx: PlacementBuildContext): PreparedPlacement | null {
  const h = host;
  if (!h) return null;
  const alive = h.existing(ctx.placed);
  const copyFrom = alive.length ? alive[alive.length - 1] : null;
  const preview = h.preview(defId, copyFrom);
  if (!preview) return null;
  return {
    kind: 'discrete',
    id: defId,
    label: preview.refDes,
    size: preview.size,
    startRotation: preview.startRotation,
    slot: null,
    selfRotating: true,
    renderGhost: preview.renderGhost,
    wires: [],
    obstacles: preview.obstacles,
    placedCount: alive.length,
    commit: (placement: GhostPlacement, rotation: number): string | null =>
      h.place(defId, { x: placement.box.x, y: placement.box.y }, rotation, copyFrom)
  };
}

export const DISCRETE_PLACEMENT_TARGET: PlacementTarget = {
  kind: 'discrete',
  repeat: true,
  sourceSelector: '[data-hw-add-part]',
  sourceAttr: 'data-hw-add-part',
  load: async (defId: string): Promise<boolean> => Boolean(host?.has(defId)),
  build: buildDiscretePlacement,
  async addImmediately(defId: string): Promise<void> {
    host?.addImmediately(defId);
  },
  selectLast(placed: readonly string[]): void {
    const h = host;
    const last = h ? lastExisting(h, placed) : null;
    if (h && last) h.select(last);
  }
};
