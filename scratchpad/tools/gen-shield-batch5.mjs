// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Scratch generator for Ticket #50 batch 5 / Wave B (hc12, rf433-rx, rf433-tx, ld2410c, ld2450).
// Derives module.svg pads/holes/parts + module.json pinAnchors/shieldBridge from ONE uniform scale S.
// Based on gen-shield-batch4.mjs; adds: vertical leaded IC (icV), filled polygons, light sensor + SOD diode helpers,
// cylinder axis/sides passthrough, upright specs (mountStyle) and a per-spec minimum pad pitch (2.0 mm headers).
// usage: node gen-shield-batch5.mjs <repoRoot> [--write]
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.argv[2];
const WRITE = process.argv.includes('--write');
if (!ROOT) {
  console.error('usage: node gen-shield-batch5.mjs <repoRoot> [--write]');
  process.exit(2);
}

const STANDOFF = 8.5;
const THICK = 1.6;
const fmt = (v, d = 2) => {
  const p = 10 ** d;
  let r = Math.round(v * p) / p;
  if (Object.is(r, -0)) r = 0;
  return String(r);
};
const um = (mm) => Math.round(mm * 1000);

const DEFS = {
  metalCan: [
    '    <linearGradient id="metalCan" x1="0%" y1="0%" x2="100%" y2="100%">',
    '      <stop offset="0%" stop-color="#f1f5f9"/>',
    '      <stop offset="50%" stop-color="#cbd5e1"/>',
    '      <stop offset="100%" stop-color="#64748b"/>',
    '    </linearGradient>'
  ]
};

function mk(spec) {
  const { S, cx, cy } = spec;
  const X = (mm) => cx + mm * S;
  const Y = (mm) => cy + mm * S;
  const L = (mm) => mm * S;
  const c = { S, X, Y, L };
  c.rect = (x0, y0, w, h, attrs) =>
    `<rect x="${fmt(X(x0))}" y="${fmt(Y(y0))}" width="${fmt(L(w))}" height="${fmt(L(h))}" ${attrs}/>`;
  c.rectC = (xm, ym, w, h, attrs) => c.rect(xm - w / 2, ym - h / 2, w, h, attrs);
  c.circ = (xm, ym, rPx, attrs) => `<circle cx="${fmt(X(xm))}" cy="${fmt(Y(ym))}" r="${fmt(rPx)}" ${attrs}/>`;
  c.textAt = (xPx, yPx, str, { size = 6, fill = '#ffffff', anchor = 'middle', bold = true, rotate = 0 } = {}) => {
    const x = fmt(xPx);
    const y = fmt(yPx);
    const tr = rotate ? ` transform="rotate(${rotate} ${x} ${y})"` : '';
    return `<text x="${x}" y="${y}" fill="${fill}" font-family="monospace" font-size="${size}"${bold ? ' font-weight="bold"' : ''} text-anchor="${anchor}"${tr}>${str}</text>`;
  };
  c.text = (xm, ym, str, o = {}) => c.textAt(X(xm), Y(ym), str, o);
  c.path = (pts, color, w = 1.4) =>
    `<path d="${pts.map((p, i) => `${i ? 'L' : 'M'} ${fmt(X(p[0]))} ${fmt(Y(p[1]))}`).join(' ')}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linejoin="round"/>`;
  c.res = (b) => {
    const horiz = b.w >= b.d;
    const fs = Math.min(4.4, L(Math.min(b.w, b.d)) * 0.7);
    return [
      c.rectC(b.cx, b.cy, b.w, b.d, 'rx="1" fill="#cbd5e1"'),
      horiz
        ? c.rectC(b.cx, b.cy, b.w * 0.62, b.d, 'fill="#0f172a"')
        : c.rectC(b.cx, b.cy, b.w, b.d * 0.62, 'fill="#0f172a"'),
      b.code && horiz ? c.textAt(X(b.cx), Y(b.cy) + fs * 0.36, b.code, { size: fmt(fs, 1), fill: '#e2e8f0', bold: false }) : ''
    ].join('');
  };
  c.cap = (b) =>
    [
      c.rectC(b.cx, b.cy, b.w, b.d, 'rx="1" fill="#cbd5e1"'),
      b.w >= b.d
        ? c.rectC(b.cx, b.cy, b.w * 0.58, b.d, 'fill="#b45309"')
        : c.rectC(b.cx, b.cy, b.w, b.d * 0.58, 'fill="#b45309"')
    ].join('');
  c.led = (b) =>
    [
      c.rectC(b.cx, b.cy, b.w, b.d, 'rx="0.8" fill="#cbd5e1"'),
      b.w >= b.d ? c.rectC(b.cx, b.cy, b.w * 0.58, b.d, 'fill="#fecaca"') : c.rectC(b.cx, b.cy, b.w, b.d * 0.58, 'fill="#fecaca"'),
      c.rectC(b.cx, b.cy, Math.min(b.w, b.d) * 0.55, Math.min(b.w, b.d) * 0.55, 'fill="#ef4444"')
    ].join('');
  const leadXs = (k) => (k === 1 ? [0] : k === 2 ? [-0.3, 0.3] : [-0.36, 0, 0.36]);
  // SOT-23 family, leads on the top/bottom edges (body long axis along X)
  c.sot = (b) => {
    const out = [c.rectC(b.cx, b.cy, b.w, b.d, 'rx="1" fill="#0f172a" stroke="#334155" stroke-width="0.6"')];
    const lw = 0.36;
    const lh = 0.32;
    for (const f of leadXs(b.top ?? 2)) out.push(c.rect(b.cx + f * b.w - lw / 2, b.cy - b.d / 2 - lh, lw, lh, 'fill="#cbd5e1"'));
    for (const f of leadXs(b.bottom ?? 1)) out.push(c.rect(b.cx + f * b.w - lw / 2, b.cy + b.d / 2, lw, lh, 'fill="#cbd5e1"'));
    const fs = Math.min(5.0, L(b.d) * 0.48);
    if (b.code) out.push(c.textAt(X(b.cx), Y(b.cy) + fs * 0.36, b.code, { size: fmt(fs, 1), fill: '#cbd5e1', bold: false }));
    return out.join('');
  };
  // SOT-23 family rotated 90 deg, leads on the left/right edges (body long axis along Y)
  c.sotV = (b) => {
    const out = [c.rectC(b.cx, b.cy, b.w, b.d, 'rx="1" fill="#0f172a" stroke="#334155" stroke-width="0.6"')];
    const lw = 0.36;
    const lh = 0.32;
    for (const f of leadXs(b.left ?? 3)) out.push(c.rect(b.cx - b.w / 2 - lh, b.cy + f * b.d - lw / 2, lh, lw, 'fill="#cbd5e1"'));
    for (const f of leadXs(b.right ?? 3)) out.push(c.rect(b.cx + b.w / 2, b.cy + f * b.d - lw / 2, lh, lw, 'fill="#cbd5e1"'));
    return out.join('');
  };
  // 4x0603 resistor array: black body with 4 terminal pairs on the long edges
  c.rpack = (b) => {
    const out = [c.rectC(b.cx, b.cy, b.w, b.d, 'rx="0.6" fill="#0f172a" stroke="#334155" stroke-width="0.5"')];
    for (let i = 0; i < 4; i++) {
      const x = b.cx - b.w / 2 + (b.w * (i + 0.5)) / 4;
      out.push(c.rectC(x, b.cy - b.d / 2 + 0.2, (b.w / 4) * 0.6, 0.4, 'fill="#cbd5e1"'));
      out.push(c.rectC(x, b.cy + b.d / 2 - 0.2, (b.w / 4) * 0.6, 0.4, 'fill="#cbd5e1"'));
    }
    return out.join('');
  };
  c.xtal = (b) =>
    [
      c.rectC(b.cx, b.cy, b.w, b.d, 'rx="1.2" fill="url(#metalCan)" stroke="#64748b" stroke-width="0.8"'),
      b.code ? c.textAt(X(b.cx), Y(b.cy) + 1.4, b.code, { size: 3.8, fill: '#334155', bold: false }) : ''
    ].join('');
  // 2-way slide DIP switch: switch 1 ON (slider up), switch 2 OFF (slider down)
  c.dip = (b) => {
    const out = [c.rectC(b.cx, b.cy, b.w, b.d, 'rx="1" fill="#2563eb" stroke="#1e3a8a" stroke-width="0.8"')];
    for (const k of [0, 1]) {
      const x = b.cx + (k - 0.5) * b.w * 0.46;
      out.push(c.rectC(x, b.cy, b.w * 0.3, b.d * 0.72, 'rx="0.6" fill="#f8fafc"'));
      out.push(c.rectC(x, b.cy + (k === 0 ? -1 : 1) * b.d * 0.17, b.w * 0.22, b.d * 0.3, 'rx="0.4" fill="#334155"'));
    }
    return out.join('');
  };
  c.ind = (b) =>
    [
      c.rectC(b.cx, b.cy, b.w, b.d, 'rx="1" fill="#334155" stroke="#0f172a" stroke-width="0.5"'),
      c.rect(b.cx - b.w / 2, b.cy - b.d / 2, b.w * 0.16, b.d, 'fill="#cbd5e1"'),
      c.rect(b.cx + b.w / 2 - b.w * 0.16, b.cy - b.d / 2, b.w * 0.16, b.d, 'fill="#cbd5e1"')
    ].join('');
  // Leaded IC (MSOP/SOIC): body + n gull-wing leads per long side (leads on the top/bottom edges)
  c.ic = (b) => {
    const out = [];
    const span = (b.leadsPerSide - 1) * b.pitch;
    for (let i = 0; i < b.leadsPerSide; i++) {
      const x = b.cx - span / 2 + i * b.pitch;
      out.push(
        c.rectC(x, b.cy - b.d / 2 - b.leadLen / 2, b.leadW, b.leadLen, 'fill="#cbd5e1"') +
          c.rectC(x, b.cy + b.d / 2 + b.leadLen / 2, b.leadW, b.leadLen, 'fill="#cbd5e1"')
      );
    }
    out.push(c.rectC(b.cx, b.cy, b.w, b.d, 'rx="1.5" fill="url(#icBody)" stroke="#475569" stroke-width="1"'));
    out.push(c.circ(b.cx - b.w / 2 + 0.6, b.cy + b.d / 2 - 0.6, 0.2 * c.S, 'fill="#64748b"'));
    return out;
  };
  // Leaded IC rotated 90 deg (TSSOP/SOIC): n gull-wing leads per long side on the left/right edges
  c.icV = (b) => {
    const out = [];
    const span = (b.leadsPerSide - 1) * b.pitch;
    for (let i = 0; i < b.leadsPerSide; i++) {
      const y = b.cy - span / 2 + i * b.pitch;
      out.push(
        c.rectC(b.cx - b.w / 2 - b.leadLen / 2, y, b.leadLen, b.leadW, 'fill="#cbd5e1"') +
          c.rectC(b.cx + b.w / 2 + b.leadLen / 2, y, b.leadLen, b.leadW, 'fill="#cbd5e1"')
      );
    }
    out.push(c.rectC(b.cx, b.cy, b.w, b.d, 'rx="1.2" fill="url(#icBody)" stroke="#475569" stroke-width="0.9"'));
    out.push(c.circ(b.cx - b.w / 2 + 0.6, b.cy - b.d / 2 + 0.6, 0.2 * c.S, 'fill="#64748b"'));
    return out;
  };
  // Filled polygon from mm points
  c.poly = (pts, attrs) => `<polygon points="${pts.map((p) => `${fmt(X(p[0]))},${fmt(Y(p[1]))}`).join(' ')}" ${attrs}/>`;
  // 1206 ambient light sensor: white package with a clear window over a yellow die
  c.lsens = (b) =>
    [
      c.rectC(b.cx, b.cy, b.w, b.d, 'rx="0.8" fill="#f8fafc" stroke="#94a3b8" stroke-width="0.6"'),
      c.rectC(b.cx, b.cy, b.w * 0.45, b.d * 0.6, 'rx="0.5" fill="#fbbf24" stroke="#b45309" stroke-width="0.4"')
    ].join('');
  // SOD-123 diode: dark body, metal terminals, cathode band
  c.diode = (b) =>
    [
      c.rectC(b.cx, b.cy, b.w, b.d * 0.7, 'fill="#cbd5e1"'),
      c.rectC(b.cx, b.cy, b.w * 0.62, b.d, 'rx="0.6" fill="#1e293b" stroke="#475569" stroke-width="0.5"'),
      c.rectC(b.cx - b.w * 0.2, b.cy, b.w * 0.08, b.d, 'fill="#e2e8f0"')
    ].join('');
  return c;
}

