// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Single-Stroke Vector Font for Silkscreen & Copper Text (4×6 Grid, Upper + Lowercase ASCII, Rotation & Align)
import type { IntUm, ShieldTextAlign } from '../../types';

export interface VectorStrokeSegmentUm {
  readonly x1Um: IntUm;
  readonly y1Um: IntUm;
  readonly x2Um: IntUm;
  readonly y2Um: IntUm;
}

// Strokes in [0..4] x [0..6] where y=0 is baseline and y=6 is cap-height (Y-up local glyph space)
const GLYPHS: Readonly<Record<string, ReadonlyArray<readonly [number, number, number, number]>>> = {
  A: [[0, 0, 2, 6], [2, 6, 4, 0], [1, 2, 3, 2]],
  B: [[0, 0, 0, 6], [0, 6, 3, 6], [3, 6, 4, 5], [4, 5, 3, 3], [0, 3, 3, 3], [3, 3, 4, 1], [4, 1, 3, 0], [3, 0, 0, 0]],
  C: [[4, 5, 3, 6], [3, 6, 1, 6], [1, 6, 0, 5], [0, 5, 0, 1], [0, 1, 1, 0], [1, 0, 3, 0], [3, 0, 4, 1]],
  D: [[0, 0, 0, 6], [0, 6, 3, 6], [3, 6, 4, 4], [4, 4, 4, 2], [4, 2, 3, 0], [3, 0, 0, 0]],
  E: [[4, 6, 0, 6], [0, 6, 0, 0], [0, 0, 4, 0], [0, 3, 3, 3]],
  F: [[4, 6, 0, 6], [0, 6, 0, 0], [0, 3, 3, 3]],
  G: [[4, 5, 3, 6], [3, 6, 1, 6], [1, 6, 0, 5], [0, 5, 0, 1], [0, 1, 1, 0], [1, 0, 4, 0], [4, 0, 4, 3], [4, 3, 2, 3]],
  H: [[0, 0, 0, 6], [4, 0, 4, 6], [0, 3, 4, 3]],
  I: [[1, 6, 3, 6], [2, 6, 2, 0], [1, 0, 3, 0]],
  J: [[1, 6, 4, 6], [3, 6, 3, 1], [3, 1, 2, 0], [2, 0, 1, 0], [1, 0, 0, 1]],
  K: [[0, 0, 0, 6], [4, 6, 0, 3], [0, 3, 4, 0]],
  L: [[0, 6, 0, 0], [0, 0, 4, 0]],
  M: [[0, 0, 0, 6], [0, 6, 2, 3], [2, 3, 4, 6], [4, 6, 4, 0]],
  N: [[0, 0, 0, 6], [0, 6, 4, 0], [4, 0, 4, 6]],
  O: [[1, 6, 3, 6], [3, 6, 4, 5], [4, 5, 4, 1], [4, 1, 3, 0], [3, 0, 1, 0], [1, 0, 0, 1], [0, 1, 0, 5], [0, 5, 1, 6]],
  P: [[0, 0, 0, 6], [0, 6, 3, 6], [3, 6, 4, 5], [4, 5, 4, 4], [4, 4, 3, 3], [3, 3, 0, 3]],
  Q: [[1, 6, 3, 6], [3, 6, 4, 5], [4, 5, 4, 1], [4, 1, 3, 0], [3, 0, 1, 0], [1, 0, 0, 1], [0, 1, 0, 5], [0, 5, 1, 6], [2, 2, 4, 0]],
  R: [[0, 0, 0, 6], [0, 6, 3, 6], [3, 6, 4, 5], [4, 5, 4, 4], [4, 4, 3, 3], [3, 3, 0, 3], [2, 3, 4, 0]],
  S: [[4, 5, 3, 6], [3, 6, 1, 6], [1, 6, 0, 5], [0, 5, 1, 3], [1, 3, 3, 3], [3, 3, 4, 1], [4, 1, 3, 0], [3, 0, 1, 0], [1, 0, 0, 1]],
  T: [[0, 6, 4, 6], [2, 6, 2, 0]],
  U: [[0, 6, 0, 1], [0, 1, 1, 0], [1, 0, 3, 0], [3, 0, 4, 1], [4, 1, 4, 6]],
  V: [[0, 6, 2, 0], [2, 0, 4, 6]],
  W: [[0, 6, 1, 0], [1, 0, 2, 3], [2, 3, 3, 0], [3, 0, 4, 6]],
  X: [[0, 6, 4, 0], [0, 0, 4, 6]],
  Y: [[0, 6, 2, 3], [4, 6, 2, 3], [2, 3, 2, 0]],
  Z: [[0, 6, 4, 6], [4, 6, 0, 0], [0, 0, 4, 0]],
  // Lowercase (#75): x-height 4, ascenders 6, descenders down to -2 (g, j, p, q, y)
  a: [[0.5, 4, 3, 4], [3, 4, 4, 3], [4, 3, 4, 0], [4, 2, 1, 2], [1, 2, 0, 1], [0, 1, 1, 0], [1, 0, 3, 0], [3, 0, 4, 1]],
  b: [[0, 6, 0, 0], [0, 3, 1, 4], [1, 4, 3, 4], [3, 4, 4, 3], [4, 3, 4, 1], [4, 1, 3, 0], [3, 0, 1, 0], [1, 0, 0, 1]],
  c: [[4, 3, 3, 4], [3, 4, 1, 4], [1, 4, 0, 3], [0, 3, 0, 1], [0, 1, 1, 0], [1, 0, 3, 0], [3, 0, 4, 1]],
  d: [[4, 6, 4, 0], [4, 3, 3, 4], [3, 4, 1, 4], [1, 4, 0, 3], [0, 3, 0, 1], [0, 1, 1, 0], [1, 0, 3, 0], [3, 0, 4, 1]],
  e: [[0, 2, 4, 2], [4, 2, 4, 3], [4, 3, 3, 4], [3, 4, 1, 4], [1, 4, 0, 3], [0, 3, 0, 1], [0, 1, 1, 0], [1, 0, 3.5, 0]],
  f: [[3.5, 6, 2.5, 6], [2.5, 6, 1.5, 5], [1.5, 5, 1.5, 0], [0, 4, 3, 4]],
  g: [[4, 4, 4, -1], [4, -1, 3, -2], [3, -2, 1, -2], [1, -2, 0, -1], [4, 3, 3, 4], [3, 4, 1, 4], [1, 4, 0, 3], [0, 3, 0, 1], [0, 1, 1, 0], [1, 0, 3, 0], [3, 0, 4, 1]],
  h: [[0, 6, 0, 0], [0, 3, 1, 4], [1, 4, 3, 4], [3, 4, 4, 3], [4, 3, 4, 0]],
  i: [[1, 4, 2, 4], [2, 4, 2, 0], [2, 5.6, 2, 5.2]],
  j: [[2, 4, 3, 4], [3, 4, 3, -1], [3, -1, 2, -2], [2, -2, 1, -2], [1, -2, 0, -1], [3, 5.6, 3, 5.2]],
  k: [[0, 6, 0, 0], [3.5, 4, 0, 1.6], [1.4, 2.5, 4, 0]],
  l: [[1, 6, 2, 6], [2, 6, 2, 1], [2, 1, 3, 0]],
  m: [[0, 4, 0, 0], [0, 3, 1, 4], [1, 4, 2, 3], [2, 3, 2, 0], [2, 3, 3, 4], [3, 4, 4, 3], [4, 3, 4, 0]],
  n: [[0, 4, 0, 0], [0, 3, 1, 4], [1, 4, 3, 4], [3, 4, 4, 3], [4, 3, 4, 0]],
  o: [[1, 4, 3, 4], [3, 4, 4, 3], [4, 3, 4, 1], [4, 1, 3, 0], [3, 0, 1, 0], [1, 0, 0, 1], [0, 1, 0, 3], [0, 3, 1, 4]],
  p: [[0, 4, 0, -2], [0, 3, 1, 4], [1, 4, 3, 4], [3, 4, 4, 3], [4, 3, 4, 1], [4, 1, 3, 0], [3, 0, 1, 0], [1, 0, 0, 1]],
  q: [[4, 4, 4, -2], [4, 3, 3, 4], [3, 4, 1, 4], [1, 4, 0, 3], [0, 3, 0, 1], [0, 1, 1, 0], [1, 0, 3, 0], [3, 0, 4, 1]],
  r: [[0, 4, 0, 0], [0, 2.5, 1.5, 4], [1.5, 4, 3.5, 4]],
  s: [[4, 3.5, 3, 4], [3, 4, 1, 4], [1, 4, 0, 3.2], [0, 3.2, 1, 2], [1, 2, 3, 2], [3, 2, 4, 0.8], [4, 0.8, 3, 0], [3, 0, 1, 0], [1, 0, 0, 0.5]],
  t: [[1.5, 6, 1.5, 1], [1.5, 1, 2.5, 0], [2.5, 0, 3.5, 0], [0, 4, 3.5, 4]],
  u: [[0, 4, 0, 1], [0, 1, 1, 0], [1, 0, 3, 0], [3, 0, 4, 1], [4, 4, 4, 0]],
  v: [[0, 4, 2, 0], [2, 0, 4, 4]],
  w: [[0, 4, 1, 0], [1, 0, 2, 2.5], [2, 2.5, 3, 0], [3, 0, 4, 4]],
  x: [[0, 4, 4, 0], [0, 0, 4, 4]],
  y: [[0, 4, 2, 0], [4, 4, 1, -2]],
  z: [[0, 4, 4, 4], [4, 4, 0, 0], [0, 0, 4, 0]],
  '0': [[1, 6, 3, 6], [3, 6, 4, 5], [4, 5, 4, 1], [4, 1, 3, 0], [3, 0, 1, 0], [1, 0, 0, 1], [0, 1, 0, 5], [0, 5, 1, 6], [0, 1, 4, 5]],
  '1': [[1, 5, 2, 6], [2, 6, 2, 0], [1, 0, 3, 0]],
  '2': [[0, 5, 1, 6], [1, 6, 3, 6], [3, 6, 4, 5], [4, 5, 0, 0], [0, 0, 4, 0]],
  '3': [[0, 6, 3, 6], [3, 6, 4, 5], [4, 5, 3, 3], [1, 3, 3, 3], [3, 3, 4, 1], [4, 1, 3, 0], [3, 0, 0, 0]],
  '4': [[0, 6, 0, 3], [0, 3, 4, 3], [3, 6, 3, 0]],
  '5': [[4, 6, 0, 6], [0, 6, 0, 3], [0, 3, 3, 3], [3, 3, 4, 2], [4, 2, 4, 1], [4, 1, 3, 0], [3, 0, 0, 0]],
  '6': [[4, 6, 1, 6], [1, 6, 0, 5], [0, 5, 0, 1], [0, 1, 1, 0], [1, 0, 3, 0], [3, 0, 4, 1], [4, 1, 4, 2], [4, 2, 3, 3], [3, 3, 0, 3]],
  '7': [[0, 6, 4, 6], [4, 6, 1, 0]],
  '8': [[1, 6, 3, 6], [3, 6, 4, 5], [4, 5, 3, 3], [3, 3, 1, 3], [1, 3, 0, 5], [0, 5, 1, 6], [1, 3, 0, 1], [0, 1, 1, 0], [1, 0, 3, 0], [3, 0, 4, 1], [4, 1, 3, 3]],
  '9': [[4, 3, 1, 3], [1, 3, 0, 4], [0, 4, 0, 5], [0, 5, 1, 6], [1, 6, 3, 6], [3, 6, 4, 5], [4, 5, 4, 1], [4, 1, 3, 0], [3, 0, 0, 0]],
  '-': [[0, 3, 4, 3]],
  '_': [[0, 0, 4, 0]],
  '+': [[2, 1, 2, 5], [0, 3, 4, 3]],
  '.': [[1.8, 0, 2.2, 0.4], [2.2, 0.4, 1.8, 0.4]],
  ',': [[2.2, 0.6, 1.5, -0.6]],
  ':': [[2, 4.5, 2, 4.1], [2, 1.5, 2, 1.1]],
  ';': [[2, 4.5, 2, 4.1], [2.2, 1.2, 1.5, -0.4]],
  '/': [[0, 0, 4, 6]],
  '\\': [[0, 6, 4, 0]],
  '|': [[2, 0, 2, 6]],
  '!': [[2, 6, 2, 2], [2, 0.6, 2, 0.2]],
  '?': [[0, 5, 1, 6], [1, 6, 3, 6], [3, 6, 4, 5], [4, 5, 2, 3], [2, 3, 2, 2], [2, 0.6, 2, 0.2]],
  '=': [[0, 4, 4, 4], [0, 2, 4, 2]],
  '(': [[3, 6, 1.5, 4.5], [1.5, 4.5, 1.5, 1.5], [1.5, 1.5, 3, 0]],
  ')': [[1, 6, 2.5, 4.5], [2.5, 4.5, 2.5, 1.5], [2.5, 1.5, 1, 0]],
  '[': [[3, 6, 1, 6], [1, 6, 1, 0], [1, 0, 3, 0]],
  ']': [[1, 6, 3, 6], [3, 6, 3, 0], [3, 0, 1, 0]],
  '<': [[3.5, 5.5, 0.5, 3], [0.5, 3, 3.5, 0.5]],
  '>': [[0.5, 5.5, 3.5, 3], [3.5, 3, 0.5, 0.5]],
  '*': [[2, 1, 2, 5], [0.4, 2, 3.6, 4], [0.4, 4, 3.6, 2]],
  '#': [[1.2, 0.5, 1.2, 5.5], [2.8, 0.5, 2.8, 5.5], [0, 2, 4, 2], [0, 4, 4, 4]],
  '%': [[0, 0.5, 4, 5.5], [0.5, 5.5, 1.5, 5.5], [1.5, 5.5, 1.5, 4.5], [1.5, 4.5, 0.5, 4.5], [0.5, 4.5, 0.5, 5.5], [2.5, 1.5, 3.5, 1.5], [3.5, 1.5, 3.5, 0.5], [3.5, 0.5, 2.5, 0.5], [2.5, 0.5, 2.5, 1.5]],
  '&': [[4, 0, 1, 4], [1, 4, 1, 5], [1, 5, 2, 6], [2, 6, 3, 5], [3, 5, 0, 2], [0, 2, 0, 1], [0, 1, 1, 0], [1, 0, 2.5, 0], [2.5, 0, 4, 2]],
  '@': [[3.5, 0.5, 1, 0.5], [1, 0.5, 0, 1.5], [0, 1.5, 0, 4.5], [0, 4.5, 1, 5.5], [1, 5.5, 3, 5.5], [3, 5.5, 4, 4.5], [4, 4.5, 4, 2], [4, 2, 2.5, 2], [2.5, 2, 2.5, 4], [2.5, 4, 1.5, 4], [1.5, 4, 1.5, 2.5], [1.5, 2.5, 2.5, 2.5]],
  '°': [[1, 5.5, 2, 6], [2, 6, 3, 5.5], [3, 5.5, 2, 4.5], [2, 4.5, 1, 5.5]],
  'µ': [[0.5, -1, 0.5, 4], [0.5, 1, 1.5, 0], [1.5, 0, 3, 0], [3, 0, 3.5, 1], [3.5, 4, 3.5, 0]],
  'Ω': [[0, 0, 1.2, 0], [1.2, 0, 0.4, 2.2], [0.4, 2.2, 0.4, 4.5], [0.4, 4.5, 1.4, 6], [1.4, 6, 2.6, 6], [2.6, 6, 3.6, 4.5], [3.6, 4.5, 3.6, 2.2], [3.6, 2.2, 2.8, 0], [2.8, 0, 4, 0]]
};

