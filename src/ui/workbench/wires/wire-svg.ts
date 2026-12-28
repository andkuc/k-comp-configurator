// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Individual Component Wire Paths & Interactive Rewire End-Handles (Inkscape-Safe, zero <filter>)
import { escapeHtml } from '../../../core/html';
import { state } from '../../../core/state';
import { getDisplayLabel, isOptionalPin } from '../../../core/hardware';
import { extractOrthoSegments } from '../../../core/routing';
import { getActiveBoard } from '../../../boards';
import { t } from '../../../i18n/index';
import { canvasSelection } from '../../../store/canvas-selection';
import { deactivateOptionalPin } from '../../../store/project';
import { usesTouchSizes } from '../../layout/viewport';
import { createSvgEl } from '../shared';
import { HANDLE_HIT_R, handleHitRadius, pathHitWidth, readHitScale, segmentHitWidth } from '../hit-size';
import type { DragHandlers } from '../../input/drags';
import { canvasDrags } from '../canvas-drag';
import { wireKeyOf } from '../canvas-drawing';
import { selectOnCanvas, toggleModule } from '../canvas-selection';
import { isClickIgnored } from '../click-guard';
import { bindCanvasInfo, type CanvasInfo } from '../info-tip';
import { moduleTouch } from '../module-actions';
import { getViewBox } from '../view-box';
import { setHoveredNet } from './net-highlight';
import { wireDragHandlers } from './wire-drag';
import { resetWireWaypoints, startSegmentDrag } from './segment-drag';
import type { WireRenderTheme, WorkbenchWireJob } from './types';

const I2C_PIN_ROLES = ['I2C_VCC', 'I2C_GND', 'I2C_SCL', 'I2C_SDA'];

