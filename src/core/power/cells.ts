// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Table of cells and what follows from it: capacity at a current, voltage over the discharge (100% DOM-Free)
//
// Sources, read on 2026-12-25; values between the points are interpolated:
//   AA alkaline   Energizer E91, https://courses.egr.uh.edu/ECE/ECE2100/Archive/Spring%202024%20Honors/E91.pdf
//   AAA alkaline  Energizer EN92, https://data.energizer.com/pdfs/EN92EU0126.pdf
//   9 V alkaline  Energizer 522, https://www-users.cs.york.ac.uk/~mjf/zergling/Datasheet/E522.pdf
//                 (it gives no internal resistance: 1.7 Ω is the typical value of the Duracell MN1604)
//   AA NiMH       Energizer NH15-2300, https://data.energizer.com/pdfs/nh15-2300gl1220.pdf
//   AAA NiMH      Energizer NH12-800, https://data.energizer.com/pdfs/nh12-800.pdf (shape of the curve from the NH15)
// Without a data sheet: the fresh voltage of alkaline cells (1.6 V) and `maxLoadMa`, both typical values.
import type { CellChemistry, CellModel, CellSize } from '../../types';

const NIMH_CURVE: CellModel['curve'] = [[0, 1.4], [0.08, 1.33], [0.2, 1.28], [0.5, 1.27], [0.88, 1.2], [0.98, 1.1], [1, 1]];

export const CELL_MODELS: ReadonlyArray<CellModel> = [
  {
    size: 'AA', chemistry: 'alkaline', nominalV: 1.5, freshV: 1.6, emptyV: 0.8, weightG: 23, milliohm: 225,
    curveMa: 100,
    curve: [[0, 1.5], [0.11, 1.4], [0.285, 1.3], [0.625, 1.2], [0.82, 1.1], [0.91, 1], [0.97, 0.9], [1, 0.8]],
    capacity: [[25, 2950], [100, 2500], [250, 1730], [500, 1330], [1000, 970]],
    maxLoadMa: 500
  },
  {
    size: 'AAA', chemistry: 'alkaline', nominalV: 1.5, freshV: 1.6, emptyV: 0.8, weightG: 11.5, milliohm: 225,
    curveMa: 75,
    curve: [[0, 1.5], [0.19, 1.3], [0.55, 1.2], [0.775, 1.1], [0.955, 0.9], [1, 0.8]],
    capacity: [[10, 1280], [25, 1210], [50, 1060], [100, 990]],
    maxLoadMa: 250
  },
  {
    size: '9V', chemistry: 'alkaline', nominalV: 9, freshV: 9.6, emptyV: 4.8, weightG: 45.6, milliohm: 1700,
    curveMa: 30,
    curve: [[0, 9], [0.05, 8.5], [0.15, 8], [0.21, 7.8], [0.42, 7.5], [0.56, 7.2], [0.63, 7], [0.78, 6.3], [0.9, 5.5], [1, 4.8]],
    capacity: [[25, 620], [100, 480], [300, 365], [500, 315]],
    maxLoadMa: 100
  },
  {
    size: 'AA', chemistry: 'nimh', nominalV: 1.2, freshV: 1.4, emptyV: 1, weightG: 27, milliohm: 35,
    curveMa: 460, curve: NIMH_CURVE, capacity: [[460, 2300]], maxLoadMa: 2000
  },
  {
    size: 'AAA', chemistry: 'nimh', nominalV: 1.2, freshV: 1.4, emptyV: 1, weightG: 12, milliohm: 110,
    curveMa: 160, curve: NIMH_CURVE, capacity: [[160, 800]], maxLoadMa: 800
  }
];

/** Short name of a pack for drawings, warnings and the parts list; it needs no translation. */
export function cellPackLabel(cell: Pick<CellModel, 'size' | 'chemistry'>, cells: number): string {
  const pack = cell.size === '9V' ? '9 V' : `${cells}× ${cell.size}`;
  return cell.chemistry === 'nimh' ? `${pack} NiMH` : pack;
}

/** The model of a cell; a size that does not exist in this chemistry (9 V NiMH) comes as alkaline. */
export function getCellModel(size: CellSize, chemistry: CellChemistry): CellModel {
  const sameSize = CELL_MODELS.filter((c) => c.size === size);
  return sameSize.find((c) => c.chemistry === chemistry) ?? sameSize[0];
}

/** Capacity in mAh at a constant current. Data sheets draw it over a logarithmic current axis. */
export function capacityAt(cell: CellModel, ma: number): number {
  const points = cell.capacity;
  const next = points.findIndex(([x]) => x >= ma);
  if (next === 0) return points[0][1];
  if (next === -1) return points[points.length - 1][1];
  const [x0, y0] = points[next - 1];
  const [x1, y1] = points[next];
  return y0 + ((y1 - y0) * Math.log(ma / x0)) / Math.log(x1 / x0);
}

/** Share of the capacity (0 to 1) that is used before the cell falls below `volts` under this load. */
export function usedShareAt(cell: CellModel, volts: number, ma: number): number {
  // The curve was measured at another current; the internal resistance accounts for the difference.
  const onCurve = volts + ((ma - cell.curveMa) * cell.milliohm) / 1e6;
  const next = cell.curve.findIndex(([, v]) => v < onCurve);
  if (next === 0) return 0;
  if (next === -1) return 1;
  const [s0, v0] = cell.curve[next - 1];
  const [s1, v1] = cell.curve[next];
  return s0 + ((s1 - s0) * (v0 - onCurve)) / (v0 - v1);
}
