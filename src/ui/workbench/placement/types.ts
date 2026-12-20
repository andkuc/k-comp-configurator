// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Click-to-Place Contracts (#70–#72): what a placement target provides to the session, ghost and hint bar.
// Kept apart from the registry so that target adapters can implement them without an import cycle.
import type { GhostPlacement, PlacementBounds, PlacementPoint, PlacementRect } from './geometry';

export type PlacementKind = 'module' | 'discrete';

/** A preview wire from a card pin (local, unrotated card coordinates) to its planned board pin. */
export interface PreviewWire {
  local: PlacementPoint;
  /** Board pin in SVG master coordinates; `null` = no free pin (drawn as a red stub). */
  to: PlacementPoint | null;
  color: string;
}

/** What the session knows when (re)building a placement. */
export interface PlacementBuildContext {
  /** Ids placed so far in this session (repeat mode, oldest first); empty for a single placement. */
  readonly placed: readonly string[];
}

/** A ready-to-show placement: ghost graphic, preview wires and the commit for one planned item. */
export interface PreparedPlacement {
  readonly kind: PlacementKind;
  readonly id: string;
  /** Name in the hint (module label, or the next reference designator such as `R3`). */
  readonly label: string;
  readonly size: { w: number; h: number };
  /** Rotation a new session starts with (default 0); kept from then on, also across repeat-mode parts. */
  readonly startRotation?: number;
  /** Suggested auto-dock slot (SVG master coordinates). */
  readonly slot: PlacementRect | null;
  /**
   * Ghost graphic in local coordinates (item at 0,0). With `selfRotating` it is drawn already rotated by
   * `rotation` (so labels stay upright, as on the canvas); otherwise unrotated and the ghost layer rotates it.
   */
  renderGhost(rotation: number): SVGGElement;
  readonly selfRotating?: boolean;
  readonly wires: readonly PreviewWire[];
  /** Further bounds an overlap is flagged against (besides the module cards), e.g. discrete parts. */
  readonly obstacles?: readonly PlacementBounds[];
  /** Items of this session still in the design (repeat mode hint: "2 placed"). */
  readonly placedCount: number;
  /** Commits at `placement` (one undo step); returns the new item id, or `null` if the design no longer allows it. */
  commit(placement: GhostPlacement, rotation: number, opts?: PlacementCommitOptions): string | null;
}

/** How the placement was made (#72), for what happens right after the commit. */
export interface PlacementCommitOptions {
  /** Keyboard placement: move focus to the new inspector card. */
  focus?: boolean;
  /** Mobile viewport (board view): the toast offers a jump to the inspector view. */
  mobile?: boolean;
}

export interface PlacementTarget {
  readonly kind: PlacementKind;
  /** Repeat mode (#71, decision 5): the session stays open after each placement until it is ended. */
  readonly repeat: boolean;
  /** Source items (catalog / palette) highlighted while their placement is open, and the attribute holding the id. */
  readonly sourceSelector: string;
  readonly sourceAttr: string;
  /** Loads what the ghost needs; `false` = no ghost for this id (add immediately, which also shows the usual toasts). */
  load(id: string): Promise<boolean>;
  /** Builds the placement from the current design (called again after every design change). */
  build(id: string, ctx: PlacementBuildContext): PreparedPlacement | null;
  /** Today's immediate add (`Shift` quick add, modules without a card, blocked ids for their toast). */
  addImmediately(id: string): Promise<void>;
  /** Repeat mode: selects the last placed item still in the design in the inspector (mode end, after undo / redo). */
  selectLast?(placed: readonly string[]): void;
}
