// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Which copper zone lies at a point of the board (#204, 100% DOM-Free)
import type { CopperLayerId, IntUm, ShieldCopperZone, ShieldDocument } from '../../types';
import { getZonePolygonUm, type ComputedCopperPourReport } from './copper-pour';
import { polygonAreaAbsUm2 } from './edge-cuts';
import { pointInPolygonUm, pointToSegmentDistUm } from './routing/geom';
import { pointInsideIsland } from './routing/net-graph';

function edgeDistanceUm(doc: ShieldDocument, zone: ShieldCopperZone, xUm: number, yUm: number): number {
  const pts = getZonePolygonUm(doc, zone);
  return Math.min(...pts.map((a, i) => {
    const b = pts[(i + 1) % pts.length];
    return pointToSegmentDistUm(xUm, yUm, a.xUm, a.yUm, b.xUm, b.yUm);
  }));
}

/**
 * The nearest edge within reach first, as every drawn zone has one, also where another zone covers it. Then the copper: of
 * several zones of one net that are one piece there, the smallest, because the larger one can be picked beside it. At last the
 * inside of a drawn zone, for one without copper. `layers` are those that can be seen, the upper one first.
 */
export function findZoneAt(
  doc: ShieldDocument,
  pours: Pick<ComputedCopperPourReport, 'islands'> | null,
  xUm: number,
  yUm: number,
  layers: ReadonlyArray<CopperLayerId>,
  reachUm: IntUm
): ShieldCopperZone | null {
  const areaOf = (z: ShieldCopperZone): number => (z.polygon ? polygonAreaAbsUm2(z.polygon) : Infinity);
  const zones = layers.flatMap((layer) => doc.zones.filter((z) => z.layer === layer));

  let nearest: ShieldCopperZone | null = null;
  let nearestUm = reachUm;
  for (const zone of zones) {
    const distUm = edgeDistanceUm(doc, zone, xUm, yUm);
    if (distUm > nearestUm || (nearest && distUm === nearestUm)) continue;
    nearest = zone;
    nearestUm = distUm;
  }
  if (nearest) return nearest;

  const smallest = (found: ReadonlyArray<ShieldCopperZone>): ShieldCopperZone | null =>
    found.reduce<ShieldCopperZone | null>((a, b) => (a && areaOf(a) <= areaOf(b) ? a : b), null);
  const isInside = (z: ShieldCopperZone): boolean => pointInPolygonUm(xUm, yUm, getZonePolygonUm(doc, z));
  for (const layer of layers) {
    const isl = pours?.islands.find((i) => i.layer === layer && pointInsideIsland(xUm, yUm, i));
    if (!isl) continue;
    const here = zones.filter((z) => z.layer === layer && z.netId === isl.netId && z.poured !== false && isInside(z));
    return smallest(here) ?? zones.find((z) => z.id === isl.zoneId) ?? null;
  }
  return smallest(zones.filter((z) => z.polygon && isInside(z)));
}
