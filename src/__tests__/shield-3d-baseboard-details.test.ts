// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Deterministic Tests for #114: Render-Only Baseboard Detail Models (AABB Containment, Unchanged Assembly IR, Draw-Call Budget)
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { BOARDS } from '../boards';
import { computeResistorColorBands } from '../core/circuit';
import { buildMechanicalAssemblyIR, createShieldFromBoard } from '../core/shield';
import type { BoardProfile, MechanicalAssemblyIR } from '../types';
import { buildBaseboardDetailParts } from '../workspaces/views/shield/viewer3d/base-details';
import {
  type BaseboardInstanceData,
  buildBaseboardBodiesGroup,
  disposeObjectTree,
  getDetailGeometry,
  getDetailMaterial,
  isSharedResource
} from '../workspaces/views/shield/viewer3d/base-instancing';
import { useBoard } from './helpers/project-state';

const BOARD_IDS = ['kcomp-v2', 'esp32-s3-devkit'] as const;
/** Max. InstancedMeshes (= colour-pass draw calls) of the baseboard bodies; before #114 one mesh per primitive. */
const DRAW_CALL_BUDGET: Readonly<Record<(typeof BOARD_IDS)[number], number>> = { 'kcomp-v2': 40, 'esp32-s3-devkit': 10 };

function assemblyFor(board: BoardProfile): MechanicalAssemblyIR {
  useBoard(board.id);
  return buildMechanicalAssemblyIR(board, createShieldFromBoard(board));
}

function centreOf(asm: MechanicalAssemblyIR): { cx: number; cy: number } {
  const b = asm.overallBoundsUm;
  return { cx: (b.minX + b.maxX) / 2000, cy: (b.minY + b.maxY) / 2000 };
}

function partsOf(asm: MechanicalAssemblyIR, labelPart: string) {
  const body = asm.bodies.find((b) => b.owner === 'base-board' && b.label.includes(labelPart));
  expect(body, labelPart).toBeDefined();
  return buildBaseboardDetailParts(asm, new Set()).filter((p) => p.bodyId === body!.id);
}

afterEach(() => useBoard('kcomp-v2'));