function normalizeGlyphChar(raw: string): string {
  const map: Readonly<Record<string, string>> = {
    Ä: 'A', Ö: 'O', Ü: 'U', ä: 'a', ö: 'o', ü: 'u', ß: 's', 'μ': 'µ',
    '·': '.', '×': 'X', '–': '-', '—': '-', '²': '2', '³': '3'
  };
  if (map[raw]) return map[raw];
  if (GLYPHS[raw]) return raw;
  return raw.toUpperCase();
}

/** Depth (µm) the strokes of `text` reach below the baseline (descenders of g/j/p/q/y, comma, µ). */
export function measureVectorTextDescentUm(text: string, heightUm: IntUm = 1200): IntUm {
  const scale = Math.max(300, Math.round(heightUm)) / 6;
  let minY = 0;
  for (const ch of text.slice(0, 48)) {
    for (const [, y1, , y2] of GLYPHS[normalizeGlyphChar(ch)] ?? []) {
      minY = Math.min(minY, y1, y2);
    }
  }
  return minY < 0 ? Math.round(-minY * scale) : 0;
}

export interface VectorTextMetricsUm {
  readonly widthUm: IntUm;
  readonly heightUm: IntUm;
  readonly minXLocalUm: IntUm;
  readonly maxXLocalUm: IntUm;
}

