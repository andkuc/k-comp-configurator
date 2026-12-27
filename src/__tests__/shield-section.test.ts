// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Deterministic Tests for #161: Section Engine, Side View & Air Gap (the Two Faults of the Concept, One Header Stack for 3D & Section)
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CATALOG } from '../catalog';
import {
  FAB_STANDARD_RULES,
  buildAirGapMap,
  computeGapAlongCut,
  computeSection,
  computeShieldConnectivity,
  computeSideView,
  findTightSpots,
  gapAtCellUm,
  getFootprintDef,
  makeCutLine,
  resolveAllPads,
  solidBoundsUm,
  type ResolvedPad,
  type SectionSolid,
  type ShieldSolid
} from '../core/shield';
import type { PlacedShieldPart, PointUm } from '../types';
import { buildMatingHeaders } from '../workspaces/views/shield/viewer3d/mating-headers';
import { buildSyncedModule3D } from '../workspaces/views/shield/viewer3d/module-meshes';
import { KCOMP, carrierStack, milledStack, padOf, routedStation, stackOf, stationDoc, withPart, type TestStack } from './helpers/section-scenes';

/** Cut through a place, across (along x) or lengthwise (along y), over both boards. */
const cutThrough = (p: PointUm, axis: 'x' | 'y') =>
  axis === 'x'
    ? makeCutLine({ xUm: -30_000, yUm: p.yUm }, { xUm: 140_000, yUm: p.yUm })
    : makeCutLine({ xUm: p.xUm, yUm: -30_000 }, { xUm: p.xUm, yUm: 140_000 });
const placeOn = (p: PointUm, axis: 'x' | 'y'): number => (axis === 'x' ? p.xUm : p.yUm) + 30_000;

describe('#161 the lead of R1 inside C11', () => {
  const stack = routedStation();
  const pin = padOf(stack.doc, 'R1.1');
  const finding = stack.assembly.collisions.find((c) => c.bodyAId === 'r1' && c.severity === 'error')!;

  it('is the project of the concept: completely routed, and the check of the underside reports 0.9 mm', () => {
    expect(computeShieldConnectivity(stack.doc).airwires.filter((a) => a.netId !== 'NET_GND')).toEqual([]);
    expect(finding).toMatchObject({ gapUm: -900, xUm: pin.xUm, yUm: pin.yUm });
    expect(stack.assembly.collisions.filter((c) => c.severity === 'error')).toEqual([finding]);
  });

  it.each(['x', 'y'] as const)('the cut along %s shows the lead in the metal can, and the gap is the one of the check', (axis) => {
    const faces = computeSection(stack.scene.solids, cutThrough(pin, axis));
    const s = placeOn(pin, axis);
    const gap = computeGapAlongCut(faces, stack.scene, s)!;
    expect(gap.gapUm).toBeCloseTo(finding.gapUm!, 3);
    expect(gap.upper).toMatchObject({ kind: 'lead', refDes: 'R1', netId: 'NET_D9' });
    expect(gap.lower.label).toMatch(/^C11_S/);
    expect(Math.abs(gap.sUm - s)).toBeLessThan(300);
    // The two faces really overlap
    const lead = faces.find((f) => f.solid === gap.upper)!;
    const can = faces.find((f) => f.solid === gap.lower)!;
    expect([lead.z0Um < can.z1Um, lead.s0Um < can.s1Um, can.s0Um < lead.s1Um]).toEqual([true, true, true]);
    expect(computeGapAlongCut(faces, stack.scene)!.gapUm).toBeCloseTo(-900, 3);
  });

  it('is the tightest spot of the Shield, right at the pin', () => {
    const [first, ...rest] = findTightSpots(buildAirGapMap(stack.scene), 2_600);
    expect(first).toMatchObject({ gapUm: -900, xUm: pin.xUm, yUm: pin.yUm, upper: { refDes: 'R1' } });
    expect(first.lowerLabel).toMatch(/^C11_S \(47µ\)/);
    expect(rest.map((r) => r.gapUm)).toEqual(rest.map((r) => r.gapUm).sort((a, b) => a - b));
    // The bare board above the tallest capacitors: one entry for each, however many bodies it is made of
    const bare = rest.filter((r) => r.upper.ownerId !== 'r1' && r.gapUm <= 0).map((r) => r.lowerLabel?.split(' ')[0]);
    expect([...bare].sort()).toEqual(['C11_S', 'C12_S', 'C1_A', 'C9_S'].sort());
  });

  it('measures the same as the check above every part that comes close to the Shield', () => {
    const tall = stack.scene.solids.filter((o) => o.board === 'base' && o.kind === 'body' && o.shape === 'post' && o.z1Um > 9_600);
    const gaps = tall.flatMap((o) => {
      if (o.shape !== 'post') return [];
      const place = { xUm: Math.round(o.xUm), yUm: Math.round(o.yUm) };
      const { scene, assembly } = stackOf(KCOMP, withPart(EMPTY, 'TestPoint_1mm', place, { id: 'tp', refDes: 'TP1' }));
      const found = assembly.collisions.filter((c) => c.bodyAId === 'tp' && c.gapUm !== undefined).map((c) => c.gapUm!);
      const gap = computeGapAlongCut(computeSection(scene.solids, cutThrough(place, 'x')), scene, placeOn(place, 'x'))!;
      // What goes through the Shield is left out: there the check reports the shortest way out, not the height
      if (gap.zLowerUm > scene.upperBottomUm) return [];
      expect(gap.upper).toMatchObject({ kind: 'lead', refDes: 'TP1' });
      expect(gap.gapUm, o.label).toBeCloseTo(Math.min(...found), 0);
      return [Math.round(gap.gapUm)];
    });
    expect(gaps.length).toBeGreaterThan(5);
  });
});

