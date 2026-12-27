// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// One closed outline for copper with holes, the way KiCad stores the fill of a zone (#200, 100% DOM-Free)
import type { PointUm } from '../../../types';

type Ring = ReadonlyArray<PointUm>;

function runsPositive(ring: Ring): boolean {
  const twiceArea = ring.reduce((sum, a, i) => {
    const b = ring[(i + 1) % ring.length];
    return sum + a.xUm * b.yUm - b.xUm * a.yUm;
  }, 0);
  return twiceArea >= 0;
}

const turned = (ring: Ring, positive: boolean): Ring => (runsPositive(ring) === positive ? ring : [...ring].reverse());

/** Where the line from `from` to the left first meets the ring: the point, and the index of the corner before it. */
function firstHitToTheLeft(ring: Ring, from: PointUm): { after: number; at: PointUm } | null {
  let best: { after: number; at: PointUm } | null = null;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    if (a.yUm === b.yUm || from.yUm < Math.min(a.yUm, b.yUm) || from.yUm > Math.max(a.yUm, b.yUm)) return;
    const xUm = Math.round(a.xUm + ((from.yUm - a.yUm) * (b.xUm - a.xUm)) / (b.yUm - a.yUm));
    if (xUm <= from.xUm && xUm > (best?.at.xUm ?? -Infinity)) best = { after: i, at: { xUm, yUm: from.yUm } };
  });
  return best;
}

/**
 * Hangs every hole on the outline by a cut without width, so that one outline describes the copper. The holes run against
 * the outline and are taken from left to right: what a cut to the left meets is part of the outline already.
 */
export function fractureIslandUm(outer: Ring, holes: ReadonlyArray<Ring>): PointUm[] {
  let ring: PointUm[] = [...turned(outer, true)];
  const fromLeft = holes
    .filter((h) => h.length >= 3)
    .map((h) => {
      const hole = turned(h, false);
      const start = hole.reduce((left, p, i) => (p.xUm < hole[left].xUm ? i : left), 0);
      return [...hole.slice(start), ...hole.slice(0, start)];
    })
    .sort((a, b) => a[0].xUm - b[0].xUm);
  for (const hole of fromLeft) {
    const hit = firstHitToTheLeft(ring, hole[0]);
    if (!hit) continue;
    ring = [...ring.slice(0, hit.after + 1), hit.at, ...hole, hole[0], hit.at, ...ring.slice(hit.after + 1)];
  }
  return ring;
}
