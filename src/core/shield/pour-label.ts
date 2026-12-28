// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Where the name of its net fits on a copper area (#205, 100% DOM-Free)
import type { BoardProfile, CopperLayerId, IntUm, PointUm, ShieldDocument } from '../../types';
import { autoSilkscreenLabelToGraphic, getAutoSilkscreenLabels } from './auto-silkscreen';
import type { ComputedCopperPourReport } from './copper-pour';
import { netText } from './drc/names';
import { getFootprintDef } from './footprints';
import { getGraphicBoundsUm } from './graphics-geom';
import { getOutlineBoundsUm, getPartCourtyardBoundsUm, type RectBoundsUm } from './model';
import { padBoundsUm, resolveAllPads } from './routing/geom';

export interface PourLabel {
  readonly text: string;
  readonly layer: CopperLayerId;
  /** Middle of the free place, and its size: the text has to stay inside. */
  readonly xUm: IntUm;
  readonly yUm: IntUm;
  readonly widthUm: IntUm;
  readonly heightUm: IntUm;
}

/** Width of a place for one line of its height, with a little air: a monospace letter is half as wide as the line is high. */
const labelAspect = (text: string): number => 0.5 * text.length + 0.4;
/** Enough for the whole board on a phone, about 2.4 px for 1 mm. More room would only be in the way of the next label. */
const MAX_HEIGHT_UM = 5000;
const MIN_HEIGHT_UM = 600;
/** With this much room nothing is won by going below a part. */
const GOOD_HEIGHT_UM = 4000;
/** Rows of the raster in which the place is searched. */
const ROWS = 90;

/** Raster over a piece of copper. The cells are as wide as the text needs it, so the largest square of cells is the largest label. */
class LabelRaster {
  private readonly cols: number;
  private readonly rows: number;
  private readonly cellW: number;
  private readonly cellH: number;
  private readonly free: Uint8Array;

  constructor(private readonly box: RectBoundsUm, aspect: number, rings: ReadonlyArray<ReadonlyArray<PointUm>>) {
    const [w, h] = [box.maxX - box.minX, box.maxY - box.minY];
    this.cellH = Math.max(h, w / aspect) / ROWS;
    this.cellW = this.cellH * aspect;
    this.cols = Math.max(1, Math.ceil(w / this.cellW));
    this.rows = Math.max(1, Math.ceil(h / this.cellH));
    this.free = new Uint8Array(this.cols * this.rows);
    this.fillInside(rings);
    for (const ring of rings) ring.forEach((a, i) => this.blockLine(a, ring[(i + 1) % ring.length], 0));
  }

  /** Even-odd along the middle of every row, so holes stay open. */
  private fillInside(rings: ReadonlyArray<ReadonlyArray<PointUm>>): void {
    const crossings: number[][] = Array.from({ length: this.rows }, () => []);
    for (const ring of rings) {
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length];
        const [top, bottom] = a.yUm < b.yUm ? [a, b] : [b, a];
        const first = Math.max(0, Math.ceil((top.yUm - this.box.minY) / this.cellH - 0.5));
        for (let r = first; r < this.rows; r++) {
          const y = this.box.minY + (r + 0.5) * this.cellH;
          if (y >= bottom.yUm) break;
          crossings[r].push(top.xUm + ((y - top.yUm) / (bottom.yUm - top.yUm)) * (bottom.xUm - top.xUm));
        }
      });
    }
    crossings.forEach((xs, r) => {
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const from = Math.max(0, Math.ceil((xs[i] - this.box.minX) / this.cellW - 0.5));
        for (let c = from; c < this.cols && this.box.minX + (c + 0.5) * this.cellW < xs[i + 1]; c++) this.free[r * this.cols + c] = 1;
      }
    });
  }

  blockBox(b: RectBoundsUm): void {
    const from = (v: number, min: number, size: number): number => Math.max(0, Math.floor((v - min) / size));
    const c1 = Math.min(this.cols - 1, Math.floor((b.maxX - this.box.minX) / this.cellW));
    const r1 = Math.min(this.rows - 1, Math.floor((b.maxY - this.box.minY) / this.cellH));
    for (let r = from(b.minY, this.box.minY, this.cellH); r <= r1; r++) {
      for (let c = from(b.minX, this.box.minX, this.cellW); c <= c1; c++) this.free[r * this.cols + c] = 0;
    }
  }

  blockLine(a: PointUm, b: PointUm, halfUm: number): void {
    const steps = Math.max(1, Math.ceil((2 * Math.hypot(b.xUm - a.xUm, b.yUm - a.yUm)) / Math.min(this.cellW, this.cellH)));
    for (let i = 0; i <= steps; i++) {
      const x = a.xUm + ((b.xUm - a.xUm) * i) / steps;
      const y = a.yUm + ((b.yUm - a.yUm) * i) / steps;
      this.blockBox({ minX: x - halfUm, minY: y - halfUm, maxX: x + halfUm, maxY: y + halfUm });
    }
  }

  /** The largest free place, `null` without one that can be read. */
  largestPlace(): { x: number; y: number; w: number; h: number } | null {
    let best = 0;
    let at = 0;
    const size = new Uint16Array(this.free.length); // of the largest free square that ends in this cell
    for (let i = 0; i < size.length; i++) {
      if (!this.free[i]) continue;
      const isInner = i >= this.cols && i % this.cols > 0;
      size[i] = isInner ? 1 + Math.min(size[i - 1], size[i - this.cols], size[i - this.cols - 1]) : 1;
      if (size[i] <= best) continue;
      best = size[i];
      at = i;
    }
    const h = best * this.cellH;
    if (h < MIN_HEIGHT_UM) return null;
    const shown = Math.min(1, MAX_HEIGHT_UM / h);
    return {
      x: this.box.minX + ((at % this.cols) + 1 - best / 2) * this.cellW,
      y: this.box.minY + (Math.floor(at / this.cols) + 1 - best / 2) * this.cellH,
      w: best * this.cellW * shown,
      h: h * shown
    };
  }
}

