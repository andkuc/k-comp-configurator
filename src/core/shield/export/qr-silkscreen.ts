// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Zero-Dependency ISO/IEC 18004 Vector QR Code Generator (ECC Level L, Versions 1–6) for PCB Silkscreen
import type { IntUm } from '../../../types';

export interface QrMatrix {
  readonly version: number;
  readonly size: number;
  readonly modules: ReadonlyArray<ReadonlyArray<boolean>>;
}

export interface QrRectUm {
  readonly xUm: IntUm;
  readonly yUm: IntUm;
  readonly widthUm: IntUm;
  readonly heightUm: IntUm;
}

interface QrVersionSpec {
  readonly version: number;
  readonly size: number;
  readonly dataCodewords: number;
  readonly ecPerBlock: number;
  readonly blocks: number;
  readonly alignCenter: number | null;
}

// ISO/IEC 18004 ECC Level L specs (Versions 1..6, up to 134 UTF-8 bytes)
const QR_SPECS: ReadonlyArray<QrVersionSpec> = [
  { version: 1, size: 21, dataCodewords: 19, ecPerBlock: 7, blocks: 1, alignCenter: null },
  { version: 2, size: 25, dataCodewords: 34, ecPerBlock: 10, blocks: 1, alignCenter: 18 },
  { version: 3, size: 29, dataCodewords: 55, ecPerBlock: 15, blocks: 1, alignCenter: 22 },
  { version: 4, size: 33, dataCodewords: 80, ecPerBlock: 20, blocks: 1, alignCenter: 26 },
  { version: 5, size: 37, dataCodewords: 108, ecPerBlock: 26, blocks: 1, alignCenter: 30 },
  { version: 6, size: 41, dataCodewords: 136, ecPerBlock: 18, blocks: 2, alignCenter: 34 }
];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsComputeEc(data: Uint8Array, ecCount: number): Uint8Array {
  let gen = new Uint8Array([1]);
  for (let i = 0; i < ecCount; i++) {
    const next = new Uint8Array(gen.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < gen.length; j++) {
      next[j] ^= gen[j];
      next[j + 1] ^= gfMul(gen[j], factor);
    }
    gen = next;
  }

  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const coef = data[i] ^ rem[0];
    for (let j = 0; j < ecCount - 1; j++) {
      rem[j] = rem[j + 1] ^ gfMul(gen[j + 1], coef);
    }
    rem[ecCount - 1] = gfMul(gen[ecCount], coef);
  }
  return rem;
}

function encodeDataCodewords(bytes: Uint8Array, spec: QrVersionSpec): Uint8Array {
  const bits: number[] = [];
  const pushBits = (val: number, len: number): void => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };

  pushBits(0b0100, 4); // Byte mode indicator
  pushBits(bytes.length, 8); // 8-bit char count for V1..V9
  for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);

  const maxBits = spec.dataCodewords * 8;
  const term = Math.min(4, maxBits - bits.length);
  for (let i = 0; i < term; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const out = new Uint8Array(spec.dataCodewords);
  let byteIdx = 0;
  for (let i = 0; i < bits.length && byteIdx < spec.dataCodewords; i += 8) {
    let b = 0;
    for (let k = 0; k < 8; k++) b = (b << 1) | (bits[i + k] || 0);
    out[byteIdx++] = b;
  }
  const padBytes = [0xec, 0x11];
  let p = 0;
  while (byteIdx < spec.dataCodewords) {
    out[byteIdx++] = padBytes[p & 1];
    p++;
  }
  return out;
}

function buildFinalCodewords(data: Uint8Array, spec: QrVersionSpec): Uint8Array {
  const blockDataLen = Math.floor(spec.dataCodewords / spec.blocks);
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];

  for (let b = 0; b < spec.blocks; b++) {
    const slice = data.subarray(b * blockDataLen, (b + 1) * blockDataLen);
    dataBlocks.push(slice);
    ecBlocks.push(rsComputeEc(slice, spec.ecPerBlock));
  }

  const out = new Uint8Array(spec.dataCodewords + spec.blocks * spec.ecPerBlock);
  let idx = 0;
  for (let i = 0; i < blockDataLen; i++) {
    for (let b = 0; b < spec.blocks; b++) out[idx++] = dataBlocks[b][i];
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (let b = 0; b < spec.blocks; b++) out[idx++] = ecBlocks[b][i];
  }
  return out;
}

function computeFormatBits(mask: number): number {
  const data = (0b01 << 3) | (mask & 7); // ECC Level L = 01
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function maskBit(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function penaltyScore(grid: boolean[][]): number {
  const n = grid.length;
  let score = 0;
  for (let r = 0; r < n; r++) {
    let run = 1;
    for (let c = 1; c < n; c++) {
      if (grid[r][c] === grid[r][c - 1]) {
        run++;
        if (run === 5) score += 3;
        else if (run > 5) score += 1;
      } else {
        run = 1;
      }
    }
  }
  for (let c = 0; c < n; c++) {
    let run = 1;
    for (let r = 1; r < n; r++) {
      if (grid[r][c] === grid[r - 1][c]) {
        run++;
        if (run === 5) score += 3;
        else if (run > 5) score += 1;
      } else {
        run = 1;
      }
    }
  }
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const v = grid[r][c];
      if (v === grid[r][c + 1] && v === grid[r + 1][c] && v === grid[r + 1][c + 1]) score += 3;
    }
  }
  return score;
}

