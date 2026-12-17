// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Security (XSS / XXE / DoS) & Vector Flattening Tests for 100% DOM-Free Client SVG Importer & Symbol Presets
import { describe, expect, it } from 'vitest';
import { getBuiltinSvgPreset, sanitizeAndFlattenSvg } from '../core/shield';

describe('Shield v2 — DOM-Free XSS-Safe SVG Sanitizer & Vector Flattener', () => {
  it('strips scripts, event handlers, foreignObject, filters, DOCTYPE/XXE & external URLs without DOM access', () => {
    const maliciousSvg = `
      <!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" onload="alert('xss')">
        <script>alert('pwned')</script>
        <foreignObject width="100" height="100"><div>evil</div></foreignObject>
        <filter id="blur"><feGaussianBlur stdDeviation="5"/></filter>
        <image href="https://evil.example/track.png" width="10" height="10"/>
        <use xlink:href="javascript:alert(1)"/>
        <rect x="10" y="10" width="80" height="80" onclick="alert(2)" fill="#000"/>
      </svg>`;

    const res = sanitizeAndFlattenSvg(maliciousSvg, 10000);
    expect(res.ok).toBe(true);
    expect(res.rejectedSecurityElements).toBeGreaterThanOrEqual(5);
    expect(res.warnings.length).toBeGreaterThan(0);
    expect(res.paths).toHaveLength(1);
    expect(res.paths[0].closed).toBe(true);
    expect(res.paths[0].filled).toBe(true);
    expect(res.widthUm).toBe(10000);
    expect(res.heightUm).toBe(10000);
  });

  it('rejects empty, oversized, or script-only SVG payloads safely', () => {
    expect(sanitizeAndFlattenSvg('', 8000).ok).toBe(false);
    expect(sanitizeAndFlattenSvg('<svg><script>evil()</script></svg>', 8000).ok).toBe(false);
    expect(sanitizeAndFlattenSvg('<svg>' + 'x'.repeat(600_000) + '</svg>', 8000).ok).toBe(false);
  });

  it('flattens viewBox, nested <g transform>, curves (C/Q/A), rect, circle, ellipse, line, polyline & polygon to IntUm', () => {
    const complexSvg = `
      <svg viewBox="0 0 200 100">
        <g transform="translate(10, 5) scale(1.5, 1)">
          <path fill="none" stroke="#000" d="M0 0 L40 0 H60 V30 C60 50 40 60 20 60 Q0 60 0 40 A15 15 0 0 1 15 25 Z"/>
          <g transform="rotate(90 50 50)">
            <circle cx="50" cy="50" r="10" fill="#000"/>
            <ellipse cx="80" cy="50" rx="12" ry="6" fill="none" stroke="#000"/>
          </g>
        </g>
        <line x1="0" y1="90" x2="200" y2="90" stroke="#000"/>
        <polyline points="10,80 30,70 50,80" fill="none" stroke="#000"/>
        <polygon points="150,10 190,10 170,40" fill="#000"/>
      </svg>`;

    const res = sanitizeAndFlattenSvg(complexSvg, 20000);
    expect(res.ok).toBe(true);
    expect(res.widthUm).toBe(20000);
    expect(res.heightUm).toBe(10000);
    expect(res.paths.length).toBe(6);
    for (const sp of res.paths) {
      expect(sp.points.length).toBeGreaterThanOrEqual(2);
      for (const pt of sp.points) {
        expect(Number.isInteger(pt.xUm)).toBe(true);
        expect(Number.isInteger(pt.yUm)).toBe(true);
      }
    }
  });

  it('enforces vertex cap against DoS path bombs', () => {
    const segs = Array.from({ length: 600 }, (_, i) => `L${i} ${i % 10}`).join(' ');
    const bomb = `<svg viewBox="0 0 600 100">${Array.from({ length: 20 }, () => `<path d="M0 0 ${segs}"/>`).join('')}</svg>`;
    const res = sanitizeAndFlattenSvg(bomb, 10000);
    expect(res.ok).toBe(true);
    const totalVerts = res.paths.reduce((acc, p) => acc + p.points.length, 0);
    expect(totalVerts).toBeLessThanOrEqual(4096);
    expect(res.warnings.some((w) => w.toLowerCase().includes('limit'))).toBe(true);
  });

  it('provides valid Inkscape-safe built-in symbol presets (OSHW, ESD, High-Voltage, Pin-1 Arrow)', () => {
    for (const presetId of ['oshw', 'esd', 'high-voltage', 'pin1-arrow'] as const) {
      const preset = getBuiltinSvgPreset(presetId, 8000);
      expect(preset.ok).toBe(true);
      expect(preset.paths.length).toBeGreaterThan(0);
      expect(preset.widthUm).toBe(8000);
      expect(preset.rejectedSecurityElements).toBe(0);
    }
  });
});
