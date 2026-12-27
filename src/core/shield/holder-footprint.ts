// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Battery holder ⇄ footprint ID, footprint and 3D body (#165). The ID carries every measure, so projects and share links rebuild it
import {
  FOOTPRINT_SCHEMA_ID,
  type BatteryHolder,
  type Body3dPrimitive,
  type CellSize,
  type CircuitPartInstance,
  type FootprintDef,
  type FootprintPadDef,
  type FootprintSilkPrimitive,
  type HolderLayout,
  type HolderSide,
  type IntUm,
  type PointUm
} from '../../types';
import { cellPackLabel } from '../power';
import { CELL_SHAPES, MAX_HOLDER_HOLES, holderUm, resolveBatteryHolder } from './battery-holder';
import { METRIC_HARDWARE_TABLE, METRIC_THREAD_SIZES, type MetricHardwareSpec } from './standoffs';

/** What the Shield knows of a holder: everything in µm, positions from the left and the upper edge. */
export interface HolderGeometry {
  readonly cell: CellSize;
  readonly cells: number;
  readonly layout: HolderLayout;
  readonly lengthUm: IntUm;
  readonly widthUm: IntUm;
  /** With the cells in it. */
  readonly heightUm: IntUm;
  readonly holes: { readonly drillUm: IntUm; readonly countersinkUm: IntUm; readonly at: ReadonlyArray<PointUm> } | null;
  /** Side with the two solder pads for the leads. */
  readonly leads: HolderSide | null;
  /** Plus first. */
  readonly pins: { readonly drillUm: IntUm; readonly at: ReadonlyArray<PointUm> } | null;
}

const SIDE_CODES: Readonly<Record<HolderSide, string>> = { left: 'l', right: 'r', top: 't', bottom: 'b' };
const pointCode = (p: PointUm): string => `P${p.xUm}x${p.yUm}`;

/** Holes only when it is screwed, pads only when something is soldered: a lead with a plug passes the Shield by. */
export function holderGeometry(h: BatteryHolder): HolderGeometry {
  const drilled = h.mount === 'screwed' && h.holes?.diameter && h.holes.at.length > 0 ? h.holes : null;
  return {
    cell: h.cell,
    cells: h.cells,
    layout: h.layout,
    lengthUm: holderUm(h.length.mm),
    widthUm: holderUm(h.width.mm),
    heightUm: holderUm(h.height.mm),
    holes: drilled && { drillUm: holderUm(drilled.diameter!.mm), countersinkUm: holderUm(drilled.countersink?.mm ?? 0), at: drilled.at },
    leads: h.connection === 'wires' || h.connection === 'studs' ? h.exit : null,
    pins: h.connection === 'pins' && h.pins ? { drillUm: holderUm(h.pins.drill.mm), at: h.pins.at } : null
  };
}

/** For example `BatteryHolder_AAx3_3x1x1_58000x48300x17000_H3500C5000P29000x9150P29000x39150_Wr`. */
export function buildHolderFootprintId(g: HolderGeometry): string {
  const { columns, layers, inLine } = g.layout;
  return [
    `BatteryHolder_${g.cell}x${g.cells}`,
    `${columns}x${layers}x${inLine}`,
    `${g.lengthUm}x${g.widthUm}x${g.heightUm}`,
    ...(g.holes ? [`H${g.holes.drillUm}C${g.holes.countersinkUm}${g.holes.at.map(pointCode).join('')}`] : []),
    ...(g.leads ? [`W${SIDE_CODES[g.leads]}`] : []),
    ...(g.pins ? [`S${g.pins.drillUm}${g.pins.at.map(pointCode).join('')}`] : [])
  ].join('_');
}

const ID_RE =
  /^BatteryHolder_(AA|AAA|9V)x(\d{1,2})_(\d{1,2})x([12])x([12])_(\d{4,6})x(\d{4,6})x(\d{4,6})(?:_H(\d{3,5})C(\d{1,5})((?:P\d{1,6}x\d{1,6})+))?(?:_W([lrtb]))?(?:_S(\d{3,4})(P\d{1,6}x\d{1,6}P\d{1,6}x\d{1,6}))?$/;

