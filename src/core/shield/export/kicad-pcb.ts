// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Zero-Dependency KiCad 8 (.kicad_pcb) S-Expression Exporter (Decision 6A — Zero-Lock-In Escape Hatch)
import type { BoardProfile, FootprintPadDef, IntUm, PlacedShieldPart, PointUm, ShieldDocument } from '../../../types';
import { autoSilkscreenLabelToGraphic, getAutoSilkscreenLabels } from '../auto-silkscreen';
import { computeShieldCopperPours, getZonePolygonUm, type ComputedCopperPourReport } from '../copper-pour';
import { resolveEffectiveOutline } from '../edge-cuts';
import { getFootprintDef } from '../footprints';
import { flattenGraphicItem } from '../graphics-geom';
import { getOutlineBoundsUm } from '../model';
import { arcMidpointUm, type OutlineContour } from '../outline-fillet';
import { rankZonesForKicad } from '../pour-order';
import { fractureIslandUm } from './fracture';
import { buildQrSilkscreenRectsUm } from './qr-silkscreen';

function escSexp(raw: string): string {
  return raw.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replace(/[\r\n]+/g, ' ');
}

function fmtMm(um: IntUm): string {
  return (um / 1000).toFixed(4);
}

function padShapeKiCad(shape: string): string {
  if (shape === 'rect') return 'rect';
  if (shape === 'roundrect') return 'roundrect';
  if (shape === 'oval') return 'oval';
  return 'circle';
}

/** KiCad counts angles the other way round. */
const kicadAngle = (deg: number): number => (360 - (((deg % 360) + 360) % 360)) % 360;

const angleSuffix = (angle: number): string => (angle ? ` ${angle}` : '');

/** One pad of a footprint: its place is seen from the part, but its angle from the board (#206). */
function padLine(pad: FootprintPadDef, part: PlacedShieldPart, netNo: number, netName: string): string {
  const isBottom = part.side === 'bottom';
  const angle = kicadAngle(part.rotationDeg);
  const type = { npth: 'np_thru_hole', smd: 'smd', tht: 'thru_hole' }[pad.kind];
  const smdLayers = isBottom ? '"B.Cu" "B.Mask"' : '"F.Cu" "F.Mask"';
  const drill = pad.drillUm ? ` (drill ${fmtMm(pad.drillUm)})` : '';
  const corner = pad.shape === 'roundrect' ? ` (roundrect_rratio ${pad.cornerRatio ?? 0.25})` : '';
  const net = pad.kind === 'npth' ? '' : ` (net ${netNo} "${escSexp(netName)}")`;
  // KiCad turns the spokes of round pads by 45° on its own. Filled again there, a pin between two others lost its joint (#203).
  // Ours always point along the edges of the board, and the angle is counted from the pad.
  const spokes = pad.kind !== 'npth' && pad.shape === 'circle' ? ` (thermal_bridge_angle ${90 - (angle % 90)})` : '';
  return (
    `    (pad "${escSexp(pad.id)}" ${type} ${padShapeKiCad(pad.shape)} (at ${fmtMm(isBottom ? -pad.xUm : pad.xUm)} ${fmtMm(pad.yUm)}${angleSuffix(angle)})` +
    ` (size ${fmtMm(pad.widthUm)} ${fmtMm(pad.heightUm)})${drill} (layers ${pad.kind === 'smd' ? smdLayers : '"*.Cu" "*.Mask"'})${corner}${net}${spokes})`
  );
}

/**
 * Generates a valid, self-contained KiCad 7/8 `.kicad_pcb` S-Expression board file
 * covering layers, nets, footprints (pads + silkscreen), Edge.Cuts outline & cutouts,
 * 2-layer traces, vias, copper zones (with filled polygons), and silkscreen text/QR graphics.
 */
