// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Independent cross-check: parses module.svg + module.json and verifies SVG pads <-> pinAnchors <-> physicalMm.
// usage: node verify-shield-batch5.mjs <repoRoot> id1 id2 ...
import fs from 'node:fs';
import path from 'node:path';

const [ROOT, ...ids] = process.argv.slice(2);
let bad = 0;
const fail = (m) => { bad++; console.log('  FAIL ' + m); };

for (const id of ids) {
  const dir = path.join(ROOT, 'catalog', 'modules', id);
  const mod = JSON.parse(fs.readFileSync(path.join(dir, 'module.json'), 'utf8'));
  const svg = fs.readFileSync(path.join(dir, 'module.svg'), 'utf8');
  const pm = mod.shieldBridge.physicalMm;
  const crop = pm.svgCropRect;
  const S = crop.w / pm.widthMm;
  const Sy = crop.h / pm.heightMm;
  const cx = crop.x + crop.w / 2;
  const cy = crop.y + crop.h / 2;
  console.log(`${id}: S=${S.toFixed(4)}/${Sy.toFixed(4)} ratio drift=${Math.abs(crop.w / crop.h - pm.widthMm / pm.heightMm).toExponential(2)} mode=${mod.shieldBridge.defaultMode}`);
  if (Math.abs(S - Sy) >= 0.02) fail('non-uniform scale');
  if (mod.shieldBridge.defaultMode !== 'socket-on-shield') fail('defaultMode must be socket-on-shield');

  const vb = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  if (!vb || Number(vb[1]) !== mod.viewBox[0] || Number(vb[2]) !== mod.viewBox[1]) fail('viewBox mismatch');
  if (crop.x < 0 || crop.y < 0 || crop.x + crop.w > mod.viewBox[0] || crop.y + crop.h > mod.viewBox[1]) fail('crop outside viewBox');

  const pcb = svg.match(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" rx="[\d.]+" fill="#[0-9a-f]{6}" stroke="#[0-9a-f]{6}" stroke-width="2.2"\/>/);
  if (!pcb) fail('PCB rect not found');
  else if ([crop.x, crop.y, crop.w, crop.h].some((v, i) => Math.abs(v - Number(pcb[i + 1])) > 0.01)) fail(`PCB rect ${pcb.slice(1)} != crop`);

  const groups = [...svg.matchAll(/<g( data-pin="([^"]+)" class="([^"]+)")?>(.*?)<\/g>/g)];
  const drills = groups.map((g) => {
    const m = g[4].match(/<circle cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)" fill="#1e293b"\/>/);
    return { pin: g[2] || null, cls: g[3] || '', x: Number(m[1]), y: Number(m[2]) };
  });
  if (drills.length !== pm.pins.length) fail(`svg pads ${drills.length} != physical pins ${pm.pins.length}`);
  for (const d of drills) if (d.pin && !mod.pins.some((q) => q.id === d.pin)) fail(`data-pin ${d.pin} is not an electrical pin`);
  for (const p of pm.pins) {
    const ex = cx + p.xMm * S;
    const ey = cy + p.yMm * S;
    const d = drills.find((q) => Math.hypot(q.x - ex, q.y - ey) < 0.15);
    if (!d) { fail(`${p.id}: no svg pad within 0.15 px of (${ex.toFixed(2)}, ${ey.toFixed(2)})`); continue; }
    const isElec = mod.pins.some((q) => q.id === p.id);
    if (isElec && d.pin !== p.id) fail(`${p.id}: svg pad has data-pin=${d.pin}`);
    if (!isElec && d.pin) fail(`${p.id}: unwired pad must not carry data-pin (${d.pin})`);
    if (!isElec && p.role !== 'nc') fail(`${p.id}: unwired pad should have role nc (${p.role})`);
    const tier = mod.pins.find((q) => q.id === p.id)?.tier;
    const optional = tier === 'optional' || tier === 'config';
    if (isElec && optional !== d.cls.includes('comp-pad-optional')) fail(`${p.id}: optional class mismatch`);
    if (isElec) {
      const a = mod.pinAnchors[p.id];
      if (!a || Math.abs(a[0] - ex) > 0.15 || Math.abs(a[1] - ey) > 0.15) fail(`${p.id}: pinAnchor ${a} drifts from (${ex}, ${ey})`);
    }
  }
  for (const p of mod.pins) if (!pm.pins.some((q) => q.id === p.id)) fail(`electrical ${p.id} missing in physicalMm.pins`);
  if (Object.keys(mod.pinAnchors).length !== mod.pins.length) fail('pinAnchors count != electrical pins');
  if (new Set(pm.pins.map((p) => p.id)).size !== pm.pins.length) fail('duplicate physical pin ids');
  const p1 = pm.pins.filter((p) => p.pin1);
  if (p1.length !== 1 || !pm.pins[0].pin1) fail('pin1 must be exactly the first physical pin');
  for (const h of pm.mountingHoles) {
    const ex = cx + h.xMm * S, ey = cy + h.yMm * S, er = (h.drillMm / 2) * S;
    const ok = [...svg.matchAll(/<circle cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)" fill="#0f172a"/g)].some(
      (m) => Math.hypot(Number(m[1]) - ex, Number(m[2]) - ey) < 0.15 && Math.abs(Number(m[3]) - er) < 0.15
    );
    if (!ok) fail(`hole @${h.xMm},${h.yMm} not drawn at (${ex}, ${ey}) r=${er}`);
  }
  const tallest = Math.max(...pm.topBodies3d.map((b) => (b.zUm + (b.shape === 'cylinder' && b.axis ? b.diameterUm : b.heightUm)) / 1000));
  // Upright (90° header) modules: PCB stands on its bottom edge, so maxHeight = standoff + PCB height
  const expMax = pm.mountStyle === 'upright' ? pm.standoffHeightMm + pm.heightMm : pm.standoffHeightMm + pm.thicknessMm + tallest;
  if (pm.mountStyle === 'upright' && new Set(pm.pins.map((p) => p.yMm)).size !== 1) fail('upright: pins must share one yMm row');
  if (Math.abs(expMax - pm.maxHeightMm) > 0.011) fail(`maxHeightMm ${pm.maxHeightMm} != ${expMax}`);
  for (const b of pm.topBodies3d) {
    const [x0, y0, x1, y1] = b.shape === 'box'
      ? [b.xUm, b.yUm, b.xUm + b.widthUm, b.yUm + b.depthUm]
      : b.axis === 'x'
        ? [b.xUm - b.heightUm / 2, b.yUm - b.diameterUm / 2, b.xUm + b.heightUm / 2, b.yUm + b.diameterUm / 2]
        : b.axis === 'y'
          ? [b.xUm - b.diameterUm / 2, b.yUm - b.heightUm / 2, b.xUm + b.diameterUm / 2, b.yUm + b.heightUm / 2]
          : [b.xUm - b.diameterUm / 2, b.yUm - b.diameterUm / 2, b.xUm + b.diameterUm / 2, b.yUm + b.diameterUm / 2];
    if (x0 < -pm.widthMm * 500 || x1 > pm.widthMm * 500 || y0 < -pm.heightMm * 500 || y1 > pm.heightMm * 500) fail(`body ${b.label} outside PCB`);
  }
  if (/<\s*filter\b/i.test(svg)) fail('<filter> present');
  if (/\b(?:Arduino|SPI)\b/i.test(svg)) fail('forbidden term');
  if (/<script|\son[a-z]+\s*=|javascript:/i.test(svg)) fail('XSS vector');
  if (/\r/.test(svg)) fail('CRLF in svg');
}
console.log(bad ? `${bad} failure(s)` : 'all checks passed');
process.exit(bad ? 1 : 0);
