// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Centered Breadboard Carrier Geometry, Per-Hole Tie-Point & Power-Rail Allocator (100% DOM-Free)
import type { BoardCarrierPowerRailSpec, BoardPin, ComponentDef, PinAttachment } from '../types';
import { state } from './state';
import { getActiveBoard, isBoardCarrierActive } from '../boards';
import { boardToMaster, roundedOrthoPath, type Point2D } from './routing';
import { moduleSupports3v3, moduleSupportsDualPower } from './hardware';
import { t } from '../i18n/index';

export type CarrierSide = 'left' | 'right';

export interface CarrierFeederSpec {
  railId: string;
  netId: string;
  label: string;
  color: string;
  side: CarrierSide;
  feederPinId: string;
  feederRowHoleIdx: number;
  pointsBoard: Point2D[];
  pointsMaster: Point2D[];
  pathD: string;
  startMaster: Point2D;
  endMaster: Point2D;
}

export interface CarrierActiveStrip {
  x1: number;
  x2: number;
  y: number;
  color: string;
  netId: string;
}

export interface CarrierHoleBase {
  holeIdx: number;
  label: string;
  boardPt: Point2D;
  masterPt: Point2D;
}

export type CarrierHoleAssignment =
  | (CarrierHoleBase & { kind: 'rail'; railId: string })
  | (CarrierHoleBase & { kind: 'row'; bpId: string });

export interface CarrierWireJob {
  bpId: string;
  p: { id: string; color: string; role?: string };
  net: { id: string; label?: string };
  start: Point2D;
  end: Point2D;
  wireColor?: string;
  attachment?: PinAttachment | null;
  origBoardEnd?: Point2D;
  carrierApproach?: CarrierSide;
  carrierHole?: CarrierHoleAssignment;
  [key: string]: unknown;
}

export interface CarrierAllocationResult {
  feeders: CarrierFeederSpec[];
  activeStrips: CarrierActiveStrip[];
  activeRailIds: Set<string>;
}

export interface CarrierDropTargetBase {
  boardPinId: string;
  isCarrierHole: true;
  label: string;
  shortLabel: string;
  snapLabel: string;
  masterPt: Point2D;
}

export interface CarrierRowHoleTarget extends CarrierDropTargetBase {
  carrierRowHoleIdx: number;
}

export interface CarrierPowerRailTarget extends CarrierDropTargetBase {
  carrierRailId: string;
  carrierRailHoleIdx: number;
  isCarrierRailHole: true;
}

export interface CarrierPinSpecLike {
  role?: string;
  allowedTypes?: string[];
}

export function getCarrierColLetter(side: CarrierSide, holeIdx: number): string {
  const letters = side === 'left' ? ['d', 'c', 'b', 'a'] : ['g', 'h', 'i', 'j'];
  return letters[holeIdx] || '';
}

export function getCarrierRowNum(y: number): number {
  return Math.max(1, Math.round((y - 76) / 19) + 1);
}

/**
 * Returns the primary breadboard tie-point coordinate (in board-local space) for pin flags / single anchors.
 */
export function getCarrierRowAnchorBoardPt(bpId: string): Point2D | null {
  const board = getActiveBoard();
  if (!isBoardCarrierActive(board, state.carrierEnabled) || !board.carrier) return null;
  const meta = board.pins[bpId];
  if (!meta) return null;
  if (meta.approach === 'left') {
    const xs = board.carrier.leftHoleXs;
    return { x: xs[xs.length - 1], y: meta.y };
  }
  if (meta.approach === 'right') {
    const xs = board.carrier.rightHoleXs;
    return { x: xs[xs.length - 1], y: meta.y };
  }
  return null;
}

function hasExplicitHole(att: PinAttachment | null | undefined): boolean {
  return Boolean(att && (att.kind === 'carrier-row' || att.kind === 'carrier-rail') && typeof att.holeIndex === 'number');
}

/**
 * Maps all external wire endpoints onto Breadboard Carrier tie-point holes & power rails.
 * Respects exact per-hole placements (e.g. 2a -> 1b) and power-rail placements (Left +3.3V/GND, Right +5V/GND).
 */
