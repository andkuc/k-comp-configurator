// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Deterministic Routing Geometry, Crossing, Obstacle-Avoidance, Breadboard/Carrier & SVG Hygiene Regression Suite
import { beforeEach, describe, expect, it } from 'vitest';
import { getBoardGeometry, setActiveBoard, setActiveCarrierEnabled } from '../boards';
import { CATALOG } from '../catalog';
import { allocateBreadboardRails } from '../core/breadboard';
import {
  allocateCarrierBreadboardConnections,
  getCarrierPowerRailTargets,
  type CarrierWireJob
} from '../core/carrier-breadboard';
import {
  attachManualWaypoints,
  boardToMaster,
  buildCurvedWirePath,
  dragOrthoSegment,
  extractInteriorWaypoints,
  extractOrthoSegments,
  resolveSmartOverlaps,
  roundedOrthoPath,
  routeSmartWires,
  simplifyOrthoPoints,
  type BoundingBox,
  type Point2D,
  type SmartWireJob
} from '../core/routing';
import { validateProjectDocument } from '../core/document';
import { initI18n } from '../i18n';
import { serializeProjectDocument } from '../store/project';
import { renderCarrierFeeders } from '../ui/workbench/wires/feeder-svg';
import { state } from './helpers/project-state';

function countOrthoCrossings(polylines: ReadonlyArray<ReadonlyArray<Point2D>>): number {
  type Seg = { wi: number; horiz: boolean; c: number; lo: number; hi: number };
  const segs: Seg[] = [];
  for (let wi = 0; wi < polylines.length; wi++) {
    const pts = polylines[wi];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if (Math.abs(a.y - b.y) < 0.5 && Math.abs(b.x - a.x) > 1) {
        segs.push({ wi, horiz: true, c: a.y, lo: Math.min(a.x, b.x), hi: Math.max(a.x, b.x) });
      } else if (Math.abs(a.x - b.x) < 0.5 && Math.abs(b.y - a.y) > 1) {
        segs.push({ wi, horiz: false, c: a.x, lo: Math.min(a.y, b.y), hi: Math.max(a.y, b.y) });
      }
    }
  }
  let crossings = 0;
  for (let i = 0; i < segs.length; i++) {
    for (let j = i + 1; j < segs.length; j++) {
      const s1 = segs[i];
      const s2 = segs[j];
      if (s1.wi === s2.wi || s1.horiz === s2.horiz) continue;
      const h = s1.horiz ? s1 : s2;
      const v = s1.horiz ? s2 : s1;
      // Strict interior crossing (excludes shared corner endpoints)
      if (v.c > h.lo + 0.5 && v.c < h.hi - 0.5 && h.c > v.lo + 0.5 && h.c < v.hi - 0.5) {
        crossings++;
      }
    }
  }
  return crossings;
}

function interiorSegmentsIntersectBox(pts: ReadonlyArray<Point2D>, box: BoundingBox, inset = 1): boolean {
  const b: BoundingBox = {
    minX: box.minX + inset,
    minY: box.minY + inset,
    maxX: box.maxX - inset,
    maxY: box.maxY - inset
  };
  for (let i = 1; i < pts.length - 2; i++) {
    const a = pts[i];
    const c = pts[i + 1];
    if (Math.abs(a.y - c.y) < 0.5) {
      const lo = Math.min(a.x, c.x);
      const hi = Math.max(a.x, c.x);
      if (a.y > b.minY && a.y < b.maxY && hi > b.minX && lo < b.maxX) return true;
    } else if (Math.abs(a.x - c.x) < 0.5) {
      const lo = Math.min(a.y, c.y);
      const hi = Math.max(a.y, c.y);
      if (a.x > b.minX && a.x < b.maxX && hi > b.minY && lo < b.maxY) return true;
    }
  }
  return false;
}

function makeJob(
  instanceId: string,
  bpId: string,
  rb: BoundingBox,
  start: Point2D,
  end: Point2D,
  extra: Partial<SmartWireJob> = {}
): SmartWireJob {
  return {
    bpId,
    box: { inst: { instanceId } },
    rb,
    start,
    end,
    ...extra
  };
}

