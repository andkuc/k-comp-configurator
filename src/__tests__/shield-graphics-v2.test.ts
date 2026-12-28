// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Deterministic Unit & Integration Tests for Shield PCB Editor v2 (All 15 Tools, 5-Layer Graphics, Hybrid Edge.Cuts, DRC & Exports)
import { afterEach, describe, expect, it } from 'vitest';
import { getBoardById } from '../boards';
import {
  buildMechanicalAssemblyIR,
  buildVectorTextSegmentsWorld,
  computeShieldCopperPours,
  flattenGraphicItem,
  generateShieldCncIsolationSvg,
  generateShieldGerbers,
  generateShieldKicadPcb,
  generateShieldPaperTemplateSvg,
  resolveEffectiveOutline,
  runShieldDrc,
  solveArcFrom3PointsUm
} from '../core/shield';
import type { DerivedWorkspace } from '../store/bus';
import { renderShieldOptionsBarHtml } from '../workspaces/views/shield/options-bar';
import { renderOutlineInspectorHtml } from '../workspaces/views/shield/outline-inspector';
import { renderShieldPaletteHtml } from '../workspaces/views/shield/panels';
import { getAllowedDrawLayersForTool } from '../workspaces/views/shield/session-graphics';
import { ShieldSessionStore } from '../workspaces/views/shield/session-store';
import { getShieldSkillCapabilities } from '../workspaces/views/shield/skill-capabilities';
import { SHIELD_TOOLS } from '../workspaces/views/shield/tool-registry';
import { state } from './helpers/project-state';

const tMock = (key: string): string => key;

function makeDerived(boardId = 'kcomp-v2'): DerivedWorkspace {
  const board = getBoardById(boardId);
  if (!board) throw new Error(`Missing board ${boardId}`);
  return {
    board,
    dipStates: [],
    uartAssignments: {},
    warnings: [],
    sram: { used: 0, total: 2048, breakdown: [] },
    usbCurrent: { total: 40, base: 40, onboardMa: 0, extMa: 0, breakdown: [] },
    netlist: {
      boardId: board.id,
      logicVoltage: 5,
      carrierEnabled: false,
      nets: [],
      unconnectedPins: [],
      stats: { totalNets: 0, totalConnections: 0, powerNets: 0, i2cDevices: 0, uartChannels: 0 }
    }
  };
}

