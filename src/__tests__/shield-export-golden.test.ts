// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Phase v0.5.0-d Golden Verification: Gerber RS-274X, Excellon PTH/NPTH, BOM/CPL, iBOM, CNC SVG, 1:1 Paper & PKZIP
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import {
  ShieldCommandStack,
  buildShieldBomRows,
  buildShieldCplRows,
  buildShieldManufacturingZip,
  cmdAddPatternBundle,
  cmdAddRoute,
  cmdUpsertCopperZone,
  crc32,
  createDefaultGndZone,
  createFabFrame,
  createRuleVia,
  createShieldFromBoard,
  generatePrintablePaperTemplateHtml,
  generateShieldBomCsv,
  generateShieldCncIsolationSvg,
  generateShieldCplCsv,
  generateShieldExcellon,
  generateShieldGerbers,
  generateShieldIBomHtml,
  generateShieldPaperTemplateSvg,
  instantiateCircuitPattern,
  toFabCoordsUm
} from '../core/shield';
import { initI18n } from '../i18n';
import { projectStore, settingsStore } from '../store';
import { activateWorkspace, initWorkspaceShell, resetWorkspaceShell } from '../workspaces';
import { state, useBoard } from './helpers/project-state';

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();
  const readPromise = (async () => {
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        total += value.length;
      }
    }
    const out = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) {
      out.set(c, off);
      off += c.length;
    }
    return out;
  })();
  const writePromise = writer.write(new Uint8Array(data)).then(() => writer.close());
  const [inflated] = await Promise.all([readPromise, writePromise]);
  return inflated;
}

