// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Manhattan Orthogonal Wire Router, Global Net Highlighting, Tooltips, Draggable Segments & Rewire End-Handles
import { getActiveBoard } from '../../boards';
import { GRID_SNAP, SVG_NS } from '../../core/constants';
import {
  attachManualWaypoints,
  boardToMaster,
  buildCircuitCurvedPathD,
  dragOrthoSegment,
  extractInteriorWaypoints,
  extractOrthoSegments,
  getBoardPinApproach,
  roundedOrthoPath,
  routeCircuitWire,
  type BoundingBox,
  type Point2D,
  type RoutingEdge
} from '../../core/routing';
import { escapeHtml } from '../../core/html';
import { isLightTheme, state } from '../../core/state';
import { t } from '../../i18n/index';
import { appBus } from '../../store/bus';
import type { CircuitDocument, CircuitPartInstance } from '../../types';
import { $ } from '../dom-utils';
import type { ActionSheetSpec } from '../input/action-sheet';
import type { DragHandlers } from '../input/drags';
import { pointerKind } from '../input/gestures';
import { setTouchTarget } from '../input/touch-model';
import { usesTouchSizes } from '../layout/viewport';
import { canvasDrags } from '../workbench/canvas-drag';
import { handleHitRadius, pathHitWidth, readHitScale, segmentHitWidth } from '../workbench/hit-size';
import { bindCanvasInfo, type CanvasInfo } from '../workbench/info-tip';
import { clientToSvg } from '../workbench/shared';
import { setHoveredNet } from '../workbench/wires/net-highlight';
import { circuitWireDragHandlers } from './wire-drag';

export type SelectedCircuitWire =
  | { readonly kind: 'board'; readonly wireId: string; readonly netId: string; readonly netLabel: string; readonly partId: string; readonly pinId: string }
  | { readonly kind: 'internal'; readonly wireId: string; readonly netId: string; readonly netLabel: string; readonly partAId: string; readonly pinAId: string; readonly partBId: string; readonly pinBId: string };

export interface CircuitPinWorldRef {
  readonly part: CircuitPartInstance;
  readonly pinId: string;
  readonly pinName: string;
  readonly x: number;
  readonly y: number;
  readonly exitDir: RoutingEdge;
  /** World-space bounds of the (rotated) part card; wires never route through it. */
  readonly bounds: BoundingBox;
}

export interface CircuitWireRenderCallbacks {
  readonly getSelectedWire: () => SelectedCircuitWire | null;
  readonly getPartPos: (partId: string, idx: number) => Point2D;
  readonly onSelectWire: (wire: SelectedCircuitWire | null) => void;
  readonly selectWireByTouch: (wire: SelectedCircuitWire) => void;
  readonly onDeleteWire: (wire: SelectedCircuitWire) => void;
  readonly onCommitWaypoints: (partId: string, wireKey: string, waypoints: Point2D[] | null) => void;
  readonly onConnectBoardPin: (partId: string, pinId: string, boardPinId: string) => void;
  readonly onConnectPartPin: (partAId: string, pinAId: string, partBId: string, pinBId: string) => void;
}

const NODE_COLORS = ['#0ea5e9', '#a855f7', '#ec4899', '#14b8a6', '#f97316', '#84cc16'];
const FINE_GRID = GRID_SNAP / 2;

function netWireColor(netId: string, nodeIndex: number): string {
  if (netId === 'NET_5V') return '#ef4444';
  if (netId === 'NET_3V3') return '#f97316';
  if (netId === 'NET_GND') return '#64748b';
  if (netId === 'NET_I2C_SDA') return '#10b981';
  if (netId === 'NET_I2C_SCL') return '#eab308';
  return NODE_COLORS[nodeIndex % NODE_COLORS.length];
}

