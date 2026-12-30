// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Phase v0.5.0-e Verification: Virtual DC Multimeter Solver, Single-Graph Auto-Schematic,
// ISO-18004 Vector Silkscreen QR, KiCad .kicad_pcb S-Expression Export & #cfg= 6 KB URL Guard
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { addDiscretePart, measureCircuit } from '../core/circuit';
import { encodeShareDocumentWithShieldGuard } from '../core/document';
import {
  ShieldCommandStack,
  buildQrSilkscreenRectsUm,
  cmdAddRoute,
  cmdUpsertCopperZone,
  cmdUpsertGraphic,
  createDefaultGndZone,
  createRuleVia,
  createShieldFromBoard,
  generateQrMatrix,
  generateShieldGerbers,
  generateShieldKicadPcb,
  renderAutoSchematicSvg
} from '../core/shield';
import { initI18n } from '../i18n';
import { projectStore, settingsStore } from '../store';
import { serializeProjectDocument } from '../store/project';
import { activateWorkspace, initWorkspaceShell, resetWorkspaceShell } from '../workspaces';
import { state, useBoard } from './helpers/project-state';
import { withModules } from './helpers/section-scenes';
import { buttonOn, circuitWith, dividerOn, ledOn, motorOn, shieldWith } from './helpers/shield-circuits';

function verifyBalancedSexp(sexp: string): void {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < sexp.length; i++) {
    const ch = sexp[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      expect(depth).toBeGreaterThanOrEqual(0);
    }
  }
  expect(inString).toBe(false);
  expect(depth).toBe(0);
}

describe('Virtual DC Multimeter Solver & Single-Graph Auto-Schematic (v0.5.0-e)', () => {
  it('solves a 12 V voltage divider on the ESP32-S3 accurately (2.45 V, 12-bit ADC ~3039)', () => {
    const board = BOARDS['esp32-s3-devkit'];
    const circuit = circuitWith(board, dividerOn('NET_GPIO4', 0, 0));
    const fed = addDiscretePart(circuit, 'dc-adapter', { params: { volts: 12 }, pinNets: { '+': 'NET_IN', '-': 'NET_GND' } }).doc;
    const gpio4 = measureCircuit(board, fed).nets.get('NET_GPIO4')!;
    // 12 V * 10k / (39k + 10k) = 2.449 V -> 12-bit ADC (4095 * 2.449 / 3.3) ≈ 3039
    expect(gpio4.voltageV).toBeCloseTo(2.449, 2);
    expect(gpio4.adcCount).toBeGreaterThanOrEqual(3033);
    expect(gpio4.adcCount).toBeLessThanOrEqual(3045);
  });

  it('simulates K-Comp V2 Status LED current, Debounced Button press/release & N-MOSFET switching', () => {
    const board = BOARDS['kcomp-v2'];
    const blocks = [ledOn('NET_D8', 25_400, 25_400), buttonOn('NET_D2', 45_720, 25_400), motorOn('NET_D10', 25_400, 40_640)];
    const circuit = circuitWith(board, ...blocks);
    const partOf = (refDes: string): string => circuit.parts.find((p) => p.refDes === refDes)!.id;
    const [ledId, buttonId, mosfetId] = ['D1', 'SW1', 'Q1'].map(partOf);

    // D8=HIGH, D10=HIGH, Button released (pull-up -> ~5.0V)
    const high = measureCircuit(board, circuit, { pinStates: { D8: 'HIGH', D10: 'HIGH' } });
    expect(high.parts.get(ledId)?.active).toBe(true);
    expect(high.parts.get(ledId)!.currentMa).toBeGreaterThan(5);
    expect(high.nets.get('NET_D2')!.voltageV).toBeGreaterThan(4.8);
    expect(high.parts.get(mosfetId)?.active).toBe(true);

    // D8=LOW, D10=LOW, Button pressed (active-low -> ~0.0V)
    const low = measureCircuit(board, circuit, { pinStates: { D8: 'LOW', D10: 'LOW' }, pressedSwitches: new Set([buttonId]) });
    expect(low.parts.get(ledId)?.active).toBe(false);
    expect(low.nets.get('NET_D2')!.voltageV).toBeLessThan(0.2);
    expect(low.parts.get(mosfetId)?.active).toBe(false);

    // Single-Graph Auto-Schematic renders Inkscape-safe SVG with live DC callouts & zero <filter>
    const doc = withModules(board, createShieldFromBoard(board), [], circuit);
    const svg = String(renderAutoSchematicSvg(doc, board, { meter: high, lightTheme: false }));
    expect(svg).toContain('<svg ');
    for (const id of [ledId, buttonId, mosfetId]) expect(svg).toContain(`data-schem-part="${id}"`);
    expect(svg).toContain('LIT');
    expect(svg).not.toMatch(/<filter\b/i);
    expect(svg).not.toMatch(/\bArduino\b/i);
  });
});

