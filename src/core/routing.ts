// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Smart Orthogonal Perimeter Wire Routing & Public Routing Barrel (100% DOM-Free)
import { boardOf, getBoardGeometry } from '../boards';
import type { BoardSetup } from '../types';
import {
  boardToMaster,
  resolveSmartOverlaps,
  roundedOrthoPath,
  type BoundingBox,
  type Point2D,
  type RoutingEdge
} from './routing/geometry';
import { getBoardPinApproach, type BreadboardFeederRail } from './routing/curved';
import {
  assembleWirePolylines,
  assignCorridorTracks,
  type FeederWireJob,
  type SmartWireJob
} from './routing/corridors';
import { attachManualWaypoints } from './routing/waypoints';

export {
  rotatePoint,
  getRotatedBoxBounds,
  boardToMaster,
  simplifyOrthoPoints,
  roundedOrthoPath,
  resolveSmartOverlaps,
  type RoutingEdge,
  type Point2D,
  type BoundingBox,
  type RoutedWireGeometry,
  type RoutableBox,
  type OverlapWireJob
} from './routing/geometry';
export {
  getBoardPinApproach,
  buildCurvedWirePath,
  buildCurvedFeederPath,
  type BreadboardFeederRail
} from './routing/curved';
export {
  extractOrthoSegments,
  dragOrthoSegment,
  attachManualWaypoints,
  extractInteriorWaypoints,
  type SegmentAxis,
  type DraggableOrthoSegment
} from './routing/waypoints';
export type { BreadboardHoleTarget, SmartWireJob } from './routing/corridors';
export {
  routeCircuitWire,
  buildCircuitCurvedPathD,
  CIRCUIT_CURVE_SWING,
  segmentHitsBox,
  stepOutFrom,
  type CircuitRouteOptions
} from './routing/circuit-route';

function classifyCardSide(rb: BoundingBox, boardRect: BoundingBox): RoutingEdge {
  if (rb.maxX <= boardRect.minX) return 'left';
  if (rb.minX >= boardRect.maxX) return 'right';
  if (rb.maxY <= boardRect.minY) return 'top';
  if (rb.minY >= boardRect.maxY) return 'bottom';

  const boardCx = (boardRect.minX + boardRect.maxX) / 2;
  const boardCy = (boardRect.minY + boardRect.maxY) / 2;
  const halfW = Math.max(1, (boardRect.maxX - boardRect.minX) / 2);
  const halfH = Math.max(1, (boardRect.maxY - boardRect.minY) / 2);
  const cardCx = (rb.minX + rb.maxX) / 2;
  const cardCy = (rb.minY + rb.maxY) / 2;
  const normDx = (cardCx - boardCx) / halfW;
  const normDy = (cardCy - boardCy) / halfH;
  if (Math.abs(normDx) >= Math.abs(normDy)) {
    return normDx < 0 ? 'left' : 'right';
  }
  return normDy < 0 ? 'top' : 'bottom';
}

function closestBoxEdge(pt: Point2D, rb: BoundingBox): RoutingEdge {
  const dL = Math.abs(pt.x - rb.minX);
  const dR = Math.abs(rb.maxX - pt.x);
  const dT = Math.abs(pt.y - rb.minY);
  const dB = Math.abs(rb.maxY - pt.y);
  if (Math.min(dL, dR) <= Math.min(dT, dB)) return dL <= dR ? 'left' : 'right';
  return dT <= dB ? 'top' : 'bottom';
}

