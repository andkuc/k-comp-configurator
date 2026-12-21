// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Bounding boxes of STEP geometry grouped by STYLED_ITEM colour and by solid (MANIFOLD_SOLID_BREP).
// usage: node stepcolors.mjs file.step
import fs from 'node:fs';

const src = fs.readFileSync(process.argv[2], 'utf8');
const ents = new Map();
for (const m of src.matchAll(/#(\d+)\s*=\s*([\s\S]*?);\s*(?=#\d+\s*=|ENDSEC)/g)) ents.set(Number(m[1]), m[2]);
const refs = (body) => [...body.matchAll(/#(\d+)/g)].map((m) => Number(m[1]));
const typeOf = (body) => (body.match(/^\s*\(?\s*([A-Z_0-9]+)/) || [])[1] || '';

function colourOf(id, seen = new Set()) {
  if (seen.has(id)) return null;
  seen.add(id);
  const b = ents.get(id);
  if (!b) return null;
  if (typeOf(b) === 'COLOUR_RGB') {
    const v = b.match(/COLOUR_RGB\s*\(\s*'[^']*'\s*,\s*([-\d.E+]+)\s*,\s*([-\d.E+]+)\s*,\s*([-\d.E+]+)/);
    return '#' + [v[1], v[2], v[3]].map((x) => Math.round(Number(x) * 255).toString(16).padStart(2, '0')).join('');
  }
  if (typeOf(b) === 'DRAUGHTING_PRE_DEFINED_COLOUR') return b.match(/'([^']*)'/)?.[1] || 'predef';
  for (const r of refs(b)) {
    const c = colourOf(r, seen);
    if (c) return c;
  }
  return null;
}

function bboxOf(id) {
  const box = { x0: Infinity, y0: Infinity, z0: Infinity, x1: -Infinity, y1: -Infinity, z1: -Infinity };
  const stack = [id];
  const seen = new Set();
  while (stack.length) {
    const cur = stack.pop();
    if (seen.has(cur)) continue;
    seen.add(cur);
    const b = ents.get(cur);
    if (!b) continue;
    const t = typeOf(b);
    if (t === 'CARTESIAN_POINT') {
      const v = b.match(/\(\s*([-\d.E+]+)\s*,\s*([-\d.E+]+)\s*,\s*([-\d.E+]+)\s*\)/);
      if (v) {
        const [x, y, z] = [Number(v[1]), Number(v[2]), Number(v[3])];
        box.x0 = Math.min(box.x0, x); box.x1 = Math.max(box.x1, x);
        box.y0 = Math.min(box.y0, y); box.y1 = Math.max(box.y1, y);
        box.z0 = Math.min(box.z0, z); box.z1 = Math.max(box.z1, z);
      }
      continue;
    }
    // Skip placement/axis entities of surfaces (they can lie outside the solid); keep vertices via edges
    if (t === 'AXIS2_PLACEMENT_3D' || t === 'DIRECTION') continue;
    if (/^(PLANE|CYLINDRICAL_SURFACE|CONICAL_SURFACE|TOROIDAL_SURFACE|SPHERICAL_SURFACE|CIRCLE|LINE|VECTOR)$/.test(t)) continue;
    for (const r of refs(b)) stack.push(r);
  }
  return box;
}

const f = (v) => v.toFixed(2).padStart(7);
const groups = new Map();
for (const [id, b] of ents) {
  if (typeOf(b) !== 'STYLED_ITEM' && typeOf(b) !== 'OVER_RIDING_STYLED_ITEM') continue;
  const rs = refs(b);
  const item = rs[rs.length - 1];
  const col = colourOf(rs[0]) || '?';
  const it = ents.get(item);
  const box = bboxOf(item);
  const key = `${col} ${typeOf(it || '')}`;
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(box);
}
for (const [key, boxes] of groups) {
  console.log(`== ${key} (${boxes.length})`);
  const sorted = boxes.filter((b) => Number.isFinite(b.x0)).sort((a, b) => a.x0 - b.x0 || a.z0 - b.z0);
  for (const b of sorted.slice(0, 40)) {
    console.log(`  x ${f(b.x0)}..${f(b.x1)}  y ${f(b.y0)}..${f(b.y1)}  z ${f(b.z0)}..${f(b.z1)}   size ${f(b.x1 - b.x0)} ${f(b.y1 - b.y0)} ${f(b.z1 - b.z0)}`);
  }
}
