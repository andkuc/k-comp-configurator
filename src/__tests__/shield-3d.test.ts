// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Deterministic Tests for Lazy Three.js 3D PCB Mesh Builders & Graceful WebGL Fallback
import { describe, it, expect, beforeEach } from 'vitest';
import { BOARDS, setActiveBoard } from '../boards';
import {
  buildMechanicalAssemblyIR,
  createPlacedPart,
  createShieldFromBoard,
  getFootprintDef
} from '../core/shield';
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
    expect(lowerHeaders.children.length).toBeGreaterThan(10);
    expect(upperPins.children.length).toBe(lowerHeaders.children.length);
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
});
