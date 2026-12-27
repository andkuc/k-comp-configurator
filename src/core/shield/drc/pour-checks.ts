// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Copper zones of different nets: copper that overlaps, and zones that others leave without copper (#199, 100% DOM-Free)
import { EndType, FillRule, JoinType, inflatePaths, intersect, type Paths64 } from 'clipper2-ts';
import { t } from '../../../i18n/index';
import type { CopperLayerId, PointUm, ShieldDocument } from '../../../types';
import { getZonePolygonUm, type ComputedCopperPourReport, type ComputedPourIsland } from '../copper-pour';
import { getOutlineBoundsUm } from '../model';
import { fromPath64, toPath64 } from '../pour-paths';
import type { ShieldDiagnosticIssue } from './types';

/** Two edges on the same line are joined as well, so the copper grows by this much before the comparison. */
const TOUCH_UM = 2;

const layerText = (layer: CopperLayerId): string => t(layer === 'F.Cu' ? 'shield.layerFCu' : 'shield.layerBCu');
const netText = (doc: ShieldDocument, netId: string): string => doc.nets.find((n) => n.id === netId)?.label ?? netId.replace(/^NET_/, '');

function middleOf(points: ReadonlyArray<PointUm>): PointUm {
  const b = getOutlineBoundsUm(points);
  return { xUm: Math.round((b.minX + b.maxX) / 2), yUm: Math.round((b.minY + b.maxY) / 2) };
}

function sharedCopper(a: ComputedPourIsland, b: ComputedPourIsland): PointUm[] {
  const [ba, bb] = [getOutlineBoundsUm(a.outer), getOutlineBoundsUm(b.outer)];
  const apart = ba.minX > bb.maxX + TOUCH_UM || bb.minX > ba.maxX + TOUCH_UM || ba.minY > bb.maxY + TOUCH_UM || bb.minY > ba.maxY + TOUCH_UM;
  if (apart) return [];
  const [pathsA, pathsB]: Paths64[] = [a, b].map((i) => [i.outer, ...i.holes].map(toPath64));
  return intersect(inflatePaths(pathsA, TOUCH_UM, JoinType.Miter, EndType.Polygon), pathsB, FillRule.EvenOdd).flatMap(fromPath64);
}

/** One finding for every two nets whose zones share copper on a layer. */
export function checkPourOverlaps(doc: ShieldDocument, islands: ReadonlyArray<ComputedPourIsland>): ShieldDiagnosticIssue[] {
  const found = new Map<string, ShieldDiagnosticIssue>();
  islands.forEach((a, i) => {
    for (const b of islands.slice(i + 1)) {
      if (a.layer !== b.layer || a.netId === b.netId) continue;
      const nets = [a.netId, b.netId].sort();
      const id = `drc_pour_overlap_${a.layer}_${nets.join('_')}`;
      if (found.has(id)) continue;
      const shared = sharedCopper(a, b);
      if (shared.length === 0) continue;
      const names = { a: netText(doc, nets[0]), b: netText(doc, nets[1]) };
      found.set(id, {
        id,
        code: 'DRC_POUR_OVERLAP',
        category: 'drc',
        severity: 'error',
        title: t('shield.pourOverlap', names),
        explanation: t('shield.pourOverlapWhy', { ...names, layer: layerText(a.layer) }),
        ...middleOf(shared),
        layer: a.layer,
        netId: nets[0]
      });
    }
  });
  return [...found.values()];
}

/** Zones without any copper, because others come before them. One drawn by hand can be put first, a board pour is always last. */
export function checkDisplacedZones(doc: ShieldDocument, pours: Pick<ComputedCopperPourReport, 'displaced'>): ShieldDiagnosticIssue[] {
  return pours.displaced.flatMap(({ zoneId, byZoneIds }) => {
    const zone = doc.zones.find((z) => z.id === zoneId);
    if (!zone) return [];
    const others = doc.zones.filter((z) => byZoneIds.includes(z.id));
    const net = netText(doc, zone.netId);
    const text = { net, others: [...new Set(others.map((z) => netText(doc, z.netId)))].join(', '), layer: layerText(zone.layer) };
    return [{
      id: `drc_pour_displaced_${zone.id}`,
      code: 'DRC_POUR_DISPLACED',
      category: 'drc',
      severity: 'warning',
      title: t('shield.pourDisplaced', { net }),
      explanation: t(zone.polygon ? 'shield.pourDisplacedWhy' : 'shield.pourDisplacedBoard', text),
      ...middleOf(getZonePolygonUm(doc, zone)),
      layer: zone.layer,
      netId: zone.netId,
      ...(zone.polygon
        ? { fix: { kind: 'raise-zone', zoneId: zone.id, priority: Math.max(...others.map((z) => z.priority)) + 1, label: t('shield.pourFirst') } as const }
        : {})
    } satisfies ShieldDiagnosticIssue];
  });
}
