// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Scratch generator for Ticket #50 batch 6 / Wave C (mq2, mq3, mq7, mq135, ky039).
// Derives module.svg pads/holes/parts + module.json pinAnchors/shieldBridge from ONE uniform scale S.
// Based on gen-shield-batch5.mjs; adds a shared MQ carrier spec factory (mqSpec) and top-view sensor art.
// (helpers unchanged)
// usage: node gen-shield-batch6.mjs <repoRoot> [--write]
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.argv[2];
const WRITE = process.argv.includes('--write');
if (!ROOT) {
  console.error('usage: node gen-shield-batch6.mjs <repoRoot> [--write]');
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

// MQ gas sensor carrier (Flying-Fish / FC-22 style), shared by mq2 / mq3 / mq7 / mq135.
// Outline 20 x 32 mm (two open STEP models), holes + header offsets per the open Flying-Fish KiCad footprint
// (holes 2.5 mm, header 2.2 mm from the edges), sensor offset 4 mm away from the header (footprints: 3.95 / 5.08).
// Sensor top view: bakelite base ~19.5 mm, crimped shoulder, stainless double-mesh cap 16.8 mm, dome top (STEP radii).
// The 6 sensor legs (A/A/B/B/H/H on a 9.5 mm circle) sit under the base: they are NOT header pins.
const MQ_HDR_Y = 13.8;
const MQ_SY = -4.0;

function mqSpec({ id, model, gas, gasColor }) {
  return {
    id,
    vb: [160, 196], S: 5.4, cx: 80, cy: 98, W: 20.0, H: 32.0,
    pcb: '#1d4ed8', pcbStroke: '#1e3a8a', traceColor: '#2563eb',
    defs: ['metalCan'],
    desc: `${model} gas sensor carrier (Flying-Fish / FC-22 style, per open KiCad footprints + STEP models): sensor side up, 4-pin header on the bottom short edge, 4 corner holes; LM393 comparator, DO threshold trimpot and LEDs sit on the rear side`,
    labelSide: 'above', labelSize: 5.5,
    pins: [
      { id: 'VCC', x: -3.81, y: MQ_HDR_Y, role: 'vcc', pin1: true, elec: true },
      { id: 'GND', x: -1.27, y: MQ_HDR_Y, role: 'gnd', elec: true },
      { id: 'DO', x: 1.27, y: MQ_HDR_Y, role: 'io', elec: true, optional: true, labelColor: '#c4b5fd' },
      { id: 'AO', x: 3.81, y: MQ_HDR_Y, role: 'io', elec: true }
    ],
    holes: [
      { x: -7.5, y: -13.5, d: 3.0 },
      { x: 7.5, y: -13.5, d: 3.0 },
      { x: -7.5, y: 13.5, d: 3.0 },
      { x: 7.5, y: 13.5, d: 3.0 }
    ],
    holeNote: '4 corner mounting holes (3.0 mm, 2.5 mm from each edge; the bottom pair flanks the header)',
    main3d: [
      { shape: 'cylinder', cx: 0, cy: MQ_SY, dia: 19.5, h: 5.0, color: '#27272a', label: `${model} Bakelite Base` },
      { shape: 'cylinder', cx: 0, cy: MQ_SY, z: 5.0, dia: 18.3, h: 0.9, color: '#cbd5e1', label: `${model} Crimped Cap Shoulder` },
      { shape: 'cylinder', cx: 0, cy: MQ_SY, z: 5.9, dia: 16.8, h: 6.3, color: '#94a3b8', label: `${model} Stainless Double-Mesh Cap` },
      { shape: 'cylinder', cx: 0, cy: MQ_SY, z: 12.2, dia: 12.0, h: 1.8, color: '#cbd5e1', label: `${model} Mesh Cap Dome` }
    ],
    parts: [],
    traces: [
      [[-3.81, 12.95], [-3.81, 9.6], [-4.8, 8.6], [-4.8, 5.4]],
      [[-1.27, 12.95], [-1.27, 9.6], [-0.6, 8.9], [-0.6, 5.9]],
      [[3.81, 12.95], [3.81, 9.6], [4.8, 8.6], [4.8, 5.4]]
    ],
    art: (c) => {
      const S = c.S;
      const o = ['<!-- MQ sensor (top view): bakelite base, crimped shoulder, stainless double-mesh cap and dome; positions match topBodies3d -->'];
      o.push(c.circ(0, MQ_SY, 9.75 * S, 'fill="#27272a" stroke="#0f172a" stroke-width="1.2"'));
      o.push(c.circ(0, MQ_SY, 9.15 * S, 'fill="#cbd5e1" stroke="#64748b" stroke-width="1"'));
      o.push(c.circ(0, MQ_SY, 8.4 * S, 'fill="url(#metalCan)" stroke="#475569" stroke-width="1.2"'));
      for (const r of [7.3, 6.2]) o.push(c.circ(0, MQ_SY, r * S, 'fill="none" stroke="#64748b" stroke-width="0.8" stroke-dasharray="2.2,1.6"'));
      o.push(c.circ(0, MQ_SY, 6.0 * S, 'fill="#e2e8f0" stroke="#64748b" stroke-width="0.9"'));
      for (const r of [4.6, 3.2]) o.push(c.circ(0, MQ_SY, r * S, 'fill="none" stroke="#94a3b8" stroke-width="0.7" stroke-dasharray="1.8,1.4"'));
      o.push(c.path([[-6.0, MQ_SY], [6.0, MQ_SY]], '#94a3b8', 0.7));
      o.push(c.path([[0, MQ_SY - 6.0], [0, MQ_SY + 6.0]], '#94a3b8', 0.7));
      return o;
    },
    texts: (c) => [
      c.text(0, MQ_SY + 0.62, model, { size: 9, fill: '#0f172a' }),
      c.text(0, 8.6, gas, { size: 7.2, fill: gasColor }),
      c.text(0, 10.9, 'LM393 + POT: REAR SIDE', { size: 4.4, fill: '#bfdbfe', bold: false })
    ]
  };
}

const KY_HDR_X = -8.0;

const SPECS = [
  mqSpec({ id: 'mq2', model: 'MQ-2', gas: 'SMOKE / LPG', gasColor: '#fb923c' }),
  mqSpec({ id: 'mq3', model: 'MQ-3', gas: 'ETHANOL / ALCOHOL', gasColor: '#7dd3fc' }),
  mqSpec({ id: 'mq7', model: 'MQ-7', gas: 'CARBON MONOXIDE', gasColor: '#fca5a5' }),
  mqSpec({ id: 'mq135', model: 'MQ-135', gas: 'AIR QUALITY / CO2', gasColor: '#fde047' }),
  {
    id: 'ky039',
    vb: [166, 152], S: 7.5, cx: 83, cy: 76, W: 20.0, H: 15.0,
    pcb: '#18181b', pcbStroke: '#3f3f46', traceColor: '#3f3f46',
    desc: 'KY-039 finger heartbeat sensor (classic 37-in-1 kit board, 20 x 15 mm per vendor listing): 5 mm IR LED + 5 mm phototransistor, 330R / 10k SMD resistors; 3-pin header S / + / - on the left short edge (usually a 90 deg header), 2 M2 holes at the right end',
    labelSide: 'right', labelSize: 6,
    pins: [
      { id: 'SIG', x: KY_HDR_X, y: -2.54, role: 'io', pin1: true, elec: true },
      { id: '5V', x: KY_HDR_X, y: 0, role: 'vcc', elec: true },
      { id: 'GND', x: KY_HDR_X, y: 2.54, role: 'gnd', elec: true }
    ],
    holes: [
      { x: 7.5, y: -5.0, d: 2.0 },
      { x: 7.5, y: 5.0, d: 2.0 }
    ],
    holeNote: '2 M2 mounting holes at the right end (centers 10 mm apart)',
    main3d: [
      { shape: 'cylinder', cx: -0.6, cy: -3.6, dia: 5.8, h: 1.0, color: '#e0f2fe', label: 'IR LED 5 mm (Flange)' },
      { shape: 'cylinder', cx: -0.6, cy: -3.6, z: 1.0, dia: 5.0, h: 7.6, color: '#bae6fd', label: 'IR LED 5 mm (940 nm)' },
      { shape: 'cylinder', cx: -0.6, cy: 3.6, dia: 5.8, h: 1.0, color: '#1e293b', label: 'Phototransistor 5 mm (Flange)' },
      { shape: 'cylinder', cx: -0.6, cy: 3.6, z: 1.0, dia: 5.0, h: 7.6, color: '#334155', label: 'Phototransistor 5 mm' }
    ],
    parts: [
      { kind: 'res', cx: 4.4, cy: -2.0, w: 2.0, d: 1.25, h: 0.5, color: '#0f172a', label: 'LED Resistor 330R (0805)', code: '331' },
      { kind: 'res', cx: 4.4, cy: 2.0, w: 2.0, d: 1.25, h: 0.5, color: '#0f172a', label: 'Collector Resistor 10k (0805)', code: '103' }
    ],
    traces: [
      [[3.4, -2.0], [2.0, -2.0], [1.6, -2.4]],
      [[3.4, 2.0], [2.0, 2.0], [1.6, 2.4]],
      [[5.4, -2.0], [6.0, -1.4], [6.0, 1.4], [5.4, 2.0]]
    ],
    art: (c) => {
      const S = c.S;
      const o = ['<!-- 5 mm IR LED (top) + 5 mm phototransistor (bottom), modeled upright; positions match topBodies3d -->'];
      o.push(c.circ(-0.6, -3.6, 2.9 * S, 'fill="#e0f2fe" stroke="#94a3b8" stroke-width="1"'));
      o.push(c.circ(-0.6, -3.6, 2.5 * S, 'fill="#bae6fd" stroke="#38bdf8" stroke-width="0.9"'));
      o.push(c.circ(-0.6, -3.6, 1.1 * S, 'fill="#e0f2fe" stroke="#7dd3fc" stroke-width="0.7"'));
      o.push(c.circ(-0.6, 3.6, 2.9 * S, 'fill="#1e293b" stroke="#94a3b8" stroke-width="1"'));
      o.push(c.circ(-0.6, 3.6, 2.5 * S, 'fill="#334155" stroke="#64748b" stroke-width="0.9"'));
      o.push(c.circ(-0.6, 3.6, 1.1 * S, 'fill="#475569"'));
      return o;
    },
    texts: (c) => [
      c.text(2.6, -5.9, 'IR', { size: 5, fill: '#a1a1aa', bold: false }),
      c.text(2.6, 6.5, 'PT', { size: 5, fill: '#a1a1aa', bold: false }),
      c.text(7.75, 0, 'KY-039 PULSE', { size: 5, fill: '#f8fafc', rotate: -90 })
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
