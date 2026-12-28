// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Headless Shield PCB Engine, Command Stack, 3D Assembly IR, Persistence & Lazy UI Suite (v0.5.0-a)
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS, setActiveBoard } from '../boards';
import { CATALOG } from '../catalog';
import { validateProjectDocument } from '../core/document';
import { summarizeShieldDocument } from '../core/shield-summary';
import {
  LAB_CNC_RULES,
  ShieldCommandStack,
  UniformSpatialGrid,
  boardSupportsShield,
  buildMechanicalAssemblyIR,
  cmdChangeDesignRules,
  cmdChangePreset,
  cmdDeletePart,
  cmdFlipPartSide,
  cmdMovePart,
  cmdPlacePart,
  cmdRotatePart,
  createPlacedPart,
  createShieldFromBoard,
  generateShieldKicadPcb,
  getFootprintDef,
  getOutlineBoundsUm,
  getPartCourtyardBoundsUm,
  listPlaceableFootprints,
  resolveAllPads,
  syncBoardBaseHeaders
} from '../core/shield';
import { initI18n } from '../i18n';
import { projectStore, settingsStore } from '../store';
import { openProject, serializeProjectDocument } from '../store/project';
import { activateWorkspace, initWorkspaceShell, resetWorkspaceShell } from '../workspaces';
import { state } from './helpers/project-state';

