// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Deterministic Unit & Integration Tests for Shield PCB Editor v3 (Eagle CLI, Autocomplete, History, QA Fixes, Board Matrix & Preview Graduation)
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getBoardById } from '../boards';
import { addDiscretePart, createEmptyCircuit } from '../core/circuit';
import {
  SHIELD_CLI_COMMANDS,
  SHIELD_GRID_STORAGE_KEY,
  ShieldCliHistory,
  completeShieldCliInput,
  executeShieldCliCommand,
  parseCliCoordList,
  parseCliCoordPair,
  parseCliLayerToken,
  resolveShieldCliCommand,
  tokenizeShieldCliInput
} from '../core/shield';
import { state } from '../core/state';
import { settingsStore } from '../store';
import type { DerivedWorkspace } from '../store/bus';
import { isDiscreteCircuitUiEnabled } from '../ui/circuit-bridge';
import { WORKSPACES } from '../workspaces/registry';
import { buildShieldCliAutocompleteContext, createShieldCliHost } from '../workspaces/views/shield/cli-host';
import { createShieldCommandBarController, renderShieldCommandBarHtml } from '../workspaces/views/shield/command-bar';
import { createShieldWorkspaceModule } from '../workspaces/views/shield/index';
import { formatShieldLayerName, renderShieldLayerPopoverHtml } from '../workspaces/views/shield/layer-popover';
import { renderShieldOptionsBarHtml } from '../workspaces/views/shield/options-bar';
import { renderShieldInspectorHtml } from '../workspaces/views/shield/panels';
import { ShieldSessionStore } from '../workspaces/views/shield/session-store';
import { getShieldSkillCapabilities } from '../workspaces/views/shield/skill-capabilities';
import { renderCanvasHudHtml, renderShieldStatusBarHtml } from '../workspaces/views/shield/toolbar-template';
import { cascade, declarations, selectors } from './helpers/css-cascade';

const tMock = (key: string, vars?: Record<string, unknown> | null): string =>
  vars ? `${key}:${JSON.stringify(vars)}` : key;

function makeDerived(boardId: string): DerivedWorkspace {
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
      logicVoltage: board.electrical.logicVoltage,
      carrierEnabled: false,
      nets: [],
      unconnectedPins: [],
      stats: { totalNets: 0, totalConnections: 0, powerNets: 0, i2cDevices: 0, uartChannels: 0 }
    }
  };
}

