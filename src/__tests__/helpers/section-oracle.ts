// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Independent Answers for the Section Tests (#161): "Is This Point Inside?" & "Where Does a Line of Sight Enter?" From Distance Formulas
import { solidBoundsUm, type SectionSolid } from '../../core/shield';
import type { PointUm } from '../../types';

/** Deterministic random numbers in 0..1. */
export function makeRandom(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648;
}

function segmentDistance(x: number, y: number, a: PointUm, b: PointUm): number {
  const l2 = (b.xUm - a.xUm) ** 2 + (b.yUm - a.yUm) ** 2;
  const t = l2 ? Math.max(0, Math.min(1, ((x - a.xUm) * (b.xUm - a.xUm) + (y - a.yUm) * (b.yUm - a.yUm)) / l2)) : 0;
  return Math.hypot(x - a.xUm - t * (b.xUm - a.xUm), y - a.yUm - t * (b.yUm - a.yUm));
}

type Rings = ReadonlyArray<ReadonlyArray<PointUm>>;
const edgesOf = (rings: Rings): Array<[PointUm, PointUm]> => rings.flatMap((r) => r.map((p, i): [PointUm, PointUm] => [r[(i || r.length) - 1], p]));

export function insideRings(x: number, y: number, rings: Rings): boolean {
  const crossed = edgesOf(rings).filter(
    ([p, q]) => q.yUm > y !== p.yUm > y && x < ((p.xUm - q.xUm) * (y - q.yUm)) / (p.yUm - q.yUm) + q.xUm
  );
  return crossed.length % 2 === 1;
}

const mix = (from: number, to: number, way: number): number => from + (to - from) * way;

function coneRadius(o: Extract<SectionSolid, { shape: 'cone' }>, z: number): number {
  const way = (z - o.z0Um) / (o.z1Um - o.z0Um);
  return o.narrow === 'up' ? mix(o.radiusUm, o.tipRadiusUm, way) : mix(o.tipRadiusUm, o.radiusUm, way);
}

function logRadius(o: Extract<SectionSolid, { shape: 'log' }>, along: number): number {
  if (!o.taper) return o.radiusUm;
  const way = (along / o.halfLengthUm + 1) / 2;
  return o.taper.towards === 1 ? mix(o.radiusUm, o.taper.tipRadiusUm, way) : mix(o.taper.tipRadiusUm, o.radiusUm, way);
}

/** Way along the axis of a lying cylinder and beside it, by the angle that the axis has from x. */
function alongAxis(o: Extract<SectionSolid, { shape: 'log' }>, x: number, y: number): [along: number, aside: number] {
  const angle = (((o.axis === 'x' ? 0 : 90) + (o.turnDeg ?? 0)) * Math.PI) / 180;
  const [away, bearing] = [Math.hypot(x - o.xUm, y - o.yUm), Math.atan2(y - o.yUm, x - o.xUm)];
  return [away * Math.cos(bearing - angle), away * Math.sin(bearing - angle)];
}

/** Positive inside a solid, negative outside, small near its surface (µm). */
export function depthInside(o: SectionSolid, x: number, y: number, z: number): number {
  const height = Math.min(z - o.z0Um, o.z1Um - z);
  let v: number;
  if (o.shape === 'box') v = Math.min(x - o.minX, o.maxX - x, y - o.minY, o.maxY - y);
  else if (o.shape === 'post') v = o.radiusUm - Math.hypot(x - o.xUm, y - o.yUm);
  else if (o.shape === 'bar') v = o.radiusUm - segmentDistance(x, y, o.from, o.to);
  else if (o.shape === 'cone') v = coneRadius(o, z) - Math.hypot(x - o.xUm, y - o.yUm);
  else if (o.shape === 'log') {
    const [along, aside] = alongAxis(o, x, y);
    v = Math.min(o.halfLengthUm - Math.abs(along), logRadius(o, along) - Math.hypot(aside, z - (o.z0Um + o.z1Um) / 2));
  } else {
    if (height < 0) return height;
    v = (insideRings(x, y, o.rings) ? 1 : -1) * Math.min(...edgesOf(o.rings).map(([p, q]) => segmentDistance(x, y, p, q)));
  }
  for (const h of o.holes ?? []) v = Math.min(v, Math.hypot(x - h.xUm, y - h.yUm) - h.radiusUm);
  return Math.min(v, height);
}

/** How deep two convex solids are in each other: a grid over what their boxes share, made finer around its best point; -1 when the boxes are apart. */
export function commonDepthUm(a: SectionSolid, b: SectionSolid): number {
  const [p, q] = [solidBoundsUm(a), solidBoundsUm(b)];
  const from = [Math.max(p.minX, q.minX), Math.max(p.minY, q.minY), Math.max(a.z0Um, b.z0Um)];
  const to = [Math.min(p.maxX, q.maxX), Math.min(p.maxY, q.maxY), Math.min(a.z1Um, b.z1Um)];
  if (from.some((v, d) => to[d] <= v)) return -1;
  let [low, high, best, at] = [from, to, -Infinity, from];
  for (let round = 0; round < 7 && best < 60; round++) {
    const n = round === 0 ? 8 : 4;
    const step = high.map((v, d) => (v - low[d]) / n);
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) for (let k = 0; k <= n; k++) {
      const point = [low[0] + i * step[0], low[1] + j * step[1], low[2] + k * step[2]] as const;
      const depth = Math.min(depthInside(a, ...point), depthInside(b, ...point));
      if (depth > best) [best, at] = [depth, [...point]];
    }
    low = at.map((v, d) => Math.max(from[d], v - 1.2 * step[d]));
    high = at.map((v, d) => Math.min(to[d], v + 1.2 * step[d]));
  }
  return best;
}

