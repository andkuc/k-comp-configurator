// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Lab CNC Isolation-Milling SVG Exporter (clipper2-ts Offsets, Inkscape-Safe, Exact mm, Zero <filter>)
import {
  EndType,
  FillRule,
  JoinType,
  ellipse,
  inflatePaths,
  intersect,
  union,
  type Path64,
  type Paths64
} from 'clipper2-ts';
import type { BoardProfile, CopperLayerId, IntUm, PointUm, ShieldDocument } from '../../../types';
import { computeShieldCopperPours, type ComputedPourIsland } from '../copper-pour';
import { resolveEffectiveOutline } from '../edge-cuts';
import { flattenGraphicItem } from '../graphics-geom';
import { resolveAllPads, type ResolvedPad } from '../routing/geom';
import { createFabFrame } from './coords';

export interface CncIsolationOptions {
  readonly toolDiameterUm?: IntUm;
  readonly passes?: 1 | 2;
  readonly mirrorX?: boolean;
  readonly cachedIslands?: ReadonlyArray<ComputedPourIsland>;
}

function escAttr(raw: string): string {
  return raw.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function makePadPoly64(pad: ResolvedPad): Path64 {
  if (pad.shape === 'circle' || pad.shape === 'oval') {
    const r = Math.max(50, Math.round(Math.max(pad.widthUm, pad.heightUm) / 2));
    return ellipse({ x: Math.round(pad.xUm), y: Math.round(pad.yUm) }, r, r, 16);
  }
  const hw = pad.widthUm / 2;
  const hh = pad.heightUm / 2;
  const rad = (pad.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh]
  ].map(([lx, ly]) => ({
    x: Math.round(pad.xUm + lx * cos - ly * sin),
    y: Math.round(pad.yUm + lx * sin + ly * cos)
  }));
}

function pathToSvgD(
  pts: ReadonlyArray<{ x: number; y: number }>,
  minX: IntUm,
  minY: IntUm,
  widthUm: IntUm,
  marginMm: number,
  mirrorX: boolean
): string {
  if (pts.length < 3) return '';
  const mapX = (xUm: number): string => {
    const rel = mirrorX ? widthUm - (xUm - minX) : xUm - minX;
    return (rel / 1000 + marginMm).toFixed(3);
  };
  const mapY = (yUm: number): string => ((yUm - minY) / 1000 + marginMm).toFixed(3);
  const parts = [`M${mapX(pts[0].x)} ${mapY(pts[0].y)}`];
  for (let i = 1; i < pts.length; i++) {
    parts.push(`L${mapX(pts[i].x)} ${mapY(pts[i].y)}`);
  }
  parts.push('Z');
  return parts.join(' ');
}

function polyUmToSvgD(
  pts: ReadonlyArray<PointUm>,
  minX: IntUm,
  minY: IntUm,
  widthUm: IntUm,
  marginMm: number,
  mirrorX: boolean
): string {
  return pathToSvgD(
    pts.map((p) => ({ x: p.xUm, y: p.yUm })),
    minX,
    minY,
    widthUm,
    marginMm,
    mirrorX
  );
}

/**
 * Generates an Inkscape-/FlatCAM-ready CNC Isolation Milling SVG in exact physical millimeters
 * (`1 user unit = 1 mm`, zero `<filter>` elements) by computing real Clipper2 union & offset contours.
 */
