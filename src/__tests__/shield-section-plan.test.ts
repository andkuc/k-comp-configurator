// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #163 the Horizontal Cut: Faces Against Points Inside the Solids, the View From Above Against Vertical Lines of Sight, Columns, Stops & Heights
import { describe, expect, it } from 'vitest';
import {
  computeColumn,
  computePlan,
  cutRangeUm,
  findCutStops,
  findPlanLevels,
  findTightSpots,
  buildAirGapMap,
  resolveAllPads,
  solidBoundsUm,
  solidSeenAt,
  type PlanFace,
  type PlanOutline,
  type SectionSolid,
  type ShieldSolid
} from '../core/shield';
import type { ShieldOutlineRectUm } from '../types';
import { depthInside, insideRings, makeRandom } from './helpers/section-oracle';
import { carrierStack, milledStack, oddAnglesStack, padOf, routedStation, type TestStack } from './helpers/section-scenes';

const STACKS: ReadonlyArray<readonly [string, () => TestStack]> = [
  ['the routed weather station on the K-Comp V2', routedStation],
  ['a milled board', milledStack],
  ['a carrier below the ESP32-S3 with every kind of module header', carrierStack],
  ['parts at odd angles', oddAnglesStack]
];

/** Curved outlines are polygons, so points this close to a curved surface do not count. */
const CURVE_TOLERANCE_UM = 25;
const FLAT_TOLERANCE_UM = 1e-2;
const tolerance = (o: SectionSolid): number => (o.shape === 'log' || o.shape === 'cone' ? CURVE_TOLERANCE_UM : FLAT_TOLERANCE_UM);
const isRound = (o: SectionSolid): boolean => o.shape === 'log' || o.shape === 'cone';

