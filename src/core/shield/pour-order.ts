// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Which copper zone comes first where zones of different nets lie on top of each other (#199, 100% DOM-Free)
import type { ShieldCopperZone } from '../../types';
import { polygonAreaAbsUm2 } from './edge-cuts';

/**
 * Zones in the order in which they get their copper; every later one keeps away from those of other nets before it. Drawn
 * by hand comes before a board pour, then the higher priority wins as in KiCad, and with the same priority the smaller
 * zone: it would have no copper at all inside a larger one, while the larger one keeps the rest.
 */
export function orderZonesForFill(zones: ReadonlyArray<ShieldCopperZone>): ShieldCopperZone[] {
  const areaOf = new Map(zones.map((z) => [z, z.polygon ? polygonAreaAbsUm2(z.polygon) : 0]));
  return [...zones].sort(
    (a, b) => Number(!a.polygon) - Number(!b.polygon) || b.priority - a.priority || areaOf.get(a)! - areaOf.get(b)!
  );
}

/**
 * Priorities for the KiCad file, so that KiCad fills in the same order. No two are the same: KiCad would decide by
 * chance between them, and reports zones with the same priority that overlap.
 */
export function rankZonesForKicad(zones: ReadonlyArray<ShieldCopperZone>): ReadonlyMap<string, number> {
  const ordered = orderZonesForFill(zones);
  return new Map(ordered.map((z, i) => [z.id, ordered.length - 1 - i]));
}