const EMPTY = { ...stationDoc(), parts: stationDoc().parts.filter((p) => p.role === 'base-header') };

/** Sides of the Shield on which a pad has a solder cone. */
function jointSides(stack: TestStack, pad: ResolvedPad): string[] {
  const { upperBottomUm } = stack.scene;
  const joints = stack.scene.solids.filter((o) => o.kind === 'joint' && o.board === 'shield' && o.shape === 'cone' && o.xUm === pad.xUm && o.yUm === pad.yUm);
  const onShield = joints.filter((o) => o.z1Um === upperBottomUm || o.z0Um === upperBottomUm + stack.doc.outline.thicknessUm);
  return onShield.map((o) => (o.z1Um === upperBottomUm ? 'B.Cu' : 'F.Cu')).sort();
}

describe('#161 the joint that cannot be soldered', () => {
  const milled = milledStack();
  const pad = padOf(milled.doc, 'HDR_POWER.PWR_5V');
  // Along the trace: across it, only the hole would be hit
  const at = placeOn(pad, 'y');
  const facesAt = (stack: TestStack) => computeSection(stack.scene.solids, cutThrough(pad, 'y')).filter((f) => f.s0Um < at + 700 && f.s1Um > at - 700);
  const plated = stackOf(KCOMP, { ...milled.doc, rules: { ...FAB_STANDARD_RULES } });

  it('the trace arrives between the board and the plastic of the header, the solder is on the other side', () => {
    const bottomUm = milled.scene.upperBottomUm;
    const faces = facesAt(milled);
    const trace = faces.find((f) => f.solid.kind === 'copper' && f.solid.shape === 'bar')!;
    expect(trace.solid).toMatchObject({ layer: 'B.Cu', netId: 'NET_5V' });
    expect(trace.z1Um).toBe(bottomUm);
    const plastic = faces.find((f) => f.solid.kind === 'housing' && f.z1Um === bottomUm)!;
    expect(plastic.solid).toMatchObject({ refDes: 'HDR_POWER', mating: true });
    expect([plastic.s0Um < at - 1_000, plastic.s1Um > at + 1_000]).toEqual([true, true]);
    expect(jointSides(milled, pad)).toEqual(['F.Cu']);
    // Nothing in the hole leads from one side to the other but the pin itself
    expect(faces.filter((f) => f.solid.kind === 'plating' || f.solid.kind === 'fill')).toEqual([]);
  });

  it('with a plated hole the copper goes through', () => {
    const sleeve = facesAt(plated).filter((f) => f.solid.kind === 'plating');
    expect(sleeve).toHaveLength(2);
    for (const f of sleeve) expect([f.s1Um - f.s0Um, f.z1Um - f.z0Um]).toEqual([expect.closeTo(25, 3), 1_600 + 2 * 35]);
    expect(facesAt(plated).some((f) => f.solid.kind === 'fill')).toBe(true);
  });

  it('solder cones and the connectivity check agree about every pad that a trace reaches', () => {
    const covered = new Set(computeShieldConnectivity(milled.doc).coveredJoints.flatMap((j) => j.pads.map((p) => `${p.key} ${j.layer}`)));
    expect(covered.has(`${pad.key} B.Cu`)).toBe(true);
    let reached = 0;
    for (const p of resolveAllPads(milled.doc)) {
      if (p.kind !== 'tht') continue;
      for (const t of milled.doc.traces) {
        const ends = [[t.x1Um, t.y1Um], [t.x2Um, t.y2Um]].some(([x, y]) => x === p.xUm && y === p.yUm);
        if (!ends) continue;
        reached++;
        expect(jointSides(milled, p).includes(t.layer), `${p.refDes}.${p.padName} ${t.layer}`).toBe(!covered.has(`${p.key} ${t.layer}`));
      }
    }
    expect(reached).toBeGreaterThan(3);
    // Copper arrives at R1.2 on both sides; a bare lead can be soldered on both
    expect(jointSides(milled, padOf(milled.doc, 'R1.2'))).toEqual(['B.Cu', 'F.Cu']);
    expect(jointSides(plated, padOf(plated.doc, 'R1.2'))).toEqual(['B.Cu']);
  });

  it('a via of a milled board holds a wire, a plated one is hollow', () => {
    const [via] = milled.doc.vias;
    const kinds = (stack: TestStack) => stack.scene.solids.filter((o) => o.ownerId === via.id).map((o) => o.kind);
    expect(kinds(milled)).toEqual(['copper', 'copper', 'joint', 'joint', 'lead']);
    expect(kinds(plated)).toEqual(['copper', 'copper', 'plating']);
  });
});

