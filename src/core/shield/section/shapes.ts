// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Solids That Can Be Cut: Their Shapes, Their Height Range & Their Holes (µm, Types Only)
import type { PointUm } from '../../../types';

export interface RoundHoleUm {
  readonly xUm: number;
  readonly yUm: number;
  readonly radiusUm: number;
}

/** Height range of a solid, round holes that go all the way through, and how it looks from the side. */
export interface SolidExtent {
  readonly z0Um: number;
  readonly z1Um: number;
  readonly holes?: ReadonlyArray<RoundHoleUm>;
  /** Too thin to be seen from the side, or hidden inside another solid. */
  readonly sideHidden?: true;
  /** Solids of one row with the same key are one piece from the side, such as the plastic of a pin header. */
  readonly sideStrip?: string;
}

export interface SolidBase extends SolidExtent {
  /** Position in the list, which is also the drawing order: what sits inside another solid comes after it. */
  readonly id: number;
}

export interface BoxShape {
  readonly shape: 'box';
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/** Upright cylinder. */
export interface PostShape {
  readonly shape: 'post';
  readonly xUm: number;
  readonly yUm: number;
  readonly radiusUm: number;
}

/** Flat bar with round ends, such as a trace. */
export interface BarShape {
  readonly shape: 'bar';
  readonly from: PointUm;
  readonly to: PointUm;
  readonly radiusUm: number;
}

/** Sheet with any outline; further rings are holes in it (even-odd rule). */
export interface PlateShape {
  readonly shape: 'plate';
  readonly rings: ReadonlyArray<ReadonlyArray<PointUm>>;
}

/** Upright truncated cone, wide at the bottom (`narrow: 'up'`) or at the top. */
export interface ConeShape {
  readonly shape: 'cone';
  readonly xUm: number;
  readonly yUm: number;
  readonly radiusUm: number;
  readonly tipRadiusUm: number;
  readonly narrow: 'up' | 'down';
}

/**
 * Cylinder that lies along x or y, or turned from there by `turnDeg` (from x towards y); with `taper` a lying cone. Its (largest)
 * diameter is the height range of the solid.
 */
export interface LogShape {
  readonly shape: 'log';
  readonly axis: 'x' | 'y';
  readonly turnDeg?: number;
  readonly xUm: number;
  readonly yUm: number;
  readonly halfLengthUm: number;
  readonly radiusUm: number;
  /** Radius at the narrow end, which points to larger (1) or smaller (-1) coordinates. */
  readonly taper?: { readonly tipRadiusUm: number; readonly towards: 1 | -1 };
}

export type SolidShape = BoxShape | PostShape | BarShape | PlateShape | ConeShape | LogShape;
export type SectionSolid = SolidBase & SolidShape;

/** Point of a section: way along the cut line, and height. */
export type SectionPoint = readonly [sUm: number, zUm: number];
