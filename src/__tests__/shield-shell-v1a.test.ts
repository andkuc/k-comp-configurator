// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Deterministic Unit & Template Tests for Shield PCB Editor v1a (Grid, Layer Popover, 3-Tier Skill Matrix & 15-Tool Rail)
import { describe, expect, it, beforeEach } from 'vitest';
import { getBoardById } from '../boards';
import {
  ALL_SHIELD_LAYERS,
  DEFAULT_SHIELD_GRID_CONFIG,
  SHIELD_GRID_STORAGE_KEY,
  applyLayerVisibilityPreset,
  countHiddenShieldLayers,
  formatGridButtonSummary,
  formatShieldCoordPair,
  formatShieldLength,
  getEffectiveGridStepUm,
  milToUm,
  normalizeGridConfig,
  snapCoordToGrid,
  umToMil,
  unitToUm
} from '../core/shield';
import type { DerivedWorkspace } from '../store/bus';
import { renderShieldGridDialogHtml } from '../workspaces/views/shield/grid-dialog';
import { renderShieldLayerPopoverHtml } from '../workspaces/views/shield/layer-popover';
import { renderShieldOptionsBarHtml } from '../workspaces/views/shield/options-bar';
import { ShieldSessionStore } from '../workspaces/views/shield/session-store';
import { getShieldSkillCapabilities } from '../workspaces/views/shield/skill-capabilities';
import {
  SHIELD_TOOLS,
  getVisibleToolsForRail,
  renderShieldToolRailHtml
} from '../workspaces/views/shield/tool-registry';
import {
  renderCanvasHudHtml,
  renderShieldHeaderHtml,
  renderShieldStatusBarHtml
} from '../workspaces/views/shield/toolbar-template';

const tMock = (key: string, vars?: Record<string, unknown> | null): string => {
  if (!vars) return key;
  return `${key}:${JSON.stringify(vars)}`;
};

describe('Shield v1a — Headless Grid & Layer Visibility Model', () => {
  it('converts accurately between mm, mil, and IntUm', () => {
    expect(milToUm(100)).toBe(2540);
    expect(milToUm(50)).toBe(1270);
    expect(milToUm(25)).toBe(635);
    expect(umToMil(2540)).toBeCloseTo(100, 4);
    expect(unitToUm(1.27, 'mm')).toBe(1270);
    expect(unitToUm(50, 'mil')).toBe(1270);
  });

  it('normalizes out-of-range grid configs and clamps safely', () => {
    const norm = normalizeGridConfig({
      unit: 'mil',
      sizeUm: 5,
      altSizeUm: 999999,
      style: 'lines',
      multiple: 42
    });
    expect(norm.unit).toBe('mil');
    expect(norm.sizeUm).toBe(25);
    expect(norm.altSizeUm).toBe(25400);
    expect(norm.style).toBe('lines');
    expect(norm.multiple).toBe(10);
  });

  it('switches snap step cleanly when Alt-Grid is held', () => {
    const cfg = normalizeGridConfig({ unit: 'mm', sizeUm: 2540, altSizeUm: 635, style: 'dots', multiple: 2 });
    expect(getEffectiveGridStepUm(cfg, false)).toBe(2540);
    expect(getEffectiveGridStepUm(cfg, true)).toBe(635);
    expect(snapCoordToGrid(2000, cfg, false)).toBe(2540);
    expect(snapCoordToGrid(2000, cfg, true)).toBe(1905);
  });

  it('formats coordinates and grid summaries in both mm and mil', () => {
    expect(formatShieldLength(2540, 'mm')).toBe('2.54 mm');
    expect(formatShieldLength(2540, 'mil')).toBe('100 mil');
    expect(formatShieldCoordPair(2540, 1270, 'mm')).toBe('X 2.54 · Y 1.27 mm');
    expect(formatShieldCoordPair(2540, 1270, 'mil')).toBe('X 100.0 · Y 50.0 mil');
    expect(formatGridButtonSummary(DEFAULT_SHIELD_GRID_CONFIG, false)).toBe('25 mil');
    expect(formatGridButtonSummary(DEFAULT_SHIELD_GRID_CONFIG, true)).toBe('5 mil (ALT)');
  });

  it('applies layer visibility presets and counts hidden layers', () => {
    const topOnly = applyLayerVisibilityPreset('top');
    expect(topOnly['F.Cu']).toBe(true);
    expect(topOnly['B.Cu']).toBe(false);
    expect(topOnly['F.SilkS']).toBe(true);
    expect(topOnly['B.SilkS']).toBe(false);
    expect(topOnly['Edge.Cuts']).toBe(true);
    expect(countHiddenShieldLayers(topOnly, ALL_SHIELD_LAYERS)).toBe(2);

    const silkMech = applyLayerVisibilityPreset('silk-mech');
    expect(silkMech['F.Cu']).toBe(false);
    expect(silkMech['B.Cu']).toBe(false);
    expect(silkMech['Edge.Cuts']).toBe(true);
    expect(countHiddenShieldLayers(silkMech, ALL_SHIELD_LAYERS)).toBe(2);
  });
});