describe('Shield PCB Headless Core (v0.5.0-a)', () => {
  it('hydrates locked base-board headers & presets on K-Comp V2 and ESP32-S3, and rejects TinyArcBuddy', () => {
    expect(boardSupportsShield(BOARDS['kcomp-v2'])).toBe(true);
    expect(boardSupportsShield(BOARDS['esp32-s3-devkit'])).toBe(true);
    expect(boardSupportsShield(BOARDS['tinyarcbuddy'])).toBe(false);

    const kDoc = createShieldFromBoard(BOARDS['kcomp-v2']);
    expect(kDoc.outline.presetId).toBe('compact-header');
    expect(kDoc.outline.topology).toBe('top-shield');
    const kHeaders = kDoc.parts.filter((p) => p.role === 'base-header');
    expect(kHeaders).toHaveLength(4);
    expect(kHeaders.every((h) => h.locked === true)).toBe(true);
    expect(kDoc.nets.some((n) => n.id === 'NET_GND')).toBe(true);
    expect(kDoc.nets.some((n) => n.id === 'NET_5V')).toBe(true);
    expect(kDoc.nets.some((n) => n.id === 'NET_D5')).toBe(true);

    const eDoc = createShieldFromBoard(BOARDS['esp32-s3-devkit']);
    expect(eDoc.outline.presetId).toBe('wing-carrier-70x76');
    expect(eDoc.outline.topology).toBe('wing-carrier');
    expect(eDoc.parts.filter((p) => p.role === 'base-header')).toHaveLength(2);
    expect(eDoc.parts.filter((p) => p.role === 'mounting-hole')).toHaveLength(4);
  });

  it('aligns all K-Comp V2 bottom-mounted and ESP32-S3 top-mounted header pins to exact CAD world coordinates without mirroring', () => {
    const kBoard = BOARDS['kcomp-v2'];
    const kDoc = createShieldFromBoard(kBoard);
    const kBounds = getOutlineBoundsUm(kDoc.outline.polygon);
    const kPads = resolveAllPads(kDoc).filter((p) => p.partRole === 'base-header');
    expect(kPads).toHaveLength(10 + 8 + 8 + 6);

    const padAt = (refDes: string, padId: string) =>
      kPads.find((p) => p.refDes === refDes && p.padId === padId)!;

    // HDR_IO_H: TOP_SCL (17.78, 9.91) -> D8 (40.64, 9.91)
    expect(padAt('HDR_IO_H', '1')).toMatchObject({ xUm: 17780, yUm: 9910, netId: 'NET_I2C_SCL' });
    expect(padAt('HDR_IO_H', '10')).toMatchObject({ xUm: 40640, yUm: 9910, netId: 'NET_D8' });

    // HDR_IO_L: D7 (45.72, 9.91) -> D0 (63.50, 9.91), exact 5.08 mm gap from D8
    expect(padAt('HDR_IO_L', '1')).toMatchObject({ xUm: 45720, yUm: 9910, netId: 'NET_D7' });
    expect(padAt('HDR_IO_L', '8')).toMatchObject({ xUm: 63500, yUm: 9910, netId: 'NET_D0' });
    expect(padAt('HDR_IO_L', '1').xUm - padAt('HDR_IO_H', '10').xUm).toBe(5080);

    // HDR_POWER: PWR_NC (27.94, 58.17) -> PWR_VIN (45.72, 58.17)
    expect(padAt('HDR_POWER', '1')).toMatchObject({ xUm: 27940, yUm: 58170 });
    expect(padAt('HDR_POWER', '5')).toMatchObject({ xUm: 38100, yUm: 58170, netId: 'NET_5V' });
    expect(padAt('HDR_POWER', '8')).toMatchObject({ xUm: 45720, yUm: 58170 });

    // HDR_ANALOG: A0 (50.80, 58.17) -> A5 (63.50, 58.17), exact 5.08 mm gap from PWR_VIN
    expect(padAt('HDR_ANALOG', '1')).toMatchObject({ xUm: 50800, yUm: 58170, netId: 'NET_A0' });
    expect(padAt('HDR_ANALOG', '6')).toMatchObject({ xUm: 63500, yUm: 58170, netId: 'NET_I2C_SCL' });
    expect(padAt('HDR_ANALOG', '1').xUm - padAt('HDR_POWER', '8').xUm).toBe(5080);

    // Every header pad & courtyard sits strictly inside compact-header outline [14.5..68.5, 6.5..61.2] with zero duplicate coords
    const seenCoords = new Set<string>();
    for (const p of kPads) {
      expect(p.xUm).toBeGreaterThan(kBounds.minX);
      expect(p.xUm).toBeLessThan(kBounds.maxX);
      expect(p.yUm).toBeGreaterThan(kBounds.minY);
      expect(p.yUm).toBeLessThan(kBounds.maxY);
      const key = `${p.xUm}:${p.yUm}`;
      expect(seenCoords.has(key), `Duplicate header pad position ${key}`).toBe(false);
      seenCoords.add(key);
    }

    // Legacy stale ShieldDocument (bottom-side base-headers with rotationDeg: 0) heals automatically via syncBoardBaseHeaders
    const staleDoc = {
      ...kDoc,
      parts: kDoc.parts.map((p) => (p.role === 'base-header' ? { ...p, rotationDeg: 0 } : p))
    };
    const healed = syncBoardBaseHeaders(staleDoc, kBoard);
    expect(healed.parts.filter((p) => p.role === 'base-header').every((p) => p.rotationDeg === 180)).toBe(true);

    // KiCad .kicad_pcb export keeps bottom-side HDR_IO_H rotated 180° with mirrored silkscreen & pads
    const kicad = generateShieldKicadPcb(kDoc, kBoard);
    expect(kicad).toContain('(footprint "KComp:BaseHeader_kcomp-v2_HDR_IO_H_10p"');
    expect(kicad).toContain('(at 53.2800 53.4100 180)');
    expect(kicad).toContain('(fp_rect (start 1.2700 -1.2700) (end -24.1300 1.2700)');

    // ESP32-S3 DevKitC-1 vertical headers (top-mounted on wing-carrier, orientationDeg: 90)
    const eDoc = createShieldFromBoard(BOARDS['esp32-s3-devkit']);
    const ePads = resolveAllPads(eDoc).filter((p) => p.partRole === 'base-header');
    expect(ePads).toHaveLength(44);
    expect(ePads.find((p) => p.refDes === 'J1' && p.padId === '1')).toMatchObject({ xUm: 1270, yUm: 11430 });
    expect(ePads.find((p) => p.refDes === 'J1' && p.padId === '22')).toMatchObject({ xUm: 1270, yUm: 64770 });
    expect(ePads.find((p) => p.refDes === 'J3' && p.padId === '1')).toMatchObject({ xUm: 24130, yUm: 11430 });
    expect(ePads.find((p) => p.refDes === 'J3' && p.padId === '22')).toMatchObject({ xUm: 24130, yUm: 64770 });
  });

  it('filters SMD footprints by skill preset and executes transactional CommandStack undo/redo while protecting locked headers', () => {
    const beginnerFps = listPlaceableFootprints('beginner');
    const proFps = listPlaceableFootprints('professional');
    expect(beginnerFps.some((f) => f.mountType === 'smd')).toBe(false);
    expect(proFps.some((f) => f.mountType === 'smd')).toBe(true);

    const board = BOARDS['kcomp-v2'];
    let doc = createShieldFromBoard(board);
    const stack = new ShieldCommandStack();

    const led = createPlacedPart(doc, 'LED_D5mm', 30480, 30480)!;
    expect(led.refDes).toBe('D1');

    doc = stack.execute({ doc }, cmdPlacePart(led)).doc;
    expect(doc.parts.some((p) => p.id === led.id)).toBe(true);

    doc = stack.execute({ doc }, cmdMovePart(led.id, 30480, 30480, 35560, 33020)).doc;
    expect(doc.parts.find((p) => p.id === led.id)?.xUm).toBe(35560);

    doc = stack.execute({ doc }, cmdRotatePart(led.id, 0, 90)).doc;
    expect(doc.parts.find((p) => p.id === led.id)?.rotationDeg).toBe(90);

    doc = stack.execute({ doc }, cmdFlipPartSide(led.id, 'top', 'bottom')).doc;
    expect(doc.parts.find((p) => p.id === led.id)?.side).toBe('bottom');

    // Locked header cannot be moved or deleted
    const lockedHdr = doc.parts.find((p) => p.locked)!;
    const origX = lockedHdr.xUm;
    doc = stack.execute({ doc }, cmdMovePart(lockedHdr.id, origX, lockedHdr.yUm, origX + 5000, lockedHdr.yUm)).doc;
    expect(doc.parts.find((p) => p.id === lockedHdr.id)?.xUm).toBe(origX);
    doc = stack.execute({ doc }, cmdDeletePart(lockedHdr)).doc;
    expect(doc.parts.some((p) => p.id === lockedHdr.id)).toBe(true);

    // Preset change & rules change keep user part intact
    doc = stack.execute({ doc }, cmdChangePreset(board, doc, 'full-cutout')).doc;
    expect(doc.outline.presetId).toBe('full-cutout');
    expect(doc.parts.some((p) => p.id === led.id)).toBe(true);

    doc = stack.execute({ doc }, cmdChangeDesignRules(doc.rules, LAB_CNC_RULES)).doc;
    expect(doc.rules.profileId).toBe('lab-cnc-mill');
    expect(doc.rules.minTraceWidthUm).toBe(600);

    // Undo back to initial state
    while (stack.canUndo()) {
      doc = stack.undo({ doc })!.doc;
    }
    expect(doc.parts.some((p) => p.id === led.id)).toBe(false);
    expect(doc.rules.profileId).toBe('fab-standard-2layer');
    expect(stack.canRedo()).toBe(true);
  });

  it('indexes parts in UniformSpatialGrid for O(1) hit-testing', () => {
    const doc = createShieldFromBoard(BOARDS['kcomp-v2']);
    const r1 = createPlacedPart(doc, 'R_Axial_RM10.16', 40000, 35000)!;
    const grid = new UniformSpatialGrid<typeof r1>(2540);
    grid.insert({ id: r1.id, bounds: getPartCourtyardBoundsUm(r1, getFootprintDef(r1.footprintId)), item: r1 });

    expect(grid.queryPoint(40000, 35000).map((e) => e.id)).toEqual([r1.id]);
    expect(grid.queryPoint(90000, 90000)).toEqual([]);
  });

  it('emits MechanicalAssemblyIR (kcomp-assembly/1) and detects live 3D Z-collisions', () => {
    const board = BOARDS['kcomp-v2'];
    let doc = createShieldFromBoard(board);

    // Clean top-side part -> 0 collisions
    const ledTop = createPlacedPart(doc, 'LED_D5mm', 38100, 33020, { side: 'top' })!;
    doc = { ...doc, parts: [...doc.parts, ledTop] };
    const cleanAsm = buildMechanicalAssemblyIR(board, doc);
    expect(cleanAsm.schema).toBe('kcomp-assembly/1');
    expect(cleanAsm.stackHeightUm).toBe(11000);
    expect(cleanAsm.collisions).toEqual([]);
    expect(cleanAsm.enclosureFeatures.length).toBeGreaterThanOrEqual(10);

    // Place a second part overlapping LED1 in 3D space -> collision reported!
    const btnOverlap = createPlacedPart(doc, 'SW_Tactile_6x6mm', 38100, 33020, { side: 'top' })!;
    const hitDoc = { ...doc, parts: [...doc.parts, btnOverlap] };
    const hitAsm = buildMechanicalAssemblyIR(board, hitDoc);
    expect(hitAsm.collisions.length).toBeGreaterThanOrEqual(1);

    // Place a tall bottom-side MOSFET (19.5 mm) over K-Comp V2 OLED/Joystick region on full-cutout -> hits base body
    const capBottom = createPlacedPart(doc, 'C_Elec_D5_RM2.0', 25000, 75000, { side: 'bottom' })!;
    const baseHitAsm = buildMechanicalAssemblyIR(board, { ...doc, parts: [...doc.parts, capBottom] });
    expect(baseHitAsm.collisions.some((c) => c.bodyAId === capBottom.id)).toBe(true);
  });

  it('persists ShieldDocument cleanly in ProjectDocument (.kcomp.json) and projects lightweight ShieldSummary', async () => {
    initI18n();
    projectStore.reset();
    const board = setActiveBoard('kcomp-v2');
    state.boardId = board.id;
    state.catalog = CATALOG;
    state.active = [];
    state.codeBlocks = [];

    const doc = createShieldFromBoard(board);
    const sw = createPlacedPart(doc, 'SW_Tactile_6x6mm', 35560, 35560)!;
    state.shield = { ...doc, parts: [...doc.parts, sw] };

    const derived = projectStore.recompute();
    expect(derived.shieldSummary).not.toBeNull();
    expect(derived.shieldSummary!.discretePartCount).toBe(1);
    expect(summarizeShieldDocument(state.shield, board)?.partCount).toBe(doc.parts.length + 1);

    const exported = serializeProjectDocument();
    const validated = validateProjectDocument(JSON.parse(JSON.stringify(exported)));
    expect(validated.nodes[0].shield?.schema).toBe('kcomp-shield/1');
    expect(validated.nodes[0].shield?.parts.some((p) => p.refDes === 'SW1')).toBe(true);

    state.shield = null;
    await openProject(validated, { step: false });
    const restored = serializeProjectDocument().nodes[0].shield;
    expect(restored?.parts.some((p) => p.refDes === 'SW1')).toBe(true);
  });
});

