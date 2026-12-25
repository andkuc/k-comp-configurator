// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Drawings of the sources on the canvas and in the parts list (Inkscape-safe, 104 × 52, both wires leave on the right)
import type { CircuitPartInstance, DiscreteGraphicKind } from '../../types';
import { readAdapterParams, readBatteryParams } from '../../core/power';

/** Height of the plus and the minus wire. */
export const SOURCE_PIN_Y = [15, 37] as const;
export const SOURCE_PIN_X = 98;

const CELLS_PER_ROW = 4;

function leads(fromX: number): string {
  const [plus, minus] = SOURCE_PIN_Y;
  return `
    <line x1="${fromX}" y1="${plus}" x2="${SOURCE_PIN_X}" y2="${plus}" stroke="#ef4444" stroke-width="2"/>
    <line x1="${fromX}" y1="${minus}" x2="${SOURCE_PIN_X}" y2="${minus}" stroke="#64748b" stroke-width="2"/>`;
}

/** One round cell from above: body, colored end and the button of the plus side. */
function roundCell(x: number, y: number, w: number, h: number, flip: boolean, color: string): string {
  const cap = Math.max(3, w * 0.24);
  const capX = flip ? x : x + w - cap;
  const buttonX = flip ? x - 1.6 : x + w;
  return `
    <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="1.6" fill="#334155" stroke="#0f172a" stroke-width="0.7"/>
    <rect x="${capX.toFixed(1)}" y="${y.toFixed(1)}" width="${cap.toFixed(1)}" height="${h.toFixed(1)}" rx="1.4" fill="${color}"/>
    <rect x="${buttonX.toFixed(1)}" y="${(y + h * 0.32).toFixed(1)}" width="1.6" height="${(h * 0.36).toFixed(1)}" fill="#cbd5e1"/>`;
}

function packSvg(cells: number, isSmall: boolean, color: string): string {
  const columns = Math.ceil(cells / CELLS_PER_ROW);
  const rows = Math.min(cells, CELLS_PER_ROW);
  const gap = 2;
  const colW = (72 - gap * (columns + 1)) / columns;
  const rowH = Math.min(isSmall ? 9 : 11, (44 - gap * (rows + 1)) / rows);
  const trayH = rows * rowH + gap * (rows + 1);
  const top = 26 - trayH / 2;
  let out = '';
  for (let i = 0; i < cells; i++) {
    const col = Math.floor(i / CELLS_PER_ROW);
    const row = i % CELLS_PER_ROW;
    out += roundCell(8 + gap + col * (colW + gap) + 1, top + gap + row * (rowH + gap), colW - 2, rowH, row % 2 === 1, color);
  }
  return `
    ${leads(80)}
    <rect x="8" y="${top.toFixed(1)}" width="72" height="${trayH.toFixed(1)}" rx="3" fill="#0f172a" stroke="#64748b" stroke-width="1.2"/>${out}`;
}

const BLOCK_SVG = `
    ${leads(70)}
    <rect x="14" y="8" width="50" height="36" rx="3" fill="#334155" stroke="#0f172a" stroke-width="1"/>
    <rect x="46" y="8" width="12" height="36" fill="#d97706"/>
    <rect x="64" y="10" width="6" height="10" rx="1.5" fill="#cbd5e1" stroke="#475569" stroke-width="0.8"/>
    <rect x="64" y="31" width="6" height="12" rx="1.5" fill="#cbd5e1" stroke="#475569" stroke-width="0.8"/>
    <text x="30" y="31" text-anchor="middle" font-size="13" font-weight="800" fill="#f8fafc">9 V</text>`;

function adapterSvg(volts: number): string {
  return `
    ${leads(66)}
    <rect x="4" y="17" width="8" height="3" rx="1" fill="#cbd5e1"/>
    <rect x="4" y="32" width="8" height="3" rx="1" fill="#cbd5e1"/>
    <rect x="12" y="8" width="54" height="36" rx="5" fill="#1e293b" stroke="#64748b" stroke-width="1.3"/>
    <text x="39" y="31" text-anchor="middle" font-size="13" font-weight="800" fill="#f8fafc">${volts} V</text>`;
}

/** The drawing of a source, or `null` for every other part. */
export function renderSourceGraphicSvg(kind: DiscreteGraphicKind, params: CircuitPartInstance['params']): string | null {
  if (kind === 'dc-adapter') return adapterSvg(readAdapterParams(params).volts);
  if (kind !== 'battery') return null;
  const p = readBatteryParams(params);
  if (p.cellType === '9V') return BLOCK_SVG;
  return packSvg(p.cells, p.cellType === 'AAA', p.chemistry === 'nimh' ? '#16a34a' : '#d97706');
}
