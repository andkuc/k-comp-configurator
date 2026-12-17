// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Gerber RS-274X 7-Layer Exporter (%FSLAX46Y46*%, G36/G37, %LPD*%/%LPC*%, JLCPCB/PCBWay/Aisler Ready)
import type { BoardProfile, CopperLayerId, IntUm, PointUm, ShieldDocument, ShieldLayerId } from '../../../types';
import { computeShieldCopperPours, type ComputedPourIsland } from '../copper-pour';
import { resolveEffectiveOutline } from '../edge-cuts';
import { getFootprintDef } from '../footprints';
import { flattenGraphicItem } from '../graphics-geom';
import { getPartCourtyardBoundsUm, transformLocalToWorldUm } from '../model';
import { resolveAllPads, type ResolvedPad } from '../routing/geom';
import {
  buildVectorTextSegmentsFab,
  createFabFrame,
  toFabCoordsUm,
  toFabPolygon,
  type FabFrame
} from './coords';

export interface GerberLayerSet {
  readonly fCu: string;
  readonly bCu: string;
  readonly fMask: string;
  readonly bMask: string;
  readonly fSilkS: string;
  readonly bSilkS: string;
  readonly edgeCuts: string;
}

class GerberWriter {
  private readonly apertures = new Map<string, number>();
  private readonly apertureDefs: string[] = [];
  private readonly body: string[] = [];
  private nextD = 10;
  private activeD = -1;
  private polarity: 'D' | 'C' = 'D';

  private ensureAperture(key: string, spec: string): number {
    let code = this.apertures.get(key);
    if (code === undefined) {
      code = this.nextD++;
      this.apertures.set(key, code);
      this.apertureDefs.push(`%ADD${code}${spec}*%`);
    }
    return code;
  }

  private selectD(code: number): void {
    if (this.activeD !== code) {
      this.body.push(`D${code}*`);
      this.activeD = code;
    }
  }

  private coord(um: IntUm): string {
    return String(Math.round(um * 1000));
  }

  setPolarity(pol: 'D' | 'C'): void {
    if (this.polarity !== pol) {
      this.body.push(pol === 'D' ? '%LPD*%' : '%LPC*%');
      this.polarity = pol;
    }
  }

  selectCircle(diamUm: IntUm): void {
    const dMm = (Math.max(50, Math.round(diamUm)) / 1000).toFixed(4);
    const code = this.ensureAperture(`C:${dMm}`, `C,${dMm}`);
    this.selectD(code);
  }

  selectRect(widthUm: IntUm, heightUm: IntUm): void {
    const wMm = (Math.max(50, Math.round(widthUm)) / 1000).toFixed(4);
    const hMm = (Math.max(50, Math.round(heightUm)) / 1000).toFixed(4);
    const code = this.ensureAperture(`R:${wMm}X${hMm}`, `R,${wMm}X${hMm}`);
    this.selectD(code);
  }

  selectObround(widthUm: IntUm, heightUm: IntUm): void {
    const wMm = (Math.max(50, Math.round(widthUm)) / 1000).toFixed(4);
    const hMm = (Math.max(50, Math.round(heightUm)) / 1000).toFixed(4);
    const code = this.ensureAperture(`O:${wMm}X${hMm}`, `O,${wMm}X${hMm}`);
    this.selectD(code);
  }

  flash(xUm: IntUm, yUm: IntUm): void {
    this.body.push(`X${this.coord(xUm)}Y${this.coord(yUm)}D03*`);
  }

  line(x1Um: IntUm, y1Um: IntUm, x2Um: IntUm, y2Um: IntUm): void {
    this.body.push(`X${this.coord(x1Um)}Y${this.coord(y1Um)}D02*`);
    this.body.push(`X${this.coord(x2Um)}Y${this.coord(y2Um)}D01*`);
  }

