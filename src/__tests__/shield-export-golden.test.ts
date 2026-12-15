// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Phase v0.5.0-d Golden Verification: Gerber RS-274X, Excellon PTH/NPTH, BOM/CPL, iBOM, CNC SVG, 1:1 Paper & PKZIP
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS, setActiveBoard } from '../boards';
import { CATALOG } from '../catalog';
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
import { state } from '../core/state';
import { initI18n } from '../i18n';
import { projectStore, settingsStore } from '../store';
import { activateWorkspace, initWorkspaceShell, resetWorkspaceShell } from '../workspaces';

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
  doc = stack.execute(doc, cmdAddPatternBundle(mos.instance, mos.parts, mos.newNets));

  const led = instantiateCircuitPattern({
    doc,
    board,
    patternId: 'status-led',
    label: 'runLed',
    boardPinId: 'D8',
    originXUm: 45720,
    originYUm: 25400
  });
  doc = stack.execute(doc, cmdAddPatternBundle(led.instance, led.parts, led.newNets));

  const via = createRuleVia(doc, 'NET_D10', 30480, 20320);
  doc = stack.execute(
    doc,
    cmdAddRoute(
      [
        { id: 'tr_top', netId: 'NET_D10', layer: 'F.Cu', x1Um: 25400, y1Um: 25400, x2Um: 30480, y2Um: 20320, widthUm: 300 },
        { id: 'tr_bot', netId: 'NET_D10', layer: 'B.Cu', x1Um: 30480, y1Um: 20320, x2Um: 35560, y2Um: 9910, widthUm: 300 }
      ],
      [via]
    )
  );
  doc = stack.execute(doc, cmdUpsertCopperZone(null, createDefaultGndZone(doc, 'B.Cu')));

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
      expect(g).not.toMatch(/\b(?:Arduino|SPI)\b/i);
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
    expect(html).not.toMatch(/\b(?:Arduino|SPI)\b/i);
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
    expect(cncBot).not.toMatch(/\b(?:Arduino|SPI)\b/i);

    // 1:1 Paper Template checks (Decision 7A)
    expect(paperSvg).toContain('50.0 mm CHECK');
    expect(paperSvg).toContain('id="layer-calibration"');
    expect(paperSvg).toContain('id="layer-shield-cut"');
    expect(paperSvg).toContain('HDR_IO_H');
    expect(paperSvg).not.toMatch(/<filter\b/i);
    expect(paperSvg).not.toMatch(/\b(?:Arduino|SPI)\b/i);
    expect(paperHtml).toContain('@page { size: A4;');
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
    const board = setActiveBoard('kcomp-v2');
    state.boardId = board.id;
    state.catalog = CATALOG;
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
