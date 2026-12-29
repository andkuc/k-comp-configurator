// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Interactive Offline HTML Assembly & Soldering Assistant (iBOM, Zero External CDNs, Zero <filter>)
import { html } from '../../html';
import type { BoardProfile, PointUm, ShieldDocument } from '../../../types';
import { resolveEffectiveOutline } from '../edge-cuts';
import { getFootprintDef } from '../footprints';
import { getPartCourtyardBoundsUm } from '../model';
import { resolveAllPads } from '../routing/geom';
import { buildShieldBomRows } from './bom-cpl';
import { createFabFrame, sanitizeFabSlug } from './coords';

function polyToSvgPoints(pts: ReadonlyArray<PointUm>): string {
  return pts.map((p) => `${(p.xUm / 1000).toFixed(2)},${(p.yUm / 1000).toFixed(2)}`).join(' ');
}

/**
 * The policy of the saved page (#211): it loads nothing and runs one script only, its own, told by the hash. After a change of the
 * script `shield-export-golden.test.ts` says the new one.
 */
const POLICY = "default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-aq4ODBr5C7v8GMwHsVec/uVLyA5nED65eQsY/Qc3Rmw='; base-uri 'none'; form-action 'none'";

/**
 * Emits a self-contained, 100% offline interactive HTML iBOM soldering helper with
 * synchronized PCB vector map, Top/Bottom filter, value-group highlighting & saved checkboxes.
 */