  polygonOutline(pts: ReadonlyArray<PointUm>): void {
    if (pts.length < 2) return;
    this.body.push(`X${this.coord(pts[0].xUm)}Y${this.coord(pts[0].yUm)}D02*`);
    for (let i = 1; i < pts.length; i++) {
      this.body.push(`X${this.coord(pts[i].xUm)}Y${this.coord(pts[i].yUm)}D01*`);
    }
    this.body.push(`X${this.coord(pts[0].xUm)}Y${this.coord(pts[0].yUm)}D01*`);
  }

  region(pts: ReadonlyArray<PointUm>): void {
    if (pts.length < 3) return;
    this.body.push('G36*');
    this.body.push(`X${this.coord(pts[0].xUm)}Y${this.coord(pts[0].yUm)}D02*`);
    for (let i = 1; i < pts.length; i++) {
      this.body.push(`X${this.coord(pts[i].xUm)}Y${this.coord(pts[i].yUm)}D01*`);
    }
    this.body.push(`X${this.coord(pts[0].xUm)}Y${this.coord(pts[0].yUm)}D01*`);
    this.body.push('G37*');
  }

  emit(layerFunction: string, commentTitle: string): string {
    const lines = [
      `G04 K-Comp Configurator Shield PCB — ${commentTitle}*`,
      `%TF.FileFunction,${layerFunction}*%`,
      '%TF.GenerationSoftware,K-Comp Configurator,Shield PCB,0.5.0*%',
      '%FSLAX46Y46*%',
      '%MOMM*%',
      '%LPD*%',
      ...this.apertureDefs,
      'G01*',
      ...this.body,
      'M02*'
    ];
    return `${lines.join('\n')}\n`;
  }
}

function emitPadFlash(writer: GerberWriter, pad: ResolvedPad, frame: FabFrame, expandUm = 0): void {
  const pos = toFabCoordsUm(pad.xUm, pad.yUm, frame);
  const w = pad.widthUm + 2 * expandUm;
  const h = pad.heightUm + 2 * expandUm;

  if (pad.shape === 'circle') {
    writer.selectCircle(Math.max(w, h));
    writer.flash(pos.xUm, pos.yUm);
    return;
  }

  const rot = ((pad.rotationDeg % 360) + 360) % 360;
  if (rot === 0 || rot === 180) {
    if (pad.shape === 'oval') writer.selectObround(w, h);
    else writer.selectRect(w, h);
    writer.flash(pos.xUm, pos.yUm);
    return;
  }
  if (rot === 90 || rot === 270) {
    if (pad.shape === 'oval') writer.selectObround(h, w);
    else writer.selectRect(h, w);
    writer.flash(pos.xUm, pos.yUm);
    return;
  }

  // Arbitrary rotated rectangular pad emitted as exact G36/G37 region
  const rad = (pad.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const hw = w / 2;
  const hh = h / 2;
  const corners: PointUm[] = [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh]
  ].map(([lx, ly]) =>
    toFabCoordsUm(Math.round(pad.xUm + lx * cos - ly * sin), Math.round(pad.yUm + lx * sin + ly * cos), frame)
  );
  writer.region(corners);
}

function emitLayerGraphics(
  writer: GerberWriter,
  doc: ShieldDocument,
  layer: ShieldLayerId,
  frame: FabFrame
): void {
  writer.setPolarity('D');
  for (const g of doc.graphics) {
    if (g.layer !== layer) continue;
    const flat = flattenGraphicItem(g);
    for (const seg of flat.segments) {
      const a = toFabCoordsUm(seg.x1Um, seg.y1Um, frame);
      const b = toFabCoordsUm(seg.x2Um, seg.y2Um, frame);
      writer.selectCircle(seg.widthUm);
      writer.line(a.xUm, a.yUm, b.xUm, b.yUm);
    }
    for (const poly of flat.filledPolygons) {
      if (poly.length >= 3) writer.region(toFabPolygon(poly, frame));
    }
  }
}