const readPoints = (code: string): PointUm[] =>
  [...code.matchAll(/P(\d+)x(\d+)/g)].map((m) => ({ xUm: Number(m[1]), yUm: Number(m[2]) }));

export function parseHolderFootprintId(id: string): HolderGeometry | null {
  const m = ID_RE.exec(id);
  if (!m) return null;
  const [cells, columns, layers, inLine, lengthUm, widthUm, heightUm] = m.slice(2, 9).map(Number);
  const holesAt = readPoints(m[11] ?? '');
  if (cells < 1 || columns * layers * inLine < cells || holesAt.length > MAX_HOLDER_HOLES) return null;
  return {
    cell: m[1] as CellSize,
    cells,
    layout: { columns, layers, inLine },
    lengthUm,
    widthUm,
    heightUm,
    holes: m[11] ? { drillUm: Number(m[9]), countersinkUm: Number(m[10]), at: holesAt } : null,
    leads: (Object.keys(SIDE_CODES) as HolderSide[]).find((side) => SIDE_CODES[side] === m[12]) ?? null,
    pins: m[14] ? { drillUm: Number(m[13]), at: readPoints(m[14]) } : null
  };
}

/** Footprint of a battery part, or `undefined` while it lies beside the board. */
export function batteryPackageId(params: CircuitPartInstance['params']): string | undefined {
  const holder = resolveBatteryHolder(params);
  return holder.mount === 'beside' ? undefined : buildHolderFootprintId(holderGeometry(holder));
}

/** Largest screw that passes through a hole; the thinnest one if none does. */
export function screwForHoleUm(drillUm: IntUm): MetricHardwareSpec {
  const fits = METRIC_THREAD_SIZES.map((t) => METRIC_HARDWARE_TABLE[t]).filter((s) => s.nominalMm * 1000 < drillUm);
  return fits.at(-1) ?? METRIC_HARDWARE_TABLE.M2;
}

/** Solder pads for the leads: room for a strand of 0.5 mm², far enough from the tray for the iron. */
const LEAD_PAD = { offsetUm: 3500, halfPitchUm: 2540, padUm: 2600, drillUm: 1200 } as const;
/** Copper around a pin. Wide enough for a milled board, narrow enough for pins 5.08 mm apart. */
const PIN_RING_UM = 700;

type Pole = '+' | '-';

function solderPad(id: Pole, at: PointUm, padUm: IntUm, drillUm: IntUm): FootprintPadDef {
  return {
    id,
    kind: 'tht',
    shape: id === '+' ? 'rect' : 'circle',
    xUm: at.xUm,
    yUm: at.yUm,
    widthUm: padUm,
    heightUm: padUm,
    drillUm,
    layers: ['F.Cu', 'B.Cu'],
    ...(id === '+' ? { pin1: true } : {}),
    electricalRole: id === '+' ? 'vcc' : 'gnd'
  };
}

/** Plus is above or on the left, so the marks on the board read like the ones in the drawing. */
function leadPads(side: HolderSide, halfLengthUm: IntUm, halfWidthUm: IntUm): FootprintPadDef[] {
  const { offsetUm, halfPitchUm, padUm, drillUm } = LEAD_PAD;
  const isEnd = side === 'left' || side === 'right';
  const awayUm = (isEnd ? halfLengthUm : halfWidthUm) + offsetUm;
  const outUm = side === 'left' || side === 'top' ? -awayUm : awayUm;
  return ([['+', -halfPitchUm], ['-', halfPitchUm]] as const).map(([id, alongUm]) =>
    solderPad(id, isEnd ? { xUm: outUm, yUm: alongUm } : { xUm: alongUm, yUm: outUm }, padUm, drillUm)
  );
}

/** Plus and minus beside the solder pads, away from the holder, where they stay visible. */
function poleMarks(pads: ReadonlyArray<FootprintPadDef>, side: HolderSide): FootprintSilkPrimitive[] {
  const arm = 600;
  const awayUm = LEAD_PAD.padUm / 2 + arm + 400;
  return pads.flatMap((p): FootprintSilkPrimitive[] => {
    const x = p.xUm + (side === 'left' ? -awayUm : side === 'right' ? awayUm : 0);
    const y = p.yUm + (side === 'top' ? -awayUm : side === 'bottom' ? awayUm : 0);
    const bar: FootprintSilkPrimitive = { kind: 'line', x1Um: x - arm, y1Um: y, x2Um: x + arm, y2Um: y };
    return p.id === '+' ? [bar, { kind: 'line', x1Um: x, y1Um: y - arm, x2Um: x, y2Um: y + arm }] : [bar];
  });
}

