// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Regression Suite: Discrete Part Wires on Rotated Parts (pin anchors, exit directions, body-aware routing, #74)
import { beforeEach, describe, expect, it } from 'vitest';
import { boardOf } from '../boards';
import { addDiscretePart, assignPartPinNet, createEmptyCircuit, getDiscretePartDef } from '../core/circuit';
import { partBounds } from '../core/circuit-part-places';
import {
  boardToMaster,
  buildCircuitCurvedPathD,
  CIRCUIT_CURVE_SWING,
  routeCircuitWire,
  segmentHitsBox,
  type BoundingBox,
  type Point2D,
  type RoutingEdge
} from '../core/routing';
import type { CircuitDocument, DiscretePartDef } from '../types';
import { renderCircuitWorkbenchLayer, type CircuitCanvasCallbacks } from '../ui/circuit/canvas-layer';
import {
  CIRCUIT_PART_CX,
  CIRCUIT_PART_CY,
  getCircuitPartLocalPins,
  getWorldCircuitPartPins
} from '../ui/circuit/part-svg';
import { createDice } from './design-record/dice';
import { state, useBoard } from './helpers/project-state';

const ROTATIONS = [0, 90, 180, 270] as const;
const DIR_VEC: Readonly<Record<RoutingEdge, Point2D>> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 }
};

function resistorDef(): DiscretePartDef {
  const def = getDiscretePartDef('resistor');
  if (!def) throw new Error('resistor part definition missing');
  return def;
}

/** Same mapping the SVG `rotate(deg, cx, cy)` transform applies to a local point (y axis down). */
function svgRotate(x: number, y: number, deg: number): Point2D {
  const r = (deg * Math.PI) / 180;
  const dx = x - CIRCUIT_PART_CX;
  const dy = y - CIRCUIT_PART_CY;
  return {
    x: CIRCUIT_PART_CX + dx * Math.cos(r) - dy * Math.sin(r),
    y: CIRCUIT_PART_CY + dx * Math.sin(r) + dy * Math.cos(r)
  };
}

function unitDir(a: Point2D, b: Point2D): Point2D {
  return { x: Math.sign(Math.round(b.x - a.x)) || 0, y: Math.sign(Math.round(b.y - a.y)) || 0 };
}

/** Asserts a pin→target route leaves the pin outward, never folds back and never crosses the part body. */
function expectCleanRoute(pts: ReadonlyArray<Point2D>, start: Point2D, startDir: RoutingEdge, end: Point2D, endDir: RoutingEdge, bodies: ReadonlyArray<BoundingBox>): void {
  expect(pts[0]).toEqual(start);
  expect(pts[pts.length - 1]).toEqual(end);
  expect(unitDir(pts[0], pts[1])).toEqual(DIR_VEC[startDir]);
  const lastDir = unitDir(pts[pts.length - 2], pts[pts.length - 1]);
  expect(lastDir).toEqual({ x: -DIR_VEC[endDir].x || 0, y: -DIR_VEC[endDir].y || 0 });
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    expect(Math.abs(a.x - b.x) < 0.01 || Math.abs(a.y - b.y) < 0.01).toBe(true);
    if (i > 0) {
      const prev = unitDir(pts[i - 1], a);
      const cur = unitDir(a, b);
      expect(prev.x === -cur.x && prev.y === -cur.y).toBe(false);
    }
    if (i > 0 && i < pts.length - 2) {
      for (const box of bodies) expect(segmentHitsBox(a, b, box)).toBe(false);
    }
  }
}

describe('discrete part pin anchors under rotation', () => {
  it.each(ROTATIONS)('resistor pin anchors and exit directions match the rendered SVG at %i°', (rot) => {
    const def = resistorDef();
    const pos = { x: 300, y: 200 };
    const local = getCircuitPartLocalPins(def);
    const world = getWorldCircuitPartPins(def, pos, rot);
    expect(world).toHaveLength(2);
    world.forEach((wp, i) => {
      const exp = svgRotate(local[i].localX, local[i].localY, rot);
      expect(wp.x).toBeCloseTo(pos.x + exp.x, 1);
      expect(wp.y).toBeCloseTo(pos.y + exp.y, 1);
      // Exit direction points away from the part center (outward lead)
      const v = DIR_VEC[wp.exitDir];
      const outward = (wp.x - (pos.x + CIRCUIT_PART_CX)) * v.x + (wp.y - (pos.y + CIRCUIT_PART_CY)) * v.y;
      expect(outward).toBeGreaterThan(0);
    });
  });
});

