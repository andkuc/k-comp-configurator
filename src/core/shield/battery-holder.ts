// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Battery holder (#165): entered values, data sheet and rule become one holder whose measures know their source (100% DOM-Free)
//
// Measured beats data sheet, data sheet beats rule. Only entered values are stored in the part, so a better rule or preset
// reaches old projects too. Holes have no rule: without a measure or a data sheet there are none, never a suggestion.
import { HOLDER_PRESETS } from '../../catalog/holder-catalog';
import type {
  BatteryHolder,
  CellSize,
  CircuitPartInstance,
  HolderConnection,
  HolderGap,
  HolderHolePattern,
  HolderHoles,
  HolderLayout,
  HolderMount,
  HolderPointMm,
  HolderPreset,
  HolderSide,
  HolderValue,
  IntUm,
  PointUm
} from '../../types';
import { readBatteryParams } from '../power';

type Params = CircuitPartInstance['params'];

/** Largest size of a cell by IEC 60086-2 (LR6, LR03, 6LR61), and the rule for the holder around it. */
interface CellShape {
  readonly lengthMm: number;
  readonly widthMm: number;
  readonly heightMm: number;
  /** Rule: spring and walls along the cell; width per column and once per holder. */
  readonly extraLengthMm: number;
  readonly columnMm: number;
  readonly extraWidthMm: number;
  /** Rule: height with cells for one and for two layers. */
  readonly heightsMm: readonly [number, number];
}

/** The rules come from the holders of docs/BATTERY_POWER_CONCEPT.md §2.3; the tests hold them against each of them. */
export const CELL_SHAPES: Readonly<Record<CellSize, CellShape>> = {
  AA: { lengthMm: 50.5, widthMm: 14.5, heightMm: 14.5, extraLengthMm: 7.5, columnMm: 15.4, extraWidthMm: 1.7, heightsMm: [16, 29] },
  AAA: { lengthMm: 44.5, widthMm: 10.5, heightMm: 10.5, extraLengthMm: 7.5, columnMm: 12.4, extraWidthMm: 0.4, heightsMm: [13, 22] },
  '9V': { lengthMm: 48.5, widthMm: 26.5, heightMm: 17.5, extraLengthMm: 5.5, columnMm: 27, extraWidthMm: 3, heightsMm: [20.5, 38] }
};

/** Floor below the cells. Data sheets give the height of the empty tray, and round cells often stand out of it. */
const FLOOR_MM = 1.5;
export const MAX_HOLDER_HOLES = 6;

/** What the user entered. A key that is missing was not entered. */
export interface HolderEntries {
  readonly holderMount?: Exclude<HolderMount, 'beside'>;
  readonly holderPreset?: string;
  /** Columns × layers, and × 2 for cells one behind the other: `3x2`, `2x1x2`. */
  readonly holderLayout?: string;
  readonly holderLengthMm?: number;
  readonly holderWidthMm?: number;
  readonly holderHeightMm?: number;
  readonly holderHoles?: HolderHolePattern | 'none';
  readonly holderHoleMm?: number;
  readonly holderCountersinkMm?: number;
  /** Centre to centre, or between the inner edges with `holderHoleSpan: 'inner'`. */
  readonly holderHoleDistMm?: number;
  readonly holderHoleAcrossMm?: number;
  readonly holderHoleSpan?: 'inner';
  readonly holderHoleEdgeMm?: number;
  /** `x,y;x,y` from the left and the upper edge. */
  readonly holderHolePoints?: string;
  readonly holderConnection?: HolderConnection;
  readonly holderExit?: HolderSide;
  /** `x,y;x,y`, plus first. */
  readonly holderPinPoints?: string;
  readonly holderPinDrillMm?: number;
}
export type HolderKey = keyof HolderEntries;

type Reader = (raw: unknown) => number | string | undefined;

const oneOf = (...choices: ReadonlyArray<string>): Reader => (raw) => choices.find((c) => c === raw);
/** `mmToUm` lives in a module that needs the footprints, and those need this one. */
export const holderUm = (mm: number): IntUm => Math.round(mm * 1000);
const round3 = (mm: number): number => Math.round(mm * 1000) / 1000;

/** A length outside the range counts as not entered; nothing is bent into shape behind the user's back. */
const length = (min: number, max: number): Reader => (raw) => {
  const mm = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
  return mm >= min && mm <= max ? round3(mm) : undefined;
};

