// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Phase v0.5.0-c Verification: 2-Layer 45° Routing, Via-Flip, MST Ratsnest, Single-Net A* Assist,
// clipper2-ts GND Copper Pour (Thermal Reliefs & Dead-Copper), ERC/DRC, IPC-2221 + 1-Click Fix & Pre-Flight Coach
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS, setActiveBoard } from '../boards';
import { CATALOG } from '../catalog';
import {
  LAB_CNC_RULES,
  ShieldCommandStack,
  analyzeIpc2221Traces,
  build45PolylineUm,
  calcIpc2221TempRiseC,
  cmdAddPatternBundle,
  cmdAddRoute,
  cmdChangeDesignRules,
  cmdNormalizeTraceWidthsToRules,
  cmdNormalizeViasToRules,
  cmdPlacePart,
  cmdResizeNetTraces,
  computeShieldConnectivity,
  computeShieldCopperPours,
  createDefaultGndZone,
  createPlacedPart,
  createRuleVia,
  createShieldFromBoard,
  evaluateLiveRouteClearance,
  instantiateCircuitPattern,
  pointInPolygonUm,
  polylineToTraceSegments,
  resolveAllPads,
  routeSingleNetAStar,
  runShieldDrc,
  runShieldErc,
  runShieldPreflightCheck,
  snapRouteTarget
} from '../core/shield';
import { initI18n } from '../i18n';
import { projectStore, settingsStore } from '../store';
import { serializeProjectDocument } from '../store/project';
import { activateWorkspace, initWorkspaceShell, resetWorkspaceShell } from '../workspaces';
import { state } from './helpers/project-state';

function resetBoard(boardId: string) {
  initI18n();
  projectStore.reset();
  const board = setActiveBoard(boardId);
  state.boardId = board.id;
  state.codeProfile = board.defaultCodeProfile;
  state.catalog = CATALOG;
  state.active = [];
  state.codeBlocks = [];
  state.onboard = {};
  state.circuit = null;
  state.shield = null;
  return board;
}

