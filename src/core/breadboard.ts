// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Red Prototyping Area (Breadboard) Power Distribution Rails & 4+ I²C Bus Expansion Hub Allocator (100% DOM-Free)
import type { BoardPowerPinPriority, BoardSetup, ComponentDef } from '../types';
import { getNetMeta } from './net-meta';
import { boardToMaster, type Point2D } from './routing';
import { t } from '../i18n/index';
import { boardOf, getBoardGeometry } from '../boards';

export type BreadboardHalf = 'T' | 'B';

export interface BreadboardBridge {
  fromCol: number;
  toCol: number;
  row: number;
  fromName: string;
  toName: string;
}

export interface BreadboardFeederHole {
  col: number;
  row: number;
  colName: string;
  holeNum: number;
  boardPt: Point2D;
  masterPt: Point2D;
}

export interface BreadboardHoleAssignment {
  col: number;
  row: number;
  half: BreadboardHalf;
  colName: string;
  holeNum: number;
  microDx: number;
  boardPt: Point2D;
  masterPt: Point2D;
  rail: BreadboardRail;
}

export interface BreadboardWireJob {
  bpId: string;
  p: {
    id: string;
    color: string;
    role?: string;
  };
  start: Point2D;
  end: Point2D;
  box?: { inst: { instanceId: string } };
  def?: ComponentDef;
  forceBreadboard?: boolean;
  origBoardEnd?: Point2D;
  bbHole?: BreadboardHoleAssignment;
  [key: string]: unknown;
}

export interface BreadboardRail {
  bpId: string;
  netId: string;
  netLabel: string;
  half: BreadboardHalf;
  isI2cExpansion: boolean;
  i2cHeader: string | null;
  label: string;
  shortTag: string;
  color: string;
  cols: number[];
  colNames: string[];
  feederHole: BreadboardFeederHole;
  bridges: BreadboardBridge[];
  branches: BreadboardWireJob[];
  feederPathD?: string;
  feederStartPt?: Point2D;
}

export interface BreadboardPinSpecLike {
  role?: string;
  allowedTypes?: string[];
}

export interface BreadboardDropTarget {
  boardPinId: string;
  forceBreadboard: true;
  isBreadboardTarget: true;
  label: string;
  shortLabel: string;
  masterPt: Point2D;
}

