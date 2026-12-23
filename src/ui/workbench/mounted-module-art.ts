// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Board-Mounted Wireless Module Art: HC-05 and ESP-01 as they sit in the onboard slot (pure vector, zero <filter>)
import { createSvgEl } from './shared';

export function buildMountedHc05Art(g: SVGElement, rx: number, ry: number, rw: number, rh: number, isFocused: boolean, isConflict: boolean): void {
  // Subtle shadow onto K-Comp PCB (pure vector, zero <filter>)
  g.appendChild(createSvgEl('rect', { x: rx + 2, y: ry + 2.2, width: rw, height: rh, rx: 3, fill: '#1e0338', opacity: 0.6 }));
  // Blue HC-05 carrier PCB
  g.appendChild(createSvgEl('rect', {
    class: 'comp-card-frame',
    x: rx, y: ry, width: rw, height: rh, rx: 3,
    fill: '#1d4ed8',
    stroke: isConflict ? '#ef4444' : (isFocused ? '#38bdf8' : '#60a5fa'),
    'stroke-width': isFocused || isConflict ? 1.8 : 1.0,
    ...(isConflict ? { 'stroke-dasharray': '3,2' } : {})
  }));
  // Left 4-pin soldered header bar aligned 1:1 with PCB HC05_VCC/GND/TX/RX (x=203, y=209/221/233/245)
  g.appendChild(createSvgEl('rect', { x: rx + 2, y: ry + 4, width: 8, height: 52, rx: 1, fill: '#0f172a', stroke: '#475569', 'stroke-width': 0.6 }));
  const pinColors = ['#ef4444', '#94a3b8', '#38bdf8', '#10b981'];
  const yOff = ry - 198;
  [209, 221, 233, 245].forEach((py, idx) => {
    g.appendChild(createSvgEl('circle', { cx: rx + 6, cy: py + yOff, r: 2.1, fill: '#eab308', stroke: '#92400e', 'stroke-width': 0.5 }));
    g.appendChild(createSvgEl('circle', { cx: rx + 6, cy: py + yOff, r: 1.0, fill: pinColors[idx] }));
  });
  // Tiny SMD red status LED
  g.appendChild(createSvgEl('circle', { cx: rx + 6, cy: ry + 59.5, r: 1.7, fill: '#ef4444', stroke: '#fecaca', 'stroke-width': 0.4 }));
  // Green Bluetooth core daughterboard
  g.appendChild(createSvgEl('rect', { x: rx + 14, y: ry + 5, width: 80, height: 54, rx: 2, fill: '#15803d', stroke: '#14532d', 'stroke-width': 0.9 }));
  // BC417 dark IC chip with silver leads
  const icX = rx + 20, icY = ry + 13, icW = 28, icH = 30;
  for (let i = 0; i < 5; i++) {
    const px = icX + 3.5 + i * 5.2;
    g.appendChild(createSvgEl('rect', { x: px, y: icY - 2, width: 1.6, height: 2.2, fill: '#cbd5e1' }));
    g.appendChild(createSvgEl('rect', { x: px, y: icY + icH - 0.2, width: 1.6, height: 2.2, fill: '#cbd5e1' }));
  }
  g.appendChild(createSvgEl('rect', { x: icX, y: icY, width: icW, height: icH, rx: 1.5, fill: '#0f172a', stroke: '#475569', 'stroke-width': 0.7 }));
  g.appendChild(createSvgEl('circle', { cx: icX + 3.5, cy: icY + 3.5, r: 1.1, fill: '#64748b' }));
  g.appendChild(createSvgEl('text', {
    x: icX + icW / 2, y: icY + 13.5, fill: '#f8fafc',
    'font-family': 'Consolas, monospace', 'font-size': 5.8, 'font-weight': 'bold', 'text-anchor': 'middle'
  }, 'HC-05'));
  g.appendChild(createSvgEl('text', {
    x: icX + icW / 2, y: icY + 21.5, fill: '#93c5fd',
    'font-family': 'Consolas, monospace', 'font-size': 4.8, 'font-weight': 'bold', 'text-anchor': 'middle'
  }, 'BT 2.0'));
  // Silver crystal oscillator can
  g.appendChild(createSvgEl('rect', { x: rx + 52, y: ry + 26, width: 10, height: 14, rx: 1.2, fill: '#cbd5e1', stroke: '#64748b', 'stroke-width': 0.6 }));
  // Iconic gold 2.4 GHz meander PCB antenna on the right edge
  const ax = rx + 68;
  g.appendChild(createSvgEl('path', {
    d: `M ${ax} ${ry + 51} L ${ax} ${ry + 11} L ${ax + 6.5} ${ry + 11} L ${ax + 6.5} ${ry + 47} L ${ax + 13} ${ry + 47} L ${ax + 13} ${ry + 11} L ${ax + 19.5} ${ry + 11} L ${ax + 19.5} ${ry + 47}`,
    fill: 'none', stroke: '#fde047', 'stroke-width': 1.8, 'stroke-linecap': 'square'
  }));
  // Crisp silkscreen label at bottom of daughterboard
  g.appendChild(createSvgEl('text', {
    x: rx + 40, y: ry + 55.2, fill: '#bbf7d0',
    'font-family': 'Consolas, monospace', 'font-size': 4.6, 'font-weight': 'bold', 'text-anchor': 'middle'
  }, 'BLUETOOTH'));
}