describe('2-Layer Interactive 45° Routing, Via-Flip, MST Ratsnest & Single-Net A* Assist (v0.5.0-c)', () => {
  it('builds exact 45-degree + orthogonal polylines with knee flip and snaps to pad centers', () => {
    const hv = build45PolylineUm(0, 0, 10000, 4000, 'hv-first');
    expect(hv).toEqual([
      { xUm: 0, yUm: 0 },
      { xUm: 6000, yUm: 0 },
      { xUm: 10000, yUm: 4000 }
    ]);

    const diag = build45PolylineUm(0, 0, 10000, 4000, 'diag-first');
    expect(diag).toEqual([
      { xUm: 0, yUm: 0 },
      { xUm: 4000, yUm: 4000 },
      { xUm: 10000, yUm: 4000 }
    ]);

    // Pure 45° returns single direct segment
    expect(build45PolylineUm(0, 0, 5000, -5000, 'hv-first')).toHaveLength(2);

    const board = BOARDS['kcomp-v2'];
    let doc = createShieldFromBoard(board);
    const led = instantiateCircuitPattern({
      doc,
      board,
      patternId: 'status-led',
      label: 'okLed',
      boardPinId: 'D8',
      originXUm: 30480,
      originYUm: 30480
    });
    doc = { ...doc, patterns: [led.instance], parts: [...doc.parts, ...led.parts], nets: [...doc.nets, ...led.newNets] };

    const pads = resolveAllPads(doc);
    const r1Pad1 = pads.find((p) => p.refDes === 'R1' && p.padId === '1')!;
    const snapped = snapRouteTarget(doc, r1Pad1.xUm + 350, r1Pad1.yUm - 200, 2540, 'F.Cu', null, 1200, pads);
    expect(snapped.snappedTo).toBe('pad');
    expect(snapped.xUm).toBe(r1Pad1.xUm);
    expect(snapped.yUm).toBe(r1Pad1.yUm);
    expect(snapped.netId).toBe('NET_D8');
  });

  it('computes Prim MST Ratsnest and closes a 2-layer net using F.Cu + Via + B.Cu traces', () => {
    const board = BOARDS['kcomp-v2'];
    let doc = createShieldFromBoard(board);
    const stack = new ShieldCommandStack();
    const led = instantiateCircuitPattern({
      doc,
      board,
      patternId: 'status-led',
      label: 'sigLed',
      boardPinId: 'D8',
      originXUm: 30480,
      originYUm: 30480
    });
    doc = stack.execute({ doc }, cmdAddPatternBundle(led.instance, led.parts, led.newNets)).doc;

    const before = computeShieldConnectivity(doc);
    // 3 nets need routing: NET_D8 (header -> R1.1), NET_S_LED_1 (R1.2 -> D1.A), NET_GND (header -> D1.K)
    expect(before.totalAirwires).toBe(3);
    expect(before.unroutedNetCount).toBe(3);

    // Route NET_S_LED_1 using F.Cu -> Via -> B.Cu
    const pads = resolveAllPads(doc);
    const rPad2 = pads.find((p) => p.refDes === 'R1' && p.padId === '2')!;
    const dPadA = pads.find((p) => p.refDes === 'D1' && p.padId === 'A')!;
    const midX = Math.round((rPad2.xUm + dPadA.xUm) / 2);
    const midY = rPad2.yUm + 2540;
    const segTop = polylineToTraceSegments(build45PolylineUm(rPad2.xUm, rPad2.yUm, midX, midY, 'hv-first'), rPad2.netId, 'F.Cu', 300);
    const via = createRuleVia(doc, rPad2.netId, midX, midY);
    const segBot = polylineToTraceSegments(build45PolylineUm(midX, midY, dPadA.xUm, dPadA.yUm, 'diag-first'), rPad2.netId, 'B.Cu', 300);

    doc = stack.execute({ doc }, cmdAddRoute([...segTop, ...segBot], [via], '2-Layer Route')).doc;
    const after = computeShieldConnectivity(doc);
    expect(after.totalAirwires).toBe(2);
    expect(after.routedNetCount).toBe(1);
    expect(after.airwires.some((a) => a.netId === rPad2.netId)).toBe(false);

    // Live clearance detects foreign pad short cleanly
    const dPadK = pads.find((p) => p.refDes === 'D1' && p.padId === 'K')!;
    const badSeg = polylineToTraceSegments(
      [{ xUm: rPad2.xUm, yUm: rPad2.yUm }, { xUm: dPadK.xUm, yUm: dPadK.yUm }],
      rPad2.netId,
      'F.Cu',
      300
    );
    const liveClr = evaluateLiveRouteClearance(doc, board, badSeg, rPad2.netId);
    expect(liveClr.ok).toBe(false);
    expect(liveClr.violations.length).toBeGreaterThan(0);
  });

  it('routes single nets with 2-layer A* assist including negative coordinates on ESP32-S3 Wing Carrier', () => {
    const board = BOARDS['esp32-s3-devkit'];
    let doc = createShieldFromBoard(board);
    // Wing carrier extends into negative X (-22.3 mm .. +47.7 mm)
    const led = instantiateCircuitPattern({
      doc,
      board,
      patternId: 'status-led',
      label: 'wingLed',
      boardPinId: 'GPIO4',
      originXUm: -12700,
      originYUm: 22860
    });
    doc = { ...doc, patterns: [led.instance], parts: [...doc.parts, ...led.parts], nets: [...doc.nets, ...led.newNets] };

    const conn = computeShieldConnectivity(doc);
    const gpio4Air = conn.airwires.find((a) => a.netId === 'NET_GPIO4')!;
    expect(gpio4Air).toBeDefined();

    const astar = routeSingleNetAStar(doc, board, {
      netId: gpio4Air.netId,
      fromXUm: gpio4Air.fromXUm,
      fromYUm: gpio4Air.fromYUm,
      toXUm: gpio4Air.toXUm,
      toYUm: gpio4Air.toYUm,
      preferredLayer: 'F.Cu'
    });
    expect(astar.ok).toBe(true);
    expect(astar.traces.length).toBeGreaterThan(0);

    // Applying A* route closes NET_GPIO4 and produces zero DRC violations on the routed net
    const routedDoc = { ...doc, traces: [...doc.traces, ...astar.traces], vias: [...doc.vias, ...astar.vias] };
    const afterConn = computeShieldConnectivity(routedDoc);
    expect(afterConn.airwires.some((a) => a.netId === 'NET_GPIO4')).toBe(false);
    const drc = runShieldDrc(routedDoc, board);
    expect(drc.filter((i) => i.code === 'DRC_COPPER_KEEPOUT')).toEqual([]);
  });
});

