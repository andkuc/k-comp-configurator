// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Wire Layer Orchestrator & Public Barrel (Rendering, Drag-to-Rewire, Net Highlighting & Pin Flags)
import { getNetMeta } from '../../core/net-meta';
import { state, isLightTheme } from '../../core/state';
import { $ } from '../dom-utils';
import { computeUartAssignments } from '../../core/hardware';
import { allocateBreadboardRails } from '../../core/breadboard';
import { allocateCarrierBreadboardConnections, type CarrierHoleAssignment } from '../../core/carrier-breadboard';
import {
  rotatePoint, getRotatedBoxBounds, boardToMaster,
  routeSmartWires, buildCurvedWirePath, buildCurvedFeederPath, type Point2D
} from '../../core/routing';
import { getActiveBoard } from '../../boards';
import { appBus } from '../../store/bus';
import { setLastCarrierWireHoles, type CarrierWireHoleRef } from './shared';
import { renderBreadboardActiveRails } from './breadboard-svg';
import { renderCarrierActiveOverlay } from './carrier-breadboard-svg';
import { setHoveredNet, renderPinFlags } from './wires/net-highlight';
import { renderCarrierFeeders, renderBreadboardFeeders } from './wires/feeder-svg';
import { renderComponentWiresAndHandles } from './wires/wire-svg';
import { getModuleLinkHost, locateModulePins, setModulePins, type ModulePinPoint } from './wires/module-links';
import {
  getWireDashPattern,
  isI2cSignalNet,
  isI2cSignalRole,
  type PlacedComponentEntry,
  type WireRenderTheme,
  type WorkbenchWireJob
} from './wires/types';

export { setHoveredNet, renderPinFlags } from './wires/net-highlight';
export { renderDragOverlay } from './wires/drag-overlay';
export { wireDragHandlers } from './wires/wire-drag';
export { startSegmentDrag, resetWireWaypoints } from './wires/segment-drag';
export type {
  WireDragMeta, WireDropTarget, LockedDropTarget, WireDragState, WireSegmentDragState, WorkbenchWireJob
} from './wires/types';

/** While a module moves, its wires to the circuit follow; otherwise the circuit draws them itself. */
let wasDragging = false;

function publishModulePins(pins: ReadonlyArray<ModulePinPoint>, isDragging: boolean): void {
  setModulePins(pins);
  if (isDragging || wasDragging) getModuleLinkHost()?.redraw();
  wasDragging = isDragging;
}

