// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Baseboard detail models: headers/sockets, DIP ICs & switches, TO-220 tab, buttons, breadboard, buzzer, screws & ports
import {
  type DetailCtx,
  type PlanFrame,
  type Vec3,
  PartSink,
  normHex,
  planFrame,
  primCenterMm,
  shadeHex
} from './base-detail-kit';

const PITCH = 2.54;
const GOLD = 'gold:#eab308';
const TIN = 'metal:#cbd5e1';
/** Height of a decal (holes, marks, slots) sitting on a top face that was lowered by the same amount. */
const DECAL = 0.03;

function cells(span: number): number {
  return Math.max(1, Math.round(span / PITCH));
}

/** Female socket (housing + contact openings) or male pin header (plastic base + gold pins) on a 2.54 mm grid. */
export function buildHeader(ctx: DetailCtx, male: boolean): PartSink | null {
  if (ctx.prim.shape !== 'box') return null;
  const b = ctx.b;
  const nx = cells(b.x1 - b.x0);
  const ny = cells(b.y1 - b.y0);
  const s = new PartSink(ctx);
  const housing = `plastic:${normHex(ctx.prim.colorHex, '#18181b')}`;
  const baseTop = male ? Math.min(b.z1, b.z0 + 2.5) : b.z1 - DECAL;
  s.box(housing, b.x0, b.x1, b.y0, b.y1, b.z0, baseTop);
  const pw = male ? 0.64 : 0.9;
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      const x = b.x0 + ((i + 0.5) * (b.x1 - b.x0)) / nx;
      const y = b.y0 + ((j + 0.5) * (b.y1 - b.y0)) / ny;
      if (male) s.box(GOLD, x - pw / 2, x + pw / 2, y - pw / 2, y + pw / 2, baseTop, b.z1);
      else s.box('plastic:#020617', x - pw / 2, x + pw / 2, y - pw / 2, y + pw / 2, b.z1 - DECAL, b.z1, { shadow: false });
    }
  }
  return s;
}

/** Right-angle (bent) pin header: plastic bar, vertical gold pins with the bend along the short axis on top. */
export function buildBentHeader(ctx: DetailCtx): PartSink | null {
  if (ctx.prim.shape !== 'box') return null;
  const b = ctx.b;
  const fr = planFrame(b);
  const n = Number(ctx.label.match(/(\d+)-Pin/i)?.[1] || cells(fr.L));
  const s = new PartSink(ctx);
  const baseTop = Math.min(b.z1 - 1.5, b.z0 + 2.5);
  s.boxLS('plastic:#18181b', fr.longIsX, fr.l0, fr.l1, fr.s0, fr.s1, b.z0, baseTop);
  const pw = 0.64;
  for (let i = 0; i < n; i++) {
    const l = fr.l0 + ((i + 0.5) * fr.L) / n;
    s.boxLS(GOLD, fr.longIsX, l - pw / 2, l + pw / 2, fr.sc - pw / 2, fr.sc + pw / 2, baseTop, b.z1);
    s.boxLS(GOLD, fr.longIsX, l - pw / 2, l + pw / 2, fr.sc, fr.s1, b.z1 - pw, b.z1, { shadow: false });
  }
  return s;
}