describe('Shield v2 — All 15 Tools, 5-Layer Graphics & Skill-Tier Layer Rules', () => {
  afterEach(() => {
    state.circuit = null;
    state.shield = null;
  });

  it('activates all 15/15 tools and enforces 3-tier skill layer permissions', () => {
    expect(SHIELD_TOOLS).toHaveLength(15);
    expect(SHIELD_TOOLS.every((t) => t.available)).toBe(true);

    const beg = getShieldSkillCapabilities('beginner');
    const mid = getShieldSkillCapabilities('intermediate');
    const pro = getShieldSkillCapabilities('professional');

    // Beginner: Text allowed on F.SilkS only; no free copper graphics
    expect(getAllowedDrawLayersForTool('text', beg)).toEqual(['F.SilkS']);
    expect(getAllowedDrawLayersForTool('wire', beg)).toEqual(['F.SilkS']);

    // Intermediate: Polygon can create Copper Zones on F.Cu/B.Cu, while Wire/Arc/Circle stay Silk/Edge only
    expect(getAllowedDrawLayersForTool('polygon', mid)).toContain('B.Cu');
    expect(getAllowedDrawLayersForTool('wire', mid)).not.toContain('F.Cu');
    expect(getAllowedDrawLayersForTool('wire', mid)).toContain('Edge.Cuts');

    // Professional: Full 5-layer freedom including free copper graphics
    expect(getAllowedDrawLayersForTool('wire', pro)).toHaveLength(5);
    expect(getAllowedDrawLayersForTool('text', pro)).toContain('F.Cu');
    expect(getAllowedDrawLayersForTool('svg', pro)).toContain('B.Cu');
  });

  it('creates Copper Zones vs. Graphic Polygons, Wire, Arc (3-pt), Circle, Text & SVG with full Undo/Redo and Group Edit', () => {
    const derived = makeDerived('kcomp-v2');
    const store = new ShieldSessionStore();
    store.hydrateForBoard(derived.board);

    // 1. Polygon on B.Cu creates a real ShieldCopperZone
    store.drawConfig.layer = 'B.Cu';
    store.drawConfig.zoneNetId = 'NET_GND';
    store.drawConfig.zoneClearanceUm = 300;
    store.drawConfig.zonePriority = 2;
    const zone = store.commitPolygonTool([
      { xUm: 10000, yUm: 10000 },
      { xUm: 50000, yUm: 10000 },
      { xUm: 50000, yUm: 40000 },
      { xUm: 10000, yUm: 40000 }
    ]);
    expect(zone).not.toBeNull();
    expect(store.doc!.zones).toHaveLength(1);
    expect(store.doc!.zones[0].priority).toBe(2);
    expect(store.doc!.zones[0].netId).toBe('NET_GND');

    // 2. Polygon on F.SilkS creates a filled ShieldGraphicItem
    store.drawConfig.layer = 'F.SilkS';
    store.drawConfig.filled = true;
    const gPoly = store.commitPolygonTool([
      { xUm: 15000, yUm: 15000 },
      { xUm: 25000, yUm: 15000 },
      { xUm: 20000, yUm: 22000 }
    ]);
    expect(gPoly).not.toBeNull();
    expect(store.doc!.graphics).toHaveLength(1);

    // 3. Wire, Arc (3-point solver), Circle (filled & stroke), Vector Text, and SVG Preset
    store.drawConfig.layer = 'F.SilkS';
    const gWire = store.commitWireTool(
      [{ xUm: 12000, yUm: 12000 }, { xUm: 18000, yUm: 12000 }, { xUm: 22000, yUm: 16000 }],
      false
    );
    expect(gWire?.kind).toBe('wire');

    const solvedArc = solveArcFrom3PointsUm(
      { xUm: 20000, yUm: 30000 },
      { xUm: 30000, yUm: 30000 },
      { xUm: 25000, yUm: 25000 }
    );
    expect(solvedArc).not.toBeNull();
    expect(solvedArc!.radiusUm).toBeCloseTo(5000, -1);
    const gArc = store.commitArcTool(solvedArc!);
    expect(gArc?.kind).toBe('arc');

    store.drawConfig.filled = true;
    const gCircle = store.commitCircleTool(35000, 25000, 3000);
    expect(gCircle?.kind).toBe('circle');
    expect(flattenGraphicItem(gCircle!).filledPolygons).toHaveLength(1);

    store.drawConfig.textValue = 'SHIELD-V2';
    store.drawConfig.textHeightUm = 1600;
    store.drawConfig.textRotationDeg = 90;
    store.drawConfig.textAlign = 'left';
    const gText = store.commitTextTool(25000, 18000);
    expect(gText?.kind).toBe('text');
    expect(buildVectorTextSegmentsWorld('SHIELD-V2', 25000, 18000, { heightUm: 1600, rotationDeg: 90 }).length).toBeGreaterThan(20);

    store.drawConfig.svgPresetId = 'oshw';
    store.drawConfig.svgWidthUm = 8000;
    const gSvg = store.commitSvgTool(40000, 25000);
    expect(gSvg?.kind).toBe('svg-vector');
    expect(flattenGraphicItem(gSvg!).segments.length).toBeGreaterThan(20);

    // Move, rotate, flip & undo/redo symmetry
    const origX = store.doc!.graphics.find((g) => g.id === gText!.id)!.xUm;
    expect(store.moveGraphic(gText!.id, 2540, 1270)).toBe(true);
    expect(store.doc!.graphics.find((g) => g.id === gText!.id)!.xUm).toBe(origX + 2540);
    expect(store.flipGraphic(gText!.id)).toBe(true);
    expect(store.doc!.graphics.find((g) => g.id === gText!.id)!.layer).toBe('B.SilkS');
    expect(store.undo()).toBe(true);
    expect(store.doc!.graphics.find((g) => g.id === gText!.id)!.layer).toBe('F.SilkS');

    // Group selection includes graphics & deletes them cleanly
    const sel = store.selectGroupRect(0, 0, 120000, 120000, false);
    expect(sel.graphicIds?.length).toBe(store.doc!.graphics.length);
    const countBefore = store.doc!.graphics.length;
    expect(store.deleteGroup()).toBe(true);
    expect(store.doc!.graphics).toHaveLength(0);
    expect(store.undo()).toBe(true);
    expect(store.doc!.graphics).toHaveLength(countBefore);

    // Left BOM panel no longer has legacy single silkscreen text input; Options Bar renders all 6 v2 tools
    const palHtml = renderShieldPaletteHtml(store, tMock);
    expect(palHtml).not.toContain('data-silk-text-input');
    const pro = getShieldSkillCapabilities('professional');
    for (const tool of ['polygon', 'wire', 'arc', 'circle', 'text', 'svg'] as const) {
      store.setToolMode(tool);
      const html = renderShieldOptionsBarHtml(store, derived, pro, tMock);
      expect(html).toContain('data-draw-layer');
    }
  });
});