const TRAY_COLOR = '#1e293b';
const CELL_COLOR = '#b9853c';
const POLE_COLOR = '#cbd5e1';
const END_WALL_MM = 1.8;

/** Tray and cells from boxes and lying cylinders. The cells reach exactly the height that counts, the tray the outline. */
export function buildHolderBody3d(g: HolderGeometry): Body3dPrimitive[] {
  const shape = CELL_SHAPES[g.cell];
  const { columns, layers, inLine } = g.layout;
  const [lengthUm, widthUm, heightUm] = [g.lengthUm, g.widthUm, g.heightUm];
  const [x0, y0] = [-Math.round(lengthUm / 2), -Math.round(widthUm / 2)];
  const [cellL, cellW, cellH] = [shape.lengthMm, shape.widthMm, shape.heightMm].map(holderUm);
  const box = (xUm: IntUm, yUm: IntUm, zUm: IntUm, w: IntUm, d: IntUm, h: IntUm, colorHex: string, label: string): Body3dPrimitive =>
    ({ shape: 'box', xUm, yUm, zUm, widthUm: w, depthUm: d, heightUm: h, colorHex, label });

  const wall = holderUm(END_WALL_MM);
  const topLayerUm = Math.max(0, heightUm - cellH);
  // One layer lies on the floor of the tray. Two layers lie back to back, with the plate between them
  const plateH = layers === 1 ? Math.max(holderUm(1), Math.min(topLayerUm, holderUm(3))) : holderUm(2);
  const plateZ = layers === 1 ? 0 : Math.round((heightUm - plateH) / 2);
  const wallH = Math.round(heightUm * (layers === 1 ? 0.85 : 0.95));
  const tray = [
    box(x0, y0, plateZ, lengthUm, widthUm, plateH, TRAY_COLOR, 'Battery holder'),
    box(x0, y0, 0, wall, widthUm, wallH, TRAY_COLOR, 'Battery holder'),
    box(x0 + lengthUm - wall, y0, 0, wall, widthUm, wallH, TRAY_COLOR, 'Battery holder')
  ];

  // A tray that was measured shorter than its cells still gets cells within its outline
  const cellLenUm = Math.min(cellL, Math.floor((lengthUm - 2 * wall) / inLine));
  const pitchUm = widthUm / columns;
  const cells = Array.from({ length: g.cells }, (_, i): Body3dPrimitive[] => {
    const layer = Math.floor(i / (columns * inLine));
    const col = Math.floor((i % (columns * inLine)) / inLine);
    const line = i % inLine;
    const yUm = Math.round(y0 + pitchUm * (col + 0.5));
    const xUm = Math.round((line - (inLine - 1) / 2) * cellLenUm);
    const zUm = layers === 1 || layer === 1 ? topLayerUm : 0;
    if (g.cell === '9V') {
      const w = Math.min(cellW, widthUm);
      return [box(xUm - Math.round(cellLenUm / 2), yUm - Math.round(w / 2), zUm, cellLenUm, w, Math.min(cellH, heightUm), CELL_COLOR, '9 V block')];
    }
    const diameterUm = Math.min(cellH, Math.floor(pitchUm), heightUm);
    // The button of the plus pole; the direction changes from cell to cell as in a pack in series
    const buttonUm = holderUm(1.2);
    const towards = (col + layer) % 2 === 0 ? 1 : -1;
    const buttonDia = Math.round(diameterUm * 0.38);
    const lying = { shape: 'cylinder', axis: 'x', yUm } as const;
    return [
      { ...lying, xUm: xUm - Math.round((towards * buttonUm) / 2), zUm, diameterUm, heightUm: cellLenUm - buttonUm, colorHex: CELL_COLOR, label: `${g.cell} cell` },
      {
        ...lying,
        xUm: xUm + towards * Math.round((cellLenUm - buttonUm) / 2),
        zUm: zUm + Math.round((diameterUm - buttonDia) / 2),
        diameterUm: buttonDia,
        heightUm: buttonUm,
        colorHex: POLE_COLOR,
        label: `${g.cell} cell`
      }
    ];
  });
  return [...tray, ...cells.flat()];
}

