// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Deterministic Tests for #100: Auto-Cutout Minimum Web (>= 2 mm) & Applied Corner Radius (Gerber, KiCad, 3D, 2D)
import { describe, expect, it } from 'vitest';
import { EndType, FillRule, JoinType, area, difference, inflatePaths, type Paths64 } from 'clipper2-ts';
import { BOARDS } from '../boards';
import {
  HEADER_CUTOUT_PROTECT_UM,
  MAX_CONCAVE_FILLET_UM,
  MIN_WEB_UM,
  boardSupportsShield,
  buildMechanicalAssemblyIR,
  buildShieldMaterialPaths,
  computeCompactOutlineRectUm,
  computeFullBoardOutlineRectUm,
  createShieldFromBoard,
  filletPolygonUm,
  filletShieldOutline,
  generateShieldCncIsolationSvg,
  generateShieldGerbers,
  generateShieldKicadPcb,
  generateShieldPaperTemplateSvg,
  getFootprintDef,
  getOutlineBoundsUm,
  getPartCourtyardBoundsUm,
  pointInBoardUm,
  rebuildShieldOutlineFromRect,
  resolveEffectiveOutline
} from '../core/shield';
import type { BoardProfile, PointUm, ShieldDocument } from '../types';

const SHIELD_BOARDS: BoardProfile[] = Object.values(BOARDS).filter((b) => boardSupportsShield(b));

/** Every auto-cutout outline the editor can produce from each preset: "Fit to Baseboard" & "Compact to Parts". */
function autoOutlines(board: BoardProfile): Array<{ label: string; doc: ShieldDocument }> {
  const presets = board.mechanical?.shieldPresets?.map((p) => p.id) ?? [undefined];
  const out: Array<{ label: string; doc: ShieldDocument }> = [];
  for (const presetId of presets) {
    const base = createShieldFromBoard(board, presetId);
    out.push({ label: `${board.id}/${presetId}/fit`, doc: rebuildShieldOutlineFromRect(base, board, computeFullBoardOutlineRectUm(base, board)) });
    out.push({ label: `${board.id}/${presetId}/compact`, doc: rebuildShieldOutlineFromRect(base, board, computeCompactOutlineRectUm(base, board)) });
  }
  return out;
}

/** Pieces of material an opening (inflate −δ/+δ, side `webUm`) removes: span = longest bbox side, area in µm². */
function thinPieces(material: Paths64, webUm: number): Array<{ spanUm: number; areaUm2: number }> {
  const half = webUm / 2;
  const opened = inflatePaths(inflatePaths(material, -half, JoinType.Miter, EndType.Polygon), half, JoinType.Miter, EndType.Polygon);
  return difference(material, opened, FillRule.NonZero).map((p) => {
    const xs = p.map((q) => q.x);
    const ys = p.map((q) => q.y);
    return { spanUm: Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)), areaUm2: Math.abs(area(p)) };
  });
}

/** Points at Euclidean distance `dUm` around a rectangle (straight sides + quarter circles at the corners). */
function roundRing(r: { minX: number; minY: number; maxX: number; maxY: number }, dUm: number, stepUm = 250): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let x = r.minX; x <= r.maxX; x += stepUm) pts.push([x, r.minY - dUm], [x, r.maxY + dUm]);
  for (let y = r.minY; y <= r.maxY; y += stepUm) pts.push([r.minX - dUm, y], [r.maxX + dUm, y]);
  for (let k = 0; k <= 8; k++) {
    const a = (k / 8) * (Math.PI / 2);
    const dx = Math.cos(a) * dUm;
    const dy = Math.sin(a) * dUm;
    pts.push([r.minX - dx, r.minY - dy], [r.maxX + dx, r.minY - dy], [r.minX - dx, r.maxY + dy], [r.maxX + dx, r.maxY + dy]);
  }
  return pts;
}