describe('Shield v1a — 3-Tier Skill Capabilities & 15-Tool Registry', () => {
  it('differentiates Beginner, Intermediate, and Professional presets cleanly', () => {
    const beg = getShieldSkillCapabilities('beginner');
    const mid = getShieldSkillCapabilities('intermediate');
    const pro = getShieldSkillCapabilities('professional');
    const cust = getShieldSkillCapabilities('custom');

    expect(beg.filterToolsByPhase).toBe(true);
    expect(beg.allowMilUnit).toBe(false);
    expect(beg.allowAltGrid).toBe(false);
    expect(beg.allowCncFabProfile).toBe(false);
    expect(beg.availableLayers).toEqual(['F.Cu', 'B.Cu', 'F.SilkS']);

    expect(mid.filterToolsByPhase).toBe(false);
    expect(mid.allowMilUnit).toBe(true);
    expect(mid.allowAltGrid).toBe(true);
    expect(mid.allowCncFabProfile).toBe(false);
    expect(mid.allowIpcOverlay).toBe(false);
    expect(mid.availableLayers).toHaveLength(5);

    expect(pro.allowCncFabProfile).toBe(true);
    expect(pro.allowIpcOverlay).toBe(true);
    expect(pro.allowPourAdvancedOptions).toBe(true);
    expect(pro.commandLineDefaultOpen).toBe(true);
    expect(cust.level).toBe('professional');
  });

  it('registers all 15 tools with unique IDs, conflict-free shortcuts, and Inkscape-safe icons', () => {
    expect(SHIELD_TOOLS).toHaveLength(15);
    const ids = new Set(SHIELD_TOOLS.map((t) => t.id));
    const shortcuts = new Set(SHIELD_TOOLS.map((t) => t.shortcut.toUpperCase()));
    expect(ids.size).toBe(15);
    expect(shortcuts.size).toBe(15);

    for (const tool of SHIELD_TOOLS) {
      expect(tool.iconSvg).toContain('<svg');
      expect(tool.iconSvg).not.toContain('<filter');
      expect(tool.iconSvg.toLowerCase()).not.toContain('arduino');
    }
  });

  it('filters Beginner tool rail by phase while Intermediate/Pro show all 15 with phase emphasis', () => {
    const beg = getShieldSkillCapabilities('beginner');
    const mid = getShieldSkillCapabilities('intermediate');

    const begPlace = getVisibleToolsForRail(beg, 'place');
    expect(begPlace.some((x) => x.def.id === 'select')).toBe(true);
    expect(begPlace.some((x) => x.def.id === 'rotate')).toBe(true);
    expect(begPlace.some((x) => x.def.id === 'route')).toBe(false);
    expect(begPlace.some((x) => x.def.id === 'group')).toBe(false);

    const begRoute = getVisibleToolsForRail(beg, 'route');
    expect(begRoute.some((x) => x.def.id === 'route')).toBe(true);
    expect(begRoute.some((x) => x.def.id === 'via')).toBe(true);
    expect(begRoute.some((x) => x.def.id === 'rotate')).toBe(false);

    const midRoute = getVisibleToolsForRail(mid, 'route');
    expect(midRoute).toHaveLength(15);
    expect(midRoute.find((x) => x.def.id === 'route')?.emphasized).toBe(true);
    expect(midRoute.find((x) => x.def.id === 'circle')?.emphasized).toBe(false);
  });
});

