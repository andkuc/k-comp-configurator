// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Pin Label Geometry (#75, #76): Header Normal, Reading Direction & Body-Aware Candidate Origins
import type { PlacedShieldPart, PointUm } from '../../types';
import { padToBodyEdgeUm } from './auto-silkscreen-body';
import type { RectBoundsUm } from './model';
import type { ResolvedPad } from './routing/geom';

export interface Vec { readonly x: number; readonly y: number }

const PIN_LABEL_OFFSET_UM = 1900;
/** Gap between a connector's own silkscreen body and its pin labels (#76). */
const BODY_TO_PIN_LABEL_GAP_UM = 200;

/** Text direction along a header normal, normalised to (-90°, 90°] so labels never read upside down. */
export function normalRotationDeg(n: Vec): number {
  let a = (Math.atan2(n.y, n.x) * 180) / Math.PI;
  while (a <= -90) a += 180;
  while (a > 90) a -= 180;
  a = Math.round(a * 1000) / 1000 + 0; // `+ 0` turns -0 into 0
  return a < 0 ? a + 360 : a;
}

/** Origin that puts the label's near edge `offsetUm` from the pad centre along `dir`, centred across it. */
export function pinOrigin(pad: ResolvedPad, dir: Vec, box: RectBoundsUm, offsetUm = PIN_LABEL_OFFSET_UM): Vec {
  const perp = { x: -dir.y, y: dir.x };
  const corners: ReadonlyArray<Vec> = [
    { x: box.minX, y: box.minY },
    { x: box.maxX, y: box.minY },
    { x: box.maxX, y: box.maxY },
    { x: box.minX, y: box.maxY }
  ];
  const along = corners.map((c) => c.x * dir.x + c.y * dir.y);
  const across = corners.map((c) => c.x * perp.x + c.y * perp.y);
  const shift = offsetUm - Math.min(...along);
  const mid = (Math.min(...across) + Math.max(...across)) / 2;
  return { x: pad.xUm + dir.x * shift - perp.x * mid, y: pad.yUm + dir.y * shift - perp.y * mid };
}

/** Pin label offset along `dir`: 1.9 mm, or just past the part's own silkscreen body if that reaches further (#76). */
function bodyAwareOffsetUm(part: PlacedShieldPart, body: RectBoundsUm | null, pad: ResolvedPad, dir: Vec): number {
  const edgeUm = body ? padToBodyEdgeUm(part, body, pad, dir) : 0;
  return edgeUm > 0 ? Math.max(PIN_LABEL_OFFSET_UM, edgeUm + BODY_TO_PIN_LABEL_GAP_UM) : PIN_LABEL_OFFSET_UM;
}

/**
 * Connector pin label candidates (#76): just past the body along `dir`. If the body is shorter on the
 * other side (90° header: housing and pins run one way), that side comes first, so the label stays
 * next to its pad and is not covered by a mated plug; the far side is the fallback.
 */
export function connectorPinCandidates(part: PlacedShieldPart, body: RectBoundsUm | null, pad: ResolvedPad, dir: Vec, box: RectBoundsUm): Vec[] {
  const fwdUm = bodyAwareOffsetUm(part, body, pad, dir);
  const main = pinOrigin(pad, dir, box, fwdUm);
  if (fwdUm === PIN_LABEL_OFFSET_UM) return [main];
  const back = { x: -dir.x, y: -dir.y };
  const backUm = bodyAwareOffsetUm(part, body, pad, back);
  return backUm < fwdUm ? [pinOrigin(pad, back, box, backUm), main] : [main];
}

export function rowGeometry(pads: ReadonlyArray<ResolvedPad>, toward: PointUm): { normal: Vec; centroid: Vec } {
  const centroid = {
    x: pads.reduce((s, p) => s + p.xUm, 0) / pads.length,
    y: pads.reduce((s, p) => s + p.yUm, 0) / pads.length
  };
  let far = pads[0];
  let best = 0;
  for (const p of pads) {
    const d = Math.hypot(p.xUm - pads[0].xUm, p.yUm - pads[0].yUm);
    if (d > best) {
      best = d;
      far = p;
    }
  }
  const axis = best > 0 ? { x: (far.xUm - pads[0].xUm) / best, y: (far.yUm - pads[0].yUm) / best } : { x: 1, y: 0 };
  let normal = { x: -axis.y, y: axis.x };
  if (normal.x * (toward.xUm - centroid.x) + normal.y * (toward.yUm - centroid.y) < 0) normal = { x: -normal.x, y: -normal.y };
  return { normal, centroid };
}