describe('#100 Auto-cutout minimum web (opening of the material = closing of the cutouts)', () => {
  it('leaves no material web below 2 mm on the auto path of every board & preset (sharp and filleted)', () => {
    expect(SHIELD_BOARDS.length).toBeGreaterThanOrEqual(2);
    for (const board of SHIELD_BOARDS) {
      for (const { label, doc } of autoOutlines(board)) {
        const sharp = buildShieldMaterialPaths(doc.outline.polygon, doc.outline.cutouts.map((c) => c.polygon));
        expect(thinPieces(sharp, MIN_WEB_UM - 20), `${label} sharp outline`).toEqual([]);
        // Fillets only reshape single corners (r <= half an edge). The miter offset used here is no exact
        // square opening on arcs, so it may flag sub-mm crumbs at one corner, but never a web along an edge
        const eff = resolveEffectiveOutline(doc).outline;
        const rounded = buildShieldMaterialPaths(eff.polygon, eff.cutouts.map((c) => c.polygon));
        for (const piece of thinPieces(rounded, MIN_WEB_UM - 20)) {
          expect(piece.spanUm, `${label} filleted outline: thin piece of ${piece.areaUm2} µm²`).toBeLessThan(3000);
        }
      }
    }
  });

  it('removes the four K-Comp V2 "Fit to Baseboard" slivers and merges them into the neighbouring cutouts', () => {
    const board = BOARDS['kcomp-v2'];
    const base = createShieldFromBoard(board);
    const fit = rebuildShieldOutlineFromRect(base, board, computeFullBoardOutlineRectUm(base, board));
    const inMaterial = (x: number, y: number) => pointInBoardUm(x, y, fit.outline);
    // 0.66 mm along the north edge beside the breadboard, 1.87 mm south of the joystick,
    // 1.51 mm joystick <-> wireless slot, 1.89 mm OLED <-> DIP switch
    expect(inMaterial(100000, 330)).toBe(false);
    expect(inMaterial(26670, 99000)).toBe(false);
    expect(inMaterial(41400, 70000)).toBe(false);
    expect(inMaterial(95000, 68300)).toBe(false);
    // Solid material elsewhere stays untouched (header field, east strip, south-east corner)
    expect(inMaterial(30000, 20000)).toBe(true);
    expect(inMaterial(126000, 80000)).toBe(true);
    expect(inMaterial(130000, 97000)).toBe(true);
    // The merged OLED + DIP_S1 window is one cutout now
    expect(fit.outline.cutouts.length).toBe(3);
  });

  it('never trims mating headers and keeps synced mounting holes & zero slab collisions on every board', () => {
    for (const board of SHIELD_BOARDS) {
      const presets = (board.mechanical?.shieldPresets ?? []).map((p) => ({ label: `${board.id}/${p.id}/preset`, doc: createShieldFromBoard(board, p.id), auto: false }));
      const autos = autoOutlines(board).map((a) => ({ ...a, auto: true }));
      for (const { label, doc, auto } of [...autos, ...presets]) {
        const eff = resolveEffectiveOutline(doc).outline;
        const inMaterial = (x: number, y: number) => pointInBoardUm(Math.round(x), Math.round(y), eff);
        const inSharp = (x: number, y: number) => pointInBoardUm(Math.round(x), Math.round(y), doc.outline);
        for (const h of doc.parts.filter((p) => p.role === 'base-header')) {
          const cb = getPartCourtyardBoundsUm(h, getFootprintDef(h.footprintId));
          // 1.4 mm header protection (sampled 50 µm inside): always material on the auto path; on hand-made
          // presets the fillets must at least never remove protection material the sharp outline has
          for (const [x, y] of roundRing(cb, HEADER_CUTOUT_PROTECT_UM - 50)) {
            if (auto) expect(inSharp(x, y), `${label} ${h.refDes} sharp margin at (${x}, ${y})`).toBe(true);
            if (inSharp(x, y)) expect(inMaterial(x, y), `${label} ${h.refDes} filleted margin at (${x}, ${y})`).toBe(true);
          }
        }
        const holes = new Map((board.mechanical?.mountingHoles ?? []).map((h) => [`basemh_${h.id}`, h]));
        for (const p of doc.parts.filter((x) => holes.has(x.id))) {
          const h = holes.get(p.id)!;
          const m = Math.max(1800, (h.drillMm * 1000) / 2 + 500);
          for (const [dx, dy] of [[0, 0], [m, 0], [-m, 0], [0, m], [0, -m]]) {
            expect(inMaterial(p.xUm + dx, p.yUm + dy), `${label} ${p.refDes} ring`).toBe(true);
          }
        }
        const asm = buildMechanicalAssemblyIR(board, doc);
        expect(asm.collisions.filter((c) => c.bodyAId === 'shield-pcb'), `${label} slab hits`).toEqual([]);
      }
    }
  });
});