const mm = (um: IntUm): string => String(um / 1000);

/** One of the footprint builders: outline, screw holes without copper, and what is soldered. */
export function synthesizeBatteryHolderFootprint(id: string): FootprintDef | null {
  const g = parseHolderFootprintId(id);
  if (!g) return null;
  const [x0, y0] = [-Math.round(g.lengthUm / 2), -Math.round(g.widthUm / 2)];
  const inFrame = (p: PointUm): PointUm => ({ xUm: x0 + p.xUm, yUm: y0 + p.yUm });

  const holeAt = (g.holes?.at ?? []).map(inFrame);
  // Below the Shield the nut needs the room, above it the holder covers the place anyway
  const keepOutUm = g.holes ? Math.max(holderUm(screwForHoleUm(g.holes.drillUm).keepOutDiamMm), g.holes.drillUm + 2000) : 0;
  const holes = holeAt.map((p, i): FootprintPadDef => ({
    id: `H${i + 1}`,
    kind: 'npth',
    shape: 'circle',
    ...p,
    widthUm: keepOutUm,
    heightUm: keepOutUm,
    drillUm: g.holes!.drillUm,
    layers: ['F.Cu', 'B.Cu'],
    electricalRole: 'mech'
  }));
  const leads = g.leads ? leadPads(g.leads, Math.round(g.lengthUm / 2), Math.round(g.widthUm / 2)) : [];
  const pins = (g.pins?.at ?? []).map((p, i) => solderPad(i === 0 ? '+' : '-', inFrame(p), g.pins!.drillUm + 2 * PIN_RING_UM, g.pins!.drillUm));
  const marks = g.leads ? poleMarks(leads, g.leads) : [];

  const copper = [...leads, ...pins];
  const edges = {
    minX: Math.min(x0, ...copper.map((p) => p.xUm - p.widthUm / 2)),
    minY: Math.min(y0, ...copper.map((p) => p.yUm - p.heightUm / 2)),
    maxX: Math.max(x0 + g.lengthUm, ...copper.map((p) => p.xUm + p.widthUm / 2)),
    maxY: Math.max(y0 + g.widthUm, ...copper.map((p) => p.yUm + p.heightUm / 2))
  };
  const air = 400;
  const pack = cellPackLabel({ size: g.cell, chemistry: 'alkaline' }, g.cells);
  return {
    schema: FOOTPRINT_SCHEMA_ID,
    id,
    name: `Battery Holder ${pack} (${mm(g.lengthUm)} × ${mm(g.widthUm)} mm)`,
    category: 'electromech',
    mountType: copper.length > 0 ? 'tht' : 'mechanical',
    refPrefix: 'BT',
    pads: [...copper, ...holes],
    courtyardUm: {
      xUm: Math.round(edges.minX) - air,
      yUm: Math.round(edges.minY) - air,
      widthUm: Math.round(edges.maxX - edges.minX) + 2 * air,
      heightUm: Math.round(edges.maxY - edges.minY) + 2 * air
    },
    silkscreen: [
      { kind: 'rect', xUm: x0, yUm: y0, widthUm: g.lengthUm, heightUm: g.widthUm },
      ...(g.holes ? holeAt.map((p): FootprintSilkPrimitive => ({ kind: 'circle', cxUm: p.xUm, cyUm: p.yUm, rUm: Math.round(g.holes!.drillUm / 2) + 300 })) : []),
      ...marks
    ],
    electrical: { modelKind: 'source', polarized: true, defaultValueLabel: pack },
    // Leads come from the side; pins stand below the holder and are out of reach from above
    ...(g.leads ? { openLeads: true as const } : {}),
    body3d: buildHolderBody3d(g),
    // The walls of the tray are not drawn, and the cells have to come out
    fillsEnvelope: true
  };
}