export function generateShieldKicadPcb(
  doc: ShieldDocument,
  board: BoardProfile,
  cachedPours?: Pick<ComputedCopperPourReport, 'islands' | 'emptyZoneIds'>
): string {
  const eff = resolveEffectiveOutline(doc);
  const ob = getOutlineBoundsUm(eff.outline.polygon);
  // Shift onto positive KiCad A4 sheet origin (50 mm, 50 mm); KiCad uses Y-down just like ShieldDocument!
  const offXUm = 50000 - ob.minX;
  const offYUm = 50000 - ob.minY;
  const mapX = (xUm: IntUm): string => fmtMm(xUm + offXUm);
  const mapY = (yUm: IntUm): string => fmtMm(yUm + offYUm);

  const { islands, emptyZoneIds } = cachedPours ?? computeShieldCopperPours(doc, board);
  const netIndex = new Map<string, number>();
  const netLabels = new Map<string, string>();
  const lines: string[] = [
    `(kicad_pcb`,
    `  (version 20240108)`,
    `  (generator "kcomp-configurator")`,
    `  (generator_version "0.5.0")`,
    `  (general`,
    `    (thickness ${fmtMm(doc.outline.thicknessUm || 1600)})`,
    `    (legacy_teardrops no)`,
    `  )`,
    `  (paper "A4")`,
    `  (title_block`,
    `    (title "${escSexp(`${board.shortName} Plug-In Shield`)}")`,
    `    (comment 1 "Preset: ${escSexp(doc.outline.presetId)} (${escSexp(doc.rules.profileId)})")`,
    `  )`,
    `  (layers`,
    `    (0 "F.Cu" signal)`,
    `    (31 "B.Cu" signal)`,
    `    (36 "B.SilkS" user "B.Silkscreen")`,
    `    (37 "F.SilkS" user "F.Silkscreen")`,
    `    (38 "B.Mask" user)`,
    `    (39 "F.Mask" user)`,
    `    (44 "Edge.Cuts" user)`,
    `    (46 "B.CrtYd" user "B.Courtyard")`,
    `    (47 "F.CrtYd" user "F.Courtyard")`,
    `    (48 "B.Fab" user)`,
    `    (49 "F.Fab" user)`,
    `  )`,
    `  (setup`,
    `    (pad_to_mask_clearance 0.05)`,
    `    (allow_soldermask_bridges_in_footprints no)`,
    `  )`,
    `  (net 0 "")`
  ];

  // 1. Net table
  doc.nets.forEach((n, idx) => {
    const num = idx + 1;
    netIndex.set(n.id, num);
    netLabels.set(n.id, n.label || n.id);
    lines.push(`  (net ${num} "${escSexp(n.id)}")`);
  });

  // 2. Footprints (parts, pads, drills, silkscreen)
  for (const part of doc.parts) {
    const fp = getFootprintDef(part.footprintId);
    if (!fp) continue;
    const layer = part.side === 'bottom' ? 'B.Cu' : 'F.Cu';
    const silkLayer = part.side === 'bottom' ? 'B.SilkS' : 'F.SilkS';
    // Reference/Value live on Fab: the printed labels are the automatic gr_text items below (#75)
    const fabLayer = part.side === 'bottom' ? 'B.Fab' : 'F.Fab';
    const mirrored = part.side === 'bottom' ? ' (justify mirror)' : '';

    lines.push(
      `  (footprint "KComp:${escSexp(fp.id)}"`,
      `    (layer "${layer}")`,
      `    (at ${mapX(part.xUm)} ${mapY(part.yUm)}${angleSuffix(kicadAngle(part.rotationDeg))})`,
      `    (property "Reference" "${escSexp(part.refDes)}" (at 0 -2.2 0) (layer "${fabLayer}") (effects (font (size 1 1) (thickness 0.15))${mirrored}))`,
      `    (property "Value" "${escSexp(part.valueLabel)}" (at 0 2.2 0) (layer "${fabLayer}") (effects (font (size 0.9 0.9) (thickness 0.15))${mirrored}))`
    );

    const mapLocalX = (xUm: IntUm): string => fmtMm(part.side === 'bottom' ? -xUm : xUm);
    for (const s of fp.silkscreen) {
      const sw = fmtMm(s.kind === 'line' ? (s.widthUm ?? 150) : (s.widthStrokeUm ?? 150));
      if (s.kind === 'line') {
        lines.push(`    (fp_line (start ${mapLocalX(s.x1Um)} ${fmtMm(s.y1Um)}) (end ${mapLocalX(s.x2Um)} ${fmtMm(s.y2Um)}) (stroke (width ${sw}) (type solid)) (layer "${silkLayer}"))`);
      } else if (s.kind === 'rect') {
        lines.push(`    (fp_rect (start ${mapLocalX(s.xUm)} ${fmtMm(s.yUm)}) (end ${mapLocalX(s.xUm + s.widthUm)} ${fmtMm(s.yUm + s.heightUm)}) (stroke (width ${sw}) (type solid)) (fill none) (layer "${silkLayer}"))`);
      } else if (s.kind === 'circle') {
        const cx = part.side === 'bottom' ? -s.cxUm : s.cxUm;
        lines.push(`    (fp_circle (center ${fmtMm(cx)} ${fmtMm(s.cyUm)}) (end ${fmtMm(cx + s.rUm)} ${fmtMm(s.cyUm)}) (stroke (width ${sw}) (type solid)) (fill none) (layer "${silkLayer}"))`);
      }
    }

    for (const pad of fp.pads) {
      const netNo = netIndex.get(part.padNets[pad.id] || '') ?? 0;
      lines.push(padLine(pad, part, netNo, netNo > 0 ? part.padNets[pad.id] : ''));
    }

    lines.push(`  )`);
  }

  // 3. Board Outline & Cutouts on Edge.Cuts (straight edges + exact fillet arcs)
  const pt = (p: PointUm): string => `${mapX(p.xUm)} ${mapY(p.yUm)}`;
  const emitContour = (segs: OutlineContour, layer: string, widthUm: IntUm): void => {
    const tail = `(stroke (width ${fmtMm(widthUm)}) (type solid)) (layer "${layer}"))`;
    for (const sg of segs) {
      lines.push(
        sg.kind === 'arc'
          ? `  (gr_arc (start ${pt(sg.from)}) (mid ${pt(arcMidpointUm(sg))}) (end ${pt(sg.to)}) ${tail}`
          : `  (gr_line (start ${pt(sg.from)}) (end ${pt(sg.to)}) ${tail}`
      );
    }
  };
  emitContour(eff.contours.outer, 'Edge.Cuts', 150);
  eff.outline.cutouts.forEach((c, i) => {
    if (c.polygon.length >= 3) emitContour(eff.contours.cutouts[i] ?? [], 'Edge.Cuts', 150);
  });
  for (const chain of eff.openChains) {
    for (let i = 0; i < chain.length - 1; i++) {
      lines.push(
        `  (gr_line (start ${mapX(chain[i].xUm)} ${mapY(chain[i].yUm)}) (end ${mapX(chain[i + 1].xUm)} ${mapY(chain[i + 1].yUm)}) (stroke (width 0.1500) (type solid)) (layer "Edge.Cuts"))`
      );
    }
  }

  // 4. Generic 5-Layer Graphics (Text, QR, Wire, Arc, Circle, Polygon, Flattened SVG/Logo) + automatic silk labels
  const autoItems = getAutoSilkscreenLabels(doc, board).map(autoSilkscreenLabelToGraphic);
  for (const g of [...doc.graphics, ...autoItems]) {
    if (g.layer === 'Edge.Cuts') continue; // Already emitted via effective outline & open chains above
    const sw = fmtMm(g.strokeWidthUm ?? 180);
    if (g.kind === 'text' && g.text) {
      const h = fmtMm(g.heightUm ?? 1200);
      const justifyParts: string[] = [];
      if (g.align === 'left') justifyParts.push('left');
      else if (g.align === 'right') justifyParts.push('right');
      if (g.mirror ?? (g.layer === 'B.SilkS' || g.layer === 'B.Cu')) justifyParts.push('mirror');
      const justSpec = justifyParts.length > 0 ? ` (justify ${justifyParts.join(' ')})` : '';
      lines.push(
        `  (gr_text "${escSexp(g.text)}" (at ${mapX(g.xUm)} ${mapY(g.yUm)}${angleSuffix(kicadAngle(g.rotationDeg ?? 0))}) (layer "${escSexp(g.layer)}") (effects (font (size ${h} ${h}) (thickness ${sw}))${justSpec}))`
      );
    } else if (g.kind === 'qr-project' && g.text) {
      const qr = buildQrSilkscreenRectsUm(g.text, g.xUm, g.yUm, g.sizeUm ?? 9000);
      for (const rc of qr.rects) {
        lines.push(
          `  (gr_rect (start ${mapX(rc.xUm)} ${mapY(rc.yUm)}) (end ${mapX(rc.xUm + rc.widthUm)} ${mapY(rc.yUm + rc.heightUm)}) (stroke (width 0.05) (type solid)) (fill solid) (layer "${escSexp(g.layer)}"))`
        );
      }
    } else if (g.kind === 'circle') {
      const r = Math.max(50, g.radiusUm ?? 1500);
      lines.push(
        `  (gr_circle (center ${mapX(g.xUm)} ${mapY(g.yUm)}) (end ${mapX(g.xUm + r)} ${mapY(g.yUm)}) (stroke (width ${sw}) (type solid)) (fill ${g.filled ? 'solid' : 'none'}) (layer "${escSexp(g.layer)}"))`
      );
    } else if (g.kind === 'arc') {
      const r = Math.max(50, g.radiusUm ?? 2000);
      const a0 = ((g.startAngleDeg ?? 0) * Math.PI) / 180;
      const a1 = ((g.endAngleDeg ?? 90) * Math.PI) / 180;
      let sweep = g.ccw ? -((((g.startAngleDeg ?? 0) - (g.endAngleDeg ?? 90)) % 360 + 360) % 360) : ((((g.endAngleDeg ?? 90) - (g.startAngleDeg ?? 0)) % 360 + 360) % 360);
      if (Math.abs(sweep) < 0.01) sweep = g.ccw ? -360 : 360;
      const aMid = a0 + ((sweep * Math.PI) / 180) * 0.5;
      const sx = Math.round(g.xUm + Math.cos(a0) * r);
      const sy = Math.round(g.yUm + Math.sin(a0) * r);
      const mx = Math.round(g.xUm + Math.cos(aMid) * r);
      const my = Math.round(g.yUm + Math.sin(aMid) * r);
      const ex = Math.round(g.xUm + Math.cos(a1) * r);
      const ey = Math.round(g.yUm + Math.sin(a1) * r);
      lines.push(
        `  (gr_arc (start ${mapX(sx)} ${mapY(sy)}) (mid ${mapX(mx)} ${mapY(my)}) (end ${mapX(ex)} ${mapY(ey)}) (stroke (width ${sw}) (type solid)) (layer "${escSexp(g.layer)}"))`
      );
    } else {
      const flat = flattenGraphicItem(g);
      for (const poly of flat.filledPolygons) {
        if (poly.length < 3) continue;
        const pStr = poly.map((p) => `(xy ${mapX(p.xUm)} ${mapY(p.yUm)})`).join(' ');
        lines.push(`  (gr_poly (pts ${pStr}) (stroke (width 0.05) (type solid)) (fill solid) (layer "${escSexp(g.layer)}"))`);
      }
      for (const seg of flat.segments) {
        lines.push(
          `  (gr_line (start ${mapX(seg.x1Um)} ${mapY(seg.y1Um)}) (end ${mapX(seg.x2Um)} ${mapY(seg.y2Um)}) (stroke (width ${fmtMm(seg.widthUm)}) (type solid)) (layer "${escSexp(g.layer)}"))`
        );
      }
    }
  }

  // 5. Traces
  for (const tr of doc.traces) {
    const nNum = netIndex.get(tr.netId) ?? 0;
    lines.push(
      `  (segment (start ${mapX(tr.x1Um)} ${mapY(tr.y1Um)}) (end ${mapX(tr.x2Um)} ${mapY(tr.y2Um)}) (width ${fmtMm(tr.widthUm)}) (layer "${escSexp(tr.layer)}") (net ${nNum}))`
    );
  }

  // 6. Vias
  for (const v of doc.vias) {
    const nNum = netIndex.get(v.netId) ?? 0;
    lines.push(
      `  (via (at ${mapX(v.xUm)} ${mapY(v.yUm)}) (size ${fmtMm(v.diameterUm)}) (drill ${fmtMm(v.drillUm)}) (layers "F.Cu" "B.Cu") (net ${nNum}))`
    );
  }

  // 7. Copper Zones (+ computed fills). KiCad takes a fill without `filled_areas_thickness no` for a drawing with a pen of
  // `min_thickness` and makes it wider (#200). A zone without copper stays out: KiCad fills every zone it finds again, also a
  // cleared one and one that was all dead copper (#206).
  const zones = doc.zones.filter((z) => z.poured !== false && !emptyZoneIds.includes(z.id));
  const zoneRanks = rankZonesForKicad(zones);
  for (const z of zones) {
    const nNum = netIndex.get(z.netId) ?? 0;
    const pts = getZonePolygonUm(doc, z).map((p) => `(xy ${mapX(p.xUm)} ${mapY(p.yUm)})`).join(' ');
    const zoneIslands = islands.filter((i) => i.zoneId === z.id);
    lines.push(
      `  (zone`,
      `    (net ${nNum})`,
      `    (net_name "${escSexp(z.netId)}")`,
      `    (layer "${escSexp(z.layer)}")`,
      `    (priority ${zoneRanks.get(z.id)})`,
      `    (connect_pads ${z.thermalRelief ? '' : 'yes '}(clearance ${fmtMm(z.clearanceUm)}))`,
      `    (min_thickness ${fmtMm(doc.rules.minTraceWidthUm)})`,
      `    (filled_areas_thickness no)`,
      `    (fill yes ${z.removeDeadCopper ? '' : '(island_removal_mode 1) '}(thermal_gap ${fmtMm(z.thermalGapUm)}) (thermal_bridge_width ${fmtMm(z.thermalSpokeWidthUm)}))`,
      `    (polygon (pts ${pts}))`
    );
    for (const isl of zoneIslands) {
      const fpts = fractureIslandUm(isl.outer, isl.holes).map((p) => `(xy ${mapX(p.xUm)} ${mapY(p.yUm)})`).join(' ');
      lines.push(`    (filled_polygon (layer "${escSexp(z.layer)}") (pts ${fpts}))`);
    }
    lines.push(`  )`);
  }

  lines.push(`)`);
  return `${lines.join('\n')}\n`;
}
