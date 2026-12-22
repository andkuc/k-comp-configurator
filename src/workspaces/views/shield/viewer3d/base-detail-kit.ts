// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Render-only detail kit for baseboard 3D bodies: typed parts in board mm, always clamped into their primitive's AABB
import type { Body3dPrimitive } from '../../../../types';

export type Vec3 = readonly [number, number, number];
/**
 * Board axis the unit geometry's local "up" (three.js +Y) is mapped to; z is the board's vertical. The negative axes
 * flip asymmetric geometries (`cone`, `dome`): `-y` for solder fillets on a north-facing upright module, `-z` under a board.
 */
export type DetailAxis = 'x' | 'y' | 'z' | '-y' | '-z';
/** Quarter turns about the geometry's local up axis, applied before the axis mapping. */
export type Yaw = 0 | 1 | 2 | 3;
export type CylGeo = 'cyl6' | 'cyl8' | 'cyl12' | 'cyl16' | 'cyl24';
/**
 * Shared unit geometries, each inside the unit cube [-0.5, 0.5]³ so a part's AABB is exactly `min..max`.
 * `dome` = upper half ellipsoid, `ball` = ellipsoid, `cone` = truncated cone (solder fillet, top radius half the base),
 * `dcyl` = TO-92 D-profile (flat face towards local +X),
 * `tab:<ru>:<rv>:<vc>` = TO-220 tab plate with an elliptical (after scaling: round) hole.
 */
export type DetailGeo = 'box' | CylGeo | 'dome' | 'ball' | 'cone' | 'dcyl' | `tab:${string}`;

/**
 * Material key `<finish>:#rrggbb`. Finishes: plastic, satin, gloss, matte, metal, gold, glass, led, hit.
 */
export type DetailMat = string;

export interface DetailPart {
  readonly bodyId: string;
  readonly geo: DetailGeo;
  readonly mat: DetailMat;
  readonly axis: DetailAxis;
  readonly yaw: Yaw;
  /** AABB of the part in board mm (x, y = board plane, z = up). */
  readonly min: Vec3;
  readonly max: Vec3;
  readonly shadow: boolean;
}

export interface BoundsMm {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
  readonly z0: number;
  readonly z1: number;
}

export interface DetailCtx {
  readonly bodyId: string;
  readonly label: string;
  /** World-space primitive (µm) as stored in the assembly IR. */
  readonly prim: Body3dPrimitive;
  /** The primitive's AABB in mm (from the assembly IR, the single source of truth for collisions). */
  readonly b: BoundsMm;
  /** Other base-board primitives sharing the label's first token (e.g. `D1_Z`), for pin-side lookups. */
  readonly siblings: ReadonlyArray<Body3dPrimitive>;
  /** Base-board outline bounds in mm (for "which end faces the board edge"). */
  readonly board: { readonly x0: number; readonly x1: number; readonly y0: number; readonly y1: number } | null;
}

export interface PartOpts {
  readonly axis?: DetailAxis;
  readonly yaw?: Yaw;
  readonly shadow?: boolean;
}

const EPS = 1e-4;

/** Collects parts of one body; every part is clamped into the body AABB (the containment guarantee). */
export class PartSink {
  readonly parts: DetailPart[] = [];
  constructor(private readonly ctx: DetailCtx) {}

  add(geo: DetailGeo, mat: DetailMat, min: Vec3, max: Vec3, o: PartOpts = {}): void {
    const b = this.ctx.b;
    const lo: Vec3 = [Math.max(b.x0, min[0]), Math.max(b.y0, min[1]), Math.max(b.z0, min[2])];
    const hi: Vec3 = [Math.min(b.x1, max[0]), Math.min(b.y1, max[1]), Math.min(b.z1, max[2])];
    if (hi[0] - lo[0] < EPS || hi[1] - lo[1] < EPS || hi[2] - lo[2] < EPS) return;
    this.parts.push({
      bodyId: this.ctx.bodyId,
      geo,
      mat,
      axis: o.axis ?? 'z',
      yaw: o.yaw ?? 0,
      min: lo,
      max: hi,
      shadow: o.shadow ?? true
    });
  }

