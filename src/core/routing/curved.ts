// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Classic Curved Bézier Wire Routing & Breadboard Feeder Curves (100% DOM-Free)
import { boardOf, getBoardGeometry } from '../../boards';
import type { BoardProfile, BoardSetup } from '../../types';
import {
  boardToMaster,
  getRotatedBoxBounds,
  roundedOrthoPath,
  type Point2D,
  type RoutableBox,
  type RoutedWireGeometry,
  type RoutingEdge
} from './geometry';

export interface BreadboardFeederRail {
  bpId: string;
  feederHole: {
    masterPt: Point2D;
  };
  feederPathD?: string;
  feederStartPt?: Point2D;
}

export function getBoardPinApproach(board: BoardProfile, bpId: string): RoutingEdge {
  const meta = board.pins[bpId];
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

export function buildCurvedWirePath(
  design: BoardSetup,
  box: RoutableBox,
  start: Point2D,
  end: Point2D,
  laneOffset: number,
  rotOverride: number | null = null
): RoutedWireGeometry {
  const { left: BOARD_TX, top: BOARD_TY, right: BOARD_RIGHT, bottom: BOARD_BOTTOM } = getBoardGeometry(design);
  const rb = getRotatedBoxBounds(box, rotOverride);
  const cardLeftOfBoard = rb.maxX <= (BOARD_TX + 25);
  const cardRightOfBoard = rb.minX >= (BOARD_RIGHT - 25);
  const approach: RoutingEdge = box._isBreadboard
    ? 'top'
    : (box._carrierApproach || getBoardPinApproach(boardOf(design), box._curBpId || ''));

  if (cardLeftOfBoard) {
    // Opposite-side target on the right edge: arc smoothly over the shorter top/bottom board edge instead of crossing the PCB
    if (approach === 'right') {
      const topCost = Math.abs(start.y - BOARD_TY) + Math.abs(end.y - BOARD_TY);
      const botCost = Math.abs(start.y - BOARD_BOTTOM) + Math.abs(end.y - BOARD_BOTTOM);
      const wrapY = topCost <= botCost
        ? (BOARD_TY - 24 - Math.abs(laneOffset) * 0.5)
        : (BOARD_BOTTOM + 24 + Math.abs(laneOffset) * 0.5);
      const leftX = Math.max(start.x + 14, Math.min(BOARD_TX - 12, rb.maxX + 18 + laneOffset * 0.4));
      const rightX = Math.max(end.x + 18, BOARD_RIGHT + 18 + Math.abs(laneOffset) * 0.4);
      return {
        d: roundedOrthoPath([start, { x: leftX, y: start.y }, { x: leftX, y: wrapY }, { x: rightX, y: wrapY }, { x: rightX, y: end.y }, end], 16),
        exitX: leftX,
        vertical: false
      };
    }

    const rawCorridor = Math.min(end.x - 16, rb.maxX + 22 + laneOffset);
    const corridorX = end.x > start.x + 28
      ? Math.max(start.x + 14, rawCorridor)
      : (start.x + end.x) / 2;
    const ctrlY = approach === 'top'
      ? Math.min(start.y, end.y) - 26
      : (approach === 'bottom' ? Math.max(start.y, end.y) + 34 + laneOffset * 0.4 : (start.y + end.y) / 2);
    return {
      d: `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} C ${corridorX.toFixed(1)} ${start.y.toFixed(1)}, ${corridorX.toFixed(1)} ${ctrlY.toFixed(1)}, ${end.x.toFixed(1)} ${end.y.toFixed(1)}`,
      exitX: corridorX,
      vertical: false
    };
  }

  if (cardRightOfBoard) {
    // Opposite-side target on the left edge: arc smoothly around the shorter top/bottom board edge
    if (approach === 'left') {
      const topCost = Math.abs(start.y - BOARD_TY) + Math.abs(end.y - BOARD_TY);
      const botCost = Math.abs(start.y - BOARD_BOTTOM) + Math.abs(end.y - BOARD_BOTTOM);
      const wrapY = topCost <= botCost
        ? (BOARD_TY - 24 - Math.abs(laneOffset) * 0.5)
        : (BOARD_BOTTOM + 24 + Math.abs(laneOffset) * 0.5);
      const rightX = Math.min(start.x - 14, Math.max(BOARD_RIGHT + 12, rb.minX - 18 + laneOffset * 0.4));
      const leftX = Math.min(end.x - 18, BOARD_TX - 18 - Math.abs(laneOffset) * 0.4);
      return {
        d: roundedOrthoPath([start, { x: rightX, y: start.y }, { x: rightX, y: wrapY }, { x: leftX, y: wrapY }, { x: leftX, y: end.y }, end], 16),
        exitX: rightX,
        vertical: false
      };
    }

    const rawCorridor = Math.max(end.x + 16, rb.minX - 22 + laneOffset);
    const corridorX = start.x > end.x + 28
      ? Math.min(start.x - 14, rawCorridor)
      : (start.x + end.x) / 2;
    const ctrlY = approach === 'top'
      ? Math.min(start.y, end.y) - 26
      : (approach === 'bottom' ? Math.max(start.y, end.y) + 34 + laneOffset * 0.4 : (start.y + end.y) / 2);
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

export function buildCurvedFeederPath(design: BoardSetup, rail: BreadboardFeederRail, idx: number): { start: Point2D; d: string } {
  const { left: BOARD_TX, top: BOARD_TY, right: BOARD_RIGHT, bottom: BOARD_BOTTOM } = getBoardGeometry(design);
  const board = boardOf(design);
  const raw = board.pins[rail.bpId];
  const start = boardToMaster(design, raw.x, raw.y);
  const end = rail.feederHole.masterPt;
  const app = getBoardPinApproach(board, rail.bpId);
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