const around = (xUm: number, yUm: number, halfW: number, halfH = halfW): RectBoundsUm => ({ minX: xUm - halfW, minY: yUm - halfH, maxX: xUm + halfW, maxY: yUm + halfH });

/**
 * One label for every piece of copper that has room for it. Pads, traces, vias and the other labels always stay free. Parts and
 * the print of the board lie on top of the copper, so a place without them comes first; an area below a module has none. The
 * same goes for the outline of an area without copper: the name of another net inside it would look like its own.
 */
export function placePourLabels(
  doc: ShieldDocument,
  board: BoardProfile,
  { islands, emptyZoneIds }: Pick<ComputedCopperPourReport, 'islands' | 'emptyZoneIds'>
): PourLabel[] {
  const labels: PourLabel[] = [];
  const taken: RectBoundsUm[] = [
    ...resolveAllPads(doc).map((p) => padBoundsUm(p)),
    ...doc.vias.map((v) => around(v.xUm, v.yUm, v.diameterUm / 2))
  ];
  const print = [...doc.graphics, ...getAutoSilkscreenLabels(doc, board).map(autoSilkscreenLabelToGraphic)];
  const above: RectBoundsUm[] = [
    ...doc.parts.map((p) => getPartCourtyardBoundsUm(p, getFootprintDef(p.footprintId))),
    ...print.map(getGraphicBoundsUm),
    ...doc.zones.flatMap((z) => (z.polygon && (z.poured === false || emptyZoneIds.includes(z.id)) ? [getOutlineBoundsUm(z.polygon)] : []))
  ];
  // The smallest pieces have the least choice
  for (const isl of [...islands].sort((a, b) => a.areaMm2 - b.areaMm2)) {
    const text = netText(doc, isl.netId);
    const raster = new LabelRaster(getOutlineBoundsUm(isl.outer), labelAspect(text), [isl.outer, ...isl.holes]);
    for (const box of taken) raster.blockBox(box);
    for (const tr of doc.traces) raster.blockLine({ xUm: tr.x1Um, yUm: tr.y1Um }, { xUm: tr.x2Um, yUm: tr.y2Um }, tr.widthUm / 2);
    const anywhere = raster.largestPlace();
    if (!anywhere) continue;
    for (const box of above) raster.blockBox(box);
    const clear = raster.largestPlace();
    const place = clear && clear.h >= Math.min(GOOD_HEIGHT_UM, anywhere.h / 2) ? clear : anywhere;
    labels.push({ text, layer: isl.layer, xUm: Math.round(place.x), yUm: Math.round(place.y), widthUm: Math.round(place.w), heightUm: Math.round(place.h) });
    taken.push(around(place.x, place.y, place.w / 2, place.h / 2));
  }
  return labels;
}
