// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Smart Perimeter Corridor Allocation (River-Routing Lane Order) & Orthogonal Polyline Assembly (100% DOM-Free)
import {
  simplifyOrthoPoints,
  type BoundingBox,
  type OverlapWireJob,
  type Point2D,
  type RoutedWireGeometry,
  type RoutingEdge
} from './geometry';
import type { BreadboardFeederRail } from './curved';

export interface BreadboardHoleTarget {
  microDx?: number;
  masterPt?: Point2D;
}

export interface SmartWireJob {
  bpId: string;
  box: {
    inst: {
      instanceId: string;
    };
  };
  rb: BoundingBox;
  start: Point2D;
  end: Point2D;
  bbHole?: BreadboardHoleTarget | null;
  carrierApproach?: RoutingEdge | null;
  manualWaypoints?: ReadonlyArray<Point2D> | null;
  isFeeder?: boolean;
  cardSide?: RoutingEdge;
  approach?: RoutingEdge;
  targetOff?: number;
  exitEdge?: RoutingEdge;
  fanY?: number;
  fanX?: number;
  wrapY?: number;
  wrapX?: number;
  wrapSide?: RoutingEdge;
  leftX?: number;
  rightX?: number;
  topY?: number;
  botY?: number;
  exitX?: number;
  vertical?: boolean;
  pts?: Point2D[];
  routed?: RoutedWireGeometry;
}

export interface FeederWireJob {
  isFeeder: true;
  rail: BreadboardFeederRail;
  bpId: string;
  start: Point2D;
  end: Point2D;
  srcApproach: RoutingEdge;
  cardSide: RoutingEdge;
  approach: RoutingEdge;
  wrapSide?: RoutingEdge;
  leftX?: number;
  rightX?: number;
  topY?: number;
  botY?: number;
  pts?: Point2D[];
}

export type CorridorWireJob = SmartWireJob | FeederWireJob;

function getEffectiveVerticalTarget(j: CorridorWireJob): 'top' | 'same' | 'bottom' {
  if (j.approach === 'top' || j.wrapSide === 'top') return 'top';
  if (j.approach === 'bottom' || j.wrapSide === 'bottom') return 'bottom';
  return 'same';
}

function getBusTargetX(j: CorridorWireJob): number {
  return ('srcApproach' in j && j.isFeeder) ? (j.srcApproach === 'bottom' ? j.start.x : j.end.x) : j.end.x;
}

function isEnteringFromLeft(z: CorridorWireJob): boolean {
  if (z.cardSide === 'left') return true;
  if (z.cardSide === 'right') return false;
  if (z.wrapSide === 'left') return true;
  if (z.wrapSide === 'right') return false;
  return z.start.x <= z.end.x;
}

/**
 * Assigns non-overlapping, crossing-minimized perimeter corridor tracks across component wires and breadboard feeders.
 */
