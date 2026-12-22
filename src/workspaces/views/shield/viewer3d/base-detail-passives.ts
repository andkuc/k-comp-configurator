// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Baseboard detail models: axial resistors (colour bands), diodes, capacitors, LEDs, polyfuse, TO-92 & crystal
import { computeResistorColorBands, parseResistanceOhm } from '../../../../core/circuit';
import {
  type DetailCtx,
  type Yaw,
  PartSink,
  normHex,
  planFrame,
  primCenterMm
} from './base-detail-kit';

const TIN = 'metal:#cbd5e1';

interface AxialFrame {
  readonly axis: 'x' | 'y';
  readonly a0: number;
  readonly L: number;
  readonly c: number;
  readonly zc: number;
  readonly D: number;
}

function axialFrame(ctx: DetailCtx): AxialFrame | null {
  const p = ctx.prim;
  if (p.shape !== 'cylinder' || (p.axis !== 'x' && p.axis !== 'y')) return null;
  const b = ctx.b;
  const axis = p.axis;
  const [a0, a1, c0, c1] = axis === 'x' ? [b.x0, b.x1, b.y0, b.y1] : [b.y0, b.y1, b.x0, b.x1];
  return { axis, a0, L: a1 - a0, c: (c0 + c1) / 2, zc: (b.z0 + b.z1) / 2, D: b.z1 - b.z0 };
}

/** Segment [t0, t1] (fractions of the length) of an axial body with diameter `D * dScale`. */
function axialSeg(s: PartSink, f: AxialFrame, mat: string, t0: number, t1: number, dScale: number, shadow = true): void {
  s.cylH('cyl16', mat, f.axis, f.a0 + t0 * f.L, f.a0 + t1 * f.L, f.c, f.zc, f.D * dScale, { shadow });
}

/** Metal-film resistor: thicker end caps, slimmer middle, 5 colour bands from the value in the label. */
export function buildResistor(ctx: DetailCtx): PartSink | null {
  const f = axialFrame(ctx);
  if (!f) return null;
  const s = new PartSink(ctx);
  const body = `satin:${normHex(ctx.prim.colorHex, '#6cb4ee')}`;
  axialSeg(s, f, body, 0, 0.2, 0.96);
  axialSeg(s, f, body, 0.2, 0.8, 0.84);
  axialSeg(s, f, body, 0.8, 1, 0.96);
  const value = ctx.label.match(/\(([^)]+)\)/)?.[1] ?? '';
  const ohms = parseResistanceOhm(value);
  if (ohms !== null) {
    const bands = computeResistorColorBands(ohms, 1).bands.slice(0, 5);
    const centers = [0.12, 0.29, 0.4, 0.51, 0.88];
    bands.forEach((band, i) => {
      const onCap = i === 0 || i === 4;
      axialSeg(s, f, `plastic:${normHex(band.hex)}`, centers[i] - 0.035, centers[i] + 0.035, onCap ? 1 : 0.88, false);
    });
  }
  return s;
}

/** Glass signal diode (DO-35): translucent body, visible die slug, black cathode ring on the `Pin K` side. */
export function buildGlassDiode(ctx: DetailCtx): PartSink | null {
  const f = axialFrame(ctx);
  if (!f) return null;
  const s = new PartSink(ctx);
  axialSeg(s, f, `glass:${normHex(ctx.prim.colorHex, '#ea580c')}`, 0, 1, 0.92);
  axialSeg(s, f, 'metal:#94a3b8', 0.36, 0.64, 0.42, false);
  const pinK = ctx.siblings.find((p) => /\bpin\s*k\b/i.test(p.label || ''));
  let kAtEnd = true;
  if (pinK) {
    const kc = primCenterMm(pinK);
    const bodyMid = f.a0 + f.L / 2;
    kAtEnd = (f.axis === 'x' ? kc.x : kc.y) >= bodyMid;
  }
  if (kAtEnd) axialSeg(s, f, 'plastic:#0f172a', 0.74, 0.88, 1, false);
  else axialSeg(s, f, 'plastic:#0f172a', 0.12, 0.26, 1, false);
  return s;
}

