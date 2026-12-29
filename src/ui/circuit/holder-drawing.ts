// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Dimensioned drawing of a battery holder: from above and from its end, true to scale, one letter per measure
import { html, type Html } from '../../core/html';
import { CELL_SHAPES } from '../../core/shield/battery-holder';
import { t } from '../../i18n/index';
import type { BatteryHolder, HolderSide, PointUm } from '../../types';
import { formatMm, HOLDER_LETTERS, holderSizeText, type HolderMeasureId } from '../../core/shield/holder-text';

/** Largest space for the view from above, and the room around it. */
const MAX_W = 220;
const MAX_H = 150;
const LEVEL = 20;
const EDGE = 12;
const LEAD = 22;
/** Pixels per mm at most, so a single AAA cell does not fill the card. */
const MAX_SCALE = 3.6;

interface Frame {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** Pixels per mm. */
  readonly s: number;
}

const f = (n: number): string => n.toFixed(1);
const line = (x1: number, y1: number, x2: number, y2: number, cls: string): Html =>
  html`<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" class="${cls}"/>`;

function label(id: HolderMeasureId, mm: number | null, x: number, y: number, turned = false): Html {
  const text = html`<tspan class="hd-letter">${HOLDER_LETTERS[id]}</tspan> ${mm === null ? '?' : formatMm(mm)}`;
  const turn = turned ? html` transform="rotate(-90 ${f(x)} ${f(y)})"` : '';
  return html`<text x="${f(x)}" y="${f(y)}" text-anchor="middle" class="hd-text${mm === null ? ' is-missing' : ''}"${turn}>${text}</text>`;
}

/** Dimension line between two points of the drawing with short end marks and thin lines back to what it measures. */
function acrossDim(id: HolderMeasureId, mm: number, x1: number, x2: number, fromY: number, y: number): Html {
  const ends = [x1, x2].map((x) => [line(x, fromY, x, y + (y > fromY ? 3 : -3), 'hd-help'), line(x - 2.5, y + 2.5, x + 2.5, y - 2.5, 'hd-dim')]);
  return html`${ends}${line(x1, y, x2, y, 'hd-dim')}${label(id, mm, (x1 + x2) / 2, y - 4)}`;
}

function downDim(id: HolderMeasureId, mm: number, y1: number, y2: number, fromX: number, x: number): Html {
  const ends = [y1, y2].map((y) => [line(fromX, y, x + (x > fromX ? 3 : -3), y, 'hd-help'), line(x - 2.5, y + 2.5, x + 2.5, y - 2.5, 'hd-dim')]);
  return html`${ends}${line(x, y1, x, y2, 'hd-dim')}${label(id, mm, x - 4, (y1 + y2) / 2, true)}`;
}

/** Cells of the upper layer from above; every second one lies the other way round, as in a pack in series. */
function cellsFromAbove(h: BatteryHolder, a: Frame): Html[] {
  const shape = CELL_SHAPES[h.cell];
  const { columns, inLine } = h.layout;
  const pitch = a.h / columns;
  const w = Math.min(shape.widthMm * a.s, pitch - 1);
  const l = Math.min(shape.lengthMm * a.s, (a.w - 4) / inLine);
  const inLayer = Math.min(h.cells, columns * inLine);
  return Array.from({ length: inLayer }, (_, i) => {
    const col = Math.floor(i / inLine);
    const x = a.x + a.w / 2 + ((i % inLine) - inLine / 2) * l;
    const y = a.y + pitch * (col + 0.5) - w / 2;
    const plusX = col % 2 === 0 ? x + l - 9 : x + 9;
    const minusX = col % 2 === 0 ? x + 9 : x + l - 9;
    const signs = w >= 9 ? html`<text x="${f(plusX)}" y="${f(y + w / 2 + 4)}" text-anchor="middle" class="hd-pole">+</text><text x="${f(minusX)}" y="${f(y + w / 2 + 4)}" text-anchor="middle" class="hd-pole">−</text>` : '';
    return html`<rect x="${f(x + 0.5)}" y="${f(y)}" width="${f(l - 1)}" height="${f(w)}" rx="${h.cell === '9V' ? 2 : 3}" class="hd-cell"/>${signs}`;
  });
}

const px = (a: Frame, p: PointUm): readonly [number, number] => [a.x + (p.xUm / 1000) * a.s, a.y + (p.yUm / 1000) * a.s];

