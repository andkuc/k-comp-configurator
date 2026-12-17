// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// 100% DOM-Free, XSS-Safe Client SVG Sanitizer & Path Flattener (IntUm)
import type { IntUm, PointUm, ShieldVectorSubpath } from '../../types';

export interface SvgImportResult {
  readonly ok: boolean;
  readonly paths: ReadonlyArray<ShieldVectorSubpath>;
  readonly widthUm: IntUm;
  readonly heightUm: IntUm;
  readonly warnings: ReadonlyArray<string>;
  readonly rejectedSecurityElements: number;
}

type Mat2D = readonly [number, number, number, number, number, number];
const IDENTITY: Mat2D = [1, 0, 0, 1, 0, 0];

const ALLOWED_TAGS = new Set(['svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon']);
const DANGEROUS_BLOCK_TAGS = new Set(['script', 'foreignobject', 'style', 'iframe', 'object', 'embed', 'filter', 'image', 'use']);
const MAX_SUBPATHS = 256;
const MAX_TOTAL_VERTICES = 4096;

function mulMat(m1: Mat2D, m2: Mat2D): Mat2D {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5]
  ];
}

function applyMat(m: Mat2D, x: number, y: number): { x: number; y: number } {
  return { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] };
}

function parseTransformAttr(raw: string | undefined): Mat2D {
  if (!raw) return IDENTITY;
  let acc: Mat2D = IDENTITY;
  const re = /(translate|scale|rotate|matrix)\s*\(([^)]*)\)/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(raw)) !== null) {
    const fn = match[1].toLowerCase();
    const nums = (match[2].match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || []).map(Number).filter(Number.isFinite);
    if (fn === 'translate' && nums.length >= 1) {
      acc = mulMat(acc, [1, 0, 0, 1, nums[0], nums[1] ?? 0]);
    } else if (fn === 'scale' && nums.length >= 1) {
      acc = mulMat(acc, [nums[0], 0, 0, nums[1] ?? nums[0], 0, 0]);
    } else if (fn === 'rotate' && nums.length >= 1) {
      const rad = (nums[0] * Math.PI) / 180;
      const c = Math.cos(rad);
      const s = Math.sin(rad);
      if (nums.length >= 3) {
        acc = mulMat(acc, [1, 0, 0, 1, nums[1], nums[2]]);
        acc = mulMat(acc, [c, s, -s, c, 0, 0]);
        acc = mulMat(acc, [1, 0, 0, 1, -nums[1], -nums[2]]);
      } else {
        acc = mulMat(acc, [c, s, -s, c, 0, 0]);
      }
    } else if (fn === 'matrix' && nums.length >= 6) {
      acc = mulMat(acc, [nums[0], nums[1], nums[2], nums[3], nums[4], nums[5]]);
    }
  }
  return acc;
}

function parseAttrs(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw)) !== null) {
    const k = m[1].toLowerCase();
    const v = m[2] ?? m[3] ?? '';
    // Strictly reject event handlers, external references, and javascript:/data: payloads
    if (k.startsWith('on') || k === 'href' || k === 'xlink:href' || /javascript:|data:|url\(/i.test(v)) continue;
    out[k] = v;
  }
  return out;
}

function numAttr(attrs: Record<string, string>, key: string, fallback = 0): number {
  const raw = attrs[key];
  if (!raw) return fallback;
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) ? n : fallback;
}

function isFilledAttr(attrs: Record<string, string>, defaultFilled: boolean): boolean {
  const fill = (attrs.fill || '').trim().toLowerCase();
  if (fill === 'none' || fill === 'transparent') return false;
  if (fill.length > 0) return true;
  const stroke = (attrs.stroke || '').trim().toLowerCase();
  if (stroke && stroke !== 'none') return false;
  return defaultFilled;
}

interface RawSubpath {
  points: Array<{ x: number; y: number }>;
  closed: boolean;
  filled: boolean;
}

function flattenCubic(
  p0x: number, p0y: number, p1x: number, p1y: number,
  p2x: number, p2y: number, p3x: number, p3y: number,
  out: Array<{ x: number; y: number }>
): void {
  const steps = 10;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    out.push({
      x: mt * mt * mt * p0x + 3 * mt * mt * t * p1x + 3 * mt * t * t * p2x + t * t * t * p3x,
      y: mt * mt * mt * p0y + 3 * mt * mt * t * p1y + 3 * mt * t * t * p2y + t * t * t * p3y
    });
  }
}

function flattenQuad(
  p0x: number, p0y: number, p1x: number, p1y: number, p2x: number, p2y: number,
  out: Array<{ x: number; y: number }>
): void {
  const steps = 8;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    out.push({
      x: mt * mt * p0x + 2 * mt * t * p1x + t * t * p2x,
      y: mt * mt * p0y + 2 * mt * t * p1y + t * t * p2y
    });
  }
}