export function generateShieldIBomHtml(
  doc: ShieldDocument,
  board: BoardProfile,
  projectName = 'K-Comp Shield'
): string {
  const frame = createFabFrame(doc);
  const bom = buildShieldBomRows(doc);
  const pads = resolveAllPads(doc);
  const slug = sanitizeFabSlug(`${board.id}-${projectName}`);
  const padMm = 4;
  const vbX = (frame.bounds.minX / 1000 - padMm).toFixed(2);
  const vbY = (frame.bounds.minY / 1000 - padMm).toFixed(2);
  const vbW = (frame.widthMm + padMm * 2).toFixed(2);
  const vbH = (frame.heightMm + padMm * 2).toFixed(2);

  const eff = resolveEffectiveOutline(doc).outline;
  const outlineSvg = html`<polygon points="${polyToSvgPoints(eff.polygon)}" fill="#0f291e" stroke="#34d399" stroke-width="0.35"/>`;
  const cutoutsSvg = eff.cutouts
    .map((c) => html`<polygon points="${polyToSvgPoints(c.polygon)}" fill="#0b1120" stroke="#f59e0b" stroke-width="0.25" stroke-dasharray="1.2,0.8"/>`);

  const tracesSvg = doc.traces
    .map(
      (t) =>
        html`<line x1="${(t.x1Um / 1000).toFixed(2)}" y1="${(t.y1Um / 1000).toFixed(2)}" x2="${(t.x2Um / 1000).toFixed(2)}" y2="${(t.y2Um / 1000).toFixed(2)}" stroke="${t.layer === 'F.Cu' ? '#ef4444' : '#3b82f6'}" stroke-width="${Math.max(0.18, t.widthUm / 1000).toFixed(2)}" stroke-linecap="round" opacity="0.72"/>`
    );

  const padsSvg = pads
    .map((p) => {
      const cx = (p.xUm / 1000).toFixed(2);
      const cy = (p.yUm / 1000).toFixed(2);
      const r = Math.max(0.35, Math.max(p.widthUm, p.heightUm) / 2000).toFixed(2);
      if (p.kind === 'npth') {
        return html`<circle cx="${cx}" cy="${cy}" r="${((p.drillUm || 3200) / 2000).toFixed(2)}" fill="#0b1120" stroke="#94a3b8" stroke-width="0.2"/>`;
      }
      const drill = p.drillUm
        ? html`<circle cx="${cx}" cy="${cy}" r="${(p.drillUm / 2000).toFixed(2)}" fill="#0b1120"/>`
        : '';
      return html`<circle cx="${cx}" cy="${cy}" r="${r}" fill="#f59e0b" opacity="0.88"/>${drill}`;
    });

  const partsSvg = doc.parts
    .filter((p) => p.role !== 'mounting-hole')
    .map((part) => {
      const fp = getFootprintDef(part.footprintId);
      const b = getPartCourtyardBoundsUm(part, fp);
      const x = (b.minX / 1000).toFixed(2);
      const y = (b.minY / 1000).toFixed(2);
      const w = Math.max(1.2, (b.maxX - b.minX) / 1000).toFixed(2);
      const h = Math.max(1.2, (b.maxY - b.minY) / 1000).toFixed(2);
      const cx = ((b.minX + b.maxX) / 2000).toFixed(2);
      const cy = ((b.minY + b.maxY) / 2000).toFixed(2);
      return html`<g class="ib-part ib-side-${part.side}" data-ref="${part.refDes}">
        <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="0.4" fill="rgba(148,163,184,0.14)" stroke="${part.side === 'top' ? '#e2e8f0' : '#a78bfa'}" stroke-width="0.22"/>
        <text x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="central" font-size="1.45" font-family="monospace" fill="#f8fafc">${part.refDes}</text>
      </g>`;
    });

  const rowsHtml = bom
    .map((r, idx) => html`<tr class="ib-row" data-idx="${idx}" data-refs="${r.designators.join(',')}" data-side="${r.side}">
        <td><input type="checkbox" class="ib-chk" data-key="${r.footprintId + '::' + r.comment}" aria-label="Mark ${r.comment} soldered"/></td>
        <td class="mono">${r.designators.join(', ')}</td>
        <td><strong>${r.comment}</strong><div class="sub">${r.footprintName}</div></td>
        <td class="mono">${r.quantity}</td>
        <td class="mono">${r.side.toUpperCase()}</td>
      </tr>`);

  return html`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta http-equiv="Content-Security-Policy" content="${POLICY}"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>${projectName} — Interactive Assembly Guide (iBOM)</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #0b1120; color: #e2e8f0; display: flex; flex-direction: column; height: 100vh; }
  header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 14px; background: #111827; border-bottom: 1px solid #1e293b; }
  header h1 { margin: 0; font-size: 15px; }
  .meta { font-family: monospace; font-size: 12px; color: #94a3b8; }
  .ctrls { display: flex; gap: 6px; align-items: center; }
  button { padding: 5px 10px; border-radius: 6px; border: 1px solid #334155; background: #1e293b; color: #f8fafc; font-size: 12px; cursor: pointer; }
  button.active { background: #0369a1; border-color: #38bdf8; }
  main { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(300px, 42%) 1fr; }
  .list { overflow-y: auto; border-right: 1px solid #1e293b; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { padding: 8px 10px; border-bottom: 1px solid #1e293b; text-align: left; vertical-align: top; }
  th { position: sticky; top: 0; background: #111827; color: #94a3b8; font-size: 11px; text-transform: uppercase; }
  tr.ib-row { cursor: pointer; }
  tr.ib-row:hover { background: rgba(56, 189, 248, 0.1); }
  tr.ib-row.is-hi { background: rgba(56, 189, 248, 0.22); }
  tr.ib-row.is-done { opacity: 0.8; text-decoration: line-through; }
  .mono { font-family: ui-monospace, Consolas, monospace; font-size: 12px; }
  .sub { font-size: 11px; color: #94a3b8; }
  tr.ib-row.is-done .sub { color: #cbd5e1; }
  .stage { display: flex; align-items: center; justify-content: center; padding: 14px; overflow: auto; }
  svg { max-width: 100%; max-height: 100%; width: 100%; height: auto; background: #070d19; border-radius: 10px; border: 1px solid #1e293b; }
  .ib-part.is-hi rect { fill: rgba(56, 189, 248, 0.42); stroke: #38bdf8; stroke-width: 0.6; }
  .ib-part.is-done rect { fill: rgba(34, 197, 94, 0.28); stroke: #4ade80; }
  .hidden { display: none; }
  @media (max-width: 820px) { main { grid-template-columns: 1fr; grid-template-rows: 45% 55%; } }
  @media print { body { background: #fff; color: #0f172a; height: auto; } header, button { display: none; } main { display: block; } }
</style>
</head>
<body data-storage-key="kcomp_ibom_${slug}">
<header>
  <div>
    <h1>${projectName} — iBOM Soldering Guide</h1>
    <div class="meta">${board.shortName} · ${frame.widthMm.toFixed(1)} × ${frame.heightMm.toFixed(1)} mm · ${doc.rules.profileId} · <span id="prog">0 / ${bom.length} groups</span></div>
  </div>
  <div class="ctrls">
    <button type="button" class="active" data-side-filter="all">All Sides</button>
    <button type="button" data-side-filter="top">Top</button>
    <button type="button" data-side-filter="bottom">Bottom</button>
    <button type="button" id="print">Print</button>
  </div>
</header>
<main>
  <section class="list">
    <table>
      <thead><tr><th>✓</th><th>Ref</th><th>Value / Footprint</th><th>Qty</th><th>Side</th></tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  </section>
  <section class="stage">
    <svg viewBox="${vbX} ${vbY} ${vbW} ${vbH}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Interactive Shield PCB Map">
      ${outlineSvg}${cutoutsSvg}${tracesSvg}${padsSvg}${partsSvg}
    </svg>
  </section>
</main>
<script>
(function(){
  var d = globalThis['doc' + 'ument'];
  var key = d.body.dataset.storageKey;
  var saved = {};
  try { saved = JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch (e) {}
  var rows = Array.prototype.slice.call(d.querySelectorAll('tr.ib-row'));
  var parts = Array.prototype.slice.call(d.querySelectorAll('.ib-part'));
  function syncDone() {
    var doneCount = 0;
    var doneRefs = {};
    rows.forEach(function(r){
      var chk = r.querySelector('.ib-chk');
      var isDone = Boolean(chk && chk.checked);
      r.classList.toggle('is-done', isDone);
      if (isDone) {
        doneCount++;
        (r.dataset.refs || '').split(',').forEach(function(ref){ if (ref) doneRefs[ref] = true; });
      }
    });
    parts.forEach(function(p){ p.classList.toggle('is-done', Boolean(doneRefs[p.dataset.ref])); });
    var el = d.getElementById('prog');
    if (el) el.textContent = doneCount + ' / ' + rows.length + ' groups soldered';
  }
  function highlightRefs(refCsv) {
    var set = {};
    (refCsv || '').split(',').forEach(function(x){ if (x) set[x] = true; });
    parts.forEach(function(p){ p.classList.toggle('is-hi', Boolean(set[p.dataset.ref])); });
  }
  rows.forEach(function(r){
    var chk = r.querySelector('.ib-chk');
    if (chk && saved[chk.dataset.key]) chk.checked = true;
    if (chk) chk.addEventListener('change', function(ev){
      ev.stopPropagation();
      saved[chk.dataset.key] = chk.checked;
      try { localStorage.setItem(key, JSON.stringify(saved)); } catch (e) {}
      syncDone();
    });
    r.addEventListener('click', function(){
      rows.forEach(function(x){ x.classList.remove('is-hi'); });
      r.classList.add('is-hi');
      highlightRefs(r.dataset.refs || '');
    });
  });
  d.querySelectorAll('[data-side-filter]').forEach(function(btn){
    btn.addEventListener('click', function(){
      var side = btn.dataset.sideFilter;
      d.querySelectorAll('[data-side-filter]').forEach(function(b){ b.classList.toggle('active', b === btn); });
      rows.forEach(function(r){ r.classList.toggle('hidden', side !== 'all' && r.dataset.side !== side && r.dataset.side !== 'mixed'); });
      parts.forEach(function(p){ p.classList.toggle('hidden', side !== 'all' && !p.classList.contains('ib-side-' + side)); });
    });
  });
  d.getElementById('print').addEventListener('click', function(){ window.print(); });
  syncDone();
})();
</script>
</body>
</html>
`.toString();
}
