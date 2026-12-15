// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Zero-Dependency KiCad 8 (.kicad_pcb) S-Expression Exporter (Decision 6A — Zero-Lock-In Escape Hatch)
import type { BoardProfile, IntUm, PointUm, ShieldDocument } from '../../../types';
import { computeShieldCopperPours, type ComputedPourIsland } from '../copper-pour';
import { getFootprintDef } from '../footprints';
import { getOutlineBoundsUm } from '../model';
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

/**
 * Generates a valid, self-contained KiCad 7/8 `.kicad_pcb` S-Expression board file
 * covering layers, nets, footprints (pads + silkscreen), Edge.Cuts outline & cutouts,
 * 2-layer traces, vias, copper zones (with filled polygons), and silkscreen text/QR graphics.
 */
export function generateShieldKicadPcb(
  doc: ShieldDocument,
  board: BoardProfile,
  cachedIslands?: ReadonlyArray<ComputedPourIsland>
): string {
  const ob = getOutlineBoundsUm(doc.outline.polygon);
  // Shift onto positive KiCad A4 sheet origin (50 mm, 50 mm); KiCad uses Y-down just like ShieldDocument!
  const offXUm = 50000 - ob.minX;
  const offYUm = 50000 - ob.minY;
  const mapX = (xUm: IntUm): string => fmtMm(xUm + offXUm);
  const mapY = (yUm: IntUm): string => fmtMm(yUm + offYUm);

  const islands = cachedIslands ?? computeShieldCopperPours(doc, board).islands;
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
    const kRot = ((360 - (part.rotationDeg % 360)) + 360) % 360;

    lines.push(
      `  (footprint "KComp:${escSexp(fp.id)}"`,
      `    (layer "${layer}")`,
      `    (at ${mapX(part.xUm)} ${mapY(part.yUm)}${kRot ? ` ${kRot}` : ''})`,
      `    (property "Reference" "${escSexp(part.refDes)}" (at 0 -2.2 0) (layer "${silkLayer}") (effects (font (size 1 1) (thickness 0.15))))`,
      `    (property "Value" "${escSexp(part.valueLabel)}" (at 0 2.2 0) (layer "${silkLayer}") (effects (font (size 0.9 0.9) (thickness 0.15))))`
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
      const netId = part.padNets[pad.id] || '';
      const nNum = netIndex.get(netId) ?? 0;
      const nName = nNum > 0 ? netId : '';
      const px = fmtMm(part.side === 'bottom' ? -pad.xUm : pad.xUm);
      const py = fmtMm(pad.yUm);
      const pw = fmtMm(pad.widthUm);
      const ph = fmtMm(pad.heightUm);
      const kType = pad.kind === 'npth' ? 'np_thru_hole' : (pad.kind === 'smd' ? 'smd' : 'thru_hole');
      const kLayers =
        pad.kind === 'npth'
          ? '"*.Cu" "*.Mask"'
          : pad.kind === 'tht'
            ? '"*.Cu" "*.Mask"'
            : part.side === 'bottom'
              ? '"B.Cu" "B.Mask"'
              : '"F.Cu" "F.Mask"';
      const drillSpec = pad.drillUm ? ` (drill ${fmtMm(pad.drillUm)})` : '';
      const rrSpec = pad.shape === 'roundrect' ? ` (roundrect_rratio ${pad.cornerRatio ?? 0.25})` : '';
      const netSpec = pad.kind === 'npth' ? '' : ` (net ${nNum} "${escSexp(nName)}")`;
      lines.push(
        `    (pad "${escSexp(pad.id)}" ${kType} ${padShapeKiCad(pad.shape)} (at ${px} ${py}) (size ${pw} ${ph})${drillSpec} (layers ${kLayers})${rrSpec}${netSpec})`
      );
    }

    lines.push(`  )`);
  }

  // 3. Board Outline & Cutouts on Edge.Cuts
  const emitPolyLines = (pts: ReadonlyArray<PointUm>, layer: string, widthUm: IntUm): void => {
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      lines.push(
        `  (gr_line (start ${mapX(a.xUm)} ${mapY(a.yUm)}) (end ${mapX(b.xUm)} ${mapY(b.yUm)}) (stroke (width ${fmtMm(widthUm)}) (type solid)) (layer "${layer}"))`
      );
    }
  };
  emitPolyLines(doc.outline.polygon, 'Edge.Cuts', 150);
  for (const c of doc.outline.cutouts) {
    if (c.polygon.length >= 3) emitPolyLines(c.polygon, 'Edge.Cuts', 150);
  }

  // 4. Silkscreen Graphics (Text & Vector QR Codes)
  for (const g of doc.graphics) {
    if (g.kind === 'text' && g.text) {
      const h = fmtMm(g.heightUm ?? 1100);
      const sw = fmtMm(g.strokeWidthUm ?? 160);
      lines.push(
        `  (gr_text "${escSexp(g.text)}" (at ${mapX(g.xUm)} ${mapY(g.yUm)}) (layer "${g.layer}") (effects (font (size ${h} ${h}) (thickness ${sw}))))`
      );
    } else if (g.kind === 'qr-project' && g.text) {
      const qr = buildQrSilkscreenRectsUm(g.text, g.xUm, g.yUm, g.sizeUm ?? 9000);
      for (const rc of qr.rects) {
        lines.push(
          `  (gr_rect (start ${mapX(rc.xUm)} ${mapY(rc.yUm)}) (end ${mapX(rc.xUm + rc.widthUm)} ${mapY(rc.yUm + rc.heightUm)}) (stroke (width 0.05) (type solid)) (fill solid) (layer "${g.layer}"))`
        );
      }
    }
  }

  // 5. Traces
  for (const tr of doc.traces) {
    const nNum = netIndex.get(tr.netId) ?? 0;
    lines.push(
      `  (segment (start ${mapX(tr.x1Um)} ${mapY(tr.y1Um)}) (end ${mapX(tr.x2Um)} ${mapY(tr.y2Um)}) (width ${fmtMm(tr.widthUm)}) (layer "${tr.layer}") (net ${nNum}))`
    );
  }

  // 6. Vias
  for (const v of doc.vias) {
    const nNum = netIndex.get(v.netId) ?? 0;
    lines.push(
      `  (via (at ${mapX(v.xUm)} ${mapY(v.yUm)}) (size ${fmtMm(v.diameterUm)}) (drill ${fmtMm(v.drillUm)}) (layers "F.Cu" "B.Cu") (net ${nNum}))`
    );
  }

  // 7. Copper Zones (+ optional computed filled polygons)
  for (const z of doc.zones) {
    const nNum = netIndex.get(z.netId) ?? 0;
    const pts = z.polygon.map((p) => `(xy ${mapX(p.xUm)} ${mapY(p.yUm)})`).join(' ');
    const zoneIslands = islands.filter((i) => i.zoneId === z.id);
    lines.push(
      `  (zone`,
      `    (net ${nNum})`,
      `    (net_name "${escSexp(z.netId)}")`,
      `    (layer "${z.layer}")`,
      `    (priority ${z.priority})`,
      `    (connect_pads ${z.thermalRelief ? '' : 'yes '}(clearance ${fmtMm(z.clearanceUm)}))`,
      `    (min_thickness ${fmtMm(doc.rules.minTraceWidthUm)})`,
      `    (fill yes (thermal_gap ${fmtMm(z.thermalGapUm)}) (thermal_bridge_width ${fmtMm(z.thermalSpokeWidthUm)}))`,
      `    (polygon (pts ${pts}))`
    );
    for (const isl of zoneIslands) {
      const fpts = isl.outer.map((p) => `(xy ${mapX(p.xUm)} ${mapY(p.yUm)})`).join(' ');
      lines.push(`    (filled_polygon (layer "${z.layer}") (pts ${fpts}))`);
    }
    lines.push(`  )`);
  }

  lines.push(`)`);
  return `${lines.join('\n')}\n`;
}