export function allocateCarrierBreadboardConnections(wireJobs: CarrierWireJob[]): CarrierAllocationResult {
  const board = getActiveBoard();
  const empty: CarrierAllocationResult = { feeders: [], activeStrips: [], activeRailIds: new Set<string>() };
  if (!isBoardCarrierActive(board, state.carrierEnabled) || !board.carrier) return empty;

  const carrier = board.carrier;
  const railById = new Map<string, BoardCarrierPowerRailSpec>(carrier.powerRails.map((r) => [r.id, r]));
  const usedRailHoles = new Map<string, Set<number>>();
  const usedRowHoles = new Map<string, Set<number>>();
  const activeRailIds = new Set<string>();
  const activeStrips: CarrierActiveStrip[] = [];
  const boardCenterMasterX = boardToMaster(132, 250).x;

  const markRailHole = (railId: string, idx: number): void => {
    const set = usedRailHoles.get(railId) ?? new Set<number>();
    set.add(idx);
    usedRailHoles.set(railId, set);
  };

  const getFeederRailHoleIdx = (rail: BoardCarrierPowerRailSpec): number => {
    const feederMeta = board.pins[rail.feederPinId];
    if (!feederMeta) return 0;
    if (feederMeta.approach && feederMeta.approach !== rail.side) return rail.ys.length - 1;
    return Math.max(0, Math.min(rail.ys.length - 1, Math.round((feederMeta.y - 76) / 19)));
  };

  const reserveFeederRailHole = (railId: string): void => {
    const rail = railById.get(railId);
    if (rail) markRailHole(railId, getFeederRailHoleIdx(rail));
  };

  const pickNearestFreeRailHole = (railId: string, desiredMasterY: number, preferredIdx?: number): number => {
    const rail = railById.get(railId)!;
    reserveFeederRailHole(railId);
    const taken = usedRailHoles.get(railId)!;
    if (typeof preferredIdx === 'number' && preferredIdx >= 0 && preferredIdx < rail.ys.length && !taken.has(preferredIdx)) {
      taken.add(preferredIdx);
      return preferredIdx;
    }
    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = 0; i < rail.ys.length; i++) {
      if (taken.has(i)) continue;
      const d = Math.abs(boardToMaster(rail.x, rail.ys[i]).y - desiredMasterY);
      if (d < bestDist) { bestDist = d; bestIdx = i; }
    }
    if (bestIdx === -1) bestIdx = 0;
    taken.add(bestIdx);
    return bestIdx;
  };

  const pickFreeRowHole = (bpId: string, holeCount: number, preferredIdx?: number): number => {
    let taken = usedRowHoles.get(bpId);
    if (!taken) { taken = new Set<number>(); usedRowHoles.set(bpId, taken); }
    if (typeof preferredIdx === 'number' && preferredIdx >= 0 && preferredIdx < holeCount && !taken.has(preferredIdx)) {
      taken.add(preferredIdx);
      return preferredIdx;
    }
    // Prefer outermost free hole first (index 3 -> 2 -> 1 -> 0)
    for (let idx = holeCount - 1; idx >= 0; idx--) {
      if (!taken.has(idx)) { taken.add(idx); return idx; }
    }
    return holeCount - 1;
  };

  // Process explicitly pinned holes FIRST so auto-placed wires never steal a manually chosen hole (e.g. 1b)!
  const orderedJobs = [...wireJobs].sort((a, b) => (hasExplicitHole(a.attachment) ? 0 : 1) - (hasExplicitHole(b.attachment) ? 0 : 1));

  for (const job of orderedJobs) {
    const meta = board.pins[job.bpId];
    if (!meta) continue;
    const isCardRight = job.start.x >= boardCenterMasterX;
    const att: PinAttachment | null = job.attachment || null;
    const isPowerNet = job.net.id === 'NET_3V3' || job.net.id === 'NET_5V' || job.net.id === 'NET_GND';

    // 1. Power Rail placement (default for power/GND nets unless user explicitly attached to a pin row)
    if (att?.kind === 'carrier-rail' || (att?.kind !== 'carrier-row' && isPowerNet)) {
      let targetRailId: string | null = null;
      if (att?.kind === 'carrier-rail' && railById.has(att.railId)) {
        targetRailId = att.railId;
      } else if (job.net.id === 'NET_3V3') {
        targetRailId = 'BB_L_3V3';
      } else if (job.net.id === 'NET_5V') {
        targetRailId = 'BB_R_5V';
      } else if (job.net.id === 'NET_GND') {
        targetRailId = isCardRight ? 'BB_R_GND' : 'BB_L_GND';
      }

      const rail = targetRailId ? railById.get(targetRailId) : null;
      if (rail) {
        activeRailIds.add(rail.id);
        const prefHole = att?.kind === 'carrier-rail' ? att.holeIndex : undefined;
        const hIdx = pickNearestFreeRailHole(rail.id, job.start.y, prefHole);
        const bPt: Point2D = { x: rail.x, y: rail.ys[hIdx] };
        const mPt = boardToMaster(bPt.x, bPt.y);
        job.origBoardEnd = job.end;
        job.end = mPt;
        job.carrierApproach = rail.side;
        job.carrierHole = {
          kind: 'rail',
          railId: rail.id,
          holeIdx: hIdx,
          label: `${rail.label} (${rail.side === 'left' ? 'L' : 'R'}${hIdx + 1})`,
          boardPt: bPt,
          masterPt: mPt
        };
        continue;
      }
    }

    // 2. Pin-Row Tie-Point placement (Signal, I2C, or manually placed Power/GND hole like 1b!)
    const isLeft = meta.approach === 'left';
    const isRight = meta.approach === 'right';
    if (!isLeft && !isRight) continue;

    const side: CarrierSide = isLeft ? 'left' : 'right';
    const holeXs = isLeft ? carrier.leftHoleXs : carrier.rightHoleXs;
    const prefRowHole = att?.kind === 'carrier-row' ? att.holeIndex : undefined;
    const holeIdx = pickFreeRowHole(job.bpId, holeXs.length, prefRowHole);
    const hx = holeXs[holeIdx];
    const bPt: Point2D = { x: hx, y: meta.y };
    const mPt = boardToMaster(bPt.x, bPt.y);
    const colLetter = getCarrierColLetter(side, holeIdx);
    const rowNum = getCarrierRowNum(meta.y);

    job.origBoardEnd = job.end;
    job.end = mPt;
    job.carrierApproach = side;
    job.carrierHole = {
      kind: 'row',
      bpId: job.bpId,
      holeIdx,
      label: `${rowNum}${colLetter}`,
      boardPt: bPt,
      masterPt: mPt
    };

    activeStrips.push({
      x1: isLeft ? hx : meta.x,
      x2: isLeft ? meta.x : hx,
      y: meta.y,
      color: job.wireColor || job.p.color,
      netId: job.net.id
    });
  }

  // 3. Build short physical feeder jumpers from ESP32 power pins to each active Breadboard power rail
  const feeders: CarrierFeederSpec[] = [];
  for (const railId of activeRailIds) {
    const rail = railById.get(railId);
    if (!rail) continue;
    const pinMeta = board.pins[rail.feederPinId];
    if (!pinMeta) continue;
    const rowIdx = Math.max(0, Math.min(rail.ys.length - 1, Math.round((pinMeta.y - 76) / 19)));
    const targetY = rail.ys[rowIdx];

    const pinIsLeft = pinMeta.approach === 'left';
    const holeXs = pinIsLeft ? carrier.leftHoleXs : carrier.rightHoleXs;
    // Prefer outermost free hole (a on left, j on right) so feeder is super short and doesn't cross inner holes!
    const feederRowHoleIdx = pickFreeRowHole(rail.feederPinId, holeXs.length);
    const rowHoleX = holeXs[feederRowHoleIdx];

    let ptsBoard: Point2D[];
    if (rail.side === 'left' && pinIsLeft) {
      ptsBoard = [
        { x: rowHoleX, y: pinMeta.y },
        { x: rail.x, y: targetY }
      ];
      activeStrips.push({ x1: rowHoleX, x2: pinMeta.x, y: pinMeta.y, color: rail.color, netId: rail.netId });
    } else if (rail.side === 'right' && !pinIsLeft) {
      ptsBoard = [
        { x: rowHoleX, y: pinMeta.y },
        { x: rail.x, y: targetY }
      ];
      activeStrips.push({ x1: pinMeta.x, x2: rowHoleX, y: pinMeta.y, color: rail.color, netId: rail.netId });
    } else {
      // Cross-board feeder (e.g. 5V_L on bottom-left -> Right +5V rail neatly routed at y=489 above the bottom label)
      const botY = 489;
      ptsBoard = [
        { x: rowHoleX, y: pinMeta.y },
        { x: rowHoleX, y: botY },
        { x: rail.x, y: botY },
        { x: rail.x, y: rail.ys[rail.ys.length - 1] }
      ];
      activeStrips.push({ x1: rowHoleX, x2: pinMeta.x, y: pinMeta.y, color: rail.color, netId: rail.netId });
    }

    const ptsMaster = ptsBoard.map((pt) => boardToMaster(pt.x, pt.y));
    const pathD = roundedOrthoPath(ptsMaster, 6);

    feeders.push({
      railId: rail.id,
      netId: rail.netId,
      label: rail.label,
      color: rail.color,
      side: rail.side,
      feederPinId: rail.feederPinId,
      feederRowHoleIdx,
      pointsBoard: ptsBoard,
      pointsMaster: ptsMaster,
      pathD,
      startMaster: ptsMaster[0],
      endMaster: ptsMaster[ptsMaster.length - 1]
    });
  }

  return { feeders, activeStrips, activeRailIds };
}

