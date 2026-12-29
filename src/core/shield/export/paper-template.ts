// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Calibrated 1:1 Paper Test-Fit Template Exporter (Decision 7A, Exact mm, Inkscape-Safe, Zero <filter>)
import { html, joinHtml, type Html } from '../../html';
import type { BoardProfile, IntUm, PointUm, ShieldDocument } from '../../../types';
import { autoSilkscreenLabelToGraphic, getAutoSilkscreenLabels } from '../auto-silkscreen';
import { resolveEffectiveOutline } from '../edge-cuts';
import { getFootprintDef } from '../footprints';
import { flattenGraphicItem } from '../graphics-geom';
import { parseHolderFootprintId } from '../holder-footprint';
import { getPartCourtyardBoundsUm, transformLocalToWorldUm, type RectBoundsUm } from '../model';
import { resolveAllPads, type ResolvedPad } from '../routing/geom';
import { createFabFrame } from './coords';

type FlattenedGraphic = ReturnType<typeof flattenGraphicItem>;

interface BoundsMm {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface PaperTemplateResult {
  readonly svg: Html;
  readonly sheetW: number;
  readonly sheetH: number;
}

function mapPolyPoints(pts: ReadonlyArray<PointUm>, offXMm: number, offYMm: number): string {
  return pts.map((p) => `${(p.xUm / 1000 + offXMm).toFixed(3)},${(p.yUm / 1000 + offYMm).toFixed(3)}`).join(' ');
}

function expandBounds(b: BoundsMm, minX: number, minY: number, maxX: number, maxY: number): void {
  if (minX < b.minX) b.minX = minX;
  if (minY < b.minY) b.minY = minY;
  if (maxX > b.maxX) b.maxX = maxX;
  if (maxY > b.maxY) b.maxY = maxY;
}

function wrapTextLines(text: string, maxChars: number): string[] {
  const limit = Math.max(12, Math.floor(maxChars));
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = '';

  const pushWord = (word: string): void => {
    if (word.length <= limit) {
      if (!current) {
        current = word;
      } else if (current.length + 1 + word.length <= limit) {
        current = `${current} ${word}`;
      } else {
        lines.push(current);
        current = word;
      }
      return;
    }
    if (current) {
      lines.push(current);
      current = '';
    }
    for (let i = 0; i < word.length; i += limit) {
      const chunk = word.slice(i, i + limit);
      if (chunk.length === limit) {
        lines.push(chunk);
      } else {
        current = chunk;
      }
    }
  };

  for (const word of words) pushWord(word);
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

function computeContentBoundsMm(
  outlineBoundsUm: RectBoundsUm,
  cutoutPolys: ReadonlyArray<ReadonlyArray<PointUm>>,
  doc: ShieldDocument,
  pads: ReadonlyArray<ResolvedPad>,
  silkFlattened: ReadonlyArray<FlattenedGraphic>,
  headerIdBelow: ReadonlySet<string>
): BoundsMm {
  const b: BoundsMm = {
    minX: outlineBoundsUm.minX / 1000,
    minY: outlineBoundsUm.minY / 1000,
    maxX: outlineBoundsUm.maxX / 1000,
    maxY: outlineBoundsUm.maxY / 1000
  };

  for (const poly of cutoutPolys) {
    for (const p of poly) {
      const px = p.xUm / 1000;
      const py = p.yUm / 1000;
      expandBounds(b, px, py, px, py);
    }
  }

  for (const part of doc.parts) {
    const fp = getFootprintDef(part.footprintId);
    const cb = getPartCourtyardBoundsUm(part, fp);
    const minX = cb.minX / 1000;
    const minY = cb.minY / 1000;
    const maxX = cb.maxX / 1000;
    const maxY = cb.maxY / 1000;
    if (part.role !== 'base-header') {
      expandBounds(b, minX, minY, maxX, maxY);
      continue;
    }
    // Only base headers keep a printed (red) header-ID fit aid above their courtyard
    const cx = (minX + maxX) / 2;
    const halfLabelW = (part.refDes.length * 1.3) / 2;
    const below = headerIdBelow.has(part.id);
    expandBounds(b, Math.min(minX, cx - halfLabelW), below ? minY : minY - 3.0, Math.max(maxX, cx + halfLabelW), below ? maxY + 3.0 : maxY);
  }

  for (const pad of pads) {
    if (!pad.drillUm || pad.drillUm <= 0) continue;
    const cx = pad.xUm / 1000;
    const cy = pad.yUm / 1000;
    const r = pad.drillUm / 2000;
    const cross = Math.max(0.9, r + 0.45);
    const pin1 = pad.partRole === 'base-header' && pad.padId === '1' ? 1.2 : 0;
    const ext = Math.max(cross, pin1);
    expandBounds(b, cx - ext, cy - ext, cx + ext, cy + ext);
  }

  for (const flat of silkFlattened) {
    for (const seg of flat.segments) {
      const halfStroke = Math.max(0.12, seg.widthUm / 1000) / 2;
      expandBounds(
        b,
        Math.min(seg.x1Um, seg.x2Um) / 1000 - halfStroke,
        Math.min(seg.y1Um, seg.y2Um) / 1000 - halfStroke,
        Math.max(seg.x1Um, seg.x2Um) / 1000 + halfStroke,
        Math.max(seg.y1Um, seg.y2Um) / 1000 + halfStroke
      );
    }
    for (const poly of flat.filledPolygons) {
      for (const p of poly) {
        const px = p.xUm / 1000;
        const py = p.yUm / 1000;
        expandBounds(b, px, py, px, py);
      }
    }
  }

  return b;
}

function buildShieldPaperTemplate(
  doc: ShieldDocument,
  board: BoardProfile,
  projectName = 'K-Comp Shield'
): PaperTemplateResult {
  const frame = createFabFrame(doc);
  const eff = resolveEffectiveOutline(doc);
  const mech = board.mechanical;
  const pads = resolveAllPads(doc);

  const silkFlattened: FlattenedGraphic[] = [];
  for (const g of doc.graphics) {
    if (g.layer === 'F.SilkS') silkFlattened.push(flattenGraphicItem(g));
  }
  // Automatic RefDes / value / pinout labels (#75), printed in the same vector font as Gerber
  const autoSilk = getAutoSilkscreenLabels(doc, board)
    .filter((l) => l.layer === 'F.SilkS')
    .map((l) => ({ text: l.text, flat: flattenGraphicItem(autoSilkscreenLabelToGraphic(l)) }));
  silkFlattened.push(...autoSilk.map((a) => a.flat));
  // A header whose pin labels point up (toward the board centre) gets its red ID below the courtyard instead
  const headerIdBelow = new Set<string>();
  for (const l of getAutoSilkscreenLabels(doc, board)) {
    const part = l.kind === 'pin' ? doc.parts.find((p) => p.id === l.partId && p.role === 'base-header') : undefined;
    if (part && l.yUm < getPartCourtyardBoundsUm(part).minY) headerIdBelow.add(part.id);
  }

  const contentBounds = computeContentBoundsMm(
    frame.bounds,
    eff.outline.cutouts.map((c) => c.polygon),
    doc,
    pads,
    silkFlattened,
    headerIdBelow
  );
  const contentW = Math.max(1, contentBounds.maxX - contentBounds.minX);
  const contentH = Math.max(1, contentBounds.maxY - contentBounds.minY);

  // Frame covers the full shield content with generous margins for 50 mm rulers & wrapped calibration header
  const marginLeft = 18;
  const marginRight = 14;
  const marginBottom = 16;

  const sheetW = Math.max(122, Number((contentW + marginLeft + marginRight).toFixed(2)));
  const availTextW = Math.max(60, sheetW - marginLeft - marginRight);

  const headerLine = `1:1 PAPER TEST-FIT — ${projectName} (${board.shortName}, ${frame.widthMm.toFixed(1)} × ${frame.heightMm.toFixed(1)} mm)`;
  const calNote =
    'Print at 100% / Actual Size (disable Fit-to-Page). Verify 50.0 mm rulers before cutting & dry-fitting onto base board.';

  const headerLines = wrapTextLines(headerLine, availTextW / (3.0 * 0.68));
  const calNoteLines = wrapTextLines(calNote, availTextW / (2.1 * 0.66));

  const headerStartY = 6.2;
  const headerStepY = 3.8;
  const headerLastY = headerStartY + (headerLines.length - 1) * headerStepY;
  const noteStartY = headerLastY + 3.4;
  const noteStepY = 2.9;
  const noteLastY = noteStartY + (calNoteLines.length - 1) * noteStepY;

  const hCalY = Number((noteLastY + 6.4).toFixed(2));
  const marginTop = Number((hCalY + 8.5).toFixed(2));

  const offX = marginLeft - contentBounds.minX;
  const offY = marginTop - contentBounds.minY;

  const vCalX = 10;
  const vCalY0 = marginTop;
  const sheetH = Math.max(
    Number((vCalY0 + 56).toFixed(2)),
    Number((contentH + marginTop + marginBottom).toFixed(2))
  );

  const mapX = (xUm: IntUm): number => xUm / 1000 + offX;
  const mapY = (yUm: IntUm): number => yUm / 1000 + offY;

  // 1. Wrapped calibration header & instructions
  const headerTextElems = headerLines.map(
    (line, idx) =>
      html`<text x="${marginLeft}" y="${(headerStartY + idx * headerStepY).toFixed(2)}" font-family="sans-serif" font-size="3.0" font-weight="700" fill="#0f172a">${line}</text>`
  );
  const noteTextElems = calNoteLines.map(
    (line, idx) =>
      html`<text x="${marginLeft}" y="${(noteStartY + idx * noteStepY).toFixed(2)}" font-family="sans-serif" font-size="2.1" fill="#475569">${line}</text>`
  );

  // 2. Horizontal 50.0 mm calibration ruler (with 10 mm graduations)
  const hCalTicks: Html[] = [];
  for (let mm = 0; mm <= 50; mm += 10) {
    const tx = marginLeft + mm;
    hCalTicks.push(html`<line x1="${tx.toFixed(2)}" y1="${(hCalY - 2.4).toFixed(2)}" x2="${tx.toFixed(2)}" y2="${(hCalY + 2.4).toFixed(2)}" stroke="#0f172a" stroke-width="0.3"/>`);
    hCalTicks.push(html`<text x="${tx.toFixed(2)}" y="${(hCalY - 3.2).toFixed(2)}" text-anchor="middle" font-family="monospace" font-size="2.3" fill="#0f172a">${mm}</text>`);
  }

  // 3. Vertical 50.0 mm calibration ruler
  const vCalTicks: Html[] = [];
  for (let mm = 0; mm <= 50; mm += 10) {
    const ty = vCalY0 + mm;
    vCalTicks.push(html`<line x1="${(vCalX - 2.2).toFixed(2)}" y1="${ty.toFixed(2)}" x2="${(vCalX + 2.2).toFixed(2)}" y2="${ty.toFixed(2)}" stroke="#0f172a" stroke-width="0.3"/>`);
    vCalTicks.push(html`<text x="${(vCalX - 2.8).toFixed(2)}" y="${(ty + 0.8).toFixed(2)}" text-anchor="end" font-family="monospace" font-size="2.1" fill="#0f172a">${mm}</text>`);
  }

  // 4. Base-board reference keep-outs (clipped strictly to shield outline so compact shields never collide with rulers or clip off-sheet)
  const keepOutElems: Html[] = [];
  if (mech?.keepOutZones) {
    const outMinX = frame.bounds.minX / 1000;
    const outMinY = frame.bounds.minY / 1000;
    const outMaxX = frame.bounds.maxX / 1000;
    const outMaxY = frame.bounds.maxY / 1000;
    for (const z of mech.keepOutZones) {
      const ix1 = Math.max(z.xMm, outMinX);
      const iy1 = Math.max(z.yMm, outMinY);
      const ix2 = Math.min(z.xMm + z.widthMm, outMaxX);
      const iy2 = Math.min(z.yMm + z.heightMm, outMaxY);
      const rw = ix2 - ix1;
      const rh = iy2 - iy1;
      if (rw < 0.2 || rh < 0.2) continue;
      const rx = ix1 + offX;
      const ry = iy1 + offY;
      keepOutElems.push(
        html`<rect x="${rx.toFixed(3)}" y="${ry.toFixed(3)}" width="${rw.toFixed(3)}" height="${rh.toFixed(3)}" fill="none" stroke="#94a3b8" stroke-width="0.18" stroke-dasharray="1.5,1.2"/>`
      );
    }
  }

  // 5. Shield cutting outline & cutouts (including closed user Edge.Cuts loops)
  const outlinePoly = html`<polygon points="${mapPolyPoints(eff.outline.polygon, offX, offY)}" fill="none" stroke="#0f172a" stroke-width="0.35"/>`;
  const cutoutPolys = eff.outline.cutouts
    .map(
      (c) =>
        html`<polygon points="${mapPolyPoints(c.polygon, offX, offY)}" fill="none" stroke="#b45309" stroke-width="0.30" stroke-dasharray="2.2,1.2"/>`
    );

  // 5b. Top silkscreen: custom graphics (text, wires, arcs, circles, polygons, SVG logos) + automatic labels
  const silkElems: Html[] = [];
  const pushFlatSilk = (flat: FlattenedGraphic, out: Html[]): void => {
    for (const seg of flat.segments) {
      out.push(
        html`<line x1="${mapX(seg.x1Um).toFixed(3)}" y1="${mapY(seg.y1Um).toFixed(3)}" x2="${mapX(seg.x2Um).toFixed(3)}" y2="${mapY(seg.y2Um).toFixed(3)}" stroke="#1e293b" stroke-width="${Math.max(0.12, seg.widthUm / 1000).toFixed(3)}" stroke-linecap="round"/>`
      );
    }
    for (const poly of flat.filledPolygons) {
      if (poly.length >= 3) {
        out.push(html`<polygon points="${mapPolyPoints(poly, offX, offY)}" fill="#1e293b" stroke="none"/>`);
      }
    }
  };
  for (const flat of silkFlattened.slice(0, silkFlattened.length - autoSilk.length)) pushFlatSilk(flat, silkElems);
  for (const a of autoSilk) {
    const segs: Html[] = [];
    pushFlatSilk(a.flat, segs);
    silkElems.push(html`<g data-silk-label="${a.text}">${segs}</g>`);
  }

  // 6. Locked header & mounting-hole precision drill crosshairs
  const drillMarkers: Html[] = [];
  for (const pad of pads) {
    if (!pad.drillUm || pad.drillUm <= 0) continue;
    const cx = mapX(pad.xUm);
    const cy = mapY(pad.yUm);
    const r = pad.drillUm / 2000;
    const cross = Math.max(0.9, r + 0.45);
    const isHdr = pad.partRole === 'base-header';
    const col = pad.kind === 'npth' ? '#0f172a' : (isHdr ? '#dc2626' : '#334155');

    drillMarkers.push(html`<circle cx="${cx.toFixed(3)}" cy="${cy.toFixed(3)}" r="${r.toFixed(3)}" fill="none" stroke="${col}" stroke-width="${isHdr ? '0.24' : '0.16'}"/>`);
    drillMarkers.push(html`<line x1="${(cx - cross).toFixed(3)}" y1="${cy.toFixed(3)}" x2="${(cx + cross).toFixed(3)}" y2="${cy.toFixed(3)}" stroke="${col}" stroke-width="0.14"/>`);
    drillMarkers.push(html`<line x1="${cx.toFixed(3)}" y1="${(cy - cross).toFixed(3)}" x2="${cx.toFixed(3)}" y2="${(cy + cross).toFixed(3)}" stroke="${col}" stroke-width="0.14"/>`);

    // Highlight Pin-1 of each base header with a crisp square box for anti-mirror verification
    if (isHdr && pad.padId === '1') {
      drillMarkers.push(
        html`<rect x="${(cx - 1.1).toFixed(3)}" y="${(cy - 1.1).toFixed(3)}" width="2.200" height="2.200" fill="none" stroke="#dc2626" stroke-width="0.24"/>`
      );
    }
  }

  // 7. Component courtyards (+ red header-ID fit aid on base headers; all other names are vector silk labels)
  const partOutlines: Html[] = [];
  for (const part of doc.parts) {
    const fp = getFootprintDef(part.footprintId);
    const b = getPartCourtyardBoundsUm(part, fp);
    const x = mapX(b.minX);
    const y = mapY(b.minY);
    const w = (b.maxX - b.minX) / 1000;
    const h = (b.maxY - b.minY) / 1000;
    const isHdr = part.role === 'base-header';
    partOutlines.push(
      html`<rect x="${x.toFixed(3)}" y="${y.toFixed(3)}" width="${w.toFixed(3)}" height="${h.toFixed(3)}" fill="none" stroke="${isHdr ? '#dc2626' : '#64748b'}" stroke-width="${isHdr ? '0.24' : '0.16'}" stroke-dasharray="${isHdr ? '' : '1.0,0.8'}"/>`
    );
    // The real holder is laid on this line before anything is drilled, so it is the exact outline without a margin (#165)
    const holder = parseHolderFootprintId(part.footprintId);
    if (holder) {
      const [hx, hy] = [holder.lengthUm / 2, holder.widthUm / 2];
      const corners = [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]].map(([lx, ly]) => transformLocalToWorldUm(lx, ly, part));
      partOutlines.push(html`<polygon data-holder="${part.refDes}" points="${mapPolyPoints(corners, offX, offY)}" fill="none" stroke="#0f172a" stroke-width="0.30"/>`);
    }
    if (isHdr) {
      const ty = headerIdBelow.has(part.id) ? y + h + 2.4 : y - 0.8;
      partOutlines.push(
        html`<text x="${(x + w / 2).toFixed(3)}" y="${ty.toFixed(3)}" text-anchor="middle" font-family="monospace" font-size="2.0" fill="#b91c1c">${part.refDes}</text>`
      );
    }
  }

  const svg = html`<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${sheetW.toFixed(2)}mm" height="${sheetH.toFixed(2)}mm" viewBox="0 0 ${sheetW.toFixed(2)} ${sheetH.toFixed(2)}">
  <title>${headerLine}</title>
  <rect x="0" y="0" width="${sheetW.toFixed(2)}" height="${sheetH.toFixed(2)}" fill="#ffffff"/>
  <g id="layer-calibration">
    ${joinHtml(headerTextElems, '\n    ')}
    ${joinHtml(noteTextElems, '\n    ')}
    <line x1="${marginLeft}" y1="${hCalY}" x2="${marginLeft + 50}" y2="${hCalY}" stroke="#0f172a" stroke-width="0.45"/>
    ${joinHtml(hCalTicks, '\n    ')}
    <text x="${marginLeft + 52}" y="${(hCalY + 0.8).toFixed(2)}" font-family="monospace" font-size="2.3" font-weight="700" fill="#0f172a">50.0 mm CHECK</text>
    <line x1="${vCalX}" y1="${vCalY0}" x2="${vCalX}" y2="${(vCalY0 + 50).toFixed(2)}" stroke="#0f172a" stroke-width="0.45"/>
    ${joinHtml(vCalTicks, '\n    ')}
  </g>
  <g id="layer-base-keepouts">
    ${joinHtml(keepOutElems, '\n    ')}
  </g>
  <g id="layer-shield-cut">
    ${outlinePoly}
    ${joinHtml(cutoutPolys, '\n    ')}
  </g>
  <g id="layer-silkscreen">
    ${joinHtml(silkElems, '\n    ')}
  </g>
  <g id="layer-parts">
    ${joinHtml(partOutlines, '\n    ')}
  </g>
  <g id="layer-drills">
    ${joinHtml(drillMarkers, '\n    ')}
  </g>
</svg>
`;

  return { svg, sheetW, sheetH };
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
  return buildShieldPaperTemplate(doc, board, projectName).svg.toString();
}

/**
 * Wraps the calibrated 1:1 SVG into a clean print-ready A4 HTML wrapper enforcing exact physical mm dimensions. It has no script:
 * the button is hidden until the app, which opened the sheet, lets it print.
 */
export function generatePrintablePaperTemplateHtml(
  doc: ShieldDocument,
  board: BoardProfile,
  projectName = 'K-Comp Shield'
): string {
  const { svg, sheetW, sheetH } = buildShieldPaperTemplate(doc, board, projectName);
  const pageSize = sheetW > 186 && sheetW > sheetH ? 'A4 landscape' : 'A4';
  return html`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>${projectName} — 1:1 Paper Test-Fit</title>
<style>
  @page { size: ${pageSize}; margin: 10mm; }
  body { margin: 0; padding: 12px; font-family: system-ui, sans-serif; background: #f8fafc; color: #0f172a; }
  .bar { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; }
  button { padding: 6px 12px; border-radius: 6px; border: 1px solid #0369a1; background: #0369a1; color: #fff; font-weight: 600; cursor: pointer; }
  .sheet { background: #fff; display: inline-block; box-shadow: 0 2px 10px rgba(15,23,42,0.12); }
  .sheet svg { display: block; }
  @media print { body { background: #fff; padding: 0; } .bar { display: none; } .sheet { box-shadow: none; } .sheet svg { max-width: none; } }
</style>
</head>
<body>
<div class="bar">
  <button type="button" id="print" hidden>Print 1:1 (Actual Size / 100%)</button>
  <span>Disable "Fit to Page" in your print dialog and verify the 50.0 mm rulers with a physical ruler.</span>
</div>
<div class="sheet">${svg}</div>
</body>
</html>
`.toString();
}
