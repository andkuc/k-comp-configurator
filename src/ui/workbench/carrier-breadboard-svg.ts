// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Centered Breadboard Carrier SVG Layer & Active Strip/Rail Overlay (Inkscape-Safe, zero <filter>)
import { state, escapeHtml, isLightTheme } from '../../core/state';
import { getActiveBoard, isBoardCarrierActive } from '../../boards';
import { getCarrierRowNum, type CarrierActiveStrip } from '../../core/carrier-breadboard';
import { t } from '../../i18n/index';
import { appBus } from '../../store/bus';
import { createSvgEl } from './shared';

/**
 * Renders the full Inkscape-safe breadboard carrier underneath the centered MCU board.
 * Left power rails: +3.3V (orange) & GND (blue).
 * Right power rails: +5V VBUS (red) & GND (blue).
 * Every MCU pin row has 4 exposed horizontal tie-point holes extending outward on its side.
 */
export function buildCarrierBreadboardLayer(container: SVGGElement): void {
  container.innerHTML = '';
  const board = getActiveBoard();
  if (!isBoardCarrierActive(board, state.carrierEnabled) || !board.carrier) return;

  const carrier = board.carrier;
  const light = isLightTheme();
  const b = carrier.localBounds;

  const bodyFill = light ? '#f8fafc' : '#e2e8f0';
  const bodyStroke = light ? '#94a3b8' : '#64748b';
  const innerFill = light ? '#ffffff' : '#f1f5f9';
  const grooveFill = light ? '#cbd5e1' : '#94a3b8';
  const holeFill = '#1e293b';
  const holeStroke = '#475569';
  const railBg = light ? '#f1f5f9' : '#e2e8f0';
  const stripStroke = 'rgba(100, 116, 139, 0.24)';

  const bbTop = 44;
  const bbBot = b.maxY - 6;
  const bbH = bbBot - bbTop;
  const bbW = b.maxX - b.minX;

  container.appendChild(createSvgEl('rect', {
    x: b.minX,
    y: bbTop,
    width: bbW,
    height: bbH,
    rx: 8,
    fill: bodyFill,
    stroke: bodyStroke,
    'stroke-width': 1.8
  }));

  container.appendChild(createSvgEl('rect', {
    x: -74,
    y: bbTop + 12,
    width: 412,
    height: bbH - 24,
    rx: 4,
    fill: innerFill,
    stroke: '#cbd5e1',
    'stroke-width': 0.9
  }));
  container.appendChild(createSvgEl('rect', {
    x: b.minX + 6,
    y: bbTop + 12,
    width: 44,
    height: bbH - 24,
    rx: 4,
    fill: railBg,
    stroke: '#cbd5e1',
    'stroke-width': 0.9
  }));
  container.appendChild(createSvgEl('rect', {
    x: 342,
    y: bbTop + 12,
    width: 44,
    height: bbH - 24,
    rx: 4,
    fill: railBg,
    stroke: '#cbd5e1',
    'stroke-width': 0.9
  }));

  container.appendChild(createSvgEl('rect', {
    x: 124,
    y: bbTop + 14,
    width: 16,
    height: bbH - 28,
    rx: 3,
    fill: grooveFill,
    opacity: 0.45
  }));

  const leftColNames = ['d', 'c', 'b', 'a'];
  carrier.leftHoleXs.forEach((hx, idx) => {
    container.appendChild(createSvgEl('text', {
      x: hx,
      y: bbTop + 23,
      'text-anchor': 'middle',
      'font-family': 'Consolas, monospace',
      'font-size': 7.5,
      'font-weight': 700,
      fill: '#64748b'
    }, leftColNames[idx] || ''));
  });
  const rightColNames = ['g', 'h', 'i', 'j'];
  carrier.rightHoleXs.forEach((hx, idx) => {
    container.appendChild(createSvgEl('text', {
      x: hx,
      y: bbTop + 23,
      'text-anchor': 'middle',
      'font-family': 'Consolas, monospace',
      'font-size': 7.5,
      'font-weight': 700,
      fill: '#64748b'
    }, rightColNames[idx] || ''));
  });

  // Power Rails (Left: +3.3V & GND | Right: +5V & GND)
  for (const rail of carrier.powerRails) {
    const yMin = rail.ys[0];
    const yMax = rail.ys[rail.ys.length - 1];
    const stripeDx = rail.id.includes('GND') ? (rail.side === 'left' ? -7.5 : 7.5) : (rail.side === 'left' ? 7.5 : -7.5);

    container.appendChild(createSvgEl('line', {
      x1: rail.x + stripeDx,
      y1: yMin - 5,
      x2: rail.x + stripeDx,
      y2: yMax + 5,
      stroke: rail.stripeColor,
      'stroke-width': 2.0,
      'stroke-linecap': 'round',
      opacity: 0.85
    }));

    container.appendChild(createSvgEl('line', {
      x1: rail.x,
      y1: yMin,
      x2: rail.x,
      y2: yMax,
      stroke: rail.color,
      'stroke-width': 2.2,
      opacity: 0.2
    }));

    container.appendChild(createSvgEl('text', {
      x: rail.x,
      y: bbTop + 22,
      'text-anchor': 'middle',
      'font-family': 'Consolas, monospace',
      'font-size': 6.6,
      'font-weight': 800,
      fill: rail.stripeColor
    }, rail.label));
    container.appendChild(createSvgEl('text', {
      x: rail.x,
      y: bbBot - 16,
      'text-anchor': 'middle',
      'font-family': 'Consolas, monospace',
      'font-size': 6.6,
      'font-weight': 800,
      fill: rail.stripeColor
    }, rail.label));

    for (const hy of rail.ys) {
      container.appendChild(createSvgEl('rect', {
        x: (rail.x - 2.3).toFixed(1),
        y: (hy - 2.3).toFixed(1),
        width: 4.6,
        height: 4.6,
        rx: 0.8,
        fill: holeFill,
        stroke: holeStroke,
        'stroke-width': 0.5
      }));
    }

    const hit = createSvgEl('rect', {
      class: 'kcomp-pin-hit carrier-rail-hit',
      'data-carrier-rail': rail.id,
      x: (rail.x - 6).toFixed(1),
      y: (yMin - 6).toFixed(1),
      width: 12,
      height: (yMax - yMin + 12).toFixed(1),
      rx: 4,
      fill: 'transparent'
    });
    hit.addEventListener('mouseenter', (e: Event) => {
      if (state.dragWire || state.dragComp || state.rotateComp) return;
      appBus.emit('tooltip:showCustom', {
        html: `<strong>${escapeHtml(t('carrier.railTipTitle', { label: rail.label }))}</strong><br>${escapeHtml(t('carrier.railTipSub', { side: rail.side === 'left' ? t('carrier.sideLeft') : t('carrier.sideRight') }))}`,
        ev: e
      });
    });
    hit.addEventListener('mousemove', (e: Event) => {
      if (!state.dragWire && !state.dragComp && !state.rotateComp) appBus.emit('tooltip:move', { ev: e });
    });
    hit.addEventListener('mouseleave', () => appBus.emit('tooltip:hide'));
    container.appendChild(hit);
  }

  // Horizontal 4-Hole Signal Rows aligned 1:1 with every left & right MCU pin
  for (const [bpId, meta] of Object.entries(board.pins)) {
    const isLeft = meta.approach === 'left';
    const isRight = meta.approach === 'right';
    if (!isLeft && !isRight) continue;

    const holeXs = isLeft ? carrier.leftHoleXs : carrier.rightHoleXs;
    const rowIdx = getCarrierRowNum(meta.y);
    const xStart = isLeft ? holeXs[holeXs.length - 1] : meta.x;
    const xEnd = isLeft ? meta.x : holeXs[holeXs.length - 1];

    container.appendChild(createSvgEl('line', {
      x1: xStart,
      y1: meta.y,
      x2: xEnd,
      y2: meta.y,
      stroke: stripStroke,
      'stroke-width': 3.2,
      'stroke-linecap': 'round'
    }));

    container.appendChild(createSvgEl('text', {
      x: isLeft ? (holeXs[holeXs.length - 1] - 8.5) : (holeXs[holeXs.length - 1] + 8.5),
      y: (meta.y + 2.5).toFixed(1),
      'text-anchor': 'middle',
      'font-family': 'Consolas, monospace',
      'font-size': 6.0,
      'font-weight': 700,
      fill: '#94a3b8'
    }, String(rowIdx)));

    for (const hx of holeXs) {
      container.appendChild(createSvgEl('rect', {
        x: (hx - 2.4).toFixed(1),
        y: (meta.y - 2.4).toFixed(1),
        width: 4.8,
        height: 4.8,
        rx: 0.8,
        fill: holeFill,
        stroke: holeStroke,
        'stroke-width': 0.55
      }));
    }

    const rowMinX = Math.min(...holeXs) - 4;
    const rowMaxX = Math.max(...holeXs) + 4;
    const rowHit = createSvgEl('rect', {
      class: 'kcomp-pin-hit carrier-row-hit',
      'data-pin': bpId,
      x: rowMinX.toFixed(1),
      y: (meta.y - 6.5).toFixed(1),
      width: (rowMaxX - rowMinX).toFixed(1),
      height: 13,
      rx: 3,
      fill: 'transparent'
    });
    rowHit.addEventListener('mouseenter', (e: Event) => {
      if (!state.dragWire && !state.dragComp && !state.rotateComp) appBus.emit('tooltip:showPin', { pinId: bpId, ev: e });
    });
    rowHit.addEventListener('mousemove', (e: Event) => {
      if (!state.dragWire && !state.dragComp && !state.rotateComp) appBus.emit('tooltip:move', { ev: e });
    });
    rowHit.addEventListener('mouseleave', () => appBus.emit('tooltip:hide'));
    container.appendChild(rowHit);
  }

  container.appendChild(createSvgEl('text', {
    x: 132,
    y: bbBot - 15,
    'text-anchor': 'middle',
    'font-family': 'Consolas, monospace',
    'font-size': 7.0,
    'font-weight': 700,
    fill: '#64748b'
  }, 'BREADBOARD · LEFT 3.3V / GND · RIGHT 5V / GND'));
}