describe('#100 Corner radius applied to outline & cutouts', () => {
  const rect = (x0: number, y0: number, x1: number, y1: number): PointUm[] => [
    { xUm: x0, yUm: y0 },
    { xUm: x1, yUm: y0 },
    { xUm: x1, yUm: y1 },
    { xUm: x0, yUm: y1 }
  ];

  it('fillets convex corners with r and concave (cutout) corners with min(r, 1 mm), limited to half an edge', () => {
    const outer = filletPolygonUm(rect(0, 0, 40000, 30000), { convexUm: 3000, concaveUm: 1000 });
    const arcs = outer.filter((s) => s.kind === 'arc');
    expect(arcs.length).toBe(4);
    for (const a of arcs) if (a.kind === 'arc') expect(a.radiusUm).toBeCloseTo(3000, 6);
    // Contour is closed and continuous
    for (let i = 0; i < outer.length; i++) expect(outer[(i + 1) % outer.length].from).toEqual(outer[i].to);

    const hole = filletPolygonUm(rect(10000, 10000, 20000, 15000), { convexUm: 3000, concaveUm: 1000 }, true);
    for (const a of hole) if (a.kind === 'arc') expect(a.radiusUm).toBeCloseTo(1000, 6);
    // A 1.2 mm short edge caps both fillets at 0.6 mm
    const slot = filletPolygonUm(rect(0, 0, 1200, 20000), { convexUm: 3000, concaveUm: 3000 });
    for (const a of slot) if (a.kind === 'arc') expect(a.radiusUm).toBeCloseTo(600, 6);

    const doc = createShieldFromBoard(BOARDS['kcomp-v2'], 'full-cutout');
    const f = filletShieldOutline(doc.outline);
    const cutArcs = f.cutoutContours.flat().filter((s) => s.kind === 'arc');
    expect(cutArcs.length).toBe(12);
    for (const a of cutArcs) if (a.kind === 'arc') expect(a.radiusUm).toBeLessThanOrEqual(MAX_CONCAVE_FILLET_UM);
    expect(filletShieldOutline(doc.outline)).toBe(f); // cached per immutable outline
  });

  it('rounds the effective outline for 2D/3D/CNC/paper while bounds, sharp doc polygon & r = 0 stay unchanged', () => {
    const board = BOARDS['kcomp-v2'];
    const doc = createShieldFromBoard(board); // compact-header preset, r = 2 mm
    expect(doc.outline.cornerRadiusUm).toBe(2000);
    const eff = resolveEffectiveOutline(doc).outline;
    expect(doc.outline.polygon.length).toBe(4);
    expect(eff.polygon.length).toBeGreaterThan(8);
    expect(getOutlineBoundsUm(eff.polygon)).toEqual(getOutlineBoundsUm(doc.outline.polygon));
    const b = getOutlineBoundsUm(doc.outline.polygon);
    expect(pointInBoardUm(b.minX + 200, b.minY + 200, eff)).toBe(false); // corner material milled away
    expect(pointInBoardUm(b.minX + 200, b.minY + 200, doc.outline)).toBe(true);

    // 3D: shield slab and base board both carry their radius in the extruded polygon
    const asm = buildMechanicalAssemblyIR(board, doc);
    const shieldLayer = asm.layers.find((l) => l.id === 'shield-pcb')!;
    const baseLayer = asm.layers.find((l) => l.id === 'base-board')!;
    expect(shieldLayer.outlinePolygon).toEqual(eff.polygon);
    expect(baseLayer.outlinePolygon.length).toBeGreaterThan(8);
    expect(baseLayer.outlinePolygon.some((p) => p.xUm === 0 && p.yUm === 0)).toBe(false);

    // CNC & paper template draw the same filleted outline
    const svgPolyPoints = (svg: string) => (svg.match(/<polygon points="([^"]+)" fill="none" stroke="#0f172a"/)?.[1] ?? '').trim().split(/\s+/).length;
    expect(svgPolyPoints(generateShieldPaperTemplateSvg(doc, board))).toBe(eff.polygon.length);
    const cncOutline = generateShieldCncIsolationSvg(doc, board).match(/<g id="layer-board-outline"[^>]*>\s*<path d="([^"]+)"/)?.[1] ?? '';
    expect(cncOutline.split(/[ML]/).filter((t) => t.trim()).length).toBe(eff.polygon.length);

    // r = 0 keeps the outline object itself
    const sharpDoc: ShieldDocument = { ...doc, outline: { ...doc.outline, cornerRadiusUm: 0 } };
    expect(resolveEffectiveOutline(sharpDoc).outline).toBe(sharpDoc.outline);
  });

  it('emits Gerber Edge.Cuts fillets as exact G75 G02/G03 arcs and KiCad gr_arc segments', () => {
    const board = BOARDS['kcomp-v2'];
    const parseArcs = (gbr: string) => {
      const arcs: Array<{ code: string; rMm: number; endR: number }> = [];
      const pts: Array<{ x: number; y: number }> = [];
      let mode = 'G01';
      let cur = { x: 0, y: 0 };
      for (const line of gbr.split('\n')) {
        if (/^G0[123]\*$/.test(line)) mode = line.slice(0, 3);
        const m = line.match(/^X(-?\d+)Y(-?\d+)(?:I(-?\d+)J(-?\d+))?D0([12])\*$/);
        if (!m) continue;
        const next = { x: Number(m[1]), y: Number(m[2]) };
        if (m[3] !== undefined) {
          const c = { x: cur.x + Number(m[3]), y: cur.y + Number(m[4]) };
          arcs.push({ code: mode, rMm: Math.hypot(Number(m[3]), Number(m[4])) / 1e6, endR: Math.hypot(next.x - c.x, next.y - c.y) / 1e6 });
        }
        pts.push(next);
        cur = next;
      }
      let twiceArea = 0;
      for (let i = 0; i < pts.length; i++) twiceArea += pts[i].x * pts[(i + 1) % pts.length].y - pts[(i + 1) % pts.length].x * pts[i].y;
      return { arcs, clockwise: twiceArea < 0 };
    };

    // Compact-header preset: rectangle with 2 mm corners -> 4 arcs, one direction, end radius == start radius
    const doc = createShieldFromBoard(board);
    const edge = generateShieldGerbers(doc, board).edgeCuts;
    expect(edge).toContain('G75*');
    const { arcs, clockwise } = parseArcs(edge);
    expect(arcs.length).toBe(4);
    // Convex corners turn with the contour (Y-up fab frame): a wrong G02/G03 would draw the 270° complement
    for (const a of arcs) {
      expect(a.code).toBe(clockwise ? 'G02' : 'G03');
      expect(a.rMm).toBeCloseTo(2, 3);
      expect(a.endR).toBeCloseTo(a.rMm, 3);
    }
    const kicad = generateShieldKicadPcb(doc, board);
    expect((kicad.match(/\(gr_arc \(start [\d.]+ [\d.]+\) \(mid [\d.]+ [\d.]+\) \(end [\d.]+ [\d.]+\)[^\n]*"Edge\.Cuts"/g) ?? []).length).toBe(4);

    // Fit to Baseboard: outer corners & notch mouths 2 mm, cutout corners & notch roots <= 1 mm
    const fit = rebuildShieldOutlineFromRect(doc, board, computeFullBoardOutlineRectUm(doc, board));
    const fitArcs = parseArcs(generateShieldGerbers(fit, board).edgeCuts).arcs;
    expect(fitArcs.length).toBeGreaterThan(20);
    expect(fitArcs.some((a) => Math.abs(a.rMm - 2) < 1e-3)).toBe(true);
    expect(fitArcs.some((a) => Math.abs(a.rMm - 1) < 1e-3)).toBe(true);
    for (const a of fitArcs) {
      expect(a.rMm).toBeLessThanOrEqual(2.0005);
      expect(a.endR).toBeCloseTo(a.rMm, 3);
    }

    // r = 0: plain G01 polygon, no arcs
    const sharp = generateShieldGerbers({ ...doc, outline: { ...doc.outline, cornerRadiusUm: 0 } }, board).edgeCuts;
    expect(sharp).not.toMatch(/G75|G0[23]\*/);
  });
});