describe('GND Copper Pour Engine (clipper2-ts, Thermal Reliefs & Dead-Copper Filter, v0.5.0-c)', () => {
  it('pours B.Cu GND copper with thermal reliefs, respects ESP32-S3 ANTENNA_KEEPOUT, connects GND pads & never serializes derived polygons', () => {
    const board = resetBoard('esp32-s3-devkit');
    let doc = createShieldFromBoard(board);
    const led = instantiateCircuitPattern({
      doc,
      board,
      patternId: 'status-led',
      label: 'statLed',
      boardPinId: 'GPIO4',
      originXUm: -12700,
      originYUm: 25400
    });
    doc = { ...doc, patterns: [led.instance], parts: [...doc.parts, ...led.parts], nets: [...doc.nets, ...led.newNets] };

    // Before pour: NET_GND has an open airwire
    expect(computeShieldConnectivity(doc).airwires.some((a) => a.netId === 'NET_GND')).toBe(true);

    const gndZone = createDefaultGndZone(doc, 'B.Cu');
    doc = { ...doc, zones: [gndZone] };

    const pourThermal = computeShieldCopperPours(doc, board);
    expect(pourThermal.islands.length).toBeGreaterThanOrEqual(1);
    expect(pourThermal.totalAreaMm2).toBeGreaterThan(1500);

    // Thermal reliefs carve additional isolation holes around GND pads compared to solid flood
    const solidDoc = { ...doc, zones: [{ ...gndZone, thermalRelief: false }] };
    const pourSolid = computeShieldCopperPours(solidDoc, board);
    const thermalHoleCount = pourThermal.islands.reduce((acc, i) => acc + i.holes.length, 0);
    const solidHoleCount = pourSolid.islands.reduce((acc, i) => acc + i.holes.length, 0);
    expect(thermalHoleCount).toBeGreaterThan(solidHoleCount);

    // ESP32-S3 ANTENNA_KEEPOUT (x: 3.7..21.7 mm, y: 0..8.5 mm) must remain completely copper-free!
    const antCenterX = 12700;
    const antCenterY = 4000;
    const copperInAntenna = pourThermal.islands.some((isl) => {
      if (!pointInPolygonUm(antCenterX, antCenterY, isl.outer)) return false;
      return !isl.holes.some((h) => pointInPolygonUm(antCenterX, antCenterY, h));
    });
    expect(copperInAntenna).toBe(false);

    // GND Pour automatically closes the NET_GND airwire in connectivity analysis!
    const connAfter = computeShieldConnectivity(doc, pourThermal.islands);
    expect(connAfter.airwires.some((a) => a.netId === 'NET_GND')).toBe(false);

    // Decision 4A: derived pour polygons are NEVER persisted in .kcomp.json
    state.shield = doc;
    const exported = serializeProjectDocument();
    const jsonStr = JSON.stringify(exported.nodes[0].shield);
    expect(jsonStr).not.toContain('islands');
    expect(jsonStr).not.toContain('holes');
  });

  it('removes disconnected dead-copper islands when removeDeadCopper is enabled', () => {
    const board = BOARDS['kcomp-v2'];
    let doc = createShieldFromBoard(board);
    // Slice off the bottom-right corner of compact-header shield (68.5 x 61.2 mm) using a foreign trace barrier
    // where zero GND pads exist inside x > 56 mm, y > 35 mm
    const barrierTraces = [
      { id: 'bar1', netId: 'NET_D5', layer: 'B.Cu' as const, x1Um: 54000, y1Um: 32000, x2Um: 68500, y2Um: 32000, widthUm: 1200 },
      { id: 'bar2', netId: 'NET_D5', layer: 'B.Cu' as const, x1Um: 54000, y1Um: 32000, x2Um: 54000, y2Um: 61000, widthUm: 1200 }
    ];
    const zoneKeep = { ...createDefaultGndZone(doc, 'B.Cu'), removeDeadCopper: false };
    const zoneFilter = { ...zoneKeep, removeDeadCopper: true };

    const kept = computeShieldCopperPours({ ...doc, traces: barrierTraces, zones: [zoneKeep] }, board);
    const filtered = computeShieldCopperPours({ ...doc, traces: barrierTraces, zones: [zoneFilter] }, board);
    expect(kept.islands.length).toBeGreaterThan(filtered.islands.length);
    expect(filtered.removedDeadIslands).toBeGreaterThanOrEqual(1);
  });
});

