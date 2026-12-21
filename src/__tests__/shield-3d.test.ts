// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Deterministic Tests for Lazy Three.js 3D PCB Mesh Builders & Graceful WebGL Fallback
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { BOARDS, setActiveBoard } from '../boards';
import { CATALOG, validateModuleJson } from '../catalog';
import { syncHardwareAndCircuitToShield } from '../core/circuit';
import {
  applyHandleDragToRectUm,
  buildCustomMountingHoleFootprintId,
  buildJumperFootprintId,
  buildMechanicalAssemblyIR,
  buildShieldBomRows,
  buildShieldCplRows,
  buildStandoffFootprintId,
  computeFullBoardOutlineRectUm,
  computeShieldConnectivity,
  createPlacedPart,
  createShieldFromBoard,
  deriveStandoffFasteners,
  getEditableBaseRectUm,
  getFootprintDef,
  getMetricHardwareSpec,
  listOverlappingCutoutZones,
  makeDefaultStandoffParams,
  METRIC_THREAD_SIZES,
  pointInBoardUm,
  rebuildShieldOutlineFromRect,
  runShieldErc
} from '../core/shield';
import { buildSyncedModule3D } from '../workspaces/views/shield/viewer3d/module-meshes';
import { buildStandoff3D } from '../workspaces/views/shield/viewer3d/standoff-meshes';
import { drawStandoff2D } from '../workspaces/views/shield/standoff-renderer';
import { ShieldSessionStore } from '../workspaces/views/shield/session-store';
import {
  buildExtrudedPcbMesh,
  buildMatingHeaders,
  buildShieldPart3D
} from '../workspaces/views/shield/viewer3d/part-meshes';
import { createShield3DViewer } from '../workspaces/views/shield/viewer3d/index';
import { createShieldWorkspaceModule } from '../workspaces/views/shield/index';
import { deriveWorkspace } from '../store/derived';
import { state } from '../core/state';
import { initI18n, t } from '../i18n';