/** `null` as soon as one point cannot be read. */
export function parseHolderPoints(raw: unknown, max = MAX_HOLDER_HOLES): HolderPointMm[] | null {
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  const points = raw.split(';').map((pair) => pair.split(',').map((n) => (n.trim() === '' ? NaN : Number(n))));
  const good = points.length <= max && points.every((p) => p.length === 2 && p.every((mm) => mm >= 0 && mm <= 300));
  return good ? points.map(([x, y]) => [round3(x), round3(y)] as const) : null;
}

export const formatHolderPoints = (points: ReadonlyArray<HolderPointMm>): string => points.map((p) => p.join(',')).join(';');

const pointList = (min: number, max: number): Reader => (raw) => {
  const points = parseHolderPoints(raw, max);
  return points && points.length >= min ? formatHolderPoints(points) : undefined;
};

/** What a measure may be, in mm. The fields of the measuring card show the same limits. */
export const HOLDER_RANGES = {
  holderLengthMm: [5, 300],
  holderWidthMm: [5, 300],
  holderHeightMm: [5, 100],
  holderHoleMm: [0.5, 10],
  holderCountersinkMm: [1, 20],
  holderHoleDistMm: [0.5, 300],
  holderHoleAcrossMm: [0.5, 300],
  holderHoleEdgeMm: [0, 300],
  holderPinDrillMm: [0.5, 5]
} as const satisfies Partial<Record<HolderKey, readonly [min: number, max: number]>>;
export type HolderMeasure = keyof typeof HOLDER_RANGES;

const READERS: Readonly<Record<HolderKey, Reader>> = {
  holderMount: oneOf('screwed', 'taped', 'soldered'),
  holderPreset: (raw) => (typeof raw === 'string' && /^[a-z0-9][a-z0-9-]{1,63}$/.test(raw) ? raw : undefined),
  holderLayout: (raw) => (typeof raw === 'string' && parseLayout(raw) ? raw : undefined),
  holderLengthMm: length(...HOLDER_RANGES.holderLengthMm),
  holderWidthMm: length(...HOLDER_RANGES.holderWidthMm),
  holderHeightMm: length(...HOLDER_RANGES.holderHeightMm),
  holderHoles: oneOf('none', 'row', 'cross', 'rect', 'free'),
  holderHoleMm: length(...HOLDER_RANGES.holderHoleMm),
  holderCountersinkMm: length(...HOLDER_RANGES.holderCountersinkMm),
  holderHoleDistMm: length(...HOLDER_RANGES.holderHoleDistMm),
  holderHoleAcrossMm: length(...HOLDER_RANGES.holderHoleAcrossMm),
  holderHoleSpan: oneOf('inner'),
  holderHoleEdgeMm: length(...HOLDER_RANGES.holderHoleEdgeMm),
  holderHolePoints: pointList(1, MAX_HOLDER_HOLES),
  holderConnection: oneOf('wires', 'studs', 'plug', 'pins'),
  holderExit: oneOf('left', 'right', 'top', 'bottom'),
  holderPinPoints: pointList(2, 2),
  holderPinDrillMm: length(...HOLDER_RANGES.holderPinDrillMm)
};
export const HOLDER_KEYS = Object.keys(READERS) as ReadonlyArray<HolderKey>;

export function readHolderEntries(params: Params): HolderEntries {
  const read = HOLDER_KEYS.map((key) => [key, Object.hasOwn(params, key) ? READERS[key](params[key]) : undefined] as const);
  return Object.fromEntries(read.filter(([, value]) => value !== undefined)) as HolderEntries;
}

function parseLayout(raw: string): HolderLayout | null {
  const m = /^(\d{1,2})x([12])(?:x(2))?$/.exec(raw);
  return m && Number(m[1]) > 0 ? { columns: Number(m[1]), layers: Number(m[2]), inLine: m[3] ? 2 : 1 } : null;
}

export const formatLayout = (l: HolderLayout): string => `${l.columns}x${l.layers}${l.inLine === 2 ? 'x2' : ''}`;

/** Arrangements for a pack without a spare column. The first one is what shops sell: up to four side by side, more in two layers. */
export function holderLayoutsFor(cell: CellSize, cells: number): HolderLayout[] {
  if (cell === '9V' || cells === 1) return [{ columns: 1, layers: 1, inLine: 1 }];
  const all = [1, 2].flatMap((inLine) => [1, 2].map((layers) => ({ columns: Math.ceil(cells / (layers * inLine)), layers, inLine })));
  const possible = all.filter((l) => l.layers * l.inLine <= cells);
  const usual = cells > 4 ? 2 : 1;
  return possible.sort((a, b) => a.inLine - b.inLine || Math.abs(a.layers - usual) - Math.abs(b.layers - usual));
}

