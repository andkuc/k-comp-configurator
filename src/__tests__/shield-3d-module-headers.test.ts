// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Deterministic Tests for #116: Shield Module Header Stack per Mount Style (Socket, 90° Header, Straight Leads, Direct Solder, Cable)
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { BOARDS } from '../boards';
import { CATALOG, validateModuleJson } from '../catalog';
import { syncHardwareAndCircuitToShield } from '../core/circuit';
import {
  DEFAULT_SOCKET_MODULE_HEIGHT_MM,
  FEMALE_SOCKET_HEIGHT_MM,
  MALE_PIN_HEADER_MM,
  RIGHT_ANGLE_PIN_HEADER_MM,
  computeUprightModuleLayout,
  ensurePhysicalModuleFootprint,
  getFootprintDef,
  modulePcbBottomMm,
  moduleSocketHeightMm
} from '../core/shield';
import type { ComponentDef, FootprintDef, ModulePhysicalGeometrySpec, PlacedShieldPart, ShieldModuleMountMode } from '../types';
import { detailPartMatrix } from '../workspaces/views/shield/viewer3d/base-instancing';
import { buildSyncedModule3D } from '../workspaces/views/shield/viewer3d/module-meshes';

const TOP = 12.6;
const BOT = 11.0;
const T = TOP - BOT;
const EPS = 1e-4;

const PIN_MAPS: Record<string, Record<string, string>> = {
  bmp280: { VCC: '5V', GND: 'GND', SCL: 'A5', SDA: 'A4' },
  'hc-sr04': { VCC: '5V', GND: 'GND', TRIG: 'D10', ECHO: 'D11' },
  potentiometer: { VCC: '5V', SIG: 'A3', GND: 'GND' },
  'oled-ssd1306': { VCC: '5V', GND: 'GND', SCL: 'A5', SDA: 'A4' },
  'tft-gc9a01': { VCC: '5V', GND: 'GND', SCL: 'A5', SDA: 'A4' }
};

function defOf(id: string): ComponentDef {
  return CATALOG.components.find((c) => c.id === id)!;
}

function physOf(id: string): ModulePhysicalGeometrySpec {
  return defOf(id).shieldBridge!.physicalMm!;
}

/**
 * Synced module part in the given mode (second sync pass, so each mode gets its own footprint), moved to the origin:
 * the module group frame is then the viewer frame shifted by the Shield top.
 */
function synced(id: string, mode: ShieldModuleMountMode): { part: PlacedShieldPart; fp: FootprintDef; def: ComponentDef } {
  const input = {
    board: BOARDS['kcomp-v2'],
    catalog: CATALOG,
    activeModules: [{ instanceId: `inst_${id}`, compId: id, i2cHeader: 'H1' as const, pinMap: PIN_MAPS[id], customPos: null, rotation: 0 }],
    circuit: null
  };
  const first = syncHardwareAndCircuitToShield(input).doc;
  const patched = { ...first, parts: first.parts.map((p) => (p.sourceModuleCompId === id ? { ...p, moduleBridgeMode: mode } : p)) };
  const base = syncHardwareAndCircuitToShield({ ...input, existingShield: patched }).doc.parts.find((p) => p.sourceModuleCompId === id)!;
  expect(base.moduleBridgeMode).toBe(mode);
  const part = { ...base, xUm: 0, yUm: 0, rotationDeg: 0, side: 'top' as const };
  return { part, fp: getFootprintDef(base.footprintId)!, def: defOf(id) };
}

function build(id: string, mode: ShieldModuleMountMode): THREE.Group {
  const { part, fp, def } = synced(id, mode);
  return buildSyncedModule3D(part, fp, def, null, TOP, BOT, 0, 0, false);
}