describe('Shield v3 — Headless Eagle CLI Tokenizer, Coordinates, Autocomplete & History', () => {
  it('tokenizes quotes, parentheses, and commas and resolves all 22 commands with zero alias collisions', () => {
    expect(tokenizeShieldCliInput(`TEXT 'Rev (1.0), Top' (10, 20)`)).toEqual(['TEXT', 'Rev (1.0), Top', '10', '20']);
    expect(tokenizeShieldCliInput('MOVE R1 (@5 -2.5)')).toEqual(['MOVE', 'R1', '@5', '-2.5']);

    const seenAliases = new Set<string>();
    for (const cmd of SHIELD_CLI_COMMANDS) {
      for (const alias of cmd.aliases) {
        expect(seenAliases.has(alias), `Duplicate CLI alias "${alias}"`).toBe(false);
        seenAliases.add(alias);
        expect(resolveShieldCliCommand(alias)?.id).toBe(cmd.id);
      }
    }
    // Eagle alias disambiguation: W/WI = WIRE, ROU = ROUTE
    expect(resolveShieldCliCommand('w')?.id).toBe('wire');
    expect(resolveShieldCliCommand('wi')?.id).toBe('wire');
    expect(resolveShieldCliCommand('rou')?.id).toBe('route');
    expect(resolveShieldCliCommand('pol')?.id).toBe('poly');
    expect(resolveShieldCliCommand('rat')?.id).toBe('ratsnest');
  });

  it('parses absolute (x y) and relative (@dx dy) coordinates in mm and mil with chaining', () => {
    const origin = { xUm: 10000, yUm: 20000 };
    const absMm = parseCliCoordPair(['15.5', '25'], 0, 'mm', origin);
    expect(absMm?.point).toEqual({ xUm: 15500, yUm: 25000 });
    expect(absMm?.relative).toBe(false);

    const absMil = parseCliCoordPair(['100', '50'], 0, 'mil', origin);
    expect(absMil?.point).toEqual({ xUm: 2540, yUm: 1270 });

    const relMm = parseCliCoordPair(['@5', '-2.5'], 0, 'mm', origin);
    expect(relMm?.point).toEqual({ xUm: 15000, yUm: 17500 });
    expect(relMm?.relative).toBe(true);

    const relMilSuffix = parseCliCoordPair(['@100mil', '50mil'], 0, 'mm', origin);
    expect(relMilSuffix?.point).toEqual({ xUm: 12540, yUm: 21270 });

    const chain = parseCliCoordList(['10', '10', '@5', '0', '@0', '5'], 0, 'mm', { xUm: 0, yUm: 0 });
    expect(chain.points).toEqual([
      { xUm: 10000, yUm: 10000 },
      { xUm: 15000, yUm: 10000 },
      { xUm: 15000, yUm: 15000 }
    ]);

    expect(parseCliLayerToken('1')).toBe('F.Cu');
    expect(parseCliLayerToken('16')).toBe('B.Cu');
    expect(parseCliLayerToken('20')).toBe('Edge.Cuts');
    expect(parseCliLayerToken('21')).toBe('F.SilkS');
    expect(parseCliLayerToken('22')).toBe('B.SilkS');
  });

  it('provides contextual Tab-autocomplete and Up/Down history navigation', () => {
    const ctx = {
      availableLayers: ['F.Cu', 'B.Cu', 'F.SilkS', 'B.SilkS', 'Edge.Cuts'] as const,
      partRefDesList: ['R1', 'R2', 'LED1'],
      netLabels: ['GND', '+5V', 'I2C_SDA']
    };

    expect(completeShieldCliInput('gr', ctx)).toEqual({ completed: 'GRID ', candidates: ['GRID'], changed: true });
    const ro = completeShieldCliInput('r', ctx);
    expect(ro.candidates).toEqual(['ROTATE', 'ROUTE', 'RIPUP', 'RATSNEST', 'REDO']);
    expect(completeShieldCliInput('MOVE L', ctx).completed).toBe('MOVE LED1 ');
    expect(completeShieldCliInput('LAYER B.', ctx).candidates).toEqual(['B.Cu', 'B.SilkS']);
    expect(completeShieldCliInput('VIA I2C', ctx).completed).toBe('VIA I2C_SDA ');

    const hist = new ShieldCliHistory(10);
    hist.push('GRID 1.27');
    hist.push('GRID 1.27'); // deduplicated consecutive entry
    hist.push('LAYER B.Cu');
    expect(hist.getAll()).toEqual(['GRID 1.27', 'LAYER B.Cu']);
    expect(hist.prev('DR')).toBe('LAYER B.Cu');
    expect(hist.prev('DR')).toBe('GRID 1.27');
    expect(hist.next()).toBe('LAYER B.Cu');
    expect(hist.next()).toBe('DR'); // restores live draft
  });
});