describe('Lazy Shield PCB Workspace UI (v0.5.0-a)', () => {
  beforeEach(() => {
    initI18n();
    projectStore.reset();
    resetWorkspaceShell();
    settingsStore.applyPreset('professional', false);
    document.body.innerHTML = `
      <div id="workspaceSwitchSlot"></div>
      <main id="workspace"></main>
      <section id="workspaceStage" class="hidden"></section>
    `;
  });

  it('lazy-loads the Shield PCB workspace on K-Comp V2 and renders unsupported state cleanly on TinyArcBuddy', async () => {
    const kcomp = setActiveBoard('kcomp-v2');
    state.boardId = kcomp.id;
    state.catalog = CATALOG;
    state.active = [];
    state.shield = null;
    projectStore.recompute();
    initWorkspaceShell();

    await activateWorkspace('shield');
    const html = document.getElementById('workspaceStage')!.innerHTML;
    expect(html).toContain('Compact Header Shield');
    expect(html).toContain('data-view-mode="section"');
    expect(html).toContain('shield-canvas');
    expect(html).toContain('135.0 × 100.0 mm');

    // Switch to TinyArcBuddy -> renders standalone non-shield info card with enclosure feature count
    const tab = setActiveBoard('tinyarcbuddy');
    state.boardId = tab.id;
    state.shield = null;
    const derived = projectStore.recompute();
    await activateWorkspace('shield');
    expect(derived.board.id).toBe('tinyarcbuddy');
    const tabHtml = document.getElementById('workspaceStage')!.innerHTML;
    expect(tabHtml).toContain('Tiny Arc Buddy');
    expect(tabHtml).toContain('54.0 × 50.0 mm');
    expect(tabHtml).not.toContain('shield-canvas');
  });
});