/** Outline that follows from the cells alone. */
export function ruleOutlineMm(cell: CellSize, { columns, layers, inLine }: HolderLayout): { length: number; width: number; height: number } {
  const s = CELL_SHAPES[cell];
  return {
    length: round3(s.lengthMm * inLine + s.extraLengthMm),
    width: round3(s.columnMm * columns + s.extraWidthMm),
    height: s.heightsMm[layers === 2 ? 1 : 0]
  };
}

const measured = (mm: number | undefined): HolderValue | null => (mm === undefined ? null : { mm, source: 'measured' });
const fromSheet = (mm: number | undefined): HolderValue | null => (mm === undefined ? null : { mm, source: 'datasheet' });
const computed = (mm: number): HolderValue => ({ mm: round3(mm), source: 'computed' });

/** The height that counts for everything above the holder: with the cells in it. */
function heightWithCells(entries: HolderEntries, preset: HolderPreset | null, cell: CellSize, layout: HolderLayout): HolderValue {
  const own = measured(entries.holderHeightMm);
  if (own) return own;
  if (!preset) return computed(ruleOutlineMm(cell, layout).height);
  const cellsMm = CELL_SHAPES[cell].heightMm * layout.layers + (layout.layers === 1 ? FLOOR_MM : 0);
  return preset.trayHeightMm >= cellsMm ? { mm: preset.trayHeightMm, source: 'datasheet' } : computed(cellsMm);
}

/** Hole positions in µm from the left and upper edge. Distances are kept exactly; only halves of odd sums are rounded. */
function placeHoles(h: Omit<HolderHoles, 'at'>, points: ReadonlyArray<HolderPointMm> | null, widthMm: number): PointUm[] {
  if (h.pattern === 'free') return (points ?? []).map(([x, y]) => ({ xUm: holderUm(x), yUm: holderUm(y) }));
  if (!h.distance || !h.edge || (h.pattern === 'rect' && !h.across)) return [];
  const pair = (middleMm: number, distanceMm: number): [number, number] => {
    const first = holderUm(middleMm - distanceMm / 2);
    return [first, first + holderUm(distanceMm)];
  };
  const x1 = holderUm(h.edge.mm);
  const xs = h.pattern === 'cross' ? [x1] : [x1, x1 + holderUm(h.distance.mm)];
  const ys = h.pattern === 'row' ? [holderUm(widthMm / 2)] : pair(widthMm / 2, h.pattern === 'rect' ? h.across!.mm : h.distance.mm);
  return xs.flatMap((xUm) => ys.map((yUm) => ({ xUm, yUm })));
}

function resolveHoles(e: HolderEntries, preset: HolderPreset | null, lengthMm: number, widthMm: number): { holes: HolderHoles | null; gaps: HolderGap[] } {
  const sheet = preset?.holes;
  const diameter = measured(e.holderHoleMm) ?? fromSheet(sheet?.diameterMm);
  if (e.holderHoles === 'none') return { holes: null, gaps: ['pattern'] };
  const pattern = e.holderHoles ?? sheet?.pattern;
  if (!pattern) return { holes: null, gaps: ['pattern'] };

  // The positions of the data sheet belong to its own pattern
  const same = sheet?.pattern === pattern ? sheet : undefined;
  const span = (mm: number | undefined): number | undefined =>
    mm === undefined || e.holderHoleSpan !== 'inner' ? mm : diameter ? round3(mm + diameter.mm) : undefined;
  const distance = measured(span(e.holderHoleDistMm)) ?? fromSheet(same?.distanceMm);
  const across = pattern === 'rect' ? (measured(span(e.holderHoleAcrossMm)) ?? fromSheet(same?.acrossMm)) : null;
  // Without F the holes sit in the middle. That only shifts the holder on them, it cannot make them miss
  const middle = pattern === 'cross' ? computed(lengthMm / 2) : distance && computed((lengthMm - distance.mm) / 2);
  const edge = pattern === 'free' ? null : (measured(e.holderHoleEdgeMm) ?? fromSheet(same?.edgeMm) ?? middle);
  const points = pattern === 'free' ? (parseHolderPoints(e.holderHolePoints) ?? same?.points ?? null) : null;

  const parts = { pattern, diameter, countersink: measured(e.holderCountersinkMm) ?? fromSheet(sheet?.countersinkMm), distance: pattern === 'free' ? null : distance, across, edge };
  const gaps: HolderGap[] = [
    ...(diameter ? [] : ['diameter' as const]),
    ...(pattern === 'free' && !points ? ['points' as const] : []),
    ...(pattern !== 'free' && !distance ? ['distance' as const] : []),
    ...(pattern === 'rect' && !across ? ['across' as const] : [])
  ];
  return { holes: { ...parts, at: gaps.length > 0 ? [] : placeHoles(parts, points, widthMm) }, gaps };
}

