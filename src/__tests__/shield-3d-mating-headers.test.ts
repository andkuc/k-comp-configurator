// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Deterministic Tests for #115: Datasheet-True Mating Pin Headers in the Shield 3D Viewer (Length, Stack, Instancing)
import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BOARDS } from '../boards';
import { MALE_PIN_HEADER_MM, buildMechanicalAssemblyIR, computeMatingHeaderLayout, createShieldFromBoard, getFootprintDef } from '../core/shield';
import type { BaseboardInstanceData } from '../workspaces/views/shield/viewer3d/base-instancing';
import { buildMatingHeaders } from '../workspaces/views/shield/viewer3d/mating-headers';
import { useBoard } from './helpers/project-state';

const BOARD_IDS = ['kcomp-v2', 'esp32-s3-devkit'] as const;

function setup(id: (typeof BOARD_IDS)[number]) {
  useBoard(id);
  const board = BOARDS[id];
  const doc = createShieldFromBoard(board);
  const asm = buildMechanicalAssemblyIR(board, doc);
  const base = asm.layers.find((l) => l.id === 'base-board')!;
  const shield = asm.layers.find((l) => l.id === 'shield-pcb')!;
  const [lower, upper] = base.zBottomUm <= shield.zBottomUm ? [base, shield] : [shield, base];
  return { board, doc, asm, base, shield, lower, upper };
}

const len = (z: readonly [number, number]): number => z[1] - z[0];

afterEach(() => useBoard('kcomp-v2'));

describe('#115 mating pin headers', () => {
  it('uses the BKL 10120921 datasheet values (A 12.64 = B 6.80 + 2.54 + C 3.30)', () => {
    const h = MALE_PIN_HEADER_MM;
    expect(h.mating + h.insulator + h.solder).toBeCloseTo(12.64, 6);
    expect(h.pin).toBe(0.64);
  });

  it('ESP32-S3-DevKit: male headers down into 8.5 mm sockets give an 11 mm stack (was 8.5 mm)', () => {
    const { asm } = setup('esp32-s3-devkit');
    expect(asm.topology).not.toBe('top-shield');
    expect(asm.stackHeightUm).toBe(11000);
  });

  for (const id of BOARD_IDS) {
    it(`${id}: pin is exactly as long as the datasheet part and sits insulator-first under the upper PCB`, () => {
      const { lower, upper } = setup(id);
      const lay = computeMatingHeaderLayout(lower, upper);
      const lowerTop = (lower.zBottomUm + lower.thicknessUm) / 1000;
      const upperBot = upper.zBottomUm / 1000;
      const upperTop = (upper.zBottomUm + upper.thicknessUm) / 1000;
      expect(len(lay.pin)).toBeCloseTo(12.64, 6);
      expect(lay.insulator).toEqual([upperBot - 2.54, upperBot]);
      expect(lay.pin[1]).toBeCloseTo(upperBot + 3.3, 6); // solder end C through the upper PCB
      expect(lay.pin[1] - upperTop).toBeCloseTo(1.7, 6); // 1.7 mm visible above a 1.6 mm PCB
      expect(lay.pin[0]).toBeCloseTo(upperBot - 2.54 - 6.8, 6); // mating end B below the insulator
      expect(lay.pin[0]).toBeGreaterThan(lowerTop + 0.5); // tip stays inside the socket, above the lower PCB
      expect(lay.socket).toEqual([lowerTop, upperBot - 2.54]); // socket fills the rest of the gap (8.46 mm)
      expect(len(lay.socket)).toBeCloseTo(8.46, 6);
    });

    it(`${id}: renders sockets and pins instanced (5 draw calls) with one instance per pad and element`, () => {
      const { doc, base, shield } = setup(id);
      const pads = doc.parts
        .filter((p) => p.role === 'base-header')
        .reduce((n, p) => n + (getFootprintDef(p.footprintId)?.pads.length || 0), 0);
      expect(pads).toBeGreaterThan(20);
      const { lowerHeaders, upperPins } = buildMatingHeaders(doc, base, shield, 0, 0);
      expect(lowerHeaders.children.length + upperPins.children.length).toBe(5);
      for (const g of [lowerHeaders, upperPins]) {
        for (const c of g.children) {
          const mesh = c as THREE.InstancedMesh;
          expect(mesh.isInstancedMesh).toBe(true);
          expect(mesh.count).toBe(pads);
          expect((mesh.userData.baseboard as BaseboardInstanceData).bodyIds.every((b) => b.startsWith('base-header:'))).toBe(true);
        }
      }
      // Rendered pin column matches the layout (viewer Y = assembly z)
      const pinMesh = upperPins.children.find((c) => c.name === 'box|gold:#ffffff') as THREE.InstancedMesh;
      const m = new THREE.Matrix4();
      pinMesh.getMatrixAt(0, m);
      const box = pinMesh.geometry.boundingBox!.clone().applyMatrix4(m);
      expect(box.max.y - box.min.y).toBeCloseTo(12.64, 6);
      expect(box.max.x - box.min.x).toBeCloseTo(0.64, 6);
    });
  }

  it('clamps the pin tip above the lower PCB for a low stack and keeps a thin insulator', () => {
    const lower = { id: 'shield-pcb', zBottomUm: -1600, thicknessUm: 1600 } as never;
    const upper = { id: 'base-board', zBottomUm: 6000, thicknessUm: 1600 } as never;
    const lay = computeMatingHeaderLayout(lower, upper);
    expect(lay.pin[0]).toBeCloseTo(0.5, 6);
    expect(len(lay.insulator)).toBeCloseTo(2.54, 6);
    expect(len(lay.socket)).toBeCloseTo(6 - 2.54, 6);
  });
});
