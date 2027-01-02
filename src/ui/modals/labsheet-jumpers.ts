// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The jumper wires of a design for the lab sheet: how many of each kind (male or female at the ends, Grove) and in which colors
import { carrierOf } from '../../boards';
import { getCompDef } from '../../core/hardware';
import { html, type Html } from '../../core/html';
import { t } from '../../i18n/index';
import type { BoardProfile, ComponentDef, Design } from '../../types';
import type { CanvasDrawing } from '../workbench/canvas-drawing';
import type { BomLine } from './labsheet-supply';
import { listJumperPins } from './labsheet-wires';

interface WireColor {
  readonly key: string;
  readonly dot: string;
  readonly i18n: string;
}

export interface JumperCount {
  /** Male–female, male–male and female–female jumpers, and Grove cables. */
  readonly mf: number;
  readonly mm: number;
  readonly ff: number;
  readonly grove: number;
  /** The most frequent color first. */
  readonly colors: ReadonlyArray<WireColor & { readonly count: number }>;
}

/** The colors a box of jumpers has, and the colors of the drawing that come closest. */
const WIRE_COLORS: ReadonlyArray<WireColor & { readonly shades: ReadonlyArray<string> }> = [
  { key: 'red', dot: '#ef4444', i18n: 'print.wireColorRed', shades: ['#ef4444', '#dc2626', '#f43f5e'] },
  { key: 'orange', dot: '#f97316', i18n: 'print.wireColorOrange', shades: ['#f97316', '#fb923c', '#ea580c'] },
  { key: 'dark', dot: '#334155', i18n: 'print.wireColorDark', shades: ['#334155', '#475569', '#64748b', '#1e293b', '#78350f', '#0f172a'] },
  { key: 'yellow', dot: '#eab308', i18n: 'print.wireColorYellow', shades: ['#eab308', '#facc15', '#fbbf24', '#ca8a04'] },
  { key: 'green', dot: '#10b981', i18n: 'print.wireColorGreen', shades: ['#10b981', '#22c55e', '#16a34a', '#34d399'] }
];
const OTHER_COLOR: WireColor = { key: 'blue', dot: '#0ea5e9', i18n: 'print.wireColorBlue' };

function countColors(wires: ReadonlyArray<string | undefined>): JumperCount['colors'] {
  const counts = new Map<WireColor, number>();
  for (const hex of wires) {
    const color = WIRE_COLORS.find(({ shades }) => shades.includes((hex ?? '').toLowerCase())) ?? OTHER_COLOR;
    counts.set(color, (counts.get(color) ?? 0) + 1);
  }
  return [...counts].map(([{ key, dot, i18n }, count]) => ({ key, dot, i18n, count })).sort((a, b) => b.count - a.count);
}

const hasFemaleSocket = (def: ComponentDef): boolean => Boolean(def.protoArea) || def.id === 'sg90-180' || def.id === 'sg90-360';

export function countJumpers(design: Design, board: BoardProfile, { rails, feeders }: CanvasDrawing): JumperCount {
  const hasCarrier = Boolean(carrierOf(design));
  // A board without sockets and without a breadboard has pins: a module with pins needs a jumper that is female at both ends
  const boardHasPins = !board.capabilities.hasDipSwitches && !hasCarrier;
  const count = { mf: 0, mm: 0, ff: 0, grove: 0 };
  const wires: Array<string | undefined> = [];

  // Between the board and the supply rails of a breadboard, and from rail to rail, both ends are male
  const railWires = [
    ...(hasCarrier ? feeders.map((feeder) => feeder.color) : []),
    ...rails.flatMap((rail) => [rail.color, ...rail.bridges.map(() => rail.color)])
  ];
  count.mm += railWires.length;
  wires.push(...railWires);

  for (const inst of design.active) {
    const def = getCompDef(inst.compId);
    if (!def || def.onboardWirelessSlot || (!def.pins.length && def.requiresDriver)) continue;
    if (def.id === 'cardkb') {
      count.grove++;
      continue;
    }
    const colors = listJumperPins(def).map((pin) => pin.color);
    const kind = hasFemaleSocket(def) ? (boardHasPins ? 'mf' : 'mm') : (boardHasPins ? 'ff' : 'mf');
    count[kind] += colors.length;
    wires.push(...colors);
  }
  return { ...count, colors: countColors(wires) };
}

/** The lines of the parts list. A kind nobody needs has none. */
export function listJumperLines({ mf, mm, ff, grove }: JumperCount): BomLine[] {
  const lines: BomLine[] = [
    { qty: mf, name: t('print.bomJumperMf'), spec: t('print.bomJumperMfSpec'), source: t('print.bomJumperMfNote'), isWire: true },
    { qty: mm, name: t('print.bomJumperMm'), spec: t('print.bomJumperMmSpec'), source: t('print.bomJumperMmNote'), isWire: true },
    { qty: ff, name: t('print.bomJumperFf'), spec: t('print.bomJumperFfSpec'), source: t('print.bomJumperFfNote'), isWire: true },
    { qty: grove, name: t('print.bomGrove'), spec: t('print.bomGroveSpec'), source: t('print.bomGroveNote'), isWire: true }
  ];
  return lines.filter((line) => line.qty > 0);
}

const totalOf = ({ mf, mm, ff }: JumperCount): number => mf + mm + ff;
/** "3 M–F", "2 M–M" */
const kindsOf = ({ mf, mm, ff }: JumperCount): string[] =>
  ([[mf, 'M–F'], [mm, 'M–M'], [ff, 'F–F']] as const).filter(([qty]) => qty > 0).map(([qty, ends]) => `${qty} ${ends}`);

/** All wires in short, for the head of the sheet: "5× (3 M–F, 2 M–M) + 1 Grove" */
export function jumperTotalText(count: JumperCount): string {
  const total = totalOf(count);
  if (!total) return count.grove ? `${count.grove}× Grove` : '0×';
  return `${total}× (${kindsOf(count).join(', ')})${count.grove ? ` + ${count.grove} Grove` : ''}`;
}

export function buildJumperBarHtml(count: JumperCount): Html {
  const total = totalOf(count);
  const grove = count.grove > 0 && t('print.jumperGroveTag', { grove: count.grove });
  const split = [kindsOf(count).join(' • '), grove].filter(Boolean).join(' ');
  return html`
    <div class="print-jumper-bar">
      <div class="print-jumper-head">
        <strong>🔌 ${total > 0 ? t('print.jumperSummary', { total }) : t('print.jumperNone')}</strong>
        ${split && html`<span class="print-jumper-split">${split}</span>`}
      </div>
      ${count.colors.length > 0 && html`<div class="print-wire-colors">${count.colors.map((c) => html`
        <span class="print-color-chip">
          <span class="pin-dot" style="background:${c.dot}"></span>
          <strong>${c.count}×</strong> ${t(c.i18n)}
        </span>`)}</div>`}
    </div>`;
}
