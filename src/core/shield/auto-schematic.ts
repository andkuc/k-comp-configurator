// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Single-Graph Auto-Schematic Generator (0% Sync-Drift, Inkscape-Safe SVG, Live DC Multimeter Overlays)
import { html, joinHtml, type Html } from '../html';
import type { BoardProfile, PlacedShieldPart, ShieldDocument } from '../../types';
import { isSupplyNetId } from '../board-nets';
import { isSourcePart, readSupplySource } from '../power';
import type { MeterReport } from '../circuit/meter';
import { getFootprintDef } from './footprints';

export interface SchematicRenderOptions {
  readonly lightTheme?: boolean;
  /** What the multimeter reads in the circuit behind this Shield. */
  readonly meter?: MeterReport;
  readonly selectedPartId?: string | null;
}

interface SchematicPalette {
  bg: string;
  cardBg: string;
  cardBorder: string;
  ink: string;
  muted: string;
  wire: string;
  power: string;
  gnd: string;
  signal: string;
  accent: string;
  ledLit: string;
  badgeBg: string;
}

function getSchemPalette(light: boolean): SchematicPalette {
  if (light) {
    return {
      bg: '#f8fafc',
      cardBg: '#ffffff',
      cardBorder: '#cbd5e1',
      ink: '#0f172a',
      muted: '#475569',
      wire: '#334155',
      power: '#dc2626',
      gnd: '#2563eb',
      signal: '#0369a1',
      accent: '#0284c7',
      ledLit: '#16a34a',
      badgeBg: '#e0f2fe'
    };
  }
  return {
    bg: '#0b1120',
    cardBg: '#111827',
    cardBorder: '#334155',
    ink: '#f1f5f9',
    muted: '#94a3b8',
    wire: '#cbd5e1',
    power: '#f87171',
    gnd: '#60a5fa',
    signal: '#38bdf8',
    accent: '#38bdf8',
    ledLit: '#4ade80',
    badgeBg: 'rgba(56, 189, 248, 0.16)'
  };
}

function netColor(netId: string, pal: SchematicPalette, ownSupplies: ReadonlySet<string>): string {
  if (netId === 'NET_GND') return pal.gnd;
  if (isSupplyNetId(netId) || ownSupplies.has(netId)) return pal.power;
  return pal.signal;
}

/** Battery: long line plus, short line minus, one pair for a single cell, two for a pack. Adapter: circle with plus and minus. */
function drawSourceSvg(part: PlacedShieldPart, cx: number, cy: number, pal: SchematicPalette): Html {
  const line = (x1: number, y1: number, x2: number, y2: number, w: number): Html =>
    html`<line x1="${cx + x1}" y1="${cy + y1}" x2="${cx + x2}" y2="${cy + y2}" stroke="${pal.ink}" stroke-width="${w}"/>`;
  const source = readSupplySource({ partDefId: part.partDefId ?? '', params: part.electricalParams ?? {} })?.source;
  if (source?.kind !== 'battery') {
    return html`<circle cx="${cx}" cy="${cy}" r="12" fill="none" stroke="${pal.ink}" stroke-width="1.6"/>
      ${line(-8, 0, -3, 0, 1.6)}${line(-5.5, -2.5, -5.5, 2.5, 1.6)}${line(3, 0, 8, 0, 1.6)}`;
  }
  const pairs = source.cell.size === '9V' ? 2 : Math.min(2, source.cells);
  const left = 2 - pairs * 5;
  const plates = Array.from({ length: pairs }, (_, i) => [line(left + i * 10, -10, left + i * 10, 10, 1.6), line(left + i * 10 + 5, -5, left + i * 10 + 5, 5, 3)]);
  return html`${line(-18, 0, left, 0, 1.5)}${plates}${line(left + pairs * 10 - 5, 0, 18, 0, 1.5)}`;
}

