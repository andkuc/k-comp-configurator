// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// A Place at the Edge of the Shield for a Connector, With Its Opening Outwards (#192, 100% DOM-Free)
import type { IntUm, PlacedShieldPart, PointUm } from '../../types';
import { getPartCourtyardBoundsUm, getPortDirection, snapUm } from '../shield';
import type { PartTest } from './placement-copper';
import { BOUNDS_MARGIN_UM, courtyardTurned, CUTOUT_CLEARANCE_UM, FINE_STEP_UM, GRID_UM, makeSpotTests, type PlacementArea, type PlacementBoxUm } from './placement-spots';

/** As the footprint is drawn first, then to the other sides. */
const TURNS_DEG = [0, 90, 270, 180] as const;
/** Rounding must not count as material in front of the opening. */
const TOUCH_UM: IntUm = 10;

type Range = readonly [from: IntUm, to: IntUm];
/** A straight piece of the outline along x or y. */
interface StraightEdge {
  readonly atUm: IntUm;
  readonly range: Range;
}

/** Those that a connector can look over, the outermost first. Whether the Shield lies before or behind them is not known. */
function findStraightEdges(outer: ReadonlyArray<PointUm>, looksAlongY: boolean, sign: number): StraightEdge[] {
  const [across, along] = looksAlongY ? (['yUm', 'xUm'] as const) : (['xUm', 'yUm'] as const);
  return outer
    .map((a, i) => ({ a, b: outer[(i + 1) % outer.length] }))
    .filter(({ a, b }) => a[across] === b[across])
    .map(({ a, b }): StraightEdge => ({ atUm: a[across], range: [Math.min(a[along], b[along]), Math.max(a[along], b[along])] }))
    .sort((a, b) => sign * (b.atUm - a.atUm) || a.range[0] - b.range[0]);
}

/** Positions along an edge at which something that reaches from `own[0]` to `own[1]` keeps its distance to both ends. */
function placesAlong({ range }: StraightEdge, own: Range, marginUm: IntUm, stepUm: IntUm): IntUm[] {
  const first = range[0] + marginUm - own[0];
  const start = stepUm === GRID_UM ? snapUm(first + GRID_UM / 2, GRID_UM) : first;
  const count = Math.floor((range[1] - marginUm - own[1] - start) / stepUm) + 1;
  return Array.from({ length: Math.max(0, count) }, (_, i) => start + i * stepUm);
}

/** What lies in front of a courtyard, up to the end of the Shield. */
function stripInFront(box: PlacementBoxUm, { bounds }: PlacementArea, out: PointUm): PlacementBoxUm {
  const beyondUm = CUTOUT_CLEARANCE_UM + TOUCH_UM;
  if (out.yUm !== 0) {
    const [minX, maxX] = [box.minX + TOUCH_UM, box.maxX - TOUCH_UM];
    return out.yUm > 0 ? { minX, maxX, minY: box.maxY + beyondUm, maxY: bounds.maxY } : { minX, maxX, minY: bounds.minY, maxY: box.minY - beyondUm };
  }
  const [minY, maxY] = [box.minY + TOUCH_UM, box.maxY - TOUCH_UM];
  return out.xUm > 0 ? { minY, maxY, minX: box.maxX + beyondUm, maxX: bounds.maxX } : { minY, maxY, minX: bounds.minX, maxX: box.minX - beyondUm };
}

/**
 * The first free place for a connector where its opening looks over a straight edge of the Shield, with no more PCB in front
 * of it: on the grid if there is one, otherwise in small steps from corner to corner. `null` for a part without an opening
 * at the side, and where no edge has room.
 */
export function findEdgeRoom(
  part: PlacedShieldPart,
  occupied: ReadonlyArray<PlacementBoxUm>,
  area: PlacementArea,
  accepts: PartTest
): PlacedShieldPart | null {
  for (const rotationDeg of TURNS_DEG) {
    const out = getPortDirection({ ...part, rotationDeg });
    if (!out) return null;
    const c = courtyardTurned(part, rotationDeg);
    const { isFree, fitsBoard } = makeSpotTests(area, c, occupied);
    const [ownX, ownY]: [Range, Range] = [[c.xUm, c.xUm + c.widthUm], [c.yUm, c.yUm + c.heightUm]];
    const looksAlongY = out.yUm !== 0;
    const sign = out.xUm + out.yUm;
    const [ownAlong, ownAcross] = looksAlongY ? [ownX, ownY] : [ownY, ownX];
    const edges = findStraightEdges(area.outer, looksAlongY, sign);
    for (const [marginUm, stepUm] of [[BOUNDS_MARGIN_UM, GRID_UM], [CUTOUT_CLEARANCE_UM, FINE_STEP_UM]]) {
      for (const edge of edges) {
        const across = sign > 0 ? edge.atUm - CUTOUT_CLEARANCE_UM - ownAcross[1] : edge.atUm + CUTOUT_CLEARANCE_UM - ownAcross[0];
        for (const along of placesAlong(edge, ownAlong, marginUm, stepUm)) {
          const [xUm, yUm] = looksAlongY ? [along, across] : [across, along];
          if (!isFree(xUm, yUm) || !fitsBoard(xUm, yUm)) continue;
          const placed = { ...part, xUm, yUm, rotationDeg };
          if (!area.hasMaterial(stripInFront(getPartCourtyardBoundsUm(placed), area, out)) && accepts(placed)) return placed;
        }
      }
    }
  }
  return null;
}