// ---------------------------------------------------------------------------------------------
// Module specs (all geometry in mm relative to the breakout PCB center, +X right, +Y down)
// ---------------------------------------------------------------------------------------------
const HC12_HDR_Y = 12.7;
const RX_HDR_Y = 5.7;
const TX_HDR_Y = 8.2;
const LD10_HDR_Y = -6.6;
const LD50_ROWS = [-3.46, -1.46, 0.54, 2.54];

const SPECS = [
  {
    id: 'hc12',
    vb: [204, 174], S: 5.6, cx: 62, cy: 87, W: 13.2, H: 27.4,
    pcb: '#1d4ed8', pcbStroke: '#1e3a8a', traceColor: '#2563eb',
    defs: ['metalCan'],
    desc: 'HC-12 433 MHz UART transceiver (SI4463 + STM8S003, layout per open STEP model): 5-pin bottom header, u.FL jack + ANT/GND edge pads at the top end; spring antenna drawn beside the PCB',
    labelSide: 'above', labelSize: 5,
    pins: [
      { id: 'VCC', x: -5.08, y: HC12_HDR_Y, role: 'vcc', pin1: true, elec: true },
      { id: 'GND', x: -2.54, y: HC12_HDR_Y, role: 'gnd', elec: true },
      { id: 'RXD', x: 0, y: HC12_HDR_Y, role: 'io', elec: true },
      { id: 'TXD', x: 2.54, y: HC12_HDR_Y, role: 'io', elec: true },
      { id: 'SET', x: 5.08, y: HC12_HDR_Y, role: 'io', elec: true, optional: true, labelColor: '#93c5fd' }
    ],
    holes: [],
    holeNote: 'No mounting holes (the HC-12 is held by its header)',
    main3d: [
      { shape: 'box', cx: 1.35, cy: 5.15, w: 4.4, d: 6.5, h: 1.2, color: '#1e293b', label: 'STM8S003F3 MCU (TSSOP-20)' },
      { shape: 'box', cx: -1.35, cy: 5.15, w: 1.0, d: 6.1, h: 0.75, color: '#cbd5e1', label: 'TSSOP-20 Leads (Left Row)' },
      { shape: 'box', cx: 4.05, cy: 5.15, w: 1.0, d: 6.1, h: 0.75, color: '#cbd5e1', label: 'TSSOP-20 Leads (Right Row)' },
      { shape: 'box', cx: 0.28, cy: -1.75, w: 4.0, d: 4.0, h: 1.0, color: '#1e293b', label: 'SI4463 433 MHz Transceiver (QFN-20)' },
      { shape: 'box', cx: 4.9, cy: -0.65, w: 2.4, d: 3.0, h: 0.8, color: '#cbd5e1', label: '30 MHz Crystal (3225)' },
      { shape: 'box', cx: -4.55, cy: -11.0, w: 2.6, d: 2.6, h: 1.25, color: '#e2e8f0', label: 'u.FL / IPEX Antenna Jack' }
    ],
    parts: [
      { kind: 'sotV', cx: -4.7, cy: 4.32, w: 1.4, d: 2.7, h: 1.0, color: '#0f172a', label: '3.3V LDO (SOT-23)', left: 1, right: 2 },
      { kind: 'cap', cx: -4.65, cy: 1.69, w: 2.0, d: 1.2, svgOnly: true },
      { kind: 'cap', cx: -5.92, cy: 9.85, w: 0.85, d: 1.4, svgOnly: true },
      { kind: 'cap', cx: 0.8, cy: -6.6, w: 1.0, d: 0.5, svgOnly: true },
      { kind: 'cap', cx: 2.35, cy: -11.75, w: 1.0, d: 0.5, svgOnly: true },
      { kind: 'cap', cx: 2.35, cy: -10.5, w: 1.0, d: 0.5, svgOnly: true },
      { kind: 'cap', cx: 5.07, cy: -9.75, w: 0.5, d: 1.0, svgOnly: true },
      { kind: 'cap', cx: 5.07, cy: -7.45, w: 0.5, d: 1.0, svgOnly: true },
      { kind: 'cap', cx: -1.93, cy: -10.5, w: 0.5, d: 1.0, svgOnly: true },
      { kind: 'res', cx: -5.07, cy: -0.56, w: 0.5, d: 1.0, svgOnly: true },
      { kind: 'res', cx: -3.78, cy: -0.56, w: 0.5, d: 1.0, svgOnly: true },
      { kind: 'res', cx: -3.78, cy: -2.76, w: 0.5, d: 1.0, svgOnly: true },
      { kind: 'res', cx: -4.3, cy: -7.45, w: 1.0, d: 0.5, svgOnly: true },
      { kind: 'res', cx: -2.0, cy: -8.75, w: 1.0, d: 0.5, svgOnly: true },
      { kind: 'res', cx: -2.0, cy: -7.45, w: 1.0, d: 0.5, svgOnly: true },
      { kind: 'res', cx: 4.35, cy: -4.6, w: 1.0, d: 0.5, svgOnly: true },
      { kind: 'ind', cx: 2.63, cy: -8.6, w: 1.0, d: 1.9, svgOnly: true },
      { kind: 'res', cx: -0.1, cy: 10.32, w: 0.5, d: 1.0, svgOnly: true },
      { kind: 'res', cx: 1.15, cy: 10.32, w: 0.5, d: 1.0, svgOnly: true },
      { kind: 'res', cx: 5.55, cy: 10.1, w: 0.5, d: 1.0, svgOnly: true },
      { kind: 'res', cx: 5.95, cy: 7.92, w: 0.5, d: 1.0, svgOnly: true }
    ],
    traces: [
      [[-5.08, 11.85], [-5.08, 6.4], [-4.7, 5.9]],
      [[0, 11.85], [0, 9.2], [-1.35, 8.5]],
      [[2.54, 11.85], [2.54, 9.2], [4.05, 8.5]],
      [[0.28, -3.8], [0.28, -5.6], [-1.7, -7.0], [-1.7, -11.5]],
      [[-3.2, -11.0], [-1.7, -11.0]]
    ],
    art: (c) => {
      const o = ['<!-- Antenna end: GND / ANT / GND edge pads (spring antenna solder point, not header pins) -->'];
      for (const [x, long] of [[-4.24, false], [-1.7, true], [0.84, false]]) {
        const y0 = long ? -13.6 : -13.6;
        const h = long ? 2.0 : 0.8;
        o.push(c.rect(x - 0.8, y0, 1.6, h, 'rx="0.6" fill="url(#goldPad)" stroke="#92400e" stroke-width="0.6"') +
          c.circ(x, -13.1, 0.38 * c.S, 'fill="#334155"'));
      }
      o.push('<!-- 433 MHz spring antenna soldered to ANT (Workbench card only, outside the PCB crop) -->');
      const ax = c.X(-1.7);
      const ay = c.Y(-13.1);
      o.push(`<path d="M ${fmt(ax)} ${fmt(ay)} L ${fmt(ax)} 5 L 150 5 L 162 18" fill="none" stroke="#94a3b8" stroke-width="2"/>`);
      for (let i = 0; i < 15; i++) {
        o.push(`<ellipse cx="162" cy="${fmt(24 + i * 8.4)}" rx="14" ry="3.8" fill="none" stroke="#94a3b8" stroke-width="2.4"/>`);
      }
      o.push(c.textAt(162, 158, '433MHz ANT', { size: 6.6, fill: '#cbd5e1' }));
      o.push('<!-- u.FL / IPEX jack, SI4463 QFN-20, STM8S003 TSSOP-20 (positions match topBodies3d) -->');
      o.push(c.rectC(-4.55, -11.0, 2.6, 2.6, 'rx="1" fill="#e2e8f0" stroke="#64748b" stroke-width="0.8"') +
        c.circ(-4.55, -11.0, 0.8 * c.S, 'fill="#cbd5e1" stroke="#475569" stroke-width="0.6"') +
        c.circ(-4.55, -11.0, 0.3 * c.S, 'fill="#fbbf24"'));
      o.push(c.rectC(0.28, -1.75, 4.0, 4.0, 'rx="1.2" fill="url(#icBody)" stroke="#475569" stroke-width="0.9"') +
        c.circ(-1.32, -3.35, 0.22 * c.S, 'fill="#64748b"'));
      o.push(...c.icV({ cx: 1.35, cy: 5.15, w: 4.4, d: 6.5, leadsPerSide: 10, pitch: 0.65, leadW: 0.3, leadLen: 1.0 }));
      o.push(c.xtal({ cx: 4.9, cy: -0.65, w: 2.4, d: 3.0, code: '' }));
      return o;
    },
    texts: (c) => [
      c.text(0.28, -1.2, 'SI4463', { size: 4.2, fill: '#e2e8f0' }),
      c.text(1.35, 5.15, 'STM8S003', { size: 4.2, fill: '#e2e8f0', rotate: -90 }),
      c.text(-1.7, -9.0, 'ANT', { size: 4, fill: '#bfdbfe' }),
      c.text(-3.0, 8.4, 'HC-12', { size: 6.5, fill: '#ffffff', rotate: -90 })
    ]
  },
  {
    id: 'rf433-rx',
    vb: [164, 166], S: 5.0, cx: 82, cy: 83, W: 30.0, H: 14.0,
    pcb: '#16a34a', pcbStroke: '#14532d', traceColor: '#15803d',
    mountStyle: 'upright',
    desc: 'XY-MK-5V / MX-RM-5V 433 MHz superregenerative receiver: 4-pin header (VCC, DATA, DATA, GND) on a 90 deg bent header, LM358 slicer, tuning coil, ANT pad',
    labelSide: 'above', labelSize: 4.4,
    pins: [
      { id: 'VCC', x: -2.56, y: RX_HDR_Y, role: 'vcc', pin1: true, elec: true },
      { id: 'DATA', x: -5.1, y: RX_HDR_Y, role: 'io', elec: true },
      { id: 'DATA2', x: -7.64, y: RX_HDR_Y, role: 'nc', label: 'DATA', labelColor: '#bbf7d0' },
      { id: 'GND', x: -10.18, y: RX_HDR_Y, role: 'gnd', elec: true }
    ],
    holes: [],
    holeNote: 'No mounting holes (stands on its 90 deg header)',
    main3d: [
      { shape: 'box', cx: 4.5, cy: -1.5, w: 5.0, d: 5.0, h: 3.5, color: '#e5e7eb', label: 'Adjustable RF Coil (433 MHz Tuning)' },
      { shape: 'cylinder', cx: 4.5, cy: -1.5, dia: 3.0, h: 0.8, z: 3.5, color: '#b91c1c', label: 'Tuning Slug' },
      { shape: 'cylinder', axis: 'x', cx: 11.0, cy: -2.0, dia: 3.0, h: 5.0, color: '#b45309', label: 'Air-Core Antenna Coil' }
    ],
    parts: [
      { kind: 'ic', cx: -6.4, cy: -2.0, w: 4.9, d: 3.9, h: 1.5, color: '#1e293b', label: 'LM358 Data Slicer (SOIC-8)', leadsPerSide: 4, pitch: 1.27, leadW: 0.4, leadLen: 1.0 },
      { kind: 'sot', cx: 0.2, cy: -4.2, w: 2.9, d: 1.6, h: 1.1, color: '#0f172a', label: 'RF Oscillator Transistor (SOT-23)', top: 1, bottom: 2 },
      { kind: 'res', cx: -1.2, cy: 2.4, w: 1.6, d: 0.8, code: '473', svgOnly: true },
      { kind: 'cap', cx: 1.4, cy: 2.4, w: 1.6, d: 0.8, svgOnly: true },
      { kind: 'res', cx: 4.0, cy: 3.4, w: 1.6, d: 0.8, code: '104', svgOnly: true },
      { kind: 'cap', cx: -12.6, cy: -2.0, w: 0.8, d: 1.6, svgOnly: true },
      { kind: 'cap', cx: -1.6, cy: -1.2, w: 0.8, d: 1.6, svgOnly: true }
    ],
    traces: [
      [[-5.1, 4.95], [-5.1, 1.0]],
      [[-7.64, 4.95], [-7.64, 3.8], [-5.1, 3.8]],
      [[-2.56, 4.95], [-2.56, 0.6], [0.2, 0.6], [0.2, -3.3]],
      [[13.2, 5.0], [13.2, 0.0], [12.6, -0.4]]
    ],
    art: (c) => {
      const o = ['<!-- ANT solder pad for the 17 cm wire antenna (not a header pin) -->'];
      o.push(c.circ(13.2, 5.0, 0.85 * c.S, 'fill="#94a3b8" stroke="#64748b" stroke-width="0.8"') +
        c.circ(13.2, 5.0, 0.45 * c.S, 'fill="#334155"'));
      o.push('<!-- Adjustable coil + air-core coil (positions match topBodies3d) -->');
      o.push(c.rectC(4.5, -1.5, 5.0, 5.0, 'rx="1.5" fill="#e5e7eb" stroke="#64748b" stroke-width="0.8"') +
        c.circ(4.5, -1.5, 1.5 * c.S, 'fill="#b91c1c" stroke="#7f1d1d" stroke-width="0.8"') +
        c.rectC(4.5, -1.5, 1.8, 0.35, 'fill="#fecaca"'));
      const turns = [];
      for (let i = 0; i < 6; i++) {
        turns.push(`<ellipse cx="${fmt(c.X(8.9 + i * 0.84))}" cy="${fmt(c.Y(-2.0))}" rx="${fmt(0.42 * c.S)}" ry="${fmt(1.5 * c.S)}" fill="none" stroke="#b45309" stroke-width="1.6"/>`);
      }
      o.push(turns.join(''));
      return o;
    },
    texts: (c) => [
      c.text(-6.4, -1.6, 'LM358', { size: 4.2, fill: '#e2e8f0' }),
      c.text(-6.6, -5.6, 'XY-MK-5V', { size: 4.4, fill: '#ffffff' }),
      c.text(11.0, 5.4, 'ANT', { size: 4.4, fill: '#dcfce7', anchor: 'end' }),
      c.text(10.0, 1.9, '433MHz RX', { size: 4.4, fill: '#ffffff' })
    ]
  },
  {
    id: 'rf433-tx',
    vb: [152, 166], S: 7.0, cx: 76, cy: 83, W: 19.0, H: 19.0,
    pcb: '#16a34a', pcbStroke: '#14532d', traceColor: '#15803d',
    mountStyle: 'upright',
    defs: ['metalCan'],
    desc: 'FS1000A / XY-FST 433 MHz ASK transmitter: 3-pin header (DATA, VCC, GND) on a 90 deg bent header, R433A SAW resonator, RF transistor, ANT pad',
    labelSide: 'above', labelSize: 6,
    pins: [
      { id: 'DATA', x: -2.54, y: TX_HDR_Y, role: 'io', pin1: true, elec: true },
      { id: 'VCC', x: 0, y: TX_HDR_Y, role: 'vcc', elec: true },
      { id: 'GND', x: 2.54, y: TX_HDR_Y, role: 'gnd', elec: true }
    ],
    holes: [],
    holeNote: 'No mounting holes (stands on its 90 deg header)',
    main3d: [
      { shape: 'cylinder', cx: 2.5, cy: -3.0, dia: 8.0, h: 3.5, color: '#cbd5e1', label: 'R433A SAW Resonator (Metal Can)' },
      { shape: 'cylinder', axis: 'x', cx: -5.0, cy: -5.0, dia: 2.4, h: 4.0, color: '#b45309', label: 'Air-Core Tank Coil' }
    ],
    parts: [
      { kind: 'sot', cx: -5.0, cy: 2.0, w: 2.9, d: 1.6, h: 1.1, color: '#0f172a', label: 'RF Oscillator Transistor (SOT-23)', top: 1, bottom: 2 },
      { kind: 'res', cx: -5.5, cy: 5.0, w: 1.6, d: 0.8, code: '103', svgOnly: true },
      { kind: 'cap', cx: -2.2, cy: 4.4, w: 1.6, d: 0.8, svgOnly: true },
      { kind: 'res', cx: 5.2, cy: 4.6, w: 1.6, d: 0.8, code: '102', svgOnly: true },
      { kind: 'cap', cx: 7.6, cy: 2.0, w: 0.8, d: 1.6, svgOnly: true }
    ],
    traces: [
      [[-2.54, 7.45], [-2.54, 3.6], [-4.3, 3.6], [-4.3, 2.9]],
      [[0, 7.45], [0, 2.5], [1.0, 1.4]],
      [[2.54, 7.45], [2.54, 6.0], [4.0, 6.0], [4.0, 4.6]],
      [[7.8, -7.8], [6.6, -6.6]]
    ],
    art: (c) => {
      const o = ['<!-- ANT solder pad for the 17 cm wire antenna (not a header pin) -->'];
      o.push(c.circ(7.8, -7.8, 0.85 * c.S, 'fill="#94a3b8" stroke="#64748b" stroke-width="0.8"') +
        c.circ(7.8, -7.8, 0.45 * c.S, 'fill="#334155"'));
      o.push('<!-- R433A SAW resonator can + air-core tank coil (positions match topBodies3d) -->');
      o.push(c.circ(2.5, -3.0, 4.0 * c.S, 'fill="url(#metalCan)" stroke="#475569" stroke-width="1.4"') +
        c.circ(2.5, -3.0, 3.3 * c.S, 'fill="none" stroke="#94a3b8" stroke-width="0.8"'));
      const turns = [];
      for (let i = 0; i < 5; i++) {
        turns.push(`<ellipse cx="${fmt(c.X(-6.6 + i * 0.8))}" cy="${fmt(c.Y(-5.0))}" rx="${fmt(0.4 * c.S)}" ry="${fmt(1.2 * c.S)}" fill="none" stroke="#b45309" stroke-width="1.8"/>`);
      }
      o.push(turns.join(''));
      return o;
    },
    texts: (c) => [
      c.text(2.5, -2.6, 'R433A', { size: 6, fill: '#334155' }),
      c.text(-4.6, -7.6, 'FS1000A', { size: 5.4, fill: '#ffffff' }),
      c.text(-4.6, -0.9, '433MHz', { size: 5, fill: '#dcfce7' }),
      c.text(6.4, -6.0, 'ANT', { size: 4.6, fill: '#dcfce7', anchor: 'end' })
    ]
  },
  {
    id: 'ld2410c',
    vb: [196, 158], S: 8.0, cx: 98, cy: 79, W: 22.0, H: 16.0,
    pcb: '#1e3a8a', pcbStroke: '#172554', traceColor: '#1d4ed8',
    desc: 'HLK-LD2410C 24 GHz presence radar (Hi-Link manual V1.00): antenna side up, 5 pin holes (0.9 mm, 2.54 mm) along the top edge; MCU, LDO and BLE chip sit on the rear side',
    labelSide: 'below', labelSize: 6,
    pins: [
      { id: 'TX', x: -5.08, y: LD10_HDR_Y, role: 'io', pin1: true, elec: true },
      { id: 'RX', x: -2.54, y: LD10_HDR_Y, role: 'io', elec: true },
      { id: 'OUT', x: 0, y: LD10_HDR_Y, role: 'io', elec: true, optional: true, labelColor: '#93c5fd' },
      { id: 'GND', x: 2.54, y: LD10_HDR_Y, role: 'gnd', elec: true },
      { id: 'VCC', x: 5.08, y: LD10_HDR_Y, role: 'vcc', elec: true }
    ],
    holes: [],
    holeNote: 'No mounting holes (held by its header)',
    main3d: [
      { shape: 'box', cx: 0, cy: 2.8, w: 4.0, d: 4.0, h: 0.85, color: '#0f172a', label: '24 GHz Radar SoC (QFN-32)' }
    ],
    parts: [
      { kind: 'lsens', cx: -7.9, cy: 5.55, w: 3.2, d: 1.6, h: 0.9, color: '#f8fafc', label: 'Ambient Light Sensor (1206)' },
      { kind: 'cap', cx: -3.4, cy: 6.95, w: 1.6, d: 0.8, h: 0.8, color: '#b45309', label: 'C (0603)' },
      { kind: 'diode', cx: 7.6, cy: 6.9, w: 2.7, d: 1.6, h: 1.1, color: '#1e293b', label: 'Diode (SOD-123)' },
      { kind: 'res', cx: 1.0, cy: 6.9, w: 0.5, d: 1.0, svgOnly: true },
      { kind: 'res', cx: 2.0, cy: 6.9, w: 0.5, d: 1.0, svgOnly: true },
      { kind: 'res', cx: 3.0, cy: 6.9, w: 0.5, d: 1.0, svgOnly: true },
      { kind: 'res', cx: 4.0, cy: 6.9, w: 0.5, d: 1.0, svgOnly: true },
      { kind: 'cap', cx: 5.2, cy: 6.9, w: 0.5, d: 1.0, svgOnly: true },
      { kind: 'res', cx: 9.7, cy: 2.5, w: 1.0, d: 0.5, svgOnly: true },
      { kind: 'res', cx: 9.7, cy: 3.6, w: 1.0, d: 0.5, svgOnly: true },
      { kind: 'cap', cx: 9.6, cy: 4.8, w: 1.6, d: 0.8, svgOnly: true },
      { kind: 'cap', cx: 4.1, cy: 3.3, w: 1.0, d: 0.5, svgOnly: true },
      { kind: 'cap', cx: 4.1, cy: 4.4, w: 1.0, d: 0.5, svgOnly: true },
      { kind: 'res', cx: -3.4, cy: 5.9, w: 1.0, d: 0.5, svgOnly: true },
      { kind: 'res', cx: -7.0, cy: 7.2, w: 1.0, d: 0.5, svgOnly: true }
    ],
    traces: [],
    art: (c) => {
      const o = ['<!-- Antenna substrate (Rogers-like area) with 1 TX + 1 RX patch and microstrip feeds into the radar SoC -->'];
      o.push(c.poly([[-8.5, -4.08], [8.4, -4.08], [8.4, 3.5], [2.6, 3.5], [2.6, 0.25], [-2.6, 0.25], [-2.6, 3.5], [-8.5, 3.5]], 'fill="#fef3c7" stroke="#f59e0b" stroke-width="0.6"'));
      for (const sx of [-1, 1]) {
        const px = sx * 6.1;
        const fx = px - sx * 0.3;
        o.push(c.poly([[px - 2.3, -3.3], [px + 2.3, -3.3], [px + 2.3, -0.6], [fx + 0.35, -0.6], [fx + 0.35, -1.4], [fx - 0.35, -1.4], [fx - 0.35, -0.6], [px - 2.3, -0.6]], 'fill="#eab308" stroke="#ca8a04" stroke-width="0.5"'));
        o.push(c.path([[px - sx * 0.3, -1.3], [px - sx * 0.3, 2.0], [sx * 2.15, 2.0]], '#eab308', 1.6));
      }
      o.push('<!-- 24 GHz radar SoC QFN-32 (4 x 4 mm), positions match topBodies3d -->');
      const qfn = [c.rectC(0, 2.8, 4.0, 4.0, 'rx="1" fill="url(#icBody)" stroke="#475569" stroke-width="0.8"')];
      for (let i = 0; i < 8; i++) {
        const t = -1.4 + i * 0.4;
        qfn.push(c.rectC(t, 0.72, 0.2, 0.35, 'fill="#cbd5e1"') + c.rectC(t, 4.88, 0.2, 0.35, 'fill="#cbd5e1"'));
        qfn.push(c.rectC(-2.08, 2.8 + t, 0.35, 0.2, 'fill="#cbd5e1"') + c.rectC(2.08, 2.8 + t, 0.35, 0.2, 'fill="#cbd5e1"'));
      }
      qfn.push(c.circ(-1.3, 1.5, 0.2 * c.S, 'fill="#64748b"'));
      o.push(qfn.join(''));
      return o;
    },
    texts: (c) => [
      c.text(0.6, 5.65, 'HLK-LD2410C', { size: 5, fill: '#bfdbfe' }),
      c.text(-6.1, -1.6, 'TX', { size: 4.2, fill: '#92400e', bold: false }),
      c.text(6.1, -1.6, 'RX', { size: 4.2, fill: '#92400e', bold: false })
    ]
  },
  {
    id: 'ld2450',
    vb: [216, 152], S: 4.4, cx: 108, cy: 76, W: 44.0, H: 15.0,
    pcb: '#1e40af', pcbStroke: '#172554', traceColor: '#2563eb',
    minPadPitch: 1.95,
    desc: 'HLK-LD2450 24 GHz multi-target radar (Hi-Link manual): antenna side up; rear 2x4 SMD pin header at 2.0 mm pitch (shown through the PCB at the left end), rear ZH1.5 socket not shown',
    labelSize: 4,
    pins: [
      { id: '5V', x: -16.0, y: LD50_ROWS[0], role: 'vcc', pin1: true, elec: true, labelSide: 'right', labelColor: '#1e3a8a' },
      { id: 'RX', x: -18.0, y: LD50_ROWS[0], role: 'io', elec: true, labelSide: 'left' },
      { id: '3V3', x: -16.0, y: LD50_ROWS[1], role: 'nc', labelSide: 'right', labelColor: '#64748b' },
      { id: 'TX', x: -18.0, y: LD50_ROWS[1], role: 'io', elec: true, labelSide: 'left' },
      { id: 'PA9', x: -16.0, y: LD50_ROWS[2], role: 'nc', labelSide: 'right', labelColor: '#64748b' },
      { id: 'DP', x: -18.0, y: LD50_ROWS[2], role: 'nc', labelSide: 'left', labelColor: '#93c5fd' },
      { id: 'GND', x: -16.0, y: LD50_ROWS[3], role: 'gnd', elec: true, labelSide: 'right' },
      { id: 'DM', x: -18.0, y: LD50_ROWS[3], role: 'nc', labelSide: 'left', labelColor: '#93c5fd' }
    ],
    holes: [],
    holeNote: 'No drilled mounting holes; two open M2 edge notches (top-left, bottom-right) drawn as art only',
    main3d: [
      { shape: 'cylinder', cx: -0.7, cy: 2.85, dia: 6.36, h: 0.85, sides: 4, color: '#0f172a', label: '24 GHz Radar SoC (QFN, 45 deg rotated)' }
    ],
    parts: [
      { kind: 'sotV', cx: 0.75, cy: -3.9, w: 1.6, d: 2.9, h: 1.1, color: '#0f172a', label: 'Regulator (SOT-23)', left: 1, right: 2 },
      { kind: 'res', cx: -2.75, cy: 6.3, w: 1.0, d: 0.5, svgOnly: true }
    ],
    traces: [],
    art: (c) => {
      const o = ['<!-- Open M2 edge notches (top-left, bottom-right) -->'];
      o.push(c.circ(-21.6, -6.4, 1.1 * c.S, 'fill="#0f172a" stroke="#64748b" stroke-width="0.8"'));
      o.push(c.circ(21.6, 6.4, 1.1 * c.S, 'fill="#0f172a" stroke="#64748b" stroke-width="0.8"'));
      o.push('<!-- Antenna substrate: 2 TX patches (left) + 2x2 RX patches (right) with microstrip feeds into the radar SoC -->');
      o.push(c.rect(-16.1, -5.45, 14.1, 7.05, 'fill="#fef3c7" stroke="#f59e0b" stroke-width="0.5"'));
      o.push(c.poly([[5.8, -5.95], [20.1, -5.95], [20.1, 5.6], [14.0, 5.6], [14.0, 4.6], [5.8, 4.6], [5.8, 0.6], [2.3, 0.6], [2.3, -0.4], [5.8, -0.4]], 'fill="#fef3c7" stroke="#f59e0b" stroke-width="0.5"'));
      const patches = [[-13.2, -2.83], [-6.7, -2.83], [8.65, -3.96], [16.8, -3.96], [8.65, 2.35], [16.8, 2.35]];
      for (const [px, py] of patches) o.push(c.rectC(px, py, 3.2, 3.0, 'fill="#eab308" stroke="#ca8a04" stroke-width="0.5"'));
      o.push(c.path([[-13.2, -1.33], [-13.2, -0.3], [-6.7, -0.3]], '#eab308', 1.2));
      o.push(c.path([[-6.7, -1.33], [-6.7, -0.3], [-3.4, -0.3], [-2.6, 0.6]], '#eab308', 1.2));
      o.push(c.path([[8.65, -2.46], [8.65, -1.2], [16.8, -1.2], [16.8, -2.46]], '#eab308', 1.2));
      o.push(c.path([[8.65, 0.85], [8.65, 0.1], [16.8, 0.1], [16.8, 0.85]], '#eab308', 1.2));
      o.push(c.path([[12.7, -1.2], [12.7, 0.1]], '#eab308', 1.2));
      o.push(c.path([[12.7, 0.1], [12.7, -0.0], [3.0, -0.0], [1.4, 1.6]], '#eab308', 1.2));
      o.push('<!-- 24 GHz radar SoC, QFN rotated 45 deg (topBodies3d: 4-sided cylinder) -->');
      o.push(c.poly([[-0.7, -0.33], [2.48, 2.85], [-0.7, 6.03], [-3.88, 2.85]], 'fill="url(#icBody)" stroke="#475569" stroke-width="0.8"') +
        c.circ(-0.7, 0.7, 0.25 * c.S, 'fill="#64748b"'));
      o.push(c.rectC(0.75, -3.9, 4.0, 3.2, 'fill="none" stroke="#f8fafc" stroke-width="0.7"'));
      return o;
    },
    texts: (c) => [
      c.text(-0.5, -6.3, 'HLK-LD2450', { size: 5, fill: '#ffffff' }),
      c.text(-17.0, 5.6, '2x4 2.0mm', { size: 3.6, fill: '#bfdbfe' }),
      c.text(-9.0, 4.6, 'TX', { size: 4.4, fill: '#bfdbfe' }),
      c.text(18.0, 6.9, 'RX', { size: 4.4, fill: '#bfdbfe' })
    ]
  }
];