/**
 * Highlights active horizontal breadboard copper strips & active vertical power rails inside #kcomp-carrier-active.
 */
export function renderCarrierActiveOverlay(
  activeStrips: CarrierActiveStrip[],
  activeRailIds: Set<string>
): void {
  const layer = document.querySelector<SVGGElement>('#kcomp-carrier-active');
  if (!layer) return;
  layer.innerHTML = '';

  const board = getActiveBoard();
  if (!isBoardCarrierActive(board, state.carrierEnabled) || !board.carrier) return;

  for (const rail of board.carrier.powerRails) {
    if (!activeRailIds.has(rail.id)) continue;
    const g = createSvgEl('g', { class: 'wire-net-group', 'data-net-id': rail.netId });
    g.appendChild(createSvgEl('line', {
      x1: rail.x,
      y1: rail.ys[0],
      x2: rail.x,
      y2: rail.ys[rail.ys.length - 1],
      stroke: rail.color,
      'stroke-width': 3.6,
      'stroke-linecap': 'round',
      opacity: 0.42,
      'pointer-events': 'none'
    }));
    layer.appendChild(g);
  }

  for (const st of activeStrips) {
    if (!Number.isFinite(st.x1) || !Number.isFinite(st.x2) || !Number.isFinite(st.y)) continue;
    const g = createSvgEl('g', { class: 'wire-net-group', 'data-net-id': st.netId });
    g.appendChild(createSvgEl('line', {
      x1: st.x1.toFixed(1),
      y1: st.y.toFixed(1),
      x2: st.x2.toFixed(1),
      y2: st.y.toFixed(1),
      stroke: st.color,
      'stroke-width': 3.4,
      'stroke-linecap': 'round',
      opacity: 0.55,
      'pointer-events': 'none'
    }));
    layer.appendChild(g);
  }
}
