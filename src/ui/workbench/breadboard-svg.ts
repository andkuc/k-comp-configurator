// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Red Prototyping Area (Breadboard) SVG Layer & Active Rail Rendering (Inkscape-Safe, zero <filter>)
import { state, escapeHtml } from '../../core/state';
import { getDisplayLabel } from '../../core/hardware';
import type { BreadboardRail } from '../../core/breadboard';
import { t } from '../../i18n/index';
import { getActiveBoard } from '../../boards';
import { appBus } from '../../store/bus';
import { createSvgEl } from './shared';

export function buildBreadboardBaseLayer(container: SVGGElement): void {
  container.innerHTML = '';
  const bb = getActiveBoard().breadboard;
  if (!bb) return;
  const { cols: BB_COLS, colX: BB_COL_X, topY: BB_TOP_Y, botY: BB_BOT_Y } = bb;

  const areaHit = createSvgEl('rect', {
    x: '285',
    y: '16',
    width: '159',
    height: '104',
    rx: '4',
    fill: 'transparent',
    style: 'cursor:help'
  });
  areaHit.addEventListener('mouseenter', (ev: Event) => {
    if (state.dragWire || state.dragComp || state.rotateComp) return;
    appBus.emit('tooltip:showCustom', { html: t('tip.bbArea'), ev });
  });
  areaHit.addEventListener('mousemove', (ev: Event) => {
    if (!state.dragWire && !state.dragComp && !state.rotateComp) {
      appBus.emit('tooltip:move', { ev });
    }
  });
  areaHit.addEventListener('mouseleave', () => appBus.emit('tooltip:hide'));
  container.appendChild(areaHit);

  // Subtle dashed center trench divider (top 4-hole strips are electrically separate from bottom 4-hole strips)
  container.appendChild(createSvgEl('line', {
    x1: '288',
    y1: '68',
    x2: '441',
    y2: '68',
    stroke: '#ffffff',
    'stroke-opacity': '0.28',
    'stroke-width': '0.9',
    'stroke-dasharray': '3,2',
    'pointer-events': 'none'
  }));

  const halves: ReadonlyArray<{ half: 'T' | 'B'; ys: number[] }> = [
    { half: 'T', ys: BB_TOP_Y },
    { half: 'B', ys: BB_BOT_Y }
  ];

  for (const { half, ys } of halves) {
    const yMin = ys[0];
    const yMax = ys[ys.length - 1];
    for (let col = 0; col < BB_COLS; col++) {
      const cx = BB_COL_X[col];
      const colName = `${half}${col + 1}`;

      // Subtle vertical bus bar showing the 4 vertically connected holes
      container.appendChild(createSvgEl('rect', {
        x: (cx - 2.6).toFixed(1),
        y: (yMin - 2.6).toFixed(1),
        width: '5.2',
        height: (yMax - yMin + 5.2).toFixed(1),
        rx: '2.4',
        fill: '#ffffff',
        'fill-opacity': '0.13',
        stroke: '#ffffff',
        'stroke-opacity': '0.24',
        'stroke-width': '0.55',
        class: 'bb-col-strip',
        'data-bb-col': colName,
        'pointer-events': 'none'
      }));

      // Subtle copper hole rings
      for (const cy of ys) {
        container.appendChild(createSvgEl('circle', {
          cx: cx.toFixed(1),
          cy: cy.toFixed(1),
          r: '1.8',
          fill: '#111827',
          stroke: '#fca5a5',
          'stroke-opacity': '0.45',
          'stroke-width': '0.55',
          'pointer-events': 'none'
        }));
      }

      // Interactive hover target per vertical 4-hole strip (teaches internal connectivity & highlights active net!)
      const hit = createSvgEl('rect', {
        x: (cx - 4.3).toFixed(1),
        y: (yMin - 4).toFixed(1),
        width: '8.6',
        height: (yMax - yMin + 8).toFixed(1),
        fill: 'transparent',
        class: 'bb-col-hit',
        'data-bb-col': colName
      });
      hit.addEventListener('mouseenter', (ev: Event) => {
        if (state.dragWire || state.dragComp || state.rotateComp) return;
        const activeRail = ((state.breadboardRails || []) as BreadboardRail[]).find((r) => r.colNames.includes(colName));
        if (activeRail) {
          appBus.emit('hover:net', { netId: activeRail.netId });
          const srcLbl = getActiveBoard().pins[activeRail.bpId]?.label || activeRail.bpId;
          const users = activeRail.branches.map((b) => `${escapeHtml(getDisplayLabel(b.def))} (${escapeHtml(b.p.id)})`).join(', ');
          appBus.emit('tooltip:showCustom', {
            html: t('tip.bbRail', {
              label: escapeHtml(activeRail.label),
              cols: activeRail.colNames.join(' + '),
              src: escapeHtml(srcLbl),
              feeder: activeRail.feederHole.colName,
              count: activeRail.branches.length,
              bridged: activeRail.bridges.length ? t('tip.bbBridged') : ''
            }) + `<br><span class="tip-muted">${users}</span>`,
            ev
          });
        } else {
          appBus.emit('tooltip:showCustom', {
            html: t('tip.bbCol', { col: colName, half: half === 'T' ? t('tip.bbHalfTop') : t('tip.bbHalfBot') }),
            ev
          });
        }
      });
      hit.addEventListener('mousemove', (ev: Event) => {
        if (!state.dragWire && !state.dragComp && !state.rotateComp) {
          appBus.emit('tooltip:move', { ev });
        }
      });
      hit.addEventListener('mouseleave', () => {
        appBus.emit('hover:net', { netId: null });
        appBus.emit('tooltip:hide');
      });
      container.appendChild(hit);
    }
  }
}