export function renderWiresAndHandles(
  dragInstId: string | null = null,
  dragDx = 0,
  dragDy = 0,
  dragRot: number | null = null
): void {
  const wiresLayer = $('#wiresLayer') as SVGGElement | null;
  const handlesLayer = $('#handlesLayer') as SVGGElement | null;
  if (!wiresLayer || !handlesLayer) return;
  wiresLayer.innerHTML = '';
  handlesLayer.innerHTML = '';
  setHoveredNet(null);
  appBus.emit('tooltip:hide');

  const light = isLightTheme();
  const theme: WireRenderTheme = {
    light,
    haloCol: light ? '#ffffff' : '#090d16',
    dotOutline: light ? '#334155' : '#0f172a'
  };

  const uartAssigns = computeUartAssignments();
  const uartValues = Object.values(uartAssigns);
  const hasHwUart = uartValues.some((u) => u.kind === 'hw');
  const hasSwUart = uartValues.some((u) => u.kind === 'sw');
  ($('#legHwUart') as HTMLElement | null)?.classList.toggle('hidden', !hasHwUart);
  ($('#legSwUart') as HTMLElement | null)?.classList.toggle('hidden', !hasSwUart);

  const board = getActiveBoard();
  const wireJobs: WorkbenchWireJob[] = [];
  const modulePins: ModulePinPoint[] = [];
  let hasI2cSignal = false;
  for (const entry of (state.placedEntries as PlacedComponentEntry[])) {
    if (entry.isBoardMounted) continue;
    const { def, scale } = entry;
    const isDragged = Boolean(dragInstId && entry.box.inst.instanceId === dragInstId);
    const ox = isDragged ? dragDx : 0;
    const oy = isDragged ? dragDy : 0;
    const box = isDragged ? { ...entry.box, x: entry.box.x + ox, y: entry.box.y + oy } : entry.box;
    const rot = (isDragged && dragRot !== null) ? dragRot : (box.inst.rotation || 0);
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    const drawX = entry.drawX + ox;
    const drawY = entry.drawY + oy;
    const isFocused = !state.focusedId || state.focusedId === box.inst.instanceId || isDragged;
    const rb = getRotatedBoxBounds(box, rot);
    const pointOf = (pinId: string): Point2D | null => {
      const anchor = def.pinAnchors?.[pinId];
      if (!anchor) return null;
      const [ax, ay] = Array.isArray(anchor) ? anchor : [anchor.x, anchor.y];
      return rotatePoint(drawX + ax * scale, drawY + ay * scale, cx, cy, rot);
    };
    modulePins.push(...locateModulePins(def, box.inst, rb, pointOf));

    for (const p of def.pins) {
      const bpId = box.inst.pinMap[p.id];
      if (!bpId) continue;
      const boardPtRaw = board.pins[bpId];
      const start = pointOf(p.id);
      if (!boardPtRaw || !start) continue;

      const end = boardToMaster(boardPtRaw.x, boardPtRaw.y);
      const net = getNetMeta(bpId);
      const pinColor = p.color || '#94a3b8';
      const pinWithColor: WorkbenchWireJob['p'] = p.color ? (p as WorkbenchWireJob['p']) : { ...p, color: pinColor };
      const isUartSignal = p.role === 'UART_RX' || p.role === 'UART_TX';
      const uartInfo = isUartSignal ? (uartAssigns[box.inst.instanceId] || null) : null;
      const isPowerPin = p.role === 'POWER_5V' || p.role === 'POWER_3V3' || p.role === 'I2C_VCC';
      const powerRailCol = isPowerPin
        ? (net.id === 'NET_3V3' ? '#fb923c' : (net.id === 'NET_5V' ? '#ef4444' : pinColor))
        : pinColor;
      const wireColor = uartInfo
        ? (uartInfo.kind === 'hw'
            ? (p.role === 'UART_RX' ? '#06b6d4' : '#0ea5e9')
            : (p.role === 'UART_RX' ? '#c084fc' : '#f59e0b'))
        : powerRailCol;
      const wireDash = getWireDashPattern(p.role, uartInfo?.kind, net.id);
      if (isI2cSignalRole(p.role) || isI2cSignalNet(net.id)) hasI2cSignal = true;
      const attachment = box.inst.attachments?.[p.id] || null;
      const forceBreadboard = attachment?.kind === 'board-breadboard';
      const isActivelyRotating = isDragged && dragRot !== null && dragRot !== (entry.box.inst.rotation || 0);
      const manualWaypoints = isActivelyRotating ? null : (box.inst.wireWaypoints?.[p.id] || null);
      wireJobs.push({
        entry, box, rb, def, p: pinWithColor, bpId, net, rot, start, end,
        isFocused, uartInfo, wireColor, wireDash, forceBreadboard, attachment, manualWaypoints
      });
    }
  }

  publishModulePins(modulePins, Boolean(dragInstId));
  ($('#legI2c') as HTMLElement | null)?.classList.toggle('hidden', !hasI2cSignal);

  // Promote shared pins used >= 2 times to dedicated breadboard distribution rails (Top half = Power, Bottom half = 4+ I²C Bus Expansion!)
  const rails = allocateBreadboardRails(wireJobs);
  state.breadboardRails = rails;
  renderBreadboardActiveRails(rails);

  // If a centered breadboard carrier is active (e.g. ESP32-S3 on Breadboard), map wires to breadboard rows & power rails!
  const carrierAlloc = allocateCarrierBreadboardConnections(wireJobs);
  state.carrierFeeders = carrierAlloc.feeders;
  const cwMap: Record<string, CarrierHoleAssignment> = {};
  const lastHoles: CarrierWireHoleRef[] = [];
  for (const j of wireJobs) {
    if (j.carrierHole) {
      cwMap[`${j.box.inst.instanceId}::${j.p.id}`] = j.carrierHole;
      if (typeof j.carrierHole.holeIdx === 'number') {
        lastHoles.push({
          instId: j.box.inst.instanceId,
          compPinId: j.p.id,
          kind: j.carrierHole.kind,
          bpId: j.carrierHole.kind === 'row' ? j.carrierHole.bpId : undefined,
          railId: j.carrierHole.kind === 'rail' ? j.carrierHole.railId : undefined,
          holeIdx: j.carrierHole.holeIdx
        });
      }
    }
  }
  state.carrierWireMap = cwMap;
  setLastCarrierWireHoles(lastHoles);
  renderCarrierActiveOverlay(carrierAlloc.activeStrips, carrierAlloc.activeRailIds);

  if (state.wireMode === 'smart') {
    routeSmartWires(wireJobs, rails);
  } else {
    wireJobs.forEach((job, idx) => {
      const laneOffset = ((idx % 11) - 5) * 9;
      job.routed = buildCurvedWirePath(
        {
          ...job.box,
          _curBpId: job.bpId,
          _isBreadboard: Boolean(job.bbHole),
          _carrierApproach: job.carrierApproach ?? null
        },
        job.start,
        job.end,
        laneOffset,
        job.rot
      );
    });
    rails.forEach((rail, idx) => {
      const f = buildCurvedFeederPath(rail, idx);
      rail.feederPathD = f.d;
      rail.feederStartPt = f.start;
    });
  }

  const netCounts: Record<string, number> = {};
  for (const j of wireJobs) {
    netCounts[j.net.id] = (netCounts[j.net.id] || 0) + 1;
  }

  // 0. Centered Breadboard Carrier Power-Rail Feeders
  renderCarrierFeeders(wiresLayer, carrierAlloc.feeders || [], theme);
  // 1. K-Comp Breadboard Distribution Feeders
  renderBreadboardFeeders(wiresLayer, rails, dragInstId, theme);
  // 2. Individual Component Wires & Draggable End-Handles
  renderComponentWiresAndHandles(wiresLayer, handlesLayer, wireJobs, netCounts, dragInstId, theme);
  // 3. Hover-only Pin Flags
  renderPinFlags();
}