interface Element {
  readonly kind: string;
  readonly bounds: number[];
}

const KIND_OF_MESH: Record<string, string> = { 'box|plastic:#ffffff': 'housing', 'box|gold:#ffffff': 'contact', 'cone|metal:#ffffff': 'joint' };

/** Every geometry fills the unit cube: a box its corners, a cone the circle of its wide end. */
const corners = [0, 1, 2, 3].map((i) => Math.PI * (i / 2 + 0.25));
const circle = Array.from({ length: 96 }, (_, i) => (Math.PI * i) / 48);
const ringOf = (angles: number[], r: number) =>
  angles.flatMap((a) => [-0.5, 0.5].map((y) => new THREE.Vector3(r * Math.cos(a), y, r * Math.sin(a))));
const UNIT_BOX = ringOf(corners, Math.SQRT1_2);
const UNIT_ROUND = ringOf(circle, 0.5);

/** Every plastic, contact and solder element that the 3D view draws in a group: bounds in µm of the assembly frame. */
function drawnIn3D(group: THREE.Object3D): Element[] {
  group.updateMatrixWorld(true);
  const out: Element[] = [];
  group.traverse((child) => {
    const mesh = child as THREE.InstancedMesh;
    if (!mesh.isInstancedMesh) return;
    expect(Object.keys(KIND_OF_MESH)).toContain(mesh.name);
    for (let i = 0; i < mesh.count; i++) {
      const m = new THREE.Matrix4();
      mesh.getMatrixAt(i, m);
      m.premultiply(mesh.matrixWorld);
      const kind = KIND_OF_MESH[mesh.name];
      const { min, max } = new THREE.Box3().setFromPoints((kind === 'joint' ? UNIT_ROUND : UNIT_BOX).map((p) => p.clone().applyMatrix4(m)));
      // Viewer: y is the height, z is the y of the board
      out.push({ kind, bounds: [min.x, min.z, min.y, max.x, max.z, max.y].map((v) => v * 1000) });
    }
  });
  return out;
}

function elementsOf(solids: ReadonlyArray<ShieldSolid>): Element[] {
  return solids
    .filter((o) => ['housing', 'contact', 'joint'].includes(o.kind))
    .map((o) => {
      const b = solidBoundsUm(o);
      return { kind: o.kind, bounds: [b.minX, b.minY, o.z0Um, b.maxX, b.maxY, o.z1Um] };
    });
}

