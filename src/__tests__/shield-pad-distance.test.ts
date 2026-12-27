// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #182 The room between the pads of two parts: exact for long, turned, oval and round pads, and what the design rule check says about it
import { describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import {
  LAB_CNC_RULES,
  createPlacedPart,
  createShieldFromBoard,
  distPadToPadCopperUm,
  getFootprintDef,
  registerDynamicFootprint,
  runShieldDrc,
  type PadOutline
} from '../core/shield';
import type { FootprintPadDef, PadShape, PlacedShieldPart } from '../types';

const pad = (widthUm: number, heightUm: number, more: Partial<PadOutline> = {}): PadOutline => ({ shape: 'rect', xUm: 0, yUm: 0, widthUm, heightUm, ...more });

/** Both ways round, because the distance must not depend on the order. */
function gap(a: PadOutline, b: PadOutline): number {
  const d = distPadToPadCopperUm(a, b);
  expect(distPadToPadCopperUm(b, a)).toBeCloseTo(d, 6);
  return d;
}

/**
 * The same distance found by searching: the distance to a convex shape has only one lowest place, so two nested searches
 * over the points of `a` find it. It uses no corners and no separating sides. A round end is a line with a radius.
 */
function searchedGap(a: PadOutline, b: PadOutline): number {
  const inner = (p: PadOutline): { hw: number; hh: number; r: number } => {
    const r = p.shape === 'rect' || p.shape === 'roundrect' ? 0 : Math.min(p.widthUm, p.heightUm) / 2;
    return { hw: p.widthUm / 2 - r, hh: p.heightUm / 2 - r, r };
  };
  const [ia, ib] = [inner(a), inner(b)];
  const [ta, tb] = [a, b].map((p) => ((p.rotationDeg ?? 0) * Math.PI) / 180);
  const [cosA, sinA, cosB, sinB] = [Math.cos(ta), Math.sin(ta), Math.cos(tb), Math.sin(tb)];
  const toB = (u: number, v: number): number => {
    const x = a.xUm + u * cosA - v * sinA - b.xUm;
    const y = a.yUm + u * sinA + v * cosA - b.yUm;
    const ex = Math.max(0, Math.abs(x * cosB + y * sinB) - ib.hw);
    const ey = Math.max(0, Math.abs(y * cosB - x * sinB) - ib.hh);
    return Math.sqrt(ex * ex + ey * ey);
  };
  const lowest = (half: number, f: (v: number) => number): number => {
    let [lo, hi] = [-half, half];
    while (hi - lo > 0.01) {
      const m1 = lo + (hi - lo) * 0.45;
      const m2 = lo + (hi - lo) * 0.55;
      if (f(m1) <= f(m2)) hi = m2;
      else lo = m1;
    }
    return f((lo + hi) / 2);
  };
  return Math.max(0, lowest(ia.hw, (u) => lowest(ia.hh, (v) => toB(u, v))) - ia.r - ib.r);
}

describe('the distance between the copper of two pads', () => {
  it('goes from corner to corner for pads that lie diagonally', () => {
    expect(gap(pad(1000, 1000), pad(1000, 1000, { xUm: 1240, yUm: 1240 }))).toBeCloseTo(339.4, 1);
    expect(gap(pad(1000, 1000), pad(1000, 1000, { xUm: 1300, yUm: 1400 }))).toBe(500);
  });

  it('is the free room beside long pads, turned or not', () => {
    expect(gap(pad(1000, 1300), pad(1000, 1300, { xUm: 1500 }))).toBe(500);
    expect(gap(pad(600, 1950), pad(600, 1950, { xUm: 1270 }))).toBe(670);
    for (const rotationDeg of [90, -90, 270]) {
      expect(gap(pad(1000, 3000, { rotationDeg }), pad(1000, 3000, { rotationDeg, yUm: 1500 }))).toBeCloseTo(500, 6);
      expect(gap(pad(1000, 3000, { rotationDeg }), pad(1000, 3000, { xUm: 2500 }))).toBeCloseTo(500, 6);
    }
  });

  it('knows pads that are turned by any angle', () => {
    const tipUm = 500 * Math.SQRT2;
    expect(gap(pad(1000, 1000, { rotationDeg: 45 }), pad(1000, 1000, { xUm: 1500 }))).toBeCloseTo(1000 - tipUm, 6);
    expect(gap(pad(1000, 1000, { rotationDeg: 45 }), pad(1000, 1000, { xUm: 2000, rotationDeg: 45 }))).toBeCloseTo(2000 - 2 * tipUm, 6);
    // Two long pads side by side, both turned by 30°: still 0.50 mm
    const beside = { xUm: -1500 * Math.sin(Math.PI / 6), yUm: 1500 * Math.cos(Math.PI / 6) };
    expect(gap(pad(3000, 1000, { rotationDeg: 30 }), pad(3000, 1000, { ...beside, rotationDeg: 30 }))).toBeCloseTo(500, 6);
  });

  it('knows round and oval pads', () => {
    const oval = { shape: 'oval' } as const;
    const circle = { shape: 'circle' } as const;
    expect(gap(pad(1000, 1000, circle), pad(1000, 1000, { ...circle, xUm: 3000, yUm: 4000 }))).toBe(4000);
    expect(gap(pad(1000, 1000), pad(1000, 1000, { ...circle, xUm: 3500, yUm: 4500 }))).toBe(4500);
    expect(gap(pad(3000, 1000, oval), pad(3000, 1000, { ...oval, yUm: 1500 }))).toBe(500);
    expect(gap(pad(3000, 1000, oval), pad(3000, 1000, { ...oval, xUm: 3500 }))).toBe(500);
    expect(gap(pad(3000, 1000, { ...oval, rotationDeg: 90 }), pad(1000, 1000, { ...circle, yUm: 2500 }))).toBeCloseTo(500, 6);
  });

  it('is 0 for pads that touch, overlap, cross or lie inside each other', () => {
    expect(gap(pad(1000, 1000), pad(1000, 1000, { xUm: 1000 }))).toBe(0);
    expect(gap(pad(1000, 1000), pad(1000, 1000, { xUm: 900, yUm: 900 }))).toBe(0);
    // A cross: no corner of one pad lies in the other
    expect(gap(pad(3000, 400), pad(400, 3000))).toBe(0);
    expect(gap(pad(3000, 400, { rotationDeg: 45 }), pad(3000, 400, { rotationDeg: -45 }))).toBe(0);
    expect(gap(pad(3000, 400, { shape: 'oval' }), pad(3000, 400, { shape: 'oval', rotationDeg: 90 }))).toBe(0);
    expect(gap(pad(3000, 3000), pad(400, 400, { xUm: 500, rotationDeg: 20 }))).toBe(0);
    expect(gap(pad(1000, 1000, { shape: 'circle' }), pad(1000, 1000, { shape: 'circle' }))).toBe(0);
  });

  it('agrees with a search over the shapes for 3000 random pairs', () => {
    let seed = 182;
    const random = (from: number, to: number): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return Math.round(from + (seed / 2 ** 32) * (to - from));
    };
    const shapes: PadShape[] = ['rect', 'roundrect', 'oval', 'circle'];
    const randomPad = (reach: number): PadOutline => {
      const shape = shapes[random(0, 3)];
      const widthUm = random(300, 3000);
      const turn = random(0, 1) ? random(0, 359) : random(0, 3) * 90;
      return pad(widthUm, shape === 'circle' ? widthUm : random(300, 3000), { shape, xUm: random(-reach, reach), yUm: random(-reach, reach), rotationDeg: turn });
    };
    const wrong: string[] = [];
    let [apart, touching] = [0, 0];
    for (let i = 0; i < 3000; i++) {
      const [a, b] = [randomPad(0), randomPad(2800)];
      const [exact, swapped, searched] = [distPadToPadCopperUm(a, b), distPadToPadCopperUm(b, a), searchedGap(a, b)];
      if (exact > 0) apart++;
      else touching++;
      if (Math.abs(exact - searched) > 0.1 || Math.abs(exact - swapped) > 1e-6) wrong.push(`${JSON.stringify([a, b])}: ${exact} / ${searched}`);
    }
    expect(wrong).toEqual([]);
    expect(Math.min(apart, touching)).toBeGreaterThan(500);
  });
});

