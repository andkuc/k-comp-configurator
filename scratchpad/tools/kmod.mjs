// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Summarize a KiCad .kicad_mod: pads (name, type, at, size, drill), per-layer bbox of lines/rects/circles/polys, texts.
// usage: node kmod.mjs file.kicad_mod [...]
import fs from 'node:fs';

for (const file of process.argv.slice(2)) {
  const s = fs.readFileSync(file, 'utf8');
  console.log(`===== ${file}`);
  const descr = s.match(/\(descr\s+"([^"]*)"/);
  if (descr) console.log('descr:', descr[1]);
  for (const m of s.matchAll(/\(pad\s+"?([^"\s]*)"?\s+(\w+)\s+(\w+)\s+\(at\s+([-\d.]+)\s+([-\d.]+)(?:\s+([-\d.]+))?\)\s*\(size\s+([-\d.]+)\s+([-\d.]+)\)(?:\s*\(drill\s+(?:oval\s+)?([-\d.]+)(?:\s+([-\d.]+))?)?/g)) {
    console.log(`pad ${m[1] || '""'} ${m[2]} ${m[3]} at(${m[4]}, ${m[5]}${m[6] ? ' r' + m[6] : ''}) size ${m[7]}x${m[8]}${m[9] ? ' drill ' + m[9] + (m[10] ? 'x' + m[10] : '') : ''}`);
  }
  const boxes = {};
  const add = (layer, x, y) => {
    const b = (boxes[layer] ||= { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
    b.x0 = Math.min(b.x0, x); b.y0 = Math.min(b.y0, y); b.x1 = Math.max(b.x1, x); b.y1 = Math.max(b.y1, y);
  };
  for (const m of s.matchAll(/\((fp_line|fp_rect)\s+\(start\s+([-\d.]+)\s+([-\d.]+)\)\s*\(end\s+([-\d.]+)\s+([-\d.]+)\)[\s\S]*?\(layer\s+"?([\w.]+)"?\)/g)) {
    add(m[6], +m[2], +m[3]); add(m[6], +m[4], +m[5]);
  }
  for (const m of s.matchAll(/\(fp_circle\s+\(center\s+([-\d.]+)\s+([-\d.]+)\)\s*\(end\s+([-\d.]+)\s+([-\d.]+)\)[\s\S]*?\(layer\s+"?([\w.]+)"?\)/g)) {
    const r = Math.hypot(+m[3] - +m[1], +m[4] - +m[2]);
    console.log(`circle ${m[5]} c(${m[1]}, ${m[2]}) r=${r.toFixed(3)}`);
    add(m[5], +m[1] - r, +m[2] - r); add(m[5], +m[1] + r, +m[2] + r);
  }
  for (const [k, b] of Object.entries(boxes)) {
    console.log(`bbox ${k.padEnd(8)} x ${b.x0}..${b.x1} y ${b.y0}..${b.y1}  (w ${(b.x1 - b.x0).toFixed(3)} h ${(b.y1 - b.y0).toFixed(3)}  c ${((b.x0 + b.x1) / 2).toFixed(3)}, ${((b.y0 + b.y1) / 2).toFixed(3)})`);
  }
  for (const m of s.matchAll(/\((?:fp_text\s+(?:user|reference|value)|property\s+"[^"]+")\s+"?([^"\n)]*)"?\s+\(at\s+([-\d.]+)\s+([-\d.]+)/g)) console.log(`text "${m[1]}" at(${m[2]}, ${m[3]})`);
  const model = s.match(/\(model\s+"?([^"\s)]+)/);
  if (model) console.log('model:', model[1]);
}