function drawSymbolSvg(
  part: PlacedShieldPart,
  cx: number,
  cy: number,
  pal: SchematicPalette,
  isActive: boolean
): Html {
  const fp = getFootprintDef(part.footprintId);
  const kind = fp?.electrical.modelKind || 'connector';
  if (isSourcePart(part)) return drawSourceSvg(part, cx, cy, pal);
  const stroke = isActive && kind === 'led' ? pal.ledLit : pal.ink;

  if (kind === 'resistor') {
    return html`<rect x="${cx - 18}" y="${cy - 6}" width="36" height="12" rx="1.5" fill="none" stroke="${stroke}" stroke-width="1.8"/>`;
  }
  if (kind === 'fuse') {
    return html`<rect x="${cx - 14}" y="${cy - 6}" width="28" height="12" rx="1.5" fill="none" stroke="${stroke}" stroke-width="1.8"/>
      <line x1="${cx - 18}" y1="${cy}" x2="${cx + 18}" y2="${cy}" stroke="${stroke}" stroke-width="1.5"/>`;
  }
  if (kind === 'capacitor') {
    return html`<line x1="${cx - 4}" y1="${cy - 10}" x2="${cx - 4}" y2="${cy + 10}" stroke="${stroke}" stroke-width="2"/>
      <line x1="${cx + 4}" y1="${cy - 10}" x2="${cx + 4}" y2="${cy + 10}" stroke="${stroke}" stroke-width="2"/>
      <line x1="${cx - 18}" y1="${cy}" x2="${cx - 4}" y2="${cy}" stroke="${stroke}" stroke-width="1.5"/>
      <line x1="${cx + 4}" y1="${cy}" x2="${cx + 18}" y2="${cy}" stroke="${stroke}" stroke-width="1.5"/>`;
  }
  if (kind === 'led' || kind === 'diode') {
    const fill = isActive && kind === 'led' ? pal.ledLit : 'none';
    const arrows =
      kind === 'led'
        ? html`<line x1="${cx - 2}" y1="${cy - 11}" x2="${cx + 5}" y2="${cy - 17}" stroke="${stroke}" stroke-width="1.3"/>
           <line x1="${cx + 4}" y1="${cy - 9}" x2="${cx + 11}" y2="${cy - 15}" stroke="${stroke}" stroke-width="1.3"/>`
        : '';
    return html`<polygon points="${cx - 10},${cy - 8} ${cx - 10},${cy + 8} ${cx + 8},${cy}" fill="${fill}" stroke="${stroke}" stroke-width="1.7"/>
      <line x1="${cx + 8}" y1="${cy - 8}" x2="${cx + 8}" y2="${cy + 8}" stroke="${stroke}" stroke-width="2"/>
      <line x1="${cx - 18}" y1="${cy}" x2="${cx - 10}" y2="${cy}" stroke="${stroke}" stroke-width="1.5"/>
      <line x1="${cx + 8}" y1="${cy}" x2="${cx + 18}" y2="${cy}" stroke="${stroke}" stroke-width="1.5"/>${arrows}`;
  }
  if (kind === 'nmos' || kind === 'npn') {
    const col = isActive ? pal.ledLit : stroke;
    return html`<circle cx="${cx}" cy="${cy}" r="14" fill="none" stroke="${col}" stroke-width="1.5"/>
      <line x1="${cx - 6}" y1="${cy - 8}" x2="${cx - 6}" y2="${cy + 8}" stroke="${col}" stroke-width="2"/>
      <line x1="${cx - 18}" y1="${cy}" x2="${cx - 6}" y2="${cy}" stroke="${col}" stroke-width="1.5"/>
      <line x1="${cx - 2}" y1="${cy - 7}" x2="${cx + 12}" y2="${cy - 7}" stroke="${col}" stroke-width="1.5"/>
      <line x1="${cx - 2}" y1="${cy + 7}" x2="${cx + 12}" y2="${cy + 7}" stroke="${col}" stroke-width="1.5"/>
      <line x1="${cx - 2}" y1="${cy - 9}" x2="${cx - 2}" y2="${cy + 9}" stroke="${col}" stroke-width="1.5"/>`;
  }
  if (kind === 'switch-momentary') {
    const dy = isActive ? 0 : -7;
    return html`<circle cx="${cx - 11}" cy="${cy}" r="2.5" fill="none" stroke="${stroke}" stroke-width="1.5"/>
      <circle cx="${cx + 11}" cy="${cy}" r="2.5" fill="none" stroke="${stroke}" stroke-width="1.5"/>
      <line x1="${cx - 9}" y1="${cy}" x2="${cx + 9}" y2="${cy + dy}" stroke="${isActive ? pal.ledLit : stroke}" stroke-width="2"/>`;
  }
  if (kind === 'testpoint') {
    return html`<circle cx="${cx}" cy="${cy}" r="7" fill="none" stroke="${pal.accent}" stroke-width="1.8"/>
      <circle cx="${cx}" cy="${cy}" r="2.5" fill="${pal.accent}"/>`;
  }
  return html`<rect x="${cx - 18}" y="${cy - 11}" width="36" height="22" rx="3" fill="none" stroke="${stroke}" stroke-width="1.6"/>`;
}