function emitCopperLayer(
  doc: ShieldDocument,
  pads: ReadonlyArray<ResolvedPad>,
  islands: ReadonlyArray<ComputedPourIsland>,
  layer: CopperLayerId,
  frame: FabFrame
): string {
  const w = new GerberWriter();

  // 1. Copper Pours FIRST (Dark outer islands + Clear inner holes/thermal gaps) so traces/pads stay 100% solid on top
  for (const isl of islands) {
    if (isl.layer !== layer) continue;
    w.setPolarity('D');
    w.region(toFabPolygon(isl.outer, frame));
    if (isl.holes.length > 0) {
      w.setPolarity('C');
      for (const hole of isl.holes) {
        w.region(toFabPolygon(hole, frame));
      }
      w.setPolarity('D');
    }
  }

  // 2. Traces
  w.setPolarity('D');
  for (const tr of doc.traces) {
    if (tr.layer !== layer) continue;
    const a = toFabCoordsUm(tr.x1Um, tr.y1Um, frame);
    const b = toFabCoordsUm(tr.x2Um, tr.y2Um, frame);
    w.selectCircle(tr.widthUm);
    w.line(a.xUm, a.yUm, b.xUm, b.yUm);
  }

  // 3. Free copper graphics on this layer (Wire, Arc, Circle, Polygon, Text, SVG/Logo)
  emitLayerGraphics(w, doc, layer, frame);

  // 4. Vias
  for (const v of doc.vias) {
    const p = toFabCoordsUm(v.xUm, v.yUm, frame);
    w.selectCircle(v.diameterUm);
    w.flash(p.xUm, p.yUm);
  }

  // 5. Pads (THT & SMD on this layer; exclude NPTH mechanical holes)
  for (const pad of pads) {
    if (pad.kind === 'npth' || !pad.layers.includes(layer)) continue;
    emitPadFlash(w, pad, frame, 0);
  }

  const fn = layer === 'F.Cu' ? 'Copper,L1,Top' : 'Copper,L2,Bot';
  return w.emit(fn, `${layer} Copper`);
}

function emitMaskLayer(
  pads: ReadonlyArray<ResolvedPad>,
  layer: CopperLayerId,
  frame: FabFrame,
  maskExpansionUm = 50
): string {
  const w = new GerberWriter();
  for (const pad of pads) {
    if (pad.kind === 'npth' || !pad.layers.includes(layer)) continue;
    emitPadFlash(w, pad, frame, maskExpansionUm);
  }
  const fn = layer === 'F.Cu' ? 'Soldermask,Top' : 'Soldermask,Bot';
  return w.emit(fn, `${layer === 'F.Cu' ? 'F.Mask' : 'B.Mask'} Solder Mask`);
}

