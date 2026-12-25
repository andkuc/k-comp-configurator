// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Independent Answers for the Section Tests (#161): "Is This Point Inside?" & "Where Does a Line of Sight Enter?" From Distance Formulas
import type { SectionSolid } from '../../core/shield';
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

/** Positive inside a solid, negative outside, small near its surface (µm). */
export function depthInside(o: SectionSolid, x: number, y: number, z: number): number {
  const height = Math.min(z - o.z0Um, o.z1Um - z);
  let v: number;
  if (o.shape === 'box') v = Math.min(x - o.minX, o.maxX - x, y - o.minY, o.maxY - y);
  else if (o.shape === 'post') v = o.radiusUm - Math.hypot(x - o.xUm, y - o.yUm);
  else if (o.shape === 'bar') v = o.radiusUm - segmentDistance(x, y, o.from, o.to);
  else if (o.shape === 'cone') v = coneRadius(o, z) - Math.hypot(x - o.xUm, y - o.yUm);
  else if (o.shape === 'log') {
    const [along, aside] = o.axis === 'x' ? [x - o.xUm, y - o.yUm] : [y - o.yUm, x - o.xUm];
    v = Math.min(o.halfLengthUm - Math.abs(along), logRadius(o, along) - Math.hypot(aside, z - (o.z0Um + o.z1Um) / 2));
  } else {
    if (height < 0) return height;
    v = (insideRings(x, y, o.rings) ? 1 : -1) * Math.min(...edgesOf(o.rings).map(([p, q]) => segmentDistance(x, y, p, q)));
  }
  for (const h of o.holes ?? []) v = Math.min(v, Math.hypot(x - h.xUm, y - h.yUm) - h.radiusUm);
  return Math.min(v, height);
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
  if (o.axis === axis) {
    const r = logRadius(o, s - c);
    if (Math.abs(s - c) >= o.halfLengthUm || Math.abs(height) >= r) return null;
    const half = Math.sqrt(r * r - height * height);
    return nearest(d - half, d + half);
  }
  // Seen along its axis: the whole length lies on one line of sight, as far as the radius there reaches
  const off = Math.hypot(s - c, height);
  const steps = Array.from({ length: 401 }, (_, i) => (i / 200 - 1) * o.halfLengthUm).filter((way) => logRadius(o, way) > off);
  return nearest(...steps.map((way) => d + way));
}