function flattenSvgArc(
  x1: number, y1: number, rxIn: number, ryIn: number, phiDeg: number,
  largeArc: number, sweep: number, x2: number, y2: number,
  out: Array<{ x: number; y: number }>
): void {
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx < 1e-6 || ry < 1e-6 || (Math.abs(x1 - x2) < 1e-6 && Math.abs(y1 - y2) < 1e-6)) {
    out.push({ x: x2, y: y2 });
    return;
  }
  const phi = (phiDeg * Math.PI) / 180;
  const cPhi = Math.cos(phi);
  const sPhi = Math.sin(phi);
  const dx2 = (x1 - x2) / 2;
  const dy2 = (y1 - y2) / 2;
  const x1p = cPhi * dx2 + sPhi * dy2;
  const y1p = -sPhi * dx2 + cPhi * dy2;
  const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lam > 1) {
    const s = Math.sqrt(lam);
    rx *= s;
    ry *= s;
  }
  const num = Math.max(0, rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p);
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  const coef = (largeArc === sweep ? -1 : 1) * Math.sqrt(den > 1e-9 ? num / den : 0);
  const cxp = (coef * rx * y1p) / ry;
  const cyp = (-coef * ry * x1p) / rx;
  const cx = cPhi * cxp - sPhi * cyp + (x1 + x2) / 2;
  const cy = sPhi * cxp + cPhi * cyp + (y1 + y2) / 2;

  const angleOf = (ux: number, uy: number, vx: number, vy: number): number => {
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    const ang = Math.acos(Math.max(-1, Math.min(1, len > 1e-9 ? dot / len : 1)));
    return ux * vy - uy * vx < 0 ? -ang : ang;
  };
  const theta1 = angleOf(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dTheta = angleOf((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (sweep === 0 && dTheta > 0) dTheta -= Math.PI * 2;
  if (sweep === 1 && dTheta < 0) dTheta += Math.PI * 2;

  const steps = Math.max(6, Math.min(36, Math.ceil((Math.abs(dTheta) * 18) / Math.PI)));
  for (let i = 1; i <= steps; i++) {
    const a = theta1 + (dTheta * i) / steps;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    out.push({
      x: cx + cPhi * rx * ca - sPhi * ry * sa,
      y: cy + sPhi * rx * ca + cPhi * ry * sa
    });
  }
}

function parsePathD(d: string, filled: boolean): RawSubpath[] {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) || [];
  const subs: RawSubpath[] = [];
  let curPts: Array<{ x: number; y: number }> = [];
  let cmd = '';
  let i = 0;
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  let lastCx = 0;
  let lastCy = 0;
  let lastCmd = '';

  const nextNum = (): number => {
    const v = Number(tokens[i++]);
    return Number.isFinite(v) ? v : 0;
  };
  const flush = (closed: boolean): void => {
    if (curPts.length >= 2) subs.push({ points: curPts, closed, filled });
    curPts = [];
  };

  while (i < tokens.length && subs.length < MAX_SUBPATHS) {
    if (/^[a-zA-Z]$/.test(tokens[i])) {
      cmd = tokens[i++];
    } else if (!cmd) {
      i++;
      continue;
    }
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    if (C === 'M') {
      flush(false);
      x = (rel ? x : 0) + nextNum();
      y = (rel ? y : 0) + nextNum();
      sx = x;
      sy = y;
      curPts.push({ x, y });
      cmd = rel ? 'l' : 'L';
    } else if (C === 'L') {
      x = (rel ? x : 0) + nextNum();
      y = (rel ? y : 0) + nextNum();
      curPts.push({ x, y });
    } else if (C === 'H') {
      x = (rel ? x : 0) + nextNum();
      curPts.push({ x, y });
    } else if (C === 'V') {
      y = (rel ? y : 0) + nextNum();
      curPts.push({ x, y });
    } else if (C === 'C') {
      const ox = rel ? x : 0;
      const oy = rel ? y : 0;
      const x1 = ox + nextNum(), y1 = oy + nextNum();
      const x2 = ox + nextNum(), y2 = oy + nextNum();
      const nx = ox + nextNum(), ny = oy + nextNum();
      flattenCubic(x, y, x1, y1, x2, y2, nx, ny, curPts);
      lastCx = x2; lastCy = y2; x = nx; y = ny;
    } else if (C === 'S') {
      const ox = rel ? x : 0;
      const oy = rel ? y : 0;
      const x1 = lastCmd === 'C' || lastCmd === 'S' ? 2 * x - lastCx : x;
      const y1 = lastCmd === 'C' || lastCmd === 'S' ? 2 * y - lastCy : y;
      const x2 = ox + nextNum(), y2 = oy + nextNum();
      const nx = ox + nextNum(), ny = oy + nextNum();
      flattenCubic(x, y, x1, y1, x2, y2, nx, ny, curPts);
      lastCx = x2; lastCy = y2; x = nx; y = ny;
    } else if (C === 'Q') {
      const ox = rel ? x : 0;
      const oy = rel ? y : 0;
      const qx = ox + nextNum(), qy = oy + nextNum();
      const nx = ox + nextNum(), ny = oy + nextNum();
      flattenQuad(x, y, qx, qy, nx, ny, curPts);
      lastCx = qx; lastCy = qy; x = nx; y = ny;
    } else if (C === 'T') {
      const ox = rel ? x : 0;
      const oy = rel ? y : 0;
      const qx = lastCmd === 'Q' || lastCmd === 'T' ? 2 * x - lastCx : x;
      const qy = lastCmd === 'Q' || lastCmd === 'T' ? 2 * y - lastCy : y;
      const nx = ox + nextNum(), ny = oy + nextNum();
      flattenQuad(x, y, qx, qy, nx, ny, curPts);
      lastCx = qx; lastCy = qy; x = nx; y = ny;
    } else if (C === 'A') {
      const rx = nextNum(), ry = nextNum(), rot = nextNum(), la = nextNum(), sw = nextNum();
      const nx = (rel ? x : 0) + nextNum(), ny = (rel ? y : 0) + nextNum();
      flattenSvgArc(x, y, rx, ry, rot, la, sw, nx, ny, curPts);
      x = nx; y = ny;
    } else if (C === 'Z') {
      x = sx; y = sy;
      flush(true);
      cmd = '';
    } else {
      break;
    }
    lastCmd = C;
  }
  flush(false);
  return subs;
}

function parsePointsList(raw: string): Array<{ x: number; y: number }> {
  const nums = (raw.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || []).map(Number).filter(Number.isFinite);
  const out: Array<{ x: number; y: number }> = [];
  for (let i = 0; i + 1 < nums.length; i += 2) out.push({ x: nums[i], y: nums[i + 1] });
  return out;
}

/**
 * Parses and sanitizes an untrusted SVG string completely DOM-free (zero `DOMParser`, zero `innerHTML`)
 * and flattens all allowed vector shapes into centered local `IntUm` subpaths scaled to `targetWidthUm`.
 */
export function sanitizeAndFlattenSvg(
  rawSvg: string,
  targetWidthUm: IntUm = 10000
): SvgImportResult {
  const warnings: string[] = [];
  let rejected = 0;

  if (!rawSvg || rawSvg.length > 512_000) {
    return { ok: false, paths: [], widthUm: 0, heightUm: 0, warnings: ['SVG input is empty or exceeds 500 KB limit.'], rejectedSecurityElements: 0 };
  }

  // Strip XML comments, DOCTYPE/ENTITY (XXE), and dangerous element blocks before tokenizing
  let cleaned = rawSvg
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, () => { rejected++; return ''; })
    .replace(/<!ENTITY[\s\S]*?>/gi, () => { rejected++; return ''; });

  for (const bad of DANGEROUS_BLOCK_TAGS) {
    const pairRe = new RegExp(`<${bad}\\b[^>]*>[\\s\\S]*?<\\/${bad}\\s*>`, 'gi');
    const selfRe = new RegExp(`<${bad}\\b[^>]*\\/?>`, 'gi');
    cleaned = cleaned.replace(pairRe, () => { rejected++; return ''; });
    cleaned = cleaned.replace(selfRe, () => { rejected++; return ''; });
  }
  if (rejected > 0) warnings.push(`Stripped ${rejected} unsafe/unsupported SVG element(s).`);

  const rawSubs: RawSubpath[] = [];
  const matStack: Mat2D[] = [IDENTITY];
  let viewBox: readonly [number, number, number, number] | null = null;
  let totalVerts = 0;

  const tagRe = /<(\/?)([a-zA-Z][\w:-]*)([^>]*?)(\/?)>/g;
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(cleaned)) !== null && rawSubs.length < MAX_SUBPATHS && totalVerts < MAX_TOTAL_VERTICES) {
    const isClose = match[1] === '/';
    const tag = match[2].toLowerCase();
    const attrStr = match[3] || '';
    const isSelfClose = match[4] === '/';

    if (isClose) {
      if ((tag === 'g' || tag === 'svg') && matStack.length > 1) matStack.pop();
      continue;
    }
    if (!ALLOWED_TAGS.has(tag)) continue;

    const attrs = parseAttrs(attrStr);
    const localMat = parseTransformAttr(attrs.transform);
    const curMat = mulMat(matStack[matStack.length - 1], localMat);

    if (tag === 'svg') {
      if (attrs.viewbox) {
        const vb = attrs.viewbox.trim().split(/[\s,]+/).map(Number);
        if (vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0) {
          viewBox = [vb[0], vb[1], vb[2], vb[3]];
        }
      }
      if (!isSelfClose) matStack.push(curMat);
      continue;
    }
    if (tag === 'g') {
      if (!isSelfClose) matStack.push(curMat);
      continue;
    }

    const pushTransformed = (pts: ReadonlyArray<{ x: number; y: number }>, closed: boolean, filled: boolean): void => {
      if (pts.length < 2 || rawSubs.length >= MAX_SUBPATHS) return;
      const room = MAX_TOTAL_VERTICES - totalVerts;
      if (room < 2) return;
      const clipped = pts.slice(0, room).map((p) => applyMat(curMat, p.x, p.y));
      totalVerts += clipped.length;
      rawSubs.push({ points: clipped, closed, filled });
    };

    if (tag === 'path' && attrs.d) {
      const filled = isFilledAttr(attrs, true);
      for (const sp of parsePathD(attrs.d, filled)) {
        pushTransformed(sp.points, sp.closed, sp.filled);
      }
    } else if (tag === 'rect') {
      const rx = numAttr(attrs, 'x'), ry = numAttr(attrs, 'y');
      const w = numAttr(attrs, 'width'), h = numAttr(attrs, 'height');
      if (w > 0 && h > 0) {
        pushTransformed(
          [{ x: rx, y: ry }, { x: rx + w, y: ry }, { x: rx + w, y: ry + h }, { x: rx, y: ry + h }],
          true,
          isFilledAttr(attrs, true)
        );
      }
    } else if (tag === 'circle' || tag === 'ellipse') {
      const cx = numAttr(attrs, 'cx'), cy = numAttr(attrs, 'cy');
      const rx = tag === 'circle' ? numAttr(attrs, 'r') : numAttr(attrs, 'rx');
      const ry = tag === 'circle' ? rx : numAttr(attrs, 'ry');
      if (rx > 0 && ry > 0) {
        const pts: Array<{ x: number; y: number }> = [];
        for (let s = 0; s < 24; s++) {
          const a = (s / 24) * Math.PI * 2;
          pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
        }
        pushTransformed(pts, true, isFilledAttr(attrs, true));
      }
    } else if (tag === 'line') {
      pushTransformed(
        [{ x: numAttr(attrs, 'x1'), y: numAttr(attrs, 'y1') }, { x: numAttr(attrs, 'x2'), y: numAttr(attrs, 'y2') }],
        false,
        false
      );
    } else if ((tag === 'polyline' || tag === 'polygon') && attrs.points) {
      const pts = parsePointsList(attrs.points);
      pushTransformed(pts, tag === 'polygon', tag === 'polygon' ? isFilledAttr(attrs, true) : false);
    }
  }

  if (rawSubs.length === 0) {
    return { ok: false, paths: [], widthUm: 0, heightUm: 0, warnings: [...warnings, 'No valid SVG vector paths found.'], rejectedSecurityElements: rejected };
  }
  if (totalVerts >= MAX_TOTAL_VERTICES) warnings.push('SVG geometry truncated at vertex safety limit.');

  // Compute source bounds (prefer explicit viewBox if it encloses content, else tight geometry bounds)
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const sp of rawSubs) {
    for (const p of sp.points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }
  const srcW = Math.max(1e-4, viewBox ? viewBox[2] : maxX - minX);
  const srcH = Math.max(1e-4, viewBox ? viewBox[3] : maxY - minY);
  const srcCx = viewBox ? viewBox[0] + viewBox[2] / 2 : (minX + maxX) / 2;
  const srcCy = viewBox ? viewBox[1] + viewBox[3] / 2 : (minY + maxY) / 2;

  const clampedW = Math.max(1000, Math.min(120_000, Math.round(targetWidthUm)));
  const scale = clampedW / srcW;
  const heightUm = Math.max(500, Math.round(srcH * scale));

  const paths: ShieldVectorSubpath[] = rawSubs.map((sp) => ({
    closed: sp.closed,
    filled: sp.filled,
    points: sp.points.map((p): PointUm => ({
      xUm: Math.round((p.x - srcCx) * scale),
      yUm: Math.round((p.y - srcCy) * scale)
    }))
  }));

  return { ok: true, paths, widthUm: clampedW, heightUm, warnings, rejectedSecurityElements: rejected };
}
