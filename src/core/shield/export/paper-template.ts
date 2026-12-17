// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Calibrated 1:1 Paper Test-Fit Template Exporter (Decision 7A, Exact mm, Inkscape-Safe, Zero <filter>)
import type { BoardProfile, IntUm, PointUm, ShieldDocument } from '../../../types';
import { resolveEffectiveOutline } from '../edge-cuts';
import { getFootprintDef } from '../footprints';
import { flattenGraphicItem } from '../graphics-geom';
import { getPartCourtyardBoundsUm, mmToUm } from '../model';
import { resolveAllPads } from '../routing/geom';
import { createFabFrame } from './coords';

function escXml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function mapPolyPoints(pts: ReadonlyArray<PointUm>, offXMm: number, offYMm: number): string {
  return pts.map((p) => `${(p.xUm / 1000 + offXMm).toFixed(3)},${(p.yUm / 1000 + offYMm).toFixed(3)}`).join(' ');
}

/**
 * Generates a calibrated 1:1 millimeter SVG paper test-fit sheet (`1 user unit = 1.000 mm`)
 * with 50 mm horizontal & vertical verification rulers, exact header drill crosshairs,
 * board cutouts, mounting holes, and base-board keep-out outlines (Decision 7A).
 */
export function generateShieldPaperTemplateSvg(
  doc: ShieldDocument,
  board: BoardProfile,
  projectName = 'K-Comp Shield'
): string {
  const frame = createFabFrame(doc);
  const mech = board.mechanical;

  // Frame covers the shield outline with generous margins for 50 mm calibration bars & cut marks
  const marginLeft = 18;
  const marginTop = 26;
  const marginRight = 14;
  const marginBottom = 18;

  const minXMm = frame.bounds.minX / 1000;
  const minYMm = frame.bounds.minY / 1000;
  const offX = marginLeft - minXMm;
  const offY = marginTop - minYMm;

  const sheetW = Math.max(92, Number((frame.widthMm + marginLeft + marginRight).toFixed(2)));
  const sheetH = Math.max(88, Number((frame.heightMm + marginTop + marginBottom).toFixed(2)));

  const mapX = (xUm: IntUm): number => xUm / 1000 + offX;
  const mapY = (yUm: IntUm): number => yUm / 1000 + offY;

  // 1. Horizontal 50.0 mm calibration ruler (with 10 mm graduations)
  const hCalY = 16;
  const hCalTicks: string[] = [];
  for (let mm = 0; mm <= 50; mm += 10) {
    const tx = marginLeft + mm;
    hCalTicks.push(`<line x1="${tx.toFixed(2)}" y1="${(hCalY - 2.4).toFixed(2)}" x2="${tx.toFixed(2)}" y2="${(hCalY + 2.4).toFixed(2)}" stroke="#0f172a" stroke-width="0.3"/>`);
    hCalTicks.push(`<text x="${tx.toFixed(2)}" y="${(hCalY - 3.2).toFixed(2)}" text-anchor="middle" font-family="monospace" font-size="2.3" fill="#0f172a">${mm}</text>`);
  }

  // 2. Vertical 50.0 mm calibration ruler
  const vCalX = 10;
  const vCalY0 = marginTop;
  const vCalTicks: string[] = [];
  for (let mm = 0; mm <= 50; mm += 10) {
    const ty = vCalY0 + mm;
    vCalTicks.push(`<line x1="${(vCalX - 2.2).toFixed(2)}" y1="${ty.toFixed(2)}" x2="${(vCalX + 2.2).toFixed(2)}" y2="${ty.toFixed(2)}" stroke="#0f172a" stroke-width="0.3"/>`);
    vCalTicks.push(`<text x="${(vCalX - 2.8).toFixed(2)}" y="${(ty + 0.8).toFixed(2)}" text-anchor="end" font-family="monospace" font-size="2.1" fill="#0f172a">${mm}</text>`);
  }

  // 3. Base-board reference keep-outs (clipped loosely to sheet visibility)
  const keepOutElems: string[] = [];
  if (mech?.keepOutZones) {
    for (const z of mech.keepOutZones) {
      const rx = mapX(mmToUm(z.xMm));
      const ry = mapY(mmToUm(z.yMm));
      if (rx + z.widthMm < 0 || ry + z.heightMm < 0 || rx > sheetW || ry > sheetH) continue;
      keepOutElems.push(
        `<rect x="${rx.toFixed(3)}" y="${ry.toFixed(3)}" width="${z.widthMm.toFixed(3)}" height="${z.heightMm.toFixed(3)}" fill="none" stroke="#94a3b8" stroke-width="0.18" stroke-dasharray="1.5,1.2"/>`
      );
    }
  }

  // 4. Shield cutting outline & cutouts (including closed user Edge.Cuts loops)
  const eff = resolveEffectiveOutline(doc);
  const outlinePoly = `<polygon points="${mapPolyPoints(eff.outline.polygon, offX, offY)}" fill="none" stroke="#0f172a" stroke-width="0.35"/>`;
  const cutoutPolys = eff.outline.cutouts
    .map(
      (c) =>
        `<polygon points="${mapPolyPoints(c.polygon, offX, offY)}" fill="none" stroke="#b45309" stroke-width="0.30" stroke-dasharray="2.2,1.2"/>`
    )
    .join('\n    ');

  // 4b. Top silkscreen custom graphics (text, wires, arcs, circles, polygons, SVG logos)
  const silkElems: string[] = [];
  for (const g of doc.graphics) {
    if (g.layer !== 'F.SilkS') continue;
    const flat = flattenGraphicItem(g);
    for (const seg of flat.segments) {
      silkElems.push(
        `<line x1="${mapX(seg.x1Um).toFixed(3)}" y1="${mapY(seg.y1Um).toFixed(3)}" x2="${mapX(seg.x2Um).toFixed(3)}" y2="${mapY(seg.y2Um).toFixed(3)}" stroke="#1e293b" stroke-width="${Math.max(0.12, seg.widthUm / 1000).toFixed(3)}" stroke-linecap="round"/>`
      );
    }
    for (const poly of flat.filledPolygons) {
      if (poly.length >= 3) {
        silkElems.push(`<polygon points="${mapPolyPoints(poly, offX, offY)}" fill="#1e293b" stroke="none"/>`);
      }
    }
  }

  // 5. Locked header & mounting-hole precision drill crosshairs
  const pads = resolveAllPads(doc);
  const drillMarkers: string[] = [];
  for (const pad of pads) {
    if (!pad.drillUm || pad.drillUm <= 0) continue;
    const cx = mapX(pad.xUm);
    const cy = mapY(pad.yUm);
    const r = pad.drillUm / 2000;
    const cross = Math.max(0.9, r + 0.45);
    const isHdr = pad.partRole === 'base-header';
    const col = pad.kind === 'npth' ? '#0f172a' : (isHdr ? '#dc2626' : '#334155');

    drillMarkers.push(`<circle cx="${cx.toFixed(3)}" cy="${cy.toFixed(3)}" r="${r.toFixed(3)}" fill="none" stroke="${col}" stroke-width="${isHdr ? '0.24' : '0.16'}"/>`);
    drillMarkers.push(`<line x1="${(cx - cross).toFixed(3)}" y1="${cy.toFixed(3)}" x2="${(cx + cross).toFixed(3)}" y2="${cy.toFixed(3)}" stroke="${col}" stroke-width="0.14"/>`);
    drillMarkers.push(`<line x1="${cx.toFixed(3)}" y1="${(cy - cross).toFixed(3)}" x2="${cx.toFixed(3)}" y2="${(cy + cross).toFixed(3)}" stroke="${col}" stroke-width="0.14"/>`);

    // Highlight Pin-1 of each base header with a crisp square box for anti-mirror verification
    if (isHdr && pad.padId === '1') {
      drillMarkers.push(
        `<rect x="${(cx - 1.1).toFixed(3)}" y="${(cy - 1.1).toFixed(3)}" width="2.200" height="2.200" fill="none" stroke="#dc2626" stroke-width="0.24"/>`
      );
    }
  }

  // 6. Component courtyards & RefDes
  const partOutlines: string[] = [];
  for (const part of doc.parts) {
    const fp = getFootprintDef(part.footprintId);
    const b = getPartCourtyardBoundsUm(part, fp);
    const x = mapX(b.minX);
    const y = mapY(b.minY);
    const w = (b.maxX - b.minX) / 1000;
    const h = (b.maxY - b.minY) / 1000;
    const isHdr = part.role === 'base-header';
    partOutlines.push(
      `<rect x="${x.toFixed(3)}" y="${y.toFixed(3)}" width="${w.toFixed(3)}" height="${h.toFixed(3)}" fill="none" stroke="${isHdr ? '#dc2626' : '#64748b'}" stroke-width="${isHdr ? '0.24' : '0.16'}" stroke-dasharray="${isHdr ? '' : '1.0,0.8'}"/>`
    );
    partOutlines.push(
      `<text x="${(x + w / 2).toFixed(3)}" y="${(y - 0.8).toFixed(3)}" text-anchor="middle" font-family="monospace" font-size="2.0" fill="${isHdr ? '#b91c1c' : '#334155'}">${escXml(part.refDes)}</text>`
    );
  }

  const headerLine = `1:1 PAPER TEST-FIT — ${projectName} (${board.shortName}, ${frame.widthMm.toFixed(1)} × ${frame.heightMm.toFixed(1)} mm)`;
  const calNote = 'Print at 100% / Actual Size (disable Fit-to-Page). Verify 50.0 mm rulers before cutting & dry-fitting onto base board.';

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${sheetW.toFixed(2)}mm" height="${sheetH.toFixed(2)}mm" viewBox="0 0 ${sheetW.toFixed(2)} ${sheetH.toFixed(2)}">
  <title>${escXml(headerLine)}</title>
  <rect x="0" y="0" width="${sheetW.toFixed(2)}" height="${sheetH.toFixed(2)}" fill="#ffffff"/>
  <g id="layer-calibration">
    <text x="${marginLeft}" y="5.8" font-family="sans-serif" font-size="3.0" font-weight="700" fill="#0f172a">${escXml(headerLine)}</text>
    <text x="${marginLeft}" y="9.5" font-family="sans-serif" font-size="2.1" fill="#475569">${escXml(calNote)}</text>
    <line x1="${marginLeft}" y1="${hCalY}" x2="${marginLeft + 50}" y2="${hCalY}" stroke="#0f172a" stroke-width="0.45"/>
    ${hCalTicks.join('\n    ')}
    <text x="${marginLeft + 52}" y="${hCalY + 0.8}" font-family="monospace" font-size="2.3" font-weight="700" fill="#0f172a">50.0 mm CHECK</text>
    <line x1="${vCalX}" y1="${vCalY0}" x2="${vCalX}" y2="${vCalY0 + 50}" stroke="#0f172a" stroke-width="0.45"/>
    ${vCalTicks.join('\n    ')}
  </g>
  <g id="layer-base-keepouts">
    ${keepOutElems.join('\n    ')}
  </g>
  <g id="layer-shield-cut">
    ${outlinePoly}
    ${cutoutPolys}
  </g>
  <g id="layer-silkscreen">
    ${silkElems.join('\n    ')}
  </g>
  <g id="layer-parts">
    ${partOutlines.join('\n    ')}
  </g>
  <g id="layer-drills">
    ${drillMarkers.join('\n    ')}
  </g>
</svg>
`;
}

/** Wraps the calibrated 1:1 SVG into a clean print-ready A4 HTML wrapper enforcing exact physical mm dimensions. */
export function generatePrintablePaperTemplateHtml(
  doc: ShieldDocument,
  board: BoardProfile,
  projectName = 'K-Comp Shield'
): string {
  const svg = generateShieldPaperTemplateSvg(doc, board, projectName);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>${escXml(projectName)} — 1:1 Paper Test-Fit</title>
<style>
  @page { size: A4; margin: 10mm; }
  body { margin: 0; padding: 12px; font-family: system-ui, sans-serif; background: #f8fafc; color: #0f172a; }
  .bar { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; }
  button { padding: 6px 12px; border-radius: 6px; border: 1px solid #0284c7; background: #0284c7; color: #fff; font-weight: 600; cursor: pointer; }
  .sheet { background: #fff; display: inline-block; box-shadow: 0 2px 10px rgba(15,23,42,0.12); }
  @media print { body { background: #fff; padding: 0; } .bar { display: none; } .sheet { box-shadow: none; } }
</style>
</head>
<body>
<div class="bar">
  <button type="button" onclick="window.print()">Print 1:1 (Actual Size / 100%)</button>
  <span>Disable "Fit to Page" in your print dialog and verify the 50.0 mm rulers with a physical ruler.</span>
</div>
<div class="sheet">${svg}</div>
</body>
</html>
`;
}