describe('the design rule check between two parts', () => {
  const board = BOARDS['kcomp-v2'];
  const sample = getFootprintDef('R_SMD_0805')!;

  /** The findings of two parts with one pad each, on nets of their own, in the free middle of a milled Shield. */
  function findings(size: Partial<FootprintPadDef>, dx: number, dy: number, turn: Partial<PlacedShieldPart> = {}): string[] {
    const fp = registerDynamicFootprint({ ...sample, id: `Own_182_${size.widthUm}x${size.heightUm}`, pads: [{ ...sample.pads[0], shape: 'rect', xUm: 0, yUm: 0, ...size }] });
    const empty = createShieldFromBoard(board);
    const part = (n: number, xUm: number, yUm: number): PlacedShieldPart => ({ ...createPlacedPart(empty, fp.id, xUm, yUm)!, id: `own_${n}`, refDes: `X${n}`, padNets: { [fp.pads[0].id]: `NET_${n}` }, ...turn });
    const doc = { ...empty, rules: { ...LAB_CNC_RULES }, parts: [...empty.parts, part(1, 30_000, 30_000), part(2, 30_000 + dx, 30_000 + dy)] };
    return runShieldDrc(doc, board).filter((i) => i.code === 'DRC_CLEARANCE').map((i) => i.title);
  }

  it('reports two square pads whose corners are 0.34 mm apart', () => {
    expect(findings({ widthUm: 1000, heightUm: 1000 }, 1240, 1240)).toEqual(['Copper clearance violation on F.Cu (0.34 mm < 0.45 mm)']);
  });

  it('says nothing about long pads with 0.50 mm between them, on both sides and turned', () => {
    const long = { widthUm: 1000, heightUm: 1300 };
    expect(findings(long, 1500, 0)).toEqual([]);
    expect(findings(long, 1500, 0, { side: 'bottom' })).toEqual([]);
    expect(findings(long, 0, 1500, { rotationDeg: 90 })).toEqual([]);
    expect(findings(long, 1400, 0)).toEqual(['Copper clearance violation on F.Cu (0.40 mm < 0.45 mm)']);
  });

  it('leaves two real 0805 parts in a row alone that stand 0.50 mm apart', () => {
    const empty = createShieldFromBoard(board);
    const place = (n: number, xUm: number): PlacedShieldPart => ({ ...createPlacedPart(empty, sample.id, xUm, 30_000)!, id: `r_${n}`, refDes: `R${n}`, padNets: Object.fromEntries(sample.pads.map((p) => [p.id, `NET_${n}_${p.id}`])) });
    const lengthUm = Math.abs(sample.pads[1].xUm - sample.pads[0].xUm) + sample.pads[0].widthUm;
    const at = (gapUm: number): number =>
      runShieldDrc({ ...empty, rules: { ...LAB_CNC_RULES }, parts: [...empty.parts, place(1, 30_000), place(2, 30_000 + lengthUm + gapUm)] }, board).filter((i) => i.code === 'DRC_CLEARANCE').length;
    expect([at(500), at(400)]).toEqual([0, 1]);
  });
});