function resolvePins(e: HolderEntries, preset: HolderPreset | null): BatteryHolder['pins'] {
  const sheet = preset?.pins;
  const drill = measured(e.holderPinDrillMm) ?? fromSheet(sheet?.drillMm);
  const points = parseHolderPoints(e.holderPinPoints, 2) ?? (sheet ? [sheet.plus, sheet.minus] : null);
  if (!drill || points?.length !== 2) return null;
  const [plus, minus] = points.map(([x, y]) => ({ xUm: holderUm(x), yUm: holderUm(y) }));
  return { drill, at: [plus, minus] };
}

/** The holder of a battery part. It exists for every battery; `mount` says whether the Shield has anything to do with it. */
export function resolveBatteryHolder(params: Params, presets: ReadonlyArray<HolderPreset> = HOLDER_PRESETS): BatteryHolder {
  const { cellType: cell, cells: series } = readBatteryParams(params);
  const cells = cell === '9V' ? 1 : series;
  const e = readHolderEntries(params);
  const preset = presets.find((p) => p.id === e.holderPreset && p.cell === cell && p.cells === cells) ?? null;
  const layouts = holderLayoutsFor(cell, cells);
  const layout = preset?.layout ?? layouts.find((l) => formatLayout(l) === e.holderLayout) ?? layouts[0];

  const rule = ruleOutlineMm(cell, layout);
  const length = measured(e.holderLengthMm) ?? fromSheet(preset?.lengthMm) ?? computed(rule.length);
  const width = measured(e.holderWidthMm) ?? fromSheet(preset?.widthMm) ?? computed(rule.width);
  const mount = e.holderMount ?? 'beside';
  const { holes, gaps } = resolveHoles(e, preset, length.mm, width.mm);
  const pins = resolvePins(e, preset);
  const connection = mount === 'soldered' ? 'pins' : (e.holderConnection ?? preset?.connection ?? 'wires');
  return {
    cell, cells, layout, preset, mount, length, width,
    height: heightWithCells(e, preset, cell, layout),
    holes,
    connection,
    exit: e.holderExit ?? preset?.exit ?? 'right',
    pins,
    gaps: [...(mount === 'screwed' ? gaps : []), ...(mount !== 'beside' && connection === 'pins' && !pins ? ['pins' as const] : [])]
  };
}

export type HolderProblem =
  | { readonly kind: 'cells-do-not-fit'; readonly field: 'length' | 'width' | 'height'; readonly needsMm: number }
  | { readonly kind: 'off-the-rule'; readonly field: 'length' | 'width' | 'height'; readonly mm: number; readonly ruleMm: number }
  | { readonly kind: 'hole-outside'; readonly field: 'holes'; readonly hole: number };

/** More than this away from the rule is more often a slip of the pen than a special holder. */
const OFF_RULE = 0.15;

/** What looks wrong while typing. Nothing is refused: a measured value counts, however odd it is. */
export function checkBatteryHolder(holder: BatteryHolder): HolderProblem[] {
  const { cell, layout, holes } = holder;
  const shape = CELL_SHAPES[cell];
  const rule = ruleOutlineMm(cell, layout);
  const needs = { length: shape.lengthMm * layout.inLine, width: shape.widthMm * layout.columns, height: shape.heightMm * layout.layers };
  const outline = (['length', 'width', 'height'] as const).flatMap((field): HolderProblem[] => {
    const value = holder[field];
    if (value.source !== 'measured') return [];
    if (value.mm < needs[field]) return [{ kind: 'cells-do-not-fit', field, needsMm: needs[field] }];
    if (Math.abs(value.mm - rule[field]) > OFF_RULE * rule[field]) return [{ kind: 'off-the-rule', field, mm: value.mm, ruleMm: rule[field] }];
    return [];
  });
  const [lengthUm, widthUm] = [holderUm(holder.length.mm), holderUm(holder.width.mm)];
  const r = holderUm((holes?.diameter?.mm ?? 0) / 2);
  const outside = (holes?.at ?? []).findIndex((p) => p.xUm < r || p.yUm < r || p.xUm > lengthUm - r || p.yUm > widthUm - r);
  return outside < 0 ? outline : [...outline, { kind: 'hole-outside', field: 'holes', hole: outside + 1 }];
}