/** Measures the unrotated local bounding width/height of a vector stroke string. */
export function measureVectorTextUm(
  text: string,
  heightUm: IntUm = 1200,
  align: ShieldTextAlign = 'center'
): VectorTextMetricsUm {
  const clean = text.slice(0, 48);
  const h = Math.max(300, Math.round(heightUm));
  const scale = h / 6;
  const pitch = 5.4 * scale;
  const widthUm = clean.length > 0 ? Math.round((clean.length - 1) * pitch + 4 * scale) : 0;
  const startX = align === 'left' ? 0 : align === 'right' ? -widthUm : Math.round(-widthUm / 2);
  return {
    widthUm,
    heightUm: h,
    minXLocalUm: startX,
    maxXLocalUm: startX + widthUm
  };
}

/**
 * Generates world-space vector stroke segments (Y-down screen/document coordinates)
 * supporting arbitrary height, rotation, left/center/right alignment, and bottom-layer mirroring.
 */
export function buildVectorTextSegmentsWorld(
  text: string,
  originXUm: IntUm,
  originYUm: IntUm,
  opts?: {
    readonly heightUm?: IntUm;
    readonly rotationDeg?: number;
    readonly align?: ShieldTextAlign;
    readonly mirror?: boolean;
  }
): VectorStrokeSegmentUm[] {
  const clean = text.slice(0, 48);
  if (!clean.trim()) return [];

  const heightUm = Math.max(300, Math.round(opts?.heightUm ?? 1200));
  const align = opts?.align ?? 'center';
  const mirror = Boolean(opts?.mirror);
  const rotRad = (((opts?.rotationDeg ?? 0) % 360) * Math.PI) / 180;
  const cos = Math.cos(rotRad);
  const sin = Math.sin(rotRad);

  const scale = heightUm / 6;
  const pitch = 5.4 * scale;
  const metrics = measureVectorTextUm(clean, heightUm, align);
  const mirrorSign = mirror ? -1 : 1;

  const toWorld = (lx: number, lyUp: number): { xUm: IntUm; yUm: IntUm } => {
    // Center vertically around originYUm (lyUp in [0..6] -> centered yDown in [-h/2 .. +h/2])
    const sx = lx * mirrorSign;
    const sy = (3 - lyUp) * scale;
    return {
      xUm: Math.round(originXUm + sx * cos - sy * sin),
      yUm: Math.round(originYUm + sx * sin + sy * cos)
    };
  };

  const out: VectorStrokeSegmentUm[] = [];
  let cursorX = metrics.minXLocalUm;

  for (const ch of clean) {
    const key = normalizeGlyphChar(ch);
    const strokes = GLYPHS[key];
    if (strokes) {
      for (const [x1, y1, x2, y2] of strokes) {
        const a = toWorld(cursorX + x1 * scale, y1);
        const b = toWorld(cursorX + x2 * scale, y2);
        out.push({ x1Um: a.xUm, y1Um: a.yUm, x2Um: b.xUm, y2Um: b.yUm });
      }
    }
    cursorX += pitch;
  }
  return out;
}