export function allocateBreadboardRails(design: BoardSetup, wireJobs: BreadboardWireJob[]): BreadboardRail[] {
  const board = boardOf(design);
  const bb = board.breadboard;
  if (!bb) return [];
  const { cols: BB_COLS, colX: BB_COL_X, topY: BB_TOP_Y, botY: BB_BOT_Y } = bb;
  const { tx: BOARD_TX } = getBoardGeometry(design);
  const byBp = new Map<string, BreadboardWireJob[]>();
  for (const j of wireJobs) {
    let list = byBp.get(j.bpId);
    if (!list) {
      list = [];
      byBp.set(j.bpId, list);
    }
    list.push(j);
  }

  const rails: BreadboardRail[] = [];
  let nextTopCol = 1; // Top half (T2..T16): shared power/system rails (5V, 3.3V, GND, RESET)
  let nextBotCol = 1; // Bottom half (B2..B16): automatic 4+ I²C Bus Expansion Hub (VCC, GND, SCL, SDA)

  // Stable ordering: place Power rails first, then grouped I²C expansion pins in clean VCC/GND/SCL/SDA order
  const i2cPinOrder: Record<string, number> = { VCC: 0, GND: 1, SCL: 2, SDA: 3 };
  const entries = Array.from(byBp.entries()).sort(([a], [b]) => {
    const ma = board.pins[a];
    const mb = board.pins[b];
    const aI2c = Boolean(ma?.headerId);
    const bI2c = Boolean(mb?.headerId);
    if (aI2c !== bI2c) return aI2c ? 1 : -1;
    if (aI2c && bI2c) {
      if (ma.headerId !== mb.headerId) return (ma.headerId || '').localeCompare(mb.headerId || '');
      return (i2cPinOrder[ma.headerRole || ''] ?? 9) - (i2cPinOrder[mb.headerRole || ''] ?? 9);
    }
    return a.localeCompare(b);
  });

  const hasI2cBottomHub = entries.some(([bpId, lst]) => {
    const m = board.pins[bpId];
    return Boolean(m && m.shared && lst.length >= 2 && m.headerId && m.headerRole);
  });

  for (const [bpId, lst] of entries) {
    const meta = board.pins[bpId];
    const forcedBb = lst.some((j) => Boolean(j.forceBreadboard));
    if (!meta || !meta.shared || (lst.length < 2 && !forcedBb)) continue;

    const isI2cExp = Boolean(meta.headerId && meta.headerRole);
    const hdrId = meta.headerId || null;
    const hdrRole = meta.headerRole || null;
    const net = getNetMeta(board, bpId);
    const isBottomGndRail = !isI2cExp && !hasI2cBottomHub && net.id === 'NET_GND';
    const half: BreadboardHalf = (isI2cExp || isBottomGndRail) ? 'B' : 'T';
    const ys = half === 'B' ? BB_BOT_Y : BB_TOP_Y;

    const n = lst.length;
    const colsUsed: number[] = [];
    if (half === 'B') {
      const needed = n <= 3 ? 1 : (1 + Math.ceil((n - 2) / 3));
      for (let k = 0; k < needed; k++) {
        colsUsed.push(Math.min(nextBotCol + k, BB_COLS - 1));
      }
      // Keep I²C bus columns compactly spaced (gap of 1 column between VCC/GND/SCL/SDA, or tight if > 3 modules need bridging)
      nextBotCol = colsUsed[colsUsed.length - 1] + (isI2cExp ? (n <= 3 ? 2 : 1) : (n <= 3 ? 3 : 2));
    } else {
      if (n <= 3) {
        const c = Math.min(nextTopCol, BB_COLS - 2);
        colsUsed.push(c);
        nextTopCol = c + 3;
      } else {
        const needed = 1 + Math.ceil((n - 2) / 3);
        for (let k = 0; k < needed; k++) {
          colsUsed.push(Math.min(nextTopCol + k, BB_COLS - 1));
        }
        nextTopCol = colsUsed[colsUsed.length - 1] + 2;
      }
    }

    const shortLbl = isI2cExp
      ? `I²C ${hdrRole}`
      : bpId
          .replace('PWR_', '')
          .replace('GND1', 'GND')
          .replace('GND2', 'GND')
          .replace('TOP_', '')
          .replace('EXT_', '');
    const shortTag = (isI2cExp && hdrRole) ? hdrRole : shortLbl;
    const railColor = lst[0].p.color;
    const feederCol = colsUsed[0];
    const feederRow = 0;
    const feederBoardPt: Point2D = { x: BB_COL_X[feederCol], y: ys[feederRow] };
    const feederMasterPt = boardToMaster(design, feederBoardPt.x, feederBoardPt.y);

    const branchSlots: Array<{ col: number; row: number; microDx: number }> = [];
    const bridges: BreadboardBridge[] = [];
    if (colsUsed.length === 1) {
      for (let i = 0; i < n; i++) {
        const row = i + 1;
        // Stay strictly within half a breadboard column pitch (~5.46 px in master space) to never overlap adjacent columns
        const microDx = row === 1 ? -3.6 : (row === 2 ? 3.6 : -5.0);
        branchSlots.push({ col: colsUsed[0], row, microDx });
      }
    } else {
      let bi = 0;
      for (const r of [1, 2]) {
        if (bi < n) {
          branchSlots.push({ col: colsUsed[0], row: r, microDx: r === 1 ? -3.6 : 3.6 });
          bi++;
        }
      }
      for (let ci = 1; ci < colsUsed.length; ci++) {
        const prevCol = colsUsed[ci - 1];
        const curCol = colsUsed[ci];
        bridges.push({
          fromCol: prevCol,
          toCol: curCol,
          row: 3,
          fromName: `${half}${prevCol + 1}`,
          toName: `${half}${curCol + 1}`
        });
        for (const r of [0, 1, 2]) {
          if (bi < n) {
            const microDx = r === 0 ? 0 : (r === 1 ? 3.6 : 5.0);
            branchSlots.push({ col: curCol, row: r, microDx });
            bi++;
          }
        }
      }
    }

    const rail: BreadboardRail = {
      bpId,
      netId: net.id,
      netLabel: net.label,
      half,
      isI2cExpansion: isI2cExp,
      i2cHeader: hdrId,
      label: shortLbl,
      shortTag,
      color: railColor,
      cols: colsUsed,
      colNames: colsUsed.map((c) => `${half}${c + 1}`),
      feederHole: {
        col: feederCol,
        row: feederRow,
        colName: `${half}${feederCol + 1}`,
        holeNum: feederRow + 1,
        boardPt: feederBoardPt,
        masterPt: feederMasterPt
      },
      bridges,
      branches: []
    };

    lst.sort((a, b) => {
      const sa = a.start.x < BOARD_TX ? 0 : 1;
      const sb = b.start.x < BOARD_TX ? 0 : 1;
      if (sa !== sb) return sa - sb;
      return a.start.y - b.start.y;
    });

    lst.forEach((job, idx) => {
      const slot = branchSlots[idx] || branchSlots[branchSlots.length - 1];
      const bPt: Point2D = { x: BB_COL_X[slot.col], y: ys[slot.row] };
      const mPt = boardToMaster(design, bPt.x, bPt.y);
      job.bbHole = {
        col: slot.col,
        row: slot.row,
        half,
        colName: `${half}${slot.col + 1}`,
        holeNum: slot.row + 1,
        microDx: slot.microDx,
        boardPt: bPt,
        masterPt: mPt,
        rail
      };
      job.origBoardEnd = job.end;
      job.end = mPt;
      rail.branches.push(job);
    });

    rails.push(rail);
  }

  return rails;
}