/** Minimal PKZIP parser to independently verify every entry & CRC-32 inside generated manufacturing ZIPs. */
async function parseAndVerifyZip(zipBytes: Uint8Array): Promise<Map<string, string>> {
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const eocdOff = zipBytes.length - 22;
  expect(view.getUint32(eocdOff, true)).toBe(0x06054b50);
  const entryCount = view.getUint16(eocdOff + 10, true);
  const cdOffset = view.getUint32(eocdOff + 16, true);

  const dec = new TextDecoder();
  const out = new Map<string, string>();
  let pos = cdOffset;

  for (let i = 0; i < entryCount; i++) {
    expect(view.getUint32(pos, true)).toBe(0x02014b50);
    const method = view.getUint16(pos + 10, true);
    const expectedCrc = view.getUint32(pos + 16, true);
    const compSize = view.getUint32(pos + 20, true);
    const uncompSize = view.getUint32(pos + 24, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localOff = view.getUint32(pos + 42, true);
    const filename = dec.decode(zipBytes.subarray(pos + 46, pos + 46 + nameLen));

    // Verify local header matches central directory
    expect(view.getUint32(localOff, true)).toBe(0x04034b50);
    const localNameLen = view.getUint16(localOff + 26, true);
    const localExtraLen = view.getUint16(localOff + 28, true);
    const dataStart = localOff + 30 + localNameLen + localExtraLen;
    const rawSlice = zipBytes.subarray(dataStart, dataStart + compSize);

    const contentBytes = method === 8 ? await inflateRaw(rawSlice) : rawSlice;
    expect(contentBytes.length).toBe(uncompSize);
    expect(crc32(contentBytes)).toBe(expectedCrc);
    out.set(filename, dec.decode(contentBytes));

    pos += 46 + nameLen + extraLen + commentLen;
  }

  return out;
}

function buildSampleKcompShield() {
  const board = BOARDS['kcomp-v2'];
  let doc = createShieldFromBoard(board);
  const stack = new ShieldCommandStack();

  const mos = instantiateCircuitPattern({
    doc,
    board,
    patternId: 'nmos-lowside',
    label: 'fanCtrl',
    boardPinId: 'D10',
    originXUm: 25400,
    originYUm: 25400
  });
  doc = stack.execute({ doc }, cmdAddPatternBundle(mos.instance, mos.parts, mos.newNets)).doc;

  const led = instantiateCircuitPattern({
    doc,
    board,
    patternId: 'status-led',
    label: 'runLed',
    boardPinId: 'D8',
    originXUm: 45720,
    originYUm: 25400
  });
  doc = stack.execute({ doc }, cmdAddPatternBundle(led.instance, led.parts, led.newNets)).doc;

  const via = createRuleVia(doc, 'NET_D10', 30480, 20320);
  doc = stack.execute(
    { doc },
    cmdAddRoute(
      [
        { id: 'tr_top', netId: 'NET_D10', layer: 'F.Cu', x1Um: 25400, y1Um: 25400, x2Um: 30480, y2Um: 20320, widthUm: 300 },
        { id: 'tr_bot', netId: 'NET_D10', layer: 'B.Cu', x1Um: 30480, y1Um: 20320, x2Um: 35560, y2Um: 9910, widthUm: 300 }
      ],
      [via]
    )
  ).doc;
  doc = stack.execute({ doc }, cmdUpsertCopperZone(null, createDefaultGndZone(doc, 'B.Cu'))).doc;

  return { board, doc, via };
}

describe('Gerber RS-274X & Excellon PTH/NPTH Golden Exporters (v0.5.0-d)', () => {
  it('emits valid 7-layer Gerber RS-274X with G36/G37 pours, %LPC*% holes, and exact Excellon coordinate parity', () => {
    const { board, doc, via } = buildSampleKcompShield();
    const gerbers = generateShieldGerbers(doc, board);
    const drills = generateShieldExcellon(doc);

    const allLayers = [
      gerbers.fCu,
      gerbers.bCu,
      gerbers.fMask,
      gerbers.bMask,
      gerbers.fSilkS,
      gerbers.bSilkS,
      gerbers.edgeCuts
    ];

    for (const g of allLayers) {
      expect(g).toContain('%FSLAX46Y46*%');
      expect(g).toContain('%MOMM*%');
      expect(g).toContain('%LPD*%');
      expect(g).toContain('G01*');
      expect(g).toContain('M02*');
      // Zero forbidden vendor/bus terms anywhere in Gerber files
      expect(g).not.toMatch(/\bArduino\b/i);
    }

    // B.Cu includes copper pour regions with clear-polarity holes (thermal reliefs & foreign clearances)
    expect(gerbers.bCu).toContain('G36*');
    expect(gerbers.bCu).toContain('G37*');
    expect(gerbers.bCu).toContain('%LPC*%');
    expect(gerbers.edgeCuts).toContain('%TF.FileFunction,Profile,NP*%');

    // Exact coordinate alignment between Gerber via flash & Excellon PTH drill hole
    const frame = createFabFrame(doc);
    const viaFab = toFabCoordsUm(via.xUm, via.yUm, frame);
    expect(gerbers.fCu).toContain(`X${viaFab.xUm * 1000}Y${viaFab.yUm * 1000}D03*`);
    expect(drills.pth).toContain(`X${(viaFab.xUm / 1000).toFixed(3)}Y${(viaFab.yUm / 1000).toFixed(3)}`);
    expect(drills.pth).toContain('M48');
    expect(drills.pth).toContain('METRIC,TZ');
    expect(drills.pth).toContain('M30');
    expect(drills.pthHoleCount).toBeGreaterThan(30);
  });

  it('normalizes negative ESP32-S3 Wing Carrier coordinates cleanly into first-quadrant Gerber & separates NPTH holes', () => {
    const board = BOARDS['esp32-s3-devkit'];
    const doc = createShieldFromBoard(board);
    const gerbers = generateShieldGerbers(doc, board);
    const drills = generateShieldExcellon(doc);

    // No negative X- or Y-coordinates anywhere in Edge.Cuts or Copper despite wing-carrier starting at (-22.3, -2) mm!
    expect(gerbers.edgeCuts).not.toMatch(/X-\d|Y-\d/);
    expect(gerbers.fCu).not.toMatch(/X-\d|Y-\d/);
    expect(drills.npthHoleCount).toBe(4); // 4x M3 carrier mounting holes
    expect(drills.npth).toContain('T1C3.200');
    expect(drills.pthHoleCount).toBe(44); // 2x 22-pin DevKitC-1 headers
  });
});

describe('BOM/CPL, Offline Interactive iBOM, CNC Isolation SVG & Calibrated 1:1 Paper Template (v0.5.0-d)', () => {
  it('emits grouped BOM & Cartesian-aligned CPL CSV excluding mechanical mounting holes', () => {
    const { doc } = buildSampleKcompShield();
    const bomRows = buildShieldBomRows(doc);
    const bomCsv = generateShieldBomCsv(doc);
    const cplRows = buildShieldCplRows(doc);
    const cplCsv = generateShieldCplCsv(doc);

    expect(bomCsv.startsWith('Comment,Designator,Footprint,Quantity,MountType,Side\n')).toBe(true);
    expect(cplCsv.startsWith('Designator,Val,Package,Mid X,Mid Y,Rotation,Layer\n')).toBe(true);
    expect(bomRows.length).toBeGreaterThanOrEqual(6);
    expect(cplRows.every((r) => !r.midXMm.startsWith('-') && !r.midYMm.startsWith('-'))).toBe(true);
    expect(cplRows.some((r) => r.designator === 'Q1')).toBe(true);
  });

  it('emits standalone offline XSS-safe iBOM HTML with zero external scripts, zero <filter>, and zero forbidden terms', () => {
    const { board, doc } = buildSampleKcompShield();
    const html = generateShieldIBomHtml(doc, board, 'Fan Shield <Test>');

    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('Fan Shield &lt;Test&gt;');
    expect(html).toContain('Q1');
    expect(html).toContain('localStorage');
    expect(html).not.toMatch(/<script\s+src=/i);
    expect(html).not.toMatch(/<filter\b/i);
    expect(html).not.toMatch(/\bArduino\b/i);
  });

  it('the iBOM allows its own script and no other, whatever the project says (#211)', () => {
    const { board, doc } = buildSampleKcompShield();
    const policies = ['Fan Shield', '<script>evil()</script>'].map((name) => {
      const page = new DOMParser().parseFromString(generateShieldIBomHtml(doc, board, name), 'text/html');
      const [script] = page.scripts;
      expect(page.scripts.length).toBe(1);
      const policy = page.head.querySelector<HTMLMetaElement>('meta[http-equiv="Content-Security-Policy"]')?.content ?? '';
      expect(policy).toContain("default-src 'none'");
      expect(/script-src ([^;]*)/.exec(policy)?.[1], 'POLICY in ibom.ts').toBe(`'sha256-${createHash('sha256').update(script.text).digest('base64')}'`);
      return policy;
    });
    expect(policies[0]).toBe(policies[1]);
  });

  it('emits Inkscape-safe CNC Isolation SVG (clipper2-ts offsets) & calibrated 1:1 Paper Test-Fit SVG with 50 mm rulers', () => {
    const { board, doc } = buildSampleKcompShield();
    const cncBot = generateShieldCncIsolationSvg(doc, board, 'B.Cu', { mirrorX: true });
    const paperSvg = generateShieldPaperTemplateSvg(doc, board, 'Fan Shield');
    const paperHtml = generatePrintablePaperTemplateHtml(doc, board, 'Fan Shield');

    // CNC SVG checks
    expect(cncBot).toContain('mm"');
    expect(cncBot).toContain('id="layer-isolation-toolpaths"');
    expect(cncBot).toContain('<path d="M');
    expect(cncBot).not.toMatch(/<filter\b/i);
    expect(cncBot).not.toMatch(/\bArduino\b/i);

    // 1:1 Paper Template checks (Decision 7A)
    expect(paperSvg).toContain('50.0 mm CHECK');
    expect(paperSvg).toContain('id="layer-calibration"');
    expect(paperSvg).toContain('id="layer-shield-cut"');
    expect(paperSvg).toContain('HDR_IO_H');
    expect(paperSvg).not.toMatch(/<filter\b/i);
    expect(paperSvg).not.toMatch(/\bArduino\b/i);
    expect(paperHtml).toContain('@page { size: A4;');
  });

  it('never clips text, keep-outs, rulers, or overhanging headers on 1:1 Paper Test-Fit when Shield is smaller than the base board', () => {
    const assertNoPaperClipping = (svg: string): { w: number; h: number } => {
      const dim = svg.match(/width="([0-9.]+)mm"\s+height="([0-9.]+)mm"\s+viewBox="0 0 ([0-9.]+) ([0-9.]+)"/);
      expect(dim).not.toBeNull();
      const w = Number(dim![1]);
      const h = Number(dim![2]);
      expect(w).toBeCloseTo(Number(dim![3]), 2);
      expect(h).toBeCloseTo(Number(dim![4]), 2);

      // Exact 50.0 mm horizontal & vertical calibration rulers inside the sheet
      const hRuler = svg.match(/<line x1="18" y1="([0-9.]+)" x2="68" y2="([0-9.]+)" stroke="#0f172a" stroke-width="0\.45"\/>/);
      const vRuler = svg.match(/<line x1="10" y1="([0-9.]+)" x2="10" y2="([0-9.]+)" stroke="#0f172a" stroke-width="0\.45"\/>/);
      expect(hRuler).not.toBeNull();
      expect(vRuler).not.toBeNull();
      const vTop = Number(vRuler![1]);
      const vBot = Number(vRuler![2]);
      expect(vBot - vTop).toBeCloseTo(50, 2);
      expect(vBot).toBeLessThan(h - 2);

      // Every polygon point inside [0, w] x [0, h]
      for (const m of svg.matchAll(/<polygon\s+points="([^"]+)"/g)) {
        for (const pair of m[1].trim().split(/\s+/)) {
          const [px, py] = pair.split(',').map(Number);
          expect(px).toBeGreaterThanOrEqual(0);
          expect(px).toBeLessThanOrEqual(w + 0.01);
          expect(py).toBeGreaterThanOrEqual(0);
          expect(py).toBeLessThanOrEqual(h + 0.01);
        }
      }

      // Every rect inside [0, w] x [0, h]
      for (const m of svg.matchAll(/<rect\s+x="(-?[0-9.]+)"\s+y="(-?[0-9.]+)"\s+width="([0-9.]+)"\s+height="([0-9.]+)"/g)) {
        const rx = Number(m[1]);
        const ry = Number(m[2]);
        const rw = Number(m[3]);
        const rh = Number(m[4]);
        expect(rx).toBeGreaterThanOrEqual(0);
        expect(ry).toBeGreaterThanOrEqual(0);
        expect(rx + rw).toBeLessThanOrEqual(w + 0.01);
        expect(ry + rh).toBeLessThanOrEqual(h + 0.01);
      }

      // Base keep-outs must never overlap the vertical/horizontal rulers or extend past sheet bounds
      const koBlock = svg.match(/<g id="layer-base-keepouts">([\s\S]*?)<\/g>/);
      expect(koBlock).not.toBeNull();
      for (const m of koBlock![1].matchAll(/<rect\s+x="(-?[0-9.]+)"\s+y="(-?[0-9.]+)"\s+width="([0-9.]+)"\s+height="([0-9.]+)"/g)) {
        const rx = Number(m[1]);
        const ry = Number(m[2]);
        const rw = Number(m[3]);
        const rh = Number(m[4]);
        expect(rx).toBeGreaterThanOrEqual(17.99);
        expect(ry).toBeGreaterThanOrEqual(vTop - 0.01);
        expect(rx + rw).toBeLessThanOrEqual(w - 13.99);
        expect(ry + rh).toBeLessThanOrEqual(h - 15.99);
      }

      // Every calibration header & note line wraps cleanly within available width (no right-edge clipping)
      const calBlock = svg.match(/<g id="layer-calibration">([\s\S]*?)<\/g>/);
      expect(calBlock).not.toBeNull();
      const availTextW = w - 18 - 14;
      for (const m of calBlock![1].matchAll(/<text x="18" y="[0-9.]+" font-family="sans-serif" font-size="([0-9.]+)"[^>]*>([^<]+)<\/text>/g)) {
        const fs = Number(m[1]);
        const content = m[2].replaceAll('&amp;', '&');
        expect(content.length * fs * 0.66).toBeLessThanOrEqual(availTextW + 0.01);
      }

      // Every circle & line stays inside [0, w] x [0, h]
      for (const m of svg.matchAll(/<circle\s+cx="(-?[0-9.]+)"\s+cy="(-?[0-9.]+)"\s+r="([0-9.]+)"/g)) {
        const cx = Number(m[1]);
        const cy = Number(m[2]);
        const r = Number(m[3]);
        expect(cx - r).toBeGreaterThanOrEqual(0);
        expect(cy - r).toBeGreaterThanOrEqual(0);
        expect(cx + r).toBeLessThanOrEqual(w + 0.01);
        expect(cy + r).toBeLessThanOrEqual(h + 0.01);
      }
      for (const m of svg.matchAll(/<line\s+x1="(-?[0-9.]+)"\s+y1="(-?[0-9.]+)"\s+x2="(-?[0-9.]+)"\s+y2="(-?[0-9.]+)"/g)) {
        const x1 = Number(m[1]);
        const y1 = Number(m[2]);
        const x2 = Number(m[3]);
        const y2 = Number(m[4]);
        expect(Math.min(x1, x2)).toBeGreaterThanOrEqual(0);
        expect(Math.min(y1, y2)).toBeGreaterThanOrEqual(0);
        expect(Math.max(x1, x2)).toBeLessThanOrEqual(w + 0.01);
        expect(Math.max(y1, y2)).toBeLessThanOrEqual(h + 0.01);
      }

      expect(svg).not.toMatch(/<filter\b/i);
      expect(svg).not.toMatch(/\bArduino\b/i);
      return { w, h };
    };

    // Case 1: Default K-Comp V2 compact-header (54 x 54.7 mm) vs 135 x 100 mm base board
    const { board, doc } = buildSampleKcompShield();
    const compactSvg = generateShieldPaperTemplateSvg(doc, board, 'K-Comp V2 Compact Sensor Shield');
    const compactDims = assertNoPaperClipping(compactSvg);
    expect(compactDims.w).toBeGreaterThanOrEqual(112);

    // Case 2: Manually shrunk 30 x 28 mm outline smaller than both the base board and its locked headers
    const shrunkDoc: typeof doc = {
      ...doc,
      outline: {
        ...doc.outline,
        polygon: [
          { xUm: 25000, yUm: 20000 },
          { xUm: 55000, yUm: 20000 },
          { xUm: 55000, yUm: 48000 },
          { xUm: 25000, yUm: 48000 }
        ]
      }
    };
    const shrunkSvg = generateShieldPaperTemplateSvg(shrunkDoc, board, 'Mini Shield');
    assertNoPaperClipping(shrunkSvg);
    expect(shrunkSvg).toContain('30.0 × 28.0 mm');
  });
});