function circles(h: BatteryHolder, a: Frame): Html[] {
  const { holes, pins } = h;
  const numbered = holes?.pattern === 'free';
  const drilled = (holes?.at ?? []).map((p, i) => {
    const [x, y] = px(a, p);
    const r = (((holes?.diameter?.mm ?? 0) / 2) * a.s);
    const sink = holes?.countersink ? html`<circle cx="${f(x)}" cy="${f(y)}" r="${f((holes.countersink.mm / 2) * a.s)}" class="hd-sink"/>` : '';
    const n = numbered ? html`<text x="${f(x - r - 4)}" y="${f(y - r + 2)}" text-anchor="end" class="hd-text">${i + 1}</text>` : '';
    return html`${sink}<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" class="hd-hole"/>${line(x - r - 3, y, x + r + 3, y, 'hd-axis')}${line(x, y - r - 3, x, y + r + 3, 'hd-axis')}${n}`;
  });
  const soldered = (h.connection === 'pins' ? pins?.at ?? [] : []).map((p, i) => {
    const [x, y] = px(a, p);
    return html`<circle cx="${f(x)}" cy="${f(y)}" r="3" class="hd-pin"/><text x="${f(x + 6)}" y="${f(y - 4)}" class="hd-text">${i === 0 ? '+' : '−'}</text>`;
  });
  return [...drilled, ...soldered];
}

/** Two short wires on the side of the connection; plus is above or on the left, as on the Shield. */
function leads(side: HolderSide, a: Frame): Html[] {
  const [cx, cy] = [a.x + a.w / 2, a.y + a.h / 2];
  return ([[-5, 'hd-plus'], [5, 'hd-minus']] as const)
    .map(([d, cls]) => {
      if (side === 'left') return line(a.x, cy + d, a.x - LEAD, cy + d, cls);
      if (side === 'right') return line(a.x + a.w, cy + d, a.x + a.w + LEAD, cy + d, cls);
      return side === 'top' ? line(cx + d, a.y, cx + d, a.y - LEAD, cls) : line(cx + d, a.y + a.h, cx + d, a.y + a.h + LEAD, cls);
    });
}

/** Where the holes are measured: D, F and G beside the holder, E at the first hole. A missing D is a question, never a guess. */
function holeDims(h: BatteryHolder, a: Frame, below: 1 | -1, right: 1 | -1): Html | null {
  const { holes } = h;
  if (!holes || holes.pattern === 'free') return holes?.diameter && holes.at.length > 0 ? diameterLabel(h, a) : null;
  const [cx, cy] = [a.x + a.w / 2, a.y + a.h / 2];
  if (holes.at.length === 0) {
    const isCross = holes.pattern === 'cross';
    const axis = isCross ? line(cx, a.y + 4, cx, a.y + a.h - 4, 'hd-axis') : line(a.x + 4, cy, a.x + a.w - 4, cy, 'hd-axis');
    return holes.distance ? axis : html`${axis}${label('distance', null, cx, cy - 5)}`;
  }
  const at = holes.at.map((p) => px(a, p));
  const rowY = (below > 0 ? a.y + a.h : a.y) + below * LEVEL;
  const colX = (right > 0 ? a.x + a.w : a.x) + right * LEVEL;
  const first = at[0];
  const last = at[at.length - 1];
  const out: Html[] = [];
  if (holes.edge && first[0] - a.x > 1) out.push(acrossDim('edge', holes.edge.mm, a.x, first[0], first[1], rowY));
  if (holes.pattern === 'cross') out.push(downDim('distance', holes.distance!.mm, first[1], last[1], first[0], colX));
  else out.push(acrossDim('distance', holes.distance!.mm, first[0], last[0], first[1], rowY));
  if (holes.pattern === 'rect') out.push(downDim('across', holes.across!.mm, first[1], last[1], right > 0 ? last[0] : first[0], colX));
  return html`${out}${diameterLabel(h, a)}`;
}

function diameterLabel(h: BatteryHolder, a: Frame): Html {
  const holes = h.holes!;
  const [x, y] = px(a, holes.at[0]);
  const r = (holes.diameter!.mm / 2) * a.s;
  const toRight = x + r + 60 < a.x + a.w;
  const lx = toRight ? x + r + 26 : x - r - 26;
  return html`${line(x + (toRight ? r : -r) * 0.7, y - r * 0.7, lx + (toRight ? -16 : 16), y - r - 5, 'hd-dim')}${label('diameter', holes.diameter!.mm, lx, y - r - 5)}`;
}