describe('Shield 3D PCB Viewer (Lazy Three.js Mesh Builders & Fallback)', () => {
  beforeEach(async () => {
    await initI18n();
    setActiveBoard('kcomp-v2');
    state.active = [];
    state.circuit = null;
    state.shield = null;
  });

  it('extrudes Shield PCB & Baseboard meshes with cutouts, mounting holes, planar UVs & 3 material groups', () => {
    const board = BOARDS['kcomp-v2'];
    const doc = createShieldFromBoard(board)!;
    const asm = buildMechanicalAssemblyIR(board, doc);
    const shieldLayer = asm.layers.find((l) => l.id === 'shield-pcb')!;
    const cxMm = ((asm.overallBoundsUm.minX + asm.overallBoundsUm.maxX) * 0.5) / 1000;
    const cyMm = ((asm.overallBoundsUm.minY + asm.overallBoundsUm.maxY) * 0.5) / 1000;

    const mesh = buildExtrudedPcbMesh(shieldLayer, cxMm, cyMm, null, null, {
      topColor: 0x0d4f32,
      botColor: 0x0a3f28,
      edgeColor: 0xc2b280
    });

    expect(mesh.geometry.attributes.position.count).toBeGreaterThan(30);
    expect(mesh.geometry.groups.length).toBeGreaterThanOrEqual(3);
    expect(Array.isArray(mesh.material)).toBe(true);
    expect((mesh.material as unknown[]).length).toBe(3);

    const uv = mesh.geometry.attributes.uv;
    for (let i = 0; i < Math.min(uv.count, 100); i++) {
      expect(uv.getX(i)).toBeGreaterThanOrEqual(-0.01);
      expect(uv.getX(i)).toBeLessThanOrEqual(1.01);
      expect(uv.getY(i)).toBeGreaterThanOrEqual(-0.01);
      expect(uv.getY(i)).toBeLessThanOrEqual(1.01);
    }
  });

  it('builds procedural 3D meshes for resistors (with 4 color bands), LEDs, MOSFETs & collision cages', () => {
    const board = BOARDS['kcomp-v2'];
    const doc = createShieldFromBoard(board)!;

    const rFp = getFootprintDef('R_Axial_RM10.16')!;
    const rPart = createPlacedPart(doc, 'R_Axial_RM10.16', 20000, 20000, { side: 'top', valueLabel: '4.7 kΩ 1%' })!;
    const rGroup = buildShieldPart3D(rPart, rFp, 12.6, 11.0, 40, 40, false);
    // 1 metal-film body + 5 color band rings + 4 axial lead segments = 10 children
    expect(rGroup.children.length).toBe(10);

    const hdrFp = getFootprintDef('PinHeader_1x6_P2.54mm_Horizontal')!;
    const hdrPart = createPlacedPart(doc, 'PinHeader_1x6_P2.54mm_Horizontal', 22000, 22000, { side: 'top' })!;
    const hdrGroup = buildShieldPart3D(hdrPart, hdrFp, 12.6, 11.0, 40, 40, false);
    expect(hdrGroup.children.length).toBe(7); // 1 plastic base + 6 angled gold pins

    const ledFp = getFootprintDef('LED_D5mm')!;
    const ledPart = createPlacedPart(doc, 'LED_D5mm', 25000, 25000, { side: 'top', valueLabel: 'LED green' })!;
    const ledNormal = buildShieldPart3D(ledPart, ledFp, 12.6, 11.0, 40, 40, false);
    const ledCollide = buildShieldPart3D(ledPart, ledFp, 12.6, 11.0, 40, 40, true);
    expect(ledCollide.children.length).toBe(ledNormal.children.length + 1);

    const mosFp = getFootprintDef('MOSFET_TO220_Vert')!;
    const mosPart = createPlacedPart(doc, 'MOSFET_TO220_Vert', 30000, 30000, { side: 'top', valueLabel: 'IRLZ44N' })!;
    const mosGroup = buildShieldPart3D(mosPart, mosFp, 12.6, 11.0, 40, 40, false);
    expect(mosGroup.children.length).toBe(5); // tab + epoxy body + 3 legs
  });

  it('builds mating header housings, brass pins and explode alignment guides', () => {
    const board = BOARDS['kcomp-v2'];
    const doc = createShieldFromBoard(board)!;
    const asm = buildMechanicalAssemblyIR(board, doc);
    const baseLayer = asm.layers.find((l) => l.id === 'base-board')!;
    const shieldLayer = asm.layers.find((l) => l.id === 'shield-pcb')!;

    const { lowerHeaders, upperPins, alignmentGuides } = buildMatingHeaders(doc, baseLayer, shieldLayer, 40, 40);
    expect(lowerHeaders.children.length).toBeGreaterThan(20);
    expect(upperPins.children.length).toBe(lowerHeaders.children.length);
    // Verify through-hole pins protrude visibly ABOVE the upper PCB top surface!
    const upperTopY = Math.max(
      (baseLayer.zBottomUm + baseLayer.thicknessUm) / 1000,
      (shieldLayer.zBottomUm + shieldLayer.thicknessUm) / 1000
    );
    const upperBox = new THREE.Box3().setFromObject(upperPins);
    expect(upperBox.max.y).toBeGreaterThan(upperTopY + 1.0);
    expect(alignmentGuides.children.length).toBeGreaterThanOrEqual(2);
  });

  it('returns null gracefully in headless jsdom (no WebGL) and falls back cleanly to 2.5D Stack-Up in UI', async () => {
    const dummy = document.createElement('div');
    expect(createShield3DViewer(dummy)).toBeNull();

    const host = document.createElement('div');
    document.body.appendChild(host);
    const ws = createShieldWorkspaceModule();
    ws.mount(host, {
      getDerived: () => deriveWorkspace(),
      getActiveNodeId: () => 'node-1',
      openHardwareCodeTab: () => {},
      t,
      switchWorkspace: async (id) => id
    });

    const btn3d = host.querySelector<HTMLButtonElement>('[data-view-mode="3d"]');
    expect(btn3d).not.toBeNull();
    btn3d!.click();

    await new Promise((r) => setTimeout(r, 60));

    const activeStackup = host.querySelector<HTMLButtonElement>('.shield-canvas-hud [data-view-mode="stackup"].active');
    expect(activeStackup).not.toBeNull();

    ws.unmount();
    host.remove();
  });

  it('syncs GY-BMI160 with exact 12-pin physical footprint (10.16 mm row pitch, 3V3 gap, M2 holes) & builds realistic 3D module', () => {
    const board = BOARDS['kcomp-v2'];
    const bmiDef = CATALOG.components.find((c) => c.id === 'bmi160')!;
    const synced = syncHardwareAndCircuitToShield({
      board,
      catalog: CATALOG,
      activeModules: [
        {
          instanceId: 'inst_bmi_1',
          compId: 'bmi160',
          i2cHeader: 'H1',
          pinMap: { VIN: '5V', GND: 'GND', SCL: 'A5', SDA: 'A4', INT1: 'D2' },
          customPos: null,
          rotation: 0
        }
      ],
      circuit: null
    });

    const modPart = synced.doc.parts.find((p) => p.sourceModuleCompId === 'bmi160')!;
    expect(modPart).toBeDefined();
    expect(modPart.footprintId).toBe('ModSock_bmi160_12p');

    const fp = getFootprintDef(modPart.footprintId)!;
    expect(fp.pads.length).toBe(12);
    const vinPad = fp.pads.find((p) => p.id === 'VIN')!;
    const gndPad = fp.pads.find((p) => p.id === 'GND')!;
    const int1Pad = fp.pads.find((p) => p.id === 'INT1')!;
    // 3V3 sits between VIN (-7.62 mm) and GND (-2.54 mm) -> 5.08 mm spacing!
    expect(gndPad.yUm - vinPad.yUm).toBe(5080);
    // Exact 10.16 mm (4 x 2.54 mm) spacing between right 7-pin row and left 5-pin row!
    expect(vinPad.xUm - int1Pad.xUm).toBe(10160);
    // Wired nets map cleanly onto exact named pads while 3V3 stays NC
    expect(modPart.padNets['VIN']).toBe('NET_5V');
    expect(modPart.padNets['3V3']).toBeUndefined();
    expect(modPart.padNets['GND']).toBe('NET_GND');
    expect(modPart.padNets['INT1']).toBe('NET_D2');

    // Realistic 3D module: 12 sockets + 12 through-hole gold pins + 12 solder fillets + 1 extruded PCB + 4 SMD bodies = 41 meshes
    const grp3d = buildSyncedModule3D(modPart, fp, bmiDef, null, 12.6, 11.0, 40, 40, false);
    expect(grp3d.children.length).toBe(41);
    const modBox = new THREE.Box3().setFromObject(grp3d);
    // Pins protrude visibly above module PCB top (12.6 + 8.5 + 1.6 = 22.7 mm -> max.y >= 24.0 mm)
    expect(modBox.max.y).toBeGreaterThan(23.8);

    // Direct Solder mode lowers the module by ~6 mm (2.54 mm pin-header spacer instead of 8.5 mm female socket)
    const solderPart = { ...modPart, moduleBridgeMode: 'solder-on-shield' as const };
    const grpSolder = buildSyncedModule3D(solderPart, fp, bmiDef, null, 12.6, 11.0, 40, 40, false);
    const solderBox = new THREE.Box3().setFromObject(grpSolder);
    expect(modBox.max.y - solderBox.max.y).toBeCloseTo(5.96, 1);
  });

  it('maintains exact SVG-to-3D pin alignment, aspect ratio parity & 3D geometry across all physically modeled modules', () => {
    const board = BOARDS['kcomp-v2'];
    const cases: Array<{ id: string; expectedPads: number; pinMap: Record<string, string> }> = [
      { id: 'bmi160', expectedPads: 12, pinMap: { VIN: '5V', GND: 'GND', SCL: 'A5', SDA: 'A4', INT1: 'D2' } },
      { id: 'bmp280', expectedPads: 6, pinMap: { VCC: '5V', GND: 'GND', SCL: 'A5', SDA: 'A4' } },
      { id: 'aht10', expectedPads: 4, pinMap: { VIN: '5V', GND: 'GND', SCL: 'A5', SDA: 'A4' } },
      { id: 'oled-ssd1306', expectedPads: 4, pinMap: { VCC: '5V', GND: 'GND', SCL: 'A5', SDA: 'A4' } },
      { id: 'ina219', expectedPads: 6, pinMap: { VCC: '5V', GND: 'GND', SCL: 'A5', SDA: 'A4' } },
      { id: 'gy302', expectedPads: 5, pinMap: { VCC: '5V', GND: 'GND', SCL: 'A5', SDA: 'A4' } },
      { id: 'vl53l1x', expectedPads: 6, pinMap: { VIN: '5V', GND: 'GND', SCL: 'A5', SDA: 'A4', INT: 'D2' } },
      { id: 'tcs34725', expectedPads: 7, pinMap: { VIN: '5V', GND: 'GND', SCL: 'A5', SDA: 'A4', LED: 'D8' } },
      { id: 'max30102', expectedPads: 7, pinMap: { VIN: '5V', GND: 'GND', SCL: 'A5', SDA: 'A4', INT: 'D2' } },
      // HX711: 4-pin MCU header + 6-pin load-cell header (E+/E-/A-/A+/B-/B+) -> 10 physical pads in socket mode
      { id: 'hx711', expectedPads: 10, pinMap: { VCC: '5V', GND: 'GND', DT: 'D2', SCK: 'D8' } },
      // HW-648 motor shield: 2x 8-pin D1-mini headers + 7-pad motor row (VM/GND/A1/A2/B2/B1/S) -> 23 physical pads
      {
        id: 'tb6612fng',
        expectedPads: 23,
        pinMap: { '3V3': 'PWR_3V3', RST: 'PWR_RESET', GND: 'GND', D1: 'A5', D2: 'A4' }
      },
      // DIGITAL / ANALOG breakouts forced to socket-on-shield (HC-SR04 stands upright on its 90° header)
      { id: 'hc-sr04', expectedPads: 4, pinMap: { VCC: '5V', GND: 'GND', TRIG: 'D10', ECHO: 'D11' } },
      { id: 'joystick-2axis', expectedPads: 5, pinMap: { GND: 'GND', VCC: '5V', VRX: 'A0', VRY: 'A1', SW: 'D2' } },
      // AD8232 (SparkFun SEN-12650 layout): 6-pin header + RL/LA/RA electrode pads -> 9 physical pads
      {
        id: 'ad8232',
        expectedPads: 9,
        pinMap: { '3V3': 'PWR_3V3', GND: 'GND', OUTPUT: 'A3', 'LO+': 'D7', 'LO-': 'D6' }
      },
      { id: 'as7331', expectedPads: 5, pinMap: { VCC: '5V', GND: 'GND', SCL: 'A5', SDA: 'A4' } },
      // AS7343 (6-pin header incl. unwired GPIO/INT) and DRV2605L (5-pin header; OUT-/OUT+ motor pads are SMD only)
      { id: 'as7343', expectedPads: 6, pinMap: { VIN: '5V', GND: 'GND', SCL: 'A5', SDA: 'A4' } },
      { id: 'drv2605l', expectedPads: 5, pinMap: { VIN: '5V', GND: 'GND', SCL: 'A5', SDA: 'A4', IN: 'D9' } },
      { id: 'paj7620u2', expectedPads: 5, pinMap: { VCC: '5V', GND: 'GND', SCL: 'A5', SDA: 'A4', INT: 'D2' } },
      // PN532 V3: 4-pin I2C header + 8-pin host header (SCK…RSTO) -> 12 physical pads (1.27 mm aux pads are not header pins)
      { id: 'pn532', expectedPads: 12, pinMap: { VCC: '5V', GND: 'GND', SCL: 'A5', SDA: 'A4' } },
      // UART module forced to socket-on-shield
      { id: 'gy-neo6m', expectedPads: 4, pinMap: { VCC: '5V', GND: 'GND', TX: 'D6', RX: 'D7' } },
      // Wave B RF / radar: HC-12 (ANT/GND edge pads are not header pins), 433 MHz RX/TX upright on 90° headers
      // (RX: 4 pads incl. unwired 2nd DATA), LD2410C (5 holes), LD2450 (rear 2x4 header at 2.0 mm pitch incl. 4 NC pins)
      { id: 'hc12', expectedPads: 5, pinMap: { VCC: '5V', GND: 'GND', TXD: 'D6', RXD: 'D7', SET: 'D8' } },
      { id: 'rf433-rx', expectedPads: 4, pinMap: { VCC: '5V', GND: 'GND', DATA: 'D2' } },
      { id: 'rf433-tx', expectedPads: 3, pinMap: { VCC: '5V', GND: 'GND', DATA: 'D12' } },
      { id: 'ld2410c', expectedPads: 5, pinMap: { VCC: '5V', GND: 'GND', TX: 'D6', RX: 'D7', OUT: 'D2' } },
      { id: 'ld2450', expectedPads: 8, pinMap: { '5V': '5V', GND: 'GND', TX: 'D6', RX: 'D7' } },
      // Wave C gas & analog: the 4 MQ boards share one Flying-Fish carrier (sensor legs are not header pins,
      // comparator/trimpot on the rear), KY-039 classic 20 x 15 mm board with a 3-pin header on the short edge
      { id: 'mq2', expectedPads: 4, pinMap: { VCC: '5V', GND: 'GND', AO: 'A3', DO: 'D2' } },
      { id: 'mq3', expectedPads: 4, pinMap: { VCC: '5V', GND: 'GND', AO: 'A3', DO: 'D2' } },
      { id: 'mq7', expectedPads: 4, pinMap: { VCC: '5V', GND: 'GND', AO: 'A3', DO: 'D2' } },
      { id: 'mq135', expectedPads: 4, pinMap: { VCC: '5V', GND: 'GND', AO: 'A3', DO: 'D2' } },
      { id: 'ky039', expectedPads: 3, pinMap: { '5V': '5V', GND: 'GND', SIG: 'A3' } },
      // Wave C part 2: KY-022 / KY-005 / KY-006 boards (15 x 18.5 mm; KY-006 middle pin unconnected, KY-005 LED
      // lying over the top edge), bare WH148 pot standing upright on its solder lugs (rear cover via negative zUm)
      { id: 'ir-rx', expectedPads: 3, pinMap: { VCC: '5V', GND: 'GND', OUT: 'D2' } },
      { id: 'ir-tx', expectedPads: 3, pinMap: { VCC: '5V', GND: 'GND', DAT: 'D3' } },
      { id: 'buzzer-passive', expectedPads: 3, pinMap: { SIG: 'D9', GND: 'GND' } },
      { id: 'potentiometer', expectedPads: 3, pinMap: { VCC: '5V', SIG: 'A3', GND: 'GND' } }
    ];

    for (const tc of cases) {
      const def = CATALOG.components.find((c) => c.id === tc.id)!;
      const pm = def.shieldBridge?.physicalMm;
      expect(pm, `${tc.id} should define shieldBridge.physicalMm`).toBeDefined();
      expect(pm!.svgCropRect, `${tc.id} should define svgCropRect`).toBeDefined();
      expect(pm!.pins?.length, `${tc.id} physical pin count`).toBe(tc.expectedPads);

      // 1. Uniform aspect ratio between SVG crop box and physical PCB dimensions
      const crop = pm!.svgCropRect!;
      const scaleX = crop.w / pm!.widthMm;
      const scaleY = crop.h / pm!.heightMm;
      expect(Math.abs(scaleX - scaleY), `${tc.id} uniform px/mm scale`).toBeLessThan(0.02);

      // 2. Every electrical pinAnchor in module.json aligns within 0.15 px of the projected physical 3D pin
      const cxSvg = crop.x + crop.w * 0.5;
      const cySvg = crop.y + crop.h * 0.5;
      for (const p of pm!.pins!) {
        const anchor = def.pinAnchors?.[p.id];
        if (!anchor) continue;
        const expectedSvgX = cxSvg + p.xMm * scaleX;
        const expectedSvgY = cySvg + p.yMm * scaleY;
        const anchorX = Array.isArray(anchor) ? anchor[0] : anchor.x;
        const anchorY = Array.isArray(anchor) ? anchor[1] : anchor.y;
        expect(Math.abs(anchorX - expectedSvgX), `${tc.id}.${p.id} X alignment`).toBeLessThan(0.15);
        expect(Math.abs(anchorY - expectedSvgY), `${tc.id}.${p.id} Y alignment`).toBeLessThan(0.15);
      }

      // 2b. maxHeightMm must never understate the tallest top body (2.5D stack-up & Z-collision envelope);
      //     upright modules stand on their bottom edge, so their PCB height sets the envelope instead;
      //     lying cylinders (axis x / y) rise by their diameter, not by their length
      const tallestUm = Math.max(
        0,
        ...(pm!.topBodies3d || []).map(
          (b) => b.zUm + (b.shape === 'cylinder' && (b.axis === 'x' || b.axis === 'y') ? b.diameterUm : b.heightUm)
        )
      );
      const minMaxHeightMm =
        (pm!.standoffHeightMm ?? 8.5) + (pm!.mountStyle === 'upright' ? pm!.heightMm : pm!.thicknessMm + tallestUm / 1000);
      expect(pm!.maxHeightMm, `${tc.id} maxHeightMm covers tallest top body`).toBeGreaterThanOrEqual(minMaxHeightMm - 0.01);

      // 3. Shield sync emits exact footprint pad count and builds valid 3D meshes in both Socket & Direct Solder modes
      const synced = syncHardwareAndCircuitToShield({
        board,
        catalog: CATALOG,
        activeModules: [
          {
            instanceId: `inst_${tc.id}`,
            compId: tc.id,
            i2cHeader: 'H1',
            pinMap: tc.pinMap,
            customPos: null,
            rotation: 0
          }
        ],
        circuit: null
      });
      const modPart = synced.doc.parts.find((p) => p.sourceModuleCompId === tc.id)!;
      expect(modPart).toBeDefined();
      const fp = getFootprintDef(modPart.footprintId)!;
      expect(fp.pads.length).toBe(tc.expectedPads);

      const grpSock = buildSyncedModule3D(modPart, fp, def, null, 12.6, 11.0, 40, 40, false);
      const grpSolder = buildSyncedModule3D(
        { ...modPart, moduleBridgeMode: 'solder-on-shield' },
        fp,
        def,
        null,
        12.6,
        11.0,
        40,
        40,
        false
      );
      expect(grpSock.children.length).toBeGreaterThan(tc.expectedPads * 3);
      expect(grpSolder.children.length).toBeGreaterThan(tc.expectedPads * 3);
      const sockBox = new THREE.Box3().setFromObject(grpSock);
      const solderBox = new THREE.Box3().setFromObject(grpSolder);
      expect(sockBox.max.y).toBeGreaterThan(23.5);
      expect(sockBox.max.y - solderBox.max.y).toBeCloseTo(5.96, 1);
    }
  });

  it('keeps the capacitive soil-moisture probe a cable-only module (3-pin cable header, no physical pin model)', () => {
    const def = CATALOG.components.find((c) => c.id === 'soil-moisture')!;
    expect(def.shieldBridge?.defaultMode).toBe('cable-breakout');
    expect(def.shieldBridge?.physicalMm).toBeUndefined();

    const synced = syncHardwareAndCircuitToShield({
      board: BOARDS['kcomp-v2'],
      catalog: CATALOG,
      activeModules: [
        {
          instanceId: 'inst_soil_cable',
          compId: 'soil-moisture',
          i2cHeader: 'H1',
          pinMap: { VCC: '5V', GND: 'GND', AOUT: 'A3' },
          customPos: null,
          rotation: 0
        }
      ],
      circuit: null
    });
    const modPart = synced.doc.parts.find((p) => p.sourceModuleCompId === 'soil-moisture')!;
    expect(modPart.moduleBridgeMode).toBe('cable-breakout');
    const fp = getFootprintDef(modPart.footprintId)!;
    // Same order as the probe's PH2.0-3P connector (GND, VCC, AOUT) for a straight 1:1 cable
    expect(fp.pads.map((p) => p.name)).toEqual(['GND', 'VCC', 'AOUT']);
  });

  it('mounts HC-SR04 upright on a 90° pin header facing north (one pad row, vertical PCB, horizontal transducers, rotated IR axes)', () => {
    const board = BOARDS['kcomp-v2'];
    const def = CATALOG.components.find((c) => c.id === 'hc-sr04')!;
    const pm = def.shieldBridge!.physicalMm!;
    expect(pm.mountStyle).toBe('upright');
    expect(pm.maxHeightMm).toBeCloseTo((pm.standoffHeightMm ?? 8.5) + pm.heightMm, 2);

    const synced = syncHardwareAndCircuitToShield({
      board,
      catalog: CATALOG,
      activeModules: [
        {
          instanceId: 'inst_us_upright',
          compId: 'hc-sr04',
          i2cHeader: 'H1',
          pinMap: { VCC: '5V', GND: 'GND', TRIG: 'D10', ECHO: 'D11' },
          customPos: null,
          rotation: 0
        }
      ],
      circuit: null
    });
    const modPart = { ...synced.doc.parts.find((p) => p.sourceModuleCompId === 'hc-sr04')!, rotationDeg: 0 };
    expect(modPart.moduleBridgeMode).toBe('socket-on-shield');
    const fp = getFootprintDef(modPart.footprintId)!;

    // 1. One pad row on Y=0, mirrored in X because the component side faces north (-Y); no hole circles
    expect(fp.pads.map((p) => [p.id, p.xUm, p.yUm])).toEqual([
      ['VCC', 3810, 0],
      ['TRIG', 1270, 0],
      ['ECHO', -1270, 0],
      ['GND', -3810, 0]
    ]);
    expect(fp.pads[0].pin1).toBe(true);
    expect(fp.silkscreen.some((s) => s.kind === 'circle')).toBe(false);

    // 2. Footprint envelope: vertical 45 x 20 mm PCB on the 8.5 mm socket, transducers (+ grilles) pointing north
    expect(fp.body3d[0]).toMatchObject({ shape: 'box', xUm: -22500, yUm: -2870, zUm: 8500, widthUm: 45000, depthUm: 1600, heightUm: 20000 });
    const transducers = fp.body3d.filter((b) => b.shape === 'cylinder' && b.diameterUm === 16000);
    expect(transducers).toHaveLength(2);
    for (const t of transducers) expect(t).toMatchObject({ axis: 'y', yUm: -8870, zUm: 11000 });
    expect(fp.courtyardUm).toEqual({ xUm: -22900, yUm: -15370, widthUm: 45800, heightUm: 14970 + 1250 + 800 });

    // 3. Three.js: textured PCB stands vertical (1.6 mm deep), max height = Shield top + standoff + PCB height
    const grp = buildSyncedModule3D(modPart, fp, def, null, 12.6, 11.0, 40, 40, false);
    grp.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(grp);
    expect(box.max.y).toBeCloseTo(12.6 + 28.5, 2);
    // North: 0.1 mm grille centered 14.92 mm out, drawn with the 0.4 mm mesh minimum; south: 90° header bar (+1.25 mm)
    expect(box.max.z - box.min.z).toBeCloseTo(14.92 + 0.2 + 1.25, 2);
    expect(box.max.x - box.min.x).toBeCloseTo(45, 2);
    const pcbMesh = grp.children.find((c) => c instanceof THREE.Mesh && c.geometry instanceof THREE.ExtrudeGeometry)!;
    const pcbBox = new THREE.Box3().setFromObject(pcbMesh);
    expect(pcbBox.max.z - pcbBox.min.z).toBeCloseTo(1.6, 2);
    expect(pcbBox.min.y).toBeCloseTo(12.6 + 8.5, 2);
    expect(pcbBox.max.y).toBeCloseTo(12.6 + 28.5, 2);
    expect(pcbBox.max.z).toBeCloseTo(modPart.yUm / 1000 - 40 - 1.27, 2);

    // 4. Assembly IR: a 90° part rotation turns the north-facing transducer axis into X
    const rotatedDoc = {
      ...synced.doc,
      parts: synced.doc.parts.map((p) => (p.id === modPart.id ? { ...p, rotationDeg: 90 } : p))
    };
    const asm = buildMechanicalAssemblyIR(board, rotatedDoc);
    const body = asm.bodies.find((b) => b.id === modPart.id)!;
    const rotatedTransducers = body.primitives.filter((p) => p.shape === 'cylinder' && p.diameterUm === 16000);
    expect(rotatedTransducers.map((p) => (p.shape === 'cylinder' ? p.axis : null))).toEqual(['x', 'x']);
    // Local Y envelope (grille front -14.97 mm .. PCB back face -1.27 mm) now spans world X
    expect(body.aabbUm.maxX - body.aabbUm.minX).toBe(14970 - 1270);

    // 5. Validator: an upright module needs exactly one 90° header row and a known mount style
    const raw = JSON.parse(readFileSync(resolve(process.cwd(), 'catalog/modules/hc-sr04/module.json'), 'utf-8')) as {
      shieldBridge: { physicalMm: { mountStyle: string; pins: Array<{ yMm: number }> } };
    };
    expect(validateModuleJson(raw, 'hc-sr04').errors).toEqual([]);
    raw.shieldBridge.physicalMm.pins[1].yMm = 6.06;
    expect(validateModuleJson(raw, 'hc-sr04').errors.join(' ')).toContain('one 90° header row');
    raw.shieldBridge.physicalMm.mountStyle = 'sideways';
    expect(validateModuleJson(raw, 'hc-sr04').errors.join(' ')).toContain('must be flat | upright');
  });

  it('builds centered cable-breakout footprint in physical pin order with 14 mm clearance & 3D Dupont cable harness', () => {
    const board = BOARDS['kcomp-v2'];
    const oledDef = CATALOG.components.find((c) => c.id === 'oled-ssd1306')!;
    const activeModules = [
      {
        instanceId: 'inst_oled_cable',
        compId: 'oled-ssd1306',
        i2cHeader: 'H1' as const,
        pinMap: { VCC: '5V', GND: 'GND', SCL: 'A5', SDA: 'A4' },
        customPos: null,
        rotation: 0
      }
    ];

    const initial = syncHardwareAndCircuitToShield({ board, catalog: CATALOG, activeModules, circuit: null });
    const patched = {
      ...initial.doc,
      parts: initial.doc.parts.map((p) =>
        p.sourceModuleCompId === 'oled-ssd1306' ? { ...p, moduleBridgeMode: 'cable-breakout' as const } : p
      )
    };
    const cableSynced = syncHardwareAndCircuitToShield({
      board,
      catalog: CATALOG,
      activeModules,
      circuit: null,
      existingShield: patched
    });

    const cablePart = cableSynced.doc.parts.find((p) => p.sourceModuleCompId === 'oled-ssd1306')!;
    expect(cablePart.moduleBridgeMode).toBe('cable-breakout');
    expect(cablePart.footprintId).toMatch(/^ModCable_oled-ssd1306_/);

    const fp = getFootprintDef(cablePart.footprintId)!;
    expect(fp.pads.length).toBe(4);
    // Centered symmetrically around X = 0 (no sideways jump when switching Socket <-> Cable)
    const minX = Math.min(...fp.pads.map((p) => p.xUm));
    const maxX = Math.max(...fp.pads.map((p) => p.xUm));
    expect(minX + maxX).toBe(0);
    // Physical OLED header pin order preserved (GND, VCC, SCL, SDA) for straight 1:1 ribbon cable
    expect(fp.pads.map((p) => p.name)).toEqual(['GND', 'VCC', 'SCL', 'SDA']);
    expect(cablePart.padNets['1']).toBe('NET_GND');
    expect(cablePart.padNets['2']).toBe('NET_5V');
    // Realistic 14 mm mechanical clearance (2.54 mm header + 11.5 mm Dupont shell)
    const maxBodyZ = Math.max(...fp.body3d.map((b) => b.zUm + b.heightUm));
    expect(maxBodyZ).toBeGreaterThanOrEqual(14000);

    // 3D builder emits header + through-hole pins + solder fillets + Dupont shells + curved colored jumper wires
    const grp = buildSyncedModule3D(cablePart, fp, oledDef, null, 12.6, 11.0, 40, 40, false);
    const grpCollide = buildSyncedModule3D(cablePart, fp, oledDef, null, 12.6, 11.0, 40, 40, true);
    expect(grp.children.length).toBeGreaterThanOrEqual(4 * 7);
    expect(grpCollide.children.length).toBe(grp.children.length + 1);
    const box = new THREE.Box3().setFromObject(grp);
    // Solder tails extend below Shield PCB top (12.6 mm) and curved Dupont jumper cables rise well above
    expect(box.min.y).toBeLessThan(12.2);
    expect(box.max.y).toBeGreaterThan(32.0);
  });

  it('synthesizes M2..M5 hex standoffs & round spacers (F/F, M/F, M/M, through), auto BOM fasteners, stack mismatch warnings & 3D meshes', () => {
    // 1. All 5 metric thread sizes M2..M5 have monotonically increasing ISO drills & wrench flats
    expect(METRIC_THREAD_SIZES).toEqual(['M2', 'M2.5', 'M3', 'M4', 'M5']);
    let prevDrill = 0;
    for (const th of METRIC_THREAD_SIZES) {
      const spec = getMetricHardwareSpec(th);
      expect(spec.drillMm).toBeGreaterThan(prevDrill);
      expect(spec.hexAcrossCornersMm).toBeGreaterThan(spec.hexAcrossFlatsMm);
      prevDrill = spec.drillMm;
      const holeFp = getFootprintDef(`MountingHole_${th}`)!;
      expect(holeFp).not.toBeNull();
      expect(holeFp.pads[0].drillUm).toBe(Math.round(spec.drillMm * 1000));
    }

    // 2. Parametric hex standoff (6-segment hex silkscreen) & round spacer footprints
    const ffSpec = makeDefaultStandoffParams(11, 'M3');
    const ffFp = getFootprintDef(buildStandoffFootprintId(ffSpec))!;
    expect(ffFp.id).toBe('Standoff_Hex_FF_M3_L11mm');
    expect(ffFp.silkscreen.filter((s) => s.kind === 'line').length).toBe(6);

    const mfSpec = { ...ffSpec, gender: 'mf' as const, thread: 'M5' as const, lengthMm: 15, material: 'steel' as const };
    const mfFp = getFootprintDef(buildStandoffFootprintId(mfSpec))!;
    expect(mfFp.id).toBe('Standoff_Hex_MF_M5_L15mm');
    expect(mfFp.pads[0].drillUm).toBe(5300);

    const roundSpec = { ...ffSpec, form: 'round' as const, gender: 'through' as const, thread: 'M2' as const, lengthMm: 8.5, material: 'nylon-black' as const };
    const roundFp = getFootprintDef(buildStandoffFootprintId(roundSpec))!;
    expect(roundFp.id).toBe('Spacer_Round_M2_L8.5mm');
    expect(roundFp.silkscreen.filter((s) => s.kind === 'circle').length).toBe(2);

    // 3. Auto fastener derivation matches physical thread gender
    expect(deriveStandoffFasteners(ffSpec).map((f) => [f.quantity, f.comment])).toEqual([[2, 'Pan-Head Screw M3 × 6 mm (Steel)']]);
    expect(deriveStandoffFasteners(mfSpec).length).toBe(2); // 1 screw + 1 nut
    expect(deriveStandoffFasteners({ ...ffSpec, gender: 'mm' }).map((f) => f.quantity)).toEqual([2]); // 2 nuts
    expect(deriveStandoffFasteners(roundSpec).length).toBe(2); // 1 long through-screw + 1 nut
    expect(deriveStandoffFasteners({ ...ffSpec, includeFasteners: false })).toEqual([]);

    // 4. Assembly IR punches mounting hole, flags bottom stack-height mismatch, and BOM includes standoff + auto fasteners while CPL excludes it
    const board = BOARDS['kcomp-v2'];
    const baseDoc = createShieldFromBoard(board)!;
    const mismatchPart = createPlacedPart(baseDoc, 'Standoff_Hex_MF_M3_L15mm', 40000, 40000, { side: 'bottom' })!;
    expect(mismatchPart.role).toBe('standoff');
    const doc = { ...baseDoc, parts: [...baseDoc.parts, mismatchPart] };

    const asm = buildMechanicalAssemblyIR(board, doc);
    expect(asm.collisions.some((c) => c.severity === 'warning' && c.bodyAId === mismatchPart.id)).toBe(true);

    const bom = buildShieldBomRows(doc);
    expect(bom.some((r) => r.role === 'standoff' && r.comment.includes('M3 × 15 mm M/F'))).toBe(true);
    expect(bom.some((r) => r.role === 'fastener' && r.comment.includes('Pan-Head Screw M3'))).toBe(true);
    expect(bom.some((r) => r.role === 'fastener' && r.comment.includes('Hex Nut M3'))).toBe(true);
    expect(buildShieldCplRows(doc).some((r) => r.designator === mismatchPart.refDes)).toBe(false);

    // 5. 3D standoff mesh builds hex body + stud + fasteners + optional collision cage
    const grpMf = buildStandoff3D(mismatchPart, mismatchPart.standoff!, 12.6, 11.0, 40, 40, false);
    const grpNoFast = buildStandoff3D(
      mismatchPart,
      { ...mismatchPart.standoff!, includeFasteners: false },
      12.6,
      11.0,
      40,
      40,
      true
    );
    expect(grpMf.children.length).toBeGreaterThan(6);
    expect(grpNoFast.children.length).toBeGreaterThan(2);

    // 6. 2D Canvas renderer draws high-contrast hex & round standoffs (including dark nylon & male stud indicator)
    const store = new ShieldSessionStore();
    store.hydrateForBoard(board);
    let fillCalls = 0;
    let strokeCalls = 0;
    let arcCalls = 0;
    const mockCtx = {
      save: () => {},
      restore: () => {},
      beginPath: () => {},
      closePath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      setLineDash: () => {},
      arc: () => { arcCalls++; },
      fill: () => { fillCalls++; },
      stroke: () => { strokeCalls++; },
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      globalAlpha: 1
    } as unknown as CanvasRenderingContext2D;

    drawStandoff2D(mockCtx, store, mismatchPart, false, false);
    expect(fillCalls).toBeGreaterThanOrEqual(3); // hex body + bore + male stud dot
    expect(strokeCalls).toBeGreaterThanOrEqual(3);
    expect(arcCalls).toBeGreaterThanOrEqual(2);
  });

  it('supports custom hole diameters (1..15 mm) and single-sided Wire Jumpers (0 Ohm bridge connectivity, ERC-clean & 3D arch)', () => {
    // 1. Custom mounting hole diameters
    expect(buildCustomMountingHoleFootprintId(3.2)).toBe('MountingHole_M3');
    const customFpId = buildCustomMountingHoleFootprintId(6.5);
    expect(customFpId).toBe('MountingHole_Custom_D6500');
    const customFp = getFootprintDef(customFpId)!;
    expect(customFp.pads[0].drillUm).toBe(6500);
    expect(customFp.pads[0].kind).toBe('npth');

    // 2. Wire Jumper (Lötbrücke) parametric footprint, 3D arch, ERC-clean & single-sided B.Cu connectivity
    const board = BOARDS['kcomp-v2'];
    const baseDoc = createShieldFromBoard(board)!;
    const jmpFpId = buildJumperFootprintId(10.16);
    expect(jmpFpId).toBe('Jumper_Wire_RM10.16mm');
    const jmpFp = getFootprintDef(jmpFpId)!;
    expect(jmpFp.pads.length).toBe(2);

    const r1 = createPlacedPart(baseDoc, 'R_Axial_RM10.16', 25400, 30480, { side: 'top' })!;
    const r2 = createPlacedPart(baseDoc, 'R_Axial_RM10.16', 55880, 30480, { side: 'top' })!;
    const jp = createPlacedPart(baseDoc, jmpFpId, 40640, 30480, { side: 'top', rotationDeg: 0 })!;
    expect(jp.role).toBe('jumper');

    const netId = 'NET_TEST_BRIDGE';
    const doc = {
      ...baseDoc,
      nets: [...baseDoc.nets, { id: netId, label: 'SIG_BRIDGE', kind: 'signal' as const, scope: 'shield-internal' as const, boardPinIds: [] }],
      parts: [
        ...baseDoc.parts,
        { ...r1, padNets: { '1': netId, '2': 'NET_GND' } },
        { ...r2, padNets: { '1': netId, '2': 'NET_GND' } },
        { ...jp, padNets: { '1': netId, '2': netId } }
      ],
      traces: [
        // Two separate single-sided B.Cu traces stopping at Pad 1 (-5080) and Pad 2 (+5080) of JP1!
        { id: 'tr1', netId, layer: 'B.Cu' as const, x1Um: 25400 - 5080, y1Um: 30480, x2Um: 40640 - 5080, y2Um: 30480, widthUm: 600 },
        { id: 'tr2', netId, layer: 'B.Cu' as const, x1Um: 40640 + 5080, y1Um: 30480, x2Um: 55880 - 5080, y2Um: 30480, widthUm: 600 }
      ]
    };

    const conn = computeShieldConnectivity(doc);
    const bridgeStat = conn.netStats.find((s) => s.netId === netId)!;
    expect(bridgeStat.unroutedCount).toBe(0); // Bridged cleanly across the 0 Ohm wire jumper on B.Cu only!

    // ERC must NOT flag the jumper as a shorted 2-pin part
    const ercIssues = runShieldErc(doc, conn);
    expect(ercIssues.some((i) => i.partId === jp.id)).toBe(false);

    // 3D Wire Jumper renders arch wire + orange insulation sleeve + 2 solder fillets = 4 meshes
    const grp3d = buildShieldPart3D(jp, jmpFp, 12.6, 11.0, 40, 40, false);
    expect(grp3d.children.length).toBe(4);
  });

  it('resizes Shield outline with Clipper2 auto-cutouts around Joystick/OLED, protects base headers & auto-syncs board holes', () => {
    const board = BOARDS['kcomp-v2'];
    const baseDoc = createShieldFromBoard(board)!;

    // 1. Expanding to full baseboard automatically carves out Joystick & OLED (and notches edge keep-outs)
    const fullRect = computeFullBoardOutlineRectUm(baseDoc, board);
    const expanded = rebuildShieldOutlineFromRect(baseDoc, board, fullRect);
    expect(expanded.outline.presetId).toBe('custom');
    // Joystick center (26.6, 79.0 mm) and OLED center (95.5, 53.8 mm) must be carved out of the PCB!
    expect(pointInBoardUm(26600, 79000, expanded.outline)).toBe(false);
    expect(pointInBoardUm(95500, 53800, expanded.outline)).toBe(false);
    // Locked baseboard mounting holes (MH1..MH6) inside the expanded board are automatically added
    const mhIds = expanded.parts.filter((p) => p.role === 'mounting-hole' && p.locked).map((p) => p.refDes);
    expect(mhIds.length).toBeGreaterThanOrEqual(4);

    // 2. Overlapping keep-out list includes JOYSTICK & OLED_DISPLAY; ignoring JOYSTICK bridges over it cleanly
    const zones = listOverlappingCutoutZones(expanded, board);
    expect(zones.some((z) => z.id === 'JOYSTICK' && z.cutoutActive)).toBe(true);
    expect(zones.some((z) => z.id === 'OLED_DISPLAY' && z.cutoutActive)).toBe(true);

    const bridgedJoy = rebuildShieldOutlineFromRect(expanded, board, fullRect, { ignoredCutoutZoneIds: ['JOYSTICK'] });
    expect(pointInBoardUm(26600, 79000, bridgedJoy.outline)).toBe(true);
    expect(pointInBoardUm(95500, 53800, bridgedJoy.outline)).toBe(false);

    // 3. Dragging east edge inward stops safely outside locked mating headers (cannot slice off base headers)
    const origRect = getEditableBaseRectUm(baseDoc.outline);
    const dragged = applyHandleDragToRectUm(origRect, 'e', 5000, 30000, 1000, baseDoc, board);
    expect(dragged.maxX).toBeGreaterThan(50000);
  });

  it('hides pluggable HC-SR04 3D module bodies when onboard_distance is inactive in Hardware while keeping its fixed PCB socket', () => {
    const board = BOARDS['kcomp-v2'];
    const doc = createShieldFromBoard(board)!;

    const asmOff = buildMechanicalAssemblyIR(board, doc, { onboard_distance: false });
    const labelsOff = asmOff.bodies.map((b) => b.label);
    expect(labelsOff).toContain('HC-SR04 Socket');
    expect(labelsOff).not.toContain('HC-SR04 PCB');
    expect(labelsOff.some((l) => l.includes('HC-SR04 Transducer'))).toBe(false);

    const asmOn = buildMechanicalAssemblyIR(board, doc, { onboard_distance: true });
    const labelsOn = asmOn.bodies.map((b) => b.label);
    expect(labelsOn).toContain('HC-SR04 Socket');
    expect(labelsOn).toContain('HC-SR04 PCB');
    expect(labelsOn.filter((l) => l.includes('HC-SR04 Transducer')).length).toBe(2);

    // Distinct K-Comp V2 baseboard assemblies (e.g. Passive Buzzer vs HC-SR04) must have zero 3D AABB overlaps
    const baseBodies = asmOn.bodies.filter((b) => b.owner === 'base-board');
    for (let i = 0; i < baseBodies.length; i++) {
      for (let j = i + 1; j < baseBodies.length; j++) {
        const a = baseBodies[i];
        const b = baseBodies[j];
        if (a.label.split(' ')[0] === b.label.split(' ')[0]) continue;
        const ox = Math.min(a.aabbUm.maxX, b.aabbUm.maxX) - Math.max(a.aabbUm.minX, b.aabbUm.minX);
        const oy = Math.min(a.aabbUm.maxY, b.aabbUm.maxY) - Math.max(a.aabbUm.minY, b.aabbUm.minY);
        const oz = Math.min(a.aabbUm.maxZ, b.aabbUm.maxZ) - Math.max(a.aabbUm.minZ, b.aabbUm.minZ);
        expect(ox > 50 && oy > 50 && oz > 50, `Overlap ${a.label} <-> ${b.label}`).toBe(false);
      }
    }
  });
});