describe('body-aware circuit wire routing (#74)', () => {
  beforeEach(() => useBoard('esp32-s3-devkit'));

  it('standing resistor (90°): wire from the top pin wraps around the body instead of running through it', () => {
    const def = resistorDef();
    const pos = { x: 293, y: 70 };
    const [top] = getWorldCircuitPartPins(def, pos, 90);
    expect(top.exitDir).toBe('top');
    const end = { x: 25, y: 68 };
    const pts = routeCircuitWire({ x: top.x, y: top.y }, top.exitDir, end, 'right', [partBounds(pos, 90)]);
    expectCleanRoute(pts, { x: top.x, y: top.y }, top.exitDir, end, 'right', [partBounds(pos, 90)]);
  });

  it('lying resistor (0°): right pin wired to a board pin on the left no longer folds back over the left pin', () => {
    const def = resistorDef();
    const pos = { x: 440, y: 246 };
    const [, right] = getWorldCircuitPartPins(def, pos, 0);
    expect(right.exitDir).toBe('right');
    const end = { x: 25, y: 380 };
    const body = partBounds(pos, 0);
    const pts = routeCircuitWire({ x: right.x, y: right.y }, right.exitDir, end, 'right', [body]);
    expectCleanRoute(pts, { x: right.x, y: right.y }, right.exitDir, end, 'right', [body]);
    // The route must never share the left pin's horizontal lead track (the old "merges into the teal wire" bug)
    const [left] = getWorldCircuitPartPins(def, pos, 0);
    const onLeftTrack = pts.slice(1, -1).some((p, i, arr) => i > 0 && p.y === left.y && arr[i - 1].y === left.y && Math.min(p.x, arr[i - 1].x) < left.x);
    expect(onLeftTrack).toBe(false);
  });

  it('forward case keeps the classic mid-X Manhattan shape', () => {
    const start = { x: 446, y: 272 };
    const end = { x: 25, y: 309 };
    const pts = routeCircuitWire(start, 'left', end, 'right', [partBounds({ x: 440, y: 246 }, 0)]);
    expect(pts).toEqual([start, { x: 236, y: 272 }, { x: 236, y: 309 }, end]);
  });

  it.each(ROTATIONS)('every pin of a resistor at %i° reaches board pins on all sides cleanly', (rot) => {
    const def = resistorDef();
    const pos = { x: 500, y: 300 };
    const body = partBounds(pos, rot);
    const targets: Array<{ pt: Point2D; dir: RoutingEdge }> = [
      { pt: { x: 40, y: 330 }, dir: 'right' },
      { pt: { x: 40, y: 80 }, dir: 'right' },
      { pt: { x: 900, y: 320 }, dir: 'left' },
      { pt: { x: 560, y: 40 }, dir: 'bottom' },
      { pt: { x: 520, y: 600 }, dir: 'top' }
    ];
    for (const wp of getWorldCircuitPartPins(def, pos, rot)) {
      for (const tgt of targets) {
        const start = { x: wp.x, y: wp.y };
        const pts = routeCircuitWire(start, wp.exitDir, tgt.pt, tgt.dir, [body]);
        expectCleanRoute(pts, start, wp.exitDir, tgt.pt, tgt.dir, [body]);
      }
    }
  });

  it.each(ROTATIONS)('part-to-part wires avoid both bodies (second part at %i°)', (rot) => {
    const def = resistorDef();
    const posA = { x: 300, y: 300 };
    const posB = { x: 480, y: 330 };
    const bodies = [partBounds(posA, 90), partBounds(posB, rot)];
    for (const a of getWorldCircuitPartPins(def, posA, 90)) {
      for (const b of getWorldCircuitPartPins(def, posB, rot)) {
        const pts = routeCircuitWire({ x: a.x, y: a.y }, a.exitDir, { x: b.x, y: b.y }, b.exitDir, bodies);
        expectCleanRoute(pts, { x: a.x, y: a.y }, a.exitDir, { x: b.x, y: b.y }, b.exitDir, bodies);
      }
    }
  });

  it('curved mode tangents follow the pin exit and the board lead-out', () => {
    const d = buildCircuitCurvedPathD({ x: 345, y: 30 }, 'top', { x: 25, y: 68 }, 'right');
    const nums = d.replace(/[MC,]/g, ' ').trim().split(/\s+/).map(Number);
    const [sx, sy, c1x, c1y, c2x, c2y, ex, ey] = nums;
    expect(c1x).toBe(sx);
    expect(c1y).toBeLessThan(sy);
    expect(c2y).toBe(ey);
    expect(c2x).toBeGreaterThan(ex);
  });

  it('a curve never swings out of the box around its ends by more than CIRCUIT_CURVE_SWING, and that far it can', () => {
    const dice = createDice(208);
    const place = (): Point2D => ({ x: dice.below(900), y: dice.below(900) });
    const edges: RoutingEdge[] = ['left', 'right', 'top', 'bottom'];
    const swing = (a: Point2D, from: RoutingEdge, b: Point2D, to: RoutingEdge): number => {
      const [x0, y0, x1, y1, x2, y2, x3, y3] = buildCircuitCurvedPathD(a, from, b, to).match(/-?[\d.]+/g)!.map(Number);
      const at = (p0: number, p1: number, p2: number, p3: number, t: number): number =>
        (1 - t) ** 3 * p0 + 3 * (1 - t) ** 2 * t * p1 + 3 * (1 - t) * t ** 2 * p2 + t ** 3 * p3;
      const over = (p0: number, p1: number, p2: number, p3: number): number =>
        Math.max(...Array.from({ length: 51 }, (_, i) => at(p0, p1, p2, p3, i / 50)).flatMap((v) => [Math.min(p0, p3) - v, v - Math.max(p0, p3)]));
      return Math.max(over(x0, x1, x2, x3), over(y0, y1, y2, y3));
    };
    for (let n = 0; n < 2000; n++) expect(swing(place(), dice.pick(edges)!, place(), dice.pick(edges)!)).toBeLessThanOrEqual(CIRCUIT_CURVE_SWING + 0.1);
    expect(swing({ x: 0, y: 0 }, 'top', { x: 600, y: 0 }, 'top')).toBeCloseTo(CIRCUIT_CURVE_SWING, 6);
  });
});

