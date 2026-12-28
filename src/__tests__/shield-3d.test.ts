// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Deterministic Tests for Lazy Three.js 3D PCB Mesh Builders & Graceful WebGL Fallback
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { BOARDS, setActiveBoard } from '../boards';
import { CATALOG, validateModuleJson } from '../catalog';
import { syncHardwareAndCircuitToShield } from '../core/circuit';
import { createPlacementArea, findCollisionFreeSpot } from '../core/circuit/shield-placement';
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
  ensurePhysicalModuleFootprint,
  getFootprintDef,
  getMetricHardwareSpec,
  getPartCourtyardBoundsUm,
  listOverlappingCutoutZones,
  makeDefaultStandoffParams,
  METRIC_THREAD_SIZES,
  modulePcbBottomMm,
  moduleSocketHeightMm,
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
import { initI18n, t } from '../i18n';
import type { BoardProfile, Body3dPrimitive, MechanicalKeepOutZone } from '../types';
import { state } from './helpers/project-state';

/** Instances per bucket (`<geometry>|<finish>`) of the instanced header / socket / lead meshes in a module group. */
function instanceCounts(grp: THREE.Group): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of grp.children) {
    if ((c as THREE.InstancedMesh).isInstancedMesh) out[c.name] = (out[c.name] || 0) + (c as THREE.InstancedMesh).count;
  }
  return out;
}
const totalInstances = (grp: THREE.Group): number => Object.values(instanceCounts(grp)).reduce((a, b) => a + b, 0);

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
    // Instanced (#115): one InstancedMesh per geometry × finish, one instance per pin and element
    const instances = (g: THREE.Group): number => g.children.reduce((n, c) => n + (c as THREE.InstancedMesh).count, 0);
    expect(instances(lowerHeaders)).toBeGreaterThan(20);
    expect(instances(upperPins)).toBe((instances(lowerHeaders) / 2) * 3); // socket + tail vs. insulator + pin + fillet
    // Verify through-hole pins protrude visibly ABOVE the upper PCB top surface!
    const upperTopY = Math.max(
      (baseLayer.zBottomUm + baseLayer.thicknessUm) / 1000,
      (shieldLayer.zBottomUm + shieldLayer.thicknessUm) / 1000
    );
    const upperBox = new THREE.Box3().setFromObject(upperPins);
    expect(upperBox.max.y).toBeGreaterThan(upperTopY + 1.0);
    expect(alignmentGuides.children.length).toBeGreaterThanOrEqual(2);
  });

  it('returns null gracefully in headless jsdom (no WebGL) and falls back to the section view in the UI, which draws without WebGL (#163)', async () => {
    const dummy = document.createElement('div');
    expect(createShield3DViewer(dummy)).toBeNull();

    const host = document.createElement('div');
    document.body.appendChild(host);
    const ws = createShieldWorkspaceModule();
    ws.mount(host, {
      getDerived: () => deriveWorkspace(),
      getActiveNodeId: () => 'node-1',
      openHardwareCodeTab: () => {},
      setSection: () => {},
      t,
      switchWorkspace: async (id) => id
    });

    const btn3d = host.querySelector<HTMLButtonElement>('[data-view-mode="3d"]');
    expect(btn3d).not.toBeNull();
    btn3d!.click();

    await vi.waitFor(() => expect(host.querySelector('.shield-canvas-hud [data-view-mode="section"].active')).not.toBeNull());
    await vi.waitFor(() => expect(host.querySelectorAll('[data-cut-faces] path').length).toBeGreaterThan(0), { timeout: 10_000 });
    expect(host.querySelector('[data-shield-3d-slot]')!.classList.contains('hidden')).toBe(true);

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

    // Realistic 3D module: 3 instanced header meshes (12 sockets + 12 insulators, 12 socket tails + 12 pins, 12 solder
    // fillets) + 1 extruded PCB + 4 SMD bodies = 8 children
    const grp3d = buildSyncedModule3D(modPart, fp, bmiDef, null, 12.6, 11.0, 40, 40, false);
    expect(grp3d.children.length).toBe(8);
    expect(instanceCounts(grp3d)).toEqual({ 'box|plastic:#ffffff': 24, 'box|gold:#ffffff': 24, 'cone|metal:#ffffff': 12 });
    const modBox = new THREE.Box3().setFromObject(grp3d);
    // Pins protrude 1.7 mm above the module PCB top (12.6 + 8.5 socket + 2.54 insulator + 1.6 PCB = 25.24 mm)
    expect(modBox.max.y).toBeCloseTo(12.6 + 11.04 + 1.6 + 1.7, 2);

    // Direct Solder mode drops the 8.5 mm female socket: the male-header insulator sits on the Shield
    const solderPart = { ...modPart, moduleBridgeMode: 'solder-on-shield' as const };
    const solderFp = ensurePhysicalModuleFootprint(bmiDef, bmiDef.shieldBridge!.physicalMm!, true);
    const grpSolder = buildSyncedModule3D(solderPart, solderFp, bmiDef, null, 12.6, 11.0, 40, 40, false);
    const solderBox = new THREE.Box3().setFromObject(grpSolder);
    expect(modBox.max.y - solderBox.max.y).toBeCloseTo(8.5, 4);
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

      // 2b. maxHeightMm must never understate the tallest top body (section view & Z-collision envelope) above the
      //     derived PCB height (socket + male-header insulator, #116); upright modules stand on their bottom edge,
      //     so their PCB height sets the envelope instead; lying cylinders (axis x / y) rise by their diameter, not by their length
      const tallestUm = Math.max(
        0,
        ...(pm!.topBodies3d || []).map(
          (b) => b.zUm + (b.shape === 'cylinder' && (b.axis === 'x' || b.axis === 'y') ? b.diameterUm : b.heightUm)
        )
      );
      const minMaxHeightMm =
        modulePcbBottomMm(pm, false) + (pm!.mountStyle === 'upright' ? pm!.heightMm : pm!.thicknessMm + tallestUm / 1000);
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
        ensurePhysicalModuleFootprint(def, pm!, true),
        def,
        null,
        12.6,
        11.0,
        40,
        40,
        false
      );
      // At least 2 instanced header / lead parts per pad (straight leads soldered directly: lead + fillet)
      expect(totalInstances(grpSock)).toBeGreaterThanOrEqual(tc.expectedPads * 2);
      expect(totalInstances(grpSolder)).toBeGreaterThanOrEqual(tc.expectedPads * 2);
      const sockBox = new THREE.Box3().setFromObject(grpSock);
      const solderBox = new THREE.Box3().setFromObject(grpSolder);
      // The module stands on its socket stack (PCB at 11.04 mm on 2.54 mm headers, 6.3 mm on the 2.0 mm LD2450 header)
      expect(sockBox.max.y, `${tc.id} module above its socket stack`).toBeGreaterThan(12.6 + modulePcbBottomMm(pm, false) + 1);
      // Direct solder lowers every mount style by exactly the female socket (8.5 mm; 4.3 mm for the 2.0 mm family)
      expect(sockBox.max.y - solderBox.max.y, `${tc.id} socket vs direct solder`).toBeCloseTo(moduleSocketHeightMm(pm, false), 4);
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
    // 90° header insulator on the 8.5 mm socket: PCB edge at 8.5 + 2.54 + 1.50 - (10 - 8.6) = 11.14 mm (#116)
    expect(modulePcbBottomMm(pm, false)).toBeCloseTo(11.14, 6);
    expect(pm.maxHeightMm).toBeCloseTo(modulePcbBottomMm(pm, false) + pm.heightMm, 2);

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

    // 2. Footprint envelope: vertical 45 x 20 mm PCB on its 90° header, transducers (+ grilles) pointing north
    expect(fp.body3d[0]).toMatchObject({ shape: 'box', xUm: -22500, yUm: -2870, zUm: 11140, widthUm: 45000, depthUm: 1600, heightUm: 20000 });
    const transducers = fp.body3d.filter((b) => b.shape === 'cylinder' && b.diameterUm === 16000);
    expect(transducers).toHaveLength(2);
    for (const t of transducers) expect(t).toMatchObject({ axis: 'y', yUm: -8870, zUm: 13640 });
    expect(fp.courtyardUm).toEqual({ xUm: -22900, yUm: -15370, widthUm: 45800, heightUm: 14970 + 1250 + 800 });

    // 3. Three.js: textured PCB stands vertical (1.6 mm deep), max height = Shield top + standoff + PCB height
    const grp = buildSyncedModule3D(modPart, fp, def, null, 12.6, 11.0, 40, 40, false);
    grp.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(grp);
    expect(box.max.y).toBeCloseTo(12.6 + 31.14, 2);
    // North: 0.1 mm grille centered 14.92 mm out, drawn with the 0.4 mm mesh minimum; south: 90° header bar (+1.25 mm)
    expect(box.max.z - box.min.z).toBeCloseTo(14.92 + 0.2 + 1.25, 2);
    expect(box.max.x - box.min.x).toBeCloseTo(45, 2);
    const pcbMesh = grp.children.find((c) => c instanceof THREE.Mesh && c.geometry instanceof THREE.ExtrudeGeometry)!;
    const pcbBox = new THREE.Box3().setFromObject(pcbMesh);
    expect(pcbBox.max.z - pcbBox.min.z).toBeCloseTo(1.6, 2);
    expect(pcbBox.min.y).toBeCloseTo(12.6 + 11.14, 2);
    expect(pcbBox.max.y).toBeCloseTo(12.6 + 31.14, 2);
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
    // Locked baseboard mounting holes (MH1..MH6) inside the expanded board are automatically added.
    // #100: webs < 2 mm are removed, so the SW corner (MH4), held only by the 1.87 mm web south of the
    // joystick, and the NE corner beside the breadboard drop out as islands; MH1, MH5 & MH6 stay synced.
    const mhIds = expanded.parts.filter((p) => p.role === 'mounting-hole' && p.locked).map((p) => p.refDes);
    expect(mhIds.sort()).toEqual(['MH1', 'MH5', 'MH6']);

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

describe('K-Comp V2 onboard potentiometer, keep-outs & shield preset mechanics (Eagle-verified)', () => {
  const board = BOARDS['kcomp-v2'];
  const mech = board.mechanical!;
  const potBodies = (mech.baseBoardBody3d || []).filter((p) => (p.label || '').startsWith('Potentiometer'));
  const zoneRect = (z: MechanicalKeepOutZone) => ({
    minX: Math.round(z.xMm * 1000),
    minY: Math.round(z.yMm * 1000),
    maxX: Math.round((z.xMm + z.widthMm) * 1000),
    maxY: Math.round((z.yMm + z.heightMm) * 1000)
  });
  const slabHits = (asm: ReturnType<typeof buildMechanicalAssemblyIR>) =>
    asm.collisions
      .filter((c) => c.bodyAId === 'shield-pcb')
      .map((c) => asm.bodies.find((b) => b.id === c.bodyBId)?.label || c.bodyBId);

  beforeEach(() => {
    setActiveBoard('kcomp-v2');
  });

  it('seats the WH148 pot on the Eagle P1_P pads with the M7 bushing and shaft over the south edge', () => {
    expect(potBodies.length).toBe(8);
    const byLabel = (s: string): Body3dPrimitive => potBodies.find((p) => (p.label || '').includes(s))!;

    // P1_P (3RP/1610N): pads x 51.515 / 56.515 / 61.515 mm, pad row y 93.73 mm; the carrier stands on the PCB
    const carrier = byLabel('Carrier Board');
    if (carrier.shape !== 'box') throw new Error('carrier must be a box');
    expect(carrier.zUm).toBe(0);
    expect(carrier.xUm).toBeLessThanOrEqual(51515 - 1000);
    expect(carrier.xUm + carrier.widthUm).toBeGreaterThanOrEqual(61515 + 1000);
    expect(carrier.yUm).toBeLessThanOrEqual(93730);
    expect(carrier.yUm + carrier.depthUm).toBeGreaterThanOrEqual(93730);

    // Every round part shares the shaft axis through pad 2 (wiper), lying along Y, 12.6 mm above the base top
    const round = potBodies.filter((p) => p.shape === 'cylinder');
    expect(round.length).toBe(6);
    for (const p of round) {
      if (p.shape !== 'cylinder') continue;
      expect(p.axis, p.label).toBe('y');
      expect(p.xUm, p.label).toBe(56515);
      expect(p.zUm + p.diameterUm / 2, p.label).toBe(12600);
    }

    // Mounting face 3.8 mm in front of the lug row (y 97.53 mm); bushing and shaft cross the south edge (100.08 mm)
    const bushing = byLabel('Threaded Bushing');
    const shaft = byLabel('Knurled Shaft');
    if (bushing.shape !== 'cylinder' || shaft.shape !== 'cylinder') throw new Error('bushing/shaft must be cylinders');
    expect(bushing.yUm - bushing.heightUm / 2).toBe(97530);
    expect(bushing.yUm + bushing.heightUm / 2).toBeGreaterThan(100080);
    expect(shaft.yUm + shaft.heightUm / 2).toBeGreaterThan(110000);

    // Anti-rotation tab west of the bushing (Eagle tPlace x 48.165-49.265 mm, tip y 99.43 mm)
    const tab = byLabel('Anti-Rotation Tab');
    if (tab.shape !== 'box') throw new Error('tab must be a box');
    expect(tab.xUm + tab.widthUm / 2).toBe(48715);
    expect(tab.yUm + tab.depthUm).toBe(99430);

    // Keep-out POTENTIOMETER encloses every pot body; the enclosure port is centred on the shaft
    const ko = mech.keepOutZones!.find((z) => z.id === 'POTENTIOMETER')!;
    const r = zoneRect(ko);
    const asm = buildMechanicalAssemblyIR(board, createShieldFromBoard(board));
    for (const b of asm.bodies.filter((x) => x.label.startsWith('Potentiometer'))) {
      expect(b.aabbUm.minX >= r.minX && b.aabbUm.maxX <= r.maxX, `${b.label} X inside keep-out`).toBe(true);
      expect(b.aabbUm.minY >= r.minY && b.aabbUm.maxY <= r.maxY, `${b.label} Y inside keep-out`).toBe(true);
      expect(b.aabbUm.maxZ).toBeLessThanOrEqual((ko.componentHeightMm ?? 0) * 1000);
    }
    const port = mech.enclosureFeatures!.find((f) => f.id === 'ENC_POT')!;
    expect(port.accessFace).toBe('south');
    expect(port.xUm + port.widthUm / 2).toBe(56515);
    expect(port.zUm + port.heightUm / 2).toBe(12600);
  });

  it('keeps the onboard pot bodies identical to the catalog potentiometer module (upright transform)', () => {
    const pm = CATALOG.components.find((c) => c.id === 'potentiometer')!.shieldBridge!.physicalMm!;
    const AX = 56515; // P1_P pad 2
    const T = Math.round(pm.thicknessMm * 1000);
    const Y0 = 93730 + T / 2; // carrier front face, lugs in the carrier mid-plane
    const H2 = Math.round((pm.heightMm * 1000) / 2); // carrier bottom edge on the base PCB
    const expected: Body3dPrimitive[] = [
      {
        shape: 'box',
        xUm: AX - Math.round((pm.widthMm * 1000) / 2),
        yUm: Y0 - T,
        zUm: 0,
        widthUm: Math.round(pm.widthMm * 1000),
        depthUm: T,
        heightUm: 2 * H2,
        label: 'Potentiometer WH148 Pertinax Carrier Board',
        ...(pm.pcbColorHex ? { colorHex: pm.pcbColorHex } : {})
      }
    ];
    for (const p of pm.topBodies3d || []) {
      const label = `Potentiometer ${p.label}`;
      if (p.shape === 'box') {
        expected.push({ shape: 'box', xUm: AX + p.xUm, yUm: Y0 + p.zUm, zUm: H2 - (p.yUm + p.depthUm), widthUm: p.widthUm, depthUm: p.heightUm, heightUm: p.depthUm, label, colorHex: p.colorHex });
      } else {
        expect(p.axis ?? 'z').toBe('z');
        expected.push({
          shape: 'cylinder',
          xUm: AX + p.xUm,
          yUm: Y0 + p.zUm + p.heightUm / 2,
          zUm: H2 - p.yUm - p.diameterUm / 2,
          diameterUm: p.diameterUm,
          heightUm: p.heightUm,
          axis: 'y',
          ...(p.sides ? { sides: p.sides } : {}),
          label,
          colorHex: p.colorHex
        });
      }
    }
    expect(potBodies).toEqual(expected);
  });

  it('reports no shield-slab collision for any K-Comp V2 preset, but flags tall parts under a plain full-size slab', () => {
    const combos: Array<Record<string, boolean> | undefined> = [
      undefined,
      { onboard_distance: true, onboard_wireless: true },
      { onboard_distance: false, onboard_wireless: false }
    ];
    for (const preset of mech.shieldPresets || []) {
      const doc = createShieldFromBoard(board, preset.id);
      for (const combo of combos) {
        expect(slabHits(buildMechanicalAssemblyIR(board, doc, combo)), `${preset.id} ${JSON.stringify(combo)}`).toEqual([]);
      }
    }
    // Same result through the editable auto-cutout path ("Fit to Baseboard")
    const base = createShieldFromBoard(board);
    const auto = rebuildShieldOutlineFromRect(base, board, computeFullBoardOutlineRectUm(base, board));
    expect(slabHits(buildMechanicalAssemblyIR(board, auto))).toEqual([]);

    // Negative: a plain 135 x 100 mm slab without cutouts must hit the pot, the joystick and the HC-SR04
    const plain = {
      ...base,
      outline: {
        ...base.outline,
        polygon: [
          { xUm: 0, yUm: 0 },
          { xUm: 135000, yUm: 0 },
          { xUm: 135000, yUm: 100000 },
          { xUm: 0, yUm: 100000 }
        ],
        cutouts: []
      }
    };
    const plainAsm = buildMechanicalAssemblyIR(board, plain);
    const hits = slabHits(plainAsm);
    expect(hits.some((l) => l.startsWith('Potentiometer'))).toBe(true);
    expect(hits.some((l) => l.startsWith('Joystick'))).toBe(true);
    expect(hits).toContain('HC-SR04 PCB');
    expect(plainAsm.collisions.filter((c) => c.bodyAId === 'shield-pcb').every((c) => c.severity === 'error')).toBe(true);
    // Pluggable onboard bodies follow the Hardware toggle
    expect(slabHits(buildMechanicalAssemblyIR(board, plain, { onboard_distance: false }))).not.toContain('HC-SR04 PCB');
  });

  it('keeps every K-Comp V2 keep-out height in step with the 3D bodies inside the zone', () => {
    // Explicit, documented exceptions until the field measurements are in:
    const PENDING: Readonly<Record<string, string>> = {
      ELECTROLYTIC_CAPS: 'M10: caps modelled at the nominal 11 mm; zone kept below the 10.5 mm auto-cutout threshold',
      WIRELESS_SLOT: 'HC-05 / ESP-01 module bodies not modelled yet (only the socket)'
    };
    const asm = buildMechanicalAssemblyIR(board, createShieldFromBoard(board));
    const baseBodies = asm.bodies.filter((b) => b.owner === 'base-board');
    for (const z of mech.keepOutZones || []) {
      if (z.componentHeightMm === undefined || PENDING[z.id]) continue;
      const r = zoneRect(z);
      let maxTopUm = 0;
      for (const b of baseBodies) {
        const ox = Math.min(b.aabbUm.maxX, r.maxX) - Math.max(b.aabbUm.minX, r.minX);
        const oy = Math.min(b.aabbUm.maxY, r.maxY) - Math.max(b.aabbUm.minY, r.minY);
        if (ox > 100 && oy > 100) maxTopUm = Math.max(maxTopUm, b.aabbUm.maxZ);
      }
      const hUm = z.componentHeightMm * 1000;
      expect(maxTopUm, `${z.id} has 3D bodies`).toBeGreaterThan(0);
      expect(hUm, `${z.id} componentHeightMm >= tallest body`).toBeGreaterThanOrEqual(maxTopUm);
      expect(hUm - maxTopUm, `${z.id} componentHeightMm within 1 mm of the tallest body`).toBeLessThanOrEqual(1000);
    }
  });

  it('keeps the full-cutout preset manufacturable (webs, header margin, mounting holes, real cutout state)', () => {
    const preset = mech.shieldPresets!.find((p) => p.id === 'full-cutout')!;
    const doc = createShieldFromBoard(board, 'full-cutout');
    const inMaterial = (x: number, y: number) => pointInBoardUm(Math.round(x), Math.round(y), doc.outline);
    const ring = (minX: number, minY: number, maxX: number, maxY: number, stepUm = 250): Array<[number, number]> => {
      const pts: Array<[number, number]> = [];
      for (let x = minX; x <= maxX; x += stepUm) pts.push([x, minY], [x, maxY]);
      for (let y = minY; y <= maxY; y += stepUm) pts.push([minX, y], [maxX, y]);
      return pts;
    };

    // 1. Cutouts sit inside the outline with >= 1 mm web to every edge/notch and >= 1.5 mm between each other
    const boxes = (preset.cutoutsMm || []).map((c) => {
      const xs = c.polygonMm.map((p) => p[0] * 1000);
      const ys = c.polygonMm.map((p) => p[1] * 1000);
      return { id: c.id, minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
    });
    for (const b of boxes) {
      for (const [x, y] of ring(b.minX - 1000, b.minY - 1000, b.maxX + 1000, b.maxY + 1000)) {
        expect(inMaterial(x, y), `${b.id} web at (${x}, ${y})`).toBe(true);
      }
    }
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        const gap = Math.max(b.minX - a.maxX, a.minX - b.maxX, b.minY - a.maxY, a.minY - b.maxY);
        expect(gap, `${a.id} <-> ${b.id} web`).toBeGreaterThanOrEqual(1500);
      }
    }

    // 2. Mating header courtyards keep the same 1.4 mm material margin as the auto-cutout header protection
    for (const h of doc.parts.filter((p) => p.role === 'base-header')) {
      const cb = getPartCourtyardBoundsUm(h, getFootprintDef(h.footprintId));
      for (const [x, y] of ring(cb.minX - 1400, cb.minY - 1400, cb.maxX + 1400, cb.maxY + 1400)) {
        expect(inMaterial(x, y), `${h.refDes} margin at (${x}, ${y})`).toBe(true);
      }
    }

    // 3. All six board mounting holes are synced and keep their keep-out ring in material
    const mhs = doc.parts.filter((p) => p.role === 'mounting-hole' && p.locked).map((p) => p.refDes).sort();
    expect(mhs).toEqual(['MH1', 'MH2', 'MH3', 'MH4', 'MH5', 'MH6']);
    for (const h of mech.mountingHoles) {
      const rUm = ((h.keepOutDiamMm ?? h.drillMm * 2) * 1000) / 2;
      const cx = h.xMm * 1000;
      const cy = h.yMm * 1000;
      for (const [dx, dy] of [[rUm, 0], [-rUm, 0], [0, rUm], [0, -rUm]]) {
        expect(inMaterial(cx + dx, cy + dy), `${h.id} keep-out ring`).toBe(true);
      }
    }

    // 4. Outline inspector reports the real preset geometry (the overlay deliberately covers the breadboard)
    const zones = Object.fromEntries(listOverlappingCutoutZones(doc, board).map((z) => [z.id, z.cutoutActive]));
    expect(zones.POTENTIOMETER).toBe(true);
    expect(zones.JOYSTICK).toBe(true);
    expect(zones.WIRELESS_SLOT).toBe(true);
    expect(zones.BUZZER_ULTRASONIC).toBe(true);
    expect(zones.BREADBOARD).toBe(false);
    // ...while the editable auto-cutout outline keeps reporting the auto-cutout intent
    const auto = rebuildShieldOutlineFromRect(doc, board, computeFullBoardOutlineRectUm(doc, board));
    expect(listOverlappingCutoutZones(auto, board).find((z) => z.id === 'BREADBOARD')?.cutoutActive).toBe(true);
  });

  it('auto-places synced modules outside keep-outs of kind "all" (copper + mechanical)', () => {
    const placedMinY = (kind: MechanicalKeepOutZone['kind']): number => {
      const zone: MechanicalKeepOutZone = { id: 'TEST_ZONE', reason: 'Synthetic keep-out', xMm: 0, yMm: 0, widthMm: 135, heightMm: 20, side: 'both', kind };
      const clone: BoardProfile = { ...board, mechanical: { ...mech, keepOutZones: [zone] } };
      const synced = syncHardwareAndCircuitToShield({
        board: clone,
        catalog: CATALOG,
        activeModules: [
          { instanceId: 'inst_pot_ko', compId: 'potentiometer', i2cHeader: 'H1', pinMap: { VCC: '5V', SIG: 'A3', GND: 'GND' }, customPos: null, rotation: 0 }
        ],
        circuit: null
      });
      const part = synced.doc.parts.find((p) => p.sourceModuleCompId === 'potentiometer')!;
      return getPartCourtyardBoundsUm(part, getFootprintDef(part.footprintId)).minY;
    };
    // Pure access zones may be covered by shield parts; "all" zones (e.g. WIRELESS_SLOT) must stay free
    expect(placedMinY('access')).toBeLessThan(20000);
    expect(placedMinY('all')).toBeGreaterThanOrEqual(20000);
  });

  it('auto-places synced modules on real PCB material only (never into preset notches or cutout windows, #103)', () => {
    const existingShield = createShieldFromBoard(board, 'full-cutout');
    // Ten upright pots (17.4 x 25.0 mm courtyards incl. the WH148 rear cover) overflow the first rows, so the scan crosses every notch & window
    const activeModules = Array.from({ length: 10 }, (_, i) => ({
      instanceId: `inst_pot_mat_${i}`,
      compId: 'potentiometer',
      i2cHeader: 'H1',
      pinMap: { VCC: '5V', SIG: 'A3', GND: 'GND' },
      customPos: null,
      rotation: 0
    }));
    const synced = syncHardwareAndCircuitToShield({ board, catalog: CATALOG, activeModules, circuit: null, existingShield });
    const placed = synced.doc.parts.filter((p) => p.sourceModuleCompId === 'potentiometer');
    expect(placed.length).toBe(10);
    for (const part of placed) {
      const cb = getPartCourtyardBoundsUm(part, getFootprintDef(part.footprintId));
      for (let x = cb.minX; x <= cb.maxX; x += 500) {
        for (let y = cb.minY; y <= cb.maxY; y += 500) {
          expect(pointInBoardUm(x, y, synced.doc.outline), `${part.refDes} courtyard (${x}, ${y}) on PCB material`).toBe(true);
        }
      }
    }

    // Board full: the centre fallback stays where it was on material, but moves off a cutout window
    const area = createPlacementArea(existingShield.outline, []);
    const everywhere = [{ minX: -1e6, minY: -1e6, maxX: 1e6, maxY: 1e6 }];
    const grown = (s: { xUm: number; yUm: number }) => ({ minX: s.xUm - 4000, minY: s.yUm - 3000, maxX: s.xUm + 4000, maxY: s.yUm + 3000 }); // default 6 x 4 mm courtyard + 1 mm
    expect(findCollisionFreeSpot(area, undefined, everywhere, 1)).toEqual({ xUm: 67310, yUm: 49530 });
    const centre12 = { xUm: 62230, yUm: 64770 }; // fallback #12 would sit in CUTOUT_WIRELESS
    expect(area.fitsMaterial(grown(centre12))).toBe(false);
    const moved = findCollisionFreeSpot(area, undefined, everywhere, 12);
    expect(moved).not.toEqual(centre12);
    expect(area.fitsMaterial(grown(moved))).toBe(true);
    expect(Math.hypot(moved.xUm - centre12.xUm, moved.yUm - centre12.yUm)).toBeLessThan(10000);
  });
});