/** Ceramic (multilayer/disc) capacitor in a dipped epoxy blob with a drip neck. */
export function buildCeramicCap(ctx: DetailCtx): PartSink | null {
  if (ctx.prim.shape !== 'box') return null;
  const b = ctx.b;
  const fr = planFrame(b);
  const s = new PartSink(ctx);
  const mat = `satin:${normHex(ctx.prim.colorHex, '#f59e0b')}`;
  const h = b.z1 - b.z0;
  s.add('ball', mat, [b.x0, b.y0, b.z0 + h * 0.05], [b.x1, b.y1, b.z1]);
  s.boxLS(mat, fr.longIsX, fr.lc - fr.L * 0.36, fr.lc + fr.L * 0.36, fr.sc - fr.S * 0.22, fr.sc + fr.S * 0.22, b.z0, b.z0 + h * 0.35, {
    shadow: false
  });
  return s;
}

/** Radial electrolytic: rubber seal, sleeve with bead groove and polarity stripe with minus marks. */
export function buildElectrolytic(ctx: DetailCtx): PartSink | null {
  if (ctx.prim.shape !== 'cylinder' || (ctx.prim.axis && ctx.prim.axis !== 'z')) return null;
  const b = ctx.b;
  const D = b.x1 - b.x0;
  const cx = (b.x0 + b.x1) / 2;
  const cy = (b.y0 + b.y1) / 2;
  const H = b.z1 - b.z0;
  if (H < 3) return null;
  const s = new PartSink(ctx);
  const sleeve = `satin:${normHex(ctx.prim.colorHex, '#1e293b')}`;
  s.cylZ('cyl16', 'matte:#0b0f19', cx, cy, D * 0.9, b.z0, b.z0 + 0.4);
  s.cylZ('cyl16', sleeve, cx, cy, D * 0.97, b.z0 + 0.4, b.z0 + 1.2);
  s.cylZ('cyl16', sleeve, cx, cy, D * 0.88, b.z0 + 1.2, b.z0 + 1.7);
  s.cylZ('cyl16', sleeve, cx, cy, D * 0.97, b.z0 + 1.7, b.z1);
  // Polarity stripe (radially just proud of the sleeve, still inside the square AABB) with "−" marks on the minus
  // side; the board bodies carry no pins, and the K-Comp V2 electrolytics all have their minus lead towards +y
  // (towards the bottom edge in the top view)
  s.box('satin:#cbd5e1', cx - D * 0.16, cx + D * 0.16, cy + D * 0.3, cy + D * 0.49, b.z0 + 0.6, b.z1 - 0.15);
  for (let i = 0; i < 3; i++) {
    const zc = b.z0 + H * (0.3 + i * 0.22);
    s.box('plastic:#1e293b', cx - D * 0.07, cx + D * 0.07, cy + D * 0.49, cy + D * 0.5, zc - 0.13, zc + 0.13, { shadow: false });
  }
  return s;
}

/** Aluminium can top of an electrolytic with the stamped vent cross. */
export function buildCapTop(ctx: DetailCtx): PartSink | null {
  if (ctx.prim.shape !== 'cylinder') return null;
  const b = ctx.b;
  const D = b.x1 - b.x0;
  const cx = (b.x0 + b.x1) / 2;
  const cy = (b.y0 + b.y1) / 2;
  const s = new PartSink(ctx);
  const H = b.z1 - b.z0;
  const ventH = H >= 0.12 ? 0.06 : 0;
  s.cylZ('cyl16', `metal:${normHex(ctx.prim.colorHex, '#cbd5e1')}`, cx, cy, D, b.z0, b.z1 - ventH, { shadow: false });
  if (ventH > 0) {
    const half = D * 0.31;
    const w = D * 0.05;
    s.box('plastic:#64748b', cx - half, cx + half, cy - w, cy + w, b.z1 - ventH, b.z1, { shadow: false });
    s.box('plastic:#64748b', cx - w, cx + w, cy - half, cy + half, b.z1 - ventH, b.z1, { shadow: false });
  }
  return s;
}