describe('rendered circuit wires on the Hardware Workbench (#74)', () => {
  beforeEach(() => {
    useBoard('esp32-s3-devkit');
    state.wireMode = 'manhattan' as typeof state.wireMode;
    document.body.innerHTML = `<svg id="masterSvg" viewBox="0 0 1320 690"><g id="circuitWiresLayer"></g><g id="circuitLayer"></g></svg>`;
  });

  function parseD(d: string): Point2D[] {
    const nums = d.replace(/[MLQ]/g, ' ').trim().split(/\s+/).map(Number);
    const pts: Point2D[] = [];
    for (let i = 0; i + 1 < nums.length; i += 2) pts.push({ x: nums[i], y: nums[i + 1] });
    return pts;
  }

  it.each(ROTATIONS)('board wire starts exactly at the pin dot and leaves outward at %i°', (rot) => {
    const board = boardOf(state);
    let doc: CircuitDocument = createEmptyCircuit(board.id);
    const added = addDiscretePart(doc, 'resistor', { workbenchPos: { x: 700, y: 260 }, rotation: rot });
    doc = assignPartPinNet(added.doc, board, added.part.id, '1', { kind: 'board-pin', boardPinId: 'GPIO1' });
    doc = assignPartPinNet(doc, board, added.part.id, '2', { kind: 'board-pin', boardPinId: 'GPIO47' });
    const noop = (): void => undefined;
    const cb: CircuitCanvasCallbacks = {
      getPendingPinKey: () => null,
      onShowProperties: noop,
      onRemovePart: noop,
      onRotatePart: noop,
      onClickPartPin: noop,
      onConnectBoardPin: noop,
      onConnectPartPin: noop,
      onMovePart: noop,
      onDeleteWire: noop,
      onConnectModulePin: noop,
      onCommitModuleWaypoints: noop,
      onCommitWaypoints: noop
    };
    renderCircuitWorkbenchLayer(doc, cb);

    const part = doc.parts[0];
    const def = resistorDef();
    const body = partBounds(part.workbenchPos!, rot);
    const pins = getWorldCircuitPartPins(def, part.workbenchPos!, rot, part.params);
    const strokes = Array.from(document.querySelectorAll<SVGPathElement>('#circuitWiresLayer path.wire-stroke'));
    expect(strokes).toHaveLength(2);
    for (const wp of pins) {
      const boardPin = board.pins[wp.pinId === '1' ? 'GPIO1' : 'GPIO47'];
      const boardPt = boardToMaster(state, boardPin.x, boardPin.y);
      const path = strokes
        .map((s) => parseD(s.getAttribute('d') || ''))
        .find((p) => Math.abs(p[0].x - wp.x) < 0.11 && Math.abs(p[0].y - wp.y) < 0.11);
      expect(path, `wire for pin ${wp.pinId}`).toBeDefined();
      const pts = path!;
      expect(unitDir(pts[0], pts[1])).toEqual(DIR_VEC[wp.exitDir]);
      expect(pts[pts.length - 1].x).toBeCloseTo(boardPt.x, 1);
      expect(pts[pts.length - 1].y).toBeCloseTo(boardPt.y, 1);
      // No straight piece of the rendered wire (beyond the pin lead) runs through the part body
      for (let i = 1; i < pts.length - 2; i++) {
        expect(segmentHitsBox(pts[i], pts[i + 1], body)).toBe(false);
      }
    }
  });
});