/**
 * Returns ALL free individual tie-point hole drop targets (e.g. 1a, 1b, 1c, 1d) for a valid board pin row.
 */
export function getCarrierRowHoleTargets(
  bpId: string,
  meta: BoardPin,
  occupiedRowHoles?: Map<string, Set<number>>
): CarrierRowHoleTarget[] {
  const board = getActiveBoard();
  if (!isBoardCarrierActive(board, state.carrierEnabled) || !board.carrier) return [];
  if (meta.approach !== 'left' && meta.approach !== 'right') return [];

  const side: CarrierSide = meta.approach;
  const holeXs = side === 'left' ? board.carrier.leftHoleXs : board.carrier.rightHoleXs;
  const rowNum = getCarrierRowNum(meta.y);
  const taken = occupiedRowHoles?.get(bpId);
  const cleanPin = bpId.replace(/^PWR_/, '');
  const targets: CarrierRowHoleTarget[] = [];

  for (let holeIdx = 0; holeIdx < holeXs.length; holeIdx++) {
    if (taken && taken.has(holeIdx)) continue;
    const colLetter = getCarrierColLetter(side, holeIdx);
    const coord = `${rowNum}${colLetter}`;
    const isOuter = holeIdx === holeXs.length - 1;
    targets.push({
      boardPinId: bpId,
      carrierRowHoleIdx: holeIdx,
      isCarrierHole: true,
      label: `${coord} (${meta.label || cleanPin})`,
      shortLabel: isOuter ? cleanPin : '',
      snapLabel: `${coord} · ${cleanPin}`,
      masterPt: boardToMaster(holeXs[holeIdx], meta.y)
    });
  }
  return targets;
}