/** Through-hole LED: legs, collar, body, dome and the visible lead frame (anvil + post) inside. */
export function buildLed(ctx: DetailCtx): PartSink | null {
  if (ctx.prim.shape !== 'cylinder' || (ctx.prim.axis && ctx.prim.axis !== 'z')) return null;
  const b = ctx.b;
  const D = b.x1 - b.x0;
  const cx = (b.x0 + b.x1) / 2;
  const cy = (b.y0 + b.y1) / 2;
  const legH = D >= 4.5 ? 1.0 : 0.8;
  const collarH = legH;
  const domeH = D * 0.44;
  const bodyTop = b.z1 - domeH;
  if (bodyTop <= b.z0 + legH + collarH) return null;
  const s = new PartSink(ctx);
  const lens = `led:${normHex(ctx.prim.colorHex, '#ef4444')}`;
  const legDx = Math.min(1.27, D / 2 - 0.3);
  for (const dx of [-legDx, legDx]) s.cylZ('cyl8', TIN, cx + dx, cy, 0.45, b.z0, b.z0 + legH, { shadow: false });
  const zCol = b.z0 + legH;
  s.cylZ('cyl24', lens, cx, cy, D, zCol, zCol + collarH);
  s.cylZ('cyl24', lens, cx, cy, D * 0.88, zCol + collarH, bodyTop);
  s.cylZ('dome', lens, cx, cy, D * 0.88, bodyTop, b.z1);
  const frameTop = zCol + collarH + (bodyTop - zCol - collarH) * 0.55;
  s.box(TIN, cx - D * 0.26, cx - D * 0.05, cy - D * 0.07, cy + D * 0.07, zCol, frameTop, { shadow: false });
  s.box(TIN, cx + D * 0.08, cx + D * 0.17, cy - D * 0.05, cy + D * 0.05, zCol, zCol + (frameTop - zCol) * 0.85, { shadow: false });
  return s;
}

/** Radial polyfuse: dipped epoxy disc standing on edge across its thin axis. */
export function buildRadialDisc(ctx: DetailCtx): PartSink | null {
  if (ctx.prim.shape !== 'box') return null;
  const b = ctx.b;
  const fr = planFrame(b);
  const d = Math.min(fr.L, b.z1 - b.z0);
  const zc = (b.z0 + b.z1) / 2;
  const s = new PartSink(ctx);
  const mat = `satin:${normHex(ctx.prim.colorHex, '#d97706')}`;
  // Thin plan axis is the disc axis
  if (fr.longIsX) s.cylH('cyl24', mat, 'y', fr.s0, fr.s1, fr.lc, zc, d);
  else s.cylH('cyl24', mat, 'x', fr.s0, fr.s1, fr.lc, zc, d);
  return s;
}

/** TO-92 transistor: D-profile body, flat face turned towards the centroid of its pins. */
export function buildTo92(ctx: DetailCtx): PartSink | null {
  if (ctx.prim.shape !== 'cylinder') return null;
  const b = ctx.b;
  const cx = (b.x0 + b.x1) / 2;
  const cy = (b.y0 + b.y1) / 2;
  const pins = ctx.siblings.filter((p) => /\bpin\b/i.test(p.label || ''));
  let yaw: Yaw = 1; // default: flat face towards board -y
  if (pins.length > 0) {
    let dx = 0;
    let dy = 0;
    for (const p of pins) {
      const c = primCenterMm(p);
      dx += c.x - cx;
      dy += c.y - cy;
    }
    if (Math.abs(dx) > Math.abs(dy) + 1e-6) yaw = dx >= 0 ? 0 : 2;
    else if (Math.abs(dy) > 1e-6) yaw = dy >= 0 ? 3 : 1;
  }
  const s = new PartSink(ctx);
  s.add('dcyl', `satin:${normHex(ctx.prim.colorHex, '#0f172a')}`, [b.x0, b.y0, b.z0], [b.x1, b.y1, b.z1], { yaw });
  return s;
}

/** HC-49/S crystal: stadium-shaped can on a slightly wider base rim. */
export function buildCrystal(ctx: DetailCtx): PartSink | null {
  if (ctx.prim.shape !== 'box') return null;
  const b = ctx.b;
  const fr = planFrame(b);
  if (fr.L <= fr.S) return null;
  const s = new PartSink(ctx);
  const mat = `metal:${normHex(ctx.prim.colorHex, '#cbd5e1')}`;
  const stadium = (inset: number, z0: number, z1: number): void => {
    const S = fr.S - 2 * inset;
    const r = S / 2;
    const e0 = fr.l0 + inset + r;
    const e1 = fr.l1 - inset - r;
    s.boxLS(mat, fr.longIsX, e0, e1, fr.sc - r, fr.sc + r, z0, z1);
    for (const e of [e0, e1]) {
      if (fr.longIsX) s.cylZ('cyl16', mat, e, fr.sc, S, z0, z1);
      else s.cylZ('cyl16', mat, fr.sc, e, S, z0, z1);
    }
  };
  stadium(0, b.z0, b.z0 + 0.4);
  stadium(0.25, b.z0 + 0.4, b.z1);
  return s;
}