/** DIP IC: moulded body on a standoff, gull legs with shoulders, pin-1 notch and dot (pin 1 at the low long end). */
export function buildDipIc(ctx: DetailCtx, pinCount: number): PartSink | null {
  if (ctx.prim.shape !== 'box') return null;
  const b = ctx.b;
  const fr = planFrame(b);
  const perSide = Math.max(1, Math.floor(pinCount / 2));
  if (perSide * PITCH > fr.L + 0.01 || fr.S < 3) return null;
  const s = new PartSink(ctx);
  const bodyMat = `satin:${normHex(ctx.prim.colorHex, '#1e293b')}`;
  const markMat = `plastic:${shadeHex(normHex(ctx.prim.colorHex, '#1e293b'), 1.9)}`;
  const bodyH = Math.min(3.4, (b.z1 - b.z0) * 0.85);
  const zb0 = b.z1 - DECAL - bodyH;
  const zTop = b.z1 - DECAL;
  const inset = Math.min(0.65, fr.S * 0.09);
  s.boxLS(bodyMat, fr.longIsX, fr.l0 + 0.3, fr.l1 - 0.3, fr.s0 + inset, fr.s1 - inset, zb0, zTop);
  // Pin-1 notch (half-embedded disc at the low end) and pin-1 dot
  const [nMin, nMax] = notch(fr, fr.l0 + 0.3, 1.5, zTop, b.z1);
  s.add('cyl16', markMat, nMin, nMax, { shadow: false });
  const dot = fr.longIsX
    ? { x: fr.l0 + 1.6, y: fr.s0 + inset + 1.1 }
    : { x: fr.s0 + inset + 1.1, y: fr.l0 + 1.6 };
  s.cylZ('cyl12', markMat, dot.x, dot.y, 0.9, zTop, b.z1, { shadow: false });
  // Legs: vertical tail at the outer edge + horizontal shoulder into the body
  const zMid = zb0 + bodyH * 0.45;
  const start = fr.lc - ((perSide - 1) * PITCH) / 2;
  for (let i = 0; i < perSide; i++) {
    const l = start + i * PITCH;
    for (const outer of [fr.s0, fr.s1]) {
      const dir = outer === fr.s0 ? 1 : -1;
      const tail = [outer, outer + dir * 0.3].sort((a, c) => a - c);
      const arm = [outer, outer + dir * (inset + 0.05)].sort((a, c) => a - c);
      s.boxLS(TIN, fr.longIsX, l - 0.25, l + 0.25, tail[0], tail[1], b.z0, zMid, { shadow: false });
      s.boxLS(TIN, fr.longIsX, l - 0.6, l + 0.6, arm[0], arm[1], zMid - 0.3, zMid, { shadow: false });
    }
  }
  return s;
}

function notch(fr: PlanFrame, lEnd: number, d: number, z0: number, z1: number): [Vec3, Vec3] {
  const lc = lEnd + d / 2;
  const r = d / 2;
  return fr.longIsX
    ? [[lc - r, fr.sc - r, z0], [lc + r, fr.sc + r, z1]]
    : [[fr.sc - r, lc - r, z0], [fr.sc + r, lc + r, z1]];
}

/** Piano-style DIP switch: body with one window and a white slider per position. */
export function buildDipSwitch(ctx: DetailCtx): PartSink | null {
  if (ctx.prim.shape !== 'box') return null;
  const b = ctx.b;
  const fr = planFrame(b);
  const n = cells(fr.L);
  const s = new PartSink(ctx);
  const top = b.z1 - 0.3;
  s.boxLS(`satin:${normHex(ctx.prim.colorHex, '#dc2626')}`, fr.longIsX, fr.l0, fr.l1, fr.s0, fr.s1, b.z0, top);
  for (let i = 0; i < n; i++) {
    const l = fr.l0 + ((i + 0.5) * fr.L) / n;
    s.boxLS('plastic:#1f2937', fr.longIsX, l - 0.65, l + 0.65, fr.sc - fr.S * 0.25, fr.sc + fr.S * 0.25, top, top + 0.12, {
      shadow: false
    });
    s.boxLS('plastic:#f8fafc', fr.longIsX, l - 0.5, l + 0.5, fr.sc - fr.S * 0.24, fr.sc - fr.S * 0.02, top, b.z1, { shadow: false });
  }
  return s;
}

/** TO-220 heatsink tab: metal plate with the Ø3.6 mm mounting hole 3 mm below its top edge. */
export function buildTo220Tab(ctx: DetailCtx): PartSink | null {
  if (ctx.prim.shape !== 'box') return null;
  const b = ctx.b;
  const fr = planFrame(b);
  const H = b.z1 - b.z0;
  const s = new PartSink(ctx);
  const mat = `metal:${normHex(ctx.prim.colorHex, '#cbd5e1')}`;
  const holeD = Math.min(3.6, fr.L * 0.4);
  if (H < 8 || fr.L < 6) {
    s.box(mat, b.x0, b.x1, b.y0, b.y1, b.z0, b.z1);
    return s;
  }
  const ru = holeD / 2 / fr.L;
  const rv = holeD / 2 / H;
  const vc = (b.z1 - 3 - (b.z0 + b.z1) / 2) / H;
  // Plate lies in the long/vertical plane; thin axis = short plan axis (yaw 1 when the plate is thin along x)
  s.add(`tab:${ru.toFixed(4)}:${rv.toFixed(4)}:${vc.toFixed(4)}`, mat, [b.x0, b.y0, b.z0], [b.x1, b.y1, b.z1], {
    yaw: fr.longIsX ? 0 : 1
  });
  return s;
}