/** Generates a standard ISO/IEC 18004 QR Code matrix (ECC Level L, Versions 1–6). */
export function generateQrMatrix(rawText: string): QrMatrix {
  const enc = new TextEncoder();
  let bytes = enc.encode(rawText.trim() || 'kcomp');
  if (bytes.length > 134) bytes = bytes.subarray(0, 134);

  const spec = QR_SPECS.find((s) => bytes.length <= s.dataCodewords - 2) || QR_SPECS[QR_SPECS.length - 1];
  const n = spec.size;

  const isFunc = Array.from({ length: n }, () => Array<boolean>(n).fill(false));
  const base = Array.from({ length: n }, () => Array<boolean>(n).fill(false));

  const setFunc = (r: number, c: number, val: boolean): void => {
    if (r < 0 || r >= n || c < 0 || c >= n) return;
    isFunc[r][c] = true;
    base[r][c] = val;
  };

  // Finder patterns + white separators
  const placeFinder = (tr: number, tc: number): void => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark =
          inOuter &&
          (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setFunc(tr + dr, tc + dc, dark);
      }
    }
  };
  placeFinder(0, 0);
  placeFinder(0, n - 7);
  placeFinder(n - 7, 0);

  // Timing patterns
  for (let i = 8; i < n - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment pattern for Versions 2..6
  if (spec.alignCenter !== null) {
    const ac = spec.alignCenter;
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
        setFunc(ac + dr, ac + dc, dark);
      }
    }
  }

  // Reserve format areas + mandatory dark module
  for (let i = 0; i <= 8; i++) {
    if (!isFunc[8][i]) setFunc(8, i, false);
    if (!isFunc[i][8]) setFunc(i, 8, false);
  }
  for (let i = n - 8; i < n; i++) {
    setFunc(8, i, false);
    setFunc(i, 8, false);
  }
  setFunc(n - 8, 8, true);

  // Place data + RS EC codewords in zig-zag order
  const data = encodeDataCodewords(bytes, spec);
  const codewords = buildFinalCodewords(data, spec);
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let step = 0; step < n; step++) {
      const r = upward ? n - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = right - dx;
        if (isFunc[r][c]) continue;
        const bit = bitIdx < totalBits ? ((codewords[bitIdx >> 3] >>> (7 - (bitIdx & 7))) & 1) === 1 : false;
        base[r][c] = bit;
        bitIdx++;
      }
    }
  }

  // Evaluate all 8 masks & pick lowest penalty
  let bestGrid = base;
  let bestScore = Infinity;

  for (let m = 0; m < 8; m++) {
    const cand = base.map((row, r) => row.map((v, c) => (isFunc[r][c] ? v : v !== maskBit(m, r, c))));
    const fmt = computeFormatBits(m);
    for (let i = 0; i <= 5; i++) cand[8][i] = ((fmt >>> i) & 1) === 1;
    cand[8][7] = ((fmt >>> 6) & 1) === 1;
    cand[8][8] = ((fmt >>> 7) & 1) === 1;
    cand[7][8] = ((fmt >>> 8) & 1) === 1;
    for (let i = 9; i < 15; i++) cand[14 - i][8] = ((fmt >>> i) & 1) === 1;

    for (let i = 0; i < 8; i++) cand[8][n - 1 - i] = ((fmt >>> i) & 1) === 1;
    for (let i = 8; i < 15; i++) cand[n - 15 + i][8] = ((fmt >>> i) & 1) === 1;
    cand[n - 8][8] = true;

    const sc = penaltyScore(cand);
    if (sc < bestScore) {
      bestScore = sc;
      bestGrid = cand;
    }
  }

  return { version: spec.version, size: n, modules: bestGrid };
}

/**
 * Converts a QR matrix into merged horizontal vector rectangles in `IntUm` coordinates
 * suitable for Canvas 2D, Gerber RS-274X (`G36`/`G37`) and KiCad `.kicad_pcb`.
 */
export function buildQrSilkscreenRectsUm(
  text: string,
  originXUm: IntUm,
  originYUm: IntUm,
  targetSizeUm: IntUm = 9000
): { matrix: QrMatrix; moduleUm: IntUm; actualSizeUm: IntUm; rects: QrRectUm[] } {
  const matrix = generateQrMatrix(text);
  const moduleUm = Math.max(250, Math.floor(targetSizeUm / matrix.size));
  const actualSizeUm = moduleUm * matrix.size;
  const rects: QrRectUm[] = [];

  for (let r = 0; r < matrix.size; r++) {
    let c = 0;
    while (c < matrix.size) {
      if (!matrix.modules[r][c]) {
        c++;
        continue;
      }
      const startC = c;
      while (c < matrix.size && matrix.modules[r][c]) c++;
      rects.push({
        xUm: Math.round(originXUm + startC * moduleUm),
        yUm: Math.round(originYUm + r * moduleUm),
        widthUm: (c - startC) * moduleUm,
        heightUm: moduleUm
      });
    }
  }
  return { matrix, moduleUm, actualSizeUm, rects };
}