const sameElement = (a: Element, b: Element): boolean => a.kind === b.kind && a.bounds.every((v, i) => Math.abs(v - b.bounds[i]) < 2);

/** Same elements in both lists. Only the section draws the solder below a socket on the Shield, 3D leaves it out. */
function expectSameStack(in3D: Element[], solids: ReadonlyArray<ShieldSolid>, shieldBottomUm: number, label: string): void {
  const inSection = elementsOf(solids);
  expect(in3D.filter((e) => !inSection.some((o) => sameElement(e, o))), `${label}: only in 3D`).toEqual([]);
  const extra = inSection.filter((o) => !in3D.some((e) => sameElement(e, o)));
  expect(extra.filter((o) => o.kind !== 'joint' || o.bounds[5] !== shieldBottomUm), `${label}: only in the section`).toEqual([]);
  expect(inSection.length - extra.length, label).toBe(in3D.length);
  expect(in3D.length, label).toBeGreaterThan(3);
}

describe('#161 3D view and section use the same header stack', () => {
  const stacks: ReadonlyArray<readonly [string, TestStack]> = [
    ['K-Comp V2 with a plug-in Shield', routedStation()],
    ['ESP32-S3 on a carrier', carrierStack()]
  ];

  it.each(stacks)('%s: the headers between the two boards', (label, { doc, assembly, scene }) => {
    const [base, shield] = ['base-board', 'shield-pcb'].map((id) => assembly.layers.find((l) => l.id === id)!);
    const { lowerHeaders, upperPins } = buildMatingHeaders(doc, base, shield, 0, 0);
    const mating = scene.solids.filter((o) => o.mating);
    expectSameStack([...drawnIn3D(lowerHeaders), ...drawnIn3D(upperPins)], mating, shield.zBottomUm, label);
  });

  it.each(stacks)('%s: the header and the board of every module', (_label, { doc, assembly, scene }) => {
    const shield = assembly.layers.find((l) => l.id === 'shield-pcb')!;
    const [bottomMm, topMm] = [shield.zBottomUm / 1000, (shield.zBottomUm + shield.thicknessUm) / 1000];
    const modules = doc.parts.filter((p: PlacedShieldPart) => p.role === 'module-bridge' && p.moduleBridgeMode !== 'cable-breakout');
    expect(modules.length).toBeGreaterThan(2);
    for (const part of modules) {
      const def = CATALOG.components.find((c) => c.id === part.sourceModuleCompId);
      const group = buildSyncedModule3D(part, getFootprintDef(part.footprintId)!, def, null, topMm, bottomMm, 0, 0, false);
      const own = scene.solids.filter((o) => o.ownerId === part.id);
      expectSameStack(drawnIn3D(group), own.filter((o) => o.kind !== 'copper'), shield.zBottomUm, `${part.refDes} ${def?.id}`);
      const pcb = group.children.find((c) => c instanceof THREE.Mesh && !(c as THREE.InstancedMesh).isInstancedMesh)!;
      const box = new THREE.Box3().setFromObject(pcb);
      const board = own.find((o) => o.kind === 'module-board')!;
      expect(board.z0Um, part.refDes).toBeCloseTo(box.min.y * 1000, 0);
      expect(board.z1Um, part.refDes).toBeCloseTo(box.max.y * 1000, 0);
    }
  });
});

