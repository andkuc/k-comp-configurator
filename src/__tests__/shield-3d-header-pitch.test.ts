// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Deterministic Tests for #117: Per-Module Header Pitch (2.54 / 2.0 mm Datasheet Parts), No Overlapping Header Bodies
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { BOARDS } from '../boards';
import { CATALOG, validateModuleJson } from '../catalog';
import { syncHardwareAndCircuitToShield } from '../core/circuit';
import {
  HEADER_SERIES_2_00,
  HEADER_SERIES_2_54,
  ensurePhysicalModuleFootprint,
  getFootprintDef,
  moduleHeaderSeries,
  modulePcbBottomMm,
  moduleSocketHeightMm
} from '../core/shield';
import type { ComponentDef, FootprintDef, PlacedShieldPart, ShieldModuleMountMode } from '../types';
import { buildSyncedModule3D } from '../workspaces/views/shield/viewer3d/module-meshes';

const TOP = 12.6;
const BOT = 11.0;
const T = TOP - BOT;
const EPS = 1e-4;

function defOf(id: string): ComponentDef {
  return CATALOG.components.find((c) => c.id === id)!;
}

/** HLK-LD2450 synced in the given mode (second sync pass, own footprint per mode), moved to the origin. */
function syncedLd2450(mode: ShieldModuleMountMode): { part: PlacedShieldPart; fp: FootprintDef } {
  const input = {
    board: BOARDS['kcomp-v2'],
    catalog: CATALOG,
    activeModules: [
      { instanceId: 'inst_ld2450', compId: 'ld2450', i2cHeader: 'H1' as const, pinMap: { '5V': '5V', GND: 'GND', TX: 'D6', RX: 'D7' }, customPos: null, rotation: 0 }
    ],
    circuit: null
  };
  const first = syncHardwareAndCircuitToShield(input).doc;
  const patched = { ...first, parts: first.parts.map((p) => (p.sourceModuleCompId === 'ld2450' ? { ...p, moduleBridgeMode: mode } : p)) };
  const base = syncHardwareAndCircuitToShield({ ...input, existingShield: patched }).doc.parts.find((p) => p.sourceModuleCompId === 'ld2450')!;
  expect(base.moduleBridgeMode).toBe(mode);
  return { part: { ...base, xUm: 0, yUm: 0, rotationDeg: 0, side: 'top' }, fp: getFootprintDef(base.footprintId)! };
}

interface Inst {
  readonly bucket: string;
  /** AABB in the module group frame (viewer axes: y up from the Shield top, z = board y). */
  readonly box: THREE.Box3;
  readonly size: THREE.Vector3;
  readonly up: THREE.Vector3;
}

function instances(grp: THREE.Group): Inst[] {
  const out: Inst[] = [];
  const m = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  for (const c of grp.children) {
    const mesh = c as THREE.InstancedMesh;
    if (!mesh.isInstancedMesh) continue;
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      m.decompose(pos, q, sc);
      const box = mesh.geometry.boundingBox!.clone().applyMatrix4(m);
      out.push({ bucket: mesh.name, box, size: box.getSize(new THREE.Vector3()), up: new THREE.Vector3(0, 1, 0).applyQuaternion(q) });
    }
  }
  return out;
}

const plastic = (list: Inst[]): Inst[] => list.filter((i) => i.bucket === 'box|plastic:#ffffff');
const gold = (list: Inst[]): Inst[] => list.filter((i) => i.bucket === 'box|gold:#ffffff');
const cones = (list: Inst[]): Inst[] => list.filter((i) => i.bucket === 'cone|metal:#ffffff');

function expectRange(i: Inst, expected: [number, number], label: string): void {
  expect(i.box.min.y, `${label} bottom`).toBeCloseTo(expected[0], 4);
  expect(i.box.max.y, `${label} top`).toBeCloseTo(expected[1], 4);
}

function expectSquare(i: Inst, widthMm: number, label: string): void {
  expect(i.size.x, `${label} width`).toBeCloseTo(widthMm, 4);
  expect(i.size.z, `${label} depth`).toBeCloseTo(widthMm, 4);
}