describe('ISO-18004 Vector Silkscreen QR, KiCad .kicad_pcb Export & #cfg= 6 KB URL Guard (v0.5.0-e)', () => {
  it('generates valid QR matrices with finder patterns and embeds them cleanly in Gerber F.SilkS & KiCad .kicad_pcb', () => {
    const qr = generateQrMatrix('https://andkuc.github.io/k-comp-configurator/#shield=test');
    expect(qr.version).toBeGreaterThanOrEqual(3);
    expect(qr.size).toBe(17 + qr.version * 4);
    // Top-left 7x7 finder outer border + 3x3 center dot must be dark
    expect(qr.modules[0][0]).toBe(true);
    expect(qr.modules[3][3]).toBe(true);
    expect(qr.modules[1][1]).toBe(false);

    const rects = buildQrSilkscreenRectsUm('KCOMP-V2-SHIELD', 50000, 12000, 9000);
    expect(rects.rects.length).toBeGreaterThan(40);

    const board = BOARDS['kcomp-v2'];
    let doc = shieldWith(board, ledOn('NET_D8', 25_400, 25_400));
    const stack = new ShieldCommandStack();
    doc = stack.execute(
      { doc },
      cmdAddRoute(
        [{ id: 't1', netId: 'NET_D8', layer: 'F.Cu', x1Um: 25400, y1Um: 25400, x2Um: 35000, y2Um: 25400, widthUm: 300 }],
        [createRuleVia(doc, 'NET_D8', 35000, 25400)]
      )
    ).doc;
    doc = stack.execute({ doc }, cmdUpsertCopperZone(null, createDefaultGndZone(doc, 'B.Cu'))).doc;
    doc = stack.execute(
      { doc },
      cmdUpsertGraphic(null, {
        id: 'qr_1',
        layer: 'F.SilkS',
        kind: 'qr-project',
        xUm: 54000,
        yUm: 12000,
        sizeUm: 9000,
        text: 'KCOMP-V2-SHIELD'
      })
    ).doc;

    // Gerber F.SilkS contains G36/G37 vector QR regions
    const gerbers = generateShieldGerbers(doc, board);
    expect(gerbers.fSilkS).toContain('G36*');
    expect(gerbers.fSilkS).toContain('G37*');

    // KiCad .kicad_pcb has strictly balanced S-Expressions, footprints, segments, vias, zones & QR gr_rect
    const kicad = generateShieldKicadPcb(doc, board);
    verifyBalancedSexp(kicad);
    expect(kicad).toContain('(kicad_pcb');
    expect(kicad).toContain('(version 20240108)');
    expect(kicad).toContain('(footprint "KComp:LED_D5mm"');
    expect(kicad).toContain('(segment ');
    expect(kicad).toContain('(via ');
    expect(kicad).toContain('(zone');
    expect(kicad).toContain('(filled_polygon');
    expect(kicad).toContain('(gr_rect ');
    expect(kicad).not.toMatch(/\bArduino\b/i);
  });

  it('enforces Decision 4A #cfg= 6 KB URL guard by keeping small shields intact and stripping dense routing when over limit', async () => {
    initI18n();
    projectStore.reset();
    const board = useBoard('kcomp-v2');
    state.active = [];
    state.codeBlocks = [];

    const smallDoc = createShieldFromBoard(board);
    state.shield = smallDoc;
    const smallRes = await encodeShareDocumentWithShieldGuard(serializeProjectDocument(), 6144);
    expect(smallRes.strippedShieldRouting).toBe(false);

    // Build a dense routed shield exceeding a tight budget (e.g. 900 chars) -> strips traces/vias/zones cleanly
    const manyTraces = Array.from({ length: 120 }, (_, i) => ({
      id: `tr_dense_${i}`,
      netId: 'NET_D5',
      layer: (i % 2 === 0 ? 'F.Cu' : 'B.Cu') as 'F.Cu' | 'B.Cu',
      x1Um: 20000 + i * 250,
      y1Um: 20000 + (i % 15) * 800,
      x2Um: 25000 + i * 250,
      y2Um: 24000 + (i % 15) * 800,
      widthUm: 300
    }));
    state.shield = { ...smallDoc, traces: manyTraces };
    const denseRes = await encodeShareDocumentWithShieldGuard(serializeProjectDocument(), 900);
    expect(denseRes.strippedShieldRouting).toBe(true);
    expect(denseRes.encoded.length).toBeLessThan(denseRes.fullLength);
  });
});