/**
 * Computes an explicit drag-to-rewire drop target directly on the onboard red Breadboard
 * for shared power/GND/3.3V/RESET pins — either snapping onto an existing matching rail
 * or creating a fresh rail slot on the appropriate half (bottom = GND, top = +5V / +3.3V / RESET).
 */
export function getBreadboardDropTarget(
  design: BoardSetup,
  pinSpec: BreadboardPinSpecLike,
  existingRails: readonly BreadboardRail[]
): BreadboardDropTarget | null {
  const board = boardOf(design);
  const bb = board.breadboard;
  if (!bb) return null;

  const allowed = pinSpec.allowedTypes || [];
  let role: keyof BoardPowerPinPriority | null = null;
  let netId: string | null = null;
  let railName = '';
  let shortLbl = '';

  if (pinSpec.role === 'GND' || allowed.includes('GND')) {
    role = 'GND'; netId = 'NET_GND'; railName = 'GND'; shortLbl = 'BB GND';
  } else if (pinSpec.role === 'POWER_5V' || allowed.includes('5V')) {
    role = 'POWER_5V'; netId = 'NET_5V'; railName = '5V'; shortLbl = 'BB 5V';
  } else if (pinSpec.role === 'POWER_3V3' || allowed.includes('3V3')) {
    role = 'POWER_3V3'; netId = 'NET_3V3'; railName = '3.3V'; shortLbl = 'BB 3.3V';
  } else if (pinSpec.role === 'RESET' || allowed.includes('RESET')) {
    role = 'RESET'; netId = 'NET_RST'; railName = 'RESET'; shortLbl = 'BB RST';
  } else {
    return null;
  }

  const prioList = board.powerPinPriority?.[role] || [];
  const defaultPin = prioList[0];
  if (!defaultPin || !board.pins[defaultPin]) return null;

  const railList = existingRails || [];

  // 1. If a matching non-I2C rail already exists on the red breadboard, snap directly onto it!
  const matchRail = railList.find((r) => !r.isI2cExpansion && r.netId === netId);
  if (matchRail) {
    const lastCol = matchRail.cols[matchRail.cols.length - 1];
    const ys = matchRail.half === 'B' ? bb.botY : bb.topY;
    const midY = (ys[1] + ys[2]) / 2;
    return {
      boardPinId: matchRail.bpId,
      forceBreadboard: true,
      isBreadboardTarget: true,
      label: t('drag.bbRailTarget', { name: railName, col: matchRail.colNames.join('+') }),
      shortLabel: `⊞ ${shortLbl} (${matchRail.colNames[0]})`,
      masterPt: boardToMaster(design, bb.colX[lastCol], midY)
    };
  }

  // 2. Otherwise offer a clean drop spot on the appropriate breadboard half!
  const hasI2cBottomHub = railList.some((r) => r.isI2cExpansion);
  const useBottom = netId === 'NET_GND' && !hasI2cBottomHub;
  const ys = useBottom ? bb.botY : bb.topY;
  const usedCols = new Set(
    railList
      .filter((r) => (r.half === 'B') === useBottom)
      .flatMap((r) => r.cols)
  );
  let targetCol = 1;
  for (let c = 1; c < bb.cols - 1; c += 2) {
    if (!usedCols.has(c)) { targetCol = c; break; }
  }
  const colName = `${useBottom ? 'B' : 'T'}${targetCol + 1}`;
  const midY = (ys[1] + ys[2]) / 2;

  return {
    boardPinId: defaultPin,
    forceBreadboard: true,
    isBreadboardTarget: true,
    label: t('drag.bbRailTarget', { name: railName, col: colName }),
    shortLabel: `⊞ ${shortLbl}`,
    masterPt: boardToMaster(design, bb.colX[targetCol], midY)
  };
}