/** 6×6 tactile switch base: black body with the stamped metal cover plate. */
export function buildTactileBase(ctx: DetailCtx): PartSink | null {
  if (ctx.prim.shape !== 'box') return null;
  const b = ctx.b;
  const s = new PartSink(ctx);
  const plate = Math.min(0.45, (b.z1 - b.z0) * 0.2);
  s.box('satin:#1f2937', b.x0, b.x1, b.y0, b.y1, b.z0, b.z1 - plate);
  s.box(TIN, b.x0 + 0.08, b.x1 - 0.08, b.y0 + 0.08, b.y1 - 0.08, b.z1 - plate, b.z1);
  return s;
}

/** Round cap (button cap, joystick thumb cap): cylinder with a chamfer-like narrower top step. */
export function buildSteppedCap(ctx: DetailCtx, stepMm: number, topScale: number): PartSink | null {
  const p = ctx.prim;
  if (p.shape !== 'cylinder' || (p.axis && p.axis !== 'z')) return null;
  const b = ctx.b;
  const D = b.x1 - b.x0;
  const cx = (b.x0 + b.x1) / 2;
  const cy = (b.y0 + b.y1) / 2;
  const step = Math.min(stepMm, (b.z1 - b.z0) * 0.3);
  const mat = `satin:${normHex(p.colorHex, '#18181b')}`;
  const geo = D >= 10 ? 'cyl24' : 'cyl16';
  const s = new PartSink(ctx);
  s.cylZ(geo, mat, cx, cy, D, b.z0, b.z1 - step);
  s.cylZ(geo, mat, cx, cy, D * topScale, b.z1 - step, b.z1);
  return s;
}

/** Solderless breadboard: hole grid (5 + 5 rows around the 0.3" channel) on the top face. */
export function buildBreadboard(ctx: DetailCtx): PartSink | null {
  if (ctx.prim.shape !== 'box') return null;
  const b = ctx.b;
  const fr = planFrame(b);
  const hex = normHex(ctx.prim.colorHex, '#f1f5f9');
  const s = new PartSink(ctx);
  const top = b.z1 - DECAL;
  s.boxLS(`satin:${hex}`, fr.longIsX, fr.l0, fr.l1, fr.s0, fr.s1, b.z0, top);
  const cols = Math.min(40, Math.floor((fr.L - 4) / PITCH));
  const rows: number[] = [];
  if (fr.S >= 12 * PITCH + 2) {
    for (let k = 0; k < 5; k++) rows.push(fr.sc - (1.5 + k) * PITCH, fr.sc + (1.5 + k) * PITCH);
    s.boxLS(`plastic:${shadeHex(hex, 0.55)}`, fr.longIsX, fr.l0 + 2, fr.l1 - 2, fr.sc - 0.9, fr.sc + 0.9, top, b.z1, { shadow: false });
  } else {
    const n = Math.max(1, Math.floor((fr.S - 2) / PITCH));
    for (let k = 0; k < n; k++) rows.push(fr.sc + (k - (n - 1) / 2) * PITCH);
  }
  for (let i = 0; i < cols; i++) {
    const l = fr.lc + (i - (cols - 1) / 2) * PITCH;
    for (const r of rows) s.boxLS('plastic:#111827', fr.longIsX, l - 0.45, l + 0.45, r - 0.45, r + 0.45, top, b.z1, { shadow: false });
  }
  return s;
}