/** What every card of the schematic is drawn with. */
interface SchematicScene {
  readonly pal: SchematicPalette;
  readonly meter: MeterReport | undefined;
  readonly netLabels: ReadonlyMap<string, string>;
  readonly ownSupplies: ReadonlySet<string>;
  readonly selectedPartId: string | null | undefined;
}

const [CARD_W, CARD_H, CARD_GAP, CARD_COLS] = [166, 88, 14, 3];

/** Every other pin of the part on this side of its symbol, each with its net and the voltage there. */
function renderPinStubs(part: PlacedShieldPart, side: 'left' | 'right', px: number, cy: number, { pal, meter, netLabels, ownSupplies }: SchematicScene): Html[] {
  const isLeft = side === 'left';
  const cx = px + CARD_W / 2;
  const pins = Object.entries(part.padNets).filter((_, i) => (i % 2 === 0) === isLeft);
  return pins.map(([padId, netId], i) => {
    const y = cy + (i - (pins.length - 1) / 2) * 16;
    const color = netColor(netId, pal, ownSupplies);
    const net = meter?.nets.get(netId);
    const label = `${(netLabels.get(netId) || netId || 'NC').slice(0, 8)}${net ? ` ${net.voltageV.toFixed(2)}V` : ''}`;
    return isLeft
      ? html`<line x1="${px + 6}" y1="${y}" x2="${cx - 18}" y2="${y}" stroke="${color}" stroke-width="1.4"/>
           <text x="${px + 8}" y="${y - 3}" font-family="monospace" font-size="8.5" fill="${color}">${padId}:${label}</text>`
      : html`<line x1="${cx + 18}" y1="${y}" x2="${px + CARD_W - 6}" y2="${y}" stroke="${color}" stroke-width="1.4"/>
           <text x="${px + CARD_W - 8}" y="${y - 3}" text-anchor="end" font-family="monospace" font-size="8.5" fill="${color}">${label}:${padId}</text>`;
  });
}

/** A part with its symbol, its pins and what the multimeter reads. */
function renderPartCard(part: PlacedShieldPart, px: number, py: number, scene: SchematicScene): Html {
  const { pal, meter, selectedPartId } = scene;
  const [cx, cy] = [px + CARD_W / 2, py + 42];
  const reading = part.sourceCircuitPartId ? meter?.parts.get(part.sourceCircuitPartId) : undefined;
  const isSelected = selectedPartId === part.id;
  const readingHtml = reading
    ? html`<text x="${cx}" y="${py + CARD_H - 6}" text-anchor="middle" font-family="monospace" font-size="9" font-weight="700" fill="${reading.active ? pal.ledLit : pal.muted}">${reading.summary}</text>`
    : '';
  return html`<g data-schem-part="${part.id}">
          <rect x="${px}" y="${py}" width="${CARD_W}" height="${CARD_H}" rx="6" fill="${pal.bg}" stroke="${isSelected ? pal.accent : pal.cardBorder}" stroke-width="${isSelected ? '2' : '1'}"/>
          <text x="${px + 8}" y="${py + 14}" font-family="monospace" font-size="10.5" font-weight="700" fill="${pal.ink}">${part.refDes}</text>
          <text x="${px + CARD_W - 8}" y="${py + 14}" text-anchor="end" font-family="sans-serif" font-size="9.5" fill="${pal.muted}">${part.valueLabel.slice(0, 14)}</text>
          ${drawSymbolSvg(part, cx, cy, pal, Boolean(reading?.active))}
          ${renderPinStubs(part, 'left', px, cy, scene)}${renderPinStubs(part, 'right', px, cy, scene)}
          ${readingHtml}
        </g>`;
}

const DRAWN_ELSEWHERE: ReadonlySet<PlacedShieldPart['role']> = new Set<PlacedShieldPart['role']>(['base-header', 'mounting-hole', 'standoff', 'jumper']);

/**
 * Generates an Inkscape-safe, single-graph Auto-Schematic SVG directly from `ShieldDocument`
 * with optional live DC Multimeter voltage/current overlays and zero `<filter>` elements.
 */