describe('#114 baseboard detail models', () => {
  for (const id of BOARD_IDS) {
    const board = BOARDS[id];

    it(`${id}: assembly IR keeps every base primitive unchanged (ids, order, geometry) and is not mutated by rendering`, () => {
      const asm = assemblyFor(board);
      const prims = board.mechanical?.baseBoardBody3d || [];
      const baseLayer = asm.layers.find((l) => l.id === 'base-board')!;
      const baseZTopUm = baseLayer.zBottomUm + baseLayer.thicknessUm;
      const baseBodies = asm.bodies.filter((b) => b.owner === 'base-board');
      expect(baseBodies.length).toBe(prims.length);
      baseBodies.forEach((body, idx) => {
        expect(body.id).toBe(`base_body_${idx}`);
        expect(body.primitives).toEqual([{ ...prims[idx], zUm: baseZTopUm + prims[idx].zUm }]);
      });
      const snapshot = JSON.stringify(asm);
      const { cx, cy } = centreOf(asm);
      buildBaseboardBodiesGroup(asm, cx, cy, new Set());
      expect(JSON.stringify(asm)).toBe(snapshot);
    });

    it(`${id}: every rendered detail instance stays inside the AABB of its primitive`, () => {
      const asm = assemblyFor(board);
      const { cx, cy } = centreOf(asm);
      const group = buildBaseboardBodiesGroup(asm, cx, cy, new Set());
      const aabbById = new Map(asm.bodies.map((b) => [b.id, b.aabbUm]));
      const covered = new Set<string>();
      const m = new THREE.Matrix4();
      const eps = 1e-3;
      let instances = 0;
      for (const child of group.children) {
        const mesh = child as THREE.InstancedMesh;
        expect(mesh.isInstancedMesh).toBe(true);
        const data = mesh.userData.baseboard as BaseboardInstanceData;
        expect(data.bodyIds.length).toBe(mesh.count);
        const geoBox = mesh.geometry.boundingBox!.clone();
        for (let i = 0; i < mesh.count; i++) {
          mesh.getMatrixAt(i, m);
          const box = geoBox.clone().applyMatrix4(m);
          const a = aabbById.get(data.bodyIds[i])!;
          // Viewer frame: X = board x, Y = up (board z), Z = board y; centred on cx/cy
          const label = `${mesh.name} → ${data.bodyIds[i]}`;
          expect(box.min.x, label).toBeGreaterThanOrEqual(a.minX / 1000 - cx - eps);
          expect(box.max.x, label).toBeLessThanOrEqual(a.maxX / 1000 - cx + eps);
          expect(box.min.y, label).toBeGreaterThanOrEqual(a.minZ / 1000 - eps);
          expect(box.max.y, label).toBeLessThanOrEqual(a.maxZ / 1000 + eps);
          expect(box.min.z, label).toBeGreaterThanOrEqual(a.minY / 1000 - cy - eps);
          expect(box.max.z, label).toBeLessThanOrEqual(a.maxY / 1000 - cy + eps);
          covered.add(data.bodyIds[i]);
          instances++;
        }
      }
      // Every base body is rendered, and with more parts than primitives (the details)
      expect(covered.size).toBe(asm.bodies.filter((b) => b.owner === 'base-board').length);
      expect(instances).toBeGreaterThan(covered.size);
    });

    it(`${id}: stays within the draw-call budget (one InstancedMesh per geometry × material)`, () => {
      const asm = assemblyFor(board);
      const { cx, cy } = centreOf(asm);
      const group = buildBaseboardBodiesGroup(asm, cx, cy, new Set());
      const meshes = group.children as THREE.InstancedMesh[];
      const shadowCasters = meshes.filter((mm) => mm.castShadow).length;
      expect(meshes.length).toBeLessThanOrEqual(DRAW_CALL_BUDGET[id]);
      expect(shadowCasters).toBeLessThanOrEqual(meshes.length);
      if (id === 'kcomp-v2') {
        // Before #114: 245 meshes, all casting shadows (490 draw calls incl. shadow pass)
        expect(meshes.length + shadowCasters).toBeLessThanOrEqual(2 * DRAW_CALL_BUDGET[id]);
        expect(meshes.length + shadowCasters).toBeLessThan(490 / 6);
      }
    });
  }

  it('paints the 5 metal-film colour bands from the label value (R16_Z 220R → red red black black brown)', () => {
    const asm = assemblyFor(BOARDS['kcomp-v2']);
    const parts = partsOf(asm, 'R16_Z (220R) Resistor');
    const expected = computeResistorColorBands(220, 1).bands.map((b) => `plastic:${b.hex.toLowerCase()}`);
    const bandMats = parts.filter((p) => !p.shadow).map((p) => p.mat);
    expect(bandMats).toEqual(expected);
    expect(parts.filter((p) => p.shadow).length).toBe(3); // two end caps + slim middle

    // Rendered: bands share one finish bucket, their colour travels per instance
    const { cx, cy } = centreOf(asm);
    const group = buildBaseboardBodiesGroup(asm, cx, cy, new Set());
    const bodyId = parts[0].bodyId;
    const bucket = group.children.find((ch) => ch.name === 'cyl16|plastic:#ffffff') as THREE.InstancedMesh;
    const data = bucket.userData.baseboard as BaseboardInstanceData;
    const c = new THREE.Color();
    const rendered = data.bodyIds.flatMap((bid, i) => (bid === bodyId ? [`plastic:#${bucket.getColorAt(i, c).getHexString()}`] : []));
    expect(rendered).toEqual(expected);
  });

  it('models LEDs with legs, collar, body and dome, and puts the diode cathode ring on the Pin K side', () => {
    const asm = assemblyFor(BOARDS['kcomp-v2']);
    const led = partsOf(asm, 'User LED 5mm');
    expect(led.some((p) => p.geo === 'dome' && p.mat === 'led:#ef4444')).toBe(true);
    expect(led.filter((p) => p.mat.startsWith('led:')).length).toBe(3);

    const diodeBody = asm.bodies.find((b) => b.label === 'D1_Z 1N4148 Diode')!;
    const pinK = asm.bodies.find((b) => b.label === 'D1_Z Pin K')!;
    const ring = partsOf(asm, 'D1_Z 1N4148 Diode').find((p) => p.mat === 'plastic:#0f172a')!;
    const ringX = (ring.min[0] + ring.max[0]) / 2;
    const bodyMidX = (diodeBody.aabbUm.minX + diodeBody.aabbUm.maxX) / 2000;
    const pinKX = (pinK.aabbUm.minX + pinK.aabbUm.maxX) / 2000;
    expect(Math.sign(ringX - bodyMidX)).toBe(Math.sign(pinKX - bodyMidX));
  });

  it('gives DIP ICs one leg per pin, the breadboard its 170 holes and the TO-220 tab its mounting hole', () => {
    const asm = assemblyFor(BOARDS['kcomp-v2']);
    const dip = partsOf(asm, 'ATmega328P DIP-28');
    expect(dip.filter((p) => p.mat === 'metal:#cbd5e1').length).toBe(28 * 2); // tail + shoulder per pin
    const bb = partsOf(asm, 'Mini Breadboard');
    expect(bb.filter((p) => p.mat === 'plastic:#111827').length).toBe(170); // 17 × (5 + 5)
    expect(partsOf(asm, 'LM7805 Heatsink Tab').some((p) => p.geo.startsWith('tab:'))).toBe(true);
  });

  it('matches the K-Comp V2 board: H1–H3 sockets, electrolytic minus and buzzer plus orientation, dark brown 22 pF caps', () => {
    const asm = assemblyFor(BOARDS['kcomp-v2']);
    const mid = (p: { min: readonly number[]; max: readonly number[] }, axis: 0 | 1): number => (p.min[axis] + p.max[axis]) / 2;

    // H1–H3 are female sockets: full-height housing with contact openings, no gold pins
    for (const h of ['H1', 'H2', 'H3']) {
      const parts = partsOf(asm, `${h} I2C Socket`);
      expect(parts.filter((p) => p.mat === 'plastic:#020617')).toHaveLength(4);
      expect(parts.some((p) => p.mat.startsWith('gold:'))).toBe(false);
      expect(Math.max(...parts.map((p) => p.max[2] - p.min[2]))).toBeGreaterThan(8.4);
    }

    // Electrolytics: polarity stripe and minus marks on the +y side (bottom edge in the top view), centred in x
    for (const label of ['C11_S (47µ) Electrolytic Cap', 'C12_S (1µ) Electrolytic Cap', 'C1_A (1µ) Electrolytic Cap', 'C9_S (1µ) Electrolytic Cap']) {
      const body = asm.bodies.find((b) => b.label === label)!;
      const cx = (body.aabbUm.minX + body.aabbUm.maxX) / 2000;
      const cy = (body.aabbUm.minY + body.aabbUm.maxY) / 2000;
      const parts = partsOf(asm, label);
      const stripe = parts.find((p) => p.mat === 'satin:#cbd5e1')!;
      const marks = parts.filter((p) => p.mat === 'plastic:#1e293b');
      expect(marks).toHaveLength(3);
      for (const p of [stripe, ...marks]) {
        expect(p.min[1], label).toBeGreaterThan(cy);
        expect(mid(p, 0)).toBeCloseTo(cx, 3);
      }
    }

    // Buzzer: "+" on the -y side (top edge in the top view), centred in x
    const buzzer = asm.bodies.find((b) => b.label === 'Passive Buzzer AL60P')!;
    const bx = (buzzer.aabbUm.minX + buzzer.aabbUm.maxX) / 2000;
    const by = (buzzer.aabbUm.minY + buzzer.aabbUm.maxY) / 2000;
    const plus = partsOf(asm, 'Passive Buzzer AL60P').filter((p) => p.mat === 'plastic:#e2e8f0');
    expect(plus).toHaveLength(2);
    for (const p of plus) {
      expect(p.max[1]).toBeLessThan(by);
      expect(mid(p, 0)).toBeCloseTo(bx, 3);
    }

    // The two 22 pF load capacitors next to the crystal are dark brown, the 100 nF ones stay amber
    for (const c of ['C6_A (22pF) Ceramic Cap', 'C7_A (22pF) Ceramic Cap']) {
      expect(partsOf(asm, c).every((p) => p.mat === 'satin:#4a2c17')).toBe(true);
    }
    expect(partsOf(asm, 'C5_A (100n) Ceramic Cap').every((p) => p.mat === 'satin:#f59e0b')).toBe(true);
  });

  it('renders a colliding body as its plain primitive in the translucent collision red', () => {
    const asm = assemblyFor(BOARDS['kcomp-v2']);
    const hit = asm.bodies.find((b) => b.label === 'Mini Breadboard')!;
    const parts = buildBaseboardDetailParts(asm, new Set([hit.id])).filter((p) => p.bodyId === hit.id);
    expect(parts).toHaveLength(1);
    expect(parts[0]).toMatchObject({ geo: 'box', mat: 'hit:#ef4444' });
  });

  it('shares cached unit geometries/materials across rebuilds and never disposes them with the scene tree', () => {
    const asm = assemblyFor(BOARDS['kcomp-v2']);
    const { cx, cy } = centreOf(asm);
    const g1 = buildBaseboardBodiesGroup(asm, cx, cy, new Set());
    const g2 = buildBaseboardBodiesGroup(asm, cx, cy, new Set());
    const first = g1.children[0] as THREE.InstancedMesh;
    const twin = g2.children.find((c) => c.name === first.name) as THREE.InstancedMesh;
    expect(twin.geometry).toBe(first.geometry);
    expect(twin.material).toBe(first.material);
    expect(isSharedResource(getDetailGeometry('box'))).toBe(true);
    expect(isSharedResource(getDetailMaterial('metal:#cbd5e1'))).toBe(true);

    const geoSpy = vi.spyOn(first.geometry, 'dispose');
    const matSpy = vi.spyOn(first.material as THREE.Material, 'dispose');
    const meshSpy = vi.spyOn(first, 'dispose');
    const own = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
    const ownGeoSpy = vi.spyOn(own.geometry, 'dispose');
    g1.add(own);
    disposeObjectTree(g1, new Set());
    expect(geoSpy).not.toHaveBeenCalled();
    expect(matSpy).not.toHaveBeenCalled();
    expect(meshSpy).toHaveBeenCalled(); // instance buffers are per build
    expect(ownGeoSpy).toHaveBeenCalled();
  });
});