describe('#161 air gap', () => {
  it('the map finds no spot that the exact cut through it does not have', () => {
    const { scene } = routedStation();
    const map = buildAirGapMap(scene);
    const rowGap = (row: number): number =>
      row < 0 || row >= map.rows ? Infinity : Math.min(...Array.from({ length: map.columns }, (_, column) => gapAtCellUm(map, column, row)));
    let rows = 0;
    for (let row = 0; row < map.rows; row++) {
      const y = map.originUm.yUm + (row + 0.5) * map.cellUm;
      // Half a cell inside the Shield: the grid cannot see a sliver that is narrower than that
      const line = makeCutLine({ xUm: map.originUm.xUm + map.cellUm / 2, yUm: y }, { xUm: map.originUm.xUm + (map.columns - 0.5) * map.cellUm, yUm: y });
      const gap = computeGapAlongCut(computeSection(scene.solids, line), scene);
      if (!gap) continue;
      rows++;
      // The grid reads round parts at the middle of a cell, not at their tip
      const coarse = Math.min(rowGap(row - 1), rowGap(row), rowGap(row + 1));
      expect(gap.gapUm, `row ${row}: ${gap.upper.label ?? gap.upper.kind} above ${gap.lower.label ?? gap.lower.kind}`).toBeGreaterThan(coarse - 250);
    }
    expect(rows).toBeGreaterThan(100);
  });

  it('leaves out the headers that join the boards, although they touch both', () => {
    const { doc, scene } = routedStation();
    const pin = resolveAllPads(doc).find((p) => p.partRole === 'base-header')!;
    const faces = computeSection(scene.solids, cutThrough(pin, 'x'));
    const housing = faces.filter((f) => f.solid.mating && f.solid.kind === 'housing');
    expect(Math.max(...housing.map((f) => f.z1Um))).toBeCloseTo(scene.upperBottomUm, 3);
    const near = computeGapAlongCut(faces, scene, placeOn(pin, 'x'))!;
    expect(near.lower.kind).toBe('board');
    // Board to board, less the copper of the pad
    expect(near.gapUm).toBeGreaterThan(10_900);
    const map = buildAirGapMap(scene);
    expect([...map.upperSolids, ...map.lowerSolids].some((o) => o?.mating)).toBe(false);
  });

  it('names a component of several bodies once, with its worst gap', () => {
    const { scene } = routedStation();
    const spots = findTightSpots(buildAirGapMap(scene), 6_000).filter((t) => t.upper.ownerId === 'shield-pcb' || t.upper.kind === 'copper');
    const names = spots.map((t) => t.lower.label!.split(' ')[0]);
    expect(names.length).toBeGreaterThan(5);
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
  });

  it('on a carrier it measures from the Shield up to the board on top', () => {
    const { scene } = carrierStack();
    expect(scene.upperBoard).toBe('base');
    const [first] = findTightSpots(buildAirGapMap(scene), 0);
    // The pins of a module in a socket are 14.34 mm tall, and there are 11 mm below the DevKit (#159)
    expect(first).toMatchObject({ gapUm: -3_340, upper: { ownerId: 'base-board' }, lower: { refDes: 'M7', kind: 'contact' } });
  });

  it('follows sloping edges to their lowest point, and stays near a spot when asked to', () => {
    const { scene } = routedStation();
    const box = { board: 'base', kind: 'body', shape: 'box', minY: -1_000, maxY: 1_000 } as const;
    const solids: ShieldSolid[] = [
      { id: 0, ownerId: 'low', ...box, minX: 0, maxX: 2_000, z0Um: 0, z1Um: 5_000 },
      { id: 1, ownerId: 'high', ...box, minX: 8_000, maxX: 12_000, z0Um: 0, z1Um: 9_000 },
      { id: 2, ownerId: 'coil', board: 'base', kind: 'body', shape: 'log', axis: 'y', xUm: 5_000, yUm: 0, halfLengthUm: 1_000, radiusUm: 1_500, z0Um: 5_000, z1Um: 8_000 },
      { id: 3, ownerId: 'shield-pcb', board: 'shield', kind: 'board', shape: 'box', minX: 0, maxX: 12_000, minY: -1_000, maxY: 1_000, z0Um: scene.upperBottomUm, z1Um: 12_600 }
    ];
    const faces = computeSection(solids, makeCutLine({ xUm: -1_000, yUm: 0 }, { xUm: 20_000, yUm: 0 }));
    const at = (nearUm?: number) => {
      const gap = computeGapAlongCut(faces, scene, nearUm)!;
      return [gap.lower.ownerId, Math.round(gap.gapUm), Math.round(gap.sUm)];
    };
    expect(at()).toEqual(['high', 2_000, 11_000]);
    expect(at(6_000)).toEqual(['coil', 3_000, 6_000]);
    expect(at(2_000)).toEqual(['low', 6_000, 2_000]);
    expect(computeGapAlongCut(faces, scene, 18_000)).toBeNull();
  });
});