describe('Routing Geometry, Polyline Simplification & Obstacle Avoidance', () => {
  beforeEach(() => {
    initI18n();
    setActiveBoard('kcomp-v2');
    state.boardId = 'kcomp-v2';
    state.carrierEnabled = false;
    state.catalog = CATALOG;
  });

  it('simplifies colinear vertices and collapses 180-degree foldbacks cleanly (R7)', () => {
    const colinear = simplifyOrthoPoints([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 40 }
    ]);
    expect(colinear).toEqual([
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 40 }
    ]);
    const pathD = roundedOrthoPath(colinear, 7);
    expect((pathD.match(/\bQ\b/g) || []).length).toBe(1);
    expect(pathD).not.toContain('NaN');

    // 180-degree spike (0,0) -> (0,24) -> (0,12) -> (40,12) collapses to (0,0) -> (0,12) -> (40,12)
    const foldback = simplifyOrthoPoints([
      { x: 0, y: 0 },
      { x: 0, y: 24 },
      { x: 0, y: 12 },
      { x: 40, y: 12 }
    ]);
    expect(foldback).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 12 },
      { x: 40, y: 12 }
    ]);
  });

  it('prevents resolveSmartOverlaps from pushing segments into board/card obstacles or reversing exits (R1)', () => {
    const g = getBoardGeometry();
    const boardObs: BoundingBox = { minX: g.left - 2, minY: g.top - 2, maxX: g.right + 2, maxY: g.bottom + 2 };
    const w1 = {
      bpId: 'D6',
      pts: [
        { x: g.left - 36, y: 200 },
        { x: g.left - 6, y: 200 },
        { x: g.left - 6, y: g.top - 6 },
        { x: 520, y: g.top - 6 },
        { x: 520, y: g.top + 20 }
      ]
    };
    const w2 = {
      bpId: 'D7',
      pts: [
        { x: g.left - 36, y: 220 },
        { x: g.left - 16, y: 220 },
        { x: g.left - 16, y: g.top - 6 },
        { x: 560, y: g.top - 6 },
        { x: 560, y: g.top + 20 }
      ]
    };

    resolveSmartOverlaps([w1, w2], 4.2, 5.5, 8, [boardObs]);
    // Must push OUTWARD (smaller y, above board), NEVER downward into the board obstacle
    expect(w2.pts[2].y).toBeLessThan(g.top - 6);
    expect(interiorSegmentsIntersectBox(w1.pts, boardObs, 0)).toBe(false);
    expect(interiorSegmentsIntersectBox(w2.pts, boardObs, 0)).toBe(false);
  });

  it('keeps dense left-corridor bundles and tight card placements strictly between card and board (R2)', () => {
    const g = getBoardGeometry();
    const cardRb: BoundingBox = { minX: 18, minY: 160, maxX: 296, maxY: 360 };
    const denseJobs: SmartWireJob[] = [];
    const pinIds = ['D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'D13', 'A0', 'A1', 'A2', 'A3'];
    pinIds.forEach((bpId, idx) => {
      const raw = setActiveBoard('kcomp-v2').pins[bpId];
      denseJobs.push(
        makeJob(
          `c_${Math.floor(idx / 4)}`,
          bpId,
          cardRb,
          { x: 290, y: 180 + idx * 10 },
          boardToMaster(raw.x, raw.y)
        )
      );
    });

    routeSmartWires(denseJobs, []);
    for (const j of denseJobs) {
      expect(j.leftX).toBeGreaterThan(cardRb.maxX);
      expect(j.leftX).toBeLessThan(g.left);
    }

    // Tight placement: card dragged to within 10 px of board left edge
    const tightRb: BoundingBox = { minX: g.left - 288, minY: 200, maxX: g.left - 10, maxY: 340 };
    const rawD6 = setActiveBoard('kcomp-v2').pins.D6;
    const tightJob = makeJob('tight_1', 'D6', tightRb, { x: tightRb.maxX - 4, y: 260 }, boardToMaster(rawD6.x, rawD6.y));
    routeSmartWires([tightJob], []);
    expect(tightJob.leftX).toBeGreaterThan(tightRb.maxX);
    expect(tightJob.leftX).toBeLessThan(g.left);
  });

  it('routes 1-pin, rotated 90/180/270-degree, and top-placed cards without crossing card bodies or misclassifying cardSide (R3, R4)', () => {
    const board = setActiveBoard('kcomp-v2');
    const g = getBoardGeometry();

    // 1. Single-pin card with pin near bottom edge -> must exit bottom, not left/right
    const singleRb: BoundingBox = { minX: 40, minY: 200, maxX: 260, maxY: 320 };
    const singleJob = makeJob('single_1', 'D6', singleRb, { x: 150, y: 316 }, boardToMaster(board.pins.D6.x, board.pins.D6.y));
    routeSmartWires([singleJob], []);
    expect(singleJob.exitEdge).toBe('bottom');

    // 2. Card placed ABOVE board with vertical right-side pin column (90/270 deg) -> must exit right via fanX, never straight down through card
    const topRb: BoundingBox = { minX: 520, minY: 10, maxX: 680, maxY: 110 };
    const topJobs = [
      makeJob('top_1', 'D6', topRb, { x: 676, y: 40 }, boardToMaster(board.pins.D6.x, board.pins.D6.y)),
      makeJob('top_1', 'D7', topRb, { x: 676, y: 70 }, boardToMaster(board.pins.D7.x, board.pins.D7.y))
    ];
    routeSmartWires(topJobs, []);
    for (const j of topJobs) {
      expect(j.cardSide).toBe('top');
      expect(j.exitEdge).toBe('right');
      expect(j.fanX).toBeGreaterThan(topRb.maxX);
      expect(interiorSegmentsIntersectBox(j.pts || [], topRb, 1)).toBe(false);
    }

    // 3. Card placed ABOVE board with 180-deg top-facing pins -> wraps around card cleanly without intersecting card body
    const topFlipJobs = [
      makeJob('top_flip', 'D6', topRb, { x: 570, y: 14 }, boardToMaster(board.pins.D6.x, board.pins.D6.y)),
      makeJob('top_flip', 'D7', topRb, { x: 620, y: 14 }, boardToMaster(board.pins.D7.x, board.pins.D7.y))
    ];
    routeSmartWires(topFlipJobs, []);
    for (const j of topFlipJobs) {
      expect(j.exitEdge).toBe('top');
      expect(j.fanY).toBeLessThan(topRb.minY);
      expect(j.wrapX).toBeDefined();
      expect(interiorSegmentsIntersectBox(j.pts || [], topRb, 1)).toBe(false);
    }

    // 4. Card slightly overlapping board top edge (center clearly above board) -> classified as 'top', NOT 'bottom'
    const overlapTopRb: BoundingBox = { minX: 520, minY: g.top - 95, maxX: 700, maxY: g.top + 15 };
    const overlapJob = makeJob('ov_top', 'D6', overlapTopRb, { x: 600, y: g.top - 10 }, boardToMaster(board.pins.D6.x, board.pins.D6.y));
    routeSmartWires([overlapJob], []);
    expect(overlapJob.cardSide).toBe('top');
  });

  it('picks the shorter Manhattan perimeter wrapSide for opposite-side targets (R4)', () => {
    const board = setActiveBoard('esp32-s3-devkit');
    setActiveCarrierEnabled(true);
    state.carrierEnabled = true;

    const leftCardRb: BoundingBox = { minX: 18, minY: 220, maxX: 296, maxY: 360 };
    // Right-bottom pin (e.g. GPIO18/GND_R3 near bottom-right) from upper-mid left card (y=280): bottom wrap is much shorter!
    const rightBottomPin = board.pins.GND_R3 || board.pins.GPIO1 || Object.values(board.pins).find((p) => p.approach === 'right' && p.y > 400)!;
    const rightBottomId = Object.entries(board.pins).find(([, p]) => p === rightBottomPin)![0];
    const bottomWrapJob = makeJob(
      'wrap_bot',
      rightBottomId,
      leftCardRb,
      { x: 290, y: 280 },
      boardToMaster(rightBottomPin.x, rightBottomPin.y),
      { carrierApproach: 'right' }
    );

    // Right-top pin from upper-mid left card (y=240): top wrap is much shorter!
    const rightTopPin = Object.values(board.pins).find((p) => p.approach === 'right' && p.y < 140)!;
    const rightTopId = Object.entries(board.pins).find(([, p]) => p === rightTopPin)![0];
    const topWrapJob = makeJob(
      'wrap_top',
      rightTopId,
      leftCardRb,
      { x: 290, y: 240 },
      boardToMaster(rightTopPin.x, rightTopPin.y),
      { carrierApproach: 'right' }
    );

    routeSmartWires([bottomWrapJob, topWrapJob], []);
    expect(bottomWrapJob.wrapSide).toBe('bottom');
    expect(topWrapJob.wrapSide).toBe('top');
  });

  it('routes parallel bundles with ZERO avoidable crossings on K-Comp V2 bottom corner and ESP32-S3 left/right edges (R5)', () => {
    // 1. K-Comp V2: 4 wires from left card to bottom pins A0..A3 (previously crossed at bottom-left corner!)
    const k2 = setActiveBoard('kcomp-v2');
    const leftRb: BoundingBox = { minX: 18, minY: 180, maxX: 296, maxY: 340 };
    const k2BottomJobs = ['A0', 'A1', 'A2', 'A3'].map((bpId, i) =>
      makeJob('bot_bundle', bpId, leftRb, { x: 290, y: 210 + i * 24 }, boardToMaster(k2.pins[bpId].x, k2.pins[bpId].y))
    );
    routeSmartWires(k2BottomJobs, []);
    expect(countOrthoCrossings(k2BottomJobs.map((j) => j.pts || []))).toBe(0);

    // 2. ESP32-S3 carrier: 4 descending parallel wires on left edge
    setActiveBoard('esp32-s3-devkit');
    setActiveCarrierEnabled(true);
    state.carrierEnabled = true;
    const g = getBoardGeometry();
    const descLeftJobs = ['GPIO4', 'GPIO5', 'GPIO6', 'GPIO7'].map((bpId, i) =>
      makeJob('esp_dl', bpId, { minX: 18, minY: 120, maxX: 296, maxY: 260 }, { x: 290, y: 150 + i * 22 }, { x: g.left + 40, y: 340 + i * 22 }, { carrierApproach: 'left' })
    );
    routeSmartWires(descLeftJobs, []);
    expect(countOrthoCrossings(descLeftJobs.map((j) => j.pts || []))).toBe(0);

    // 3. ESP32-S3 carrier: 4 ascending parallel wires on left edge
    const ascLeftJobs = ['GPIO4', 'GPIO5', 'GPIO6', 'GPIO7'].map((bpId, i) =>
      makeJob('esp_al', bpId, { minX: 18, minY: 360, maxX: 296, maxY: 500 }, { x: 290, y: 390 + i * 22 }, { x: g.left + 40, y: 170 + i * 22 }, { carrierApproach: 'left' })
    );
    routeSmartWires(ascLeftJobs, []);
    expect(countOrthoCrossings(ascLeftJobs.map((j) => j.pts || []))).toBe(0);

    // 4. ESP32-S3 carrier: 4 descending + 4 ascending parallel wires on right edge
    const descRightJobs = ['GPIO1', 'GPIO2', 'GPIO42', 'GPIO41'].map((bpId, i) =>
      makeJob('esp_dr', bpId, { minX: 1024, minY: 120, maxX: 1302, maxY: 260 }, { x: 1030, y: 150 + i * 22 }, { x: g.right - 40, y: 340 + i * 22 }, { carrierApproach: 'right' })
    );
    routeSmartWires(descRightJobs, []);
    expect(countOrthoCrossings(descRightJobs.map((j) => j.pts || []))).toBe(0);

    const ascRightJobs = ['GPIO1', 'GPIO2', 'GPIO42', 'GPIO41'].map((bpId, i) =>
      makeJob('esp_ar', bpId, { minX: 1024, minY: 360, maxX: 1302, maxY: 500 }, { x: 1030, y: 390 + i * 22 }, { x: g.right - 40, y: 170 + i * 22 }, { carrierApproach: 'right' })
    );
    routeSmartWires(ascRightJobs, []);
    expect(countOrthoCrossings(ascRightJobs.map((j) => j.pts || []))).toBe(0);
  });

  it('keeps breadboard microDx inside half-pitch, rounds carrier feeders above label, and applies SVG export classes (R6, R8)', () => {
    // 1. Breadboard microDx strictly within half a column pitch (10.925 / 2 = 5.46 px)
    const k2 = setActiveBoard('kcomp-v2');
    state.carrierEnabled = false;
    const gndPt = boardToMaster(k2.pins.PWR_GND1.x, k2.pins.PWR_GND1.y);
    const bbJobs = [0, 1, 2, 3, 4].map((i) => ({
      bpId: 'PWR_GND1',
      p: { id: 'GND', color: '#334155', role: 'GND' },
      start: { x: 250, y: 180 + i * 40 },
      end: { ...gndPt }
    }));
    const rails = allocateBreadboardRails(bbJobs);
    expect(rails.length).toBe(1);
    for (const b of rails[0].branches) {
      expect(Math.abs(b.bbHole!.microDx)).toBeLessThanOrEqual(5.2);
    }

    // 2. ESP32-S3 carrier cross-board +5V feeder uses rounded Q path, clears bottom label, and excludes occupied rail hole
    const esp = setActiveBoard('esp32-s3-devkit');
    setActiveCarrierEnabled(true);
    state.carrierEnabled = true;
    const p5v = boardToMaster(esp.pins['5V_L'].x, esp.pins['5V_L'].y);
    const carrierJobs: CarrierWireJob[] = [{
      bpId: '5V_L',
      p: { id: 'VCC', color: '#ef4444', role: 'POWER_5V' },
      net: { id: 'NET_5V', label: '5V' },
      start: { x: 1050, y: 240 },
      end: p5v
    }];
    const alloc = allocateCarrierBreadboardConnections(carrierJobs);
    const r5vFeeder = alloc.feeders.find((f) => f.railId === 'BB_R_5V')!;
    expect(r5vFeeder).toBeDefined();
    expect(r5vFeeder.pathD).toContain(' Q ');
    expect(Math.max(...r5vFeeder.pointsBoard.map((pt) => pt.y))).toBeLessThanOrEqual(490);

    const railTargets = getCarrierPowerRailTargets({ role: 'POWER_5V', allowedTypes: ['5V'] });
    const r5vRail = esp.carrier!.powerRails.find((r) => r.id === 'BB_R_5V')!;
    const lastIdx = r5vRail.ys.length - 1;
    expect(railTargets.some((tgt) => tgt.carrierRailId === 'BB_R_5V' && tgt.carrierRailHoleIdx === lastIdx)).toBe(false);

    // 3. Curved mode respects carrierApproach and arcs around the board for opposite-side targets
    const curvedWrap = buildCurvedWirePath(
      { x: 18, y: 200, w: 278, h: 140, _curBpId: '5V_L', _carrierApproach: 'right' },
      { x: 290, y: 260 },
      { x: getBoardGeometry().right - 20, y: 420 },
      0
    );
    expect(curvedWrap.d).toContain(' Q ');

    // 4. Carrier feeder SVG rendering includes .wire-halo & .wire-hit-path (clean SVG export) and theme-aware end-dot stroke
    const svgNS = 'http://www.w3.org/2000/svg';
    const layer = document.createElementNS(svgNS, 'g') as SVGGElement;
    renderCarrierFeeders(layer, alloc.feeders, { light: true, haloCol: '#ffffff', dotOutline: '#334155' });
    expect(layer.querySelector('.wire-halo')).not.toBeNull();
    expect(layer.querySelector('.wire-hit-path')).not.toBeNull();
    expect(layer.querySelector('filter')).toBeNull();
    expect(layer.querySelector('circle')?.getAttribute('stroke')).toBe('#334155');
  });

  it('supports interactive Manhattan segment dragging, outer Z-jog splitting, rubber-banding, locked overlap protection & JSON round-trip', () => {
    const isAllOrtho = (pts: ReadonlyArray<Point2D>): boolean => {
      for (let i = 0; i < pts.length - 1; i++) {
        const dx = Math.abs(pts[i + 1].x - pts[i].x);
        const dy = Math.abs(pts[i + 1].y - pts[i].y);
        if (dx > 0.5 && dy > 0.5) return false;
      }
      return true;
    };

    // 1. Interior horizontal & vertical segment dragging preserves endpoints & 100% orthogonality
    const basePts: Point2D[] = [
      { x: 280, y: 220 },
      { x: 320, y: 220 },
      { x: 320, y: 110 },
      { x: 520, y: 110 },
      { x: 520, y: 170 }
    ];
    const segs = extractOrthoSegments(basePts);
    expect(segs.length).toBe(4);

    // Drag vertical corridor segment (segIdx=1, x=320 -> x=306)
    const movedV = dragOrthoSegment(basePts, 1, 'v', 306);
    expect(isAllOrtho(movedV)).toBe(true);
    expect(movedV[0]).toEqual(basePts[0]);
    expect(movedV[movedV.length - 1]).toEqual(basePts[basePts.length - 1]);
    expect(movedV[1].x).toBe(306);
    expect(movedV[2].x).toBe(306);

    // Drag horizontal top segment (segIdx=2, y=110 -> y=96)
    const movedH = dragOrthoSegment(movedV, 2, 'h', 96);
    expect(isAllOrtho(movedH)).toBe(true);
    expect(movedH[2].y).toBe(96);
    expect(movedH[3].y).toBe(96);

    // 2. Outer segment drag splits cleanly into an orthogonal Z-jog without moving pinned start/end
    const outerJog = dragOrthoSegment(basePts, 0, 'h', 250);
    expect(isAllOrtho(outerJog)).toBe(true);
    expect(outerJog[0]).toEqual(basePts[0]);
    expect(outerJog[outerJog.length - 1]).toEqual(basePts[basePts.length - 1]);
    expect(outerJog.some((pt) => Math.abs(pt.y - 250) < 0.5)).toBe(true);

    // 3. Rubber-banding when card moves: interior corridor stays pinned while stub re-attaches orthogonally
    const waypoints = extractInteriorWaypoints(movedH);
    const shiftedStart: Point2D = { x: 260, y: 244 };
    const attached = attachManualWaypoints(shiftedStart, basePts[4], waypoints);
    expect(isAllOrtho(attached)).toBe(true);
    expect(attached[0]).toEqual(shiftedStart);
    expect(attached[attached.length - 1]).toEqual(basePts[4]);
    expect(attached.some((pt) => Math.abs(pt.x - 306) < 0.5)).toBe(true);
    expect(attached.some((pt) => Math.abs(pt.y - 96) < 0.5)).toBe(true);

    // 4. routeSmartWires locks manual waypoints against overlap displacement while auto wires dodge them
    const k2 = setActiveBoard('kcomp-v2');
    const rb: BoundingBox = { minX: 18, minY: 160, maxX: 296, maxY: 320 };
    const manualJob = makeJob(
      'm_1',
      'D6',
      rb,
      { x: 280, y: 220 },
      boardToMaster(k2.pins.D6.x, k2.pins.D6.y),
      { manualWaypoints: waypoints }
    );
    const autoJob = makeJob(
      'm_2',
      'D7',
      rb,
      { x: 280, y: 240 },
      boardToMaster(k2.pins.D7.x, k2.pins.D7.y)
    );
    routeSmartWires([manualJob, autoJob], []);
    expect(manualJob.pts!.some((pt) => Math.abs(pt.x - 306) < 0.5)).toBe(true);
    expect(manualJob.pts!.some((pt) => Math.abs(pt.y - 96) < 0.5)).toBe(true);

    // 5. ProjectDocument v1 persistence round-trip preserves sanitized wireWaypoints
    state.active = [{
      instanceId: 'inst_wp_1',
      compId: 'led-single',
      i2cHeader: null,
      pinMap: { SIG: 'D6', GND: 'PWR_GND1' },
      attachments: {},
      wireWaypoints: { SIG: waypoints },
      customPos: null,
      rotation: 0
    }];
    const doc = serializeProjectDocument();
    const validated = validateProjectDocument(JSON.parse(JSON.stringify(doc)));
    expect(validated.nodes[0].modules[0].wireWaypoints?.SIG).toEqual(waypoints);
    state.active = [];
  });
});