export function assignCorridorTracks(
  wireJobs: SmartWireJob[],
  feederJobs: FeederWireJob[],
  byCard: Map<string, SmartWireJob[]>,
  boardRect: BoundingBox
): void {
  const { minX: BOARD_TX, minY: BOARD_TY, maxX: BOARD_RIGHT, maxY: BOARD_BOTTOM } = boardRect;

  // 1. Pre-compute coherent minimum-Manhattan wrapSide per (card, approach) group
  const wrapGroupChoice = new Map<string, RoutingEdge>();
  const estTopY = BOARD_TY - 18;
  const estBotY = BOARD_BOTTOM + 18;
  const estLeftX = BOARD_TX - 22;
  const estRightX = BOARD_RIGHT + 22;

  for (const [cid, clist] of byCard.entries()) {
    const byApp = new Map<RoutingEdge, SmartWireJob[]>();
    for (const j of clist) {
      const ap = j.approach ?? 'bottom';
      const arr = byApp.get(ap) ?? [];
      arr.push(j);
      byApp.set(ap, arr);
    }
    for (const [ap, group] of byApp.entries()) {
      const cs = group[0].cardSide;
      if ((cs === 'left' && ap === 'right') || (cs === 'right' && ap === 'left')) {
        const avgSy = group.reduce((s, z) => s + z.start.y, 0) / group.length;
        const avgEy = group.reduce((s, z) => s + z.end.y, 0) / group.length;
        const costTop = Math.abs(avgSy - estTopY) + Math.abs(avgEy - estTopY);
        const costBot = Math.abs(avgSy - estBotY) + Math.abs(avgEy - estBotY);
        wrapGroupChoice.set(`${cid}::${ap}`, costTop <= costBot ? 'top' : 'bottom');
      } else if ((cs === 'top' && ap === 'bottom') || (cs === 'bottom' && ap === 'top')) {
        const avgSx = group.reduce((s, z) => s + z.start.x, 0) / group.length;
        const avgEx = group.reduce((s, z) => s + z.end.x, 0) / group.length;
        const costLeft = Math.abs(avgSx - estLeftX) + Math.abs(avgEx - estLeftX);
        const costRight = Math.abs(avgSx - estRightX) + Math.abs(avgEx - estRightX);
        wrapGroupChoice.set(`${cid}::${ap}`, costLeft <= costRight ? 'left' : 'right');
      }
    }
  }

  // 2. Partition into left/right/top/bottom corridor buses
  const leftBus: CorridorWireJob[] = [];
  const rightBus: CorridorWireJob[] = [];
  const topBus: CorridorWireJob[] = [];
  const botBus: CorridorWireJob[] = [];

  for (const j of wireJobs) {
    const cs = j.cardSide;
    const ap = j.approach;
    const grpKey = `${j.box.inst.instanceId}::${ap}`;
    if (cs === 'left') {
      leftBus.push(j);
      if (ap === 'top') topBus.push(j);
      else if (ap === 'bottom') botBus.push(j);
      else if (ap === 'right') {
        j.wrapSide = wrapGroupChoice.get(grpKey) || 'top';
        (j.wrapSide === 'top' ? topBus : botBus).push(j);
        rightBus.push(j);
      }
    } else if (cs === 'right') {
      rightBus.push(j);
      if (ap === 'top') topBus.push(j);
      else if (ap === 'bottom') botBus.push(j);
      else if (ap === 'left') {
        j.wrapSide = wrapGroupChoice.get(grpKey) || 'top';
        (j.wrapSide === 'top' ? topBus : botBus).push(j);
        leftBus.push(j);
      }
    } else if (cs === 'top') {
      topBus.push(j);
      if (ap === 'bottom') {
        j.wrapSide = wrapGroupChoice.get(grpKey) || 'left';
        (j.wrapSide === 'left' ? leftBus : rightBus).push(j);
        botBus.push(j);
      } else if (ap === 'right') rightBus.push(j);
      else if (ap === 'left') leftBus.push(j);
    } else {
      botBus.push(j);
      if (ap === 'top') {
        j.wrapSide = wrapGroupChoice.get(grpKey) || 'left';
        (j.wrapSide === 'left' ? leftBus : rightBus).push(j);
        topBus.push(j);
      } else if (ap === 'right') rightBus.push(j);
      else if (ap === 'left') leftBus.push(j);
    }
  }

  for (const fj of feederJobs) {
    topBus.push(fj);
    if (fj.srcApproach === 'bottom') {
      botBus.push(fj);
      leftBus.push(fj);
    } else if (fj.srcApproach === 'right') {
      rightBus.push(fj);
    }
  }

  // 3. River-routing sort & strict gap-clamped track assignment for leftBus
  if (leftBus.length) {
    leftBus.sort((a, b) => {
      if (Boolean(a.isFeeder) !== Boolean(b.isFeeder)) return a.isFeeder ? 1 : -1;
      const ga = getEffectiveVerticalTarget(a);
      const gb = getEffectiveVerticalTarget(b);
      const rank = (g: 'top' | 'same' | 'bottom'): number => (g === 'top' ? 0 : (g === 'same' ? 1 : 2));
      if (rank(ga) !== rank(gb)) return rank(ga) - rank(gb);

      if (ga === 'same') {
        const aDesc = a.end.y >= a.start.y;
        const bDesc = b.end.y >= b.start.y;
        if (aDesc !== bDesc) return aDesc ? -1 : 1;
        return aDesc ? (b.start.y - a.start.y) : (a.start.y - b.start.y);
      }
      const dx = b.end.x - a.end.x;
      if (Math.abs(dx) > 1) return dx;
      return ga === 'top' ? (a.start.y - b.start.y) : (b.start.y - a.start.y);
    });

    const leftCardEdges = wireJobs
      .filter((z) => z.cardSide === 'left' && z.rb.maxX < BOARD_TX)
      .map((z) => z.rb.maxX);
    const maxCardR = leftCardEdges.length ? Math.max(...leftCardEdges) : (BOARD_TX - 58);
    const gap = Math.max(2, BOARD_TX - maxCardR);
    const margin = Math.min(8, Math.max(1.0, gap * 0.2));
    const lo = Math.min(maxCardR + margin, BOARD_TX - 2);
    const hi = Math.max(lo, BOARD_TX - margin);
    const avail = Math.max(0, hi - lo);
    const n = leftBus.length;
    const step = n <= 1 ? 0 : Math.min(7.5, avail / (n - 1));
    const startX = (lo + hi) / 2 - ((n - 1) * step) / 2;
    leftBus.forEach((z, idx) => { z.leftX = startX + idx * step; });
  }

  // 4. River-routing sort & strict gap-clamped track assignment for rightBus
  if (rightBus.length) {
    rightBus.sort((a, b) => {
      if (Boolean(a.isFeeder) !== Boolean(b.isFeeder)) return a.isFeeder ? -1 : 1;
      const ga = getEffectiveVerticalTarget(a);
      const gb = getEffectiveVerticalTarget(b);
      const rank = (g: 'top' | 'same' | 'bottom'): number => (g === 'same' ? 0 : (g === 'top' ? 1 : 2));
      if (rank(ga) !== rank(gb)) return rank(ga) - rank(gb);

      if (ga === 'same') {
        const aDesc = a.end.y >= a.start.y;
        const bDesc = b.end.y >= b.start.y;
        if (aDesc !== bDesc) return aDesc ? -1 : 1;
        return aDesc ? (a.start.y - b.start.y) : (b.start.y - a.start.y);
      }
      const dx = b.end.x - a.end.x;
      if (Math.abs(dx) > 1) return dx;
      return ga === 'top' ? (b.start.y - a.start.y) : (a.start.y - b.start.y);
    });

    const rightCardEdges = wireJobs
      .filter((z) => z.cardSide === 'right' && z.rb.minX > BOARD_RIGHT)
      .map((z) => z.rb.minX);
    const minCardL = rightCardEdges.length ? Math.min(...rightCardEdges) : (BOARD_RIGHT + 58);
    const gap = Math.max(2, minCardL - BOARD_RIGHT);
    const margin = Math.min(8, Math.max(1.0, gap * 0.2));
    const hi = Math.max(minCardL - margin, BOARD_RIGHT + 2);
    const lo = Math.min(hi, BOARD_RIGHT + margin);
    const avail = Math.max(0, hi - lo);
    const n = rightBus.length;
    const step = n <= 1 ? 0 : Math.min(7.5, avail / (n - 1));
    const startX = (lo + hi) / 2 - ((n - 1) * step) / 2;
    rightBus.forEach((z, idx) => { z.rightX = startX + idx * step; });
  }

  // 5. Horizontal topBus & botBus track assignment
  if (topBus.length) {
    topBus.sort((a, b) => {
      const sa = isEnteringFromLeft(a) ? 0 : 1;
      const sb = isEnteringFromLeft(b) ? 0 : 1;
      if (sa !== sb) return sa - sb;
      return sa === 0 ? (a.end.x - b.end.x) : (b.end.x - a.end.x);
    });
    topBus.forEach((z, idx) => { z.topY = BOARD_TY - 14 - idx * 7.4; });
  }

  if (botBus.length) {
    botBus.sort((a, b) => {
      const sa = isEnteringFromLeft(a) ? 0 : 1;
      const sb = isEnteringFromLeft(b) ? 0 : 1;
      if (sa !== sb) return sa - sb;
      const ax = getBusTargetX(a);
      const bx = getBusTargetX(b);
      return sa === 0 ? (ax - bx) : (bx - ax);
    });
    botBus.forEach((z, idx) => { z.botY = BOARD_BOTTOM + 14 + idx * 7.4; });
  }
}