  box(mat: DetailMat, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, o: PartOpts = {}): void {
    this.add('box', mat, [x0, y0, z0], [x1, y1, z1], o);
  }

  /** Vertical cylinder centred on (cx, cy). */
  cylZ(geo: CylGeo | 'dome', mat: DetailMat, cx: number, cy: number, d: number, z0: number, z1: number, o: PartOpts = {}): void {
    this.add(geo, mat, [cx - d / 2, cy - d / 2, z0], [cx + d / 2, cy + d / 2, z1], o);
  }

  /** Horizontal cylinder along `axis` from a0 to a1, centred on `c` (other plane axis) and `zc`. */
  cylH(geo: CylGeo, mat: DetailMat, axis: 'x' | 'y', a0: number, a1: number, c: number, zc: number, d: number, o: PartOpts = {}): void {
    const r = d / 2;
    if (axis === 'x') this.add(geo, mat, [a0, c - r, zc - r], [a1, c + r, zc + r], { ...o, axis: 'x' });
    else this.add(geo, mat, [c - r, a0, zc - r], [c + r, a1, zc + r], { ...o, axis: 'y' });
  }

  /**
   * Box given in a long/short frame: `longIsX` maps long → x and short → y (otherwise swapped).
   */
  boxLS(mat: DetailMat, longIsX: boolean, l0: number, l1: number, s0: number, s1: number, z0: number, z1: number, o: PartOpts = {}): void {
    if (longIsX) this.box(mat, l0, l1, s0, s1, z0, z1, o);
    else this.box(mat, s0, s1, l0, l1, z0, z1, o);
  }
}

/** Long/short frame of a box primitive in the board plane. */
export interface PlanFrame {
  readonly longIsX: boolean;
  readonly l0: number;
  readonly l1: number;
  readonly s0: number;
  readonly s1: number;
  readonly L: number;
  readonly S: number;
  readonly lc: number;
  readonly sc: number;
}

export function planFrame(b: BoundsMm): PlanFrame {
  const longIsX = b.x1 - b.x0 >= b.y1 - b.y0;
  const [l0, l1, s0, s1] = longIsX ? [b.x0, b.x1, b.y0, b.y1] : [b.y0, b.y1, b.x0, b.x1];
  return { longIsX, l0, l1, s0, s1, L: l1 - l0, S: s1 - s0, lc: (l0 + l1) / 2, sc: (s0 + s1) / 2 };
}

export function cylGeoForSides(sides: number | undefined, diameterMm: number): CylGeo {
  const s = sides ?? (diameterMm >= 10 ? 24 : 16);
  if (s <= 6) return 'cyl6';
  if (s <= 8) return 'cyl8';
  if (s <= 12) return 'cyl12';
  if (s <= 16) return 'cyl16';
  return 'cyl24';
}

/** Normalised `#rrggbb` (falls back to slate for missing/invalid colours). */
export function normHex(hex: string | undefined, fallback = '#64748b'): string {
  const raw = (hex || '').trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(raw)) return raw;
  if (/^#[0-9a-f]{3}$/.test(raw)) return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`;
  return fallback;
}

/** Scales an `#rrggbb` colour's channels by `f` (darken < 1 < lighten). */
export function shadeHex(hex: string, f: number): string {
  const n = parseInt(normHex(hex).slice(1), 16);
  const ch = (v: number): string => Math.max(0, Math.min(255, Math.round(v * f))).toString(16).padStart(2, '0');
  return `#${ch((n >> 16) & 255)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
}

/** Centre of a primitive in board mm (box: plan centre; cylinder: its axis point). */
export function primCenterMm(p: Body3dPrimitive): { x: number; y: number } {
  if (p.shape === 'box') return { x: (p.xUm + p.widthUm / 2) / 1000, y: (p.yUm + p.depthUm / 2) / 1000 };
  return { x: p.xUm / 1000, y: p.yUm / 1000 };
}

/** The label's first token (`R16_Z (220R) Resistor` → `R16_Z`). */
export function labelRef(label: string): string {
  return (label.trim().split(/\s+/)[0] || '').toLowerCase();
}
