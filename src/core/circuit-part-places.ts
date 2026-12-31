// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Where the parts of a circuit lie on the Hardware canvas and how much room each of them takes. Always loaded, unlike the rest of the
// circuit code: the view has to know it before that is there (100% DOM-Free)
import type { CircuitPartInstance } from '../types';
import { getRotatedBoxBounds, type BoundingBox, type Point2D } from './routing';

/** Every part is drawn in a box of this size. */
export const CIRCUIT_PART_W = 104;
export const CIRCUIT_PART_H = 52;

/** Parts nobody has put anywhere stand in two columns to the right of the board, in the order of the circuit. */
export function placeOfPart({ workbenchPos }: Pick<CircuitPartInstance, 'workbenchPos'>, index: number): Point2D {
  return workbenchPos ?? {
    x: 960 + (index % 2) * (CIRCUIT_PART_W + 34),
    y: 120 + Math.floor(index / 2) * (CIRCUIT_PART_H + 42)
  };
}

export const partBounds = ({ x, y }: Point2D, rotation = 0): BoundingBox =>
  getRotatedBoxBounds({ x, y, w: CIRCUIT_PART_W, h: CIRCUIT_PART_H }, rotation);

export const listPartBounds = (parts: ReadonlyArray<CircuitPartInstance>): BoundingBox[] =>
  parts.map((part, index) => partBounds(placeOfPart(part, index), part.rotation));
