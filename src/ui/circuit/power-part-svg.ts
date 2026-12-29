// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Drawings of sources, fuse and connectors on the canvas and in the parts list (Inkscape-safe, 104 × 52; the wires of a source leave on the right)
import type { BatteryHolder, CircuitPartInstance, DiscreteGraphicKind } from '../../types';
import { html, type Html } from '../../core/html';
import { getFuseModel, readAdapterParams, readBatteryParams } from '../../core/power';
import { resolveBatteryHolder } from '../../core/shield/battery-holder';

/** Height of the plus and the minus wire. */
export const SOURCE_PIN_Y = [15, 37] as const;
export const SOURCE_PIN_X = 98;

function leads(fromX: number): Html {
  const [plus, minus] = SOURCE_PIN_Y;
  return html`
    <line x1="${fromX}" y1="${plus}" x2="${SOURCE_PIN_X}" y2="${plus}" stroke="#ef4444" stroke-width="2"/>
    <line x1="${fromX}" y1="${minus}" x2="${SOURCE_PIN_X}" y2="${minus}" stroke="#64748b" stroke-width="2"/>`;
}

/** One round cell from above: body, colored end and the button of the plus side. */
function roundCell(x: number, y: number, w: number, h: number, flip: boolean, color: string): Html {
  const cap = Math.max(3, w * 0.24);
  const capX = flip ? x : x + w - cap;
  const buttonX = flip ? x - 1.6 : x + w;
  return html`
    <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="1.6" fill="#334155" stroke="#0f172a" stroke-width="0.7"/>
    <rect x="${capX.toFixed(1)}" y="${y.toFixed(1)}" width="${cap.toFixed(1)}" height="${h.toFixed(1)}" rx="1.4" fill="${color}"/>
    <rect x="${buttonX.toFixed(1)}" y="${(y + h * 0.32).toFixed(1)}" width="1.6" height="${(h * 0.36).toFixed(1)}" fill="#cbd5e1"/>`;
}

/** Space for the holder left of the wires, and how far a second layer looks out from below the first. */
const TRAY = { x: 8, y: 4, w: 72, h: 44 } as const;
const LAYER_SHIFT = 3.5;

/** The holder in its proportions, cells by columns and layers. The wires start at the tray, however narrow it is. */
function packSvg(h: BatteryHolder, color: string): Html {
  const { columns, layers, inLine } = h.layout;
  const shift = layers === 2 ? LAYER_SHIFT : 0;
  const scale = Math.min((TRAY.w - shift) / h.length.mm, (TRAY.h - shift) / h.width.mm);
  const w = Math.max(24, h.length.mm * scale);
  const height = Math.max(14, h.width.mm * scale);
  const x = TRAY.x + (TRAY.w + shift - w) / 2;
  const y = TRAY.y + (TRAY.h + shift - height) / 2;
  const tray = (dx: number, dy: number): Html =>
    html`<rect x="${(x + dx).toFixed(1)}" y="${(y + dy).toFixed(1)}" width="${w.toFixed(1)}" height="${height.toFixed(1)}" rx="3" fill="#0f172a" stroke="#64748b" stroke-width="1.2"/>`;

  const gap = columns > 6 ? 0.8 : 1.6;
  const rowH = (height - gap * (columns + 1)) / columns;
  const colW = (w - gap * (inLine + 1)) / inLine;
  const below = layers === 2
    ? html`${tray(-shift, -shift)}<rect x="${(x - shift + 3).toFixed(1)}" y="${(y - shift + 1.2).toFixed(1)}" width="${(w - 6).toFixed(1)}" height="2" fill="${color}"/>`
    : '';
  const cells = Array.from({ length: Math.min(h.cells, columns * inLine) }, (_, i) => {
    const row = Math.floor(i / inLine);
    return roundCell(x + gap + (i % inLine) * (colW + gap) + 1, y + gap + row * (rowH + gap), colW - 2, rowH, row % 2 === 1, color);
  });
  const fromX = x + w;
  const wire = (pinY: number, colorHex: string): Html => {
    const startY = Math.min(Math.max(pinY, y + 4), y + height - 4);
    return html`<path d="M${fromX.toFixed(1)} ${startY.toFixed(1)}H86V${pinY}H${SOURCE_PIN_X}" fill="none" stroke="${colorHex}" stroke-width="2"/>`;
  };
  return html`
    ${wire(SOURCE_PIN_Y[0], '#ef4444')}${wire(SOURCE_PIN_Y[1], '#64748b')}
    ${below}${tray(0, 0)}${cells}`;
}