function inOutline(f: PlanFace, x: number, y: number): boolean {
  const o: PlanOutline = f.outline;
  if (f.solid.holes?.some((h) => Math.hypot(x - h.xUm, y - h.yUm) < h.radiusUm)) return false;
  if (o.shape === 'box') return x > o.minX && x < o.maxX && y > o.minY && y < o.maxY;
  if (o.shape === 'post') return Math.hypot(x - o.xUm, y - o.yUm) < o.radiusUm;
  if (o.shape === 'plate') return insideRings(x, y, o.rings);
  const [dx, dy] = [o.to.xUm - o.from.xUm, o.to.yUm - o.from.yUm];
  const t = Math.max(0, Math.min(1, ((x - o.from.xUm) * dx + (y - o.from.yUm) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - o.from.xUm - t * dx, y - o.from.yUm - t * dy) < o.radiusUm;
}

/** Most places are far from most outlines, so this comes first; it depends on nothing but the outline itself. */
function boxOf(o: PlanOutline): ShieldOutlineRectUm {
  if (o.shape === 'box') return o;
  const [points, r] = o.shape === 'plate' ? [o.rings.flat(), 0] : o.shape === 'post' ? [[o], o.radiusUm] : [[o.from, o.to], o.radiusUm];
  const [xs, ys] = [points.map((p) => p.xUm), points.map((p) => p.yUm)];
  return { minX: Math.min(...xs) - r, minY: Math.min(...ys) - r, maxX: Math.max(...xs) + r, maxY: Math.max(...ys) + r };
}
type BoxedFace = { readonly f: PlanFace<ShieldSolid>; readonly b: ShieldOutlineRectUm };
const boxed = (f: PlanFace<ShieldSolid>): BoxedFace => ({ f, b: boxOf(f.outline) });
const holds = ({ f, b }: BoxedFace, x: number, y: number): boolean => x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY && inOutline(f, x, y);

/** Highest point of a solid on a vertical line, not above `z`: found by halving, from nothing but "is this point inside?". */
function topBelow(o: SectionSolid, x: number, y: number, z: number): number | null {
  if (o.z0Um >= z) return null;
  const ceiling = Math.min(z, o.z1Um);
  if (!isRound(o)) return depthInside(o, x, y, (o.z0Um + ceiling) / 2) > 0 ? ceiling : null;
  const steps = 60;
  for (let i = 0; i <= steps; i++) {
    const at = ceiling - 1e-6 - ((ceiling - o.z0Um) * i) / steps;
    if (depthInside(o, x, y, at) <= 0) continue;
    if (i === 0) return ceiling;
    let [inside, outside] = [at, at + (ceiling - o.z0Um) / steps];
    for (let k = 0; k < 30; k++) {
      const middle = (inside + outside) / 2;
      if (depthInside(o, x, y, middle) > 0) inside = middle;
      else outside = middle;
    }
    return inside;
  }
  return null;
}

describe.each(STACKS)('#163 %s', (_name, build) => {
  const { scene, assembly } = build();
  const { minZ, maxZ } = assembly.overallBoundsUm;
  const boxes = scene.solids.map((o) => ({ o, box: solidBoundsUm(o) }));
  /** Solids whose box reaches a place, with some room; the exact formula is slow and needs to see only these. */
  const around = (x: number, y: number): ShieldSolid[] =>
    boxes.filter(({ box: b }) => x > b.minX - 50 && x < b.maxX + 50 && y > b.minY - 50 && y < b.maxY + 50).map(({ o }) => o);
  /** Places near a solid, with some around it, so that small parts are hit too. */
  const places = (seed: number) => {
    const rnd = makeRandom(seed);
    const between = (a: number, b: number): number => a + rnd() * (b - a);
    return {
      between,
      next(): [number, number] {
        const b = solidBoundsUm(scene.solids[Math.floor(rnd() * scene.solids.length)]);
        const [w, h] = [b.maxX - b.minX, b.maxY - b.minY];
        return [between(b.minX - 0.2 * w, b.maxX + 0.2 * w), between(b.minY - 0.2 * h, b.maxY + 0.2 * h)];
      }
    };
  };

  it('the cut faces hold exactly the points that lie inside a solid at this height', () => {
    const { between, next } = places(5);
    const wrong: string[] = [];
    let inside = 0;
    for (let level = 0; level < 60; level++) {
      const z = between(minZ - 500, maxZ + 500);
      const cut = new Map(computePlan(scene.solids, z).filter((f) => f.state === 'cut').map((f) => [f.solid.id, boxed(f)]));
      for (let i = 0; i < 120; i++) {
        const [x, y] = next();
        const near = new Set(around(x, y));
        for (const o of scene.solids) {
          const face = cut.get(o.id);
          const isIn = !!face && holds(face, x, y);
          const depth = near.has(o) && z > o.z0Um - 50 && z < o.z1Um + 50 ? depthInside(o, x, y, z) : -50;
          if (Math.abs(depth) < tolerance(o)) continue;
          if (depth > 0) inside++;
          if (isIn !== depth > 0) wrong.push(`${o.kind} ${o.shape} of ${o.refDes ?? o.ownerId} at ${x}, ${y}, ${z}: depth ${depth}`);
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(inside).toBeGreaterThan(1_000);
  });

  it.each([['above everything and the stops', 9], ['heights in between', 10], ['more heights in between', 11]] as const)('looking down from %s, the last thing drawn at a place is the first one that a line of sight meets', (where, seed) => {
    const { between, next } = places(seed);
    const heights = where.startsWith('above')
      ? [maxZ + 1_000, ...findPlanLevels(scene, maxZ + 1_000).map((l) => l.zUm)]
      : Array.from({ length: 15 }, () => between(minZ, maxZ));
    const wrong: string[] = [];
    let seen = 0;
    for (const z of heights) {
      // The last one drawn comes first here
      const faces = computePlan(scene.solids, z).filter((f) => f.state !== 'above').reverse().map(boxed);
      for (let i = 0; i < 160; i++) {
        const [x, y] = next();
        const near = around(x, y);
        if (near.some((o) => o.z0Um < z && Math.abs(depthInside(o, x, y, Math.min(z, o.z1Um) - 1)) < tolerance(o) && o.z1Um - o.z0Um > 2)) continue;
        // At its foot a solder cone is too low for the steps of the halving
        if (near.some((o) => o.shape === 'cone' && Math.abs(Math.hypot(x - o.xUm, y - o.yUm) - o.radiusUm) < tolerance(o))) continue;
        const drawn = faces.find((face) => holds(face, x, y))?.f.solid;
        let first: ShieldSolid | undefined;
        let top = -Infinity;
        for (const o of near) {
          const at = topBelow(o, x, y, z);
          if (at !== null && at >= top - 1e-3) [first, top] = [o, Math.max(top, at)];
        }
        seen++;
        const seenAt = solidSeenAt(scene.solids, x, y, z);
        // Two parts that end at the same height cover each other as they like
        const sameHeight = (o: ShieldSolid | null | undefined): boolean => !!o && Math.abs((topBelow(o, x, y, z) ?? -Infinity) - top) < 1;
        // The rim of a solder cone stands in the copper of its pad (35 µm): they go through each other, so neither is on top
        const inOwnPad = drawn?.kind === 'joint' && first?.kind === 'copper' && drawn.ownerId === first.ownerId;
        if (drawn?.id !== first?.id && !sameHeight(drawn) && !inOwnPad) wrong.push(`${drawn?.kind} ${drawn?.shape} of ${drawn?.ownerId} drawn instead of ${first?.kind} ${first?.shape} of ${first?.ownerId} at ${Math.round(x)}, ${Math.round(y)}, ${Math.round(z)}`);
        if (seenAt?.id !== first?.id && !sameHeight(seenAt)) wrong.push(`seen: ${seenAt?.kind} of ${seenAt?.ownerId} instead of ${first?.kind} of ${first?.ownerId}`);
      }
    }
    expect(wrong).toEqual([]);
    expect(seen).toBeGreaterThan(700);
  });

  it('a column names what is at each height, without gaps or overlaps', () => {
    const { between, next } = places(3);
    const wrong: string[] = [];
    let named = 0;
    for (let i = 0; i < 300; i++) {
      const [x, y] = next();
      const column = computeColumn(scene.solids, x, y);
      const here = around(x, y);
      column.forEach((l, k) => {
        expect(l.z1Um).toBeGreaterThan(l.z0Um);
        if (k > 0) expect(l.z1Um).toBeCloseTo(column[k - 1].z0Um, 6);
      });
      if (column.length > 0) expect([column[0].solid, column[column.length - 1].solid]).not.toContain(null);
      for (let k = 0; k < 12; k++) {
        const z = between(minZ, maxZ);
        const near = here.map((o) => ({ o, depth: z > o.z0Um - 50 && z < o.z1Um + 50 ? depthInside(o, x, y, z) : -50 }));
        if (near.some(({ o, depth }) => Math.abs(depth) < tolerance(o))) continue;
        const inner = near.filter(({ depth }) => depth > 0).pop()?.o;
        const layer = column.find((l) => l.z0Um < z && z < l.z1Um);
        if (inner) named++;
        if ((layer?.solid?.id ?? null) !== (inner?.id ?? null)) wrong.push(`${layer?.solid?.kind ?? 'air'} instead of ${inner?.kind ?? 'air'} at ${x}, ${y}, ${z}`);
      }
    }
    expect(wrong).toEqual([]);
    expect(named).toBeGreaterThan(300);
  });
});

describe('#163 stops and heights', () => {
  const stack = routedStation();
  const spots = findTightSpots(buildAirGapMap(stack.scene), 2_600);
  const stopsAlong = (axis: 'x' | 'y') => findCutStops({ spots, pads: resolveAllPads(stack.doc), vias: stack.doc.vias }, axis);

  it.each(['x', 'y'] as const)('along %s there is a stop at each tight spot, row of pins and via, in order and inside the range', (axis) => {
    const stops = stopsAlong(axis);
    const at = stops.map((s) => s.atUm);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    at.slice(1).forEach((v, i) => expect(v - at[i]).toBeGreaterThanOrEqual(450));
    const pin = padOf(stack.doc, 'R1.1');
    const lead = stops.find((s) => s.spots.some((t) => t.upper.refDes === 'R1'))!;
    expect(lead.atUm).toBe(axis === 'x' ? pin.yUm : pin.xUm);
    expect(stops.flatMap((s) => s.spots)).toHaveLength(spots.length);
    const onLine = (id: string): boolean => stops.some((s) => s.partIds.includes(id));
    const [io, r1] = ['HDR_IO_H', 'R1'].map((ref) => stack.doc.parts.find((p) => p.refDes === ref)!.id);
    // The header lies across, the resistor lengthwise
    expect([onLine(io), onLine(r1)]).toEqual([axis === 'x', axis === 'y']);
    const vias = new Set(stops.flatMap((s) => s.viaNetIds));
    expect(vias).toEqual(new Set(stack.doc.vias.map((v) => v.netId)));
    const [from, to] = cutRangeUm(stack.scene, axis);
    for (const s of stops.filter((q) => q.spots.length > 0)) expect(s.atUm > from && s.atUm < to).toBe(true);
  });

  it('has ten heights on a plug-in Shield, each inside what it is named after', () => {
    const levels = findPlanLevels(stack.scene, 40_000);
    expect(levels.map((l) => l.id)).toEqual([
      'top', 'module-boards', 'shield-parts', 'copper-top', 'shield-board', 'copper-bottom', 'lead-tips', 'header-pins', 'header-sockets', 'base-board'
    ]);
    const cutAt = (id: string) => computePlan(stack.scene.solids, levels.find((l) => l.id === id)!.zUm).filter((f) => f.state === 'cut').map((f) => f.solid);
    expect(cutAt('top')).toEqual([]);
    expect(cutAt('copper-top').filter((o) => o.kind === 'copper').every((o) => o.layer === 'F.Cu')).toBe(true);
    expect(cutAt('copper-bottom').some((o) => o.kind === 'copper' && o.layer === 'B.Cu')).toBe(true);
    expect(cutAt('lead-tips').some((o) => o.kind === 'lead' && o.refDes === 'R1')).toBe(true);
    // Below the ends of the solder and above the ends of the leads
    expect(cutAt('lead-tips').some((o) => o.kind === 'joint')).toBe(false);
    expect(cutAt('header-pins').some((o) => o.kind === 'housing' && o.mating && o.board === 'shield')).toBe(true);
    expect(cutAt('header-sockets').some((o) => o.kind === 'housing' && o.mating && o.board === 'base')).toBe(true);
    expect(cutAt('base-board').some((o) => o.kind === 'board' && o.board === 'base')).toBe(true);
  });

  it('on a carrier the board on top and its parts have their own heights', () => {
    const { scene } = carrierStack();
    const levels = findPlanLevels(scene, 40_000);
    const ids = levels.map((l) => l.id);
    expect(ids).toContain('base-parts');
    expect(ids.indexOf('base-parts')).toBeLessThan(ids.indexOf('base-board'));
    expect(ids.indexOf('base-board')).toBeLessThan(ids.indexOf('shield-board'));
    expect(levels.map((l) => l.zUm)).toEqual(levels.map((l) => l.zUm).sort((a, b) => b - a));
  });
});