function resolveBoardPinForNet(netId: string, doc: CircuitDocument): string | null {
  const board = getActiveBoard();
  const def = doc.nets.find((n) => n.id === netId);
  if (def && def.boardPinIds.length > 0 && board.pins[def.boardPinIds[0]]) {
    return def.boardPinIds[0];
  }
  const direct = netId.replace(/^NET_/, '');
  if (board.pins[direct]) return direct;
  if (netId === 'NET_5V') return Object.keys(board.pins).find((id) => board.pins[id].caps.includes('5V')) || null;
  if (netId === 'NET_3V3') return Object.keys(board.pins).find((id) => board.pins[id].caps.includes('3V3')) || null;
  if (netId === 'NET_GND') return Object.keys(board.pins).find((id) => board.pins[id].caps.includes('GND')) || null;
  if (netId === 'NET_I2C_SDA') return board.defaultI2cPins?.sda || null;
  if (netId === 'NET_I2C_SCL') return board.defaultI2cPins?.scl || null;
  return null;
}

function midpointOfPolyline(pts: ReadonlyArray<Point2D>): Point2D {
  if (pts.length === 0) return { x: 0, y: 0 };
  const midIdx = Math.floor(pts.length / 2);
  const a = pts[Math.max(0, midIdx - 1)];
  const b = pts[Math.min(pts.length - 1, midIdx)];
  return { x: Math.round((a.x + b.x) / 2), y: Math.round((a.y + b.y) / 2) };
}