/**
 * Where a line of sight at (s, z) first meets the solid, larger is nearer to the viewer; null when it misses. Across
 * (`x`) it comes from large y, lengthwise (`y`) from small x. Holes are left out: they run upright, nobody looks through.
 */
export function entersAt(o: SectionSolid, axis: 'x' | 'y', s: number, z: number): number | null {
  if (z <= o.z0Um || z >= o.z1Um) return null;
  const across = axis === 'x';
  const nearest = (...depths: number[]): number | null => (depths.length === 0 ? null : across ? Math.max(...depths) : -Math.min(...depths));
  const split = (p: PointUm): [number, number] => (across ? [p.xUm, p.yUm] : [p.yUm, p.xUm]);
  const circle = (p: PointUm, r: number): number[] => {
    const [c, d] = split(p);
    if (Math.abs(s - c) >= r) return [];
    const half = Math.sqrt(r * r - (s - c) ** 2);
    return [d - half, d + half];
  };
  const polygon = (ring: ReadonlyArray<PointUm>): number[] =>
    edgesOf([ring]).flatMap(([p, q]) => {
      const [[a, da], [b, db]] = [split(p), split(q)];
      return a > s !== b > s ? [da + ((db - da) * (s - a)) / (b - a)] : [];
    });

  if (o.shape === 'box') {
    const [lo, hi, d0, d1] = across ? [o.minX, o.maxX, o.minY, o.maxY] : [o.minY, o.maxY, o.minX, o.maxX];
    return s > lo && s < hi ? nearest(d0, d1) : null;
  }
  if (o.shape === 'post') return nearest(...circle(o, o.radiusUm));
  if (o.shape === 'cone') return nearest(...circle(o, coneRadius(o, z)));
  if (o.shape === 'plate') return nearest(...o.rings.flatMap(polygon));
  if (o.shape === 'bar') {
    const l = Math.hypot(o.to.xUm - o.from.xUm, o.to.yUm - o.from.yUm);
    const [nx, ny] = [(-(o.to.yUm - o.from.yUm) / l) * o.radiusUm, ((o.to.xUm - o.from.xUm) / l) * o.radiusUm];
    const at = (p: PointUm, k: number): PointUm => ({ xUm: p.xUm + k * nx, yUm: p.yUm + k * ny });
    const middle = polygon([at(o.from, 1), at(o.to, 1), at(o.to, -1), at(o.from, -1)]);
    return nearest(...circle(o.from, o.radiusUm), ...circle(o.to, o.radiusUm), ...middle);
  }
  const height = z - (o.z0Um + o.z1Um) / 2;
  const [c, d] = split(o);
  // Most lines of sight pass far away
  if (Math.abs(s - c) >= o.halfLengthUm + o.radiusUm) return null;
  if (o.turnDeg) {
    // On the line of sight the way along the axis and the way beside it both change evenly with the depth
    const at = (depth: number): [number, number] => (across ? alongAxis(o, s, depth) : alongAxis(o, depth, s));
    const [[along0, aside0], [along1, aside1]] = [at(d), at(d + 1)];
    const within = (start: number, rate: number, half: number): [number, number] => {
      const ends = [(-half - start) / rate, (half - start) / rate];
      return [Math.min(...ends), Math.max(...ends)];
    };
    const [from, to] = within(along0, along1 - along0, o.halfLengthUm);
    const holds = (depth: number): boolean => Math.hypot(at(d + depth)[1], height) < logRadius(o, at(d + depth)[0]);
    if (!o.taper) {
      if (Math.abs(height) >= o.radiusUm) return null;
      const side = within(aside0, aside1 - aside0, Math.sqrt(o.radiusUm ** 2 - height ** 2));
      const [first, last] = [Math.max(from, side[0]), Math.min(to, side[1])];
      return first < last ? nearest(d + first, d + last) : null;
    }
    const inside = Array.from({ length: 401 }, (_, i) => from + ((to - from) * i) / 400).filter(holds);
    return nearest(...inside.map((depth) => d + depth));
  }
  if (o.axis === axis) {
    const r = logRadius(o, s - c);
    if (Math.abs(s - c) >= o.halfLengthUm || Math.abs(height) >= r) return null;
    const half = Math.sqrt(r * r - height * height);
    return nearest(d - half, d + half);
  }
  // Seen along its axis: the whole length lies on one line of sight, as far as the radius there reaches
  const off = Math.hypot(s - c, height);
  if (off >= o.radiusUm) return null;
  const steps = Array.from({ length: 401 }, (_, i) => (i / 200 - 1) * o.halfLengthUm).filter((way) => logRadius(o, way) > off);
  return nearest(...steps.map((way) => d + way));
}