describe('Shield v1a — Session Store & De-Duplicated Shell Templates', () => {
  beforeEach(() => {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(SHIELD_GRID_STORAGE_KEY);
  });

  it('persists GridConfig, auto-toggles BOM panel per phase, and keeps popovers mutually exclusive', () => {
    const store = new ShieldSessionStore();
    const board = getBoardById('kcomp-v2');
    if (!board) throw new Error('Expected kcomp-v2 board profile');
    store.hydrateForBoard(board);

    expect(store.bomPanelOpen).toBe(true);
    store.updateGridConfig({ unit: 'mil', sizeUm: 1270, altSizeUm: 254, style: 'lines', multiple: 4 });
    expect(store.gridUm).toBe(1270);

    store.altGridActive = true;
    expect(store.gridUm).toBe(254);
    store.altGridActive = false;

    const reloaded = new ShieldSessionStore();
    expect(reloaded.gridConfig).toEqual({
      unit: 'mil',
      sizeUm: 1270,
      altSizeUm: 254,
      style: 'lines',
      multiple: 4
    });

    store.togglePopover('grid');
    expect(store.openPopover).toBe('grid');
    store.togglePopover('layers');
    expect(store.openPopover).toBe('layers');
    store.togglePopover('layers');
    expect(store.openPopover).toBe('none');

    store.setPhase('route');
    expect(store.bomPanelOpen).toBe(false);
    store.setPhase('place');
    expect(store.bomPanelOpen).toBe(true);
  });

  it('eliminates duplicate 2D/3D and Grid controls across Header, Options Bar, HUD, and Dialogs', () => {
    const store = new ShieldSessionStore();
    const board = getBoardById('kcomp-v2');
    if (!board) throw new Error('Expected kcomp-v2 board profile');
    store.hydrateForBoard(board);
    const derived: DerivedWorkspace = {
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
    const beg = getShieldSkillCapabilities('beginner');
    const pro = getShieldSkillCapabilities('professional');

    // Header has 4-phase stepper and NO duplicate grid select or 2D/3D view mode toggles
    const headerHtml = renderShieldHeaderHtml(store, derived, tMock);
    expect(headerHtml).toContain('data-shield-phase="place"');
    expect(headerHtml).not.toContain('data-shield-grid');
    expect(headerHtml).not.toContain('data-view-mode');

    // Check-phase options bar has NO duplicate 2D/3D buttons (they live solely in Canvas HUD)
    store.setPhase('check');
    const checkOptPro = renderShieldOptionsBarHtml(store, derived, pro, tMock);
    expect(checkOptPro).not.toContain('data-view-mode');
    expect(checkOptPro).toContain('data-toggle="ipc"');

    const checkOptBeg = renderShieldOptionsBarHtml(store, derived, beg, tMock);
    expect(checkOptBeg).not.toContain('data-toggle="ipc"');

    // Canvas HUD is the single place for 2D / 3D / 2.5D Stack-Up
    const hudHtml = renderCanvasHudHtml(store, tMock);
    expect(hudHtml).toContain('data-view-mode="2d"');
    expect(hudHtml).toContain('data-view-mode="3d"');
    expect(hudHtml).toContain('data-view-mode="stackup"');

    // Status bar exposes Grid & Layers dialog triggers
    const statusHtml = renderShieldStatusBarHtml(store, pro, tMock);
    expect(statusHtml).toContain('data-toggle-popover="grid"');
    expect(statusHtml).toContain('data-toggle-popover="layers"');

    // Grid dialog respects Beginner vs. Pro capabilities (mil & Alt-Grid hidden for Beginner)
    store.openPopover = 'grid';
    const begGridHtml = renderShieldGridDialogHtml(store, beg, tMock);
    expect(begGridHtml).not.toContain('data-grid-unit="mil"');
    expect(begGridHtml).not.toContain('data-grid-alt-input');

    const proGridHtml = renderShieldGridDialogHtml(store, pro, tMock);
    expect(proGridHtml).toContain('data-grid-unit="mil"');
    expect(proGridHtml).toContain('data-grid-alt-input');

    // Layer popover respects Beginner (3 layers) vs Pro (5 layers + IPC)
    store.openPopover = 'layers';
    const begLayerHtml = renderShieldLayerPopoverHtml(store, beg, tMock);
    expect(begLayerHtml).toContain('data-layer-vis="F.Cu"');
    expect(begLayerHtml).not.toContain('data-layer-vis="Edge.Cuts"');

    const proLayerHtml = renderShieldLayerPopoverHtml(store, pro, tMock);
    expect(proLayerHtml).toContain('data-layer-vis="Edge.Cuts"');
    expect(proLayerHtml).toContain('data-ov-toggle="ipc"');

    // Tool rail renders BOM toggle + active tool state
    const railHtml = renderShieldToolRailHtml({
      activeTool: 'select',
      phase: 'place',
      bomOpen: true,
      bomCount: 3,
      caps: pro,
      t: tMock
    });
    expect(railHtml).toContain('data-toggle-bom');
    expect(railHtml).toContain('data-tool-mode="select"');
    expect(railHtml).toContain('data-tool-mode="ruler"');
  });
});