/**
 * Returns individual free hole drop targets along matching Breadboard Carrier outer power rails
 * (Left +3.3V / GND, Right +5V / GND).
 */
export function getCarrierPowerRailTargets(
  pinSpec: CarrierPinSpecLike,
  compDef: ComponentDef | null = null,
  occupiedRailHoles?: Map<string, Set<number>>
): CarrierPowerRailTarget[] {
  const board = getActiveBoard();
  if (!isBoardCarrierActive(board, state.carrierEnabled) || !board.carrier) return [];

  const allowed = new Set<string>(pinSpec.allowedTypes || []);
  if (pinSpec.role === 'GND' || pinSpec.role === 'I2C_GND') allowed.add('GND');
  if (pinSpec.role === 'POWER_3V3') allowed.add('3V3');
  if (pinSpec.role === 'POWER_5V' || pinSpec.role === 'POWER_3V3' || pinSpec.role === 'I2C_VCC') {
    if (compDef && moduleSupportsDualPower(compDef)) {
      allowed.add('3V3');
      allowed.add('5V');
    } else if (pinSpec.role === 'POWER_3V3') {
      allowed.add('3V3');
    } else {
      allowed.add('5V');
      if (board.electrical.logicVoltage < 5 && (!compDef || moduleSupports3v3(compDef))) {
        allowed.add('3V3');
      }
    }
  }

  const wantedNets = new Set<string>();
  if (allowed.has('GND')) wantedNets.add('NET_GND');
  if (allowed.has('3V3')) wantedNets.add('NET_3V3');
  if (allowed.has('5V')) wantedNets.add('NET_5V');
  if (!wantedNets.size) return [];

  const out: CarrierPowerRailTarget[] = [];
  for (const rail of board.carrier.powerRails) {
    if (!wantedNets.has(rail.netId)) continue;
    const sideLbl = rail.side === 'left' ? t('carrier.sideLeft') : t('carrier.sideRight');
    const taken = occupiedRailHoles?.get(rail.id);
    const feederMeta = board.pins[rail.feederPinId];
    const feederIdx = !feederMeta
      ? 0
      : (feederMeta.approach && feederMeta.approach !== rail.side
          ? rail.ys.length - 1
          : Math.max(0, Math.min(rail.ys.length - 1, Math.round((feederMeta.y - 76) / 19))));

    for (let hIdx = 0; hIdx < rail.ys.length; hIdx++) {
      if (hIdx === feederIdx || (taken && taken.has(hIdx))) continue;
      const coord = `${rail.side === 'left' ? 'L' : 'R'}${hIdx + 1}`;
      out.push({
        boardPinId: rail.feederPinId,
        carrierRailId: rail.id,
        carrierRailHoleIdx: hIdx,
        isCarrierHole: true,
        isCarrierRailHole: true,
        label: `${t('carrier.railTipTitle', { label: rail.label })} ${coord} (${sideLbl})`,
        shortLabel: hIdx === Math.floor(rail.ys.length / 2) ? `⊞ ${rail.label}` : '',
        snapLabel: `${rail.label} (${coord})`,
        masterPt: boardToMaster(rail.x, rail.ys[hIdx])
      });
    }
  }
  return out;
}