// ---------------------------------------------------------------------------------------------
function bodiesOf(spec) {
  const list = [...spec.main3d];
  for (const p of spec.parts) {
    if (p.svgOnly) continue;
    list.push({ shape: 'box', cx: p.cx, cy: p.cy, w: p.w, d: p.d, h: p.h, color: p.color, label: p.label });
  }
  return list;
}

function toBody3d(b) {
  if (b.shape === 'cylinder') {
    return {
      shape: 'cylinder', xUm: um(b.cx), yUm: um(b.cy), zUm: um(b.z || 0),
      diameterUm: um(b.dia), heightUm: um(b.h), ...(b.axis ? { axis: b.axis } : {}), ...(b.sides ? { sides: b.sides } : {}),
      colorHex: b.color, label: b.label
    };
  }
  return {
    shape: 'box', xUm: um(b.cx - b.w / 2), yUm: um(b.cy - b.d / 2), zUm: um(b.z || 0),
    widthUm: um(b.w), depthUm: um(b.d), heightUm: um(b.h), colorHex: b.color, label: b.label
  };
}

// Footprint shape: circle for upright cylinders, rect for lying cylinders (axis x/y) and boxes
function shapeOf(b) {
  if (b.shape === 'cylinder' && b.axis === 'x') return { kind: 'rect', x0: b.cx - b.h / 2, x1: b.cx + b.h / 2, y0: b.cy - b.dia / 2, y1: b.cy + b.dia / 2 };
  if (b.shape === 'cylinder' && b.axis === 'y') return { kind: 'rect', x0: b.cx - b.dia / 2, x1: b.cx + b.dia / 2, y0: b.cy - b.h / 2, y1: b.cy + b.h / 2 };
  if (b.shape === 'cylinder') return { kind: 'circle', cx: b.cx, cy: b.cy, r: b.dia / 2 };
  return { kind: 'rect', x0: b.cx - b.w / 2, x1: b.cx + b.w / 2, y0: b.cy - b.d / 2, y1: b.cy + b.d / 2 };
}
function bbox(s) {
  return s.kind === 'circle' ? { x0: s.cx - s.r, x1: s.cx + s.r, y0: s.cy - s.r, y1: s.cy + s.r } : s;
}
function shapeCircleOverlap(s, cx, cy, rad) {
  if (s.kind === 'circle') return Math.hypot(s.cx - cx, s.cy - cy) < s.r + rad;
  const nx = Math.max(s.x0, Math.min(cx, s.x1));
  const ny = Math.max(s.y0, Math.min(cy, s.y1));
  return (nx - cx) ** 2 + (ny - cy) ** 2 < rad * rad;
}
function shapesOverlap(a, b) {
  if (a.kind === 'circle' && b.kind === 'circle') return Math.hypot(a.cx - b.cx, a.cy - b.cy) < a.r + b.r - 0.01;
  if (a.kind === 'circle') return shapeCircleOverlap(b, a.cx, a.cy, a.r - 0.01);
  if (b.kind === 'circle') return shapeCircleOverlap(a, b.cx, b.cy, b.r - 0.01);
  const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return ox > 0.01 && oy > 0.01;
}