interface Inst {
  readonly bucket: string;
  /** AABB in the module group frame (viewer axes: y up from the Shield top, z = board y). */
  readonly box: THREE.Box3;
  readonly size: THREE.Vector3;
  /** Where the unit geometry's local up points (cones: from the wide to the narrow end). */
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
/** Vertical square pins of the 0.64 mm datasheet cross-section (socket tails are 0.62 mm). */
const pins = (list: Inst[]): Inst[] => gold(list).filter((i) => Math.abs(i.size.x - 0.64) < EPS && Math.abs(i.size.z - 0.64) < EPS && i.size.y > 0.64 + EPS);
const tails = (list: Inst[]): Inst[] => gold(list).filter((i) => Math.abs(i.size.x - 0.62) < EPS);

function yRange(i: Inst): [number, number] {
  return [i.box.min.y, i.box.max.y];
}

function expectRange(actual: [number, number], expected: [number, number], label: string): void {
  expect(actual[0], `${label} bottom`).toBeCloseTo(expected[0], 4);
  expect(actual[1], `${label} top`).toBeCloseTo(expected[1], 4);
}

function pcbBox(grp: THREE.Group): THREE.Box3 {
  const pcb = grp.children.find((c) => c instanceof THREE.Mesh && c.geometry instanceof THREE.ExtrudeGeometry)!;
  grp.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(pcb);
  // Back into the group frame (group sits on the Shield top at x = z = 0)
  return box.translate(new THREE.Vector3(0, -TOP, 0));
}

describe('#116 Shield module header stack', () => {
  it('uses datasheet headers: straight 12.64 mm, right-angle 1.50 + 2.54 + 6.00 mm, 12.64 mm envelope without physical data', () => {
    const h = MALE_PIN_HEADER_MM;
    const ra = RIGHT_ANGLE_PIN_HEADER_MM;
    expect(h.solder + h.insulator + h.mating).toBeCloseTo(12.64, 6);
    expect(ra.holeToInsulator + ra.insulator + ra.mating).toBeCloseTo(10.04, 6);
    expect(ra.rowOffset).toBeCloseTo(ra.insulator / 2, 6);
    expect(FEMALE_SOCKET_HEIGHT_MM).toBe(8.5);
    expect(DEFAULT_SOCKET_MODULE_HEIGHT_MM).toBeCloseTo(12.64, 6);
  });

  it('derives the module PCB height from the female socket for every mount style', () => {
    const cases: Array<[string, number, number, number]> = [
      // [module, female socket, PCB bottom in socket mode, PCB bottom soldered directly]
      ['bmp280', 8.5, 11.04, 2.54],
      ['ld2450', 4.3, 6.3, 2.0], // 2.0 mm family (#117): Würth 4.3 mm socket + 2.0 mm SMD header insulator
      ['hc-sr04', 8.5, 11.14, 2.64], // 90° header: 8.5 + 2.54 + 1.50 - (10 - 8.6)
      ['rf433-rx', 8.5, 11.24, 2.74], // 8.5 + 2.54 + 1.50 - (7 - 5.7)
      ['rf433-tx', 8.5, 11.24, 2.74], // 8.5 + 2.54 + 1.50 - (9.5 - 8.2)
      ['potentiometer', 8.5, 8.5, 0] // straight leads: carrier edge on the socket / the Shield
    ];
    for (const [id, socket, sock, solder] of cases) {
      const pm = physOf(id);
      expect(pm.standoffHeightMm, `${id} keeps its socket height in the catalog`).toBe(socket);
      expect(moduleSocketHeightMm(pm, false)).toBe(socket);
      expect(moduleSocketHeightMm(pm, true)).toBe(0);
      expect(modulePcbBottomMm(pm, false), `${id} socket`).toBeCloseTo(sock, 6);
      expect(modulePcbBottomMm(pm, true), `${id} direct solder`).toBeCloseTo(solder, 6);
    }
    expect(modulePcbBottomMm(undefined, false)).toBeCloseTo(11.04, 6);
  });

  it('keeps every socketed catalog module envelope (maxHeightMm) and enclosure hint on the derived PCB height', () => {
    let checked = 0;
    for (const def of CATALOG.components) {
      const pm = def.shieldBridge?.physicalMm;
      if (!pm?.pins?.length) continue;
      checked++;
      const pcbBottom = modulePcbBottomMm(pm, false);
      if (pm.mountStyle === 'upright') {
        expect(pm.maxHeightMm, `${def.id} upright envelope`).toBeCloseTo(pcbBottom + pm.heightMm, 2);
      } else {
        const tallestUm = Math.max(
          0,
          ...(pm.topBodies3d || []).map((b) => b.zUm + (b.shape === 'cylinder' && (b.axis === 'x' || b.axis === 'y') ? b.diameterUm : b.heightUm))
        );
        const derived = pcbBottom + pm.thicknessMm + tallestUm / 1000;
        expect(pm.maxHeightMm, `${def.id} flat envelope`).toBeGreaterThanOrEqual(derived - 0.01);
        expect(pm.maxHeightMm - derived, `${def.id} flat envelope margin`).toBeLessThanOrEqual(0.3);
        // Top windows / vents moved up with the module PCB (the pre-#116 values sat below its new top face)
        for (const f of def.shieldBridge?.enclosureFeatures || []) {
          expect(f.zUm / 1000, `${def.id}.${f.id} above the module PCB`).toBeGreaterThan(pcbBottom + pm.thicknessMm);
        }
      }
    }
    expect(checked).toBe(34);
    // The HC-SR04 transducer window starts where the transducers do
    const { fp } = synced('hc-sr04', 'socket-on-shield');
    const transducerZ = Math.min(...fp.body3d.filter((b) => b.shape === 'cylinder' && b.diameterUm === 16000).map((b) => b.zUm));
    expect(fp.enclosureFeatures?.[0].zUm).toBe(transducerZ);
  });

  it('flat socket mode: 8.5 mm socket, 2.54 mm insulator, module PCB at 11.04 mm, pin tips inside the socket', () => {
    const { fp } = synced('bmp280', 'socket-on-shield');
    expect(fp.body3d[0]).toMatchObject({ shape: 'box', zUm: 11040, heightUm: 1600 });
    const grp = build('bmp280', 'socket-on-shield');
    const list = instances(grp);
    const n = fp.pads.length;
    expect(n).toBe(6);
    const plas = plastic(list).sort((a, b) => a.box.min.y - b.box.min.y);
    expect(plas).toHaveLength(2 * n);
    for (const s of plas.slice(0, n)) expectRange(yRange(s), [0, 8.5], 'socket');
    for (const s of plas.slice(n)) expectRange(yRange(s), [8.5, 11.04], 'insulator');
    expect(pins(list)).toHaveLength(n);
    for (const p of pins(list)) {
      expectRange(yRange(p), [1.7, 14.34], 'pin');
      expect(p.box.min.y, 'pin tip above the Shield, inside the socket').toBeGreaterThan(0);
    }
    expect(tails(list)).toHaveLength(n);
    for (const p of tails(list)) expectRange(yRange(p), [-T - 0.9, 0], 'socket tail');
    expect(cones(list)).toHaveLength(n);
    for (const c of cones(list)) {
      expectRange(yRange(c), [12.64, 13.49], 'fillet on the module PCB');
      expect(c.up.y).toBeCloseTo(1, 6);
    }
    const pcb = pcbBox(grp);
    expect(pcb.min.y).toBeCloseTo(11.04, 4);
    expect(pcb.max.y).toBeCloseTo(12.64, 4);
  });

  it('flat direct solder: insulator on the Shield, long end trimmed 0.9 mm below it with a solder cone', () => {
    const { fp } = synced('bmp280', 'solder-on-shield');
    expect(fp.id).toBe('ModSolder_bmp280_6p');
    expect(fp).toBe(ensurePhysicalModuleFootprint(defOf('bmp280'), physOf('bmp280'), true));
    expect(fp.body3d[0]).toMatchObject({ shape: 'box', zUm: 2540 });
    const grp = build('bmp280', 'solder-on-shield');
    const list = instances(grp);
    expect(plastic(list)).toHaveLength(6);
    for (const s of plastic(list)) expectRange(yRange(s), [0, 2.54], 'insulator');
    expect(tails(list)).toHaveLength(0);
    expect(pins(list)).toHaveLength(6);
    for (const p of pins(list)) expectRange(yRange(p), [-T - 0.9, 2.54 + 3.3], 'pin');
    const [bottom, top] = [cones(list).filter((c) => c.up.y < 0), cones(list).filter((c) => c.up.y > 0)];
    expect(top).toHaveLength(6);
    expect(bottom).toHaveLength(6);
    for (const c of top) expectRange(yRange(c), [4.14, 4.99], 'fillet on the module PCB');
    for (const c of bottom) {
      expectRange(yRange(c), [-T - 0.85, -T], 'fillet under the Shield');
      expect(c.up.y).toBeCloseTo(-1, 6);
    }
    expect(pcbBox(grp).min.y).toBeCloseTo(2.54, 4);
  });

  it('upright on a 90° header (HC-SR04): insulator bar on the socket, legs into it, front fillets facing north', () => {
    const pm = physOf('hc-sr04');
    const lay = computeUprightModuleLayout(pm, false);
    expect(lay).toMatchObject({ leads: 'right-angle', socketMm: 8.5, insulatorZMm: [8.5, 11.04] });
    expect(lay.pinRowZMm).toBeCloseTo(12.54, 6);
    expect(lay.frontFaceYMm).toBeCloseTo(-2.87, 6);
    const grp = build('hc-sr04', 'socket-on-shield');
    const list = instances(grp);
    const plas = plastic(list);
    expect(plas).toHaveLength(4 + 1);
    const bar = plas.find((p) => p.size.x > 5)!;
    expectRange(yRange(bar), [8.5, 11.04], 'header bar');
    expect(bar.size.x).toBeCloseTo(4 * 2.54, 4);
    expect([bar.box.min.z, bar.box.max.z]).toEqual([-1.25, 1.25]);
    for (const s of plas.filter((p) => p !== bar)) expectRange(yRange(s), [0, 8.5], 'socket');
    const legs = pins(list);
    expect(legs).toHaveLength(4);
    for (const l of legs) expectRange(yRange(l), [8.5 - 6.0, 12.54 + 0.32], 'leg');
    const bent = gold(list).filter((g) => g.size.z > 1);
    expect(bent).toHaveLength(4);
    for (const b of bent) {
      expect(b.box.min.z).toBeCloseTo(-2.87 - 0.6, 4);
      expect(b.box.max.z).toBeCloseTo(0.32, 4);
      expect((b.box.min.y + b.box.max.y) / 2).toBeCloseTo(12.54, 4);
    }
    expect(cones(list)).toHaveLength(4);
    for (const c of cones(list)) {
      expect(c.up.z, 'front fillet narrows towards north (-Z)').toBeCloseTo(-1, 6);
      expect(c.box.max.z).toBeCloseTo(-2.87, 4);
      expect(c.box.min.z).toBeCloseTo(-2.87 - 0.85, 4);
    }
    const pcb = pcbBox(grp);
    expect(pcb.min.y).toBeCloseTo(11.14, 4);
    expect(pcb.max.y).toBeCloseTo(31.14, 4);

    // Direct solder: bar on the Shield, legs through it with fillets underneath, PCB edge at 2.64 mm
    const solder = instances(build('hc-sr04', 'solder-on-shield'));
    expect(plastic(solder)).toHaveLength(1);
    expectRange(yRange(plastic(solder)[0]), [0, 2.54], 'header bar on the Shield');
    for (const l of pins(solder)) expectRange(yRange(l), [-T - 0.9, 4.04 + 0.32], 'soldered leg');
    expect(cones(solder).filter((c) => c.up.y < -0.5)).toHaveLength(4);
    expect(cones(solder).filter((c) => c.up.z < -0.5)).toHaveLength(4);
    expect(pcbBox(build('hc-sr04', 'solder-on-shield')).min.y).toBeCloseTo(2.64, 4);
  });

  it('upright on straight leads (WH148 pot): carrier mid-plane on the leads, no 90° bar, carrier edge on the socket', () => {
    const pm = physOf('potentiometer');
    expect(pm.uprightLeads).toBe('straight');
    const lay = computeUprightModuleLayout(pm, false);
    expect(lay).toMatchObject({ leads: 'straight', socketMm: 8.5, pcbBottomMm: 8.5, insulatorZMm: null, backFaceYMm: 0.8, frontFaceYMm: -0.8 });
    expect(lay.pinRowZMm).toBeCloseTo(11.0, 6);

    const { fp } = synced('potentiometer', 'socket-on-shield');
    expect(fp.body3d[0]).toMatchObject({ shape: 'box', yUm: -800, depthUm: 1600, zUm: 8500 });
    // Courtyard reaches behind the carrier over the WH148 rear cover (back face 0.8 + 6.2 - 1.6 = 5.4 mm)
    expect(fp.courtyardUm.yUm + fp.courtyardUm.heightUm).toBe(5400 + 400);

    const grp = build('potentiometer', 'socket-on-shield');
    const list = instances(grp);
    expect(plastic(list)).toHaveLength(3);
    for (const s of plastic(list)) expectRange(yRange(s), [0, 8.5], 'socket');
    expect(tails(list)).toHaveLength(3);
    expect(cones(list)).toHaveLength(0);
    const leads = pins(list);
    expect(leads).toHaveLength(3);
    for (const l of leads) {
      expectRange(yRange(l), [8.5 - 6.0, 11.0], 'lead');
      expect((l.box.min.z + l.box.max.z) / 2, 'lead in the carrier mid-plane').toBeCloseTo(0, 6);
    }
    expect(gold(list).filter((g) => g.size.z > 1)).toHaveLength(0);
    const pcb = pcbBox(grp);
    expect([pcb.min.z, pcb.max.z].map((v) => Math.round(v * 1000) / 1000)).toEqual([-0.8, 0.8]);
    expect(pcb.min.y).toBeCloseTo(8.5, 4);

    // Direct solder: carrier on the Shield, leads through it with fillets underneath
    const solderGrp = build('potentiometer', 'solder-on-shield');
    const solder = instances(solderGrp);
    expect(plastic(solder)).toHaveLength(0);
    for (const l of pins(solder)) expectRange(yRange(l), [-T - 0.9, 2.5], 'soldered lead');
    expect(cones(solder)).toHaveLength(3);
    for (const c of cones(solder)) expect(c.up.y).toBeCloseTo(-1, 6);
    expect(pcbBox(solderGrp).min.y).toBeCloseTo(0, 4);
  });

  it('cable breakout: 12.64 mm datasheet pin through the Shield, solder fillets hang under its bottom face', () => {
    const { part, fp, def } = synced('oled-ssd1306', 'cable-breakout');
    expect(fp.id).toMatch(/^ModCable_oled-ssd1306_/);
    const grp = buildSyncedModule3D(part, fp, def, null, TOP, BOT, 0, 0, false);
    grp.updateMatrixWorld(true);
    const meshes = grp.children.filter((c): c is THREE.Mesh => c instanceof THREE.Mesh);
    const pinMeshes = meshes.filter((m) => m.geometry instanceof THREE.BoxGeometry && Math.abs(m.geometry.parameters.width - 0.64) < EPS);
    expect(pinMeshes).toHaveLength(fp.pads.length);
    for (const m of pinMeshes) {
      const b = new THREE.Box3().setFromObject(m);
      expect(b.max.y - b.min.y).toBeCloseTo(12.64, 4);
      expect(b.min.y).toBeCloseTo(TOP - 3.3, 4);
      expect(b.max.y).toBeCloseTo(TOP + 2.54 + 6.8, 4);
    }
    const fillets = meshes.filter((m) => m.geometry instanceof THREE.CylinderGeometry && m.geometry.parameters.radiusTop === 0.85);
    expect(fillets).toHaveLength(fp.pads.length);
    for (const m of fillets) {
      const b = new THREE.Box3().setFromObject(m);
      expect(b.max.y, 'fillet not inside the Shield').toBeCloseTo(BOT, 4);
      expect(b.min.y).toBeCloseTo(BOT - 0.7, 4);
    }
  });

  it('module without physical data (GC9A01): same socket + insulator stack and a 12.64 mm envelope', () => {
    const { part, fp, def } = synced('tft-gc9a01', 'socket-on-shield');
    expect(def.shieldBridge?.physicalMm).toBeUndefined();
    expect(fp.body3d[0]).toMatchObject({ zUm: 0, heightUm: 12640 });
    const grp = buildSyncedModule3D(part, fp, def, null, TOP, BOT, 0, 0, false);
    const list = instances(grp);
    const plas = plastic(list).sort((a, b) => a.box.min.y - b.box.min.y);
    expect(plas).toHaveLength(8);
    for (const s of plas.slice(0, 4)) expectRange(yRange(s), [0, 8.5], 'socket');
    for (const s of plas.slice(4)) expectRange(yRange(s), [8.5, 11.04], 'insulator');
    const slab = grp.children.find((c) => c instanceof THREE.Mesh && !(c as THREE.InstancedMesh).isInstancedMesh)!;
    grp.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(slab);
    expect(b.min.y - TOP).toBeCloseTo(11.04, 4);
    expect(b.max.y - TOP).toBeCloseTo(12.64, 4);
  });

  it('validates uprightLeads (straight | right-angle, upright modules only)', () => {
    const read = (id: string) =>
      JSON.parse(readFileSync(resolve(process.cwd(), `catalog/modules/${id}/module.json`), 'utf-8')) as {
        shieldBridge: { physicalMm: { uprightLeads?: string } };
      };
    const pot = read('potentiometer');
    expect(validateModuleJson(pot, 'potentiometer').errors).toEqual([]);
    pot.shieldBridge.physicalMm.uprightLeads = 'bent';
    expect(validateModuleJson(pot, 'potentiometer').errors.join(' ')).toContain('must be right-angle | straight');
    const flat = read('bmp280');
    flat.shieldBridge.physicalMm.uprightLeads = 'straight';
    expect(validateModuleJson(flat, 'bmp280').errors.join(' ')).toContain('only valid with mountStyle upright');
  });

  it('flips asymmetric unit geometries with the -y / -z detail axes', () => {
    const base = { bodyId: 't', geo: 'cone' as const, mat: 'metal:#dbe4ee', yaw: 0 as const, min: [0, 0, 0] as const, max: [1, 2, 3] as const, shadow: false };
    const up = (axis: '-y' | '-z'): THREE.Vector3 => {
      const q = new THREE.Quaternion();
      const s = new THREE.Vector3();
      detailPartMatrix({ ...base, axis }, 0, 0).decompose(new THREE.Vector3(), q, s);
      return new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    };
    // Viewer axes: x = board x, y = board z (up), z = board y
    expect(up('-z').y).toBeCloseTo(-1, 6);
    expect(up('-y').z).toBeCloseTo(-1, 6);
    const box = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
    for (const axis of ['-y', '-z'] as const) {
      const b = box.clone().applyMatrix4(detailPartMatrix({ ...base, axis }, 0, 0));
      expect(b.getSize(new THREE.Vector3()).toArray().map((v) => Math.round(v * 1e6) / 1e6)).toEqual([1, 3, 2]);
    }
  });
});