describe('Shield v3 — End-to-End Eagle CLI Command Execution with Undo/Redo & Skill Guards', () => {
  beforeEach(() => {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(SHIELD_GRID_STORAGE_KEY);
    state.circuit = null;
    state.shield = null;
  });

  afterEach(() => {
    state.circuit = null;
    state.shield = null;
    settingsStore.reset();
  });

  it('executes GRID, LAYER, MARK, MOVE, ROTATE, NAME, VALUE, ROUTE, VIA, RIPUP, POLY, WIRE, ARC, CIRCLE, TEXT, RATSNEST, DRC, UNDO/REDO & FIT/ZOOM', () => {
    const board = getBoardById('kcomp-v2')!;
    const c0 = createEmptyCircuit(board.id);
    const { doc: c1 } = addDiscretePart(c0, 'resistor', { refDes: 'R1', params: { ohms: 1000 } });
    state.circuit = c1;

    const store = new ShieldSessionStore();
    store.hydrateForBoard(board);

    let fitCount = 0;
    let zoomFactor = 1;
    let panned: { xUm: number; yUm: number } | null = null;
    const proCaps = getShieldSkillCapabilities('professional');
    const host = createShieldCliHost(store, () => proCaps, {
      fitCanvas: () => { fitCount += 1; },
      zoomBy: (f) => { zoomFactor *= f; },
      panTo: (xUm, yUm) => { panned = { xUm, yUm }; }
    });

    // GRID (mm + size + alt + lines)
    expect(executeShieldCliCommand('GR mm 1.27 lines alt 0.25', host).ok).toBe(true);
    expect(store.gridConfig.unit).toBe('mm');
    expect(store.gridConfig.sizeUm).toBe(1270);
    expect(store.gridConfig.altSizeUm).toBe(250);
    expect(store.gridConfig.style).toBe('lines');

    // LAYER (Eagle numbers & KiCad names)
    expect(executeShieldCliCommand('LAYER 16', host).ok).toBe(true);
    expect(store.activeLayer).toBe('B.Cu');
    expect(executeShieldCliCommand('LAYER F.SilkS', host).ok).toBe(true);
    expect(store.drawConfig.layer).toBe('F.SilkS');

    // MARK + relative MOVE + ROTATE + bi-directional NAME / VALUE + UNDO / REDO
    expect(executeShieldCliCommand('MARK 20 20', host).ok).toBe(true);
    expect(store.markOriginUm).toEqual({ xUm: 20000, yUm: 20000 });

    expect(executeShieldCliCommand('MOVE R1 @5 -2.5', host).ok).toBe(true);
    const r1Moved = store.doc!.parts.find((p) => p.refDes === 'R1')!;
    expect(r1Moved.xUm).toBe(25000);
    expect(r1Moved.yUm).toBe(17500);

    // Locked header cannot be moved or renamed
    const lockedHdr = store.doc!.parts.find((p) => p.locked)!;
    expect(executeShieldCliCommand(`MOVE ${lockedHdr.refDes} 10 10`, host).ok).toBe(false);

    expect(executeShieldCliCommand('ROT R1 45', host).ok).toBe(true);
    expect(store.doc!.parts.find((p) => p.id === r1Moved.id)!.rotationDeg).toBe(45);

    expect(executeShieldCliCommand('NAME R1 R_LED', host).ok).toBe(true);
    expect(executeShieldCliCommand('VAL R_LED 4k7', host).ok).toBe(true);
    expect(store.doc!.parts.find((p) => p.id === r1Moved.id)!.refDes).toBe('R_LED');
    expect(state.circuit!.parts[0].refDes).toBe('R_LED');
    expect(state.circuit!.parts[0].valueLabel).toBe('4k7');

    // UNDO & REDO via CLI
    expect(executeShieldCliCommand('UNDO', host).ok).toBe(true);
    expect(store.doc!.parts.find((p) => p.id === r1Moved.id)!.valueLabel).not.toBe('4k7');
    expect(executeShieldCliCommand('REDO', host).ok).toBe(true);
    expect(store.doc!.parts.find((p) => p.id === r1Moved.id)!.valueLabel).toBe('4k7');

    // ROUTE + VIA + RIPUP net + RIPUP all
    expect(executeShieldCliCommand('ROU GND 30 30 @10 0 @0 5', host).ok).toBe(true);
    expect(store.doc!.traces.length).toBeGreaterThanOrEqual(2);
    expect(executeShieldCliCommand('VIA GND @2 2', host).ok).toBe(true);
    expect(store.doc!.vias).toHaveLength(1);
    expect(executeShieldCliCommand('RIP GND', host).ok).toBe(true);
    expect(store.doc!.traces).toHaveLength(0);
    expect(store.doc!.vias).toHaveLength(0);

    // POLY on B.Cu creates copper pour zone; RIPUP pour + RATSNEST repours
    expect(executeShieldCliCommand('LAYER B.Cu', host).ok).toBe(true);
    expect(executeShieldCliCommand('POLY 10 10 50 10 50 40 10 40', host).ok).toBe(true);
    expect(store.doc!.zones).toHaveLength(1);
    expect(executeShieldCliCommand('RIPUP pour', host).ok).toBe(true);
    expect(store.doc!.zones[0].poured).toBe(false);
    expect(executeShieldCliCommand('RATSNEST', host).ok).toBe(true);
    expect(store.doc!.zones[0].poured).toBe(true);

    // WIRE, ARC, CIRCLE, TEXT on F.SilkS
    expect(executeShieldCliCommand('LAYER F.SilkS', host).ok).toBe(true);
    expect(executeShieldCliCommand('W 10 10 20 10 20 20', host).ok).toBe(true);
    expect(executeShieldCliCommand('ARC 20 30 30 30 25 25', host).ok).toBe(true);
    expect(executeShieldCliCommand('CIR 35 25 3', host).ok).toBe(true);
    expect(executeShieldCliCommand(`TEXT 'K-COMP V3' 30 15`, host).ok).toBe(true);
    expect(store.doc!.graphics.map((g) => g.kind)).toEqual(['wire', 'arc', 'circle', 'text']);

    // DRC, FIT, ZOOM, MARK clear, HELP
    const drc = executeShieldCliCommand('DRC', host);
    expect(drc.ok).toBe(true);
    expect(store.phase).toBe('check');
    expect(executeShieldCliCommand('FIT', host).ok).toBe(true);
    expect(fitCount).toBe(1);
    expect(executeShieldCliCommand('ZOOM in', host).ok).toBe(true);
    expect(zoomFactor).toBeGreaterThan(1);
    expect(executeShieldCliCommand('ZOOM 40 30', host).ok).toBe(true);
    expect(panned).toEqual({ xUm: 40000, yUm: 30000 });
    expect(executeShieldCliCommand('MARK', host).ok).toBe(true);
    expect(store.markOriginUm).toBeNull();
    expect(executeShieldCliCommand('HELP MOVE', host).message).toContain('MOVE');
    expect(executeShieldCliCommand('NONEXISTENT', host).ok).toBe(false);
  });

  it('enforces Beginner capability restrictions in CLI (no mil unit, no Edge.Cuts)', () => {
    const store = new ShieldSessionStore();
    store.hydrateForBoard(getBoardById('kcomp-v2')!);
    const begCaps = getShieldSkillCapabilities('beginner');
    const host = createShieldCliHost(store, () => begCaps, {
      fitCanvas: () => {},
      zoomBy: () => {},
      panTo: () => {}
    });

    expect(executeShieldCliCommand('GRID mil', host).ok).toBe(false);
    expect(executeShieldCliCommand('LAYER Edge.Cuts', host).ok).toBe(false);
    expect(executeShieldCliCommand('LAYER F.Cu', host).ok).toBe(true);
  });
});

