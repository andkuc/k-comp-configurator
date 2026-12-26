// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Place of the Project QR Code on the Top Silkscreen (#178)
import type { BoardProfile, IntUm, PointUm, ShieldDocument } from '../../types';
import { getAutoSilkscreenLabelBoundsUm, getAutoSilkscreenLabels } from './auto-silkscreen';
import { plansOverlap } from './body-geom';
import { resolveEffectiveOutline } from './edge-cuts';
import { getGraphicBoundsUm } from './graphics-geom';
import { getOutlineBoundsUm, getPartCourtyardBoundsUm, type RectBoundsUm } from './model';
import { padBoundsUm, resolveAllPads } from './routing/geom';
import { createMaterialRectTest } from './shield-material';

/** Room between the code and an edge, a hole or whatever else is there. */
const QR_MARGIN_UM: IntUm = 500;
const QR_STEP_UM: IntUm = 1000;

/**
 * Upper left corner for a QR code of the given size: near the upper right corner of the board, or else the nearest place
 * where all of it is on the board and nothing covers it. A full board gives up the free view of the code first, then its
 * distance to pads and holes. Only on a board without room for it the code stays near the corner.
 */
export function findQrPlaceUm(doc: ShieldDocument, board: BoardProfile, sizeUm: IntUm): PointUm {
  const { polygon, cutouts } = resolveEffectiveOutline(doc).outline;
  const edge = getOutlineBoundsUm(polygon);
  const usual: PointUm = { xUm: Math.max(edge.minX + 2000, edge.maxX - sizeUm - 2500), yUm: edge.minY + 2500 };

  const holes: RectBoundsUm[] = [
    ...resolveAllPads(doc).filter((p) => p.kind !== 'smd' || p.layers.includes('F.Cu')).map((p) => padBoundsUm(p)),
    ...doc.vias.map((v) => ({
      minX: v.xUm - v.diameterUm / 2, minY: v.yUm - v.diameterUm / 2, maxX: v.xUm + v.diameterUm / 2, maxY: v.yUm + v.diameterUm / 2
    }))
  ];
  const covers: RectBoundsUm[] = [
    ...holes,
    ...doc.parts.filter((p) => p.side !== 'bottom').map((p) => getPartCourtyardBoundsUm(p)),
    ...doc.graphics.filter((g) => g.layer === 'F.SilkS').map(getGraphicBoundsUm),
    ...getAutoSilkscreenLabels(doc, board).filter((l) => l.layer === 'F.SilkS').map(getAutoSilkscreenLabelBoundsUm)
  ];

  const farUm = (p: PointUm): number => Math.hypot(p.xUm - usual.xUm, p.yUm - usual.yUm);
  const places: PointUm[] = [usual];
  for (let yUm = edge.minY + QR_MARGIN_UM; yUm + sizeUm + QR_MARGIN_UM <= edge.maxY; yUm += QR_STEP_UM) {
    for (let xUm = edge.minX + QR_MARGIN_UM; xUm + sizeUm + QR_MARGIN_UM <= edge.maxX; xUm += QR_STEP_UM) places.push({ xUm, yUm });
  }
  places.sort((a, b) => farUm(a) - farUm(b));

  const isMaterial = createMaterialRectTest(polygon, cutouts.map((c) => c.polygon));
  const roomAt = (p: PointUm): RectBoundsUm => ({
    minX: p.xUm - QR_MARGIN_UM, minY: p.yUm - QR_MARGIN_UM, maxX: p.xUm + sizeUm + QR_MARGIN_UM, maxY: p.yUm + sizeUm + QR_MARGIN_UM
  });
  for (const taken of [covers, holes, []]) {
    const free = places.find((p) => !taken.some((r) => plansOverlap(roomAt(p), r)) && isMaterial(roomAt(p)));
    if (free) return free;
  }
  return usual;
}