export function generateShieldCncIsolationSvg(
  doc: ShieldDocument,
  board: BoardProfile,
  layer: CopperLayerId = 'B.Cu',
  opts: CncIsolationOptions = {}
): string {
  const frame = createFabFrame(doc);
  const marginMm = 5;
  const totalW = (frame.widthMm + marginMm * 2).toFixed(3);
  const totalH = (frame.heightMm + marginMm * 2).toFixed(3);
  const mirrorX = opts.mirrorX ?? false;

  const toolDiamUm = opts.toolDiameterUm ?? Math.max(200, Math.min(400, Math.round(doc.rules.minClearanceUm * 0.85)));
  const toolRadiusUm = Math.round(toolDiamUm / 2);
  const passes = opts.passes ?? 1;

  const pads = resolveAllPads(doc);
  const effOutline = resolveEffectiveOutline(doc).outline;
  const islands = (opts.cachedIslands ?? computeShieldCopperPours(doc, board).islands).filter((i) => i.layer === layer);
  const boardClip: Paths64 = [effOutline.polygon.map((p) => ({ x: Math.round(p.xUm), y: Math.round(p.yUm) }))];

  // Group all copper geometry on this layer by netId so connected copper merges cleanly before isolation offsetting
  const copperByNet = new Map<string, Paths64>();
  const addPoly = (netKey: string, p: Path64): void => {
    let list = copperByNet.get(netKey);
    if (!list) {
      list = [];
      copperByNet.set(netKey, list);
    }
    list.push(p);
  };

  for (const pad of pads) {
    if (pad.kind === 'npth' || !pad.layers.includes(layer)) continue;
    addPoly(pad.netId || `unnet_${pad.key}`, makePadPoly64(pad));
  }
  for (const tr of doc.traces) {
    if (tr.layer !== layer) continue;
    const line: Path64 = [
      { x: Math.round(tr.x1Um), y: Math.round(tr.y1Um) },
      { x: Math.round(tr.x2Um), y: Math.round(tr.y2Um) }
    ];
    for (const p of inflatePaths([line], Math.round(tr.widthUm / 2), JoinType.Round, EndType.Round, 2, 120)) {
      addPoly(tr.netId, p);
    }
  }
  for (const v of doc.vias) {
    addPoly(v.netId, ellipse({ x: Math.round(v.xUm), y: Math.round(v.yUm) }, Math.round(v.diameterUm / 2), Math.round(v.diameterUm / 2), 16));
  }
  for (const isl of islands) {
    addPoly(isl.netId, isl.outer.map((p) => ({ x: Math.round(p.xUm), y: Math.round(p.yUm) })));
  }
  for (const g of doc.graphics) {
    if (g.layer !== layer) continue;
    const gKey = g.netId || `gfx_${g.id}`;
    const flat = flattenGraphicItem(g);
    for (const seg of flat.segments) {
      const line: Path64 = [{ x: seg.x1Um, y: seg.y1Um }, { x: seg.x2Um, y: seg.y2Um }];
      for (const p of inflatePaths([line], Math.round(seg.widthUm / 2), JoinType.Round, EndType.Round, 2, 120)) {
        addPoly(gKey, p);
      }
    }
    for (const poly of flat.filledPolygons) {
      if (poly.length >= 3) addPoly(gKey, poly.map((p) => ({ x: Math.round(p.xUm), y: Math.round(p.yUm) })));
    }
  }

  const refPaths: string[] = [];
  const toolPaths: string[] = [];

  for (const shapes of copperByNet.values()) {
    const merged = union(shapes, FillRule.NonZero);
    for (const mp of merged) {
      const d = pathToSvgD(mp, frame.bounds.minX, frame.bounds.minY, frame.widthUm, marginMm, mirrorX);
      if (d) refPaths.push(`<path d="${d}"/>`);
    }
    for (let pass = 0; pass < passes; pass++) {
      const offsetUm = toolRadiusUm + pass * Math.round(toolDiamUm * 0.75);
      const iso = intersect(
        inflatePaths(merged, offsetUm, JoinType.Round, EndType.Polygon, 2, 120),
        boardClip,
        FillRule.NonZero
      );
      for (const ip of iso) {
        const d = pathToSvgD(ip, frame.bounds.minX, frame.bounds.minY, frame.widthUm, marginMm, mirrorX);
        if (d) toolPaths.push(`<path d="${d}"/>`);
      }
    }
  }

  const mapX = (xUm: IntUm): string => {
    const rel = mirrorX ? frame.widthUm - (xUm - frame.bounds.minX) : xUm - frame.bounds.minX;
    return (rel / 1000 + marginMm).toFixed(3);
  };
  const mapY = (yUm: IntUm): string => ((yUm - frame.bounds.minY) / 1000 + marginMm).toFixed(3);

  const drillElems: string[] = [];
  for (const pad of pads) {
    if (!pad.drillUm || pad.drillUm <= 0) continue;
    drillElems.push(`<circle cx="${mapX(pad.xUm)}" cy="${mapY(pad.yUm)}" r="${(pad.drillUm / 2000).toFixed(3)}"/>`);
  }
  for (const v of doc.vias) {
    drillElems.push(`<circle cx="${mapX(v.xUm)}" cy="${mapY(v.yUm)}" r="${(v.drillUm / 2000).toFixed(3)}"/>`);
  }

  const outlineD = polyUmToSvgD(effOutline.polygon, frame.bounds.minX, frame.bounds.minY, frame.widthUm, marginMm, mirrorX);
  const cutoutDs = effOutline.cutouts
    .map((c) => polyUmToSvgD(c.polygon, frame.bounds.minX, frame.bounds.minY, frame.widthUm, marginMm, mirrorX))
    .filter(Boolean)
    .map((d) => `<path d="${d}"/>`)
    .join('\n    ');

  const strokeCol = layer === 'F.Cu' ? '#dc2626' : '#2563eb';
  const titleText = `CNC Isolation Milling — ${board.shortName} (${layer}${mirrorX ? ', Mirrored X' : ''}, Tool Ø${(toolDiamUm / 1000).toFixed(2)} mm)`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}mm" height="${totalH}mm" viewBox="0 0 ${totalW} ${totalH}">
  <title>${escAttr(titleText)}</title>
  <rect x="0" y="0" width="${totalW}" height="${totalH}" fill="#ffffff"/>
  <g id="layer-copper-reference" fill="${strokeCol}" fill-opacity="0.14" stroke="none">
    ${refPaths.join('\n    ')}
  </g>
  <g id="layer-isolation-toolpaths" fill="none" stroke="${strokeCol}" stroke-width="0.20" stroke-linejoin="round">
    ${toolPaths.join('\n    ')}
  </g>
  <g id="layer-board-outline" fill="none" stroke="#0f172a" stroke-width="0.25">
    <path d="${outlineD}"/>
    ${cutoutDs}
  </g>
  <g id="layer-drills" fill="none" stroke="#16a34a" stroke-width="0.15">
    ${drillElems.join('\n    ')}
  </g>
  <text x="${marginMm.toFixed(1)}" y="3.4" font-family="monospace" font-size="2.2" fill="#334155">${escAttr(titleText)}</text>
</svg>
`;
}