/** Passive buzzer: base ring, body, centre sound hole and "+" marking. */
export function buildBuzzer(ctx: DetailCtx): PartSink | null {
  const p = ctx.prim;
  if (p.shape !== 'cylinder' || (p.axis && p.axis !== 'z')) return null;
  const b = ctx.b;
  const D = b.x1 - b.x0;
  const cx = (b.x0 + b.x1) / 2;
  const cy = (b.y0 + b.y1) / 2;
  const s = new PartSink(ctx);
  const top = b.z1 - DECAL;
  s.cylZ('cyl24', 'matte:#0b0f19', cx, cy, D * 0.94, b.z0, b.z0 + 0.6);
  s.cylZ('cyl24', `satin:${normHex(p.colorHex, '#0f172a')}`, cx, cy, D, b.z0 + 0.6, top);
  s.cylZ('cyl16', 'matte:#000000', cx, cy, Math.min(2, D * 0.2), top, b.z1, { shadow: false });
  // "+" on the -y side (top edge in the top view), where the K-Comp V2 buzzer has its plus pin
  const my = cy - D * 0.3;
  s.box('plastic:#e2e8f0', cx - 0.6, cx + 0.6, my - 0.12, my + 0.12, top, b.z1, { shadow: false });
  s.box('plastic:#e2e8f0', cx - 0.12, cx + 0.12, my - 0.6, my + 0.6, top, b.z1, { shadow: false });
  return s;
}

/** Pan-head screw seen from above: head, domed top and cross recess. */
export function buildScrewHead(ctx: DetailCtx): PartSink | null {
  const p = ctx.prim;
  if (p.shape !== 'cylinder' || (p.axis && p.axis !== 'z')) return null;
  const b = ctx.b;
  const D = b.x1 - b.x0;
  const cx = (b.x0 + b.x1) / 2;
  const cy = (b.y0 + b.y1) / 2;
  const H = b.z1 - b.z0;
  const dome = Math.min(0.4, H * 0.3);
  const mat = `matte:${normHex(p.colorHex, '#1e293b')}`;
  const s = new PartSink(ctx);
  s.cylZ('cyl16', mat, cx, cy, D, b.z0, b.z1 - dome);
  s.cylZ('cyl16', mat, cx, cy, D * 0.86, b.z1 - dome, b.z1 - DECAL);
  const slot = `matte:${shadeHex(normHex(p.colorHex, '#1e293b'), 0.45)}`;
  const half = D * 0.3;
  const w = D * 0.07;
  s.box(slot, cx - half, cx + half, cy - w, cy + w, b.z1 - dome, b.z1, { shadow: false });
  s.box(slot, cx - w, cx + w, cy - half, cy + half, b.z1 - dome, b.z1, { shadow: false });
  return s;
}

/** Ultrasonic transducer: metal can with the dark mesh disc on the end facing away from its carrier PCB. */
export function buildTransducer(ctx: DetailCtx): PartSink | null {
  const p = ctx.prim;
  if (p.shape !== 'cylinder' || (p.axis !== 'x' && p.axis !== 'y')) return null;
  const b = ctx.b;
  const axis = p.axis;
  const [a0, a1, c0, c1] = axis === 'x' ? [b.x0, b.x1, b.y0, b.y1] : [b.y0, b.y1, b.x0, b.x1];
  const D = b.z1 - b.z0;
  const zc = (b.z0 + b.z1) / 2;
  const c = (c0 + c1) / 2;
  const pcb = ctx.siblings.find((q) => /\bpcb\b/i.test(q.label || ''));
  const mid = (a0 + a1) / 2;
  const pcbAt = pcb ? (axis === 'x' ? primCenterMm(pcb).x : primCenterMm(pcb).y) : mid - 1;
  const outerHigh = pcbAt <= mid;
  const s = new PartSink(ctx);
  const mat = `metal:${normHex(p.colorHex, '#cbd5e1')}`;
  if (outerHigh) {
    s.cylH('cyl24', mat, axis, a0, a1 - DECAL, c, zc, D);
    s.cylH('cyl24', 'matte:#1f2937', axis, a1 - 0.3, a1, c, zc, D * 0.8, { shadow: false });
  } else {
    s.cylH('cyl24', mat, axis, a0 + DECAL, a1, c, zc, D);
    s.cylH('cyl24', 'matte:#1f2937', axis, a0, a0 + 0.3, c, zc, D * 0.8, { shadow: false });
  }
  return s;
}

