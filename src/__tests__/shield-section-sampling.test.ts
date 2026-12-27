// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Sampling Tests for #161: Section Faces Against Points Inside the Solids, the Side View Against Lines of Sight
import { describe, expect, it } from 'vitest';
import {
  computeSection,
  computeSideView,
  makeCutLine,
  pointOnCut,
  solidBoundsUm,
  type SectionFace,
  type ShieldSolid,
  type Silhouette
} from '../core/shield';
import { depthInside, entersAt, insideRings, makeRandom } from './helpers/section-oracle';
import { carrierStack, milledStack, oddAnglesStack, routedStation, type TestStack } from './helpers/section-scenes';

const STACKS: ReadonlyArray<readonly [string, () => TestStack]> = [
  ['the routed weather station on the K-Comp V2', routedStation],
  ['a milled board', milledStack],
  ['a carrier below the ESP32-S3 with every kind of module header', carrierStack],
  ['parts at odd angles', oddAnglesStack]
];

/** Curved outlines are polygons, so points this close to a curved surface do not count. */
const CURVE_TOLERANCE_UM = 20;
const FLAT_TOLERANCE_UM = 1e-2;

/** One component: a part of the Shield, or all bodies of a part of the base board ("D1_Z Pin K", "D1_Z Pin Wire"). */
const component = (o: ShieldSolid | undefined): string | undefined => (o?.board === 'base' && o.label ? o.label.split(' ')[0] : o?.ownerId);

const inOutline = (outline: ReadonlyArray<readonly [number, number]>, s: number, z: number): boolean =>
  insideRings(s, z, [outline.map(([xUm, yUm]) => ({ xUm, yUm }))]);

function inFace(f: SectionFace, s: number, z: number): boolean {
  return f.outline ? inOutline(f.outline, s, z) : s > f.s0Um && s < f.s1Um && z > f.z0Um && z < f.z1Um;
}

function inSilhouette(g: Silhouette, s: number, z: number): boolean {
  if (s <= g.s0Um || s >= g.s1Um || z <= g.z0Um || z >= g.z1Um) return false;
  if (g.form === 'circle') return Math.hypot(s - (g.s0Um + g.s1Um) / 2, z - (g.z0Um + g.z1Um) / 2) < (g.s1Um - g.s0Um) / 2;
  return !g.outline || inOutline(g.outline, s, z);
}

describe.each(STACKS)('#161 %s', (_name, build) => {
  const { scene, assembly } = build();
  const { minX, minY, maxX, maxY, minZ, maxZ } = assembly.overallBoundsUm;

  it('the section holds exactly the points that lie inside a solid', () => {
    const rnd = makeRandom(7);
    const between = (a: number, b: number): number => a + rnd() * (b - a);
    let inside = 0;
    const wrong: string[] = [];
    for (let c = 0; c < 160; c++) {
      const from = { xUm: between(minX - 2_000, maxX + 2_000), yUm: between(minY - 2_000, maxY + 2_000) };
      let to = { xUm: between(minX - 2_000, maxX + 2_000), yUm: between(minY - 2_000, maxY + 2_000) };
      // Three of four cuts run along x or y, as in the view
      if (c % 4 < 3) to = c % 2 ? { ...to, yUm: from.yUm } : { ...to, xUm: from.xUm };
      const cut = makeCutLine(from, to);
      const faces = computeSection(scene.solids, cut);
      const bySolid = new Map<number, SectionFace<ShieldSolid>[]>();
      for (const f of faces) bySolid.set(f.solid.id, [...(bySolid.get(f.solid.id) ?? []), f]);
      for (let i = 0; i < 40; i++) {
        const f = i % 2 && faces.length > 0 ? faces[Math.floor(rnd() * faces.length)] : { s0Um: 0, s1Um: cut.lengthUm, z0Um: minZ, z1Um: maxZ };
        const s = between(f.s0Um - 0.2 * (f.s1Um - f.s0Um), f.s1Um + 0.2 * (f.s1Um - f.s0Um));
        const z = between(f.z0Um - 0.2 * (f.z1Um - f.z0Um), f.z1Um + 0.2 * (f.z1Um - f.z0Um));
        if (s <= 0 || s >= cut.lengthUm) continue;
        const { xUm, yUm } = pointOnCut(cut, s);
        for (const o of scene.solids) {
          const depth = depthInside(o, xUm, yUm, z);
          if (Math.abs(depth) < (o.shape === 'log' || o.shape === 'cone' ? CURVE_TOLERANCE_UM : FLAT_TOLERANCE_UM)) continue;
          if (depth > 0) inside++;
          const hit = (bySolid.get(o.id) ?? []).some((face) => inFace(face, s, z));
          if (hit !== depth > 0) wrong.push(`${o.kind} ${o.shape} of ${o.refDes ?? o.ownerId} at ${xUm}, ${yUm}, ${z}: depth ${depth}`);
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(inside).toBeGreaterThan(1_000);
  });

  it.each(['x', 'y'] as const)('along %s the side view shows what a line of sight meets first', (axis) => {
    const rnd = makeRandom(11);
    const shield = scene.shieldBoundsUm;
    const range = axis === 'x' ? ([shield.minY, shield.maxY] as const) : ([shield.minX, shield.maxX] as const);
    const view = computeSideView(scene.solids, axis, range);
    const shown = new Set(view.map((g) => g.solid.ownerId));
    const solids = scene.solids.filter((o) => !o.sideHidden);
    for (const o of solids) if (o.board === 'shield') expect(shown, o.ownerId).toContain(o.ownerId);

    const reached = solids.filter((o) => {
      const b = solidBoundsUm(o);
      return axis === 'x' ? b.maxY >= range[0] && b.minY <= range[1] : b.maxX >= range[0] && b.minX <= range[1];
    });
    // Between two pins of a header the plastic has 0.04 mm of air, which the picture closes
    const plastic = reached.filter((o) => o.sideStrip !== undefined).map(solidBoundsUm);
    const seams = plastic.flatMap((b) => (axis === 'x' ? [b.minX, b.maxX] : [b.minY, b.maxY]));
    let rays = 0;
    const wrong: string[] = [];
    for (let i = 0; i < 9_000; i++) {
      const g = view[Math.floor(rnd() * view.length)];
      const s = g.s0Um + (rnd() * 1.2 - 0.1) * (g.s1Um - g.s0Um);
      const z = g.z0Um + (rnd() * 1.2 - 0.1) * (g.z1Um - g.z0Um);
      if (seams.some((v) => Math.abs(s - v) < 30)) continue;
      const drawn = view.filter((q) => inSilhouette(q, s, z)).pop()?.solid;
      let first: ShieldSolid | undefined;
      let near = -Infinity;
      for (const o of reached) {
        const at = entersAt(o, axis, s, z);
        if (at !== null && at > near + 1e-6) [first, near] = [o, at];
      }
      rays++;
      // Inside one part the order does not matter, nor between two parts at the same distance
      if (component(drawn) === component(first)) continue;
      if (drawn && first && Math.abs((entersAt(drawn, axis, s, z) ?? Infinity) - near) < 1e-3) continue;
      wrong.push(`${drawn?.label ?? drawn?.ownerId} (${drawn?.kind} ${drawn?.shape}) drawn instead of ${first?.label ?? first?.ownerId} (${first?.kind} ${first?.shape}) at ${Math.round(s)}, ${Math.round(z)}`);
    }
    expect(wrong).toEqual([]);
    expect(rays).toBeGreaterThan(5_000);
  });
});