export function renderAutoSchematicSvg(
  doc: ShieldDocument,
  board: BoardProfile,
  opts: SchematicRenderOptions = {}
): Html {
  const pal = getSchemPalette(Boolean(opts.lightTheme));
  const { meter } = opts;
  const ownSupplies = new Set(doc.nets.filter((n) => n.ownSupply).map((n) => n.id));
  const scene: SchematicScene = { pal, meter, ownSupplies, netLabels: new Map(doc.nets.map((n) => [n.id, n.label])), selectedPartId: opts.selectedPartId };
  const userParts = doc.parts.filter((p) => !DRAWN_ELSEWHERE.has(p.role));

  // The nets of the board that a part hangs on
  const usedNetIds = new Set(userParts.flatMap((p) => Object.values(p.padNets)));
  const busNets = doc.nets
    .filter((n) => n.scope === 'board' && usedNetIds.has(n.id))
    .sort((a, b) => a.id.localeCompare(b.id));

  const [busX, busW, boxY] = [24, 196, 50];
  const busH = Math.max(120, 48 + busNets.length * 28);
  const boxX = busX + busW + 34;
  const boxW = Math.max(360, Math.min(CARD_COLS, Math.max(1, userParts.length)) * (CARD_W + CARD_GAP) + 18);
  const boxH = 38 + Math.ceil(userParts.length / CARD_COLS) * (CARD_H + CARD_GAP);
  const cards = userParts.map((part, i) =>
    renderPartCard(part, boxX + 14 + (i % CARD_COLS) * (CARD_W + CARD_GAP), boxY + 40 + Math.floor(i / CARD_COLS) * (CARD_H + CARD_GAP), scene));

  // Left Base-Board MCU Header Bus
  const busRows = busNets.map((net, idx) => {
    const y = 84 + idx * 28;
    const col = netColor(net.id, pal, ownSupplies);
    const nr = meter?.nets.get(net.id);
    const valTxt = nr
      ? `${nr.voltageV.toFixed(2)}V${nr.adcCount !== undefined ? ` (${nr.adcCount})` : ''}`
      : net.kind.toUpperCase();
    return html`<g data-schem-net="${net.id}">
        <line x1="${busX + busW}" y1="${y}" x2="${busX + busW + 20}" y2="${y}" stroke="${col}" stroke-width="1.8"/>
        <circle cx="${busX + busW}" cy="${y}" r="3" fill="${col}"/>
        <text x="${busX + 10}" y="${y + 4}" font-family="monospace" font-size="10.5" font-weight="700" fill="${col}">${net.label}</text>
        <text x="${busX + busW - 8}" y="${y + 4}" text-anchor="end" font-family="monospace" font-size="9.5" fill="${pal.ink}">${valTxt}</text>
      </g>`;
  });

  const totalW = boxX + CARD_COLS * (CARD_W + CARD_GAP) + 36;
  const totalH = Math.max(busH + 80, boxY + boxH + 42);
  const title = `Auto-Schematic — ${board.shortName} Shield (${userParts.length} Parts · Single-Graph Sync)`;

  return html`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW} ${totalH}" width="100%" height="100%" class="shield-schem-svg" role="img" aria-label="${title}">
  <title>${title}</title>
  <rect x="0" y="0" width="${totalW}" height="${totalH}" fill="${pal.bg}"/>
  <text x="24" y="28" font-family="sans-serif" font-size="14" font-weight="700" fill="${pal.ink}">${title}</text>
  <g id="schem-base-bus">
    <rect x="${busX}" y="50" width="${busW}" height="${busH}" rx="8" fill="${pal.cardBg}" stroke="${pal.accent}" stroke-width="1.5"/>
    <text x="${busX + 10}" y="68" font-family="sans-serif" font-size="11.5" font-weight="700" fill="${pal.accent}">${board.shortName} Headers</text>
    ${joinHtml(busRows, '\n')}
  </g>
  <g>
        <rect x="${boxX}" y="${boxY}" width="${boxW}" height="${boxH}" rx="8" fill="${pal.cardBg}" stroke="${pal.cardBorder}" stroke-width="1.2" stroke-dasharray="5,3"/>
        <text x="${boxX + 12}" y="${boxY + 19}" font-family="sans-serif" font-size="12" font-weight="700" fill="${pal.ink}">Discrete Parts &amp; Module Breakouts</text>
        <text x="${boxX + 12}" y="${boxY + 32}" font-family="monospace" font-size="10" fill="${pal.muted}">${userParts.length} component(s)</text>
    ${joinHtml(cards, '\n')}
  </g>
</svg>`;
}