function emitSilkscreenLayer(
  doc: ShieldDocument,
  side: 'top' | 'bottom',
  frame: FabFrame
): string {
  const w = new GerberWriter();
  const silkLayer = side === 'top' ? 'F.SilkS' : 'B.SilkS';

  for (const part of doc.parts) {
    if (part.side !== side) continue;
    const fp = getFootprintDef(part.footprintId);
    if (!fp) continue;

    for (const s of fp.silkscreen) {
      w.selectCircle(s.kind === 'line' ? (s.widthUm ?? 150) : (s.widthStrokeUm ?? 150));
      if (s.kind === 'line') {
        const a = toFabCoordsUm(
          transformLocalToWorldUm(s.x1Um, s.y1Um, part).xUm,
          transformLocalToWorldUm(s.x1Um, s.y1Um, part).yUm,
          frame
        );
        const b = toFabCoordsUm(
          transformLocalToWorldUm(s.x2Um, s.y2Um, part).xUm,
          transformLocalToWorldUm(s.x2Um, s.y2Um, part).yUm,
          frame
        );
        w.line(a.xUm, a.yUm, b.xUm, b.yUm);
      } else if (s.kind === 'rect') {
        const pts = [
          transformLocalToWorldUm(s.xUm, s.yUm, part),
          transformLocalToWorldUm(s.xUm + s.widthUm, s.yUm, part),
          transformLocalToWorldUm(s.xUm + s.widthUm, s.yUm + s.heightUm, part),
          transformLocalToWorldUm(s.xUm, s.yUm + s.heightUm, part)
        ];
        w.polygonOutline(toFabPolygon(pts, frame));
      } else if (s.kind === 'circle') {
        const ctr = transformLocalToWorldUm(s.cxUm, s.cyUm, part);
        const segs = 20;
        const pts: PointUm[] = [];
        for (let i = 0; i < segs; i++) {
          const ang = (i / segs) * Math.PI * 2;
          pts.push(
            toFabCoordsUm(Math.round(ctr.xUm + Math.cos(ang) * s.rUm), Math.round(ctr.yUm + Math.sin(ang) * s.rUm), frame)
          );
        }
        w.polygonOutline(pts);
      }
    }

    // Vector RefDes label centered over part courtyard
    if (part.role !== 'mounting-hole') {
      const cb = getPartCourtyardBoundsUm(part, fp);
      const fabPos = toFabCoordsUm(Math.round((cb.minX + cb.maxX) / 2), cb.minY - 600, frame);
      w.selectCircle(150);
      for (const seg of buildVectorTextSegmentsFab(part.refDes, fabPos.xUm, fabPos.yUm, 950)) {
        w.line(seg.x1Um, seg.y1Um, seg.x2Um, seg.y2Um);
      }
    }
  }

  emitLayerGraphics(w, doc, silkLayer, frame);

  const fn = side === 'top' ? 'Legend,Top' : 'Legend,Bot';
  return w.emit(fn, `${silkLayer} Silkscreen`);
}

function emitEdgeCutsLayer(doc: ShieldDocument, frame: FabFrame): string {
  const w = new GerberWriter();
  const eff = resolveEffectiveOutline(doc);
  w.selectCircle(150);
  w.polygonOutline(toFabPolygon(eff.outline.polygon, frame));
  for (const cut of eff.outline.cutouts) {
    if (cut.polygon.length >= 3) {
      w.polygonOutline(toFabPolygon(cut.polygon, frame));
    }
  }
  for (const chain of eff.openChains) {
    for (let i = 0; i < chain.length - 1; i++) {
      const a = toFabCoordsUm(chain[i].xUm, chain[i].yUm, frame);
      const b = toFabCoordsUm(chain[i + 1].xUm, chain[i + 1].yUm, frame);
      w.line(a.xUm, a.yUm, b.xUm, b.yUm);
    }
  }
  return w.emit('Profile,NP', 'Edge.Cuts Board Outline & Cutouts');
}

/**
 * Generates a complete, fab-ready 7-layer Gerber RS-274X set (`%FSLAX46Y46*%`, mm)
 * aligned identically with Excellon PTH/NPTH and Pick-and-Place CPL.
 */
export function generateShieldGerbers(
  doc: ShieldDocument,
  board: BoardProfile,
  cachedIslands?: ReadonlyArray<ComputedPourIsland>
): GerberLayerSet {
  const frame = createFabFrame(doc);
  const pads = resolveAllPads(doc);
  const islands = cachedIslands ?? computeShieldCopperPours(doc, board).islands;

  return {
    fCu: emitCopperLayer(doc, pads, islands, 'F.Cu', frame),
    bCu: emitCopperLayer(doc, pads, islands, 'B.Cu', frame),
    fMask: emitMaskLayer(pads, 'F.Cu', frame, 50),
    bMask: emitMaskLayer(pads, 'B.Cu', frame, 50),
    fSilkS: emitSilkscreenLayer(doc, 'top', frame),
    bSilkS: emitSilkscreenLayer(doc, 'bottom', frame),
    edgeCuts: emitEdgeCutsLayer(doc, frame)
  };
}