function validate(spec) {
  const errs = [];
  const hw = spec.W / 2;
  const hh = spec.H / 2;
  const padR = 0.875;
  const all = [
    ...spec.main3d.filter((b) => !b.z).map((b) => ({ ...b, tag: b.label, svgOnly: false })),
    ...spec.parts.map((p) => ({ shape: 'box', ...p, tag: p.label || `${p.kind}@${p.cx},${p.cy}` }))
  ];
  const shapes = all.map((b) => ({ tag: b.tag, svgOnly: Boolean(b.svgOnly), s: shapeOf(b) }));
  for (const { tag, s } of shapes) {
    const r = bbox(s);
    if (r.x0 < -hw + 0.2 || r.x1 > hw - 0.2 || r.y0 < -hh + 0.2 || r.y1 > hh - 0.2) errs.push(`${tag}: outside board`);
    for (const p of spec.pins) if (shapeCircleOverlap(s, p.x, p.y, padR + 0.15)) errs.push(`${tag}: overlaps pad ${p.id}`);
    for (const h of spec.holes) if (shapeCircleOverlap(s, h.x, h.y, h.d / 2 + 0.3 + 0.1)) errs.push(`${tag}: overlaps hole @${h.x},${h.y}`);
  }
  for (let i = 0; i < shapes.length; i++) {
    for (let j = i + 1; j < shapes.length; j++) {
      if (shapes[i].svgOnly && shapes[j].svgOnly) continue;
      if (shapesOverlap(shapes[i].s, shapes[j].s)) errs.push(`${shapes[i].tag} overlaps ${shapes[j].tag}`);
    }
  }
  const ids = new Set();
  for (const p of spec.pins) {
    if (ids.has(p.id)) errs.push(`duplicate pin id ${p.id}`);
    ids.add(p.id);
    if (Math.abs(p.x) + padR > hw || Math.abs(p.y) + padR > hh) errs.push(`pad ${p.id} outside board`);
    for (const h of spec.holes) if (Math.hypot(p.x - h.x, p.y - h.y) < padR + h.d / 2 + 0.3 + 0.2) errs.push(`pad ${p.id} too close to hole`);
    for (const q of spec.pins) if (q !== p && Math.hypot(p.x - q.x, p.y - q.y) < (spec.minPadPitch ?? 2.5)) errs.push(`pad ${p.id} too close to pad ${q.id}`);
  }
  for (const h of spec.holes) {
    const ring = h.d / 2 + 0.3;
    if (Math.abs(h.x) + ring > hw || Math.abs(h.y) + ring > hh) errs.push(`hole @${h.x},${h.y} outside board`);
  }
  if (spec.pins.filter((p) => p.pin1).length !== 1 || !spec.pins[0].pin1) errs.push('pin1 must be exactly the first physical pin');
  return errs;
}