export function renderComponentWiresAndHandles(
  wiresLayer: SVGGElement,
  handlesLayer: SVGGElement,
  wireJobs: WorkbenchWireJob[],
  netCounts: Record<string, number>,
  dragInstId: string | null,
  theme: WireRenderTheme
): void {
  const board = getActiveBoard();
  // #86: rewire-handle and segment hit areas follow the zoom (≥ 24 px on screen for touch); desktop keeps
  // 9 / 11 units. A fixed wire end has no gesture, so it keeps its base size and covers no pins.
  const hitScale = readHitScale(usesTouchSizes(), getViewBox());
  const handleR = handleHitRadius(hitScale);
  const fixedEndR = String(hitScale.mobile ? HANDLE_HIT_R.mobile : HANDLE_HIT_R.desktop);
  const segW = segmentHitWidth(hitScale);
  const selectedId = canvasSelection.moduleId();

  for (const job of wireJobs) {
    const {
      box, def, p, bpId, net, start, end, isFocused,
      routed, bbHole, carrierHole, uartInfo, wireColor, wireDash
    } = job;
    if (!routed) continue;

    const drawCol = wireColor || p.color;
    const wireKey = wireKeyOf(box.inst.instanceId, p.id);
    const wireOp = selectedId && !isFocused ? 0.14 : 0.94;

    const wg = createSvgEl('g', {
      class: 'wire-net-group',
      'data-net-id': net.id,
      'data-inst-id': box.inst.instanceId
    });

    const haloEl = createSvgEl('path', {
      d: routed.d,
      fill: 'none',
      stroke: theme.haloCol,
      'stroke-width': isFocused ? '5.0' : '3.4',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      opacity: String(wireOp * 0.85),
      class: 'wire-halo',
      'pointer-events': 'none'
    }) as SVGPathElement;
    wg.appendChild(haloEl);

    const wireAttrs: Record<string, string | number> = {
      d: routed.d,
      fill: 'none',
      stroke: drawCol,
      'stroke-width': isFocused ? '2.6' : '1.8',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      opacity: String(wireOp),
      class: 'wire-stroke',
      'data-wire-key': wireKey,
      'pointer-events': 'none'
    };
    if (wireDash) wireAttrs['stroke-dasharray'] = wireDash;
    const wireEl = createSvgEl('path', wireAttrs) as SVGPathElement;
    wg.appendChild(wireEl);

    // Touch: the wire and its end dot are one thing, with the actions of the wire before those of the module
    const hasManualRoute = Boolean(job.manualWaypoints && job.manualWaypoints.length > 0);
    const isRemovable = isOptionalPin(p) && p.tier === 'optional';
    const touch = {
      key: `wire:${wireKey}`,
      ...moduleTouch(box.inst, def, () => ({
        title: `${getDisplayLabel(def)} • ${p.id}`,
        actions: [
          ...(hasManualRoute ? [{ icon: '↺', label: t('action.resetRoute'), run: () => resetWireWaypoints(box.inst.instanceId, p.id) }] : []),
          ...(isRemovable ? [{ icon: '⊘', label: t('action.disconnectPin', { pin: p.id }), run: () => { deactivateOptionalPin(box.inst.instanceId, p.id); } }] : [])
        ]
      }))
    };

    if (!dragInstId) {
      const canDragSegments = state.wireMode === 'smart' && Boolean(job.pts && job.pts.length >= 2);
      const wireInfo: CanvasInfo = (touch) => {
        const bLbl = board.pins[bpId]?.label || bpId;
        const uartSuffix = uartInfo ? ` · <strong>${escapeHtml(uartInfo.badgeLabel)}</strong>` : '';
        const routeStr = bbHole
          ? t('tip.wireHandleVia', { col: escapeHtml(bbHole.colName), hole: bbHole.holeNum, dest: escapeHtml(bLbl) })
          : (carrierHole
              ? `${escapeHtml(t('carrier.holeVia', { hole: carrierHole.label, dest: bLbl }))}${uartSuffix}`
              : `${t('tip.wireHandleDirect', { dest: escapeHtml(bLbl) })}${uartSuffix}`);
        const segKey = touch ? 'touch.wireHint' : (hasManualRoute ? 'tip.wireSegDragHint' : 'tip.wireSegAutoHint');
        const hintKey = canDragSegments ? segKey : (touch ? 'touch.actionsHint' : null);
        return {
          netId: net.id,
          html: t(touch ? 'touch.wireInfo' : 'tip.wireHover', {
            comp: escapeHtml(getDisplayLabel(def)),
            pin: escapeHtml(p.id),
            route: routeStr,
            net: escapeHtml(net.label),
            netCount: t('net.wireCount', { count: netCounts[net.id] || 1 })
          }) + (hintKey ? `<br><span class="tip-muted">${escapeHtml(t(hintKey))}</span>` : '')
        };
      };
      const clickWire = (ev: Event): void => {
        ev.stopPropagation();
        if (!isClickIgnored()) toggleModule(box.inst.instanceId);
      };
      const dblClickWire = (ev: Event): void => {
        ev.stopPropagation();
        if (hasManualRoute) {
          resetWireWaypoints(box.inst.instanceId, p.id);
        }
      };

      const wHit = createSvgEl('path', {
        d: routed.d,
        fill: 'none',
        stroke: 'transparent',
        'stroke-width': pathHitWidth(hitScale, '11'),
        'data-hit-w': '11',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        class: 'wire-hit-path'
      });
      bindCanvasInfo(wHit, wireInfo, touch);
      wHit.addEventListener('click', clickWire);
      wHit.addEventListener('dblclick', dblClickWire);
      wg.appendChild(wHit);

      if (canDragSegments && job.pts) {
        const basePts = job.pts;
        for (const seg of extractOrthoSegments(basePts)) {
          const segHit = createSvgEl('line', {
            x1: seg.a.x.toFixed(1),
            y1: seg.a.y.toFixed(1),
            x2: seg.b.x.toFixed(1),
            y2: seg.b.y.toFixed(1),
            stroke: 'transparent',
            'stroke-width': segW,
            'stroke-linecap': 'butt',
            class: 'wire-seg-hit',
            'data-axis': seg.axis,
            'data-seg-idx': String(seg.segIdx)
          });
          const startDrag = (ev: PointerEvent): DragHandlers => startSegmentDrag(ev, {
            instanceId: box.inst.instanceId,
            compPinId: p.id,
            segIdx: seg.segIdx,
            axis: seg.axis,
            basePts,
            wireEl,
            haloEl
          });
          segHit.addEventListener('pointerdown', (e: Event) => {
            const ev = e as PointerEvent;
            if (ev.button === 0 && canvasDrags.begin(ev, () => startDrag(ev))) ev.stopPropagation();
          });
          bindCanvasInfo(segHit, wireInfo, { ...touch, drag: startDrag });
          segHit.addEventListener('click', clickWire);
          segHit.addEventListener('dblclick', dblClickWire);
          wg.appendChild(segHit);
        }
      }
    }

    wg.appendChild(createSvgEl('circle', {
      cx: start.x.toFixed(1),
      cy: start.y.toFixed(1),
      r: isFocused ? '3.8' : '2.8',
      fill: drawCol,
      stroke: theme.dotOutline,
      'stroke-width': '1.2',
      opacity: String(wireOp),
      'pointer-events': 'none'
    }));

    wiresLayer.appendChild(wg);

    const isDraggable = Boolean(p.selectable || (def.i2cHeaderSelectable && I2C_PIN_ROLES.includes(p.role || '')));
    const hG = createSvgEl('g', {
      class: isDraggable ? 'wire-drag-handle wire-net-group' : 'wire-net-group',
      'data-net-id': net.id,
      'data-inst-id': box.inst.instanceId,
      opacity: String(wireOp)
    });

    hG.appendChild(createSvgEl('circle', {
      cx: end.x.toFixed(1),
      cy: end.y.toFixed(1),
      r: isDraggable ? handleR : fixedEndR,
      fill: 'transparent',
      class: isDraggable ? 'wire-handle-hit' : 'hit-area'
    }));

    if (isDraggable) {
      hG.appendChild(createSvgEl('circle', {
        cx: end.x.toFixed(1),
        cy: end.y.toFixed(1),
        r: '7.5',
        fill: 'none',
        stroke: drawCol,
        'stroke-width': '1.4',
        class: 'drag-hover-ring',
        'pointer-events': 'none'
      }));
    }

    hG.appendChild(createSvgEl('circle', {
      cx: end.x.toFixed(1),
      cy: end.y.toFixed(1),
      r: bbHole ? (isFocused ? '4.1' : '3.1') : (isFocused ? '4.8' : '3.4'),
      fill: drawCol,
      stroke: theme.light ? theme.dotOutline : '#ffffff',
      'stroke-width': isFocused ? '1.5' : '1',
      class: 'drag-dot'
    }));

    if (isDraggable && !dragInstId) {
      const startDrag = (ev: PointerEvent): DragHandlers => wireDragHandlers(ev, {
        instanceId: box.inst.instanceId,
        compPinId: p.id,
        startPt: start,
        exitX: routed.exitX,
        vertical: routed.vertical
      });
      hG.addEventListener('pointerdown', (e: Event) => {
        const ev = e as PointerEvent;
        setHoveredNet(null);
        ev.stopPropagation();
        ev.preventDefault();
        canvasDrags.begin(ev, () => startDrag(ev));
      });
      hG.addEventListener('click', (ev: Event) => {
        ev.stopPropagation();
        if (isClickIgnored() || canvasSelection.moduleId() === box.inst.instanceId) return;
        selectOnCanvas({ kind: 'module', instanceId: box.inst.instanceId });
      });
      if (isRemovable) {
        hG.addEventListener('dblclick', (ev: Event) => {
          ev.stopPropagation();
          deactivateOptionalPin(box.inst.instanceId, p.id);
        });
      }
      bindCanvasInfo(hG, (byTouch) => {
        const bLbl = board.pins[bpId]?.label || bpId;
        const viaStr = bbHole
          ? t('tip.wireHandleVia', { col: escapeHtml(bbHole.colName), hole: bbHole.holeNum, dest: escapeHtml(bLbl) })
          : t('tip.wireHandleDirect', { dest: escapeHtml(bLbl) });
        const optHint = isRemovable && !byTouch ? `<br><span class="tip-muted">${escapeHtml(t('tip.optPinDblClickOff'))}</span>` : '';
        const dragHint = t(byTouch ? 'touch.handleHint' : 'tip.wireHandleDragHint');
        return {
          netId: net.id,
          html: `<strong>${escapeHtml(getDisplayLabel(def))} • ${escapeHtml(p.id)}</strong><br>${viaStr}<br><span class="tip-accent">${escapeHtml(dragHint)}</span>${optHint}`
        };
      }, { ...touch, pin: true, drag: startDrag });
    }

    handlesLayer.appendChild(hG);
  }
}
