// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Contracts for battery holders: presets from data sheets, and a holder whose every measure knows where it comes from
import type { PointUm } from './shield';
import type { CellSize } from './power';

export const HOLDER_SCHEMA_ID = 'kcomp-holder/1' as const;

/** How the holder is fixed. `beside` lies next to the board and has nothing to do with the Shield. */
export type HolderMount = 'beside' | 'screwed' | 'taped' | 'soldered';
export type HolderConnection = 'wires' | 'studs' | 'plug' | 'pins';
export type HolderSide = 'left' | 'right' | 'top' | 'bottom';
/** Two holes along the length, two across the width, four, or any up to six. */
export type HolderHolePattern = 'row' | 'cross' | 'rect' | 'free';

export interface HolderLayout {
  /** Cells side by side in one layer. */
  readonly columns: number;
  readonly layers: number;
  /** Cells one behind the other along the length. */
  readonly inLine: number;
}

/** From the left and the upper edge of the holder, seen from above with the cells lying from left to right. */
export type HolderPointMm = readonly [xMm: number, yMm: number];

/** One file `catalog/holders/<id>.json`; `docs/schemas/holder-v1.schema.json` describes every field. */
export interface HolderPreset {
  readonly schema: typeof HOLDER_SCHEMA_ID;
  readonly id: string;
  readonly maker: string;
  readonly model: string;
  readonly cell: CellSize;
  readonly cells: number;
  readonly layout: HolderLayout;
  readonly lengthMm: number;
  readonly widthMm: number;
  readonly trayHeightMm: number;
  readonly holes?: {
    readonly diameterMm: number;
    readonly countersinkMm?: number;
    readonly count?: number;
    readonly pattern?: HolderHolePattern;
    readonly distanceMm?: number;
    readonly acrossMm?: number;
    readonly edgeMm?: number;
    readonly points?: ReadonlyArray<HolderPointMm>;
  };
  readonly connection?: HolderConnection;
  readonly exit?: HolderSide;
  readonly pins?: { readonly drillMm: number; readonly plus: HolderPointMm; readonly minus: HolderPointMm };
  readonly source: { readonly title: string; readonly url?: string; readonly readOn: string; readonly note?: string };
}

/** Measured beats data sheet, data sheet beats rule. */
export type HolderValueSource = 'measured' | 'datasheet' | 'computed';

export interface HolderValue {
  readonly mm: number;
  readonly source: HolderValueSource;
}

/** A measure without which holes or pins cannot be placed. It is asked for, never guessed. */
export type HolderGap = 'distance' | 'across' | 'diameter' | 'points' | 'pattern' | 'pins';

export interface HolderHoles {
  readonly pattern: HolderHolePattern;
  readonly diameter: HolderValue | null;
  readonly countersink: HolderValue | null;
  /** Centre to centre, whatever way it was measured. */
  readonly distance: HolderValue | null;
  readonly across: HolderValue | null;
  readonly edge: HolderValue | null;
  /** From the left and upper edge; empty as long as a measure is missing. */
  readonly at: ReadonlyArray<PointUm>;
}

export interface BatteryHolder {
  readonly cell: CellSize;
  readonly cells: number;
  readonly layout: HolderLayout;
  readonly preset: HolderPreset | null;
  readonly mount: HolderMount;
  /** A, B and C of the measuring card; C counts with the cells in it. */
  readonly length: HolderValue;
  readonly width: HolderValue;
  readonly height: HolderValue;
  readonly holes: HolderHoles | null;
  readonly connection: HolderConnection;
  readonly exit: HolderSide;
  /** Plus first. */
  readonly pins: { readonly drill: HolderValue; readonly at: readonly [PointUm, PointUm] } | null;
  /** What the chosen mounting still needs to know. */
  readonly gaps: ReadonlyArray<HolderGap>;
}