function buildSvg(spec, spdxLine) {
  const c = mk(spec);
  const { S, W, H } = spec;
  const w = W * S;
  const h = H * S;
  const x0 = spec.cx - w / 2;
  const y0 = spec.cy - h / 2;
  const padR = 0.75 * S;
  const drillR = 0.42 * S;
  const sw = S >= 8 ? 1 : 0.9;
  const L = [];
  L.push('<?xml version="1.0" encoding="UTF-8"?>');
  if (spdxLine) L.push(spdxLine);
  L.push(`<svg xmlns="http://www.w3.org/2000/svg" version="1.1" viewBox="0 0 ${spec.vb[0]} ${spec.vb[1]}" width="${spec.vb[0]}" height="${spec.vb[1]}" id="comp-${spec.id}">`);
  L.push('  <defs>');
  L.push('    <linearGradient id="goldPad" x1="0%" y1="0%" x2="100%" y2="100%">');
  L.push('      <stop offset="0%" stop-color="#fde047"/>');
  L.push('      <stop offset="50%" stop-color="#d97706"/>');
  L.push('      <stop offset="100%" stop-color="#fef08a"/>');
  L.push('    </linearGradient>');
  L.push('    <linearGradient id="icBody" x1="0%" y1="0%" x2="0%" y2="100%">');
  L.push('      <stop offset="0%" stop-color="#334155"/>');
  L.push('      <stop offset="100%" stop-color="#0f172a"/>');
  L.push('    </linearGradient>');
  for (const d of spec.defs || []) L.push(...DEFS[d]);
  L.push('  </defs>');
  L.push(`  <!-- ${spec.desc} -->`);
  L.push(`  <!-- Exact ${S} px = 1.00 mm physical board: ${W} x ${H} mm centered at (${spec.cx}, ${spec.cy}) -->`);
  L.push(`  <rect x="${fmt(x0, 3)}" y="${fmt(y0, 3)}" width="${fmt(w, 3)}" height="${fmt(h, 3)}" rx="${fmt(0.7 * S)}" fill="${spec.pcb}" stroke="${spec.pcbStroke}" stroke-width="2.2"/>`);
  for (const t of spec.traces) L.push('  ' + c.path(t, spec.traceColor, S >= 8 ? 1.6 : 1.4));
  L.push(`  <!-- ${spec.holeNote} -->`);
  for (const ho of spec.holes) {
    L.push('  ' + c.circ(ho.x, ho.y, (ho.d / 2 + 0.3) * S, `fill="url(#goldPad)" stroke="#a16207" stroke-width="${sw}"`) +
      c.circ(ho.x, ho.y, (ho.d / 2) * S, `fill="#0f172a" stroke="#64748b" stroke-width="${sw}"`));
  }
  for (const a of spec.art(c)) L.push('  ' + a);
  if (spec.parts.length) {
    L.push('  <!-- SMD regulators, ICs & passives (non-svg-only positions match shieldBridge.physicalMm.topBodies3d) -->');
    for (const p of spec.parts) {
      const r = c[p.kind](p);
      L.push('  ' + (Array.isArray(r) ? r.join('') : r));
    }
  }
  for (const t of spec.texts(c)) L.push('  ' + t);
  L.push(`  <!-- Header pads at exact 2.54 mm pitch (${fmt(2.54 * S)} px); pad centers = (cx + xMm * ${S}, cy + yMm * ${S}) -->`);
  for (const p of spec.pins) {
    const px = c.X(p.x);
    const py = c.Y(p.y);
    const gold = p.gold ?? (p.elec && !p.optional);
    const fill = gold ? 'url(#goldPad)' : '#94a3b8';
    const stroke = gold ? '#92400e' : '#64748b';
    const shape = p.pin1
      ? `<rect x="${fmt(px - padR)}" y="${fmt(py - padR)}" width="${fmt(2 * padR)}" height="${fmt(2 * padR)}" rx="${fmt(0.16 * S)}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`
      : `<circle cx="${fmt(px)}" cy="${fmt(py)}" r="${fmt(padR)}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
    const drill = `<circle cx="${fmt(px)}" cy="${fmt(py)}" r="${fmt(drillR)}" fill="#1e293b"/>`;
    const open = p.elec ? `<g data-pin="${p.id}" class="comp-pad${p.optional ? ' comp-pad-optional' : ''}">` : '<g>';
    L.push(`  ${open}${shape}${drill}</g>`);
    const side = p.labelSide || spec.labelSide;
    const size = spec.labelSize;
    const color = p.labelColor || '#ffffff';
    const txt = p.label || p.id;
    const off = 1.1 * S;
    let lab;
    if (side === 'right') lab = c.textAt(px + off, py + 0.38 * size, txt, { size, fill: color, anchor: 'start' });
    else if (side === 'left') lab = c.textAt(px - off, py + 0.38 * size, txt, { size, fill: color, anchor: 'end' });
    else if (side === 'below') lab = c.textAt(px, py + off + 0.75 * size, txt, { size, fill: color, anchor: 'middle' });
    else lab = c.textAt(px, py - 1.2 * S, txt, { size, fill: color, anchor: 'middle' });
    L.push('  ' + lab);
  }
  L.push('</svg>');
  return L.join('\n') + '\n';
}

function buildBridge(spec, extras) {
  const { S, W, H } = spec;
  const inline = (o) => '{ ' + Object.entries(o).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(', ') + ' }';
  const arr = (items, ind) =>
    items.length ? '[\n' + items.map((o) => ' '.repeat(ind + 2) + inline(o)).join(',\n') + '\n' + ' '.repeat(ind) + ']' : '[]';
  const crop = {
    x: Number(fmt(spec.cx - (W * S) / 2, 3)),
    y: Number(fmt(spec.cy - (H * S) / 2, 3)),
    w: Number(fmt(W * S, 3)),
    h: Number(fmt(H * S, 3))
  };
  const pins = spec.pins.map((p) => ({ id: p.id, xMm: p.x, yMm: p.y, ...(p.pin1 ? { pin1: true } : {}), role: p.role }));
  const holes = spec.holes.map((h) => ({ xMm: h.x, yMm: h.y, drillMm: h.d }));
  const bodies = bodiesOf(spec).map(toBody3d);
  const tallest = Math.max(...bodiesOf(spec).map((b) => (b.z || 0) + (b.shape === "cylinder" && b.axis ? b.dia : b.h)));
  const maxH = Number(fmt(spec.mountStyle === 'upright' ? STANDOFF + H : STANDOFF + THICK + tallest, 2));
  const extraLines = Object.entries(extras).map(([k, v]) => {
    const body = JSON.stringify(v, null, 2).split('\n').map((l, i) => (i ? '    ' + l : l)).join('\n');
    return `    ${JSON.stringify(k)}: ${body}`;
  });
  return {
    crop,
    maxH,
    text: [
      '  "shieldBridge": {',
      '    "defaultMode": "socket-on-shield",',
      '    "physicalMm": {',
      `      "widthMm": ${W},`,
      `      "heightMm": ${H},`,
      `      "thicknessMm": ${THICK},`,
      `      "maxHeightMm": ${maxH},`,
      `      "standoffHeightMm": ${STANDOFF},`,
      `      "pcbColorHex": "${spec.pcb}",`,
      ...(spec.mountStyle ? [`      "mountStyle": "${spec.mountStyle}",`] : []),
      `      "svgCropRect": ${inline(crop)},`,
      `      "pins": ${arr(pins, 6)},`,
      `      "mountingHoles": ${arr(holes, 6)},`,
      `      "topBodies3d": ${arr(bodies, 6)}`,
      '    }' + (extraLines.length ? ',' : ''),
      ...extraLines.map((l, i) => l + (i < extraLines.length - 1 ? ',' : '')),
      '  }'
    ].join('\n')
  };
}

let failed = false;
for (const spec of SPECS) {
  const modDir = path.join(ROOT, 'catalog', 'modules', spec.id);
  const jsonPath = path.join(modDir, 'module.json');
  const svgPath = path.join(modDir, 'module.svg');
  const mod = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  const oldSvg = fs.readFileSync(svgPath, 'utf8');
  const spdxLine = oldSvg.split('\n').find((l) => l.startsWith('<!-- SPDX-FileCopyrightText')) || null;
  const errs = validate(spec);
  if (mod.viewBox[0] !== spec.vb[0] || mod.viewBox[1] !== spec.vb[1]) errs.push(`viewBox mismatch ${mod.viewBox} vs ${spec.vb}`);
  const elecIds = mod.pins.map((p) => p.id);
  const specElec = spec.pins.filter((p) => p.elec).map((p) => p.id);
  for (const id of elecIds) if (!specElec.includes(id)) errs.push(`electrical pin ${id} has no physical elec pad`);
  for (const id of specElec) if (!elecIds.includes(id)) errs.push(`physical elec pad ${id} not an electrical pin`);
  for (const p of mod.pins) {
    const sp = spec.pins.find((q) => q.id === p.id);
    const opt = p.tier === 'optional' || p.tier === 'config';
    if (sp && Boolean(sp.optional) !== opt) errs.push(`${p.id}: optional flag mismatch vs tier ${p.tier}`);
  }
  const pinAnchors = {};
  for (const id of elecIds) {
    const p = spec.pins.find((q) => q.id === id);
    pinAnchors[id] = [Number(fmt(spec.cx + p.x * spec.S, 2)), Number(fmt(spec.cy + p.y * spec.S, 2))];
  }
  const dropped = Object.keys(mod.pinAnchors).filter((k) => !elecIds.includes(k));
  const extras = {};
  for (const [k, v] of Object.entries(mod.shieldBridge || {})) {
    if (k !== 'defaultMode' && k !== 'physicalMm') extras[k] = v;
  }
  const bridge = buildBridge(spec, extras);
  const ratioErr = Math.abs(bridge.crop.w / bridge.crop.h - spec.W / spec.H);
  if (ratioErr >= 0.01) errs.push(`crop ratio drift ${ratioErr}`);
  if (bridge.crop.x < 0 || bridge.crop.y < 0 || bridge.crop.x + bridge.crop.w > spec.vb[0] || bridge.crop.y + bridge.crop.h > spec.vb[1]) errs.push('crop outside viewBox');
  mod.pinAnchors = pinAnchors;
  delete mod.shieldBridge;
  const base = JSON.stringify(mod, null, 2);
  const jsonOut = base.slice(0, base.lastIndexOf('\n}')) + ',\n' + bridge.text + '\n}\n';
  JSON.parse(jsonOut);
  const svgOut = buildSvg(spec, spdxLine);
  if (/<\s*filter\b/i.test(svgOut) || /\b(?:Arduino|SPI)\b/i.test(svgOut) || /<script|\son\w+=|javascript:/i.test(svgOut)) errs.push('svg hygiene violation');
  if (/\b(?:Arduino|SPI)\b/i.test(jsonOut)) errs.push('json forbidden term');
  const nBodies = bodiesOf(spec).length;
  console.log(
    `${spec.id.padEnd(15)} S=${spec.S} crop=${JSON.stringify(bridge.crop)} pins=${spec.pins.length} holes=${spec.holes.length} bodies=${nBodies} maxH=${bridge.maxH}` +
      (dropped.length ? ` dropped-anchors=${dropped.join(',')}` : '') + (Object.keys(extras).length ? ` kept=${Object.keys(extras).join(',')}` : '')
  );
  console.log('                anchors', JSON.stringify(pinAnchors));
  if (errs.length) {
    failed = true;
    for (const e of errs) console.log('   !! ' + e);
  }
  if (WRITE && !errs.length) {
    fs.writeFileSync(jsonPath, jsonOut);
    fs.writeFileSync(svgPath, svgOut);
  }
}
if (failed) process.exit(1);
console.log(WRITE ? 'written.' : 'dry-run ok (pass --write to write files).');