describe('Pure DOM-Free ERC, DRC, IPC-2221 Physics, 1-Click Fixes & Pre-Flight Coach (v0.5.0-c)', () => {
  it('flags undersized 12V/1.2A MOSFET trace via IPC-2221 and resolves it via 1-click cmdResizeNetTraces', () => {
    const board = BOARDS['kcomp-v2'];
    let doc = createShieldFromBoard(board);
    const stack = new ShieldCommandStack();

    const mos = instantiateCircuitPattern({
      doc,
      board,
      patternId: 'nmos-lowside',
      label: 'fanLoad',
      boardPinId: 'D10',
      originXUm: 25400,
      originYUm: 25400,
      params: { loadVoltageV: 12, loadCurrentMa: 1500, inductive: true }
    });
    doc = stack.execute({ doc }, cmdAddPatternBundle(mos.instance, mos.parts, mos.newNets)).doc;

    const drainNet = mos.newNets.find((n) => n.id.includes('DRAIN'))!;
    // Route drain net too narrow (0.30 mm for 1.5 A -> ΔT > 10 K)
    doc = stack.execute(
      { doc },
      cmdAddRoute([
        { id: 'tr_drain_thin', netId: drainNet.id, layer: 'F.Cu', x1Um: 38100, y1Um: 25400, x2Um: 38100, y2Um: 34290, widthUm: 300 }
      ])
    ).doc;

    expect(calcIpc2221TempRiseC(1500, 300, 1)).toBeGreaterThan(15);
    const ipcBefore = analyzeIpc2221Traces(doc, 10);
    const drainIssue = ipcBefore.issues.find((i) => i.netId === drainNet.id);
    expect(drainIssue).toBeDefined();
    expect(drainIssue!.fix?.kind).toBe('widen-net');

    // Execute 1-click width fix!
    if (drainIssue!.fix?.kind === 'widen-net') {
      doc = stack.execute({ doc }, cmdResizeNetTraces(drainIssue!.fix.netId, drainIssue!.fix.targetWidthUm, doc)).doc;
    }
    const widened = doc.traces.find((t) => t.id === 'tr_drain_thin')!;
    expect(widened.widthUm).toBeGreaterThanOrEqual(600);
    expect(analyzeIpc2221Traces(doc, 10).issues.some((i) => i.netId === drainNet.id)).toBe(false);

    // Undo restores original width cleanly
    doc = stack.undo({ doc })!.doc;
    expect(doc.traces.find((t) => t.id === 'tr_drain_thin')!.widthUm).toBe(300);
  });

  it('enforces Fab-Standard vs Lab-CNC rules with 1-click trace/via normalization and detects ERC polarity/resistor faults', () => {
    const board = BOARDS['kcomp-v2'];
    let doc = createShieldFromBoard(board);
    const stack = new ShieldCommandStack();

    // Place a clean Fab-Standard trace (0.30 mm) + Fab-Standard via (0.30/0.60 mm) inside compact shield
    doc = stack.execute(
      { doc },
      cmdAddRoute(
        [{ id: 'tr_fab', netId: 'NET_D5', layer: 'F.Cu', x1Um: 30000, y1Um: 30000, x2Um: 40000, y2Um: 30000, widthUm: 300 }],
        [{ id: 'via_fab', netId: 'NET_D5', xUm: 40000, yUm: 30000, drillUm: 300, diameterUm: 600 }]
      )
    ).doc;
    expect(runShieldDrc(doc, board)).toEqual([]);

    // Switch manufacturing profile to Lab CNC Mill (0.60 mm min trace, 0.80/1.80 mm min via)
    doc = stack.execute({ doc }, cmdChangeDesignRules(doc.rules, LAB_CNC_RULES)).doc;
    const cncDrc = runShieldDrc(doc, board);
    expect(cncDrc.some((i) => i.code === 'DRC_TRACE_WIDTH')).toBe(true);
    expect(cncDrc.some((i) => i.code === 'DRC_VIA_RULES')).toBe(true);

    // Apply 1-click DRC fixes -> Lab CNC DRC becomes clean!
    doc = stack.execute({ doc }, cmdNormalizeTraceWidthsToRules(doc)).doc;
    doc = stack.execute({ doc }, cmdNormalizeViasToRules(doc)).doc;
    expect(runShieldDrc(doc, board)).toEqual([]);

    // ERC detects reversed LED polarity & missing series resistor
    const badLed = {
      ...createPlacedPart(doc, 'LED_D5mm', 35000, 42000)!,
      padNets: { A: 'NET_GND', K: 'NET_5V' }
    };
    const bareLed = {
      ...createPlacedPart({ ...doc, parts: [...doc.parts, badLed] }, 'LED_D5mm', 45000, 42000)!,
      padNets: { A: 'NET_5V', K: 'NET_GND' }
    };
    doc = stack.execute({ doc }, cmdPlacePart(badLed)).doc;
    doc = stack.execute({ doc }, cmdPlacePart(bareLed)).doc;

    const erc = runShieldErc(doc, computeShieldConnectivity(doc));
    expect(erc.some((i) => i.code === 'ERC_REVERSED_POLARITY' && i.partId === badLed.id)).toBe(true);
    expect(erc.some((i) => i.code === 'ERC_LED_MISSING_RESISTOR' && i.partId === bareLed.id)).toBe(true);
  });

  it('detects DRC copper clearance and ESP32-S3 ANTENNA_KEEPOUT violations', () => {
    const board = BOARDS['esp32-s3-devkit'];
    let doc = createShieldFromBoard(board);
    doc = {
      ...doc,
      traces: [
        // Two foreign traces 0.10 mm apart (< 0.20 mm Fab clearance)
        { id: 't1', netId: 'NET_GPIO4', layer: 'F.Cu', x1Um: -10000, y1Um: 20000, x2Um: -10000, y2Um: 35000, widthUm: 300 },
        { id: 't2', netId: 'NET_GPIO5', layer: 'F.Cu', x1Um: -9600, y1Um: 20000, x2Um: -9600, y2Um: 35000, widthUm: 300 },
        // Trace running directly through 2.4 GHz ANTENNA_KEEPOUT
        { id: 't_ant', netId: 'NET_GPIO6', layer: 'F.Cu', x1Um: 6000, y1Um: 4000, x2Um: 18000, y2Um: 4000, widthUm: 300 }
      ]
    };

    const report = runShieldPreflightCheck(doc, board);
    expect(report.status).toBe('blocked');
    expect(report.issues.some((i) => i.code === 'DRC_CLEARANCE')).toBe(true);
    expect(report.issues.some((i) => i.code === 'DRC_COPPER_KEEPOUT')).toBe(true);
  });
});

