// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Single-Graph Auto-Schematic Generator (0% Sync-Drift, Inkscape-Safe SVG, Live DC Multimeter Overlays)
import type { BoardProfile, PlacedShieldPart, ShieldDocument } from '../../types';
import { isSupplyNetId } from '../board-nets';
import { isSourcePart, readSupplySource } from '../power';
import type { DcSimulationReport } from './dc-solver';
import { getFootprintDef } from './footprints';

export interface SchematicRenderOptions {
  readonly lightTheme?: boolean;
  readonly dcReport?: DcSimulationReport | null;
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

function esc(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function netColor(netId: string, pal: SchematicPalette, ownSupplies: ReadonlySet<string>): string {
  if (netId === 'NET_GND') return pal.gnd;
  if (isSupplyNetId(netId) || ownSupplies.has(netId) || netId.includes('VLOAD') || netId.includes('VEXT')) return pal.power;
  return pal.signal;
}

/** Battery: long line plus, short line minus, one pair for a single cell, two for a pack. Adapter: circle with plus and minus. */
function drawSourceSvg(part: PlacedShieldPart, cx: number, cy: number, pal: SchematicPalette): string {
  const line = (x1: number, y1: number, x2: number, y2: number, w: number): string =>
    `<line x1="${cx + x1}" y1="${cy + y1}" x2="${cx + x2}" y2="${cy + y2}" stroke="${pal.ink}" stroke-width="${w}"/>`;
  const source = readSupplySource({ partDefId: part.partDefId ?? '', params: part.electricalParams ?? {} })?.source;
  if (source?.kind !== 'battery') {
    return `<circle cx="${cx}" cy="${cy}" r="12" fill="none" stroke="${pal.ink}" stroke-width="1.6"/>
      ${line(-8, 0, -3, 0, 1.6)}${line(-5.5, -2.5, -5.5, 2.5, 1.6)}${line(3, 0, 8, 0, 1.6)}`;
  }
  const pairs = source.cell.size === '9V' ? 2 : Math.min(2, source.cells);
  const left = 2 - pairs * 5;
  const plates = Array.from({ length: pairs }, (_, i) => line(left + i * 10, -10, left + i * 10, 10, 1.6) + line(left + i * 10 + 5, -5, left + i * 10 + 5, 5, 3));
  return `${line(-18, 0, left, 0, 1.5)}${plates.join('')}${line(left + pairs * 10 - 5, 0, 18, 0, 1.5)}`;
}

function drawSymbolSvg(
  part: PlacedShieldPart,
  cx: number,
  cy: number,
  pal: SchematicPalette,
  isActive: boolean
): string {
  const fp = getFootprintDef(part.footprintId);
  const kind = fp?.electrical.modelKind || 'connector';
  if (isSourcePart(part)) return drawSourceSvg(part, cx, cy, pal);
  const stroke = isActive && kind === 'led' ? pal.ledLit : pal.ink;

  if (kind === 'resistor') {
    return `<rect x="${cx - 18}" y="${cy - 6}" width="36" height="12" rx="1.5" fill="none" stroke="${stroke}" stroke-width="1.8"/>`;
  }
  if (kind === 'fuse') {
    return `<rect x="${cx - 14}" y="${cy - 6}" width="28" height="12" rx="1.5" fill="none" stroke="${stroke}" stroke-width="1.8"/>
      <line x1="${cx - 18}" y1="${cy}" x2="${cx + 18}" y2="${cy}" stroke="${stroke}" stroke-width="1.5"/>`;
  }
  if (kind === 'capacitor') {
    return `<line x1="${cx - 4}" y1="${cy - 10}" x2="${cx - 4}" y2="${cy + 10}" stroke="${stroke}" stroke-width="2"/>
      <line x1="${cx + 4}" y1="${cy - 10}" x2="${cx + 4}" y2="${cy + 10}" stroke="${stroke}" stroke-width="2"/>
      <line x1="${cx - 18}" y1="${cy}" x2="${cx - 4}" y2="${cy}" stroke="${stroke}" stroke-width="1.5"/>
      <line x1="${cx + 4}" y1="${cy}" x2="${cx + 18}" y2="${cy}" stroke="${stroke}" stroke-width="1.5"/>`;
  }
  if (kind === 'led' || kind === 'diode') {
    const fill = isActive && kind === 'led' ? pal.ledLit : 'none';
    const arrows =
      kind === 'led'
        ? `<line x1="${cx - 2}" y1="${cy - 11}" x2="${cx + 5}" y2="${cy - 17}" stroke="${stroke}" stroke-width="1.3"/>
           <line x1="${cx + 4}" y1="${cy - 9}" x2="${cx + 11}" y2="${cy - 15}" stroke="${stroke}" stroke-width="1.3"/>`
        : '';
    return `<polygon points="${cx - 10},${cy - 8} ${cx - 10},${cy + 8} ${cx + 8},${cy}" fill="${fill}" stroke="${stroke}" stroke-width="1.7"/>
      <line x1="${cx + 8}" y1="${cy - 8}" x2="${cx + 8}" y2="${cy + 8}" stroke="${stroke}" stroke-width="2"/>
      <line x1="${cx - 18}" y1="${cy}" x2="${cx - 10}" y2="${cy}" stroke="${stroke}" stroke-width="1.5"/>
      <line x1="${cx + 8}" y1="${cy}" x2="${cx + 18}" y2="${cy}" stroke="${stroke}" stroke-width="1.5"/>${arrows}`;
  }
  if (kind === 'nmos' || kind === 'npn') {
    const col = isActive ? pal.ledLit : stroke;
    return `<circle cx="${cx}" cy="${cy}" r="14" fill="none" stroke="${col}" stroke-width="1.5"/>
      <line x1="${cx - 6}" y1="${cy - 8}" x2="${cx - 6}" y2="${cy + 8}" stroke="${col}" stroke-width="2"/>
      <line x1="${cx - 18}" y1="${cy}" x2="${cx - 6}" y2="${cy}" stroke="${col}" stroke-width="1.5"/>
      <line x1="${cx - 2}" y1="${cy - 7}" x2="${cx + 12}" y2="${cy - 7}" stroke="${col}" stroke-width="1.5"/>
      <line x1="${cx - 2}" y1="${cy + 7}" x2="${cx + 12}" y2="${cy + 7}" stroke="${col}" stroke-width="1.5"/>
      <line x1="${cx - 2}" y1="${cy - 9}" x2="${cx - 2}" y2="${cy + 9}" stroke="${col}" stroke-width="1.5"/>`;
  }
  if (kind === 'switch-momentary') {
    const dy = isActive ? 0 : -7;
    return `<circle cx="${cx - 11}" cy="${cy}" r="2.5" fill="none" stroke="${stroke}" stroke-width="1.5"/>
      <circle cx="${cx + 11}" cy="${cy}" r="2.5" fill="none" stroke="${stroke}" stroke-width="1.5"/>
      <line x1="${cx - 9}" y1="${cy}" x2="${cx + 9}" y2="${cy + dy}" stroke="${isActive ? pal.ledLit : stroke}" stroke-width="2"/>`;
  }
  if (kind === 'testpoint') {
    return `<circle cx="${cx}" cy="${cy}" r="7" fill="none" stroke="${pal.accent}" stroke-width="1.8"/>
      <circle cx="${cx}" cy="${cy}" r="2.5" fill="${pal.accent}"/>`;
  }
  return `<rect x="${cx - 18}" y="${cy - 11}" width="36" height="22" rx="3" fill="none" stroke="${stroke}" stroke-width="1.6"/>`;
}

/**
 * Generates an Inkscape-safe, single-graph Auto-Schematic SVG directly from `ShieldDocument`
 * with optional live DC Multimeter voltage/current overlays and zero `<filter>` elements.
 */
export function renderAutoSchematicSvg(
  doc: ShieldDocument,
  board: BoardProfile,
  opts: SchematicRenderOptions = {}
): string {
  const pal = getSchemPalette(Boolean(opts.lightTheme));
  const dc = opts.dcReport || null;
  const netLabels = new Map(doc.nets.map((n) => [n.id, n.label]));
  const ownSupplies = new Set(doc.nets.filter((n) => n.ownSupply).map((n) => n.id));

  const userParts = doc.parts.filter(
    (p) => p.role !== 'base-header' && p.role !== 'mounting-hole' && p.role !== 'standoff' && p.role !== 'jumper'
  );

  // Collect base-board pins actively used by shield parts
  const activeBoardNetIds = new Set<string>();
  for (const part of userParts) {
    for (const nid of Object.values(part.padNets)) {
      if (nid) activeBoardNetIds.add(nid);
    }
  }
  const busNets = doc.nets
    .filter((n) => n.scope === 'board' && activeBoardNetIds.has(n.id))
    .sort((a, b) => a.id.localeCompare(b.id));

  // Group parts by patternInstanceId, plus standalone parts
  interface SchemGroup {
    readonly id: string;
    readonly title: string;
    readonly subtitle: string;
    readonly parts: ReadonlyArray<PlacedShieldPart>;
  }
  const groups: SchemGroup[] = [];
  const groupedPartIds = new Set<string>();

  for (const pat of doc.patterns) {
    const members = userParts.filter((p) => p.patternInstanceId === pat.id);
    if (members.length === 0) continue;
    for (const m of members) groupedPartIds.add(m.id);
    const pinStr = Object.values(pat.boundBoardPins).join(', ');
    groups.push({
      id: pat.id,
      title: `${pat.label} (${pat.patternId})`,
      subtitle: pinStr ? `MCU Pin: ${pinStr}` : 'Shield Sub-Circuit',
      parts: members
    });
  }

  const standalone = userParts.filter((p) => !groupedPartIds.has(p.id));
  if (standalone.length > 0) {
    groups.push({
      id: 'standalone',
      title: 'Discrete Parts & Module Breakouts',
      subtitle: `${standalone.length} component(s)`,
      parts: standalone
    });
  }

  const busX = 24;
  const busW = 196;
  const busH = Math.max(120, 48 + busNets.length * 28);

  const rightX = busX + busW + 34;
  const cardW = 166;
  const cardH = 88;
  const cols = 3;
  const gapX = 14;
  const gapY = 14;

  let curY = 50;
  const groupElems: string[] = [];

  if (groups.length === 0) {
    groupElems.push(
      `<rect x="${rightX}" y="${curY}" width="420" height="90" rx="8" fill="${pal.cardBg}" stroke="${pal.cardBorder}" stroke-dasharray="5,4"/>
       <text x="${rightX + 210}" y="${curY + 48}" text-anchor="middle" font-family="sans-serif" font-size="13" fill="${pal.muted}">Add a Circuit Pattern, Module, or Part to generate the live schematic.</text>`
    );
    curY += 110;
  }

  for (const grp of groups) {
    const rowCount = Math.ceil(grp.parts.length / cols);
    const boxW = Math.min(cols, Math.max(1, grp.parts.length)) * (cardW + gapX) + 18;
    const boxH = 38 + rowCount * (cardH + gapY);

    groupElems.push(
      `<g data-schem-group="${esc(grp.id)}">
        <rect x="${rightX}" y="${curY}" width="${Math.max(360, boxW)}" height="${boxH}" rx="8" fill="${pal.cardBg}" stroke="${pal.cardBorder}" stroke-width="1.2" stroke-dasharray="5,3"/>
        <text x="${rightX + 12}" y="${curY + 19}" font-family="sans-serif" font-size="12" font-weight="700" fill="${pal.ink}">${esc(grp.title)}</text>
        <text x="${rightX + 12}" y="${curY + 32}" font-family="monospace" font-size="10" fill="${pal.muted}">${esc(grp.subtitle)}</text>`
    );

    grp.parts.forEach((part, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const px = rightX + 14 + col * (cardW + gapX);
      const py = curY + 40 + row * (cardH + gapY);
      const cx = px + cardW / 2;
      const cy = py + 42;
      const pState = dc?.parts.get(part.id);
      const selected = opts.selectedPartId === part.id;

      // Pin stubs left & right
      const padEntries = Object.entries(part.padNets);
      const leftPins = padEntries.filter((_, i) => i % 2 === 0);
      const rightPins = padEntries.filter((_, i) => i % 2 === 1);

      const pinElems: string[] = [];
      leftPins.forEach(([padId, netId], i) => {
        const yOff = cy + (i - (leftPins.length - 1) / 2) * 16;
        const colNet = netColor(netId, pal, ownSupplies);
        const lbl = netLabels.get(netId) || netId || 'NC';
        const vStr = dc?.nets.get(netId) ? ` ${dc.nets.get(netId)!.voltageV.toFixed(2)}V` : '';
        pinElems.push(
          `<line x1="${px + 6}" y1="${yOff}" x2="${cx - 18}" y2="${yOff}" stroke="${colNet}" stroke-width="1.4"/>
           <text x="${px + 8}" y="${yOff - 3}" font-family="monospace" font-size="8.5" fill="${colNet}">${esc(padId)}:${esc(lbl.slice(0, 8))}${esc(vStr)}</text>`
        );
      });
      rightPins.forEach(([padId, netId], i) => {
        const yOff = cy + (i - (rightPins.length - 1) / 2) * 16;
        const colNet = netColor(netId, pal, ownSupplies);
        const lbl = netLabels.get(netId) || netId || 'NC';
        const vStr = dc?.nets.get(netId) ? ` ${dc.nets.get(netId)!.voltageV.toFixed(2)}V` : '';
        pinElems.push(
          `<line x1="${cx + 18}" y1="${yOff}" x2="${px + cardW - 6}" y2="${yOff}" stroke="${colNet}" stroke-width="1.4"/>
           <text x="${px + cardW - 8}" y="${yOff - 3}" text-anchor="end" font-family="monospace" font-size="8.5" fill="${colNet}">${esc(lbl.slice(0, 8))}${esc(vStr)}:${esc(padId)}</text>`
        );
      });

      const dcTag = pState
        ? `<text x="${cx}" y="${py + cardH - 6}" text-anchor="middle" font-family="monospace" font-size="9" font-weight="700" fill="${pState.active ? pal.ledLit : pal.muted}">${esc(pState.summary)}</text>`
        : '';

      groupElems.push(
        `<g data-schem-part="${esc(part.id)}">
          <rect x="${px}" y="${py}" width="${cardW}" height="${cardH}" rx="6" fill="${pal.bg}" stroke="${selected ? pal.accent : pal.cardBorder}" stroke-width="${selected ? '2' : '1'}"/>
          <text x="${px + 8}" y="${py + 14}" font-family="monospace" font-size="10.5" font-weight="700" fill="${pal.ink}">${esc(part.refDes)}</text>
          <text x="${px + cardW - 8}" y="${py + 14}" text-anchor="end" font-family="sans-serif" font-size="9.5" fill="${pal.muted}">${esc(part.valueLabel.slice(0, 14))}</text>
          ${drawSymbolSvg(part, cx, cy, pal, Boolean(pState?.active))}
          ${pinElems.join('')}
          ${dcTag}
        </g>`
      );
    });

    groupElems.push('</g>');
    curY += boxH + 18;
  }

  // Left Base-Board MCU Header Bus
  const busRows = busNets
    .map((net, idx) => {
      const y = 84 + idx * 28;
      const col = netColor(net.id, pal, ownSupplies);
      const nr = dc?.nets.get(net.id);
      const valTxt = nr
        ? `${nr.voltageV.toFixed(2)}V${nr.adcCount !== undefined ? ` (${nr.adcCount})` : ''}`
        : net.kind.toUpperCase();
      return `<g data-schem-net="${esc(net.id)}">
        <line x1="${busX + busW}" y1="${y}" x2="${busX + busW + 20}" y2="${y}" stroke="${col}" stroke-width="1.8"/>
        <circle cx="${busX + busW}" cy="${y}" r="3" fill="${col}"/>
        <text x="${busX + 10}" y="${y + 4}" font-family="monospace" font-size="10.5" font-weight="700" fill="${col}">${esc(net.label)}</text>
        <text x="${busX + busW - 8}" y="${y + 4}" text-anchor="end" font-family="monospace" font-size="9.5" fill="${pal.ink}">${esc(valTxt)}</text>
      </g>`;
    })
    .join('\n');

  const totalW = rightX + Math.max(460, cols * (cardW + gapX) + 36);
  const totalH = Math.max(busH + 80, curY + 24);
  const title = `Auto-Schematic — ${board.shortName} Shield (${userParts.length} Parts · Single-Graph Sync)`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW} ${totalH}" width="100%" height="100%" class="shield-schem-svg" role="img" aria-label="${esc(title)}">
  <title>${esc(title)}</title>
  <rect x="0" y="0" width="${totalW}" height="${totalH}" fill="${pal.bg}"/>
  <text x="24" y="28" font-family="sans-serif" font-size="14" font-weight="700" fill="${pal.ink}">${esc(title)}</text>
  <g id="schem-base-bus">
    <rect x="${busX}" y="50" width="${busW}" height="${busH}" rx="8" fill="${pal.cardBg}" stroke="${pal.accent}" stroke-width="1.5"/>
    <text x="${busX + 10}" y="68" font-family="sans-serif" font-size="11.5" font-weight="700" fill="${pal.accent}">${esc(board.shortName)} Headers</text>
    ${busRows}
  </g>
  ${groupElems.join('\n')}
</svg>`;
}
