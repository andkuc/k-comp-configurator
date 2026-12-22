// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Individual Component Wire Paths & Interactive Rewire End-Handles (Inkscape-Safe, zero <filter>)
import { state, escapeHtml } from '../../../core/state';
import { getDisplayLabel, deactivateOptionalPin, isOptionalPin } from '../../../core/hardware';
import { extractOrthoSegments } from '../../../core/routing';
import { getActiveBoard } from '../../../boards';
import { t } from '../../../i18n/index';
import { appBus } from '../../../store/bus';
import { isCompactViewport } from '../../layout/viewport';
import { createSvgEl } from '../shared';
import { HANDLE_HIT_R, handleHitRadius, readHitScale, segmentHitWidth } from '../hit-size';
import { setHoveredNet } from './net-highlight';
import { startWireDrag } from './wire-drag';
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
  // #86: rewire-handle and segment hit areas follow the zoom (≥ 24 px on screen in the mobile class); desktop keeps
  // 9 / 11 units. A fixed wire end has no gesture, so it keeps its base size and covers no pins.
  const hitScale = readHitScale(isCompactViewport(), state.vb);
  const handleR = handleHitRadius(hitScale);
  const fixedEndR = String(hitScale.mobile ? HANDLE_HIT_R.mobile : HANDLE_HIT_R.desktop);
  const segW = segmentHitWidth(hitScale);

  for (const job of wireJobs) {
    const {
      box, def, p, bpId, net, start, end, isFocused,
      routed, bbHole, carrierHole, uartInfo, wireColor, wireDash
    } = job;
    if (!routed) continue;

    const drawCol = wireColor || p.color;
    const wireKey = `${box.inst.instanceId}::${p.id}`;
    const wireOp = state.focusedId && !isFocused ? 0.14 : 0.94;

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

    if (!dragInstId) {
      const hasManualRoute = Boolean(job.manualWaypoints && job.manualWaypoints.length > 0);
      const canDragSegments = state.wireMode === 'smart' && Boolean(job.pts && job.pts.length >= 2);
      const showWireTip = (ev: Event): void => {
        if (state.dragWire || state.dragWireSeg || state.dragComp || state.rotateComp) return;
        setHoveredNet(net.id);
        const bLbl = board.pins[bpId]?.label || bpId;
        const uartSuffix = uartInfo ? ` · <strong>${escapeHtml(uartInfo.badgeLabel)}</strong>` : '';
        const routeStr = bbHole
          ? t('tip.wireHandleVia', { col: escapeHtml(bbHole.colName), hole: bbHole.holeNum, dest: escapeHtml(bLbl) })
          : (carrierHole
              ? `${escapeHtml(t('carrier.holeVia', { hole: carrierHole.label, dest: bLbl }))}${uartSuffix}`
              : `${t('tip.wireHandleDirect', { dest: escapeHtml(bLbl) })}${uartSuffix}`);
        const cnt = netCounts[net.id] || 1;
        const segHint = canDragSegments
          ? `<br><span class="tip-muted">${escapeHtml(t(hasManualRoute ? 'tip.wireSegDragHint' : 'tip.wireSegAutoHint'))}</span>`
          : '';
        appBus.emit('tooltip:showCustom', {
          html: t('tip.wireHover', {
            comp: escapeHtml(getDisplayLabel(def)),
            pin: escapeHtml(p.id),
            route: routeStr,
            net: escapeHtml(net.label),
            netCount: t('net.wireCount', { count: cnt })
          }) + segHint,
          ev
        });
      };
      const moveWireTip = (ev: Event): void => {
        if (!state.dragWire && !state.dragWireSeg && !state.dragComp && !state.rotateComp) {
          appBus.emit('tooltip:move', { ev });
        }
      };
      const leaveWireTip = (): void => {
        if (state.dragWireSeg) return;
        setHoveredNet(null);
        appBus.emit('tooltip:hide');
      };
      const clickWire = (ev: Event): void => {
        ev.stopPropagation();
        if (state.suppressClick) return;
        state.focusedId = state.focusedId === box.inst.instanceId ? null : box.inst.instanceId;
        appBus.emit('workspace:recompute');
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
        'stroke-width': '11',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        class: 'wire-hit-path'
      });
      wHit.addEventListener('mouseenter', showWireTip);
      wHit.addEventListener('mousemove', moveWireTip);
      wHit.addEventListener('mouseleave', leaveWireTip);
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
          segHit.addEventListener('pointerdown', (ev: Event) => {
            startSegmentDrag(ev as PointerEvent, {
              instanceId: box.inst.instanceId,
              compPinId: p.id,
              segIdx: seg.segIdx,
              axis: seg.axis,
              basePts,
              wireEl,
              haloEl
            });
          });
          segHit.addEventListener('mouseenter', showWireTip);
          segHit.addEventListener('mousemove', moveWireTip);
          segHit.addEventListener('mouseleave', leaveWireTip);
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
      ...(isDraggable ? { class: 'wire-handle-hit' } : {})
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
      hG.addEventListener('pointerdown', (ev: Event) => {
        setHoveredNet(null);
        startWireDrag(ev as PointerEvent, {
          instanceId: box.inst.instanceId,
          compPinId: p.id,
          startPt: start,
          exitX: routed.exitX,
          vertical: routed.vertical
        });
      });
      if (isOptionalPin(p) && p.tier === 'optional') {
        hG.addEventListener('dblclick', (ev: Event) => {
          ev.stopPropagation();
          deactivateOptionalPin(box.inst.instanceId, p.id);
        });
      }
      hG.addEventListener('mouseenter', (ev: Event) => {
        if (state.dragWire || state.dragComp || state.rotateComp) return;
        setHoveredNet(net.id);
        const bLbl = board.pins[bpId]?.label || bpId;
        const viaStr = bbHole
          ? t('tip.wireHandleVia', { col: escapeHtml(bbHole.colName), hole: bbHole.holeNum, dest: escapeHtml(bLbl) })
          : t('tip.wireHandleDirect', { dest: escapeHtml(bLbl) });
        const optHint = isOptionalPin(p) && p.tier === 'optional'
          ? `<br><span class="tip-muted">${escapeHtml(t('tip.optPinDblClickOff'))}</span>`
          : '';
        appBus.emit('tooltip:showCustom', {
          html: `<strong>${escapeHtml(getDisplayLabel(def))} • ${escapeHtml(p.id)}</strong><br>${viaStr}<br><span class="tip-accent">${escapeHtml(t('tip.wireHandleDragHint'))}</span>${optHint}`,
          ev
        });
      });
      hG.addEventListener('mousemove', (ev: Event) => {
        if (!state.dragWire && !state.dragComp && !state.rotateComp) {
          appBus.emit('tooltip:move', { ev });
        }
      });
      hG.addEventListener('mouseleave', () => {
        setHoveredNet(null);
        appBus.emit('tooltip:hide');
      });
    }

    handlesLayer.appendChild(hG);
  }
}
