// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Breadboard & Centered-Carrier Power-Rail Feeder Wire SVG Rendering (Inkscape-Safe, zero <filter>)
import { state, escapeHtml } from '../../../core/state';
import type { BreadboardRail } from '../../../core/breadboard';
import type { CarrierFeederSpec } from '../../../core/carrier-breadboard';
import { getActiveBoard } from '../../../boards';
import { t } from '../../../i18n/index';
import { appBus } from '../../../store/bus';
import { createSvgEl } from '../shared';
import { setHoveredNet } from './net-highlight';
import { WIRE_DASH_PATTERNS, isI2cSignalNet, type WireRenderTheme } from './types';

/**
 * Renders centered breadboard carrier power-rail feeder wires
 * (e.g. ESP32 pin -> Left 3.3V/GND or Right 5V/GND rail).
 */
export function renderCarrierFeeders(
  wiresLayer: SVGGElement,
  feeders: CarrierFeederSpec[],
  theme: WireRenderTheme
): void {
  const endDotStroke = theme.light ? theme.dotOutline : '#ffffff';
  for (const cf of feeders) {
    const cfg = createSvgEl('g', {
      class: 'wire-net-group carrier-feeder-group',
      'data-net-id': cf.netId
    });

    cfg.appendChild(createSvgEl('path', {
      d: cf.pathD,
      fill: 'none',
      stroke: theme.haloCol,
      'stroke-width': '5.2',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      opacity: '0.85',
      class: 'wire-halo',
      'pointer-events': 'none'
    }));

    cfg.appendChild(createSvgEl('path', {
      d: cf.pathD,
      fill: 'none',
      stroke: cf.color,
      'stroke-width': '2.8',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      class: 'wire-stroke',
      'pointer-events': 'none'
    }));

    for (const pt of [cf.startMaster, cf.endMaster]) {
      cfg.appendChild(createSvgEl('circle', {
        cx: pt.x.toFixed(1),
        cy: pt.y.toFixed(1),
        r: '3.6',
        fill: cf.color,
        stroke: endDotStroke,
        'stroke-width': '1.1',
        'pointer-events': 'none'
      }));
    }

    const cHit = createSvgEl('path', {
      d: cf.pathD,
      fill: 'none',
      stroke: 'transparent',
      'stroke-width': '10',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      class: 'wire-hit-path'
    });
    cHit.addEventListener('mouseenter', (ev: Event) => {
      if (state.dragWire || state.dragComp || state.rotateComp) return;
      setHoveredNet(cf.netId);
      appBus.emit('tooltip:showCustom', {
        html: `<strong>${escapeHtml(t('carrier.feederTip', { pin: cf.feederPinId, rail: cf.label }))}</strong>`,
        ev
      });
    });
    cHit.addEventListener('mousemove', (ev: Event) => {
      if (!state.dragWire && !state.dragComp && !state.rotateComp) {
        appBus.emit('tooltip:move', { ev });
      }
    });
    cHit.addEventListener('mouseleave', () => {
      setHoveredNet(null);
      appBus.emit('tooltip:hide');
    });
    cfg.appendChild(cHit);
    wiresLayer.appendChild(cfg);
  }
}

/**
 * Renders board breadboard feeder wires (shared board pin -> breadboard column hole 1).
 */
export function renderBreadboardFeeders(
  wiresLayer: SVGGElement,
  rails: BreadboardRail[],
  dragInstId: string | null,
  theme: WireRenderTheme
): void {
  const board = getActiveBoard();

  for (const rail of rails) {
    if (!rail.feederPathD || !rail.feederStartPt) continue;
    const feederKey = `feeder::${rail.bpId}`;
    const anyBranchFocused = !state.focusedId
      || rail.branches.some((b) => b.box?.inst.instanceId === state.focusedId)
      || Boolean(dragInstId);
    const fOp = anyBranchFocused ? 0.96 : 0.2;

    const fg = createSvgEl('g', {
      class: 'wire-net-group',
      'data-net-id': rail.netId
    });

    fg.appendChild(createSvgEl('path', {
      d: rail.feederPathD,
      fill: 'none',
      stroke: theme.haloCol,
      'stroke-width': '5.6',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      opacity: String(fOp * 0.88),
      class: 'wire-halo',
      'pointer-events': 'none'
    }));

    const feederStrokeAttrs: Record<string, string> = {
      d: rail.feederPathD,
      fill: 'none',
      stroke: rail.color,
      'stroke-width': '3.0',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      opacity: String(fOp),
      class: 'wire-stroke',
      'data-wire-key': feederKey,
      'pointer-events': 'none'
    };
    if (isI2cSignalNet(rail.netId)) {
      feederStrokeAttrs['stroke-dasharray'] = WIRE_DASH_PATTERNS.i2c;
    }
    fg.appendChild(createSvgEl('path', feederStrokeAttrs));

    if (!dragInstId) {
      const fHit = createSvgEl('path', {
        d: rail.feederPathD,
        fill: 'none',
        stroke: 'transparent',
        'stroke-width': '12',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        class: 'wire-hit-path'
      });
      fHit.addEventListener('mouseenter', (ev: Event) => {
        if (state.dragWire || state.dragComp || state.rotateComp) return;
        setHoveredNet(rail.netId);
        const srcLbl = board.pins[rail.bpId]?.label || rail.bpId;
        appBus.emit('tooltip:showCustom', {
          html: t('tip.wireFeederHover', {
            label: escapeHtml(rail.label),
            src: escapeHtml(srcLbl),
            col: escapeHtml(rail.feederHole.colName),
            net: escapeHtml(rail.netLabel),
            count: rail.branches.length
          }),
          ev
        });
      });
      fHit.addEventListener('mousemove', (ev: Event) => {
        if (!state.dragWire && !state.dragComp && !state.rotateComp) {
          appBus.emit('tooltip:move', { ev });
        }
      });
      fHit.addEventListener('mouseleave', () => {
        setHoveredNet(null);
        appBus.emit('tooltip:hide');
      });
      fg.appendChild(fHit);
    }

    const endDotStroke = theme.light ? theme.dotOutline : '#ffffff';
    fg.appendChild(createSvgEl('circle', {
      cx: rail.feederStartPt.x.toFixed(1),
      cy: rail.feederStartPt.y.toFixed(1),
      r: '4.4',
      fill: rail.color,
      stroke: endDotStroke,
      'stroke-width': '1.5',
      opacity: String(fOp),
      'pointer-events': 'none'
    }));

    const fePt = rail.feederHole.masterPt;
    fg.appendChild(createSvgEl('circle', {
      cx: fePt.x.toFixed(1),
      cy: fePt.y.toFixed(1),
      r: '3.9',
      fill: rail.color,
      stroke: endDotStroke,
      'stroke-width': '1.4',
      opacity: String(fOp),
      'pointer-events': 'none'
    }));

    wiresLayer.appendChild(fg);
  }
}