const BLOCK_SVG = html`
    ${leads(70)}
    <rect x="14" y="8" width="50" height="36" rx="3" fill="#334155" stroke="#0f172a" stroke-width="1"/>
    <rect x="46" y="8" width="12" height="36" fill="#d97706"/>
    <rect x="64" y="10" width="6" height="10" rx="1.5" fill="#cbd5e1" stroke="#475569" stroke-width="0.8"/>
    <rect x="64" y="31" width="6" height="12" rx="1.5" fill="#cbd5e1" stroke="#475569" stroke-width="0.8"/>
    <text x="30" y="31" text-anchor="middle" font-size="13" font-weight="800" fill="#f8fafc">9 V</text>`;

function adapterSvg(volts: number): Html {
  return html`
    ${leads(66)}
    <rect x="4" y="17" width="8" height="3" rx="1" fill="#cbd5e1"/>
    <rect x="4" y="32" width="8" height="3" rx="1" fill="#cbd5e1"/>
    <rect x="12" y="8" width="54" height="36" rx="5" fill="#1e293b" stroke="#64748b" stroke-width="1.3"/>
    <text x="39" y="31" text-anchor="middle" font-size="13" font-weight="800" fill="#f8fafc">${volts} V</text>`;
}

function fuseSvg(holdMa: number): Html {
  return html`
    <line x1="10" y1="26" x2="36" y2="26" stroke="#94a3b8" stroke-width="2.6" stroke-linecap="round"/>
    <line x1="68" y1="26" x2="94" y2="26" stroke="#94a3b8" stroke-width="2.6" stroke-linecap="round"/>
    <circle cx="52" cy="26" r="17" fill="#f59e0b" stroke="#78350f" stroke-width="1.4"/>
    <text x="52" y="29.5" text-anchor="middle" font-size="9.5" font-weight="800" fill="#451a03">${holdMa / 1000} A</text>`;
}

/** The housing from above, one post per pin. */
function xhSvg(pinXs: ReadonlyArray<number>): Html {
  const x = Math.min(...pinXs) - 11;
  const w = Math.max(...pinXs) + 11 - x;
  const posts = pinXs.map((px) => html`
    <line x1="${px}" y1="32" x2="${px}" y2="44" stroke="#cbd5e1" stroke-width="2.4" stroke-linecap="round"/>
    <rect x="${px - 2.5}" y="17" width="5" height="9" fill="#eab308" stroke="#713f12" stroke-width="0.8"/>`);
  return html`
    <rect x="${x}" y="9" width="${w}" height="24" fill="#f1f5f9" stroke="#475569" stroke-width="1.3"/>
    <rect x="${x + 4}" y="13" width="${w - 8}" height="16" fill="#cbd5e1" stroke="#64748b" stroke-width="0.9"/>
    ${posts}`;
}

/** Seen into the opening: the center pin is plus. */
const DC_JACK_SVG = html`
    <line x1="10" y1="26" x2="28" y2="26" stroke="#ef4444" stroke-width="2.6" stroke-linecap="round"/>
    <line x1="76" y1="26" x2="94" y2="26" stroke="#94a3b8" stroke-width="2.6" stroke-linecap="round"/>
    <rect x="28" y="8" width="48" height="36" rx="3" fill="#1e293b" stroke="#64748b" stroke-width="1.3"/>
    <circle cx="52" cy="26" r="12" fill="#0f172a" stroke="#94a3b8" stroke-width="1.6"/>
    <circle cx="52" cy="26" r="3.6" fill="#cbd5e1"/>`;

/** The drawing of a source, a fuse or a connector for a lead, or `null` for every other part. */
export function renderPowerGraphicSvg(
  kind: DiscreteGraphicKind,
  params: CircuitPartInstance['params'],
  pins: ReadonlyArray<{ readonly localX: number }>
): Html | null {
  if (kind === 'fuse') return fuseSvg(getFuseModel(params.fuseModel).holdMa);
  if (kind === 'jst-xh') return xhSvg(pins.map((p) => p.localX));
  if (kind === 'dc-jack') return DC_JACK_SVG;
  if (kind === 'dc-adapter') return adapterSvg(readAdapterParams(params).volts);
  if (kind !== 'battery') return null;
  const p = readBatteryParams(params);
  if (p.cellType === '9V') return BLOCK_SVG;
  return packSvg(resolveBatteryHolder(params), p.chemistry === 'nimh' ? '#16a34a' : '#d97706');
}