export function buildMountedEsp01Art(g: SVGElement, rx: number, ry: number, rw: number, rh: number, isFocused: boolean, isConflict: boolean): void {
  // Subtle shadow onto K-Comp PCB (pure vector, zero <filter>)
  g.appendChild(createSvgEl('rect', { x: rx + 1.8, y: ry + 2.0, width: rw, height: rh, rx: 2.5, fill: '#1e0338', opacity: 0.6 }));
  // Matte-black ESP-01S PCB
  g.appendChild(createSvgEl('rect', {
    class: 'comp-card-frame',
    x: rx, y: ry, width: rw, height: rh, rx: 2.5,
    fill: '#0f172a',
    stroke: isConflict ? '#ef4444' : (isFocused ? '#38bdf8' : '#64748b'),
    'stroke-width': isFocused || isConflict ? 1.8 : 1.0,
    ...(isConflict ? { 'stroke-dasharray': '3,2' } : {})
  }));
  // Left 2x4 header footprint aligned 1:1 with PCB ESP_TX..ESP_RX (x=232/240, y=214/224/234/244)
  g.appendChild(createSvgEl('rect', { x: rx + 2, y: ry + 4, width: 16, height: 44, rx: 1, fill: '#1e293b', stroke: '#475569', 'stroke-width': 0.6 }));
  const yOff = ry - 204;
  [214, 224, 234, 244].forEach((py) => {
    [rx + 6, rx + 14].forEach((px) => {
      g.appendChild(createSvgEl('circle', { cx: px, cy: py + yOff, r: 1.9, fill: '#eab308', stroke: '#92400e', 'stroke-width': 0.45 }));
      g.appendChild(createSvgEl('circle', { cx: px, cy: py + yOff, r: 0.9, fill: '#0f172a' }));
    });
  });
  // ESP8266EX QFN chip
  g.appendChild(createSvgEl('rect', { x: rx + 21, y: ry + 5, width: 21, height: 20, rx: 1.2, fill: '#1e293b', stroke: '#475569', 'stroke-width': 0.7 }));
  g.appendChild(createSvgEl('text', {
    x: rx + 31.5, y: ry + 14, fill: '#e2e8f0',
    'font-family': 'Consolas, monospace', 'font-size': 4.8, 'font-weight': 'bold', 'text-anchor': 'middle'
  }, 'ESP'));
  g.appendChild(createSvgEl('text', {
    x: rx + 31.5, y: ry + 20.5, fill: '#7dd3fc',
    'font-family': 'Consolas, monospace', 'font-size': 4.8, 'font-weight': 'bold', 'text-anchor': 'middle'
  }, '8266'));
  // 1MB Flash IC
  g.appendChild(createSvgEl('rect', { x: rx + 21, y: ry + 28, width: 21, height: 14, rx: 1.2, fill: '#1e293b', stroke: '#475569', 'stroke-width': 0.7 }));
  g.appendChild(createSvgEl('text', {
    x: rx + 31.5, y: ry + 36.8, fill: '#cbd5e1',
    'font-family': 'Consolas, monospace', 'font-size': 4.4, 'font-weight': 'bold', 'text-anchor': 'middle'
  }, 'FLASH'));
  // Blue Wi-Fi status LED & silver crystal
  g.appendChild(createSvgEl('circle', { cx: rx + 46.5, cy: ry + 8.5, r: 1.8, fill: '#38bdf8', stroke: '#bae6fd', 'stroke-width': 0.4 }));
  g.appendChild(createSvgEl('rect', { x: rx + 44, y: ry + 33, width: 6.5, height: 9, rx: 1, fill: '#cbd5e1', stroke: '#64748b', 'stroke-width': 0.5 }));
  // Iconic gold 2.4 GHz meander Wi-Fi PCB antenna along right edge
  const ax = rx + 53.5;
  g.appendChild(createSvgEl('path', {
    d: `M ${ax} ${ry + 45} L ${ax} ${ry + 7} L ${ax + 5} ${ry + 7} L ${ax + 5} ${ry + 43} L ${ax + 10} ${ry + 43} L ${ax + 10} ${ry + 7} L ${ax + 15} ${ry + 7} L ${ax + 15} ${ry + 43}`,
    fill: 'none', stroke: '#eab308', 'stroke-width': 1.7, 'stroke-linecap': 'square'
  }));
  // Crisp silkscreen label
  g.appendChild(createSvgEl('text', {
    x: rx + 35, y: ry + 48.8, fill: '#cbd5e1',
    'font-family': 'Consolas, monospace', 'font-size': 4.4, 'font-weight': 'bold', 'text-anchor': 'middle'
  }, 'ESP-01 · 3.3V'));
}