/** RF module shield can: module PCB with castellated gold pads on three edges and the inset metal can. */
export function buildRfModuleCan(ctx: DetailCtx): PartSink | null {
  if (ctx.prim.shape !== 'box') return null;
  const b = ctx.b;
  const H = b.z1 - b.z0;
  if (H < 1.6) return null;
  const s = new PartSink(ctx);
  const pcbTop = b.z0 + 0.8;
  s.box('satin:#111827', b.x0 + 0.05, b.x1 - 0.05, b.y0, b.y1 - 0.05, b.z0, pcbTop);
  const pad = (x0: number, x1: number, y0: number, y1: number): void =>
    s.box(GOLD, x0, x1, y0, y1, b.z0, pcbTop + DECAL, { shadow: false });
  const pitch = 1.27;
  const nSide = Math.floor((b.y1 - b.y0 - 1.5) / pitch);
  for (let i = 0; i < nSide; i++) {
    const y = b.y1 - 1.2 - i * pitch;
    pad(b.x0, b.x0 + 0.35, y - 0.45, y + 0.45);
    pad(b.x1 - 0.35, b.x1, y - 0.45, y + 0.45);
  }
  const nBottom = Math.floor((b.x1 - b.x0 - 4) / pitch);
  const startX = (b.x0 + b.x1) / 2 - ((nBottom - 1) * pitch) / 2;
  for (let i = 0; i < nBottom; i++) pad(startX + i * pitch - 0.45, startX + i * pitch + 0.45, b.y1 - 0.35, b.y1);
  s.box(`metal:${normHex(ctx.prim.colorHex, '#cbd5e1')}`, b.x0 + 0.5, b.x1 - 0.5, b.y0 + 0.5, b.y1 - 0.5, pcbTop, b.z1);
  return s;
}

/** One or two USB-C receptacles side by side: stadium shells with the dark opening on the board-edge end. */
export function buildUsbC(ctx: DetailCtx, count: number): PartSink | null {
  if (ctx.prim.shape !== 'box') return null;
  const b = ctx.b;
  const fr = planFrame(b);
  const ph = Math.min(3.3, b.z1 - b.z0);
  const gap = count > 1 ? 0.8 : 0;
  const pw = (fr.L - gap * (count - 1)) / count;
  if (pw <= ph) return null;
  // Opening on the short-axis end closest to the board edge
  const brd = ctx.board;
  const lowDist = brd ? (fr.longIsX ? fr.s0 - brd.y0 : fr.s0 - brd.x0) : Infinity;
  const highDist = brd ? (fr.longIsX ? brd.y1 - fr.s1 : brd.x1 - fr.s1) : 0;
  const openHigh = highDist <= lowDist;
  const shell0 = openHigh ? fr.s0 : fr.s0 + DECAL;
  const shell1 = openHigh ? fr.s1 - DECAL : fr.s1;
  const mat = `metal:${normHex(ctx.prim.colorHex, '#94a3b8')}`;
  const zc = b.z0 + ph / 2;
  const portAxis = fr.longIsX ? 'y' : 'x';
  const s = new PartSink(ctx);
  for (let k = 0; k < count; k++) {
    const p0 = fr.l0 + k * (pw + gap);
    const e0 = p0 + ph / 2;
    const e1 = p0 + pw - ph / 2;
    s.boxLS(mat, fr.longIsX, e0, e1, shell0, shell1, b.z0, b.z0 + ph);
    for (const e of [e0, e1]) s.cylH('cyl16', mat, portAxis, shell0, shell1, e, zc, ph);
    const o0 = openHigh ? fr.s1 - DECAL : fr.s0;
    s.boxLS('matte:#020617', fr.longIsX, p0 + 0.5, p0 + pw - 0.5, o0, o0 + DECAL, zc - (ph - 0.9) / 2, zc + (ph - 0.9) / 2, {
      shadow: false
    });
  }
  return s;
}