describe('Lazy Shield Workspace v0.5.0-e UI (Auto-Schematic, Multimeter, Silkscreen QR & KiCad Export)', () => {
  beforeEach(() => {
    initI18n();
    projectStore.reset();
    resetWorkspaceShell();
    settingsStore.applyPreset('professional', false);
    useBoard('kcomp-v2');
    state.active = [];
    state.circuit = null;
    state.shield = null;
    document.body.innerHTML = `
      <div id="workspaceSwitchSlot"></div>
      <main id="workspace"></main>
      <section id="workspaceStage" class="hidden"></section>
    `;
  });

  it('switches Board Preview, Silkscreen QR, Package THT->SMD & KiCad controls in the 4-phase Shield UI', async () => {
    const { addDiscretePart, assignPartPinNet, connectPartPins, createEmptyCircuit } = await import('../core/circuit');
    const board = useBoard('kcomp-v2');
    const r = addDiscretePart(createEmptyCircuit('kcomp-v2'), 'resistor', { params: { resistanceOhm: 330 } });
    const led = addDiscretePart(r.doc, 'led', { params: { color: 'green' } });
    let cDoc = assignPartPinNet(led.doc, board, r.part.id, '1', { kind: 'board-pin', boardPinId: 'D8' });
    cDoc = assignPartPinNet(cDoc, board, led.part.id, 'K', { kind: 'board-pin', boardPinId: 'GND' });
    state.circuit = connectPartPins(cDoc, r.part.id, '2', led.part.id, 'A').doc;
    projectStore.recompute();
    initWorkspaceShell();
    await activateWorkspace('shield');

    const stage = document.getElementById('workspaceStage')!;
    // 1-click Board Preview mode toggle in floating Canvas HUD
    stage.querySelector<HTMLButtonElement>('[data-canvas-style="preview"]')?.click();
    expect(stage.querySelector('[data-canvas-style="preview"]')?.classList.contains('active')).toBe(true);

    // Select synced resistor in left BOM & switch physical package THT -> SMD 0805
    const resPart = state.shield!.parts.find((p) => p.partDefId === 'resistor')!;
    stage.querySelector<HTMLButtonElement>(`[data-select-shield-part="${resPart.id}"]`)?.click();
    const pkgSel = stage.querySelector<HTMLSelectElement>(`[data-change-pkg="${resPart.id}"]`)!;
    expect(pkgSel).not.toBeNull();
    pkgSel.value = 'R_SMD_0805';
    pkgSel.dispatchEvent(new Event('change'));
    expect(state.shield?.parts.find((p) => p.id === resPart.id)?.footprintId).toBe('R_SMD_0805');

    // Toggle Silkscreen QR graphic & verify KiCad export in Phase 4 (Fabricate)
    stage.querySelector<HTMLButtonElement>('[data-shield-phase="fabricate"]')?.click();
    stage.querySelector<HTMLButtonElement>('.shield-inspector [data-shield-export="qr"]')?.click();
    expect(state.shield?.graphics.some((g) => g.kind === 'qr-project')).toBe(true);
    expect(stage.querySelector('[data-shield-export="kicad"]')).not.toBeNull();
  });
});