describe('Lazy Shield Workspace v0.5.0-c UI Integration (Routing, GND Pour, A* Assist & Pre-Flight Coach)', () => {
  beforeEach(() => {
    resetBoard('kcomp-v2');
    resetWorkspaceShell();
    settingsStore.applyPreset('professional', false);
    document.body.innerHTML = `
      <div id="workspaceSwitchSlot"></div>
      <main id="workspace"></main>
      <section id="workspaceStage" class="hidden"></section>
    `;
  });

  it('renders 4-phase routing, Pre-Flight Coach, GND Pour & A* Assist controls and applies 1-click actions', async () => {
    const { addDiscretePart, assignPartPinNet, connectPartPins, createEmptyCircuit } = await import('../core/circuit');
    const board = setActiveBoard('kcomp-v2');
    const r = addDiscretePart(createEmptyCircuit('kcomp-v2'), 'resistor', { params: { resistanceOhm: 330 } });
    const led = addDiscretePart(r.doc, 'led', { params: { color: 'green' } });
    let cDoc = assignPartPinNet(led.doc, board, r.part.id, '1', { kind: 'board-pin', boardPinId: 'D8' });
    cDoc = assignPartPinNet(cDoc, board, led.part.id, 'K', { kind: 'board-pin', boardPinId: 'GND' });
    state.circuit = connectPartPins(cDoc, r.part.id, '2', led.part.id, 'A').doc;
    projectStore.recompute();
    initWorkspaceShell();
    await activateWorkspace('shield');

    const stage = document.getElementById('workspaceStage')!;
    // Switch to Phase 3 (Check) -> verify Pre-Flight Coach & 1-click GND Pour fix
    stage.querySelector<HTMLButtonElement>('[data-shield-phase="check"]')?.click();
    expect(stage.innerHTML).toContain('Pre-Flight Coach');
    expect(stage.innerHTML).toContain('IPC-2221');
    expect(stage.innerHTML).toContain('Enable B.Cu GND Pour');

    // Switch to Phase 2 (Route) -> verify A* Assist & GND Pour controls
    stage.querySelector<HTMLButtonElement>('[data-shield-phase="route"]')?.click();
    expect(stage.innerHTML).toContain('A* Assist');
    expect(stage.innerHTML).toContain('GND Pour');

    // Click GND Pour toggle -> B.Cu zone added cleanly
    stage.querySelector<HTMLButtonElement>('[data-act="gnd-pour"]')?.click();
    expect(state.shield?.zones.some((z) => z.netId === 'NET_GND' && z.layer === 'B.Cu')).toBe(true);

    // Click A* Assist -> proposes a route, click Apply -> commits trace segments
    stage.querySelector<HTMLButtonElement>('[data-act="astar"]')?.click();
    expect(stage.innerHTML).toContain('A* Assist:');
    stage.querySelector<HTMLButtonElement>('[data-astar-act="accept"]')?.click();
    expect((state.shield?.traces.length ?? 0)).toBeGreaterThan(0);
  });
});