describe('Zero-Dependency PKZIP Manufacturing Bundle & Lazy Shield UI Export (v0.5.0-d)', () => {
  it('packages all 16 manufacturing & lab files into a verified PKZIP with intact CRC-32 checksums', async () => {
    const { board, doc } = buildSampleKcompShield();
    const bundle = await buildShieldManufacturingZip(doc, board, {
      projectName: 'Fan Controller Shield',
      includeCncSvg: true
    });

    expect(bundle.filename).toBe('fan-controller-shield-manufacturing.zip');
    expect(bundle.fileCount).toBe(16);
    expect(bundle.zipBytes.length).toBeGreaterThan(2000);

    const extracted = await parseAndVerifyZip(bundle.zipBytes);
    expect(extracted.size).toBe(16);
    expect(extracted.has('gerber/fan-controller-shield-F_Cu.gtl')).toBe(true);
    expect(extracted.has('gerber/fan-controller-shield-B_Cu.gbl')).toBe(true);
    expect(extracted.has('gerber/fan-controller-shield-Edge_Cuts.gm1')).toBe(true);
    expect(extracted.has('drill/fan-controller-shield-PTH.drl')).toBe(true);
    expect(extracted.has('drill/fan-controller-shield-NPTH.drl')).toBe(true);
    expect(extracted.has('assembly/fan-controller-shield-BOM.csv')).toBe(true);
    expect(extracted.has('assembly/fan-controller-shield-CPL.csv')).toBe(true);
    expect(extracted.has('assembly/fan-controller-shield-iBOM.html')).toBe(true);
    expect(extracted.has('lab/fan-controller-shield-Paper-1to1-TestFit.svg')).toBe(true);
    expect(extracted.has('lab/fan-controller-shield-CNC-B_Cu-isolation.svg')).toBe(true);
    expect(extracted.get('README-MANUFACTURING.txt')).toContain('K-Comp V2');

    // Deterministic STORE archive reproduces byte-for-byte
    const detA = await buildShieldManufacturingZip(doc, board, { projectName: 'Det', compress: false });
    const detB = await buildShieldManufacturingZip(doc, board, { projectName: 'Det', compress: false });
    expect(detA.zipBytes).toEqual(detB.zipBytes);
  });

  beforeEach(() => {
    initI18n();
    projectStore.reset();
    resetWorkspaceShell();
    settingsStore.applyPreset('professional', false);
    useBoard('kcomp-v2');
    state.active = [];
    state.shield = null;
    document.body.innerHTML = `
      <div id="workspaceSwitchSlot"></div>
      <main id="workspace"></main>
      <section id="workspaceStage" class="hidden"></section>
    `;
  });

  it('renders guided Manufacturing & Lab Export cards in Phase 4 of the lazy Shield Workspace UI', async () => {
    projectStore.recompute();
    initWorkspaceShell();
    await activateWorkspace('shield');

    const stage = document.getElementById('workspaceStage')!;
    stage.querySelector<HTMLButtonElement>('[data-shield-phase="fabricate"]')?.click();
    expect(stage.innerHTML).toContain('Step 1');
    expect(stage.querySelector('[data-shield-export="zip"]')).not.toBeNull();
    expect(stage.querySelector('[data-shield-export="paper-print"]')).not.toBeNull();
    expect(stage.querySelector('[data-shield-export="ibom"]')).not.toBeNull();
    expect(stage.querySelector('[data-shield-export="cnc-bot"]')).not.toBeNull();
  });
});
