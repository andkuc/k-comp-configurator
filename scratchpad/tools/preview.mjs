// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Builds preview.html showing module.svg cards (3x) with the svgCropRect outlined, for a Chrome headless screenshot.
// usage: node preview.mjs <repoRoot> <outHtml> id1 id2 ...
import fs from 'node:fs';
import path from 'node:path';

const [root, outHtml, ...ids] = process.argv.slice(2);
const K = 3;
const cards = ids.map((id) => {
  const dir = path.join(root, 'catalog', 'modules', id);
  const mod = JSON.parse(fs.readFileSync(path.join(dir, 'module.json'), 'utf8'));
  const svg = fs.readFileSync(path.join(dir, 'module.svg'), 'utf8').replace(/<\?xml[^>]*>/, '');
  const [w, h] = mod.viewBox;
  const crop = mod.shieldBridge.physicalMm.svgCropRect;
  const anchors = Object.entries(mod.pinAnchors)
    .map(([k, [x, y]]) => `<circle cx="${x}" cy="${y}" r="1.2" fill="#f0f"/><text x="${x + 2}" y="${y - 2}" font-size="4" fill="#f0f">${k}</text>`)
    .join('');
  const overlay = `<svg viewBox="0 0 ${w} ${h}" width="${w * K}" height="${h * K}" style="position:absolute;left:0;top:0">` +
    `<rect x="${crop.x}" y="${crop.y}" width="${crop.w}" height="${crop.h}" fill="none" stroke="#f0f" stroke-width="0.4" stroke-dasharray="2 2"/>${anchors}</svg>`;
  const sized = svg.replace(/width="\d+" height="\d+"/, `width="${w * K}" height="${h * K}"`);
  return `<div class="card"><div class="t">${id} · vb ${w}×${h} · S=${(crop.w / mod.shieldBridge.physicalMm.widthMm).toFixed(2)}</div><div style="position:relative;width:${w * K}px;height:${h * K}px;background:#0b1220">${sized}${overlay}</div></div>`;
});
fs.writeFileSync(
  outHtml,
  `<!doctype html><html><body style="margin:8px;background:#334155;font:14px monospace;color:#e2e8f0"><style>.card{display:inline-block;margin:6px;vertical-align:top}.t{margin:2px 0}</style>${cards.join('')}</body></html>`
);
console.log('wrote', outHtml);