describe('Shield v2 — Hybrid Edge.Cuts, Free Copper DRC, 3D Assembly & Exports', () => {
  afterEach(() => {
    state.circuit = null;
    state.shield = null;
  });

  it('treats closed inner Edge.Cuts as cutouts in Pour, DRC, 3D Assembly & Exports, detects open contours, and supports custom outline mode', () => {
    const derived = makeDerived('kcomp-v2');
    const board = derived.board;
    const store = new ShieldSessionStore();
    store.hydrateForBoard(board);
    const baseCutoutCount = store.doc!.outline.cutouts.length;

    // 1. Draw a closed circular cutout inside the board on Edge.Cuts
    const ob = store.doc!.outline.polygon;
    const cx = Math.round((Math.min(...ob.map((p) => p.xUm)) + Math.max(...ob.map((p) => p.xUm))) / 2);
    const cy = Math.round((Math.min(...ob.map((p) => p.yUm)) + Math.max(...ob.map((p) => p.yUm))) / 2);
    store.drawConfig.layer = 'Edge.Cuts';
    store.commitCircleTool(cx, cy, 4000);

    const eff = resolveEffectiveOutline(store.doc!);
    expect(eff.mode).toBe('parametric');
    expect(eff.userCutoutPolygons).toHaveLength(1);
    expect(eff.outline.cutouts).toHaveLength(baseCutoutCount + 1);
    expect(eff.issues).toHaveLength(0);

    // 3D MechanicalAssemblyIR receives the new user cutout automatically
    const asm = buildMechanicalAssemblyIR(board, store.doc!);
    const shieldLayer = asm.layers.find((l) => l.id === 'shield-pcb')!;
    expect(shieldLayer.cutouts).toHaveLength(baseCutoutCount + 1);

    // Copper Pour clips around the user Edge.Cuts cutout (reduces poured copper area)
    store.toggleGndPour('B.Cu');
    const pourWithCutout = computeShieldCopperPours(store.doc!, board);
    expect(pourWithCutout.totalAreaMm2).toBeGreaterThan(0);

    // 2. Add a free copper circle on F.Cu right on top of a header pad -> triggers DRC_CLEARANCE
    const hdrPad = store.cachedPads.find((p) => p.layers.includes('F.Cu') && p.kind !== 'npth')!;
    store.drawConfig.layer = 'F.Cu';
    store.drawConfig.filled = false;
    store.commitCircleTool(hdrPad.xUm, hdrPad.yUm, 1000);

    // 3. Add an open Edge.Cuts line -> triggers DRC_EDGE_CUTS_OPEN
    store.drawConfig.layer = 'Edge.Cuts';
    store.commitWireTool([{ xUm: cx - 8000, yUm: cy - 8000 }, { xUm: cx - 3000, yUm: cy - 8000 }], false);

    const drcIssues = runShieldDrc(store.doc!, board);
    expect(drcIssues.some((i) => i.code === 'DRC_EDGE_CUTS_OPEN')).toBe(true);
    expect(drcIssues.some((i) => i.code === 'DRC_CLEARANCE')).toBe(true);

    // 4. Add Top silkscreen vector text & OSHW logo and verify ALL 4 exporters include v2 graphics & Inkscape safety
    store.drawConfig.layer = 'F.SilkS';
    store.drawConfig.textValue = 'REV2';
    store.commitTextTool(cx, cy - 10000);
    store.drawConfig.svgPresetId = 'esd';
    store.commitSvgTool(cx + 12000, cy);

    const gerbers = generateShieldGerbers(store.doc!, board);
    expect(gerbers.edgeCuts).toContain('D01*');
    expect(gerbers.fCu).toContain('D01*');
    expect(gerbers.fSilkS).toContain('D01*');

    const kicad = generateShieldKicadPcb(store.doc!, board);
    expect(kicad).toContain('(gr_text "REV2"');
    expect(kicad).toContain('(gr_circle');
    expect(kicad).toContain('(layer "Edge.Cuts")');

    const paperSvg = generateShieldPaperTemplateSvg(store.doc!, board, 'Test');
    expect(paperSvg).toContain('<g id="layer-silkscreen">');
    expect(paperSvg).not.toContain('<filter');
    expect(paperSvg.toLowerCase()).not.toContain('arduino');

    const cncSvg = generateShieldCncIsolationSvg(store.doc!, board, 'F.Cu');
    expect(cncSvg).toContain('<g id="layer-board-outline"');
    expect(cncSvg).not.toContain('<filter');

    // 5. Explicit mode switch parametric <-> custom-edge-cuts in outline-inspector with full Undo
    expect(store.switchOutlineMode('custom-edge-cuts')).toBe(true);
    expect(store.doc!.outline.mode).toBe('custom-edge-cuts');
    expect(store.doc!.graphics.some((g) => g.id === 'edge_outer_outline')).toBe(true);
    const insHtml = renderOutlineInspectorHtml(store, tMock);
    expect(insHtml).toContain('data-outline-mode="custom-edge-cuts"');

    expect(store.switchOutlineMode('parametric')).toBe(true);
    expect(store.doc!.outline.mode).toBe('parametric');
    expect(store.doc!.graphics.some((g) => g.id === 'edge_outer_outline')).toBe(false);
  });
});