export function renderCircuitWiresLayer(
  wireLayer: SVGGElement,
  doc: CircuitDocument,
  netPins: ReadonlyMap<string, ReadonlyArray<CircuitPinWorldRef>>,
  cb: CircuitWireRenderCallbacks
): void {
  wireLayer.innerHTML = '';
  const masterSvg = $('#masterSvg') as SVGSVGElement | null;
  const isCurved = state.wireMode === 'curved';
  const light = isLightTheme();
  const selected = cb.getSelectedWire();
  const hitScale = readHitScale(usesTouchSizes(), state.vb);
  const netLabels = new Map<string, string>(doc.nets.map((n) => [n.id, n.label]));

  const renderSingleWire = (spec: {
    readonly wire: SelectedCircuitWire;
    readonly start: Point2D;
    readonly startDir: RoutingEdge;
    readonly end: Point2D;
    readonly endDir: RoutingEdge;
    readonly obstacles: ReadonlyArray<BoundingBox>;
    readonly color: string;
    readonly dashed: boolean;
    readonly ownerPartId: string;
    readonly ownerPinId: string;
    readonly wireKey: string;
    readonly savedWaypoints?: ReadonlyArray<Point2D>;
    readonly trackOffset: number;
    readonly tipTitle: string;
    readonly nodePillLabel?: string;
    readonly boardHandleEnd?: boolean;
  }): void => {
    const isSel = selected?.wireId === spec.wire.wireId;
    const basePts =
      !isCurved && spec.savedWaypoints && spec.savedWaypoints.length > 0
        ? attachManualWaypoints(spec.start, spec.end, spec.savedWaypoints)
        : routeCircuitWire(spec.start, spec.startDir, spec.end, spec.endDir, spec.obstacles, { stub: 18 + spec.trackOffset });
    const pathD = isCurved
      ? buildCircuitCurvedPathD(spec.start, spec.startDir, spec.end, spec.endDir)
      : roundedOrthoPath(basePts, 7);

    const grp = document.createElementNS(SVG_NS, 'g');
    grp.setAttribute('class', `wire-net-group circuit-wire-group ${isSel ? 'is-selected' : ''}`);
    grp.setAttribute('data-net-id', spec.wire.netId);
    grp.setAttribute('data-circuit-wire', spec.wire.wireId);

    const halo = document.createElementNS(SVG_NS, 'path');
    halo.setAttribute('class', 'wire-halo');
    halo.setAttribute('d', pathD);
    halo.setAttribute('fill', 'none');
    halo.setAttribute('stroke', isSel ? '#38bdf8' : (light ? 'rgba(255,255,255,0.82)' : 'rgba(11,17,32,0.82)'));
    halo.setAttribute('stroke-width', isSel ? '6.8' : '4.8');
    halo.setAttribute('stroke-linecap', 'round');
    halo.setAttribute('stroke-linejoin', 'round');
    halo.setAttribute('pointer-events', 'none');
    grp.appendChild(halo);

    const vis = document.createElementNS(SVG_NS, 'path');
    vis.setAttribute('class', 'wire-stroke');
    vis.setAttribute('d', pathD);
    vis.setAttribute('fill', 'none');
    vis.setAttribute('stroke', spec.color);
    vis.setAttribute('stroke-width', isSel ? '3.2' : '2.4');
    vis.setAttribute('stroke-linecap', 'round');
    vis.setAttribute('stroke-linejoin', 'round');
    vis.setAttribute('pointer-events', 'none');
    if (spec.dashed) vis.setAttribute('stroke-dasharray', '6,3.5');
    grp.appendChild(vis);

    const wireInfo: CanvasInfo = (byTouch) => {
      const hint = !byTouch ? 'circuit.tipWireActions' : isCurved ? 'touch.actionsHint' : 'touch.wireHint';
      return {
        netId: spec.wire.netId,
        html: `<strong>${escapeHtml(spec.tipTitle)}</strong> <span class="badge">${escapeHtml(spec.wire.netLabel)}</span><br><span class="tip-muted">${escapeHtml(t(hint))}</span>`
      };
    };
    const deleteByMenu = (ev: Event): void => {
      ev.preventDefault();
      ev.stopPropagation();
      deleteWire();
    };
    const deleteWire = (): void => {
      setHoveredNet(null);
      appBus.emit('tooltip:hide');
      cb.onDeleteWire(spec.wire);
    };
    const hasManualRoute = Boolean(spec.savedWaypoints && spec.savedWaypoints.length > 0);
    const resetRoute = (): void => cb.onCommitWaypoints(spec.ownerPartId, spec.wireKey, null);
    const touch = {
      key: `cwire:${spec.wire.wireId}`,
      isSelected: () => cb.getSelectedWire()?.wireId === spec.wire.wireId,
      select: () => cb.selectWireByTouch(spec.wire),
      actions: (): ActionSheetSpec => ({
        title: `${spec.tipTitle} (${spec.wire.netLabel})`,
        actions: [
          ...(hasManualRoute ? [{ icon: '↺', label: t('action.resetRoute'), run: resetRoute }] : []),
          { icon: '✕', label: t('action.deleteWire'), danger: true, run: deleteWire }
        ]
      })
    };

    const hit = document.createElementNS(SVG_NS, 'path');
    hit.setAttribute('d', pathD);
    hit.setAttribute('fill', 'none');
    hit.setAttribute('stroke', 'transparent');
    hit.setAttribute('class', 'wire-hit-path');
    hit.setAttribute('stroke-width', pathHitWidth(hitScale, '12'));
    hit.setAttribute('data-hit-w', '12');
    hit.style.cursor = 'pointer';
    bindCanvasInfo(hit, wireInfo, touch);
    hit.addEventListener('click', (ev) => {
      ev.stopPropagation();
      cb.onSelectWire(isSel ? null : spec.wire);
    });
    hit.addEventListener('dblclick', (ev) => {
      ev.stopPropagation();
      if (hasManualRoute) resetRoute();
    });
    hit.addEventListener('contextmenu', deleteByMenu);
    grp.appendChild(hit);

    if (!isCurved && masterSvg) {
      for (const seg of extractOrthoSegments(basePts)) {
        const segHit = document.createElementNS(SVG_NS, 'line');
        segHit.setAttribute('class', 'wire-seg-hit');
        segHit.setAttribute('x1', String(seg.a.x));
        segHit.setAttribute('y1', String(seg.a.y));
        segHit.setAttribute('x2', String(seg.b.x));
        segHit.setAttribute('y2', String(seg.b.y));
        segHit.setAttribute('stroke', 'transparent');
        segHit.setAttribute('stroke-width', segmentHitWidth(hitScale));
        segHit.style.cursor = seg.axis === 'h' ? 'ns-resize' : 'ew-resize';

        const dragSegment = (): DragHandlers => {
          let latestPts: Point2D[] = [];
          const showRoute = (d: string): void => { for (const path of [vis, halo, hit]) path.setAttribute('d', d); };
          return {
            move(me) {
              const cur = clientToSvg(me.clientX, me.clientY);
              let targetCoord = seg.axis === 'h' ? cur.y : cur.x;
              if (state.snapToGrid && !me.altKey) {
                targetCoord = Math.round(targetCoord / FINE_GRID) * FINE_GRID;
              }
              latestPts = dragOrthoSegment(basePts, seg.segIdx, seg.axis, targetCoord);
              showRoute(roundedOrthoPath(latestPts, 7));
            },
            drop: () => cb.onCommitWaypoints(spec.ownerPartId, spec.wireKey, extractInteriorWaypoints(latestPts)),
            release: () => cb.onSelectWire(isSel ? null : spec.wire),
            cancel: () => showRoute(pathD)
          };
        };
        bindCanvasInfo(segHit, wireInfo, { ...touch, drag: dragSegment });
        segHit.addEventListener('pointerdown', (ev) => {
          if (ev.button !== 0) return;
          ev.stopPropagation();
          appBus.emit('tooltip:hide');
          canvasDrags.begin(ev, dragSegment);
        });
        segHit.addEventListener('dblclick', (ev) => {
          ev.stopPropagation();
          if (hasManualRoute) resetRoute();
        });
        segHit.addEventListener('contextmenu', deleteByMenu);
        grp.appendChild(segHit);
      }
    }

    // Rewireable Board-Pin End-Handle (identical glowing drag-handle feel to external module wires!)
    if (spec.boardHandleEnd) {
      const hG = document.createElementNS(SVG_NS, 'g');
      hG.setAttribute('class', 'wire-drag-handle');
      hG.innerHTML = `
        <circle class="wire-handle-hit" cx="${spec.end.x}" cy="${spec.end.y}" r="${handleHitRadius(hitScale)}" fill="transparent"/>
        <circle class="drag-hover-ring" cx="${spec.end.x}" cy="${spec.end.y}" r="7.5" fill="none" stroke="${spec.color}" stroke-width="1.5" pointer-events="none"/>
        <circle class="drag-dot" cx="${spec.end.x}" cy="${spec.end.y}" r="4.5" fill="${spec.color}" stroke="${light ? '#334155' : '#ffffff'}" stroke-width="1.3"/>`;
      const pullEnd = (press: PointerEvent): DragHandlers => circuitWireDragHandlers(
        press,
        doc,
        {
          partId: spec.ownerPartId,
          pinId: spec.ownerPinId,
          startPt: spec.start,
          exitDir: spec.startDir,
          color: spec.color
        },
        {
          getPartPos: cb.getPartPos,
          onConnectBoardPin: cb.onConnectBoardPin,
          onConnectPartPin: cb.onConnectPartPin
        },
        pointerKind(press.pointerType) === 'mouse'
      );
      bindCanvasInfo(hG, wireInfo, { ...touch, pin: true, drag: pullEnd });
      hG.addEventListener('pointerdown', (ev) => {
        if (ev.button !== 0) return;
        ev.stopPropagation();
        ev.preventDefault();
        canvasDrags.begin(ev, () => pullEnd(ev));
      });
      hG.addEventListener('contextmenu', deleteByMenu);
      grp.appendChild(hG);
    }

    const mid = midpointOfPolyline(basePts);
    if (spec.nodePillLabel && !isSel) {
      const pill = document.createElementNS(SVG_NS, 'g');
      pill.setAttribute('pointer-events', 'none');
      pill.innerHTML = `
        <rect x="${mid.x - 16}" y="${mid.y - 8}" width="32" height="15" rx="7" fill="${spec.color}"/>
        <text x="${mid.x}" y="${mid.y + 3}" text-anchor="middle" font-size="8.5" font-weight="800" font-family="ui-monospace,Consolas,monospace" fill="#ffffff">${escapeHtml(spec.nodePillLabel.slice(0, 6))}</text>`;
      grp.appendChild(pill);
    }

    if (isSel) {
      const delBtn = document.createElementNS(SVG_NS, 'g');
      delBtn.setAttribute('class', 'circuit-wire-del-btn');
      delBtn.setAttribute('data-del-circuit-wire', spec.wire.wireId);
      delBtn.style.cursor = 'pointer';
      delBtn.innerHTML = `
        <circle cx="${mid.x}" cy="${mid.y}" r="10" fill="#ef4444" stroke="#ffffff" stroke-width="1.6"/>
        <text x="${mid.x}" y="${mid.y + 3.5}" text-anchor="middle" font-size="11" font-weight="800" fill="#ffffff">✕</text>`;
      delBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        deleteWire();
      });
      // It appears right under the finger that selected the wire: a second tap there opens the actions as well
      setTouchTarget(delBtn, { ...touch, info: () => wireInfo(true) });
      grp.appendChild(delBtn);
    }

    wireLayer.appendChild(grp);
  };

  let colorIdx = 0;
  let trackIdx = 0;
  const board = getActiveBoard();

  for (const [netId, pins] of netPins.entries()) {
    const col = netWireColor(netId, colorIdx++);
    const netLabel = netLabels.get(netId) || netId.replace(/^NET_/, '');
    const bpId = resolveBoardPinForNet(netId, doc);
    const boardPin = bpId ? board.pins[bpId] : null;
    const boardPt = boardPin ? boardToMaster(boardPin.x, boardPin.y) : null;

    if (bpId && boardPt) {
      const approach = getBoardPinApproach(bpId);
      const bLbl = boardPin?.label || bpId;
      for (const ref of pins) {
        const wireId = `bwire::${ref.part.id}::${ref.pinId}`;
        renderSingleWire({
          wire: { kind: 'board', wireId, netId, netLabel, partId: ref.part.id, pinId: ref.pinId },
          start: { x: ref.x, y: ref.y },
          startDir: ref.exitDir,
          end: boardPt,
          endDir: approach,
          obstacles: [ref.bounds],
          color: col,
          dashed: false,
          ownerPartId: ref.part.id,
          ownerPinId: ref.pinId,
          wireKey: ref.pinId,
          savedWaypoints: ref.part.wireWaypoints?.[ref.pinId],
          trackOffset: (trackIdx++ % 4) * 6,
          tipTitle: `${ref.part.refDes}:${ref.pinName} → ${bLbl}`,
          boardHandleEnd: true
        });
      }
    } else if (pins.length >= 2) {
      for (let i = 1; i < pins.length; i++) {
        const a = pins[i - 1];
        const b = pins[i];
        const wireKey = `node:${netId}:${i}`;
        const wireId = `nwire::${netId}::${a.part.id}:${a.pinId}::${b.part.id}:${b.pinId}`;
        renderSingleWire({
          wire: {
            kind: 'internal',
            wireId,
            netId,
            netLabel,
            partAId: a.part.id,
            pinAId: a.pinId,
            partBId: b.part.id,
            pinBId: b.pinId
          },
          start: { x: a.x, y: a.y },
          startDir: a.exitDir,
          end: { x: b.x, y: b.y },
          endDir: b.exitDir,
          obstacles: a.part.id === b.part.id ? [a.bounds] : [a.bounds, b.bounds],
          color: col,
          dashed: true,
          ownerPartId: b.part.id,
          ownerPinId: b.pinId,
          wireKey,
          savedWaypoints: b.part.wireWaypoints?.[wireKey],
          trackOffset: (trackIdx++ % 4) * 6,
          tipTitle: `${a.part.refDes}:${a.pinName} ↔ ${b.part.refDes}:${b.pinName}`,
          nodePillLabel: i === 1 ? netLabel : undefined
        });
      }
    }
  }
}