export function routeSmartWires(
  design: BoardSetup,
  wireJobs: SmartWireJob[],
  rails?: ReadonlyArray<BreadboardFeederRail> | null
): void {
  const board = boardOf(design);
  const { left: BOARD_TX, top: BOARD_TY, right: BOARD_RIGHT, bottom: BOARD_BOTTOM } = getBoardGeometry(design);
  const boardRect: BoundingBox = { minX: BOARD_TX, minY: BOARD_TY, maxX: BOARD_RIGHT, maxY: BOARD_BOTTOM };

  const byCard = new Map<string, SmartWireJob[]>();
  const cardObstacles: BoundingBox[] = [];
  const seenCardIds = new Set<string>();

  for (const j of wireJobs) {
    const rb = j.rb;
    j.cardSide = classifyCardSide(rb, boardRect);
    j.approach = j.bbHole ? 'top' : (j.carrierApproach || getBoardPinApproach(board, j.bpId));
    j.targetOff = 0;
    const cid = j.box.inst.instanceId;
    if (!seenCardIds.has(cid)) {
      seenCardIds.add(cid);
      cardObstacles.push({ minX: rb.minX - 2, minY: rb.minY - 2, maxX: rb.maxX + 2, maxY: rb.maxY + 2 });
    }
    let list = byCard.get(cid);
    if (!list) {
      list = [];
      byCard.set(cid, list);
    }
    list.push(j);
  }

  // 1. Detect coherent pin-header orientation per component card (never splits a pin column)
  for (const clist of byCard.values()) {
    const rb = clist[0].rb;
    const cx = (rb.minX + rb.maxX) / 2;
    const cy = (rb.minY + rb.maxY) / 2;
    const xs = clist.map((z) => z.start.x);
    const ys = clist.map((z) => z.start.y);
    const spanX = Math.max(...xs) - Math.min(...xs);
    const spanY = Math.max(...ys) - Math.min(...ys);

    if ((spanX < 1 && spanY < 1) || (spanX > 60 && spanY > 60)) {
      for (const z of clist) {
        z.exitEdge = closestBoxEdge(z.start, rb);
      }
    } else if (spanY >= spanX) {
      const avgX = xs.reduce((a, b) => a + b, 0) / xs.length;
      const edge: RoutingEdge = avgX >= cx ? 'right' : 'left';
      for (const z of clist) z.exitEdge = edge;
    } else {
      const avgY = ys.reduce((a, b) => a + b, 0) / ys.length;
      const edge: RoutingEdge = avgY >= cy ? 'bottom' : 'top';
      for (const z of clist) z.exitEdge = edge;
    }
  }

  // Slight X separation for H1 vertical shafts if a Digital pin 3.5px away is also wired
  const wiredDigitalXs = wireJobs
    .filter((z) => !z.bbHole && board.pins[z.bpId]?.group === 'digital')
    .map((z) => z.end.x);
  for (const j of wireJobs) {
    if (!j.bbHole && board.pins[j.bpId]?.group === 'i2c_h1') {
      if (wiredDigitalXs.some((dx) => Math.abs(j.end.x - dx) < 4.5)) {
        j.targetOff = 2.4;
      }
    }
  }

  // 2. Per-card staggered exit fanout (handles all 4 card sides & 0/90/180/270° rotations without crossing card bodies)
  const byCardEdge = new Map<string, SmartWireJob[]>();
  for (const j of wireJobs) {
    const k = `${j.box.inst.instanceId}::${j.exitEdge}`;
    let list = byCardEdge.get(k);
    if (!list) {
      list = [];
      byCardEdge.set(k, list);
    }
    list.push(j);
  }
  for (const lst of byCardEdge.values()) {
    const edge = lst[0].exitEdge;
    const rb = lst[0].rb;
    const cside = lst[0].cardSide;
    if (cside === 'left' || cside === 'right') {
      if (edge === 'bottom' || edge === 'top') {
        lst.sort((a, b) => (cside === 'left' ? b.start.x - a.start.x : a.start.x - b.start.x));
        lst.forEach((z, rank) => {
          z.fanY = edge === 'bottom' ? (rb.maxY + 8 + rank * 6.5) : (rb.minY - 8 - rank * 6.5);
        });
      } else {
        const away = (cside === 'left' && edge === 'left') || (cside === 'right' && edge === 'right');
        if (away) {
          const avgEy = lst.reduce((a, z) => a + z.end.y, 0) / lst.length;
          const wrapTop = avgEy < (rb.minY + rb.maxY) / 2;
          lst.sort((a, b) => (wrapTop ? a.start.y - b.start.y : b.start.y - a.start.y));
          lst.forEach((z, rank) => {
            z.fanX = edge === 'left' ? (rb.minX - 8 - rank * 5.8) : (rb.maxX + 8 + rank * 5.8);
            z.wrapY = wrapTop ? (rb.minY - 7 - rank * 5.8) : (rb.maxY + 7 + rank * 5.8);
          });
        }
      }
    } else if (edge === 'left' || edge === 'right') {
      const boardBelow = cside === 'top';
      lst.sort((a, b) => (boardBelow ? b.start.y - a.start.y : a.start.y - b.start.y));
      lst.forEach((z, rank) => {
        z.fanX = edge === 'left' ? (rb.minX - 8 - rank * 6.5) : (rb.maxX + 8 + rank * 6.5);
      });
    } else {
      const away = (cside === 'top' && edge === 'top') || (cside === 'bottom' && edge === 'bottom');
      if (away) {
        const avgEx = lst.reduce((a, z) => a + z.end.x, 0) / lst.length;
        const wrapLeft = avgEx < (rb.minX + rb.maxX) / 2;
        lst.sort((a, b) => (wrapLeft ? a.start.x - b.start.x : b.start.x - a.start.x));
        lst.forEach((z, rank) => {
          z.fanY = edge === 'top' ? (rb.minY - 8 - rank * 6.0) : (rb.maxY + 8 + rank * 6.0);
          z.wrapX = wrapLeft ? (rb.minX - 8 - rank * 6.0) : (rb.maxX + 8 + rank * 6.0);
        });
      }
    }
  }

  // 3. Build Feeder wire jobs (K-Comp shared pin -> Breadboard column hole 0)
  const feederJobs: FeederWireJob[] = (rails || []).map((rail) => {
    const raw = board.pins[rail.bpId];
    const srcPt = boardToMaster(design, raw.x, raw.y);
    const dstPt = rail.feederHole.masterPt;
    const srcApp = getBoardPinApproach(board, rail.bpId);
    return {
      isFeeder: true,
      rail,
      bpId: rail.bpId,
      start: srcPt,
      end: dstPt,
      srcApproach: srcApp,
      cardSide: srcApp === 'right' ? 'right' : 'left',
      approach: 'top'
    };
  });

  // Partition automatic vs. manually sculpted wires (manual wires stay locked and don't consume auto corridor lanes)
  const autoWireJobs = wireJobs.filter((j) => !(j.manualWaypoints && j.manualWaypoints.length > 0));
  const manualWireJobs = wireJobs.filter((j) => Boolean(j.manualWaypoints && j.manualWaypoints.length > 0));

  // 4. Assign river-routed, gap-clamped perimeter corridor tracks for automatic wires + feeders
  const autoByCard = new Map<string, SmartWireJob[]>();
  for (const j of autoWireJobs) {
    const cid = j.box.inst.instanceId;
    const arr = autoByCard.get(cid) ?? [];
    arr.push(j);
    autoByCard.set(cid, arr);
  }
  assignCorridorTracks(autoWireJobs, feederJobs, autoByCard, boardRect);

  // 5. Assemble simplified orthogonal polylines for automatic wires & feeders
  const allJobs = assembleWirePolylines(autoWireJobs, feederJobs, boardRect);

  // 5b. Attach manually positioned orthogonal waypoints (locked against auto-overlap displacement)
  for (const mj of manualWireJobs) {
    const pts = attachManualWaypoints(mj.start, mj.end, mj.manualWaypoints!);
    mj.pts = pts;
    const p0 = pts[0];
    const p1 = pts[1] || mj.end;
    mj.vertical = Math.abs(p1.x - p0.x) < 0.5;
    mj.exitX = mj.vertical ? p0.x : p1.x;
    allJobs.push({ bpId: mj.bpId, pts, locked: true });
  }

  // 6. Global obstacle-aware nearest-free-track overlap resolver across ALL wires (components + feeders)
  const obstacles: BoundingBox[] = [
    { minX: BOARD_TX - 2, minY: BOARD_TY - 2, maxX: BOARD_RIGHT + 2, maxY: BOARD_BOTTOM + 2 },
    ...cardObstacles
  ];
  resolveSmartOverlaps(allJobs, 4.2, 5.5, 8, obstacles);

  for (const j of wireJobs) {
    j.routed = {
      d: roundedOrthoPath(j.pts ?? [], 7),
      exitX: j.exitX ?? j.start.x,
      vertical: Boolean(j.vertical)
    };
  }
  for (const fj of feederJobs) {
    fj.rail.feederPathD = roundedOrthoPath(fj.pts ?? [], 7);
    fj.rail.feederStartPt = fj.start;
  }
}
