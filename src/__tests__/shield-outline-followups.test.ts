// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Deterministic Tests for the #100 Outline Follow-Ups (#104-#108, #110-#112): Preset Header Margin, Min-Web DRC, Custom Edge.Cuts Cutouts, Corner Radius UI, Clean Auto Outlines, Preset Round Trip & Leaving Custom Mode
import { afterEach, describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import {
  HEADER_CUTOUT_PROTECT_UM,
  MAX_CORNER_RADIUS_UM,
  boardSupportsShield,
  buildMechanicalAssemblyIR,
  cmdAddGraphic,
  cmdDeleteGraphic,
  buildShieldMaterialPaths,
  computeCompactOutlineRectUm,
  computeFullBoardOutlineRectUm,
  convertOutlineToCustomEdgeCuts,
  createShieldFromBoard,
  findThinMaterialWebsUm,
  getFootprintDef,
  getOutlineBoundsUm,
  getPartCourtyardBoundsUm,
  pointInBoardUm,
  rebuildShieldOutlineFromRect,
  resolveEffectiveOutline,
  restoreParametricOutline,
  runShieldDrc
} from '../core/shield';
import { setHtml } from '../ui/markup';
import { bindOutlineInspectorEvents, renderOutlineInspectorHtml } from '../workspaces/views/shield/outline-inspector';
import { ShieldSessionStore } from '../workspaces/views/shield/session-store';
import type { BoardProfile, PointUm, ShieldBoardOutline, ShieldDocument, ShieldGraphicItem } from '../types';
import { state } from './helpers/project-state';

const KCOMP = BOARDS['kcomp-v2'];
const SHIELD_BOARDS: BoardProfile[] = Object.values(BOARDS).filter((b) => boardSupportsShield(b));
const tMock = (key: string): string => key;

function cutoutBounds(outline: ShieldBoardOutline): string[] {
  return outline.cutouts.map((c) => JSON.stringify(getOutlineBoundsUm(c.polygon))).sort();
}

const rectPoly = (x0: number, y0: number, x1: number, y1: number): PointUm[] => [
  { xUm: x0, yUm: y0 },
  { xUm: x1, yUm: y0 },
  { xUm: x1, yUm: y1 },
  { xUm: x0, yUm: y1 }
];

function edgeLoop(id: string, poly: PointUm[]): ShieldGraphicItem {
  return { id, layer: 'Edge.Cuts', kind: 'polygon', xUm: poly[0].xUm, yUm: poly[0].yUm, strokeWidthUm: 150, closed: true, points: poly };
}

/** Every shipped preset plus its "Fit to Baseboard" & "Compact to Parts" auto outlines. */
function allOutlines(board: BoardProfile): Array<{ label: string; doc: ShieldDocument; auto: boolean }> {
  const out: Array<{ label: string; doc: ShieldDocument; auto: boolean }> = [];
  for (const p of board.mechanical?.shieldPresets ?? []) {
    const base = createShieldFromBoard(board, p.id);
    out.push({ label: `${board.id}/${p.id}`, doc: base, auto: false });
    out.push({ label: `${board.id}/${p.id}/fit`, doc: rebuildShieldOutlineFromRect(base, board, computeFullBoardOutlineRectUm(base, board)), auto: true });
    out.push({ label: `${board.id}/${p.id}/compact`, doc: rebuildShieldOutlineFromRect(base, board, computeCompactOutlineRectUm(base, board)), auto: true });
  }
  return out;
}

const minWebIssues = (doc: ShieldDocument, board: BoardProfile) => runShieldDrc(doc, board).filter((i) => i.code === 'DRC_MIN_WEB');
/** Synthetic Edge.Cuts loops written by `convertOutlineToCustomEdgeCuts`. */
const frozenGraphics = (doc: ShieldDocument) => doc.graphics.filter((g) => g.id === 'edge_outer_outline' || g.id.startsWith('edge_auto_cutout_'));
const mountingHoles = (doc: ShieldDocument) =>
  doc.parts.filter((p) => p.role === 'mounting-hole').map((p) => `${p.refDes}@${p.xUm},${p.yUm}`).sort();

describe('#104 Shipped presets keep the 1.4 mm header margin', () => {
  it('leaves HEADER_CUTOUT_PROTECT_UM of material around every header courtyard on every preset', () => {
    for (const board of SHIELD_BOARDS) {
      for (const p of board.mechanical?.shieldPresets ?? []) {
        const doc = createShieldFromBoard(board, p.id);
        for (const h of doc.parts.filter((x) => x.role === 'base-header')) {
          const c = getPartCourtyardBoundsUm(h, getFootprintDef(h.footprintId));
          const d = HEADER_CUTOUT_PROTECT_UM - 20;
          // Straight sides and the round corners of the Euclidean margin
          const pts: Array<[number, number]> = [];
          for (let x = c.minX; x <= c.maxX; x += 250) pts.push([x, c.minY - d], [x, c.maxY + d]);
          for (let y = c.minY; y <= c.maxY; y += 250) pts.push([c.minX - d, y], [c.maxX + d, y]);
          for (let k = 0; k <= 8; k++) {
            const dx = Math.cos((k / 16) * Math.PI) * d;
            const dy = Math.sin((k / 16) * Math.PI) * d;
            pts.push([c.minX - dx, c.minY - dy], [c.maxX + dx, c.minY - dy], [c.minX - dx, c.maxY + dy], [c.maxX + dx, c.maxY + dy]);
          }
          for (const [x, y] of pts) {
            expect(pointInBoardUm(Math.round(x), Math.round(y), doc.outline), `${board.id}/${p.id} ${h.refDes} at (${Math.round(x)}, ${Math.round(y)})`).toBe(true);
          }
        }
      }
    }
    // compact-header: south edge at 61.2 mm (= full-cutout joystick window), 1.43 mm below HDR_POWER / HDR_ANALOG
    const compact = createShieldFromBoard(KCOMP, 'compact-header');
    expect(getOutlineBoundsUm(compact.outline.polygon).maxY).toBe(61200);
    expect(buildMechanicalAssemblyIR(KCOMP, compact).collisions.filter((c) => c.bodyAId === 'shield-pcb')).toEqual([]);
  });
});

describe('#105 DRC warning for material webs below 2 mm', () => {
  it('measures straight webs and thin rings by the smallest opening that removes them', () => {
    const strip = findThinMaterialWebsUm(buildShieldMaterialPaths(rectPoly(0, 0, 30000, 20000), [rectPoly(5000, 5000, 15000, 15000), rectPoly(16000, 5000, 25000, 15000)]));
    expect(strip.length).toBe(1);
    expect(strip[0].widthUm).toBeGreaterThanOrEqual(995);
    expect(strip[0].widthUm).toBeLessThanOrEqual(1005);
    expect(strip[0].centerUm).toEqual({ xUm: 15500, yUm: 10000 });
    const ring = findThinMaterialWebsUm(buildShieldMaterialPaths(rectPoly(0, 0, 30000, 30000), [rectPoly(1600, 1600, 28400, 28400)]));
    expect(ring.length).toBe(1);
    expect(Math.abs(ring[0].widthUm - 1600)).toBeLessThanOrEqual(5);
  });

  it('reports a 1 mm web on a custom Edge.Cuts outline and a 1.2 mm web beside a user cutout on a preset', () => {
    const preset = createShieldFromBoard(KCOMP, 'compact-header');
    const custom: ShieldDocument = {
      ...preset,
      outline: { ...preset.outline, mode: 'custom-edge-cuts' },
      graphics: [
        edgeLoop('outer', rectPoly(14500, 6500, 68500, 61200)),
        edgeLoop('cutA', rectPoly(20000, 20000, 30000, 40000)),
        edgeLoop('cutB', rectPoly(31000, 20000, 41000, 40000))
      ]
    };
    const webs = minWebIssues(custom, KCOMP);
    expect(webs.length).toBe(1);
    expect(webs[0]).toMatchObject({ severity: 'warning', category: 'drc', xUm: 30500, yUm: 30000 });
    expect(webs[0].explanation).toContain('only about 1.00 mm');

    // Parametric preset + closed user Edge.Cuts cutout 1.2 mm from the east edge (68.5 mm)
    const userCut: ShieldDocument = { ...preset, graphics: [edgeLoop('cutE', rectPoly(60000, 25000, 67300, 35000))] };
    const east = minWebIssues(userCut, KCOMP);
    expect(east.length).toBe(1);
    expect(east[0].explanation).toContain('only about 1.20 mm');
    expect(minWebIssues({ ...preset, graphics: [edgeLoop('cutOk', rectPoly(60000, 25000, 66500, 35000))] }, KCOMP)).toEqual([]);
  });

  it('stays silent on every shipped preset and auto outline, also after converting it to custom Edge.Cuts', () => {
    for (const board of SHIELD_BOARDS) {
      for (const { label, doc } of allOutlines(board)) {
        expect(minWebIssues(doc, board), label).toEqual([]);
        // Custom mode mills the frozen filleted loops: arc slivers of the opening are no webs
        expect(minWebIssues(convertOutlineToCustomEdgeCuts(doc), board), `${label} custom`).toEqual([]);
      }
    }
  });
});

describe('#106 Custom Edge.Cuts mode keeps auto-cutouts & preset windows', () => {
  it('freezes every (filleted) cutout as an Edge.Cuts loop and removes the loops again on restore', () => {
    const base = createShieldFromBoard(KCOMP);
    const fit = rebuildShieldOutlineFromRect(base, KCOMP, computeFullBoardOutlineRectUm(base, KCOMP));
    const preset = createShieldFromBoard(KCOMP, 'full-cutout');
    for (const [label, doc] of [['fit', fit], ['full-cutout', preset]] as const) {
      const before = resolveEffectiveOutline(doc).outline;
      expect(before.cutouts.length, label).toBe(3);

      const custom = convertOutlineToCustomEdgeCuts(doc);
      const after = resolveEffectiveOutline(custom);
      expect(after.mode, label).toBe('custom-edge-cuts');
      expect(after.issues, label).toEqual([]);
      // Same windows as in parametric mode (the outer loop already carried the notches)
      expect(after.outline.cutouts.length, label).toBe(before.cutouts.length);
      expect(cutoutBounds(after.outline), label).toEqual(cutoutBounds(before));
      expect(getOutlineBoundsUm(after.outline.polygon), label).toEqual(getOutlineBoundsUm(before.polygon));
      // The shield slab still clears the joystick, wireless slot & OLED bodies
      const slabHits = buildMechanicalAssemblyIR(KCOMP, custom).collisions.filter((c) => c.bodyAId === 'shield-pcb');
      expect(slabHits, label).toEqual([]);

      // Converting twice changes nothing; restoring drops the frozen loops (no duplicate user cutouts)
      expect(convertOutlineToCustomEdgeCuts(custom)).toBe(custom);
      const restored = restoreParametricOutline(custom, KCOMP);
      expect(restored.graphics.some((g) => g.id === 'edge_outer_outline' || g.id.startsWith('edge_auto_cutout_')), label).toBe(false);
      expect(resolveEffectiveOutline(restored).userCutoutPolygons, label).toEqual([]);
    }
  });
});

describe('#107 Corner radius input in the outline inspector', () => {
  afterEach(() => {
    state.circuit = null;
    state.shield = null;
  });

  function storeWith(presetId?: string): ShieldSessionStore {
    const store = new ShieldSessionStore();
    store.hydrateForBoard(KCOMP);
    if (presetId) store.changePreset(presetId);
    return store;
  }

  it('changes only the radius of a fixed preset and rebuilds rectangle outlines, one undo step each', () => {
    const store = storeWith('full-cutout');
    const before = store.doc!;
    store.setOutlineCornerRadius(3000);
    expect(store.doc!.outline.cornerRadiusUm).toBe(3000);
    expect(store.doc!.outline.presetId).toBe('full-cutout');
    expect(store.doc!.outline.polygon).toBe(before.outline.polygon);
    expect(store.doc!.outline.cutouts).toBe(before.outline.cutouts);
    expect(store.undo()).toBe(true);
    expect(store.doc).toBe(before);

    store.fitOutlineToBaseboard();
    const fitDoc = store.doc!;
    store.setOutlineCornerRadius(0);
    expect(store.doc!.outline.cornerRadiusUm).toBe(0);
    expect(store.doc!.outline.baseRectUm).toEqual(fitDoc.outline.baseRectUm);
    expect(resolveEffectiveOutline(store.doc!).outline).toBe(store.doc!.outline); // no fillets at r = 0
    store.setOutlineCornerRadius(25000);
    expect(store.doc!.outline.cornerRadiusUm).toBe(MAX_CORNER_RADIUS_UM);
    const capped = store.doc;
    store.setOutlineCornerRadius(Number.NaN);
    store.setOutlineCornerRadius(MAX_CORNER_RADIUS_UM);
    expect(store.doc).toBe(capped); // invalid or unchanged values add no undo step
  });

  it('renders the mm input in parametric mode only and commits it on change', () => {
    const store = storeWith();
    const host = document.createElement('div');
    setHtml(host, renderOutlineInspectorHtml(store, tMock));
    expect(host.innerHTML).toContain('data-outline-radius');
    expect(host.innerHTML).toContain('value="2.0"');
    expect(host.innerHTML).toContain('shield.outlineCornerRadius');

    let changed = 0;
    bindOutlineInspectorEvents(host, store, () => changed++);
    const input = host.querySelector<HTMLInputElement>('[data-outline-radius]')!;
    input.value = '';
    input.dispatchEvent(new Event('change'));
    expect(changed).toBe(0);
    input.value = '3.5';
    input.dispatchEvent(new Event('change'));
    expect(changed).toBe(1);
    expect(store.doc!.outline.cornerRadiusUm).toBe(3500);

    expect(store.switchOutlineMode('custom-edge-cuts')).toBe(true);
    expect(String(renderOutlineInspectorHtml(store, tMock))).not.toContain('data-outline-radius');
    const customDoc = store.doc;
    store.setOutlineCornerRadius(1000); // custom Edge.Cuts are milled as drawn: no radius, no undo step
    expect(store.doc).toBe(customDoc);
  });
});

describe('#108 Clean auto outlines', () => {
  const collinear = (poly: ReadonlyArray<PointUm>): PointUm[] =>
    poly.filter((v, i) => {
      const p = poly[(i - 1 + poly.length) % poly.length];
      const q = poly[(i + 1) % poly.length];
      return (v.xUm - p.xUm) * (q.yUm - v.yUm) - (v.yUm - p.yUm) * (q.xUm - v.xUm) === 0;
    });

  it('keeps only real corners in the outline and every cutout of every auto outline', () => {
    for (const board of SHIELD_BOARDS) {
      for (const { label, doc } of allOutlines(board).filter((o) => o.auto)) {
        expect(collinear(doc.outline.polygon), label).toEqual([]);
        for (const c of doc.outline.cutouts) expect(collinear(c.polygon), `${label} ${c.id}`).toEqual([]);
      }
    }
  });

  it('pulls the K-Comp V2 compact rect onto the USB_B clearance edge instead of leaving a 0.75 mm step', () => {
    const base = createShieldFromBoard(KCOMP);
    const rect = computeCompactOutlineRectUm(base, KCOMP);
    // West: 12.0 -> 12.75 mm (USB_B clearance edge); south: 64.0 -> 62.88 mm (wireless slot clearance edge)
    expect(rect).toEqual({ minX: 12750, minY: 4000, maxX: 69000, maxY: 62880 });
    const doc = rebuildShieldOutlineFromRect(base, KCOMP, rect);
    expect(doc.outline.polygon.some((p) => p.xUm < 12750)).toBe(false);
    // Fit to Baseboard is never pulled in
    expect(computeFullBoardOutlineRectUm(base, KCOMP)).toEqual({ minX: 0, minY: 0, maxX: 135000, maxY: 100000 });
    // Without auto-cutouts there is nothing to snap to
    const noAuto: ShieldDocument = { ...base, outline: { ...base.outline, autoCutoutKeepOuts: false } };
    expect(computeCompactOutlineRectUm(noAuto, KCOMP)).toEqual({ minX: 12000, minY: 4000, maxX: 69000, maxY: 64000 });
  });
});

describe('#110 Custom → parametric round trip keeps preset outlines', () => {
  afterEach(() => {
    state.circuit = null;
    state.shield = null;
  });

  const roundTrip = (doc: ShieldDocument, board: BoardProfile) => restoreParametricOutline(convertOutlineToCustomEdgeCuts(doc), board);

  it('brings every preset of every board back unchanged and rebuilds rectangle outlines as before', () => {
    let presets = 0;
    let presetCutouts = 0;
    let presetHoles = 0;
    for (const board of SHIELD_BOARDS) {
      for (const { label, doc, auto } of allOutlines(board)) {
        const restored = roundTrip(doc, board);
        const o = restored.outline;
        expect(o.mode, label).toBe('parametric');
        expect(frozenGraphics(restored), label).toEqual([]);
        expect(o.polygon, label).toEqual(doc.outline.polygon);
        expect(o.cutouts, label).toEqual(doc.outline.cutouts);
        expect(o.presetId, label).toBe(doc.outline.presetId);
        expect(o.cornerRadiusUm, label).toBe(doc.outline.cornerRadiusUm);
        expect(o.baseRectUm, label).toEqual(doc.outline.baseRectUm);
        expect(mountingHoles(restored), label).toEqual(mountingHoles(doc));
        if (auto) continue;
        // Fixed presets are not rebuilt at all: same geometry and parts objects as before the switch
        expect(o.polygon, label).toBe(doc.outline.polygon);
        expect(o.cutouts, label).toBe(doc.outline.cutouts);
        expect(restored.parts, label).toBe(doc.parts);
        presets++;
        presetCutouts += doc.outline.cutouts.length;
        presetHoles += mountingHoles(doc).length;
      }
    }
    // K-Comp V2 compact-header & full-cutout (3 windows, MH1–MH6) plus both ESP32-S3 carriers
    expect(presets).toBeGreaterThanOrEqual(4);
    expect(presetCutouts).toBeGreaterThanOrEqual(3);
    expect(presetHoles).toBeGreaterThanOrEqual(6);

    // Rectangle outlines are still rebuilt from `baseRectUm`: a stale polygon gets its auto-cutouts back
    const base = createShieldFromBoard(KCOMP);
    const fit = rebuildShieldOutlineFromRect(base, KCOMP, computeFullBoardOutlineRectUm(base, KCOMP));
    const r = fit.outline.baseRectUm!;
    const stale: ShieldDocument = { ...fit, outline: { ...fit.outline, polygon: rectPoly(r.minX, r.minY, r.maxX, r.maxY), cutouts: [] } };
    const rebuilt = roundTrip(stale, KCOMP).outline;
    expect(rebuilt.polygon).toEqual(fit.outline.polygon);
    expect(rebuilt.cutouts).toEqual(fit.outline.cutouts);
    expect(rebuilt.cutouts.length).toBeGreaterThan(0);
  });

  it('keeps undo and redo intact over store.switchOutlineMode', () => {
    const store = new ShieldSessionStore();
    store.hydrateForBoard(KCOMP);
    store.changePreset('full-cutout');
    const preset = store.doc!;
    expect(store.switchOutlineMode('custom-edge-cuts')).toBe(true);
    const custom = store.doc!;
    expect(store.switchOutlineMode('parametric')).toBe(true);
    const restored = store.doc!;
    expect(restored.outline).toEqual({ ...preset.outline, mode: 'parametric' });
    expect(mountingHoles(restored)).toEqual(mountingHoles(preset));
    expect(frozenGraphics(restored)).toEqual([]);

    expect(store.undo()).toBe(true);
    expect(store.doc).toBe(custom);
    expect(store.undo()).toBe(true);
    expect(store.doc).toBe(preset);
    expect(store.redo()).toBe(true);
    expect(store.doc).toBe(custom);
    expect(store.redo()).toBe(true);
    expect(store.doc).toBe(restored);
  });
});

describe('#111 Preset change in custom Edge.Cuts mode', () => {
  afterEach(() => {
    state.circuit = null;
    state.shield = null;
  });

  // Closed user loop on full-cutout material (no notch, no window): a user cutout in parametric mode
  const userCut = edgeLoop('user_cut', rectPoly(90000, 10000, 100000, 20000));

  function customStore(): ShieldSessionStore {
    const store = new ShieldSessionStore();
    store.hydrateForBoard(KCOMP); // compact-header
    store.execute(cmdAddGraphic(userCut));
    expect(store.switchOutlineMode('custom-edge-cuts')).toBe(true);
    return store;
  }

  it('applies the new preset as a clean parametric outline and keeps user-drawn Edge.Cuts', () => {
    const store = customStore();
    store.changePreset('full-cutout');
    const doc = store.doc!;
    const preset = createShieldFromBoard(KCOMP, 'full-cutout');
    expect(doc.outline.mode ?? 'parametric').toBe('parametric');
    expect(doc.outline.presetId).toBe('full-cutout');
    expect(doc.outline.polygon).toEqual(preset.outline.polygon);
    expect(mountingHoles(doc)).toEqual(mountingHoles(preset));
    // The frozen compact-header loop is gone, so it cannot mill a hole over the headers
    expect(frozenGraphics(doc)).toEqual([]);
    expect(doc.graphics.map((g) => g.id)).toEqual(['user_cut']);
    const eff = resolveEffectiveOutline(doc);
    expect(eff.issues).toEqual([]);
    expect(eff.userCutoutPolygons.map((p) => getOutlineBoundsUm(p))).toEqual([getOutlineBoundsUm(userCut.points!)]);
    expect(cutoutBounds(eff.outline)).toEqual(cutoutBounds(resolveEffectiveOutline({ ...preset, graphics: [userCut] }).outline));
    expect(runShieldDrc(doc, KCOMP).filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('undoes the preset change in one step back to the custom outline and redoes it', () => {
    const store = customStore();
    const custom = store.doc!;
    store.changePreset('full-cutout');
    const changed = store.doc!;
    expect(store.undo()).toBe(true);
    expect(store.doc).toEqual(custom);
    expect(store.doc!.outline.mode).toBe('custom-edge-cuts');
    expect(store.redo()).toBe(true);
    expect(store.doc).toEqual(changed);
  });

  it('leaves the graphics of a preset change in parametric mode untouched', () => {
    const store = new ShieldSessionStore();
    store.hydrateForBoard(KCOMP);
    store.execute(cmdAddGraphic(userCut));
    const graphics = store.doc!.graphics;
    store.changePreset('full-cutout');
    expect(store.doc!.outline.presetId).toBe('full-cutout');
    expect(store.doc!.graphics).toBe(graphics);
  });
});

describe('#112 Own outer outline drawn in custom Edge.Cuts mode', () => {
  afterEach(() => {
    state.circuit = null;
    state.shield = null;
  });

  const ownCut = edgeLoop('own_cut', rectPoly(40000, 30000, 50000, 40000));
  const edgeWire = (id: string, a: PointUm, b: PointUm): ShieldGraphicItem => ({
    id, layer: 'Edge.Cuts', kind: 'wire', xUm: a.xUm, yUm: a.yUm, strokeWidthUm: 150, points: [a, b]
  });
  const ids = (doc: ShieldDocument) => doc.graphics.map((g) => g.id).sort();
  const boundsOf = (polys: ReadonlyArray<ReadonlyArray<PointUm>>) => polys.map((p) => getOutlineBoundsUm(p));

  /** Custom mode with the frozen outer loop deleted and the user's own outer outline plus a user cutout drawn. */
  function customStoreWithOwnOuter(presetId: string, outer: ShieldGraphicItem[]): ShieldSessionStore {
    const store = new ShieldSessionStore();
    store.hydrateForBoard(KCOMP);
    store.changePreset(presetId);
    expect(store.switchOutlineMode('custom-edge-cuts')).toBe(true);
    store.execute(cmdDeleteGraphic(store.doc!.graphics.find((g) => g.id === 'edge_outer_outline')!));
    for (const g of [...outer, ownCut]) store.execute(cmdAddGraphic(g));
    return store;
  }

  it('drops an own polygon outline on restore, keeps the user cutout and undoes in one step', () => {
    const ownOuter = edgeLoop('own_outer', rectPoly(12000, 4000, 72000, 64000)); // larger than compact-header
    const store = customStoreWithOwnOuter('compact-header', [ownOuter]);
    const custom = store.doc!;
    // In custom mode the own loop is the board outline and own_cut a cutout
    const inCustom = resolveEffectiveOutline(custom);
    expect(inCustom.issues).toEqual([]);
    expect(getOutlineBoundsUm(inCustom.outline.polygon)).toEqual(getOutlineBoundsUm(ownOuter.points!));
    expect(boundsOf(inCustom.userCutoutPolygons)).toEqual(boundsOf([ownCut.points!]));

    expect(store.switchOutlineMode('parametric')).toBe(true);
    const restored = store.doc!;
    expect(ids(restored)).toEqual(['own_cut']);
    expect(restored.outline.polygon).toEqual(createShieldFromBoard(KCOMP, 'compact-header').outline.polygon);
    expect(boundsOf(resolveEffectiveOutline(restored).userCutoutPolygons)).toEqual(boundsOf([ownCut.points!]));
    expect(store.undo()).toBe(true);
    expect(store.doc).toBe(custom);
  });

  it('drops an own outline chained from loose lines inside Fit to Baseboard, but no other line', () => {
    const base = createShieldFromBoard(KCOMP);
    const fit = rebuildShieldOutlineFromRect(base, KCOMP, computeFullBoardOutlineRectUm(base, KCOMP));
    const c = [{ xUm: 20000, yUm: 10000 }, { xUm: 80000, yUm: 10000 }, { xUm: 80000, yUm: 60000 }, { xUm: 20000, yUm: 60000 }];
    const sides = c.map((p, i) => edgeWire(`own_side_${i + 1}`, p, c[(i + 1) % 4]));
    const stray = edgeWire('own_stray', { xUm: 100000, yUm: 20000 }, { xUm: 110000, yUm: 20000 }); // open line, not part of the loop
    const frozen = convertOutlineToCustomEdgeCuts(fit);
    const custom: ShieldDocument = {
      ...frozen,
      graphics: [...frozen.graphics.filter((g) => g.id !== 'edge_outer_outline'), ...sides, stray, ownCut]
    };
    expect(getOutlineBoundsUm(resolveEffectiveOutline(custom).outline.polygon)).toEqual(getOutlineBoundsUm(c));

    const restored = restoreParametricOutline(custom, KCOMP);
    expect(ids(restored)).toEqual(['own_cut', 'own_stray']);
    expect(restored.outline.polygon).toEqual(fit.outline.polygon);
    expect(restored.outline.cutouts).toEqual(fit.outline.cutouts);
    // Smaller than the parametric outline, the own loop would have milled a 60 × 50 mm hole into the board
    expect(boundsOf(resolveEffectiveOutline(restored).userCutoutPolygons)).toEqual(boundsOf([ownCut.points!]));
  });

  it('drops the own outline on a preset change in custom mode as well', () => {
    const store = customStoreWithOwnOuter('compact-header', [edgeLoop('own_outer', rectPoly(12000, 4000, 72000, 64000))]);
    const custom = store.doc!;
    store.changePreset('full-cutout');
    expect(ids(store.doc!)).toEqual(['own_cut']);
    expect(boundsOf(resolveEffectiveOutline(store.doc!).userCutoutPolygons)).toEqual(boundsOf([ownCut.points!]));
    expect(store.undo()).toBe(true);
    expect(store.doc).toEqual(custom);
  });
});
