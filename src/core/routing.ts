// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Smart Orthogonal Perimeter Wire Routing & Classic Curved Routing
import { getActiveBoard, getBoardGeometry } from '../boards';

export type RoutingEdge = 'top' | 'bottom' | 'left' | 'right';

export interface Point2D {
  x: number;
  y: number;
}

export interface BoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface RoutedWireGeometry {
  d: string;
  exitX: number;
  vertical: boolean;
}

export interface RoutableBox {
  x: number;
  y: number;
  w: number;
  h: number;
  inst?: {
    instanceId?: string;
    rotation?: number;
  } | null;
  _isBreadboard?: boolean;
  _curBpId?: string;
}

export interface BreadboardHoleTarget {
  microDx?: number;
  masterPt?: Point2D;
}

export interface BreadboardFeederRail {
  bpId: string;
  feederHole: {
    masterPt: Point2D;
  };
  feederPathD?: string;
  feederStartPt?: Point2D;
}

export interface OverlapWireJob {
  bpId: string;
  pts: Point2D[];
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
  isFeeder?: boolean;
  cardSide?: RoutingEdge;
  approach?: RoutingEdge;
  targetOff?: number;
  exitEdge?: RoutingEdge;
  fanY?: number;
  fanX?: number;
  wrapY?: number;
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

interface FeederWireJob {
  isFeeder: true;
  rail: BreadboardFeederRail;
  bpId: string;
  start: Point2D;
  end: Point2D;
  srcApproach: RoutingEdge;
  cardSide: RoutingEdge;
  approach: RoutingEdge;
  leftX?: number;
  rightX?: number;
  topY?: number;
  botY?: number;
  pts?: Point2D[];
}

type CorridorWireJob = SmartWireJob | FeederWireJob;

interface OrthoSegment {
  wi: number;
  i: number;
  isInt: boolean;
  c: number;
  lo: number;
  hi: number;
}

export function rotatePoint(x: number, y: number, cx: number, cy: number, deg: number): Point2D {
  if (!deg) return { x, y };
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = x - cx;
  const dy = y - cy;
  return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
}

export function getRotatedBoxBounds(b: RoutableBox, rotOverride: number | null = null): BoundingBox {
  const rot = rotOverride !== null ? rotOverride : (b.inst ? (b.inst.rotation || 0) : 0);
  if (!rot) return { minX: b.x, minY: b.y, maxX: b.x + b.w, maxY: b.y + b.h };
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const corners = [
    rotatePoint(b.x, b.y, cx, cy, rot),
    rotatePoint(b.x + b.w, b.y, cx, cy, rot),
    rotatePoint(b.x + b.w, b.y + b.h, cx, cy, rot),
    rotatePoint(b.x, b.y + b.h, cx, cy, rot)
  ];
  return {
    minX: Math.min(...corners.map((c) => c.x)),
    minY: Math.min(...corners.map((c) => c.y)),
    maxX: Math.max(...corners.map((c) => c.x)),
    maxY: Math.max(...corners.map((c) => c.y))
  };
}

export function boardToMaster(x: number, y: number): Point2D {
  const g = getBoardGeometry();
  return { x: g.tx + x * g.scale, y: g.ty + y * g.scale };
}

export function roundedOrthoPath(points: ReadonlyArray<Point2D>, radius = 7): string {
  const pts: Point2D[] = [];
  for (const p of points) {
    if (!pts.length || Math.hypot(p.x - pts[pts.length - 1].x, p.y - pts[pts.length - 1].y) > 0.8) {
      pts.push(p);
    }
  }
  if (pts.length < 2) return '';
  if (pts.length === 2) {
    return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)} L ${pts[1].x.toFixed(1)} ${pts[1].y.toFixed(1)}`;
  }
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const cur = pts[i];
    const next = pts[i + 1];
    const d1 = Math.hypot(cur.x - prev.x, cur.y - prev.y);
    const d2 = Math.hypot(next.x - cur.x, next.y - cur.y);
    const r = Math.min(radius, d1 * 0.44, d2 * 0.44);
    if (r < 1) {
      d += ` L ${cur.x.toFixed(1)} ${cur.y.toFixed(1)}`;
      continue;
    }
    const ax = cur.x - ((cur.x - prev.x) / d1) * r;
    const ay = cur.y - ((cur.y - prev.y) / d1) * r;
    const bx = cur.x + ((next.x - cur.x) / d2) * r;
    const by = cur.y + ((next.y - cur.y) / d2) * r;
    d += ` L ${ax.toFixed(1)} ${ay.toFixed(1)} Q ${cur.x.toFixed(1)} ${cur.y.toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}`;
  }
  const last = pts[pts.length - 1];
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
}

export function getBoardPinApproach(bpId: string): RoutingEdge {
  const meta = getActiveBoard().pins[bpId];
  if (!meta) return 'bottom';
  if (meta.approach) return meta.approach;
  const g = meta.group;
  if (g === 'digital' || g === 'i2c' || g === 'i2c_h1') return 'top';
  if (g === 'i2c_h2' || g === 'i2c_h3' || g === 'distance') return 'right';
  if (g === 'slot_hc05') return 'bottom';
  if (g === 'slot_esp') return meta.y < 225 ? 'top' : 'bottom';
  if (bpId === 'TOP_GND' || bpId === 'TOP_AREF') return 'top';
  return 'bottom';
}

export function resolveSmartOverlaps(
  wireJobs: ReadonlyArray<OverlapWireJob>,
  tol = 4.2,
  step = 5.5,
  passes = 8
): void {
  const bps = wireJobs.map((j) => j.bpId);

  const collectSegs = (): { hs: OrthoSegment[]; vs: OrthoSegment[] } => {
    const hs: OrthoSegment[] = [];
    const vs: OrthoSegment[] = [];
    for (let wi = 0; wi < wireJobs.length; wi++) {
      const pts = wireJobs[wi].pts;
      const n = pts.length;
      for (let i = 0; i < n - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const isInt = i > 0 && i + 1 < n - 1;
        if (Math.abs(a.y - b.y) < 0.5 && Math.abs(b.x - a.x) > 1.0) {
          hs.push({ wi, i, isInt, c: a.y, lo: Math.min(a.x, b.x), hi: Math.max(a.x, b.x) });
        } else if (Math.abs(a.x - b.x) < 0.5 && Math.abs(b.y - a.y) > 1.0) {
          vs.push({ wi, i, isInt, c: a.x, lo: Math.min(a.y, b.y), hi: Math.max(a.y, b.y) });
        }
      }
    }
    return { hs, vs };
  };

  const isFree = (
    segs: ReadonlyArray<OrthoSegment>,
    myIdx: number,
    cand: number,
    lo: number,
    hi: number,
    ignoreSameBp: boolean
  ): boolean => {
    const myW = segs[myIdx].wi;
    for (let k = 0; k < segs.length; k++) {
      if (k === myIdx || segs[k].wi === myW) continue;
      if (ignoreSameBp && bps[segs[k].wi] === bps[myW]) continue;
      if (Math.abs(segs[k].c - cand) < tol && (Math.min(segs[k].hi, hi) - Math.max(segs[k].lo, lo)) > 3.0) {
        return false;
      }
    }
    return true;
  };

  const mults = [1, -1, 2, -2, 3, -3, 4, -4];
  for (let pass = 0; pass < passes; pass++) {
    let changed = false;
    const { hs, vs } = collectSegs();

    for (let a = 0; a < hs.length; a++) {
      for (let b = a + 1; b < hs.length; b++) {
        const s1 = hs[a], s2 = hs[b];
        if (s1.wi === s2.wi) continue;
        if (Math.abs(s1.c - s2.c) < tol && (Math.min(s1.hi, s2.hi) - Math.max(s1.lo, s2.lo)) > 3.0) {
          const tIdx = s2.isInt ? b : (s1.isInt ? a : -1);
          if (tIdx === -1) continue;
          const ts = hs[tIdx];
          for (const m of mults) {
            const cand = ts.c + m * step;
            if (isFree(hs, tIdx, cand, ts.lo, ts.hi, false)) {
              wireJobs[ts.wi].pts[ts.i].y = cand;
              wireJobs[ts.wi].pts[ts.i + 1].y = cand;
              ts.c = cand;
              changed = true;
              break;
            }
          }
        }
      }
    }

    for (let a = 0; a < vs.length; a++) {
      for (let b = a + 1; b < vs.length; b++) {
        const s1 = vs[a], s2 = vs[b];
        if (s1.wi === s2.wi || bps[s1.wi] === bps[s2.wi]) continue;
        if (Math.abs(s1.c - s2.c) < tol && (Math.min(s1.hi, s2.hi) - Math.max(s1.lo, s2.lo)) > 3.0) {
          const tIdx = s2.isInt ? b : (s1.isInt ? a : -1);
          if (tIdx === -1) continue;
          const ts = vs[tIdx];
          for (const m of mults) {
            const cand = ts.c + m * step;
            if (isFree(vs, tIdx, cand, ts.lo, ts.hi, true)) {
              wireJobs[ts.wi].pts[ts.i].x = cand;
              wireJobs[ts.wi].pts[ts.i + 1].x = cand;
              ts.c = cand;
              changed = true;
              break;
            }
          }
        }
      }
    }
    if (!changed) break;
  }
}

export function routeSmartWires(
  wireJobs: SmartWireJob[],
  rails?: ReadonlyArray<BreadboardFeederRail> | null
): void {
  const { left: BOARD_TX, top: BOARD_TY, right: BOARD_RIGHT, bottom: BOARD_BOTTOM } = getBoardGeometry();
  const byCard = new Map<string, SmartWireJob[]>();
  for (const j of wireJobs) {
    const rb = j.rb;
    if (rb.maxX <= BOARD_TX + 20) j.cardSide = 'left';
    else if (rb.minX >= BOARD_RIGHT - 20) j.cardSide = 'right';
    else if (rb.maxY <= BOARD_TY + 20) j.cardSide = 'top';
    else j.cardSide = 'bottom';
    j.approach = j.bbHole ? 'top' : (j.carrierApproach || getBoardPinApproach(j.bpId));
    j.targetOff = 0;
    const cid = j.box.inst.instanceId;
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

    if (spanX > 60 && spanY > 60) {
      for (const z of clist) {
        const dL = z.start.x - rb.minX, dR = rb.maxX - z.start.x;
        const dT = z.start.y - rb.minY, dB = rb.maxY - z.start.y;
        if (Math.min(dL, dR) <= Math.min(dT, dB)) z.exitEdge = dL <= dR ? 'left' : 'right';
        else z.exitEdge = dT <= dB ? 'top' : 'bottom';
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
    .filter((z) => !z.bbHole && getActiveBoard().pins[z.bpId]?.group === 'digital')
    .map((z) => z.end.x);
  for (const j of wireJobs) {
    if (!j.bbHole && getActiveBoard().pins[j.bpId]?.group === 'i2c_h1') {
      if (wiredDigitalXs.some((dx) => Math.abs(j.end.x - dx) < 4.5)) {
        j.targetOff = 2.4;
      }
    }
  }

  // 2. Per-card staggered exit fanout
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
    if (edge === 'bottom' || edge === 'top') {
      lst.sort((a, b) => (cside === 'left' ? b.start.x - a.start.x : a.start.x - b.start.x));
      lst.forEach((z, rank) => {
        z.fanY = edge === 'bottom' ? (rb.maxY + 8 + rank * 7) : (rb.minY - 8 - rank * 7);
      });
    } else {
      const away = (cside === 'left' && edge === 'left') || (cside === 'right' && edge === 'right');
      if (away) {
        const avgEy = lst.reduce((a, z) => a + z.end.y, 0) / lst.length;
        const wrapTop = avgEy < (rb.minY + rb.maxY) / 2;
        lst.sort((a, b) => (wrapTop ? a.start.y - b.start.y : b.start.y - a.start.y));
        lst.forEach((z, rank) => {
          z.fanX = edge === 'left' ? (rb.minX - 9 - rank * 6.5) : (rb.maxX + 9 + rank * 6.5);
          z.wrapY = wrapTop ? (rb.minY - 8 - rank * 6.5) : (rb.maxY + 8 + rank * 6.5);
        });
      }
    }
  }

  // 3. Build Feeder wire jobs (K-Comp shared pin -> Breadboard column hole 0) so they get their own dedicated corridor tracks!
  const feederJobs: FeederWireJob[] = (rails || []).map((rail) => {
    const raw = getActiveBoard().pins[rail.bpId];
    const srcPt = boardToMaster(raw.x, raw.y);
    const dstPt = rail.feederHole.masterPt;
    const srcApp = getBoardPinApproach(rail.bpId);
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

  // 4. Assign non-overlapping perimeter corridor tracks across BOTH component wires AND feeder wires
  const leftBus: CorridorWireJob[] = [];
  const rightBus: CorridorWireJob[] = [];
  const topBus: CorridorWireJob[] = [];
  const botBus: CorridorWireJob[] = [];
  for (const j of wireJobs) {
    const cs = j.cardSide, ap = j.approach;
    if (cs === 'left') {
      leftBus.push(j);
      if (ap === 'top') topBus.push(j);
      else if (ap === 'bottom') botBus.push(j);
      else if (ap === 'right') {
        j.wrapSide = j.start.y < (BOARD_TY + BOARD_BOTTOM) / 2 ? 'top' : 'bottom';
        (j.wrapSide === 'top' ? topBus : botBus).push(j);
        rightBus.push(j);
      }
    } else if (cs === 'right') {
      rightBus.push(j);
      if (ap === 'top') topBus.push(j);
      else if (ap === 'bottom') botBus.push(j);
      else if (ap === 'left') {
        j.wrapSide = j.start.y < (BOARD_TY + BOARD_BOTTOM) / 2 ? 'top' : 'bottom';
        (j.wrapSide === 'top' ? topBus : botBus).push(j);
        leftBus.push(j);
      }
    } else if (cs === 'top') {
      topBus.push(j);
      if (ap === 'bottom') {
        j.wrapSide = j.start.x < (BOARD_TX + BOARD_RIGHT) / 2 ? 'left' : 'right';
        (j.wrapSide === 'left' ? leftBus : rightBus).push(j);
        botBus.push(j);
      } else if (ap === 'right') rightBus.push(j);
      else if (ap === 'left') leftBus.push(j);
    } else {
      botBus.push(j);
      if (ap === 'top') {
        j.wrapSide = j.start.x < (BOARD_TX + BOARD_RIGHT) / 2 ? 'left' : 'right';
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

  if (leftBus.length) {
    leftBus.sort((a, b) => {
      if (!!a.isFeeder !== !!b.isFeeder) return a.isFeeder ? 1 : -1; // Feeders hug PCB inner edge cleanly
      const da = a.approach === 'top' ? 0 : 1, db = b.approach === 'top' ? 0 : 1;
      if (da !== db) return da - db;
      const dx = a.approach === 'top' ? (b.end.x - a.end.x) : (a.end.x - b.end.x);
      return Math.abs(dx) > 1 ? dx : (a.start.y - b.start.y);
    });
    const leftCardEdges = wireJobs.filter((z) => z.cardSide === 'left').map((z) => z.rb.maxX);
    const maxCardR = leftCardEdges.length ? Math.max(...leftCardEdges) : 296;
    const lo = maxCardR + 8, hi = BOARD_TX - 8;
    const n = leftBus.length;
    const step = Math.min(7.5, Math.max(4.8, (hi - lo) / Math.max(n, 1)));
    const startX = (lo + hi) / 2 - ((n - 1) * step) / 2;
    leftBus.forEach((z, idx) => { z.leftX = startX + idx * step; });
  }

  if (rightBus.length) {
    rightBus.sort((a, b) => {
      if (!!a.isFeeder !== !!b.isFeeder) return a.isFeeder ? -1 : 1;
      const ord = (ap: RoutingEdge | undefined): number => ap === 'right' ? 0 : (ap === 'top' ? 1 : 2);
      if (ord(a.approach) !== ord(b.approach)) return ord(a.approach) - ord(b.approach);
      return Math.abs(a.end.y - b.end.y) > 1 ? (a.end.y - b.end.y) : (a.end.x - b.end.x);
    });
    const rightCardEdges = wireJobs.filter((z) => z.cardSide === 'right').map((z) => z.rb.minX);
    const minCardL = rightCardEdges.length ? Math.min(...rightCardEdges) : 1024;
    const lo = BOARD_RIGHT + 8, hi = minCardL - 8;
    const n = rightBus.length;
    const step = Math.min(7.5, Math.max(4.8, (hi - lo) / Math.max(n, 1)));
    const startX = (lo + hi) / 2 - ((n - 1) * step) / 2;
    rightBus.forEach((z, idx) => { z.rightX = startX + idx * step; });
  }

  if (topBus.length) {
    topBus.sort((a, b) => {
      const sa = a.cardSide === 'left' ? 0 : 1, sb = b.cardSide === 'left' ? 0 : 1;
      if (sa !== sb) return sa - sb;
      return a.cardSide === 'left' ? (a.end.x - b.end.x) : (b.end.x - a.end.x);
    });
    topBus.forEach((z, idx) => { z.topY = BOARD_TY - 14 - idx * 7.4; });
  }

  if (botBus.length) {
    botBus.sort((a, b) => {
      const sa = a.cardSide === 'left' ? 0 : 1, sb = b.cardSide === 'left' ? 0 : 1;
      if (sa !== sb) return sa - sb;
      const ax = a.isFeeder ? a.start.x : a.end.x;
      const bx = b.isFeeder ? b.start.x : b.end.x;
      return a.cardSide === 'left' ? (ax - bx) : (bx - ax);
    });
    botBus.forEach((z, idx) => { z.botY = BOARD_BOTTOM + 14 + idx * 7.4; });
  }

  // 5. Assemble orthogonal polylines for component wires
  const allJobs: OverlapWireJob[] = [];
  for (const j of wireJobs) {
    const sx = j.start.x, sy = j.start.y;
    const ex = j.end.x, ey = j.end.y;
    const cs: RoutingEdge = j.cardSide ?? 'bottom';
    const ap: RoutingEdge = j.approach ?? 'bottom';
    const toff = j.targetOff || 0;
    const pts: Point2D[] = [{ x: sx, y: sy }];
    let curX = sx, curY = sy;

    if (j.exitEdge === 'bottom' || j.exitEdge === 'top') {
      curY = j.fanY ?? curY;
      pts.push({ x: curX, y: curY });
    } else if (j.fanX !== undefined) {
      const wy = j.wrapY ?? curY;
      pts.push({ x: j.fanX, y: curY }, { x: j.fanX, y: wy });
      curX = j.fanX; curY = wy;
    }

    const finishVertical = (trackY: number, fromTop: boolean): void => {
      if (j.bbHole) {
        // Dedicated vertical micro-lane into breadboard hole (zero overlap with feeder or sibling holes!)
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
      const lx = leftX;
      pts.push({ x: lx, y: curY });
      if (ap === 'left') finishLeft(lx);
      else if (ap === 'top') { pts.push({ x: lx, y: topY }); finishVertical(topY, true); }
      else if (ap === 'bottom') { pts.push({ x: lx, y: botY }); finishVertical(botY, false); }
      else if (ap === 'right') {
        const wy = j.wrapSide === 'top' ? topY : botY;
        pts.push({ x: lx, y: wy }, { x: rightX, y: wy });
        finishRight(rightX);
      }
      j.exitX = lx; j.vertical = false;
    } else if (cs === 'right') {
      const rx = rightX;
      pts.push({ x: rx, y: curY });
      if (ap === 'right') finishRight(rx);
      else if (ap === 'left') {
        const wy = j.wrapSide === 'top' ? topY : botY;
        pts.push({ x: rx, y: wy }, { x: leftX, y: wy });
        finishLeft(leftX);
      }
      else if (ap === 'top') { pts.push({ x: rx, y: topY }); finishVertical(topY, true); }
      else if (ap === 'bottom') { pts.push({ x: rx, y: botY }); finishVertical(botY, false); }
      j.exitX = rx; j.vertical = false;
    } else if (cs === 'top') {
      const ty = topY;
      pts.push({ x: curX, y: ty });
      if (ap === 'top') finishVertical(ty, true);
      else if (ap === 'right') { pts.push({ x: rightX, y: ty }); finishRight(rightX); }
      else if (ap === 'left') { pts.push({ x: leftX, y: ty }); finishLeft(leftX); }
      else {
        const wx = j.wrapSide === 'left' ? leftX : rightX;
        pts.push({ x: wx, y: ty }, { x: wx, y: botY });
        finishVertical(botY, false);
      }
      j.exitX = curX; j.vertical = true;
    } else {
      const by = botY;
      pts.push({ x: curX, y: by });
      if (ap === 'bottom') finishVertical(by, false);
      else if (ap === 'right') { pts.push({ x: rightX, y: by }); finishRight(rightX); }
      else if (ap === 'left') { pts.push({ x: leftX, y: by }); finishLeft(leftX); }
      else {
        const wx = j.wrapSide === 'left' ? leftX : rightX;
        pts.push({ x: wx, y: by }, { x: wx, y: topY });
        finishVertical(topY, true);
      }
      j.exitX = curX; j.vertical = true;
    }

    j.pts = pts;
    allJobs.push({ bpId: j.bpId, pts });
  }

  // 6. Assemble orthogonal polylines for Feeder wires (K-Comp shared pin -> Breadboard hole 0)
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
    fj.pts = pts;
    allJobs.push({ bpId: fj.bpId, pts });
  }

  // 7. Global nearest-free-track overlap resolver across ALL wires (components + feeders)
  resolveSmartOverlaps(allJobs);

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

export function buildCurvedWirePath(
  box: RoutableBox,
  start: Point2D,
  end: Point2D,
  laneOffset: number,
  rotOverride: number | null = null
): RoutedWireGeometry {
  const { left: BOARD_TX, right: BOARD_RIGHT } = getBoardGeometry();
  const rb = getRotatedBoxBounds(box, rotOverride);
  const cardLeftOfBoard = rb.maxX <= (BOARD_TX + 25);
  const cardRightOfBoard = rb.minX >= (BOARD_RIGHT - 25);
  const approach = box._isBreadboard ? 'top' : getBoardPinApproach(box._curBpId || '');

  if (cardLeftOfBoard) {
    const corridorX = Math.min(end.x - 16, rb.maxX + 22 + laneOffset);
    const ctrlY = approach === 'top' ? Math.min(start.y, end.y) - 26 : (approach === 'bottom' ? Math.max(start.y, end.y) + 34 + laneOffset * 0.4 : (start.y + end.y) / 2);
    return {
      d: `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} C ${corridorX.toFixed(1)} ${start.y.toFixed(1)}, ${corridorX.toFixed(1)} ${ctrlY.toFixed(1)}, ${end.x.toFixed(1)} ${end.y.toFixed(1)}`,
      exitX: corridorX,
      vertical: false
    };
  }
  if (cardRightOfBoard) {
    const corridorX = Math.max(end.x + 16, rb.minX - 22 + laneOffset);
    const ctrlY = approach === 'top' ? Math.min(start.y, end.y) - 26 : (approach === 'bottom' ? Math.max(start.y, end.y) + 34 + laneOffset * 0.4 : (start.y + end.y) / 2);
    return {
      d: `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} C ${corridorX.toFixed(1)} ${start.y.toFixed(1)}, ${corridorX.toFixed(1)} ${ctrlY.toFixed(1)}, ${end.x.toFixed(1)} ${end.y.toFixed(1)}`,
      exitX: corridorX,
      vertical: false
    };
  }
  const midY = (start.y + end.y) / 2 + laneOffset * 0.6;
  return {
    d: `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} C ${start.x.toFixed(1)} ${midY.toFixed(1)}, ${end.x.toFixed(1)} ${midY.toFixed(1)}, ${end.x.toFixed(1)} ${end.y.toFixed(1)}`,
    exitX: (start.x + end.x) / 2,
    vertical: true
  };
}

export function buildCurvedFeederPath(rail: BreadboardFeederRail, idx: number): { start: Point2D; d: string } {
  const { left: BOARD_TX, top: BOARD_TY, right: BOARD_RIGHT, bottom: BOARD_BOTTOM } = getBoardGeometry();
  const raw = getActiveBoard().pins[rail.bpId];
  const start = boardToMaster(raw.x, raw.y);
  const end = rail.feederHole.masterPt;
  const app = getBoardPinApproach(rail.bpId);
  const off = idx * 10;
  if (app === 'bottom') {
    const botY = BOARD_BOTTOM + 18 + off;
    const leftX = BOARD_TX - 22 - off;
    const topY = BOARD_TY - 18 - off;
    return {
      start,
      d: roundedOrthoPath([start, { x: start.x, y: botY }, { x: leftX, y: botY }, { x: leftX, y: topY }, { x: end.x, y: topY }, end], 12)
    };
  }
  if (app === 'right') {
    const rightX = BOARD_RIGHT + 20 + off;
    const topY = BOARD_TY - 18 - off;
    return {
      start,
      d: roundedOrthoPath([start, { x: rightX, y: start.y }, { x: rightX, y: topY }, { x: end.x, y: topY }, end], 12)
    };
  }
  const topY = BOARD_TY - 18 - off;
  return {
    start,
    d: roundedOrthoPath([start, { x: start.x, y: topY }, { x: end.x, y: topY }, end], 12)
  };
}