describe('#161 the engine itself', () => {
  const solid = (o: object): SectionSolid => ({ id: 0, z0Um: 0, z1Um: 1_000, ...o }) as SectionSolid;
  const spans = (o: SectionSolid, from: [number, number], to: [number, number]) =>
    computeSection([o], makeCutLine({ xUm: from[0], yUm: from[1] }, { xUm: to[0], yUm: to[1] })).map((f) => [Math.round(f.s0Um), Math.round(f.s1Um)]);
  const square = (x: number, y: number, size: number) => [
    { xUm: x, yUm: y },
    { xUm: x + size, yUm: y },
    { xUm: x + size, yUm: y + size },
    { xUm: x, yUm: y + size }
  ];

  it('leaves holes, notches and touched edges as they are', () => {
    const plate = solid({ shape: 'plate', rings: [square(0, 0, 10_000), square(4_000, 4_000, 2_000)], holes: [{ xUm: 1_000, yUm: 5_000, radiusUm: 500 }] });
    expect(spans(plate, [-5_000, 5_000], [20_000, 5_000])).toEqual([[5_000, 5_500], [6_500, 9_000], [11_000, 15_000]]);
    // Along the edge of the inner ring: one face, not two that touch
    expect(spans(plate, [-5_000, 6_000], [20_000, 6_000]).length).toBeLessThanOrEqual(2);
    expect(spans(plate, [-5_000, 2_000], [20_000, 2_000])).toEqual([[5_000, 15_000]]);
    // A cut that begins and ends inside
    expect(spans(plate, [2_000, 2_000], [3_000, 2_000])).toEqual([[0, 1_000]]);
    expect(spans(plate, [-5_000, 11_000], [20_000, 11_000])).toEqual([]);
  });

  it('cuts cones and lying cylinders with their curves', () => {
    const cone = solid({ shape: 'cone', xUm: 0, yUm: 0, radiusUm: 860, tipRadiusUm: 300, narrow: 'down', z1Um: 850 });
    const across = (yUm: number) => computeSection([cone], makeCutLine({ xUm: -2_000, yUm }, { xUm: 2_000, yUm }))[0];
    expect([across(0).z0Um, across(0).z1Um]).toEqual([0, 850]);
    // 580 µm beside the axis the cone ends half way down
    expect(across(580).z0Um).toBeCloseTo(425, 6);
    expect(across(860)).toBeUndefined();
    const log = solid({ shape: 'log', axis: 'x', xUm: 0, yUm: 0, halfLengthUm: 3_000, radiusUm: 500 });
    expect(spans(log, [-9_000, 0], [9_000, 0])).toEqual([[6_000, 12_000]]);
    expect(spans(log, [0, -9_000], [0, 9_000])).toEqual([[8_500, 9_500]]);
    const [flank] = computeSection([log], makeCutLine({ xUm: -9_000, yUm: 300 }, { xUm: 9_000, yUm: 300 }));
    expect([flank.z0Um, flank.z1Um]).toEqual([expect.closeTo(100, 6), expect.closeTo(900, 6)]);
  });

  it('draws what stands in front of the flank of a round part after it', () => {
    const post = solid({ id: 0, shape: 'post', xUm: 0, yUm: 0, radiusUm: 5_000 });
    // Its nearest point lies behind the one of the post, but not where the two overlap
    const chip = solid({ id: 1, shape: 'box', minX: 4_600, maxX: 6_000, minY: 2_500, maxY: 3_000 });
    const behind = solid({ id: 2, shape: 'box', minX: -6_000, maxX: 6_000, minY: -9_000, maxY: -8_000 });
    expect(computeSideView([post, chip, behind], 'x', [-10_000, 10_000]).map((g) => g.solid.id)).toEqual([2, 0, 1]);
    expect(computeSideView([post, chip, behind], 'x', [-10_000, -8_500]).map((g) => g.solid.id)).toEqual([2]);
  });

  it('knows nothing about Shields outside solids.ts and air-gap.ts, so that the enclosure can use it', () => {
    for (const file of ['intervals', 'shapes', 'section', 'lying-round', 'side-view']) {
      const code = readFileSync(resolve(process.cwd(), `src/core/shield/section/${file}.ts`), 'utf8');
      const imports = [...code.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
      expect(imports.filter((i) => !['../../../types', './intervals', './lying-round', './section', './shapes'].includes(i)), file).toEqual([]);
    }
  });
});