describe('Shield v3 — Command Bar UI, QA Bug Regressions, Board Matrix & Preview Graduation', () => {
  afterEach(() => {
    state.circuit = null;
    state.shield = null;
    settingsStore.reset();
    document.body.innerHTML = '';
  });

  it('gates CLI visibility & toggle across Beginner, Intermediate & Professional and handles Enter/Tab/Arrow keys', () => {
    const store = new ShieldSessionStore();
    store.hydrateForBoard(getBoardById('kcomp-v2')!);
    const beg = getShieldSkillCapabilities('beginner');
    const mid = getShieldSkillCapabilities('intermediate');
    const pro = getShieldSkillCapabilities('professional');

    // Status bar toggle button gating
    expect(renderShieldStatusBarHtml(store, beg, tMock, false)).not.toContain('data-toggle-cli');
    expect(renderShieldStatusBarHtml(store, mid, tMock, false)).toContain('data-toggle-cli');
    expect(renderShieldStatusBarHtml(store, pro, tMock, true)).toContain('data-toggle-cli');

    // HTML rendering gating
    expect(renderShieldCommandBarHtml({ open: true, caps: beg, feedback: null, candidates: [], t: tMock })).toBe('');
    expect(renderShieldCommandBarHtml({ open: false, caps: mid, feedback: null, candidates: [], t: tMock })).toBe('');
    expect(renderShieldCommandBarHtml({ open: true, caps: pro, feedback: null, candidates: [], t: tMock })).toContain('data-shield-cli-input');

    // Controller default states & DOM keyboard flow
    const host = createShieldCliHost(store, () => pro, { fitCanvas: () => {}, zoomBy: () => {}, panTo: () => {} });
    let refreshCount = 0;
    const ctrl = createShieldCommandBarController(store, host, {
      onRefresh: () => { refreshCount += 1; },
      onToggleOpen: () => {}
    });
    expect(ctrl.isOpen(beg)).toBe(false);
    expect(ctrl.isOpen(mid)).toBe(false);
    expect(ctrl.isOpen(pro)).toBe(true);
    expect(ctrl.toggle(mid)).toBe(true);
    expect(ctrl.isOpen(mid)).toBe(true);

    const slot = document.createElement('div');
    document.body.appendChild(slot);
    ctrl.renderInto(slot, pro, tMock);
    const inp = slot.querySelector<HTMLInputElement>('[data-shield-cli-input]')!;
    expect(inp).not.toBeNull();

    // Tab autocomplete
    inp.value = 'gr';
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(inp.value).toBe('GRID ');

    // Enter executes command & clears input
    inp.value = 'GRID mm 0.5';
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(store.gridConfig.sizeUm).toBe(500);
    expect(inp.value).toBe('');
    expect(refreshCount).toBe(1);

    // ArrowUp recalls history
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(inp.value).toBe('GRID mm 0.5');

    // Autocomplete context includes active nets
    const acCtx = buildShieldCliAutocompleteContext(store, pro);
    expect(acCtx.netLabels).toContain('GND');
  });

  it('regression: rotateSelected, flipSelectedSide & updateSelectedProps transform selected graphics without deleting them', () => {
    const store = new ShieldSessionStore();
    store.hydrateForBoard(getBoardById('kcomp-v2')!);
    store.drawConfig.layer = 'F.SilkS';
    store.drawConfig.textValue = 'TEST';
    const txt = store.commitTextTool(25000, 25000)!;
    expect(store.selectedGraphicId).toBe(txt.id);

    store.rotateSelected(90);
    expect(store.doc!.graphics).toHaveLength(1);
    expect(store.doc!.graphics[0].rotationDeg).toBe(90);

    store.flipSelectedSide();
    expect(store.doc!.graphics).toHaveLength(1);
    expect(store.doc!.graphics[0].layer).toBe('B.SilkS');

    store.updateSelectedProps({ valueLabel: 'UPDATED' });
    expect(store.doc!.graphics).toHaveLength(1);
    expect(store.doc!.graphics[0].text).toBe('UPDATED');
  });

  it('verifies Board Matrix (K-Comp V2, ESP32-S3, TinyArcBuddy) and graduated Preview-Gate presets', () => {
    // 1. Graduated workspace registry & preset matrix
    const shieldWs = WORKSPACES.find((w) => w.id === 'shield')!;
    const programWs = WORKSPACES.find((w) => w.id === 'program')!;
    expect(shieldWs.status).toBe('active');
    expect(programWs.status).toBe('preview');

    settingsStore.applyPreset('beginner', false);
    expect(settingsStore.getFeature('shieldWorkspace')).toBe(false);
    expect(isDiscreteCircuitUiEnabled()).toBe(false);

    settingsStore.applyPreset('intermediate', false);
    expect(settingsStore.getFeature('shieldWorkspace')).toBe(true);
    expect(isDiscreteCircuitUiEnabled()).toBe(false);

    settingsStore.applyPreset('professional', false);
    expect(settingsStore.getFeature('shieldWorkspace')).toBe(true);
    expect(isDiscreteCircuitUiEnabled()).toBe(true);

    // 2. Mount Shield workspace across all 3 boards
    const host = document.createElement('div');
    document.body.appendChild(host);
    const mod = createShieldWorkspaceModule();

    // K-Comp V2 -> full shell + CLI open in Pro
    mod.mount(host, {
      getDerived: () => makeDerived('kcomp-v2'),
      getActiveNodeId: () => 'main',
      switchWorkspace: async () => 'hardware',
      openHardwareCodeTab: () => {},
      setSection: () => {},
      t: tMock
    });
    expect(host.querySelector('[data-shield-cli-input]')).not.toBeNull();
    expect(host.querySelector('.shield-canvas-wrap')?.classList.contains('has-cli-open')).toBe(true);

    // ESP32-S3 DevKitC-1 -> wing-carrier board mounts cleanly with CLI
    mod.onProjectChange?.(makeDerived('esp32-s3-devkit'));
    expect(host.innerHTML).toContain('25.4 × 69.0 mm');
    expect(host.querySelector('[data-shield-cli-input]')).not.toBeNull();

    // TinyArcBuddy -> graceful unsupported card, zero CLI bar
    mod.onProjectChange?.(makeDerived('tinyarcbuddy'));
    expect(host.innerHTML).toContain('shield.unsupportedTitle');
    expect(host.querySelector('[data-shield-cli-input]')).toBeNull();

    mod.unmount();
  });

  it('keeps empty canvas free of empty-banner, moves Outline & Keep-Out checkboxes into Options Bar dropdown, uses intuitive layer names & prevents options-bar clipping', () => {
    const derived = makeDerived('kcomp-v2');
    const store = new ShieldSessionStore();
    store.hydrateForBoard(derived.board);
    const pro = getShieldSkillCapabilities('professional');

    // 1. No empty-state banner on the PCB canvas when zero parts are placed
    const hudHtml = renderCanvasHudHtml(store, tMock);
    expect(hudHtml).not.toContain('shield-empty-banner');
    expect(hudHtml).not.toContain('shield.emptyCanvasHint');

    // 2. Right Inspector is decluttered (no outline W/H, mode, or keep-out checkboxes)
    const inspHtml = renderShieldInspectorHtml(store, tMock, derived, pro);
    expect(inspHtml).not.toContain('data-outline-w');
    expect(inspHtml).not.toContain('data-outline-zone');
    expect(inspHtml).not.toContain('data-outline-inspector');

    // 3. Top Options Bar carries inline W/H + clickable Keep-Outs & Outline checkbox dropdown
    store.changePreset('full-cutout');
    const optClosed = renderShieldOptionsBarHtml(store, derived, pro, tMock);
    expect(optClosed).toContain('data-outline-w');
    expect(optClosed).toContain('data-outline-h');
    expect(optClosed).toContain('data-toggle-outline-menu');
    expect(optClosed).not.toContain('data-shield-outline-dropdown');

    store.togglePopover('outline');
    const optOpen = renderShieldOptionsBarHtml(store, derived, pro, tMock);
    expect(optOpen).toContain('data-shield-outline-dropdown');
    expect(optOpen).toContain('data-outline-auto-cutout');
    expect(optOpen).toContain('data-outline-zone=');

    // 4. Intuitive localized layer names (no raw F.SilkS / Edge.Cuts as primary option text)
    expect(formatShieldLayerName('F.SilkS', tMock)).toBe('shield.layerFSilk');
    expect(formatShieldLayerName('Edge.Cuts', tMock)).toBe('shield.layerEdge');
    store.openPopover = 'layers';
    const layerPopHtml = renderShieldLayerPopoverHtml(store, pro, tMock);
    expect(layerPopHtml).toContain('>shield.layerFSilk<');
    expect(layerPopHtml).not.toContain('<span class="shield-layer-id">F.SilkS</span>');

    store.setToolMode('text');
    const textOptHtml = renderShieldOptionsBarHtml(store, derived, pro, tMock);
    expect(textOptHtml).toContain('>shield.layerFSilk</option>');
    expect(textOptHtml).not.toContain('>F.SilkS</option>');

    // 5. CSS regression guard: .shield-header-bar stays non-shrinking & overflow:visible so options bar never clips
    //    (no other rule for either selector may set these properties, whatever partial or media block it sits in)
    const valuesOf = (selector: string, prop: string): string[] =>
      cascade().filter((r) => selectors(r).includes(selector) && prop in declarations(r)).map((r) => declarations(r)[prop]);
    expect(valuesOf('.shield-header-bar', 'flex')).toEqual(['0 0 auto']);
    expect(valuesOf('.shield-header-bar', 'overflow')).toEqual(['visible']);
    expect(valuesOf('body[data-workspace="shield"] .workspace-stage', 'align-items')).toEqual(['stretch']);
  });

  it('supports Eagle Auto-Type when CLI is open, toggles cleanly to single-key shortcuts, respects open modals & opens/focuses via Ctrl+K', () => {
    settingsStore.applyPreset('professional', false);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const mod = createShieldWorkspaceModule();
    mod.mount(host, {
      getDerived: () => makeDerived('kcomp-v2'),
      getActiveNodeId: () => 'main',
      switchWorkspace: async () => 'hardware',
      openHardwareCodeTab: () => {},
      setSection: () => {},
      t: tMock
    });

    const inp = host.querySelector<HTMLInputElement>('[data-shield-cli-input]')!;
    const autoBtn = host.querySelector<HTMLButtonElement>('[data-shield-cli-autotype]')!;
    expect(inp).not.toBeNull();
    expect(autoBtn.classList.contains('active')).toBe(true);
    expect(autoBtn.getAttribute('aria-pressed')).toBe('true');

    // 1. Typing directly on the board (without clicking input) goes straight into the CLI
    inp.blur();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', bubbles: true }));
    expect(document.activeElement).toBe(inp);
    expect(inp.value).toBe('g');
    expect(host.querySelector('[data-shield-grid-dialog]')).toBeNull();

    // 2. Escape clears text first, second Escape blurs input
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(inp.value).toBe('');
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.activeElement).not.toBe(inp);

    // 3. While a modal is open, Auto-Type must NOT hijack keystrokes
    const modal = document.createElement('div');
    modal.className = 'modal-backdrop open';
    document.body.appendChild(modal);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true }));
    expect(inp.value).toBe('');
    modal.remove();

    // 4. Turning Auto-Type OFF restores single-key tool shortcuts ('g' opens Grid popover)
    autoBtn.click();
    expect(autoBtn.classList.contains('active')).toBe(false);
    expect(autoBtn.getAttribute('aria-pressed')).toBe('false');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', bubbles: true }));
    expect(inp.value).toBe('');
    expect(host.querySelector('[data-shield-grid-dialog]')).not.toBeNull();

    // 5. Closing CLI & pressing Ctrl+K re-opens and focuses the CLI immediately
    host.querySelector<HTMLButtonElement>('[data-shield-cli-close]')?.click();
    expect(host.querySelector('[data-shield-cli-input]')).toBeNull();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
    const reopened = host.querySelector<HTMLInputElement>('[data-shield-cli-input]');
    expect(reopened).not.toBeNull();
    expect(document.activeElement).toBe(reopened);

    mod.unmount();
  });
});