/** The holder seen from its end: how many cells lie side by side and in how many layers, and the height that counts. */
function endView(h: BatteryHolder, x: number, y: number, s: number): Html {
  const shape = CELL_SHAPES[h.cell];
  const { columns, layers, inLine } = h.layout;
  const [w, height] = [h.width.mm * s, h.height.mm * s];
  const pitch = w / columns;
  const cw = Math.min(shape.widthMm * s, pitch - 0.6);
  const ch = Math.min(shape.heightMm * s, height / layers);
  const perLayer = Math.ceil(h.cells / inLine / layers);
  const cells = Array.from({ length: Math.ceil(h.cells / inLine) }, (_, i) => {
    const layer = Math.floor(i / perLayer);
    const cx = x + pitch * ((i % perLayer) + 0.5);
    const top = layer === 0 ? y : y + height - ch;
    return h.cell === '9V'
      ? html`<rect x="${f(cx - cw / 2)}" y="${f(top)}" width="${f(cw)}" height="${f(ch)}" rx="1.5" class="hd-cell"/>`
      : html`<circle cx="${f(cx)}" cy="${f(top + ch / 2)}" r="${f(Math.min(cw, ch) / 2)}" class="hd-cell"/>`;
  });
  const plate = layers === 1 ? Math.max(1.5, height - ch) : 2;
  const plateY = layers === 1 ? y + height - plate : y + (height - plate) / 2;
  return html`${cells}<rect x="${f(x)}" y="${f(plateY)}" width="${f(w)}" height="${f(plate)}" class="hd-tray"/>${downDim('height', h.height.mm, y, y + height, x, x - 14)}`;
}

/** The drawing as one SVG. Colours come from the style sheet, so it follows the theme. */
export function renderHolderDrawing(holder: BatteryHolder): Html {
  // Soldered on its pins, a holder needs no screws
  const h = holder.mount === 'soldered' ? { ...holder, holes: null } : holder;
  const s = Math.min(MAX_W / h.length.mm, MAX_H / h.width.mm, MAX_SCALE);
  const [w, height] = [h.length.mm * s, h.width.mm * s];
  // Dimensions keep away from the wires: the holes are measured below and on the right, unless the wires leave there
  const below = h.exit === 'bottom' ? -1 : 1;
  const right = h.exit === 'right' ? -1 : 1;
  const hasSide = h.holes?.pattern === 'cross' || h.holes?.pattern === 'rect';
  const side = EDGE + 2 * LEVEL;
  const width = MAX_W + 2 * side;

  // A lies opposite the holes and B on the left; a second dimension on the same side goes one step further out
  const aLevel = h.exit === 'top' || h.exit === 'bottom' ? 2 : 1;
  const aBelow = h.exit === 'top';
  const steps = { above: aBelow ? 0 : aLevel, below: aBelow ? aLevel : Number(below > 0 && Boolean(h.holes?.at.length)) };
  const room = (levels: number, exit: HolderSide): number => EDGE + Math.max(levels * LEVEL, h.exit === exit ? LEAD : 0);
  const a: Frame = { x: side + (MAX_W - w) / 2, y: room(steps.above, 'top') + 4, w, h: height, s };
  const lengthY = aBelow ? a.y + a.h + aLevel * LEVEL : a.y - aLevel * LEVEL;
  const bRight = h.exit === 'left';
  const bLevel = hasSide && (bRight ? 1 : -1) === right ? 2 : 1;
  const widthX = bRight ? a.x + a.w + bLevel * LEVEL : a.x - bLevel * LEVEL;

  const showsLeads = h.connection !== 'pins';
  const endY = a.y + a.h + room(steps.below, 'bottom') + 4;
  const endW = h.width.mm * s;
  const showsOrigin = h.holes?.pattern === 'free' || h.connection === 'pins';
  const origin = showsOrigin
    ? html`<circle cx="${f(a.x)}" cy="${f(a.y)}" r="2.6" class="hd-origin"/><text x="${f(a.x - 5)}" y="${f(a.y - 5)}" text-anchor="end" class="hd-text">0</text>`
    : '';
  return html`
    <svg viewBox="0 0 ${f(width)} ${f(endY + h.height.mm * s + EDGE)}" class="holder-drawing" role="img" aria-label="${t('holder.drawing', { size: holderSizeText(h) })}">
      ${showsLeads ? leads(h.exit, a) : ''}
      <rect x="${f(a.x)}" y="${f(a.y)}" width="${f(w)}" height="${f(height)}" rx="3" class="hd-tray"/>
      ${cellsFromAbove(h, a)}
      ${acrossDim('length', h.length.mm, a.x, a.x + a.w, aBelow ? a.y + a.h : a.y, lengthY)}
      ${downDim('width', h.width.mm, a.y, a.y + a.h, bRight ? a.x + a.w : a.x, widthX)}
      ${circles(h, a)}
      ${holeDims(h, a, below, right)}
      ${origin}
      ${endView(h, a.x + (a.w - endW) / 2, endY, s)}
    </svg>`;
}