export function renderBreadboardActiveRails(rails: BreadboardRail[] | null | undefined): void {
  if (!state.boardSvgEl) return;
  const layer = state.boardSvgEl.querySelector<SVGGElement>('#kcomp-breadboard-rails');
  if (!layer) return;
  layer.innerHTML = '';
  const bb = getActiveBoard().breadboard;
  if (!bb) return;
  const { colX: BB_COL_X, topY: BB_TOP_Y, botY: BB_BOT_Y } = bb;

  const railList = rails || [];
  const i2cExpRails = railList.filter((r) => r.isI2cExpansion);

  for (const rail of railList) {
    const ys = rail.half === 'B' ? BB_BOT_Y : BB_TOP_Y;
    const yTop = ys[0];
    const yBot = ys[ys.length - 1];
    const strokeCol = rail.color === '#334155' ? '#e2e8f0' : rail.color;

    const railG = createSvgEl('g', {
      class: 'bb-rail-group',
      'data-net-id': rail.netId,
      'pointer-events': 'none'
    });

    for (let ci = 0; ci < rail.cols.length; ci++) {
      const col = rail.cols[ci];
      const cx = BB_COL_X[col];

      railG.appendChild(createSvgEl('rect', {
        x: (cx - 3.6).toFixed(1),
        y: (yTop - 3.6).toFixed(1),
        width: '7.2',
        height: (yBot - yTop + 7.2).toFixed(1),
        rx: '3',
        fill: rail.color,
        'fill-opacity': '0.45',
        stroke: strokeCol,
        'stroke-width': '1.25'
      }));

      // Crisp mini rail label above top-half rails or below bottom-half rails
      if (ci === 0) {
        const midX = rail.cols.length > 1 ? (BB_COL_X[rail.cols[0]] + BB_COL_X[rail.cols[rail.cols.length - 1]]) / 2 : cx;
        const shortTag = rail.shortTag || rail.label;
        const tw = Math.max(14, shortTag.length * 4.2 + 5);
        const tagY = rail.half === 'B' ? 117.2 : 13.0;

        railG.appendChild(createSvgEl('rect', {
          x: (midX - tw / 2).toFixed(1),
          y: tagY.toFixed(1),
          width: tw.toFixed(1),
          height: '7.2',
          rx: '2',
          fill: '#0f172a',
          stroke: strokeCol,
          'stroke-width': '0.8'
        }));

        railG.appendChild(createSvgEl('text', {
          x: midX.toFixed(1),
          y: (tagY + 5.1).toFixed(1),
          fill: '#ffffff',
          'font-family': 'Consolas, monospace',
          'font-size': '4.4',
          'font-weight': '800',
          'text-anchor': 'middle'
        }, shortTag));
      }
    }

    // Draw short horizontal bridge jumper wires between extended columns (when >3 modules share a rail)
    for (const br of (rail.bridges || [])) {
      const x1 = BB_COL_X[br.fromCol];
      const y1 = ys[br.row];
      const x2 = BB_COL_X[br.toCol];
      const y2 = ys[br.row];
      railG.appendChild(createSvgEl('line', {
        x1: x1.toFixed(1),
        y1: y1.toFixed(1),
        x2: x2.toFixed(1),
        y2: y2.toFixed(1),
        stroke: strokeCol,
        'stroke-width': '2.1',
        'stroke-linecap': 'round'
      }));

      for (const bx of [x1, x2]) {
        railG.appendChild(createSvgEl('circle', {
          cx: bx.toFixed(1),
          cy: y1.toFixed(1),
          r: '2.2',
          fill: rail.color,
          stroke: '#ffffff',
          'stroke-width': '0.8'
        }));
      }
    }

    layer.appendChild(railG);
  }

  // Draw crisp bracket badge grouping automatic 4+ I²C Bus Expansion columns on the bottom half
  if (i2cExpRails.length) {
    const allCols = i2cExpRails.flatMap((r) => r.cols);
    const minC = Math.min(...allCols);
    const maxC = Math.max(...allCols);
    const x1 = BB_COL_X[minC] - 4.2;
    const x2 = BB_COL_X[maxC] + 4.2;
    const midX = (x1 + x2) / 2;
    const hdr = i2cExpRails[0].i2cHeader || 'H3';

    layer.appendChild(createSvgEl('rect', {
      x: (x1 - 1.5).toFixed(1),
      y: (BB_BOT_Y[0] - 5.8).toFixed(1),
      width: (x2 - x1 + 3.0).toFixed(1),
      height: (BB_BOT_Y[3] - BB_BOT_Y[0] + 11.6).toFixed(1),
      rx: '4',
      fill: 'none',
      stroke: '#a855f7',
      'stroke-width': '0.95',
      'stroke-dasharray': '3,2',
      'pointer-events': 'none'
    }));

    const lblText = `I²C BUS (${hdr})`;
    const lw = lblText.length * 4.1 + 8;
    layer.appendChild(createSvgEl('rect', {
      x: (midX - lw / 2).toFixed(1),
      y: '64.6',
      width: lw.toFixed(1),
      height: '7.2',
      rx: '2.5',
      fill: '#4c1d95',
      stroke: '#c084fc',
      'stroke-width': '0.75',
      'pointer-events': 'none'
    }));

    layer.appendChild(createSvgEl('text', {
      x: midX.toFixed(1),
      y: '69.7',
      fill: '#f5f3ff',
      'font-family': 'Consolas, monospace',
      'font-size': '4.3',
      'font-weight': '800',
      'text-anchor': 'middle',
      'pointer-events': 'none'
    }, lblText));
  }
}