/** Overlap depth of two AABBs (mm): positive only when they share a volume, ≤ 0 when apart or merely touching. */
function overlapMm(a: THREE.Box3, b: THREE.Box3): number {
  return Math.min(
    Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x),
    Math.min(a.max.y, b.max.y) - Math.max(a.min.y, b.min.y),
    Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z)
  );
}

function pcbBox(grp: THREE.Group): THREE.Box3 {
  const pcb = grp.children.find((c) => c instanceof THREE.Mesh && c.geometry instanceof THREE.ExtrudeGeometry)!;
  grp.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(pcb).translate(new THREE.Vector3(0, -TOP, 0));
}

describe('#117 Shield module header pitch', () => {
  it('picks the header family per module: 2.54 mm by default, the 2.0 mm datasheet parts for the HLK-LD2450', () => {
    const s = HEADER_SERIES_2_00;
    expect(s.pitchMm).toBe(2);
    expect(s.socket).toEqual({ height: 4.3, body: 2.0, tail: 0.5 }); // Würth 62000821821
    expect(s.male).toEqual({ insulator: 2.0, mating: 4.0, solder: 0, pin: 0.5, body: 2.0, smd: true }); // Hi-Link LD2450 manual p. 8
    for (const series of [HEADER_SERIES_2_54, HEADER_SERIES_2_00]) {
      expect(series.socket.body, `${series.pitchMm} mm socket body fits the pitch`).toBeLessThanOrEqual(series.pitchMm);
      expect(series.male.body, `${series.pitchMm} mm insulator fits the pitch`).toBeLessThanOrEqual(series.pitchMm);
    }
    const ld = defOf('ld2450').shieldBridge!.physicalMm!;
    expect(ld.headerPitchMm).toBe(2);
    expect(moduleHeaderSeries(ld)).toBe(HEADER_SERIES_2_00);
    expect(moduleHeaderSeries(defOf('bmp280').shieldBridge!.physicalMm)).toBe(HEADER_SERIES_2_54);
    expect(moduleHeaderSeries(undefined)).toBe(HEADER_SERIES_2_54);
    expect(CATALOG.components.filter((c) => c.shieldBridge?.physicalMm?.headerPitchMm === 2).map((c) => c.id)).toEqual(['ld2450']);
    // Socket height defaults to the family socket; the PCB sits on socket + insulator
    expect(moduleSocketHeightMm({ ...ld, standoffHeightMm: undefined }, false)).toBe(4.3);
    expect(moduleSocketHeightMm(ld, false)).toBe(4.3);
    expect(modulePcbBottomMm(ld, false)).toBeCloseTo(6.3, 6);
    expect(modulePcbBottomMm(ld, true)).toBeCloseTo(2.0, 6);
    // Envelope: 6.3 + 1.6 mm PCB + 1.1 mm regulator (tallest top body); 13.74 mm on the 2.54 mm stack before #117
    expect(ld.maxHeightMm).toBeCloseTo(6.3 + 1.6 + 1.1, 6);
  });

  it('never overlaps two socket or insulator bodies of one module (all catalog modules, socket and direct solder)', () => {
    const template = syncedLd2450('socket-on-shield').part;
    let checked = 0;
    for (const def of CATALOG.components) {
      const pm = def.shieldBridge?.physicalMm;
      if (!pm?.pins?.length) continue;
      for (const mode of ['socket-on-shield', 'solder-on-shield'] as const) {
        const fp = ensurePhysicalModuleFootprint(def, pm, mode === 'solder-on-shield');
        const part = { ...template, sourceModuleCompId: def.id, moduleBridgeMode: mode };
        const bodies = plastic(instances(buildSyncedModule3D(part, fp, def, null, TOP, BOT, 0, 0, false)));
        let worst = { d: -Infinity, i: -1, j: -1 };
        for (let i = 0; i < bodies.length; i++) {
          for (let j = i + 1; j < bodies.length; j++) {
            const d = overlapMm(bodies[i].box, bodies[j].box);
            if (d > worst.d) worst = { d, i, j };
          }
        }
        expect(worst.d, `${def.id} ${mode}: bodies ${worst.i} and ${worst.j} overlap`).toBeLessThanOrEqual(EPS);
        checked++;
      }
    }
    expect(checked).toBe(2 * 34);
  });

  it('LD2450 socket mode: Würth 4.3 mm socket, 2.0 mm SMD insulator, PCB at 6.3 mm, no lead or fillet on the antenna side', () => {
    const { part, fp } = syncedLd2450('socket-on-shield');
    expect(fp.pads).toHaveLength(8);
    expect(fp.body3d[0]).toMatchObject({ shape: 'box', zUm: 6300, heightUm: 1600 });
    const grp = buildSyncedModule3D(part, fp, defOf('ld2450'), null, TOP, BOT, 0, 0, false);
    const list = instances(grp);
    const plas = plastic(list).sort((a, b) => a.box.min.y - b.box.min.y);
    expect(plas).toHaveLength(16);
    for (const s of plas.slice(0, 8)) {
      expectRange(s, [0, 4.3], 'socket');
      expectSquare(s, 2.0, 'socket');
    }
    for (const s of plas.slice(8)) {
      expectRange(s, [4.3, 6.3], 'insulator');
      expectSquare(s, 2.0, 'insulator');
    }
    const pins = gold(list).filter((g) => g.box.min.y > 0);
    const tails = gold(list).filter((g) => g.box.max.y < EPS);
    expect(pins).toHaveLength(8);
    expect(tails).toHaveLength(8);
    for (const p of pins) {
      // 4.0 mm mating end into the 4.3 mm socket, tip kept 0.5 mm above the Shield; the SMD pin ends on the PCB bottom
      expectRange(p, [0.5, 6.3], 'pin');
      expectSquare(p, 0.5, 'pin');
    }
    for (const t of tails) {
      expectRange(t, [-T - 0.9, 0], 'socket tail');
      expectSquare(t, 0.5, 'socket tail');
    }
    expect(cones(list), 'no solder fillet on the antenna side').toHaveLength(0);
    const pcb = pcbBox(grp);
    expect(pcb.min.y).toBeCloseTo(6.3, 4);
    expect(pcb.max.y).toBeCloseTo(7.9, 4);
  });

  it('LD2450 direct solder: insulator on the Shield, the SMD pin through it with a fillet underneath only', () => {
    const { part, fp } = syncedLd2450('solder-on-shield');
    expect(fp.id).toBe('ModSolder_ld2450_8p');
    expect(fp.body3d[0]).toMatchObject({ shape: 'box', zUm: 2000 });
    const grp = buildSyncedModule3D(part, fp, defOf('ld2450'), null, TOP, BOT, 0, 0, false);
    const list = instances(grp);
    expect(plastic(list)).toHaveLength(8);
    for (const s of plastic(list)) {
      expectRange(s, [0, 2.0], 'insulator');
      expectSquare(s, 2.0, 'insulator');
    }
    expect(gold(list)).toHaveLength(8);
    for (const p of gold(list)) expectRange(p, [-T - 0.9, 2.0], 'pin');
    expect(cones(list)).toHaveLength(8);
    for (const c of cones(list)) {
      expectRange(c, [-T - 0.85, -T], 'fillet under the Shield');
      expect(c.up.y).toBeCloseTo(-1, 6);
    }
    expect(pcbBox(grp).min.y).toBeCloseTo(2.0, 4);
  });

  it('validates headerPitchMm: 2.54 | 2.0, flat modules only, no two pins closer than the pitch', () => {
    const read = (id: string) =>
      JSON.parse(readFileSync(resolve(process.cwd(), `catalog/modules/${id}/module.json`), 'utf-8')) as {
        shieldBridge: { physicalMm: { headerPitchMm?: number } };
      };
    const ld = read('ld2450');
    expect(validateModuleJson(ld, 'ld2450').errors).toEqual([]);
    delete ld.shieldBridge.physicalMm.headerPitchMm;
    expect(validateModuleJson(ld, 'ld2450').errors.join(' ')).toContain('5V and RX are 2.00 mm apart, closer than the 2.54 mm header pitch');
    ld.shieldBridge.physicalMm.headerPitchMm = 1.27;
    expect(validateModuleJson(ld, 'ld2450').errors.join(' ')).toContain('headerPitchMm: must be 2.54 | 2.0');
    const upright = read('hc-sr04');
    upright.shieldBridge.physicalMm.headerPitchMm = 2;
    expect(validateModuleJson(upright, 'hc-sr04').errors.join(' ')).toContain('2.0 mm only for flat modules');
  });
});
