// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Does the copper of a pour reach a pad, a via or a trace? One answer for the airwires and for dead copper (#203, 100% DOM-Free)
import { EndType, FillRule, JoinType, difference, inflatePaths, intersect, type Paths64 } from 'clipper2-ts';
import type { IntUm, ShieldCopperZone, ShieldDesignRules } from '../../types';
import type { RectBoundsUm } from './model';

/** Copper of one piece of a pour, with the width from which a contact counts. */
export interface PourCopper {
  readonly paths: Paths64;
  readonly box: RectBoundsUm;
  readonly contactUm: IntUm;
}

/** Corners sit on whole micrometres and arcs are made of straight pieces: that much narrower still counts. */
const SLACK_UM = 5;

/**
 * Narrower copper is no contact: the narrowest trace that can be made, as KiCad has it with `min_thickness`. Thermal spokes
 * that were made for finer rules are reported on their own (`DRC_POUR_RULES`), so they count as they are.
 */
export function contactWidthUm(rules: Pick<ShieldDesignRules, 'minTraceWidthUm'>, zone: Pick<ShieldCopperZone, 'thermalRelief' | 'thermalSpokeWidthUm'>): IntUm {
  return zone.thermalRelief ? Math.min(rules.minTraceWidthUm, Math.max(150, zone.thermalSpokeWidthUm)) : rules.minTraceWidthUm;
}

function boxOf(paths: Paths64): RectBoundsUm {
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const path of paths) {
    for (const { x, y } of path) {
      box.minX = Math.min(box.minX, x);
      box.minY = Math.min(box.minY, y);
      box.maxX = Math.max(box.maxX, x);
      box.maxY = Math.max(box.maxY, y);
    }
  }
  return box;
}

export const toPourCopper = (paths: Paths64, contactUm: IntUm): PourCopper => ({ paths, box: boxOf(paths), contactUm });

const grow = (paths: Paths64, byUm: number): Paths64 => inflatePaths(paths, byUm, JoinType.Round, EndType.Polygon, 2, SLACK_UM);

/**
 * A pen as wide as the contact, that never leaves the copper of the pour, gets from the shape to the copper around it.
 * Where all the copper lies at the shape itself, as with an area that only makes a trace wider, touching it is enough.
 */
export function reachesShape(copper: PourCopper, shape: Paths64): boolean {
  const { box, contactUm } = copper;
  const near = boxOf(shape);
  // Copper farther away than twice the pen changes nothing, and a board pour has thousands of corners
  const room = 2 * contactUm;
  const [minX, minY, maxX, maxY] = [near.minX - room, near.minY - room, near.maxX + room, near.maxY + room];
  if (minX > box.maxX || maxX < box.minX || minY > box.maxY || maxY < box.minY) return false;
  const window = [{ x: minX, y: minY }, { x: maxX, y: minY }, { x: maxX, y: maxY }, { x: minX, y: maxY }];
  const around = intersect(copper.paths, [window], FillRule.NonZero);
  if (around.length === 0) return false;

  const penUm = contactUm / 2 - SLACK_UM;
  const middles = grow(around, -penUm); // everywhere the middle of the pen can be
  const atShape = grow(shape, penUm); // from here the pen touches the shape
  if (intersect(middles, atShape, FillRule.NonZero).length === 0) return false;
  if (difference(around, grow(shape, contactUm), FillRule.NonZero).length === 0) return true;
  const beyond = difference(middles, atShape, FillRule.NonZero);
  return beyond.length > 0 && intersect(grow(beyond, SLACK_UM), atShape, FillRule.NonZero).length > 0;
}