/**
 * Assembles simplified orthogonal polylines for all component wires and breadboard feeders.
 */
export function assembleWirePolylines(
  wireJobs: SmartWireJob[],
  feederJobs: FeederWireJob[],
  boardRect: BoundingBox
): OverlapWireJob[] {
  const { minY: BOARD_TY, maxY: BOARD_BOTTOM } = boardRect;
  const allJobs: OverlapWireJob[] = [];

  for (const j of wireJobs) {
    const sx = j.start.x, sy = j.start.y;
    const ex = j.end.x, ey = j.end.y;
    const cs: RoutingEdge = j.cardSide ?? 'bottom';
    const ap: RoutingEdge = j.approach ?? 'bottom';
    const toff = j.targetOff || 0;
    const pts: Point2D[] = [{ x: sx, y: sy }];
    let curX = sx, curY = sy;

    if (cs === 'left' || cs === 'right') {
      if (j.exitEdge === 'bottom' || j.exitEdge === 'top') {
        curY = j.fanY ?? curY;
        pts.push({ x: curX, y: curY });
      } else if (j.fanX !== undefined) {
        const wy = j.wrapY ?? curY;
        pts.push({ x: j.fanX, y: curY }, { x: j.fanX, y: wy });
        curX = j.fanX;
        curY = wy;
      }
    } else {
      if (j.exitEdge === 'left' || j.exitEdge === 'right') {
        curX = j.fanX ?? curX;
        pts.push({ x: curX, y: curY });
      } else if (j.fanY !== undefined && j.wrapX !== undefined) {
        pts.push({ x: curX, y: j.fanY }, { x: j.wrapX, y: j.fanY });
        curX = j.wrapX;
        curY = j.fanY;
      }
    }

    const finishVertical = (trackY: number, fromTop: boolean): void => {
      if (j.bbHole) {
        const tx = ex + (j.bbHole.microDx || 0);
        pts.push({ x: tx, y: trackY });
        if (Math.abs(j.bbHole.microDx || 0) > 0.1) {
          pts.push({ x: tx, y: ey });
        }
        pts.push({ x: ex, y: ey });
        return;
      }
      const tx = ex + toff;
      pts.push({ x: tx, y: trackY });
      if (Math.abs(toff) > 0.1) pts.push({ x: tx, y: fromTop ? ey - 10 : ey + 10 });
      pts.push({ x: ex, y: ey });
    };
    const finishRight = (rx: number): void => {
      pts.push({ x: rx, y: ey }, { x: ex, y: ey });
    };
    const finishLeft = (lx: number): void => {
      pts.push({ x: lx, y: ey }, { x: ex, y: ey });
    };

    const topY = j.topY ?? BOARD_TY - 14;
    const botY = j.botY ?? BOARD_BOTTOM + 14;
    const leftX = j.leftX ?? sx;
    const rightX = j.rightX ?? sx;

    if (cs === 'left') {
      pts.push({ x: leftX, y: curY });
      if (ap === 'left') finishLeft(leftX);
      else if (ap === 'top') { pts.push({ x: leftX, y: topY }); finishVertical(topY, true); }
      else if (ap === 'bottom') { pts.push({ x: leftX, y: botY }); finishVertical(botY, false); }
      else if (ap === 'right') {
        const wy = j.wrapSide === 'top' ? topY : botY;
        pts.push({ x: leftX, y: wy }, { x: rightX, y: wy });
        finishRight(rightX);
      }
      j.exitX = leftX;
      j.vertical = false;
    } else if (cs === 'right') {
      pts.push({ x: rightX, y: curY });
      if (ap === 'right') finishRight(rightX);
      else if (ap === 'left') {
        const wy = j.wrapSide === 'top' ? topY : botY;
        pts.push({ x: rightX, y: wy }, { x: leftX, y: wy });
        finishLeft(leftX);
      } else if (ap === 'top') { pts.push({ x: rightX, y: topY }); finishVertical(topY, true); }
      else if (ap === 'bottom') { pts.push({ x: rightX, y: botY }); finishVertical(botY, false); }
      j.exitX = rightX;
      j.vertical = false;
    } else if (cs === 'top') {
      pts.push({ x: curX, y: topY });
      if (ap === 'top') finishVertical(topY, true);
      else if (ap === 'right') { pts.push({ x: rightX, y: topY }); finishRight(rightX); }
      else if (ap === 'left') { pts.push({ x: leftX, y: topY }); finishLeft(leftX); }
      else {
        const wx = j.wrapSide === 'left' ? leftX : rightX;
        pts.push({ x: wx, y: topY }, { x: wx, y: botY });
        finishVertical(botY, false);
      }
      j.exitX = curX;
      j.vertical = true;
    } else {
      pts.push({ x: curX, y: botY });
      if (ap === 'bottom') finishVertical(botY, false);
      else if (ap === 'right') { pts.push({ x: rightX, y: botY }); finishRight(rightX); }
      else if (ap === 'left') { pts.push({ x: leftX, y: botY }); finishLeft(leftX); }
      else {
        const wx = j.wrapSide === 'left' ? leftX : rightX;
        pts.push({ x: wx, y: botY }, { x: wx, y: topY });
        finishVertical(topY, true);
      }
      j.exitX = curX;
      j.vertical = true;
    }

    j.pts = simplifyOrthoPoints(pts, 0.5);
    allJobs.push({ bpId: j.bpId, pts: j.pts });
  }

  for (const fj of feederJobs) {
    const sx = fj.start.x, sy = fj.start.y;
    const ex = fj.end.x, ey = fj.end.y;
    const topY = fj.topY ?? BOARD_TY - 14;
    const botY = fj.botY ?? BOARD_BOTTOM + 14;
    const leftX = fj.leftX ?? sx;
    const rightX = fj.rightX ?? sx;
    let pts: Point2D[];
    if (fj.srcApproach === 'bottom') {
      pts = [
        { x: sx, y: sy },
        { x: sx, y: botY },
        { x: leftX, y: botY },
        { x: leftX, y: topY },
        { x: ex, y: topY },
        { x: ex, y: ey }
      ];
    } else if (fj.srcApproach === 'right') {
      pts = [
        { x: sx, y: sy },
        { x: rightX, y: sy },
        { x: rightX, y: topY },
        { x: ex, y: topY },
        { x: ex, y: ey }
      ];
    } else {
      pts = [
        { x: sx, y: sy },
        { x: sx, y: topY },
        { x: ex, y: topY },
        { x: ex, y: ey }
      ];
    }
    fj.pts = simplifyOrthoPoints(pts, 0.5);
    allJobs.push({ bpId: fj.bpId, pts: fj.pts });
  }

  return allJobs;
}
