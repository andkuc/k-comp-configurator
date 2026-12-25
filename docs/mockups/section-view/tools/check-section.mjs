// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Offline check of the section prototype (Node built-ins only): the cut against independent point sampling, the grey
// side view against lines of sight, the exact air gap against the grid, and the numbers quoted in the concept.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const data = JSON.parse(/<script type="application\/json" id="data">([\s\S]*?)<\/script>/.exec(html)[1]);
const code = /<script>\n\{\n([\s\S]*?)\/\/ ── View ──/.exec(html)[1];
const E = vm.runInThisContext(`(() => { ${code}
return { makeScene, makeCut, cutPoint, section, elevation, gapAlong, gapMap, tightSpots, GRID }; })()`);
const S = E.makeScene(data);
const problems = [];
const expect = (ok, text) => { if (!ok) problems.push(text); };

// 1. Faces: "is this point inside the solid?" is answered by distance formulas, never by the interval code.
let seed = 7;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const distSeg = (x, y, a, b, c, d) => {
  const l2 = (c - a) ** 2 + (d - b) ** 2;
  const t = l2 ? Math.max(0, Math.min(1, ((x - a) * (c - a) + (y - b) * (d - b)) / l2)) : 0;
  return Math.hypot(x - a - t * (c - a), y - b - t * (d - b));
};
const edges = (rings) => rings.flatMap((r) => r.map((p, i) => [r[(i || r.length) - 1], p]));
const inRings = (x, y, rings) => {
  let n = 0;
  for (const [p, q] of edges(rings)) if (q[1] > y !== p[1] > y && x < ((p[0] - q[0]) * (y - q[1])) / (p[1] - q[1]) + q[0]) n++;
  return n % 2 === 1;
};
const coneR = (o, z) => o.r0 * (1 - (o.up ? z - o.z0 : o.z1 - z) / (o.z1 - o.z0));
/** > 0 inside, < 0 outside, small near the surface. */
function depth(o, x, y, z) {
  const height = Math.min(z - o.z0, o.z1 - z);
  let v;
  if (o.t === 'box') v = Math.min(x - o.x0, o.x1 - x, y - o.y0, o.y1 - y, height);
  else if (o.t === 'cyl') v = Math.min(o.r - Math.hypot(x - o.x, y - o.y), height);
  else if (o.t === 'cap') v = Math.min(o.r - distSeg(x, y, o.x1, o.y1, o.x2, o.y2), height);
  else if (o.t === 'ext') v = height < 0 ? height : Math.min((inRings(x, y, o.rings) ? 1 : -1) * Math.min(...edges(o.rings).map(([p, q]) => distSeg(x, y, ...p, ...q))), height);
  else if (o.t === 'rev') v = Math.min(coneR(o, z) - Math.hypot(x - o.x, y - o.y), height);
  else v = Math.min(o.h - Math.abs(o.ax === 'x' ? x - o.x : y - o.y), o.r - Math.hypot(o.ax === 'x' ? y - o.y : x - o.x, z - (o.z0 + o.z1) / 2));
  for (const [hx, hy, r] of o.minus || []) v = Math.min(v, Math.hypot(x - hx, y - hy) - r);
  return v;
}
let compared = 0, inside = 0, wrong = 0;
for (let c = 0; c < 400; c++) {
  const pts = [0, 1].map(() => [rnd() * 140 - 2, rnd() * 102 - 2]);
  if (c % 4 < 3) pts[1][c % 2] = pts[0][c % 2]; // three of four cuts run along x or y, as in the view
  const cut = E.makeCut(...pts), faces = E.section(S, cut), by = new Map();
  for (const f of faces) by.set(f.o.id, [...(by.get(f.o.id) || []), f]);
  for (let i = 0; i < 60; i++) {
    const f = i % 2 && faces.length ? faces[Math.floor(rnd() * faces.length)] : { s0: 0, s1: cut.L, z0: -4, z1: 30 };
    const s = f.s0 + (rnd() * 1.4 - 0.2) * (f.s1 - f.s0), z = f.z0 + (rnd() * 1.4 - 0.2) * (f.z1 - f.z0);
    if (s <= 0 || s >= cut.L) continue;
    const [x, y] = E.cutPoint(cut, s);
    for (const o of S.solids) {
      const d = depth(o, x, y, z);
      if (Math.abs(d) < (o.t === 'lie' || o.t === 'rev' ? 0.02 : 1e-6)) continue;
      const hit = (by.get(o.id) || []).some((q) => (q.poly ? inRings(s, z, [q.poly]) : s > q.s0 && s < q.s1 && z > q.z0 && z < q.z1));
      compared++; if (d > 0) inside++; if (hit !== d > 0) wrong++;
    }
  }
}
expect(wrong === 0, `${wrong} sampled points disagree with the faces`);

// 2. Grey side view: the part drawn on top at a spot must be the first one a line of sight meets, and no part of the
// Shield may be missing. Where the line of sight enters a solid is computed here from the formulas of the solids.
const RANGE = { x: [4.2, 63.6], y: [12.2, 70.8] };
const seen = (o) => !['cu', 'wall', 'fill'].includes(o.k), who = (o) => o.ref || o.pad?.ref || o.name;
/** Distance towards the viewer at which the line of sight at (s, z) enters the solid, or null. */
function enter(o, axis, s, z) {
  if (z <= o.z0 || z >= o.z1) return null;
  const x = axis === 'x', towards = (a, b) => (x ? Math.max(a, b) : -Math.min(a, b)), c = x ? o.x : o.y, d = x ? o.y : o.x, round = (r) => (r > Math.abs(s - c) ? towards(d - Math.sqrt(r * r - (s - c) ** 2), d + Math.sqrt(r * r - (s - c) ** 2)) : null);
  if (o.t === 'box') return s > (x ? o.x0 : o.y0) && s < (x ? o.x1 : o.y1) ? towards(...(x ? [o.y0, o.y1] : [o.x0, o.x1])) : null;
  if (o.t === 'cyl') return round(o.r);
  if (o.t === 'rev') return round(coneR(o, z));
  const h = z - (o.z0 + o.z1) / 2, w = Math.sqrt(Math.max(0, o.r ** 2 - h * h));
  if (o.t === 'lie') return o.ax === axis ? (Math.abs(s - c) < o.h ? towards(d - w, d + w) : null) : Math.hypot(s - c, h) < o.r ? towards(d - o.h, d + o.h) : null;
  const n = x ? 0 : 1, cross = edges(o.rings.slice(0, 1)).filter(([p, q]) => p[n] > s !== q[n] > s).map(([p, q]) => p[1 - n] + ((q[1 - n] - p[1 - n]) * (s - p[n])) / (q[n] - p[n]));
  return cross.length ? towards(Math.min(...cross), Math.max(...cross)) : null;
}
let rays = 0, order = 0;
for (const axis of ['x', 'y']) {
  const G = E.elevation(S, axis, ...RANGE[axis]), n = axis === 'x' ? 0 : 1, names = new Set(G.map((g) => who(g.o)));
  for (const o of S.solids.filter((q) => seen(q) && q.own !== 'base')) expect(names.has(who(o)), `${axis}: ${who(o)} is missing in the side view`);
  const reach = (o) => { const [a, b] = o.t === 'box' ? [[o.x0, o.y0], [o.x1, o.y1]] : o.t === 'ext' ? [[0, 0], [68, 61]] : [[o.x - (o.ax === 'x' ? o.h : o.r ?? o.r0), o.y - (o.ax === 'y' ? o.h : o.r ?? o.r0)], [o.x + (o.ax === 'x' ? o.h : o.r ?? o.r0), o.y + (o.ax === 'y' ? o.h : o.r ?? o.r0)]]; return b[1 - n] >= RANGE[axis][0] && a[1 - n] <= RANGE[axis][1]; };
  const all = S.solids.filter((o) => seen(o) && reach(o));
  const on = (g, s, z) => s > g.s0 && s < g.s1 && z > g.z0 && z < g.z1 && (!g.round || Math.hypot(s - (g.s0 + g.s1) / 2, z - (g.z0 + g.z1) / 2) < g.o.r) && (!g.cone || Math.abs(s - (g.s0 + g.s1) / 2) < coneR(g.o, z));
  for (let i = 0; i < 12000; i++) {
    const g = G[Math.floor(rnd() * G.length)], s = g.s0 + (rnd() * 1.2 - 0.1) * (g.s1 - g.s0), z = g.z0 + (rnd() * 1.2 - 0.1) * (g.z1 - g.z0);
    if (all.some((o) => o.k === 'plastic' && [n ? o.y0 : o.x0, n ? o.y1 : o.x1].some((v) => Math.abs(s - v) < 0.03))) continue; // 0.04 mm between the pins of a header
    const drawn = G.findLast((q) => on(q, s, z))?.o ?? null;
    let first = null, near = -Infinity;
    for (const o of all) { const d = enter(o, axis, s, z); if (d !== null && d > near + 1e-9) { near = d; first = o; } }
    rays++; if (drawn === first || (drawn && first && who(drawn) === who(first))) continue; // inside one part the order does not matter
    if (drawn && first && Math.abs((enter(drawn, axis, s, z) ?? 9e9) - near) < 1e-6) continue; // both at the same distance
    order++;
  }
}
expect(order === 0, `${order} lines of sight meet another part than the one drawn on top`);

// 3. Air gap: the exact sweep may not find less room than the 0.5 mm grid shows in the same or a neighbouring row
// (0.25 mm allowance: the grid samples cones and lying cylinders at the cell centre, not at their tip).
const M = E.gapMap(S), spots = E.tightSpots(M, 2.6);
const rowGap = (j) => (j < 0 || j >= M.H ? Infinity : Math.min(...Array.from({ length: M.W }, (_, i) => M.at(i, j))));
for (let j = 0; j < M.H; j++) {
  const y = M.Y + (j + 0.5) * E.GRID, exact = E.gapAlong(E.section(S, E.makeCut([-6, y], [140, y])));
  const coarse = Math.min(rowGap(j - 1), rowGap(j), rowGap(j + 1));
  expect(!exact || exact.gap > coarse - 0.25, `gap at y = ${y}: exact ${exact?.gap.toFixed(2)}, grid ${coarse.toFixed(2)}`);
}
expect(spots[0].under === 'R1' && spots[0].part === 'C11' && Math.abs(spots[0].gap + 0.9) < 0.01, 'the tightest spot is not R1 above C11 at -0.9 mm');

// 4. Numbers quoted in the concept: bodies per cut, time per section and per side view.
const isBase = (o) => o.k === 'body' && o.own === 'base', mid = (l) => l.sort((a, b) => a - b)[l.length >> 1];
const timed = (f) => { const t = performance.now(); f(); return performance.now() - t; };
const study = (cuts) => {
  const hits = cuts.map((c) => new Set(E.section(S, c).filter((f) => isBase(f.o)).map((f) => f.o.id)).size);
  return { median: mid(hits), max: Math.max(...hits), ms: +mid(cuts.map((c) => timed(() => E.section(S, c)))).toFixed(2) };
};
const range = (a, b, f) => Array.from({ length: Math.round((b - a) / 0.25) }, (_, i) => E.makeCut(...f(a + i * 0.25)));
console.log(`${compared} point checks (${inside} inside a solid), ${wrong} wrong; ${rays} lines of sight, ${order} wrong`);
console.log(`bodies per cut of ${S.solids.filter(isBase).length}: across`, study(range(6.75, 61, (v) => [[-6, v], [140, v]])), 'lengthwise', study(range(14.75, 68.4, (v) => [[v, -4], [v, 104]])));
console.log(`side view: ${E.elevation(S, 'x', ...RANGE.x).length} and ${E.elevation(S, 'y', ...RANGE.y).length} silhouettes, ${mid(Array.from({ length: 40 }, () => timed(() => E.elevation(S, 'x', ...RANGE.x)))).toFixed(1)} ms`);
console.log(problems.length ? problems.join('\n') : 'All checks passed.');
process.exitCode = problems.length ? 1 : 0;
